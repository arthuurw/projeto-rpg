import { randomUUID } from 'node:crypto';
import { EQUIPMENT_SLOTS, items, type ResourceNode, type Tile, type WorldMap } from '@rpg/content';
import type { Entity, Held, Intent, Look, PrivateState, ServerMessage, TickMessage } from '@rpg/protocol';
import {
  type Action,
  addPlayer,
  birthTile,
  type Change,
  type Container,
  canSee,
  canSeeItem,
  createWorld,
  type Experience,
  type GroundItem,
  halt,
  type LedgerLine,
  type OwnedStack,
  type Player,
  type Rejection,
  runTick,
  type Snapshot,
  settleChange,
  snapshotOf,
  workingAt,
} from '@rpg/rules';
import type { CharacterWrite } from './db/characters.ts';
import { characterIdOf, playerIdOf } from './ids.ts';
import type { Recorder, WriteOutcome } from './keeper.ts';
import { log } from './log.ts';

/** What the game needs from whoever is playing: a browser, or a test. */
export interface Client {
  send(message: ServerMessage): void;
  /** Another connection took this player over. */
  replaced(): void;
  /** The character had to leave the world; coming back starts from what was last written down. */
  expelled(): void;
}

export interface Seat {
  /** Keeps only the latest intent until the next tick. */
  submit(intent: Intent): void;
  /** Takes the player out of the world, unless another connection has taken it over. */
  leave(): void;
}

/** What the game needs to know about the character entering the world. */
export interface Arrival {
  characterId: string;
  name: string;
  /** Where it was last saved; `null` for someone who has never been in the world. */
  position: { x: number; y: number } | null;
  stacks: OwnedStack[];
  xp: Experience;
  /** What happened to those things and is not known to be written down yet. */
  ledger?: readonly LedgerLine[];
  /** Id of the stretch of play that starts now. */
  playSession: string;
}

export interface Game {
  readonly playerCount: number;
  isPresent(characterId: string): boolean;
  /** Tab holding the character, when somebody is playing it. */
  holder(characterId: string): string | null;
  /** Gives a character that is already in the world to another connection. */
  takeOver(client: Client, characterId: string, tab: string): Seat | null;
  join(client: Client, arrival: Arrival, tab: string): Seat;
  /** The character of an account that has left but is not written down yet, as it was. */
  departed(characterId: string): Omit<Arrival, 'playSession'> | null;
  tick(tick: number): void;
  /** Resolves once nobody is in the world and everyone who left is written down. Ticks have to be over. */
  drained(): Promise<void>;
}

interface Session {
  /** `null` while the character waits, with nobody playing it, for a change of hands to be written down. */
  client: Client | null;
  readonly player: Player;
  readonly characterId: string;
  readonly playSession: string;
  tab: string;
  savedTick: number;
  /** A periodic save is on its way; another would only wait behind it. */
  saving: boolean;
  intent: Intent | null;
  /** Ids the client currently knows about. */
  seen: Set<string>;
  /** What others see of the player, as of the last tick. */
  look: string;
}

interface Settlement {
  change: Change;
  outcome: WriteOutcome;
}

/** Someone who left, as they were, until that is written down. */
interface Departure {
  readonly memory: Omit<Arrival, 'playSession'>;
  readonly playSession: string;
  refusals: number;
  /** Tick to try again at, after a refusal. */
  retryTick: number;
}

export interface GameOptions {
  map: WorldMap;
  tickMs: number;
  random: () => number;
  recorder: Recorder;
}

/** When stopping there is no later, so a refused exit is tried again this many times on the spot. */
const LAST_ATTEMPTS = 3;

/** A crash loses at most this much. */
const SAVE_EVERY_MS = 30_000;

