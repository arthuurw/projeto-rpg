import type { Entity, Held, Look, PrivateState, ServerMessage } from '@rpg/protocol';
import { Motion } from './motion.ts';

export interface EntityState {
  readonly id: string;
  readonly name: string;
  /** Tile the server last confirmed. */
  x: number;
  y: number;
  look: Look;
  readonly motion: Motion;
}

export type Activity = NonNullable<PrivateState['activity']>;

export type GroundItem = Extract<Entity, { kind: 'item' }>;

/** What the server has told this page about the world around the player. */
export class WorldState {
  tick = 0;
  selfId = '';
  /** People in sight. */
  readonly entities = new Map<string, EntityState>();
  /** Things lying in sight. */
  readonly ground = new Map<string, GroundItem>();
  /** Veins in sight with nothing to give for now, by the id the server gave them. */
  readonly spent = new Map<string, string>();
  inventory: readonly Held[] = [];
  equipment: readonly Held[] = [];
  bank: readonly Held[] = [];
  /** Station whose window is open. */
  window: string | null = null;
  /** Experience by skill. */
  skills: Readonly<Record<string, number>> = {};
  activity: Activity | null = null;
  /** Experience earned since someone last looked, for them to empty. */
  readonly gains: Array<{ skill: string; before: number; after: number }> = [];
  /** Grows whenever something only the player knows changes, so that panels know when to redraw. */
  revision = 0;
  private tickMs = 600;

  get self(): EntityState | undefined {
    return this.entities.get(this.selfId);
  }

  apply(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome':
        this.entities.clear();
        this.ground.clear();
        this.spent.clear();
        this.selfId = message.self;
        this.tick = message.tick;
        this.tickMs = message.tickMs;
        for (const entity of message.entities) this.add(entity);
        this.learn(message.you);
        break;
      case 'tick':
        this.tick = message.tick;
        for (const id of message.leave) {
          this.entities.delete(id);
          this.ground.delete(id);
          this.spent.delete(id);
        }
        for (const entity of message.enter) this.add(entity);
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
        if (message.you) {
          this.notice(message.you.skills);
          this.learn(message.you);
        }
        break;
    }
  }

  private notice(skills: Readonly<Record<string, number>> = this.skills): void {
    for (const [skill, after] of Object.entries(skills)) {
      const before = this.skills[skill] ?? 0;
      if (after > before) this.gains.push({ skill, before, after });
    }
  }

  private learn({ inventory, equipment, bank, window, skills, activity }: PrivateState): void {
    if (inventory) this.inventory = inventory;
    if (equipment) this.equipment = equipment;
    if (bank) this.bank = bank;
    if (window !== undefined) this.window = window;
    if (skills) this.skills = skills;
    if (activity !== undefined) this.activity = activity;
    this.revision += 1;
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
    const { id, name, x, y, look } = entity;
    this.entities.set(id, { id, name, x, y, look, motion: new Motion({ x, y }) });
  }
}
