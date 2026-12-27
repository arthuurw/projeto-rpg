import type { Entity, Gear, Held, PrivateState, ServerMessage } from '@rpg/protocol';
import { Motion } from './motion.ts';

export interface EntityState {
  readonly id: string;
  readonly name: string;
  /** Tile the server last confirmed. */
  x: number;
  y: number;
  gear: Gear;
  readonly motion: Motion;
}

export type GroundItem = Extract<Entity, { kind: 'item' }>;

/** What the server has told this page about the world around the player. */
export class WorldState {
  tick = 0;
  selfId = '';
  /** People in sight. */
  readonly entities = new Map<string, EntityState>();
  /** Things lying in sight. */
  readonly ground = new Map<string, GroundItem>();
  inventory: readonly Held[] = [];
  equipment: readonly Held[] = [];
  bank: readonly Held[] = [];
  /** Station whose window is open. */
  window: string | null = null;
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
        for (const { id, weapon, shield } of message.gear ?? []) {
          const entity = this.entities.get(id);
          if (entity) entity.gear = { weapon, shield };
        }
        if (message.you) this.learn(message.you);
        break;
    }
  }

  private learn({ inventory, equipment, bank, window }: PrivateState): void {
    if (inventory) this.inventory = inventory;
    if (equipment) this.equipment = equipment;
    if (bank) this.bank = bank;
    if (window !== undefined) this.window = window;
    this.revision += 1;
  }

  private add(entity: Entity): void {
    if (entity.kind === 'item') {
      this.ground.set(entity.id, entity);
      return;
    }
    const { id, name, x, y, gear } = entity;
    this.entities.set(id, { id, name, x, y, gear, motion: new Motion({ x, y }) });
  }
}