export function createGame({ map, tickMs, random, recorder }: GameOptions): Game {
  const world = createWorld(map);
  /** By character: one is in the world at most once (D4). */
  const sessions = new Map<string, Session>();
  /** Characters that left and whose last save is still on its way: until then this is the newest state. */
  const leaving = new Map<string, Departure>();
  /** What the database answered since the last tick. */
  const settlements: Settlement[] = [];
  const saveEveryTicks = Math.floor(SAVE_EVERY_MS / tickMs);
  let currentTick = 0;
  let whenDrained: (() => void) | null = null;

  function writeOf({ characterId, player }: Session): CharacterWrite {
    return { characterId, snapshot: snapshotOf(player), ledger: [...player.ledger] };
  }

  /** Lines stay with the player until they are known to be in the database, whichever write took them. */
  function forget(player: Player, { ledger }: CharacterWrite): void {
    const written = new Set(ledger);
    player.ledger = player.ledger.filter((line) => !written.has(line));
  }

  function save(session: Session): void {
    const written = writeOf(session);
    session.savedTick = currentTick;
    session.saving = true;
    void recorder.write({ characters: [written], change: null, ended: null }).then((outcome) => {
      session.saving = false;
      if (outcome === 'written') forget(session.player, written);
      if (outcome === 'stale') expel(session);
    });
  }

  function write(change: Change): void {
    const involved = change.players.flatMap((player) => sessionOf(player) ?? []);
    const characters = involved.map(writeOf);
    for (const session of involved) session.savedTick = currentTick;
    const { id, ledger } = change;
    void recorder.write({ characters, change: { id, ledger }, ended: null }).then((outcome) => {
      if (outcome === 'written') {
        involved.forEach(({ player }, index) => {
          forget(player, characters[index] as CharacterWrite);
        });
      }
      settlements.push({ change, outcome });
      if (whenDrained) settleAll();
    });
  }

  function settleAll(): void {
    for (const { change, outcome } of settlements.splice(0)) {
      const rejections = settleChange(world, change, outcome === 'written');
      for (const player of change.players) {
        const session = sessionOf(player);
        if (!session) continue;
        if (outcome === 'stale') expel(session);
        else if (!session.client) depart(session);
      }
      for (const rejection of rejections) reject(rejection);
    }
    checkDrained();
  }

  function reject({ player, seq, reason }: Rejection): void {
    const found = world.players.get(player);
    if (found) sessionOf(found)?.client?.send({ type: 'rejected', seq, reason });
  }

  function sessionOf(player: Player): Session | undefined {
    return sessions.get(characterIdOf(player.id));
  }

  /** The person is gone; the character goes too, unless something of theirs is still changing hands (D3). */
  function abandon(session: Session): void {
    session.client = null;
    session.intent = null;
    halt(session.player);
    if (!session.player.change) depart(session);
  }

  function depart(session: Session): void {
    const { characterId, player, playSession } = session;
    remove(session);
    const { x, y, stacks, xp } = snapshotOf(player);
    const memory = { characterId, name: player.name, position: { x, y }, stacks, xp, ledger: player.ledger };
    const departure = { memory, playSession, refusals: 0, retryTick: Number.POSITIVE_INFINITY };
    leaving.set(characterId, departure);
    writeDown(departure);
  }

  function writeDown(departure: Departure): void {
    const { memory, playSession } = departure;
    const { characterId, stacks, xp, ledger } = memory;
    const snapshot = { ...(memory.position as Tile), stacks, xp };
    departure.retryTick = Number.POSITIVE_INFINITY;
    const character = { characterId, snapshot, ledger: ledger ?? [] };
    void recorder.write({ characters: [character], change: null, ended: playSession }).then((outcome) => {
      const back = sessions.get(characterId);
      if (outcome === 'written' && back) forget(back.player, character);
      // They came back to a state that turned out to be wrong.
      if (outcome === 'stale' && back) expel(back);
      // Whoever came back, or left again since, carries on from this state with the same lines.
      if (leaving.get(characterId) !== departure) return;
      if (outcome === 'refused') {
        departure.refusals += 1;
        log('error', 'character.exit_refused', { character: characterId, times: departure.refusals });
        if (!whenDrained) departure.retryTick = currentTick + saveEveryTicks;
        else if (departure.refusals < LAST_ATTEMPTS) writeDown(departure);
        else leaving.delete(characterId);
      } else leaving.delete(characterId);
      checkDrained();
    });
  }

  /** What is in memory cannot be trusted, so it goes away without being written. */
  function expel(session: Session): void {
    if (sessions.get(session.characterId) !== session) return;
    log('error', 'character.expelled', { character: session.characterId });
    remove(session);
    const { client } = session;
    session.client = null;
    client?.expelled();
    checkDrained();
  }

  function remove({ characterId, player }: Session): void {
    sessions.delete(characterId);
    world.players.delete(player.id);
  }

  function checkDrained(): void {
    if (sessions.size === 0 && leaving.size === 0) whenDrained?.();
  }

  function seat(session: Session, client: Client): Seat {
    welcome(session, client);
    return {
      submit(intent) {
        if (session.client === client) session.intent = intent;
      },
      leave() {
        if (session.client === client && sessions.get(session.characterId) === session) abandon(session);
      },
    };
  }

  function takeOver(client: Client, characterId: string, tab: string): Seat | null {
    const session = sessions.get(characterId);
    if (!session) return null;
    const previous = session.client;
    // First the handover: hanging up makes the old connection leave, which must no longer count.
    session.client = client;
    session.tab = tab;
    previous?.replaced();
    session.intent = null;
    return seat(session, client);
  }

  function visibleTo(viewer: Player): Thing[] {
    return [
      ...map.nodes
        .filter(({ id }) => world.spent.has(id))
        .filter((node) => canSee(viewer, node))
        .map(asSpent),
      ...[...world.players.values()].filter((other) => canSee(viewer, other)),
      ...[...world.ground.values()].filter((item) => canSeeItem(world, viewer, item)),
    ];
  }

  function welcome(session: Session, client: Client): void {
    const { player } = session;
    const visible = visibleTo(player);
    session.seen = new Set(visible.map(({ id }) => id));
    player.news.clear();
    client.send({
      type: 'welcome',
      tick: currentTick,
      tickMs,
      self: player.id,
      entities: visible.map(toEntity),
      you: {
        inventory: view(player.inventory),
        equipment: view(player.equipment),
        window: player.window,
        skills: { ...player.xp },
        activity: viewActivity(player),
        ...(isAtBank(player) && { bank: view(player.bank) }),
      },
    });
  }

  function isAtBank({ window }: Player): boolean {
    return map.stations.some(({ id, kind }) => id === window && kind === 'bank');
  }

  /** What only the player gets to know, and only the parts that changed. */
  function news(player: Player): PrivateState | null {
    if (player.news.size === 0) return null;
    const { inventory, equipment, bank, window } = player;
    const you: PrivateState = {
      ...(player.news.has('inventory') && { inventory: view(inventory) }),
      ...(player.news.has('equipment') && { equipment: view(equipment) }),
      ...(player.news.has('bank') && isAtBank(player) && { bank: view(bank) }),
      ...(player.news.has('window') && { window }),
      ...(player.news.has('skills') && { skills: { ...player.xp } }),
      ...(player.news.has('activity') && { activity: viewActivity(player) }),
    };
    player.news.clear();
    return you;
  }

  /** What changed around `session` since the last tick, and nothing about anyone out of sight. */
  function describe(
    session: Session,
    moves: ReadonlyMap<string, ReadonlyArray<{ x: number; y: number }>>,
    changed: ReadonlySet<string>,
  ) {
    const visible = visibleTo(session.player);
    const known = session.seen;
    session.seen = new Set(visible.map(({ id }) => id));
    const message: TickMessage = { type: 'tick', tick: currentTick, enter: [], move: [], leave: [] };
    const look: NonNullable<TickMessage['look']> = [];
    for (const other of visible) {
      const steps = moves.get(other.id);
      if (!known.has(other.id)) {
        message.enter.push(toEntity(other));
        continue;
      }
      if (steps) message.move.push({ id: other.id, steps: steps.map(({ x, y }) => [x, y]) });
      if (changed.has(other.id) && isPlayer(other)) look.push({ id: other.id, ...lookOf(other) });
    }
    for (const id of known) if (!session.seen.has(id)) message.leave.push(id);
    if (look.length > 0) message.look = look;
    const you = news(session.player);
    if (you) message.you = you;
    return message;
  }

  return {
    get playerCount() {
      return sessions.size;
    },

    isPresent: (characterId) => sessions.has(characterId),
    holder(characterId) {
      const session = sessions.get(characterId);
      return session?.client ? session.tab : null;
    },
    departed: (characterId) => leaving.get(characterId)?.memory ?? null,
    takeOver,

    join(client, { characterId, name, position, stacks, xp, ledger = [], playSession }, tab) {
      const present = takeOver(client, characterId, tab);
      if (present) return present;
      const snapshot: Snapshot = { ...(position ?? birthTile(map, random)), stacks, xp };
      const session: Session = {
        client,
        player: addPlayer(world, { id: playerIdOf(characterId), name }, snapshot),
        characterId,
        playSession,
        tab,
        savedTick: currentTick,
        saving: false,
        intent: null,
        seen: new Set(),
        look: '',
      };
      session.look = JSON.stringify(lookOf(session.player));
      session.player.ledger.push(...ledger);
      sessions.set(characterId, session);
      // From here on what they were is part of what they are.
      leaving.delete(characterId);
      recorder.startPlaying(playSession, characterId);
      return seat(session, client);
    },

    tick(tick) {
      currentTick = tick;
      settleAll();
      const actions = new Map<string, Action & { seq: number }>();
      for (const { player, intent } of sessions.values()) if (intent) actions.set(player.id, intent);
      const { moves, rejections, changes, postponed } = runTick(world, {
        actions,
        random,
        newId: randomUUID,
        canChange: recorder.keepsUp,
      });
      for (const change of changes) write(change);
      for (const rejection of rejections) reject(rejection);
      const changed = new Set<string>();
      for (const session of sessions.values()) {
        const look = JSON.stringify(lookOf(session.player));
        if (look !== session.look) changed.add(session.player.id);
        session.look = look;
      }
      for (const session of [...sessions.values()]) {
        const { client, intent, player } = session;
        if (client) {
          const message = describe(session, moves, changed);
          if (intent && !postponed.has(player.id)) {
            message.ack = intent.seq;
            session.intent = null;
          }
          client.send(message);
        }
        const due = currentTick - session.savedTick >= saveEveryTicks;
        if (due && !session.saving && !player.change) save(session);
      }
      for (const departure of leaving.values()) if (currentTick >= departure.retryTick) writeDown(departure);
    },

    drained() {
      return new Promise((resolve) => {
        whenDrained = resolve;
        for (const departure of leaving.values()) if (departure.refusals > 0) writeDown(departure);
        settleAll();
      });
    },
  };
}

