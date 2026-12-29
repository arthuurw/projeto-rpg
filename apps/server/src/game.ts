import { randomUUID } from 'node:crypto';
import {
  type Appearance,
  EQUIPMENT_SLOTS,
  type EquipmentSlot,
  type ResourceNode,
  type Tile,
  type WorldMap,
} from '@rpg/content';
import type { Entity, Held, Intent, Look, PrivateState, ServerMessage, TickMessage } from '@rpg/protocol';
import {
  type Action,
  addPlayer,
  birthTile,
  type Change,
  type Container,
  canSee,
  canSeeItem,
  createGrave,
  createWorld,
  endExchange,
  type Grave,
  type GroundItem,
  type Hit,
  halt,
  isDead,
  isInCombat,
  type LedgerLine,
  type Monster,
  maxHealth,
  type Offer,
  offered,
  outcome as outcomeOf,
  type Player,
  type Rejection,
  runTick,
  type Snapshot,
  settleChange,
  sidesOf,
  snapshotOf,
  workingAt,
} from '@rpg/rules';
import type { CharacterWrite } from './db/characters.ts';
import type { GraveWrite, LoadedGrave } from './db/graves.ts';
import type { OffersByCharacter } from './db/market.ts';
import type { Tally } from './db/operation.ts';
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
  /** Lets everyone in sight hear it on the next tick. Returns where it was said, or `null` if nowhere. */
  say(text: string): { x: number; y: number } | null;
  /** Takes the player out of the world, unless another connection has taken it over. */
  leave(): void;
}

/** What the game needs to know about the character entering the world. */
export interface Arrival extends Omit<Snapshot, 'x' | 'y'> {
  characterId: string;
  name: string;
  /** Where it was last saved; `null` for someone who has never been in the world. */
  position: { x: number; y: number } | null;
  /** What they chose to look like; `null` for whoever never did. */
  appearance: Appearance | null;
  /** Offers in the market that still hold or owe something. */
  offers?: readonly Offer[];
  /** What happened to those things and is not known to be written down yet. */
  ledger?: readonly LedgerLine[];
  /** Id of the stretch of play that starts now. */
  playSession: string;
}

export interface Game {
  readonly playerCount: number;
  /** Whether something of somebody could not be written down on stopping. */
  readonly lostSomething: boolean;
  /** What happened since the last time it was asked, for the numbers of the day. */
  takeTallies(): Tally[];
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
  /** `null` while the character waits, with nobody playing it, for a fight or a change of hands to end. */
  client: Client | null;
  readonly player: Player;
  readonly characterId: string;
  readonly playSession: string;
  tab: string;
  /** Tick at which the person was gone. */
  abandonedTick: number;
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
  /** Whether trading is turned off for now. */
  tradesOff?: () => boolean;
  /** Whether the market takes no new offers for now. */
  marketOff?: () => boolean;
  /** Whether nobody can come into the world for now. */
  entranceClosed?: () => boolean;
  /** What was left behind before the server started. */
  graves?: readonly LoadedGrave[];
}

/** Between writes of the time given back to graves while the entrance is closed. */
const EXTENSION_TICKS = 50;

/** What moves a trade forward; leaving one is always possible. */
const TRADING: ReadonlySet<Intent['action']> = new Set(['trade', 'offer', 'confirm']);

/** When stopping there is no later, so a refused exit is tried again this many times on the spot. */
const LAST_ATTEMPTS = 3;

/** Someone gone in the middle of a fight can be hurt for this long at most. */
const MOST_LINGERING_MS = 60_000;

/** A crash loses at most this much. */
const SAVE_EVERY_MS = 30_000;

