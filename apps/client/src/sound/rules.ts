import type { Terrain, WorldMap } from '@rpg/content';
import type { EntityState, Noise, WorldState } from '../world-state.ts';

export type Sound =
  | 'step_soft'
  | 'step_hard'
  | 'step_wood'
  | 'step_wet'
  | 'cut'
  | 'punch'
  | 'miss'
  | 'fall'
  | 'mining'
  | 'smithing'
  | 'cooking'
  | 'fishing'
  | 'gathered'
  | 'coins'
  | 'item'
  | 'click'
  | 'level'
  | 'hurt'
  | 'death'
  | 'quest'
  | 'asked'
  | 'said';

/** Those that tell something, and have to be known: one recording each. The others vary. */
export const SIGNALS: ReadonlySet<Sound> = new Set(['level', 'death', 'quest', 'asked', 'said']);

/** Which of `count` recordings plays now, never the one played last; `draw` is in [0, 1). */
export function nextTake(count: number, last: number | undefined, draw: number): number {
  if (count < 2 || last === undefined) return Math.floor(draw * count);
  const pick = Math.floor(draw * (count - 1));
  return pick < last ? pick : pick + 1;
}

/** Something to be heard, as loud as `volume` says, from 0 to 1. */
export interface Cue {
  sound: Sound;
  volume: number;
  /** How far away it is, in tiles: with too much to hear, the farthest gives way. */
  distance: number;
  /** How fast it is played; slower is also lower. */
  rate: number;
  /** Seconds to wait before it starts. */
  after?: number;
  /** From -1, all left, to 1, all right; without it, in the middle. */
  pan?: number;
}

/** Tiles from which nothing is heard; people farther than this are out of sight as well. */
export const EARSHOT = 16;
/** Up to this many tiles it is as loud as if it were here. */
const CLOSE = 1.5;
/** As far to one side as anything goes, so that no ear is ever left out (D19). */
const WIDEST = 0.7;

/**
 * Which side of the screen something is on, as the camera is turned (`yaw`, 0 with north up): from
 * `-WIDEST` to `WIDEST`, growing with how far across the screen it is.
 */
export function sideOf(dx: number, dy: number, yaw: number): number {
  const across = dx * Math.cos(yaw) - dy * Math.sin(yaw);
  return WIDEST * Math.min(1, Math.max(-1, across / EARSHOT));
}
/** Tiles between two steps, of someone running. */
const STRIDE = 1;
/** A jump longer than this is not a walk: they woke up in town, or the page was away. */
const LEAP = 4;

const UNDERFOOT: Record<Terrain, { sound: Sound; rate: number }> = {
  water: { sound: 'step_wet', rate: 0.85 },
  sand: { sound: 'step_soft', rate: 0.9 },
  grass: { sound: 'step_soft', rate: 1.05 },
  path: { sound: 'step_hard', rate: 1 },
  dirt: { sound: 'step_hard', rate: 0.88 },
  rock: { sound: 'step_hard', rate: 1.1 },
  mud: { sound: 'step_wet', rate: 0.9 },
  bog: { sound: 'step_wet', rate: 0.85 },
  seabed: { sound: 'step_wet', rate: 1.05 },
  plank: { sound: 'step_wood', rate: 0.9 },
};
const STEP_VOLUME = 0.35;

/** What work sounds like, and the seconds between two strokes; all but fishing follow the arm that is seen. */
export const WORK: Record<string, { sound: Sound; every: number; volume: number }> = {
  mining: { sound: 'mining', every: 29 / 30, volume: 0.6 },
  smithing: { sound: 'smithing', every: 29 / 30, volume: 0.6 },
  cooking: { sound: 'cooking', every: 2, volume: 0.5 },
  fishing: { sound: 'fishing', every: 3.4, volume: 0.5 },
};

/** What happens to the player is heard as it is, wherever they are. */
const OWN: Partial<Record<Noise['kind'], { sound: Sound; volume: number; after?: number }>> = {
  gathered: { sound: 'gathered', volume: 0.7 },
  level: { sound: 'level', volume: 0.9 },
  coins: { sound: 'coins', volume: 0.6 },
  item: { sound: 'item', volume: 0.5 },
  // A moment after the blow that did it.
  death: { sound: 'death', volume: 0.9, after: 0.25 },
  quest: { sound: 'quest', volume: 0.8 },
  asked: { sound: 'asked', volume: 0.7 },
  said: { sound: 'said', volume: 0.35 },
};

/** Seconds between two signals that others ring: of messages, of requests, and of one person's requests (D17). */
const SAID_EVERY = 5;
const ASKED_EVERY = 5;
const SAME_ASKS_EVERY = 30;

