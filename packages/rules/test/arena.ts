import { buildMap, type MapData, type Tile, type WorldMap } from '@rpg/content';
import {
  type Action,
  addPlayer,
  createWorld,
  type Experience,
  type OwnedStack,
  type Player,
  runTick,
  settleChange,
  type TickResult,
} from '../src/index.ts';

/** `#` is blocked, `B` a bank, `G` a shop, `F` a forge, `O` an oven, `Q` who gives the quest, `K` the market, `M` copper, `I` iron, `W` sardines, `d`, `s` and `b` the drowned, from weak to strong; other letters mark tiles the test talks about, `S` the spawn. */
export function sketch(...rows: string[]) {
  const size = rows.length;
  const marks: Record<string, Tile> = {};
  const objects: MapData['objects'] = [];
  const stations: NonNullable<MapData['stations']> = [];
  const nodes: NonNullable<MapData['nodes']> = [];
  const spawns: NonNullable<MapData['spawns']> = [];
  rows.forEach((row, y) => {
    [...row].forEach((char, x) => {
      if (char === '#') objects.push({ model: 'wall', x, y, size: [1, 1], rotation: 0, scale: 1 });
      else if (char !== '.') marks[char] = { x, y };
      const node = { M: 'copper_vein', I: 'iron_vein', W: 'sardine_shoal' }[char];
      if (node) nodes.push({ id: `${node}_${x}`, resource: node, x, y });
      const monster = { d: 'drowned_deckhand', s: 'drowned_sailor', b: 'drowned_bosun' }[char];
      if (monster) spawns.push({ id: `${char}${x}`, monster, x, y });
      if (char === 'F') stations.push({ id: 'forge', kind: 'forge', x, y, rotation: 0 });
      if (char === 'O') stations.push({ id: 'stove', kind: 'stove', x, y, rotation: 0 });
      if (char === 'Q') stations.push({ id: 'quiteria', kind: 'giver', x, y, rotation: 0 });
      if (char === 'B') stations.push({ id: 'bank', kind: 'bank', x, y, rotation: 0 });
      if (char === 'K') stations.push({ id: 'market', kind: 'market', x, y, rotation: 0 });
      if (char === 'G') stations.push({ id: 'general_store', kind: 'shop', x, y, rotation: 0 });
    });
  });
  const map = buildMap({
    size,
    fill: 'grass',
    spawn: marks.S ?? { x: 0, y: 0 },
    regions: [
      {
        id: 'all',
        danger: false,
        polygon: [
          [0, 0],
          [size, 0],
          [size, size],
          [0, size],
        ],
      },
    ],
    shapes: [],
    objects,
    stations,
    nodes,
    spawns,
  });
  const mark = (name: string): Tile => {
    const tile = marks[name];
    if (!tile) throw new Error(`no ${name} in the sketch`);
    return tile;
  };
  return { map, mark };
}

/** A world run by hand, where changes are written down when the test says so. */
export class Arena {
  readonly world;
  /** Changes nobody has settled yet. */
  readonly pending: TickResult['changes'] = [];
  canChange = true;
  random: () => number = () => 0.5;
  private seq = 0;
  private ids = 0;

  constructor(map: WorldMap) {
    this.world = createWorld(map);
  }

  add(id: string, at: Tile = this.world.map.spawn, stacks: OwnedStack[] = [], xp: Experience = {}): Player {
    return addPlayer(
      this.world,
      { id, name: id },
      { ...at, stacks, xp, health: null, style: 'attack', quests: {} },
    );
  }

  /** Runs one tick with the given orders. */
  tick(orders: Record<string, Action> = {}): TickResult {
    const actions = new Map(
      Object.entries(orders).map(([id, action]) => [id, { ...action, seq: ++this.seq }]),
    );
    const { canChange, random } = this;
    const result = runTick(this.world, { actions, random, newId: () => `change ${++this.ids}`, canChange });
    this.pending.push(...result.changes);
    return result;
  }

  settle(written = true) {
    return this.pending.splice(0).flatMap((change) => this.settleOne(change, written));
  }

  settleOne(change: TickResult['changes'][number], written: boolean) {
    return settleChange(this.world, change, written);
  }

  /** Ticks until everyone stands still, settling changes along the way. */
  rest(): void {
    do {
      this.tick();
      this.settle();
    } while ([...this.world.players.values()].some(({ path, goal }) => path.length > 0 || goal));
  }

  reasonFor(id: string, action: Action) {
    return this.tick({ [id]: action }).rejections.find(({ player }) => player === id)?.reason ?? null;
  }
}

/** `3 bread` in the first free position of the inventory, and so on. */
export function carrying(...things: string[]): OwnedStack[] {
  return things.map((thing, position) => {
    const [quantity, item = ''] = thing.split(' ');
    return { place: 'inventory', position, item, quantity: Number(quantity) };
  });
}

/** What is in each occupied space, as `position: quantity item`. */
export function contents({ slots }: Player['inventory']): string[] {
  return slots.flatMap((stack, position) => (stack ? [`${position}: ${stack.quantity} ${stack.item}`] : []));
}
