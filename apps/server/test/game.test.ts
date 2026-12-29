import { buildMap } from '@rpg/content';
import type { Intent, ServerMessage } from '@rpg/protocol';
import type { Action, OwnedStack } from '@rpg/rules';
import { describe, expect, it } from 'vitest';
import type { WriteRequest } from '../src/db/characters.ts';
import { createGame } from '../src/game.ts';
import type { WriteOutcome } from '../src/keeper.ts';

const size = 60;
const map = buildMap({
  size,
  fill: 'grass',
  spawn: { x: 10, y: 10 },
  regions: [
    {
      id: 'all',
      danger: false,
      polygon: [
        [0, 0],
        [size, 0],
        [size, size],
        [0, size],
      ],
    },
  ],
  shapes: [],
  objects: [],
  stations: [{ id: 'general_store', kind: 'shop', x: 40, y: 40, rotation: 0 }],
  spawns: [{ id: '1', monster: 'drowned_deckhand', x: 20, y: 50 }],
  nodes: [{ id: 'weed', resource: 'seaweed_bed', x: 45, y: 45 }],
});

/** A recorder whose answers the test gives, one by one; until then every write is on its way. */
function recorderByHand() {
  const writes: Array<WriteRequest & { answer: (outcome: WriteOutcome) => Promise<void> }> = [];
  const started: string[] = [];
  return {
    writes,
    started,
    keepsUp: true,
    extended: [] as Array<{ id: string; lastsMs: number }>,
    extendGraves(graves: ReadonlyArray<{ id: string; lastsMs: number }>) {
      this.extended.push(...graves);
    },
    startPlaying: (playSession: string) => started.push(playSession),
    offersOf: async () => [],
    book: async () => ({ buys: [], sells: [] }),
    write: (request: WriteRequest) =>
      new Promise<WriteOutcome>((resolve) => {
        const answer = async (outcome: WriteOutcome) => {
          resolve(outcome);
          await new Promise((done) => setImmediate(done));
        };
        writes.push({ ...request, answer });
      }),
  };
}

function setup(random = () => 0.5) {
  const recorder = recorderByHand();
  // 0.5 puts everyone exactly on the spawn.
  const game = createGame({ map, tickMs: 600, random, recorder });
  let tick = 0;
  let characters = 0;
  /** By tab, the character each one is playing. */
  const byTab = new Map<string, string>();
  const join = (tab: string, arrival: Partial<Parameters<typeof game.join>[1]> = {}) => {
    const messages: ServerMessage[] = [];
    let replaced = 0;
    let expelled = 0;
    const seat = game.join(
      {
        send: (message) => messages.push(message),
        replaced: () => {
          replaced++;
          // As a real connection does when it hangs up.
          seat.leave();
        },
        expelled: () => {
          expelled++;
          seat.leave();
        },
      },
      {
        characterId: arrival.characterId ?? byTab.get(tab) ?? String(++characters),
        name: 'Ana',
        position: null,
        appearance: null,
        stacks: [],
        xp: {},
        health: null,
        style: 'attack',
        quests: {},
        playSession: `play-${tab}`,
        ...arrival,
      },
      tab,
    );
    byTab.set(tab, arrival.characterId ?? byTab.get(tab) ?? String(characters));
    return {
      ...seat,
      messages,
      last: () => messages.at(-1),
      wasReplaced: () => replaced > 0,
      wasExpelled: () => expelled > 0,
      act: (seq: number, action: Action) => seat.submit({ type: 'intent', seq, ...action } as Intent),
      walk: (seq: number, x: number, y: number) =>
        seat.submit({ type: 'intent', seq, action: 'walk', target: { x, y } }),
    };
  };
  const run = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) game.tick(++tick);
  };
  return { game, join, run, recorder, writes: recorder.writes };
}