export function volumeAt(distance: number): number {
  const share = 1 - (distance - CLOSE) / (EARSHOT - CLOSE);
  return Math.min(1, Math.max(0, share)) ** 2;
}

/** Turns what the page knows of the world into what is heard. */
export class Ears {
  private readonly map: WorldMap;
  private readonly walks = new Map<string, { x: number; y: number; since: number }>();
  /** Seconds until the next stroke of whoever is at work. */
  private readonly strokes = new Map<string, { doing: string; left: number }>();
  /** Who is still walking what they walked while nobody was listening. */
  private readonly late = new Set<string>();
  /** Seconds listened and not, and when what others ring was last heard. */
  private clock = 0;
  private said = Number.NEGATIVE_INFINITY;
  private asked = Number.NEGATIVE_INFINITY;
  private readonly askedBy = new Map<string, number>();

  constructor(map: WorldMap) {
    this.map = map;
  }

  /** After a while without listening: what went on is over, even if it is still to be seen. */
  resume(state: WorldState): void {
    state.noises.length = 0;
    for (const { id, motion } of state.entities.values()) if (motion.moving) this.late.add(id);
  }

  listen(state: WorldState, elapsed: number, yaw = 0): Cue[] {
    this.clock += elapsed;
    const noises = state.noises.splice(0);
    const { self } = state;
    if (!self) return [];
    const cues: Cue[] = [];
    const hear = (sound: Sound, at: { x: number; y: number }, volume: number, rate = 1, own = false) => {
      const [dx, dy] = [at.x - self.motion.x, at.y - self.motion.y];
      const distance = Math.hypot(dx, dy);
      const heard = volume * volumeAt(distance);
      if (heard > 0) cues.push({ sound, volume: heard, distance, rate, pan: own ? 0 : sideOf(dx, dy, yaw) });
    };
    for (const noise of noises) {
      if (noise.kind === 'blow') {
        const { striker, struck, damage, health } = noise.hit;
        // Whoever fell may have woken up in town already, and it is still on them that the blow fell.
        const at = struck?.id === self.id ? self.motion : (struck?.motion ?? striker?.motion);
        if (!at) continue;
        // What falls on the player is heard in the middle.
        if (damage === 0) hear('miss', at, 0.5, 1, struck?.id === self.id);
        else if (struck?.id === self.id) hear('hurt', at, 0.9, 1, true);
        else hear(striker?.look.weapon ? 'cut' : 'punch', at, 0.9);
        if (health === 0 && struck?.monster) hear('fall', at, 0.8);
        continue;
      }
      if (!this.allows(noise)) continue;
      const own = OWN[noise.kind];
      if (own) cues.push({ ...own, distance: 0, rate: 1 });
    }
    for (const entity of state.entities.values()) {
      const underfoot = this.stepOf(entity);
      if (underfoot) hear(underfoot.sound, entity.motion, STEP_VOLUME, underfoot.rate);
      const work = this.strokeOf(entity, elapsed);
      if (work) hear(work.sound, entity.motion, work.volume);
    }
    for (const known of [this.walks, this.strokes, this.late])
      for (const id of known.keys()) if (!state.entities.has(id)) known.delete(id);
    return cues;
  }

  /** Whether a signal that others can ring is due again; the clock is real time, however slow the page. */
  private allows(noise: Noise): boolean {
    if (noise.kind === 'said') {
      if (this.clock - this.said < SAID_EVERY) return false;
      this.said = this.clock;
    } else if (noise.kind === 'asked') {
      const same = this.askedBy.get(noise.by) ?? Number.NEGATIVE_INFINITY;
      if (this.clock - this.asked < ASKED_EVERY || this.clock - same < SAME_ASKS_EVERY) return false;
      this.asked = this.clock;
      this.askedBy.set(noise.by, this.clock);
    }
    return true;
  }

  private stepOf({ id, motion }: EntityState): { sound: Sound; rate: number } | null {
    const { x, y } = motion;
    if (!motion.moving) this.late.delete(id);
    const walk = this.walks.get(id);
    if (!walk) {
      this.walks.set(id, { x, y, since: 0 });
      return null;
    }
    const went = Math.hypot(x - walk.x, y - walk.y);
    const since = went > LEAP ? 0 : walk.since + went;
    // A slow frame may take several steps at once, and one sound tells it.
    this.walks.set(id, { x, y, since: since % STRIDE });
    const [column, row] = [Math.round(x), Math.round(y)];
    if (since < STRIDE || this.late.has(id) || !this.map.contains(column, row)) return null;
    return UNDERFOOT[this.map.terrainAt(column, row)];
  }

