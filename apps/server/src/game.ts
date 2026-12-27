import type { WorldMap } from '@rpg/content';
import type { Entity, Intent, ServerMessage, TickMessage } from '@rpg/protocol';
import { type Action, addPlayer, canSee, createWorld, type Player, runTick } from '@rpg/rules';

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

export interface Game {
  readonly playerCount: number;
  join(client: Client, tab: string): Seat;
  tick(tick: number): void;
}

interface Session {
  client: Client;
  readonly player: Player;
  intent: Intent | null;
  /** Ids the client currently knows about. */
  seen: Set<string>;
}

export interface GameOptions {
  map: WorldMap;
  tickMs: number;
  random: () => number;
}

export function createGame({ map, tickMs, random }: GameOptions): Game {
  const world = createWorld(map);
  /** By tab: a page that lost its connection comes back to the same player instead of leaving a ghost. */
  const sessions = new Map<string, Session>();
  let currentTick = 0;
  let nextId = 1;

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

    join(client, tab) {
      let session = sessions.get(tab);
      if (session) {
        const previous = session.client;
        // First the handover: hanging up makes the old connection leave, which must no longer count.
        session.client = client;
        previous.replaced();
        session.intent = null;
      } else {
        session = { client, player: addPlayer(world, `p${nextId++}`, random), intent: null, seen: new Set() };
        sessions.set(tab, session);
      }
      welcome(session);
      const joined = session;
      return {
        submit(intent) {
          if (joined.client === client) joined.intent = intent;
        },
        leave() {
          if (joined.client !== client) return;
          sessions.delete(tab);
          world.players.delete(joined.player.id);
        },
      };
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
      }
    },
  };
}

function toEntity({ id, x, y }: Player): Entity {
  return { id, kind: 'player', x, y };
}