describe('game', () => {
  it('shows players to each other and reports only what changes', () => {
    const { join, run } = setup();
    const a = join('a');
    const b = join('b');
    expect(b.last()).toMatchObject({ type: 'welcome', self: 'p2', entities: [{ id: 'p1' }, { id: 'p2' }] });
    run();
    expect(a.last()).toEqual({
      type: 'tick',
      tick: 1,
      enter: [
        {
          id: 'p2',
          kind: 'player',
          x: 10,
          y: 10,
          name: 'Ana',
          look: { weapon: null, shield: null, head: null, body: null, doing: null, appearance: null },
        },
      ],
      move: [],
      leave: [],
    });
    b.walk(1, 13, 10);
    run();
    expect(a.last()).toEqual({
      type: 'tick',
      tick: 2,
      enter: [],
      move: [
        {
          id: 'p2',
          steps: [
            [11, 10],
            [12, 10],
          ],
        },
      ],
      leave: [],
    });
    expect(b.last()).toMatchObject({ tick: 2, ack: 1 });
    b.leave();
    run();
    expect(a.last()).toEqual({ type: 'tick', tick: 3, enter: [], move: [], leave: ['p2'] });
  });

  it('applies only the last of several intents in a tick', () => {
    const { join, run } = setup();
    const a = join('a');
    a.walk(1, 20, 10);
    a.walk(2, 10, 20);
    run();
    expect(a.last()).toMatchObject({
      ack: 2,
      move: [
        {
          id: 'p1',
          steps: [
            [10, 11],
            [10, 12],
          ],
        },
      ],
    });
    run();
    expect(a.last()).not.toHaveProperty('ack');
  });

  it('says why an intent was refused', () => {
    const { join, run } = setup();
    const a = join('a');
    a.walk(4, 60, 0);
    run();
    expect(a.messages.slice(-2)).toEqual([
      { type: 'rejected', seq: 4, reason: 'out_of_map' },
      { type: 'tick', tick: 1, ack: 4, enter: [], move: [], leave: [] },
    ]);
  });

  it('says nothing about a player 17 tiles away, and welcomes it back at 16', () => {
    const { join, run } = setup();
    const a = join('a');
    const b = join('b');
    run();
    b.walk(1, 27, 10);
    run(8);
    expect(a.last()).toMatchObject({
      move: [
        {
          id: 'p2',
          steps: [
            [25, 10],
            [26, 10],
          ],
        },
      ],
    });
    run();
    expect(a.last()).toEqual({ type: 'tick', tick: 10, enter: [], move: [], leave: ['p2'] });
    b.walk(2, 40, 10);
    run(3);
    expect(a.last()).toEqual({ type: 'tick', tick: 13, enter: [], move: [], leave: [] });
    b.walk(3, 26, 10);
    run(4);
    expect(a.messages.slice(-4).flatMap((m) => (m.type === 'tick' ? m.enter : []))).toEqual([
      {
        id: 'p2',
        kind: 'player',
        x: 26,
        y: 10,
        name: 'Ana',
        look: { weapon: null, shield: null, head: null, body: null, doing: null, appearance: null },
      },
    ]);
  });

  it('hands the player over to a new connection of the same tab', () => {
    const { game, join, run } = setup();
    const before = join('a');
    before.walk(1, 12, 10);
    run();
    const after = join('a');
    expect(before.wasReplaced()).toBe(true);
    expect(after.last()).toMatchObject({ self: 'p1', entities: [{ id: 'p1', x: 12, y: 10 }] });
    before.walk(2, 0, 0);
    before.leave();
    run();
    expect(game.playerCount).toBe(1);
    expect(after.last()).toEqual({ type: 'tick', tick: 2, enter: [], move: [], leave: [] });
  });

  it('writes a character down whole when it leaves, ending its play session', () => {
    const { join, run, writes, recorder } = setup();
    const a = join('a', { characterId: '7', position: { x: 20, y: 30 }, stacks: kit });
    expect(a.last()).toMatchObject({ self: 'p7', entities: [{ x: 20, y: 30 }] });
    a.walk(1, 22, 30);
    run();
    a.leave();
    expect(writes).toMatchObject([
      {
        characters: [{ characterId: '7', snapshot: { x: 22, y: 30, stacks: kit } }],
        change: null,
        ended: 'play-a',
      },
    ]);
    expect(recorder.started).toEqual(['play-a']);
  });

  it('saves a character every 30 s, one save at a time', async () => {
    const { join, run, writes } = setup();
    join('a');
    run(49);
    expect(writes).toHaveLength(0);
    run();
    expect(writes).toHaveLength(1);
    run(200);
    expect(writes).toHaveLength(1);
    await writes[0]?.answer('written');
    run();
    expect(writes).toHaveLength(2);
  });

  it('keeps one play session when another tab takes the character', () => {
    const { game, join, recorder } = setup();
    join('a', { characterId: '1' });
    expect(game.holder('1')).toBe('a');
    join('b', { characterId: '1' });
    expect(game.holder('1')).toBe('b');
    expect(game.playerCount).toBe(1);
    expect(recorder.started).toEqual(['play-a']);
  });
});