export function createGame({
  map,
  tickMs,
  random,
  recorder,
  tradesOff = () => false,
  marketOff = () => false,
  entranceClosed = () => false,
  graves = [],
}: GameOptions): Game {
  const world = createWorld(map);
  for (const { id, characterId, x, y, lastsMs, stacks } of graves) {
    const expiresAt = Math.ceil(lastsMs / tickMs);
    world.graves.set(id, createGrave({ id, owner: playerIdOf(characterId), x, y, expiresAt }, [...stacks]));
  }
  /** By character: one is in the world at most once (D4). */
  const sessions = new Map<string, Session>();
  /** What each player in the world chose to look like; the rules know nothing about it (D9). */
  const appearances = new Map<string, Appearance | null>();
  /** Characters that left and whose last save is still on its way: until then this is the newest state. */
  const leaving = new Map<string, Departure>();
  /** What the database answered since the last tick. */
  const settlements: Settlement[] = [];
  const lingeringTicks = Math.floor(MOST_LINGERING_MS / tickMs);
  const saveEveryTicks = Math.floor(SAVE_EVERY_MS / tickMs);
  /** Offers as the database has them now, to be heard on the next tick. */
  const offerNews: OffersByCharacter[] = [];
  /** Since the last tick. */
  let speeches: Array<{ speaker: Player; text: string }> = [];
  /** Deaths by monster, and ticks at each skill. */
  const deaths = new Map<string, number>();
  const skillTicks = new Map<string, number>();
  let lostSomething = false;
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

  /** The time given back while nothing could be written goes to the database as soon as it can. */
  function writeExtensions(): void {
    if (!recorder.keepsUp) return;
    // It goes on for as long as the entrance is closed: once in a while is enough.
    if (entranceClosed() && !whenDrained && world.now % EXTENSION_TICKS !== 0) return;
    const extended = [...world.graves.values()].filter((grave) => grave.extended);
    if (extended.length === 0) return;
    for (const grave of extended) grave.extended = false;
    recorder.extendGraves(
      extended.map(({ id, expiresAt }) => ({ id, lastsMs: Math.max(0, expiresAt - world.now) * tickMs })),
    );
  }

  /** The grave as it will be if the change under way succeeds. */
  function writeOfGrave({ id, owner, x, y, expiresAt, contents }: Grave): GraveWrite {
    const stacks = outcomeOf(contents).flatMap((stack) => stack ?? []);
    return { id, characterId: characterIdOf(owner), x, y, lastsMs: (expiresAt - world.now) * tickMs, stacks };
  }

  function save(session: Session): void {
    const written = writeOf(session);
    session.savedTick = currentTick;
    session.saving = true;
    void recorder.write({ characters: [written], change: null, grave: null, ended: null }).then((outcome) => {
      session.saving = false;
      if (outcome === 'written') forget(session.player, written);
      if (outcome === 'stale') expel(session);
    });
  }

  function write(change: Change): void {
    const involved = change.players.flatMap((player) => sessionOf(player) ?? []);
    // One side alone would be written down as if the other had given or received what it did not.
    if (involved.length < change.players.length) {
      log('error', 'change.incomplete', { change: change.id });
      settlements.push({ change, outcome: 'refused' });
      return;
    }
    const characters = involved.map(writeOf);
    for (const session of involved) session.savedTick = currentTick;
    const { id, ledger } = change;
    const grave = change.grave && writeOfGrave(change.grave);
    const market = change.market && {
      op: change.market,
      tell: (offers: OffersByCharacter) => void offerNews.push(offers),
    };
    const request = { characters, change: { id, ledger }, grave, ended: null, ...(market && { market }) };
    void recorder.write(request).then((outcome) => {
      if (outcome === 'written') {
        involved.forEach(({ player }, index) => {
          forget(player, characters[index] as CharacterWrite);
        });
      }
      // What was believed about the offers was wrong, or nothing would have refused it.
      if (market && outcome === 'refused') for (const { characterId } of involved) refreshOffers(characterId);
      settlements.push({ change, outcome });
      if (whenDrained) settleAll();
    });
  }

  function refreshOffers(characterId: string): void {
    recorder.offersOf(characterId).then(
      (offers) => void offerNews.push(new Map([[characterId, offers]])),
      (error: unknown) => log('warn', 'market.not_read', { character: characterId, message: String(error) }),
    );
  }

  /** Whoever is in the world, or on the way out, gets their offers as the database has them. */
  function hearOffers(): void {
    for (const news of offerNews.splice(0)) {
      for (const [characterId, offers] of news) {
        const departure = leaving.get(characterId);
        if (departure) departure.memory.offers = offers;
        const player = sessions.get(characterId)?.player;
        if (!player) continue;
        player.offers = offers;
        player.news.add('market');
      }
    }
  }

  function atMarket({ window }: Player): boolean {
    return map.stations.some(({ id, kind }) => id === window && kind === 'market');
  }

  function viewMarket({ offers }: Player): NonNullable<PrivateState['market']> {
    return {
      open: !marketOff(),
      offers: offers.map(({ gross, tax, ...offer }) => offer),
    };
  }

  /** Prices are looked up outside the tick, and told when they come. */
  function browse(session: Session, item: string, seq: number): void {
    const { client, player } = session;
    if (!client) return;
    const refusal = !atMarket(player) ? 'not_there' : marketOff() ? 'switched_off' : null;
    if (refusal) {
      client.send({ type: 'rejected', seq, reason: refusal });
      return;
    }
    recorder.book(item).then(
      (book) => session.client?.send({ type: 'book', item, ...book }),
      (error: unknown) => log('warn', 'market.not_read', { message: String(error) }),
    );
  }

  function settleAll(): void {
    for (const { change, outcome } of settlements.splice(0)) {
      const rejections = settleChange(world, change, outcome === 'written');
      for (const player of change.players) {
        const session = sessionOf(player);
        if (!session) continue;
        if (outcome === 'stale') expel(session);
        else if (!session.client && mayLeave(session)) depart(session);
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

  /** The person is gone; the character goes too, as soon as nothing holds it. */
  function abandon(session: Session): void {
    session.client = null;
    session.intent = null;
    session.abandonedTick = currentTick;
    session.player.away = true;
    halt(session.player);
    if (mayLeave(session)) depart(session);
  }

  /**
   * Not while something of theirs is changing hands (D3), nor to run from a fight or from a death. When the
   * server is stopping nothing else will happen to them: a death still to be seen to is written as such.
   */
  function mayLeave({ player, abandonedTick }: Session): boolean {
    if (player.change) return false;
    if (whenDrained) return true;
    if (isDead(player)) return false;
    return !isInCombat(world, player) || currentTick - abandonedTick >= lingeringTicks;
  }

  function depart(session: Session): void {
    const { characterId, player, playSession } = session;
    const appearance = appearances.get(player.id) ?? null;
    remove(session);
    const { x, y, ...rest } = snapshotOf(player);
    const memory = {
      ...rest,
      characterId,
      name: player.name,
      position: { x, y },
      appearance,
      offers: player.offers,
      ledger: player.ledger,
    };
    const departure = { memory, playSession, refusals: 0, retryTick: Number.POSITIVE_INFINITY };
    leaving.set(characterId, departure);
    writeDown(departure);
  }

  function writeDown(departure: Departure): void {
    const { memory, playSession } = departure;
    const { characterId, stacks, xp, health, style, quests, fellAway, ledger } = memory;
    const snapshot = { ...(memory.position as Tile), stacks, xp, health, style, quests, fellAway };
    departure.retryTick = Number.POSITIVE_INFINITY;
    const character = { characterId, snapshot, ledger: ledger ?? [] };
    void recorder
      .write({ characters: [character], change: null, grave: null, ended: playSession })
      .then((outcome) => {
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
          else {
            lostSomething = true;
            leaving.delete(characterId);
          }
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

  function count({ hits }: { hits: readonly Hit[] }): void {
    for (const { by, health } of hits) {
      const monster = world.monsters.get(by);
      if (monster && health === 0) deaths.set(monster.kind, (deaths.get(monster.kind) ?? 0) + 1);
    }
    for (const { client, player } of sessions.values()) {
      const skill = workingAt(player) ?? (isInCombat(world, player) ? player.style : null);
      if (client && skill) skillTicks.set(skill, (skillTicks.get(skill) ?? 0) + 1);
    }
  }

  function remove({ characterId, player }: Session): void {
    // Whoever is no longer in the world has nothing to agree to.
    endExchange(player, 'cancelled');
    sessions.delete(characterId);
    world.players.delete(player.id);
    appearances.delete(player.id);
  }

  function seenAs(player: Player): Look {
    return lookOf(player, appearances.get(player.id) ?? null);
  }
  const entityOf = (thing: Thing) => toEntity(thing, seenAs);

  function checkDrained(): void {
    if (sessions.size === 0 && leaving.size === 0) whenDrained?.();
  }

  function seat(session: Session, client: Client): Seat {
    welcome(session, client);
    return {
      submit(intent) {
        if (session.client === client) session.intent = intent;
      },
      say(text) {
        const { player } = session;
        if (session.client !== client || sessions.get(session.characterId) !== session) return null;
        speeches.push({ speaker: player, text });
        return { x: player.x, y: player.y };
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
    session.player.away = false;
    // Whoever opens another page has not seen what was agreed in the first.
    endExchange(session.player, 'cancelled');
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
      ...[...world.monsters.values()].filter((other) => other.returnsAt === null && canSee(viewer, other)),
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
      entities: visible.map(entityOf),
      you: {
        inventory: view(player.inventory),
        equipment: view(player.equipment),
        window: player.window,
        skills: { ...player.xp },
        activity: viewActivity(player),
        health: viewHealth(player),
        style: player.style,
        graves: viewGraves(player),
        asked: viewAsked(player),
        quests: viewQuests(player),
        ...(player.fellAway && { fell: player.fellAway }),
        ...(isAtBank(player) && { bank: view(player.bank) }),
        ...(atMarket(player) && { market: viewMarket(player) }),
      },
    });
    player.fellAway = null;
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
      ...((player.news.has('market') || player.news.has('window')) &&
        atMarket(player) && { market: viewMarket(player) }),
      ...(player.news.has('skills') && { skills: { ...player.xp } }),
      ...(player.news.has('activity') && { activity: viewActivity(player) }),
      ...(player.news.has('health') && { health: viewHealth(player) }),
      ...(player.news.has('style') && { style: player.style }),
      ...(player.news.has('graves') && { graves: viewGraves(player) }),
      ...(player.news.has('asked') && { asked: viewAsked(player) }),
      ...(player.news.has('quests') && { quests: viewQuests(player) }),
      ...(player.news.has('trade') && viewTrade(player)),
    };
    player.news.clear();
    return you;
  }

  function viewGraves({ id: owner }: Player): NonNullable<PrivateState['graves']> {
    const own = [...world.graves.values()].filter((grave) => grave.owner === owner);
    return own.map(({ id, x, y, expiresAt, contents }) => ({
      id,
      x,
      y,
      // The world counts its own ticks; people are told in those of the server.
      expiresAt: currentTick + Math.max(0, expiresAt - world.now),
      items: contents.slots.flatMap((stack) => (stack ? [{ ...stack }] : [])),
    }));
  }

  /** What changed around `session` since the last tick, and nothing about anyone out of sight. */
  function describe(
    session: Session,
    moves: ReadonlyMap<string, ReadonlyArray<{ x: number; y: number }>>,
    changed: ReadonlySet<string>,
    reborn: ReadonlySet<string>,
    hits: readonly Hit[],
  ) {
    const visible = visibleTo(session.player);
    const known = session.seen;
    session.seen = new Set(visible.map(({ id }) => id));
    const message: TickMessage = { type: 'tick', tick: currentTick, enter: [], move: [], leave: [] };
    const look: NonNullable<TickMessage['look']> = [];
    for (const other of visible) {
      const steps = moves.get(other.id);
      if (!known.has(other.id) || reborn.has(other.id)) {
        message.enter.push(entityOf(other));
        continue;
      }
      if (steps) message.move.push({ id: other.id, steps: steps.map(({ x, y }) => [x, y]) });
      if (changed.has(other.id) && isPlayer(other)) look.push({ id: other.id, ...seenAs(other) });
    }
    for (const id of known) if (!session.seen.has(id)) message.leave.push(id);
    if (look.length > 0) message.look = look;
    const seen = hits.filter(({ by, target }) => known.has(by) || known.has(target));
    if (seen.length > 0) message.hits = seen;
    const heard = speeches.filter(({ speaker }) => canSee(session.player, speaker));
    if (heard.length > 0) {
      message.said = heard.map(({ speaker: { id, name }, text }) => ({ id, name, text }));
    }
    const you = news(session.player);
    if (you) message.you = you;
    return message;
  }

  return {
    get playerCount() {
      return sessions.size;
    },
    get lostSomething() {
      return lostSomething;
    },
    takeTallies() {
      const seconds = [...skillTicks].map(
        ([key, ticks]): Tally => ({
          kind: 'skill_seconds',
          key,
          value: Math.round((ticks * tickMs) / 1000),
        }),
      );
      const fallen = [...deaths].map(([key, value]): Tally => ({ kind: 'death', key, value }));
      skillTicks.clear();
      deaths.clear();
      return [...seconds, ...fallen];
    },

    isPresent: (characterId) => sessions.has(characterId),
    holder(characterId) {
      const session = sessions.get(characterId);
      return session?.client ? session.tab : null;
    },
    departed: (characterId) => leaving.get(characterId)?.memory ?? null,
    takeOver,

    join(client, arrival, tab) {
      const { characterId, name, position, appearance, offers = [], ledger = [], playSession } = arrival;
      const present = takeOver(client, characterId, tab);
      if (present) return present;
      const { stacks, xp, health, style, quests, fellAway } = arrival;
      const snapshot = {
        ...(position ?? birthTile(map, random)),
        stacks,
        xp,
        health,
        style,
        quests,
        fellAway,
      };
      const session: Session = {
        client,
        player: addPlayer(world, { id: playerIdOf(characterId), name }, snapshot),
        characterId,
        playSession,
        tab,
        abandonedTick: 0,
        savedTick: currentTick,
        saving: false,
        intent: null,
        seen: new Set(),
        look: '',
      };
      appearances.set(session.player.id, appearance);
      session.player.offers = offers;
      session.look = JSON.stringify(seenAs(session.player));
      session.player.ledger.push(...ledger);
      sessions.set(characterId, session);
      // From here on what they were is part of what they are.
      leaving.delete(characterId);
      recorder.startPlaying(playSession, characterId);
      return seat(session, client);
    },

    tick(tick) {
      currentTick = tick;
      hearOffers();
      settleAll();
      const actions = new Map<string, Action & { seq: number }>();
      for (const { player, intent, client } of sessions.values()) {
        if (!intent) continue;
        if (
          (tradesOff() && TRADING.has(intent.action)) ||
          (marketOff() && intent.action === 'create_offer')
        ) {
          client?.send({ type: 'rejected', seq: intent.seq, reason: 'switched_off' });
        } else if (intent.action !== 'browse') actions.set(player.id, intent);
      }
      const { moves, rejections, changes, postponed, hits } = runTick(world, {
        actions,
        random,
        newId: randomUUID,
        canChange: recorder.keepsUp,
        holdGraves: entranceClosed(),
      });
      for (const change of changes) write(change);
      for (const session of sessions.values()) {
        const { intent, player } = session;
        if (intent?.action === 'browse') browse(session, intent.item, intent.seq);
        // Read again on the way in, in case something crossed while nobody was listening.
        if (player.news.has('window') && atMarket(player)) refreshOffers(session.characterId);
      }
      count({ hits });
      writeExtensions();
      for (const rejection of rejections) reject(rejection);
      const changed = new Set<string>();
      for (const session of sessions.values()) {
        const look = JSON.stringify(seenAs(session.player));
        if (look !== session.look) changed.add(session.player.id);
        session.look = look;
      }
      const reborn = new Set<string>();
      for (const player of world.players.values()) {
        if (player.reborn) reborn.add(player.id);
        player.reborn = false;
      }
      for (const session of [...sessions.values()]) {
        const { client, intent, player } = session;
        if (client) {
          const message = describe(session, moves, changed, reborn, hits);
          if (intent && !postponed.has(player.id)) {
            message.ack = intent.seq;
            session.intent = null;
          }
          client.send(message);
        } else if (mayLeave(session)) {
          depart(session);
          continue;
        }
        const due = currentTick - session.savedTick >= saveEveryTicks;
        if (due && !session.saving && !player.change) save(session);
      }
      speeches = [];
      for (const departure of leaving.values()) if (currentTick >= departure.retryTick) writeDown(departure);
    },

    drained() {
      return new Promise((resolve) => {
        whenDrained = resolve;
        writeExtensions();
        for (const departure of leaving.values()) if (departure.refusals > 0) writeDown(departure);
        // Nothing goes on in the world any more, so there is no fight to wait for.
        for (const session of [...sessions.values()])
          if (!session.client && mayLeave(session)) depart(session);
        settleAll();
      });
    },
  };
}

type Spent = Extract<Entity, { kind: 'spent' }>;
/** Whatever can be in sight. */
type Thing = Player | Monster | GroundItem | Spent;

function isPlayer(thing: Thing): thing is Player {
  return 'inventory' in thing;
}

function asSpent({ id, x, y }: ResourceNode): Spent {
  return { id: `n${id}`, kind: 'spent', x, y, node: id };
}

function isMonster(thing: Thing): thing is Monster {
  return 'home' in thing;
}

function toEntity(thing: Thing, lookOf: (player: Player) => Look): Entity {
  if (isMonster(thing)) {
    const { id, kind: monster, x, y, health } = thing;
    return { id, kind: 'monster', x, y, monster, health };
  }
  if (!isPlayer(thing) && 'kind' in thing) return thing;
  const { id, x, y } = thing;
  if (isPlayer(thing)) return { id, kind: 'player', x, y, name: thing.name, look: lookOf(thing) };
  return { id, kind: 'item', x, y, item: thing.item, quantity: thing.quantity };
}

function lookOf(player: Player, appearance: Appearance | null): Look {
  const shown = (slot: EquipmentSlot) => player.equipment.slots[EQUIPMENT_SLOTS.indexOf(slot)]?.item ?? null;
  return {
    weapon: shown('weapon'),
    shield: shown('shield'),
    head: shown('head'),
    body: shown('body'),
    doing: isDead(player) ? 'dead' : workingAt(player),
    appearance,
  };
}

function viewQuests({ quests }: Player): NonNullable<PrivateState['quests']> {
  return Object.entries(quests).map(([quest, progress]) => ({ quest, ...progress }));
}

function viewAsked({ asked }: Player): PrivateState['asked'] {
  return asked && { id: asked.by, name: asked.name };
}

function viewTrade(player: Player): Pick<PrivateState, 'trade'> {
  const { exchange, exchangeEnd } = player;
  if (!exchange) return exchangeEnd ? { trade: { state: exchangeEnd } } : {};
  const [own, other] = sidesOf(exchange, player);
  return {
    trade: {
      state: 'open',
      with: other.player.name,
      stage: exchange.stage,
      revision: exchange.revision,
      mine: offered(own),
      theirs: offered(other),
      confirmed: { mine: own.confirmed, theirs: other.confirmed },
      changed: own.unseen,
      noRoom: exchange.noRoom === null ? null : exchange.noRoom === player.id ? 'mine' : 'theirs',
    },
  };
}

function viewHealth({ health, xp }: Player): { now: number; max: number } {
  return { now: health, max: maxHealth(xp) };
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
