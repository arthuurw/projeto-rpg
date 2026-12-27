import type { Tile } from '@rpg/content';

/** Beyond this many tiles behind, as after the tab was hidden, catching up on foot would look absurd. */
const MAX_BEHIND = 8;

/**
 * Smooths the walk between the positions the server confirms once per tick. It only ever goes through
 * tiles the server said the entity went through, so the picture never shows a move that did not happen.
 */
export class Motion {
  x: number;
  y: number;
  /** Radians, 0 facing south and growing towards the east. */
  heading = 0;
  private readonly ahead: Tile[] = [];
  /** Tiles per millisecond. */
  private speed = 0;

  constructor({ x, y }: Tile) {
    this.x = x;
    this.y = y;
  }

  get moving(): boolean {
    return this.ahead.length > 0;
  }

  /** Adds confirmed steps, to be walked in about one tick. */
  push(steps: readonly Tile[], tickMs: number): void {
    this.ahead.push(...steps);
    const skipped = this.ahead.splice(0, Math.max(0, this.ahead.length - MAX_BEHIND)).at(-1);
    if (skipped) {
      this.x = skipped.x;
      this.y = skipped.y;
    }
    let length = 0;
    let from: Tile = this;
    for (const to of this.ahead) {
      length += Math.hypot(to.x - from.x, to.y - from.y);
      from = to;
    }
    this.speed = length / tickMs;
  }

  update(elapsedMs: number): void {
    let left = this.speed * elapsedMs;
    let next = this.ahead[0];
    while (next && left > 0) {
      const dx = next.x - this.x;
      const dy = next.y - this.y;
      const distance = Math.hypot(dx, dy);
      if (distance > 0) this.heading = Math.atan2(dx, dy);
      if (distance > left) {
        this.x += (dx / distance) * left;
        this.y += (dy / distance) * left;
        return;
      }
      this.x = next.x;
      this.y = next.y;
      left -= distance;
      this.ahead.shift();
      next = this.ahead[0];
    }
  }
}