type Spent = Extract<Entity, { kind: 'spent' }>;
/** Whatever can be in sight. */
type Thing = Player | GroundItem | Spent;

function isPlayer(thing: Thing): thing is Player {
  return 'inventory' in thing;
}

function asSpent({ id, x, y }: ResourceNode): Spent {
  return { id: `n${id}`, kind: 'spent', x, y, node: id };
}

function toEntity(thing: Thing): Entity {
  if (!isPlayer(thing) && 'kind' in thing) return thing;
  const { id, x, y } = thing;
  if (isPlayer(thing)) return { id, kind: 'player', x, y, name: thing.name, look: lookOf(thing) };
  return { id, kind: 'item', x, y, item: thing.item, quantity: thing.quantity };
}

/** Only what has a shape to show; the rest is the wearer's business. */
function lookOf(player: Player): Look {
  const shown = (slot: 'weapon' | 'shield') => {
    const item = player.equipment.slots[EQUIPMENT_SLOTS.indexOf(slot)]?.item;
    return item && items[item]?.model ? item : null;
  };
  return { weapon: shown('weapon'), shield: shown('shield'), doing: workingAt(player) };
}

function viewActivity({ activity }: Player): PrivateState['activity'] {
  if (!activity) return null;
  if (activity.kind === 'gather') return { kind: 'gather', node: activity.node, waiting: activity.waiting };
  const { recipe, done, total } = activity;
  return { kind: 'produce', recipe, done, total };
}

function view({ slots, leaving, arriving }: Container): Held[] {
  return slots.flatMap((stack, slot): Held[] => {
    const coming = arriving[slot];
    const shown = stack ?? coming;
    if (!shown) return [];
    const locked = leaving[slot] || coming;
    return [{ slot, item: shown.item, quantity: shown.quantity, ...(locked && { locked: true as const }) }];
  });
}