  private strokeOf({ id, look, motion }: EntityState, elapsed: number) {
    const doing = motion.moving ? null : look.doing;
    const work = doing ? WORK[doing] : undefined;
    if (!doing || !work) {
      this.strokes.delete(id);
      return null;
    }
    const last = this.strokes.get(id);
    // The first comes when the arm falls, half a stroke after it goes up.
    const left = (last?.doing === doing ? last.left : work.every / 2) - elapsed;
    // What a frame goes past the stroke counts for the next one, or the sound would fall behind the arm.
    this.strokes.set(id, { doing, left: left > 0 ? left : work.every + (left % work.every) });
    return left > 0 ? null : work;
  }
}

/** Up to this many tiles from them the sea and the town are as loud as they get. */
const BESIDE = 3;
/** Tiles past that from the margin at which the sea is no longer heard, and from the houses for the town. */
const SEA_REACH = 12;
const TOWN_REACH = 9;
/** Tiles beyond its region at which the background of a wild place is no longer heard. */
const WILD_REACH = 6;
/** The regions that sound as the sea and the town make them: no wild background reaches into them. */
const SETTLED: ReadonlySet<string> = new Set(['porto_candeia', 'cais_velho', 'farol', 'vazante']);
/** Tiles outside them over which the wild backgrounds come in. */
const WAY_OUT = 5;
/** As far as a place inside a tile may be from its middle. */
const WITHIN_TILE = Math.SQRT1_2;
/** Where all add up: never more than twice one of them alone (where the sea meets the town). */
const MOST = 2;

/** The regions with a background of their own, and what it is called. */
const WILD = { mina_da_encosta: 'mine', charco_dos_naufragos: 'marsh', costa: 'coast' } as const;

export interface Surroundings {
  sea: number;
  town: number;
  mine: number;
  marsh: number;
  coast: number;
}
export const SILENCE: Readonly<Surroundings> = { sea: 0, town: 0, mine: 0, marsh: 0, coast: 0 };

type Tiles = Array<{ x: number; y: number }>;

/** How loud each background is at a place, from 0 to 1. */
export class Backgrounds {
  private readonly tiles: Record<keyof Surroundings, Tiles> = {
    sea: [],
    town: [],
    mine: [],
    marsh: [],
    coast: [],
  };

  private readonly settled: Tiles = [];

  constructor(map: WorldMap) {
    for (let y = 0; y < map.size; y++) {
      for (let x = 0; x < map.size; x++) {
        const region = map.regionAt(x, y).id;
        if (region === 'porto_candeia') this.tiles.town.push({ x, y });
        const wild = WILD[region as keyof typeof WILD];
        if (SETTLED.has(region) && map.isWalkable(x, y)) this.settled.push({ x, y });
        // Only where one walks: the coast is also all the water around.
        if (wild && map.isWalkable(x, y)) this.tiles[wild].push({ x, y });
        if (map.terrainAt(x, y) !== 'water') continue;
        const beside = [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ] as const;
        if (beside.some(([a, b]) => map.isWalkable(a, b))) this.tiles.sea.push({ x, y });
      }
    }
  }

  at(x: number, y: number): Surroundings {
    const distanceTo = (tiles: Tiles) => {
      let nearest = Number.POSITIVE_INFINITY;
      for (const tile of tiles) nearest = Math.min(nearest, (tile.x - x) ** 2 + (tile.y - y) ** 2);
      return Math.sqrt(nearest);
    };
    const near = (tiles: Tiles, beside: number, reach: number) =>
      Math.min(1, Math.max(0, 1 - (distanceTo(tiles) - beside) / reach)) ** 1.5;
    const outside = Math.min(1, Math.max(0, (distanceTo(this.settled) - WITHIN_TILE) / WAY_OUT));
    const { sea, town, mine, marsh, coast } = this.tiles;
    const levels = {
      sea: near(sea, BESIDE, SEA_REACH),
      town: near(town, BESIDE, TOWN_REACH),
      mine: Math.min(near(mine, 0, WILD_REACH), outside),
      marsh: Math.min(near(marsh, 0, WILD_REACH), outside),
      coast: Math.min(near(coast, 0, WILD_REACH), outside),
    };
    const sum = Object.values(levels).reduce((all, level) => all + level, 0);
    if (sum > MOST)
      for (const name of Object.keys(levels) as Array<keyof Surroundings>) levels[name] *= MOST / sum;
    return levels;
  }
}
