import { monsters, QUEST_DONE, resources, type Skill } from '@rpg/content';
import type { Entity, Held, Look, MarketBook, PrivateState, ServerMessage, TickMessage } from '@rpg/protocol';
import { levelAt } from '@rpg/rules';
import { Motion } from './motion.ts';

export interface EntityState {
  readonly id: string;
  readonly name: string;
  /** Tile the server last confirmed. */
  x: number;
  y: number;
  look: Look;
  /** Key of the kind of monster; `null` for people. */
  readonly monster: string | null;
  /** As of the last blow seen; `null` while nothing is known. */
  health: { now: number; max: number } | null;
  readonly motion: Motion;
}

export type Activity = NonNullable<PrivateState['activity']>;

/** With those in it as they were when it was heard: by the time it is drawn they may be gone, or elsewhere. */
export type Hit = NonNullable<TickMessage['hits']>[number] & {
  striker: EntityState | undefined;
  struck: EntityState | undefined;
};
/** Something to be heard once. */
export type Noise =
  | { kind: 'blow'; hit: Hit }
  | { kind: 'gathered' | 'level' | 'coins' | 'item' | 'death' | 'quest' | 'said' }
  /** Somebody new wants to trade. */
  | { kind: 'asked'; by: string };
export type Speech = NonNullable<TickMessage['said']>[number];
export type Grave = NonNullable<PrivateState['graves']>[number];

/** Skills that take something out of the world. */
const GATHERING: ReadonlySet<string> = new Set<Skill>(Object.values(resources).map(({ skill }) => skill));

/** What a quest pays with, and has sounds of its own. */
const REWARDS: ReadonlySet<Noise['kind']> = new Set(['coins', 'item', 'level']);

export type GroundItem = Extract<Entity, { kind: 'item' }>;

/** What the server has told this page about the world around the player. */
export class WorldState {
  tick = 0;
  selfId = '';
  /** People and monsters in sight. */
  readonly entities = new Map<string, EntityState>();
  /** Things lying in sight. */
  readonly ground = new Map<string, GroundItem>();
  /** Veins in sight with nothing to give for now, by the id the server gave them. */
  readonly spent = new Map<string, string>();
  inventory: readonly Held[] = [];
  equipment: readonly Held[] = [];
  bank: readonly Held[] = [];
  /** Own offers, and whether new ones are taken, as of when the market's window was last open. */
  market: PrivateState['market'];
  /** The prices last asked for. */
  book: MarketBook | undefined;
  /** Station whose window is open. */
  window: string | null = null;
  /** Experience by skill. */
  skills: Readonly<Record<string, number>> = {};
  activity: Activity | null = null;
  health = { now: 0, max: 0 };
  /** What fighting trains. */
  style = '';
  graves: readonly Grave[] = [];
  trade: PrivateState['trade'];
  /** Accepted by the player. */
  quests: NonNullable<PrivateState['quests']> = [];
  /** Who wants to trade with the player. */
  asked: { id: string; name: string } | null = null;
  /** Everything heard since the page was opened. */
  readonly chat: Speech[] = [];
  /** Blows since someone last looked, for them to empty. */
  readonly hits: Hit[] = [];
  /** Experience earned since someone last looked, for them to empty. */
  readonly gains: Array<{ skill: string; before: number; after: number }> = [];
  /** Gains worth showing on the character, for whoever draws it to empty. */
  readonly glows: Array<'gathered' | 'level'> = [];
  /** Everything with a sound of its own, for whoever plays them to empty. */
  readonly noises: Noise[] = [];
  /** How trades ended, to be told. */
  readonly endedTrades: Array<'done' | 'failed' | 'cancelled'> = [];
  /** Deaths to be told, each with whether it left a new grave. */
  readonly deaths: Array<{ grave: boolean }> = [];
  /** What a death while nobody was here left behind; to be told once. */
  fellAway: 'nothing' | 'grave' | null = null;
  /** Graves there were when death came; `null` for the living. The new one arrives with the way back. */
  private gravesBefore: ReadonlySet<string> | null = null;
  /** When the game is going to stop, by `performance.now()`. */
  maintenanceAt: number | null = null;
  /** Grows whenever something only the player knows changes, so that panels know when to redraw. */
  revision = 0;
  tickMs = 600;

