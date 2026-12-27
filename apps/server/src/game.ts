import type { WorldMap } from '@rpg/content';
import type { Entity, Intent, ServerMessage, TickMessage } from '@rpg/protocol';
import { type Action, addPlayer, canSee, createWorld, type Player, runTick } from '@rpg/rules';
import type { Position } from './save-queue.ts';

/** What the game needs from whoever is playing: a browser, or a test. */
export interface Client {
  send(message: ServerMessage): void;
  /** Another connection took this player over. */
  replaced(): void;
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
  /** Where it was last saved. */
  position: { x: number; y: number } | null;
  version: number;
  /** Id of the stretch of play that starts now. */
  playSession: string;
}

/** Where the game reports what has to be written down. */
export interface Recorder {
  position(characterId: string, position: Position): void;
  startPlaying(playSession: string, characterId: string): void;
  stopPlaying(playSession: string): void;
}

export interface Game {
  readonly playerCount: number;
  /** Tab holding the character, when it is in the world. */
  holder(characterId: string): string | null;
  /** Gives a character that is already in the world to another connection. */
  takeOver(client: Client, characterId: string, tab: string): Seat | null;
  join(client: Client, arrival: Arrival, tab: string): Seat;
  tick(tick: number): void;
  /** Records where everyone is, as when the server is about to stop. */
  saveAll(): void;
}

interface Session {
  client: Client;
  readonly player: Player;
  readonly characterId: string;
  readonly playSession: string;
  tab: string;
  version: number;
  savedTick: number;
  intent: Intent | null;
  /** Ids the client currently knows about. */
  seen: Set<string>;
}

export interface GameOptions {
  map: WorldMap;
  tickMs: number;
  random: () => number;
  recorder: Recorder;
}

/** A crash loses at most this much. */
const SAVE_EVERY_MS = 30_000;

export function createGame({ map, tickMs, random, recorder }: GameOptions): Game {
  const world = createWorld(map);
  /** By character: one is in the world at most once (D4). */
  const sessions = new Map<string, Session>();
  const saveEveryTicks = Math.floor(SAVE_EVERY_MS / tickMs);
  let currentTick = 0;

  function save(session: Session): void {
    const { x, y } = session.player;
    session.savedTick = currentTick;
    recorder.position(session.characterId, { x, y, version: ++session.version });
  }

  function seat(session: Session, client: Client): Seat {
    welcome(session);
    return {
      submit(intent) {
        if (session.client === client) session.intent = intent;
      },
      leave() {
        if (session.client !== client || sessions.get(session.characterId) !== session) return;
        sessions.delete(session.characterId);
        world.players.delete(session.player.id);
        save(session);
        recorder.stopPlaying(session.playSession);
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
    previous.replaced();
    session.intent = null;
    return seat(session, client);
  }

  function visibleTo(viewer: Player): Player[] {
    return [...world.players.values()].filter((other) => canSee(viewer, other));
  }

  function welcome(session: Session): void {
    const visible = visibleTo(session.player);
    session.seen = new Set(visible.map(({ id }) => id));
    session.client.send({
      type: 'welcome',
      tick: currentTick,
      tickMs,
      self: session.player.id,
      entities: visible.map(toEntity),
    });
  }

  /** What changed around `session` since the last tick, and nothing about anyone out of sight. */
  function describe(session: Session, moves: ReadonlyMap<string, ReadonlyArray<{ x: number; y: number }>>) {
    const visible = visibleTo(session.player);
    const known = session.seen;
    session.seen = new Set(visible.map(({ id }) => id));
    const message: TickMessage = { type: 'tick', tick: currentTick, enter: [], move: [], leave: [] };
    for (const other of visible) {
      const steps = moves.get(other.id);
      if (!known.has(other.id)) message.enter.push(toEntity(other));
      else if (steps) message.move.push({ id: other.id, steps: steps.map(({ x, y }) => [x, y]) });
    }
    for (const id of known) if (!session.seen.has(id)) message.leave.push(id);
    return message;
  }

  return {
    get playerCount() {
      return sessions.size;
    },

    holder: (characterId) => sessions.get(characterId)?.tab ?? null,
    takeOver,

    join(client, { characterId, name, position, version, playSession }, tab) {
      const present = takeOver(client, characterId, tab);
      if (present) return present;
      const player = addPlayer(world, { id: `p${characterId}`, name, at: position }, random);
      const session: Session = {
        client,
        player,
        characterId,
        playSession,
        tab,
        version,
        savedTick: currentTick,
        intent: null,
        seen: new Set(),
      };
      sessions.set(characterId, session);
      recorder.startPlaying(playSession, characterId);
      return seat(session, client);
    },

    saveAll() {
      for (const session of sessions.values()) save(session);
    },

    tick(tick) {
      currentTick = tick;
      const actions = new Map<string, Action>();
      for (const { player, intent } of sessions.values()) if (intent) actions.set(player.id, intent);
      const { moves, rejections } = runTick(world, actions);
      for (const session of sessions.values()) {
        const { client, intent, player } = session;
        session.intent = null;
        const message = describe(session, moves);
        if (intent) {
          message.ack = intent.seq;
          const reason = rejections.get(player.id);
          if (reason) client.send({ type: 'rejected', seq: intent.seq, reason });
        }
        client.send(message);
        if (currentTick - session.savedTick >= saveEveryTicks) save(session);
      }
    },
  };
}

function toEntity({ id, name, x, y }: Player): Entity {
  return { id, kind: 'player', x, y, name };
}
