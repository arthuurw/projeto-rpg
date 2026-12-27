import { expect, it } from 'vitest';
import { Sharpness } from '../src/render/sharpness.ts';

/** Draws for some seconds at a steady pace, and returns how sharp the picture ended up. */
function draw(sharpness: Sharpness, fps: number, seconds: number, from = 0): number {
  for (let now = from; now < from + seconds * 1000; now += 1000 / fps) sharpness.frame(now);
  return sharpness.share;
}

it('keeps every pixel while frames come fast enough', () => {
  expect(draw(new Sharpness(), 30, 60)).toBe(1);
});

it('gives up pixels little by little while frames come slowly, down to a limit', () => {
  const sharpness = new Sharpness();
  expect(draw(sharpness, 10, 3)).toBe(1);
  expect(draw(sharpness, 10, 3, 3000)).toBe(0.75);
  expect(draw(sharpness, 2, 120, 6000)).toBe(0.4);
  expect(sharpness.frame(1e9)).toBe(false);
});

it('ignores a single hiccup and the time spent hidden', () => {
  const sharpness = new Sharpness();
  draw(sharpness, 60, 4);
  draw(sharpness, 10, 2, 4000);
  draw(sharpness, 60, 10, 6000);
  for (let hour = 1; hour < 9; hour++) sharpness.frame(hour * 3_600_000);
  expect(sharpness.share).toBe(1);
});