const kit: OwnedStack[] = [
  { place: 'inventory', position: 0, item: 'deck_knife', quantity: 1 },
  { place: 'inventory', position: 1, item: 'coin', quantity: 25 },
];
const drop = (slot: number) => ({ action: 'drop', slot }) as const;

describe('things changing hands', () => {
  it('shows a dropped item only after it is written down, first to its owner', async () => {
    const { join, run, writes } = setup();
    const a = join('a', { stacks: kit });
    const b = join('b');
    run();
    a.act(1, drop(1));
    run();
    expect(a.last()).toMatchObject({
      ack: 1,
      enter: [],
      you: {
        inventory: [
          { slot: 0, item: 'deck_knife' },
          { slot: 1, item: 'coin', quantity: 25, locked: true },
        ],
      },
    });
    expect(writes).toMatchObject([
      {
        characters: [{ characterId: '1', snapshot: { stacks: [kit[0]] } }],
        change: {
          ledger: [
            { reason: 'drop', from: 'character', fromId: 'p1', to: 'ground', item: 'coin', quantity: 25 },
          ],
        },
      },
    ]);
    run(3);
    expect(a.last()).toMatchObject({ enter: [] });
    await writes[0]?.answer('written');
    run();
    expect(a.last()).toMatchObject({
      enter: [{ kind: 'item', item: 'coin', quantity: 25, x: 10, y: 10 }],
      you: { inventory: [{ slot: 0, item: 'deck_knife', quantity: 1 }] },
    });
    expect(b.last()).toMatchObject({ enter: [] });
    run(99);
    expect(b.last()).toMatchObject({ enter: [] });
    run();
    expect(b.last()).toMatchObject({ enter: [{ kind: 'item', item: 'coin' }] });
  });

  it('returns the item and says so when the database refuses', async () => {
    const { join, run, writes } = setup();
    const a = join('a', { stacks: kit });
    a.act(5, drop(1));
    run();
    await writes[0]?.answer('refused');
    run();
    expect(a.messages.slice(-2)).toMatchObject([
      { type: 'rejected', seq: 5, reason: 'not_saved' },
      { type: 'tick', enter: [], you: { inventory: [{ slot: 0 }, { slot: 1, item: 'coin', quantity: 25 }] } },
    ]);
    expect(JSON.stringify(a.last())).not.toContain('locked');
  });

  it('postpones another change, and the periodic save, until the first is settled', async () => {
    const { join, run, writes } = setup();
    const a = join('a', { stacks: kit });
    a.act(1, drop(1));
    run();
    a.act(2, drop(0));
    run(60);
    expect(writes).toHaveLength(1);
    expect(a.last()).not.toHaveProperty('ack');
    await writes[0]?.answer('written');
    run();
    expect(writes).toHaveLength(2);
    expect(a.last()).toMatchObject({ ack: 2 });
    expect(writes[1]?.characters[0]?.snapshot.stacks).toEqual([]);
  });

  it('refuses changes of hands while nothing can be written, and lets the rest go on', () => {
    const { join, run, recorder } = setup();
    recorder.keepsUp = false;
    const a = join('a', { stacks: kit });
    a.act(1, drop(1));
    run();
    expect(a.messages.at(-2)).toEqual({ type: 'rejected', seq: 1, reason: 'busy' });
    recorder.keepsUp = true;
    a.act(5, drop(1));
    run();
    recorder.keepsUp = false;
    a.act(6, drop(0));
    run();
    // Also to someone whose own change is stuck: the page only sends the next order after an answer.
    expect(a.messages.at(-2)).toEqual({ type: 'rejected', seq: 6, reason: 'busy' });
    expect(a.last()).toMatchObject({ ack: 6 });
    a.act(2, { action: 'equip', slot: 0 });
    run();
    expect(a.last()).toMatchObject({ ack: 2, look: [{ id: 'p1', weapon: 'deck_knife', shield: null }] });
  });

  it('keeps in the world, until it is settled, whoever leaves in the middle of a change', async () => {
    const { game, join, run, writes } = setup();
    const a = join('a', { stacks: kit });
    a.act(1, drop(1));
    run();
    a.leave();
    expect([game.isPresent('1'), game.holder('1')]).toEqual([true, null]);
    expect(writes).toHaveLength(1);
    await writes[0]?.answer('written');
    run();
    expect(game.isPresent('1')).toBe(false);
    expect(writes[1]).toMatchObject({ ended: 'play-a', characters: [{ snapshot: { stacks: [kit[0]] } }] });
  });

  it('forgets the exit of who comes back before it is settled', async () => {
    const { game, join, run, writes } = setup();
    const a = join('a', { stacks: kit });
    a.act(1, drop(1));
    run();
    a.leave();
    const back = join('b', { characterId: '1' });
    await writes[0]?.answer('written');
    run(2);
    expect([game.isPresent('1'), game.holder('1')]).toEqual([true, 'b']);
    expect(writes).toHaveLength(1);
    expect(back.last()).toMatchObject({ type: 'tick' });
  });

  it('hands over the newest state while the exit is still being written', async () => {
    const { game, join, run, writes } = setup();
    const a = join('a', { stacks: kit });
    a.act(1, { action: 'equip', slot: 0 });
    run();
    a.leave();
    expect(game.departed('1')).toMatchObject({
      characterId: '1',
      name: 'Ana',
      stacks: [
        { place: 'inventory', item: 'coin' },
        { place: 'equipment', item: 'deck_knife' },
      ],
    });
    await writes[0]?.answer('written');
    expect(game.departed('1')).toBeNull();
  });

  it('throws away, unwritten, a character somebody else wrote', async () => {
    const { game, join, run, writes } = setup();
    const a = join('a', { stacks: kit });
    a.act(1, drop(1));
    run();
    await writes[0]?.answer('stale');
    run();
    expect(a.wasExpelled()).toBe(true);
    expect(game.isPresent('1')).toBe(false);
    expect(writes).toHaveLength(1);
  });

  it('keeps the lines of a refused save for the next one', async () => {
    const { join, run, writes } = setup();
    const a = join('a', { stacks: kit, position: { x: 39, y: 40 } });
    a.act(1, { action: 'use', target: 'general_store' });
    run();
    expect(a.last()).toMatchObject({ you: { window: 'general_store' } });
    a.act(2, { action: 'buy', item: 'bread', quantity: 1 });
    run(49);
    expect(writes[0]?.characters[0]?.ledger).toMatchObject([
      { reason: 'buy', item: 'coin', quantity: 4, fromId: 'p1', toId: 'general_store' },
      { reason: 'buy', item: 'bread', quantity: 1, fromId: 'general_store', toId: 'p1' },
    ]);
    await writes[0]?.answer('refused');
    run(50);
    expect(writes[1]?.characters[0]?.ledger).toEqual(writes[0]?.characters[0]?.ledger);
    await writes[1]?.answer('written');
    run(50);
    expect(writes[2]?.characters[0]?.ledger).toEqual([]);
  });

  it('sends the lines still unconfirmed with every write, so that none is left without its lines', async () => {
    const { join, run, writes } = setup();
    const a = join('a', { stacks: kit, position: { x: 39, y: 40 } });
    a.act(1, { action: 'use', target: 'general_store' });
    run();
    a.act(2, { action: 'buy', item: 'bread', quantity: 1 });
    run(49);
    a.act(3, drop(0));
    run();
    expect(writes).toHaveLength(2);
    expect(writes[1]?.characters[0]?.ledger).toEqual(writes[0]?.characters[0]?.ledger);
    await writes[0]?.answer('refused');
    await writes[1]?.answer('written');
    run(60);
    expect(writes[2]?.characters[0]?.ledger).toEqual([]);
  });

  it('tries a refused exit again, and hands its lines over to who comes back first', async () => {
    const { game, join, run, writes } = setup();
    const a = join('a', { stacks: kit, position: { x: 39, y: 40 } });
    a.act(1, { action: 'use', target: 'general_store' });
    run();
    a.act(2, { action: 'buy', item: 'bread', quantity: 1 });
    run();
    a.leave();
    await writes[0]?.answer('refused');
    run(49);
    expect(writes).toHaveLength(1);
    run();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({ ended: 'play-a', characters: writes[0]?.characters });
    await writes[1]?.answer('refused');
    const memory = game.departed('1');
    join('b', { ...memory, characterId: '1' }).leave();
    expect(writes[2]?.characters[0]?.ledger).toHaveLength(2);
    await writes[2]?.answer('written');
    expect(game.departed('1')).toBeNull();
  });

  it('shows what is worn on the head and the body, and what is taken off, to whoever is there or comes later', () => {
    const { join, run } = setup();
    const stacks = [
      { place: 'inventory' as const, position: 0, item: 'wool_cap', quantity: 1 },
      { place: 'inventory' as const, position: 1, item: 'copper_cuirass', quantity: 1 },
    ];
    const a = join('a', { stacks });
    const b = join('b');
    a.act(1, { action: 'equip', slot: 0 });
    run();
    expect(b.last()).toMatchObject({ look: [{ id: 'p1', head: 'wool_cap', body: null }] });
    a.act(2, { action: 'equip', slot: 1 });
    run();
    expect(b.last()).toMatchObject({ look: [{ id: 'p1', head: 'wool_cap', body: 'copper_cuirass' }] });
    const late = join('c');
    expect((late.last() as { entities: unknown[] }).entities).toContainEqual(
      expect.objectContaining({ id: 'p1', look: expect.objectContaining({ body: 'copper_cuirass' }) }),
    );
    a.act(3, { action: 'unequip', slot: 'head' });
    run();
    expect(b.last()).toMatchObject({ look: [{ id: 'p1', head: null, body: 'copper_cuirass' }] });
  });

  it('remembers what someone chose to look like while their exit is being written', () => {
    const { game, join } = setup();
    const appearance = { body: 'regular_b', hair: 'long_blond', skin: 'tone_1' };
    const a = join('a', { appearance });
    const b = join('b');
    expect((b.last() as { entities: unknown[] }).entities).toContainEqual(
      expect.objectContaining({ id: 'p1', look: expect.objectContaining({ appearance }) }),
    );
    a.leave();
    expect(game.departed('1')).toMatchObject({ appearance });
  });

  it('shows a spent vein to whoever is there, comes later or connects again, until it is back', () => {
    // Below every chance: 0.5 is enough to gather seaweed only from level 2 on.
    const { join, run } = setup(() => 0.4);
    const a = join('a', { position: { x: 44, y: 45 } });
    a.act(1, { action: 'gather', target: 'weed' });
    run();
    expect(a.last()).toMatchObject({ you: { activity: { kind: 'gather', node: 'weed', waiting: false } } });
    const b = join('b', { position: { x: 46, y: 45 } });
    expect(b.last()).toMatchObject({ entities: [{ id: 'p1', look: { doing: 'fishing' } }, { id: 'p2' }] });
    run(4);
    const spent = { id: 'nweed', kind: 'spent', x: 45, y: 45, node: 'weed' };
    expect(a.last()).toMatchObject({ enter: [spent], you: { skills: { fishing: 4 } } });
    expect(b.last()).toMatchObject({ enter: [spent] });
    expect(b.last()).not.toHaveProperty('you');
    const late = join('c', { position: { x: 46, y: 46 } });
    expect((late.last() as { entities: unknown[] }).entities).toContainEqual(spent);
    run();
    expect(b.last()).toMatchObject({ look: [{ id: 'p1', doing: null }] });
    run(9);
    expect(b.last()).toMatchObject({ leave: ['nweed'], look: [{ id: 'p1', doing: 'fishing' }] });
  });

  it('keeps the experience of someone who is back before the exit was written', () => {
    const { game, join, run } = setup(() => 0.4);
    const a = join('a', { position: { x: 44, y: 45 }, xp: { mining: 900 } });
    a.act(1, { action: 'gather', target: 'weed' });
    run(5);
    a.leave();
    const memory = game.departed('1');
    expect(memory?.xp).toEqual({ mining: 900, fishing: 4 });
    const back = join('b', { ...memory, characterId: '1' });
    expect(back.last()).toMatchObject({ you: { skills: { mining: 900, fishing: 4 } } });
  });

  describe('in the middle of a fight', () => {
    /** Someone who has just exchanged blows with the deckhand. */
    function fighting(xp = {}) {
      const things = setup(() => 0);
      const a = things.join('a', { position: { x: 19, y: 50 }, stacks: kit, xp });
      a.act(1, { action: 'attack', target: 'm1' });
      things.run();
      return { ...things, a };
    }

    it('shows monsters and blows to those around, and health only to its owner', () => {
      const { a, join, run } = fighting();
      expect(a.last()).toMatchObject({
        hits: [
          { by: 'p1', target: 'm1', damage: 1, health: 5, max: 6 },
          { by: 'm1', target: 'p1', damage: 1, health: 9, max: 10 },
        ],
        you: { health: { now: 9, max: 10 }, skills: { attack: 20, vitality: 7 } },
      });
      const b = join('b', { position: { x: 22, y: 50 } });
      expect((b.last() as { entities: unknown[] }).entities).toContainEqual({
        id: 'm1',
        kind: 'monster',
        x: expect.any(Number),
        y: expect.any(Number),
        monster: 'drowned_deckhand',
        health: 5,
      });
      run(4);
      const told = b.messages.filter((message) => message.type === 'tick');
      expect(told.some(({ hits }) => hits?.some(({ by }) => by === 'p1'))).toBe(true);
      expect(told.every(({ you }) => !you?.health)).toBe(true);
    });

    it('keeps whoever loses the connection in the world, to be taken over or hurt', () => {
      const { game, a, run, join, writes } = fighting();
      a.leave();
      run(3);
      expect([game.playerCount, writes.length]).toEqual([1, 0]);
      run(4);
      const back = join('b', { characterId: '1' });
      expect(back.last()).toMatchObject({ type: 'welcome', you: { health: { now: 8, max: 10 } } });
      back.walk(1, 19, 20);
      run(40);
      back.leave();
      expect(game.playerCount).toBe(0);
      expect(writes.at(-1)).toMatchObject({
        ended: 'play-a',
        characters: [{ snapshot: { health: expect.any(Number) } }],
      });
      expect(writes.at(-1)?.characters[0]?.snapshot.health).toBeLessThan(9);
    });

    it('lets them go after 60 s at most, hurt as they are', () => {
      const { game, a, run, writes } = fighting({ vitality: 1e6 });
      a.leave();
      run(9);
      expect(game.playerCount).toBe(1);
      expect(writes).toEqual([]);
      run(91);
      expect(game.playerCount).toBe(0);
      const last = writes.at(-1);
      expect(last?.ended).toBe('play-a');
    });

    it('leaves at once when the server stops, with the health they had', async () => {
      const { game, a, writes } = fighting();
      a.leave();
      expect(writes).toEqual([]);
      const drained = game.drained();
      expect(writes).toMatchObject([
        { ended: 'play-a', characters: [{ snapshot: { health: 9, x: 19, y: 50 } }] },
      ]);
      await writes[0]?.answer('written');
      await drained;
    });
  });

  describe('dying', () => {
    const doomed = () => {
      const things = setup(() => 0);
      const a = things.join('a', { position: { x: 30, y: 30 }, stacks: kit, health: 0 });
      return { ...things, a };
    };

    it('is out of the world until it is written, then appears in town with a grave to go back to', async () => {
      const { join, a, run, writes } = doomed();
      const b = join('b', { position: { x: 31, y: 30 } });
      run();
      expect(b.messages.at(-2)).toMatchObject({
        entities: [{ id: 'p1', look: { doing: 'dead' } }, { id: 'p2' }],
      });
      expect(writes).toMatchObject([
        {
          characters: [{ characterId: '1', snapshot: { x: 8, y: 8, health: 10 } }],
          change: { ledger: [{ reason: 'death', item: 'coin' }] },
          grave: { characterId: '1', x: 30, y: 30, lastsMs: 900_000, stacks: [{ item: 'coin' }] },
        },
      ]);
      a.walk(1, 20, 20);
      run();
      expect(a.messages.at(-2)).toEqual({ type: 'rejected', seq: 1, reason: 'dead' });
      await writes[0]?.answer('written');
      run();
      expect(a.last()).toMatchObject({
        enter: [{ id: 'p1', x: 8, y: 8, look: { doing: null } }],
        you: { health: { now: 10, max: 10 }, graves: [{ x: 30, y: 30, items: [{ item: 'coin' }] }] },
      });
      const { you } = a.last() as { you: { graves: Array<{ expiresAt: number }> } };
      expect(you.graves[0]?.expiresAt).toBe(1502);
      expect(b.last()).toMatchObject({ leave: ['p1'] });
      expect(b.messages.some((message) => 'you' in message && message.you?.graves?.length)).toBe(false);
    });

    it('starts the 15 minutes when it is written, and gives back, also in the database, those lost to an outage', async () => {
      const { a, run, writes, recorder } = doomed();
      run();
      recorder.keepsUp = false;
      run(1600);
      recorder.keepsUp = true;
      await writes[0]?.answer('written');
      run();
      const expiresAt = () => {
        const told = a.messages.flatMap((message) => ('you' in message ? (message.you?.graves ?? []) : []));
        return told.at(-1)?.expiresAt;
      };
      expect(expiresAt()).toBe(1601 + 1500);
      expect(recorder.extended).toEqual([]);

      run(98);
      recorder.keepsUp = false;
      run(1000);
      recorder.keepsUp = true;
      run();
      expect(expiresAt()).toBe(1601 + 1500 + 1000);
      expect(recorder.extended).toMatchObject([{ lastsMs: (1500 - 100) * 600 }]);
      run(5);
      expect(recorder.extended).toHaveLength(1);
      expect(writes.filter(({ change }) => change?.ledger[0]?.reason === 'grave_expired')).toEqual([]);
    });

    it('is noticed even with nothing to lose', () => {
      const { join, run } = setup(() => 0);
      const a = join('a', { position: { x: 30, y: 30 }, health: 0 });
      run();
      expect(a.last()).toMatchObject({ type: 'tick' });
      a.act(1, { action: 'walk', target: { x: 20, y: 20 } });
      expect(a.messages[0]).toMatchObject({ you: { health: { now: 0, max: 10 } } });
      run();
      expect(a.last()).toMatchObject({
        enter: [{ id: 'p1', x: 8, y: 8 }],
        you: { health: { now: 10, max: 10 } },
      });
    });

    it('is not escaped by leaving, and stopping leaves it to be seen to later', async () => {
      const { game, a, run, writes } = doomed();
      run();
      a.leave();
      run(3);
      expect(game.playerCount).toBe(1);
      await writes[0]?.answer('refused');
      run(3);
      expect([game.playerCount, writes.length]).toEqual([1, 1]);
      const drained = game.drained();
      expect(writes.at(-1)).toMatchObject({
        ended: 'play-a',
        characters: [{ snapshot: { health: 0, x: 30, y: 30 } }],
      });
      await writes.at(-1)?.answer('written');
      await drained;
    });
  });

  it('ends only when everyone is out and written down', async () => {
    const { game, join, run, writes } = setup();
    const a = join('a', { stacks: kit });
    const b = join('b');
    a.act(1, drop(1));
    run();
    a.leave();
    b.leave();
    let over = false;
    const drained = game.drained().then(() => {
      over = true;
    });
    await writes[1]?.answer('written');
    expect(over).toBe(false);
    await writes[0]?.answer('written');
    expect(over).toBe(false);
    expect(writes).toHaveLength(3);
    await writes[2]?.answer('written');
    await drained;
  });
});
