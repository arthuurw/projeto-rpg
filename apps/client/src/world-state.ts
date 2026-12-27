import type { Entity, ServerMessage } from '@rpg/protocol';
import { Motion } from './motion.ts';

export interface EntityState {
  readonly id: string;
  readonly name: string;
  /** Tile the server last confirmed. */
  x: number;
  y: number;
  readonly motion: Motion;
}

/** What the server has told this page about the world around the player. */
export class WorldState {
  tick = 0;
  selfId = '';
  readonly entities = new Map<string, EntityState>();
  private tickMs = 600;

  get self(): EntityState | undefined {
    return this.entities.get(this.selfId);
  }

  apply(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome':
        this.entities.clear();
        this.selfId = message.self;
        this.tick = message.tick;
        this.tickMs = message.tickMs;
        for (const entity of message.entities) this.add(entity);
        break;
      case 'tick':
        this.tick = message.tick;
        for (const id of message.leave) this.entities.delete(id);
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
        break;
    }
  }

  private add({ id, name, x, y }: Entity): void {
    this.entities.set(id, { id, name, x, y, motion: new Motion({ x, y }) });
  }
}