  get self(): EntityState | undefined {
    return this.entities.get(this.selfId);
  }

  apply(message: ServerMessage): void {
    switch (message.type) {
      case 'book':
        this.book = message;
        this.revision += 1;
        break;
      case 'maintenance':
        this.maintenanceAt = message.inMs === null ? null : performance.now() + message.inMs;
        break;
      case 'welcome':
        this.entities.clear();
        this.ground.clear();
        this.spent.clear();
        this.trade = undefined;
        this.market = undefined;
        this.book = undefined;
        // Told again right after this when there still is one.
        this.maintenanceAt = null;
        this.selfId = message.self;
        this.tick = message.tick;
        this.tickMs = message.tickMs;
        for (const entity of message.entities) this.add(entity);
        this.learn(message.you);
        break;
      case 'tick': {
        this.tick = message.tick;
        // Whoever falls leaves in the same news as the blow.
        const before = new Map(this.entities);
        for (const id of message.leave) {
          this.entities.delete(id);
          this.ground.delete(id);
          this.spent.delete(id);
        }
        for (const entity of message.enter) this.add(entity);
        for (const hit of message.hits ?? []) {
          const entity = this.entities.get(hit.target);
          if (entity) entity.health = { now: hit.health, max: hit.max };
          const who = (id: string) => before.get(id) ?? this.entities.get(id);
          const seen = { ...hit, striker: who(hit.by), struck: who(hit.target) };
          this.hits.push(seen);
          this.noises.push({ kind: 'blow', hit: seen });
        }
        this.chat.push(...(message.said ?? []));
        for (const { id, steps } of message.move) {
          const entity = this.entities.get(id);
          const last = steps.at(-1);
          if (!entity || !last) continue;
          [entity.x, entity.y] = last;
          entity.motion.push(
            steps.map(([x, y]) => ({ x, y })),
            this.tickMs,
          );
        }
        for (const { id, ...look } of message.look ?? []) {
          const entity = this.entities.get(id);
          if (entity) entity.look = look;
        }
        if (message.said?.some(({ id }) => id !== this.selfId)) this.noises.push({ kind: 'said' });
        if (message.you) {
          const heard = this.noises.length;
          const finished = this.finishes(message.you.quests);
          const gathered = this.notice(message.you.skills);
          // What was just gathered is heard as such, and not as something changing places too.
          if (!gathered) this.noticeThings(message.you);
          if (finished) {
            // One piece of news, one signal: what the quest paid keeps quiet.
            const paid = this.noises.splice(heard).filter(({ kind }) => !REWARDS.has(kind));
            this.noises.push(...paid, { kind: 'quest' });
          }
          const { asked } = message.you;
          if (asked && asked.id !== this.asked?.id) this.noises.push({ kind: 'asked', by: asked.id });
          const wasDead = this.isDead;
          this.learn(message.you);
          if (!wasDead && this.isDead) this.noises.push({ kind: 'death' });
          // Waking up in town makes no sound, though that is when what was lost leaves the backpack.
          if (wasDead && !this.isDead) {
            const rest = this.noises.splice(heard).filter(({ kind }) => !REWARDS.has(kind));
            this.noises.push(...rest);
          }
        }
        break;
      }
    }
  }

  /** Whether a quest that was under way ends with this. */
  private finishes(quests: PrivateState['quests']): boolean {
    return (quests ?? []).some(
      ({ quest, step }) =>
        step === QUEST_DONE && this.quests.some((known) => known.quest === quest && known.step !== step),
    );
  }

