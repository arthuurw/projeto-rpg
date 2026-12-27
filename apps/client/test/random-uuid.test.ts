import { expect, it } from 'vitest';
import { randomUuid } from '../src/random-uuid.ts';

it('makes different version 4 UUIDs', () => {
  const uuids = Array.from({ length: 200 }, randomUuid);
  expect(new Set(uuids).size).toBe(200);
  for (const uuid of uuids) {
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
});
