import { describe, expect, it } from 'vitest';
import { Motion } from '../src/motion.ts';

describe('motion', () => {
  it('walks the confirmed steps in one tick', () => {
    const motion = new Motion({ x: 0, y: 0 });
    motion.push(
      [
        { x: 1, y: 0 },
        { x: 2, y: 0 },
      ],
      600,
    );
    motion.update(300);
    expect([motion.x, motion.y, motion.moving]).toEqual([1, 0, true]);
    expect(motion.heading).toBeCloseTo(Math.PI / 2);
    motion.update(300);
    expect([motion.x, motion.y, motion.moving]).toEqual([2, 0, false]);
  });

  it('goes through every step instead of cutting the corner', () => {
    const motion = new Motion({ x: 0, y: 0 });
    motion.push(
      [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
      ],
      600,
    );
    motion.update(150);
    expect([motion.x, motion.y]).toEqual([0.5, 0]);
    motion.update(300);
    expect([motion.x, motion.y]).toEqual([1, 0.5]);
  });

  it('never passes the last confirmed tile', () => {
    const motion = new Motion({ x: 0, y: 0 });
    motion.push([{ x: 1, y: 0 }], 600);
    motion.update(60_000);
    expect([motion.x, motion.y]).toEqual([1, 0]);
  });

  it('jumps ahead when too far behind', () => {
    const motion = new Motion({ x: 0, y: 0 });
    const steps = Array.from({ length: 20 }, (_, i) => ({ x: i + 1, y: 0 }));
    motion.push(steps, 600);
    expect(motion.x).toBe(12);
    motion.update(600);
    expect(motion.x).toBeCloseTo(20);
  });
});