  /** Returns whether something was gathered. */
  private notice(skills: Readonly<Record<string, number>> = this.skills): boolean {
    let gathered = false;
    for (const [skill, after] of Object.entries(skills)) {
      const before = this.skills[skill] ?? 0;
      if (after <= before) continue;
      this.gains.push({ skill, before, after });
      const isLevel = levelAt(after) > levelAt(before);
      const isGathered = GATHERING.has(skill);
      gathered ||= isGathered;
      if (isGathered) this.noises.push({ kind: 'gathered' });
      if (isLevel) this.noises.push({ kind: 'level' });
      if (isLevel || isGathered) this.glows.push(isLevel ? 'level' : 'gathered');
    }
    return gathered;
  }

  private noticeThings({ inventory, equipment }: PrivateState): void {
    const coinsIn = (held: readonly Held[]) =>
      held.reduce((sum, { item, quantity }) => sum + (item === 'coin' ? quantity : 0), 0);
    const listOf = (held: readonly Held[]) => held.map(({ slot, item, quantity }) => [slot, item, quantity]);
    const changed = (now: readonly Held[] | undefined, before: readonly Held[]) =>
      now !== undefined && JSON.stringify(listOf(now)) !== JSON.stringify(listOf(before));
    if (inventory && coinsIn(inventory) !== coinsIn(this.inventory)) this.noises.push({ kind: 'coins' });
    else if (changed(inventory, this.inventory) || changed(equipment, this.equipment))
      this.noises.push({ kind: 'item' });
  }

  private learn(you: PrivateState): void {
    const {
      inventory,
      equipment,
      bank,
      market,
      window,
      skills,
      activity,
      health,
      style,
      graves,
      trade,
      asked,
      quests,
      fell,
    } = you;
    if (inventory) this.inventory = inventory;
    if (equipment) this.equipment = equipment;
    if (bank) this.bank = bank;
    if (market) this.market = market;
    if (window !== undefined) this.window = window;
    if (skills) this.skills = skills;
    if (activity !== undefined) this.activity = activity;
    if (health) this.health = health;
    if (style) this.style = style;
    if (graves) this.graves = graves;
    if (trade) this.follow(trade);
    if (asked !== undefined) this.asked = asked;
    if (quests) this.quests = quests;
    if (fell) this.fellAway = fell;
    this.noticeDeath();
    this.revision += 1;
  }

  private follow(trade: NonNullable<PrivateState['trade']>): void {
    // With none before it, it ended before this page was opened: old news.
    if (
      trade.state !== 'open' &&
      trade.state !== 'saving' &&
      this.trade &&
      this.trade.state !== trade.state
    ) {
      this.endedTrades.push(trade.state);
    }
    this.trade = trade;
  }

  /**
   * As it is heard, and not as it is drawn: they are on the ground for a tick, and a slow page may draw
   * nothing in that time. An older grave says nothing about this death.
   */
  private noticeDeath(): void {
    if (this.isDead) {
      this.gravesBefore ??= new Set(this.graves.map(({ id }) => id));
      return;
    }
    const before = this.gravesBefore;
    if (before) this.deaths.push({ grave: this.graves.some(({ id }) => !before.has(id)) });
    this.gravesBefore = null;
  }

  get isDead(): boolean {
    // Nothing is known before the first news.
    return this.health.max > 0 && this.health.now === 0;
  }

  private add(entity: Entity): void {
    if (entity.kind === 'item') {
      this.ground.set(entity.id, entity);
      return;
    }
    if (entity.kind === 'spent') {
      this.spent.set(entity.id, entity.node);
      return;
    }
    const { id, x, y } = entity;
    const motion = new Motion({ x, y });
    if (entity.kind === 'monster') {
      const { monster, health: now } = entity;
      const look = { weapon: null, shield: null, head: null, body: null, doing: null, appearance: null };
      const health = { now, max: monsters[monster]?.health ?? now };
      this.entities.set(id, { id, name: '', x, y, look, motion, monster, health });
      return;
    }
    const { name, look } = entity;
    this.entities.set(id, { id, name, x, y, look, motion, monster: null, health: null });
  }
}
