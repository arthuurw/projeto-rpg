import { describe, expect, it } from 'vitest';
import {
  appearances,
  buildMap,
  COIN,
  CONTENT_VERSION,
  contentTexts,
  contentVersion,
  items,
  type MapData,
  recipes,
  resources,
  SKILLS,
  shops,
  worldMap,
} from '../src/index.ts';

const everywhere: MapData['regions'][number] = {
  id: 'all',
  danger: false,
  polygon: [
    [0, 0],
    [5, 0],
    [5, 5],
    [0, 5],
  ],
};
const base: MapData = {
  size: 5,
  fill: 'grass',
  spawn: { x: 0, y: 0 },
  regions: [everywhere],
  shapes: [],
  objects: [],
};

describe('building a map', () => {
  it('paints shapes in order and blocks what cannot be walked', () => {
    const map = buildMap({
      ...base,
      shapes: [
        {
          terrain: 'water',
          polygon: [
            [1, 1],
            [4, 1],
            [4, 4],
            [1, 4],
          ],
        },
        {
          terrain: 'plank',
          line: [
            [0, 2.5],
            [5, 2.5],
          ],
          width: 1,
        },
      ],
    });
    const rows = [0, 1, 2, 3, 4].map((y) =>
      [0, 1, 2, 3, 4].map((x) => (map.isWalkable(x, y) ? '.' : '#')).join(''),
    );
    expect(rows).toEqual(['.....', '.###.', '.....', '.###.', '.....']);
    expect(map.terrainAt(2, 2)).toBe('plank');
  });

  it('blocks the area of an object and nothing for a decoration', () => {
    const object = { model: 'crate', rotation: 0, scale: 1 };
    const map = buildMap({
      ...base,
      objects: [
        { ...object, x: 1, y: 1, size: [2, 1] },
        { ...object, x: 4, y: 4, size: [0, 0] },
      ],
    });
    expect([map.isWalkable(1, 1), map.isWalkable(2, 1), map.isWalkable(3, 1), map.isWalkable(1, 2)]).toEqual([
      false,
      false,
      true,
      true,
    ]);
    expect(map.isWalkable(4, 4)).toBe(true);
  });

  it('is never walkable outside', () => {
    const map = buildMap(base);
    expect([map.isWalkable(-1, 0), map.isWalkable(0, 5), map.isWalkable(5, 0)]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('refuses an object that leaves the map', () => {
    const objects = [{ model: 'crate', x: 4, y: 4, size: [2, 2] as [number, number], rotation: 0, scale: 1 }];
    expect(() => buildMap({ ...base, objects })).toThrow('leaves the map');
  });
});

describe('the world', () => {
  it('lets everyone walk from the plaza to every named place', () => {
    const { size, spawn } = worldMap;
    const seen = new Set([spawn.y * size + spawn.x]);
    for (const index of seen) {
      const x = index % size;
      const y = Math.floor(index / size);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        if (worldMap.isWalkable(x + dx, y + dy)) seen.add((y + dy) * size + x + dx);
      }
    }
    const walkable = Array.from({ length: size * size }, (_, i) => i).filter((i) =>
      worldMap.isWalkable(i % size, Math.floor(i / size)),
    );
    const stranded = walkable
      .filter((index) => !seen.has(index))
      .map((i) => [i % size, Math.floor(i / size)]);
    expect(stranded).toEqual([]);
    for (const { id, x, y } of [...worldMap.nodes, ...worldMap.stations]) {
      const beside = [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => seen.has((y + dy) * size + x + dx)));
      expect([id, beside]).toEqual([id, true]);
    }
    const reached = new Set([...seen].map((i) => worldMap.regionAt(i % size, Math.floor(i / size)).id));
    expect([...reached].sort()).toEqual([
      'cais_velho',
      'charco_dos_naufragos',
      'costa',
      'farol',
      'mina_da_encosta',
      'porto_candeia',
      'vazante',
    ]);
  });

  it('names every item and station, and sells only what exists', () => {
    const keys = [
      ...Object.keys(items).map((id) => `item.${id}`),
      ...worldMap.stations.map(({ id }) => `station.${id}`),
    ];
    for (const key of keys) expect(contentTexts.pt).toHaveProperty([key]);
    for (const { sells } of Object.values(shops)) {
      for (const id of sells) expect(items).toHaveProperty(id);
      expect(sells).not.toContain(COIN);
    }
    for (const { id, kind } of worldMap.stations) if (kind === 'shop') expect(shops).toHaveProperty(id);
  });

  it('gathers and makes only what exists, with a name for each thing', () => {
    const used = [
      ...Object.values(resources).flatMap(({ tool, item }) => [tool, item]),
      ...Object.values(recipes).flatMap(({ tool, materials, product, burnt }) => [
        tool,
        ...Object.keys(materials),
        product,
        burnt,
      ]),
    ];
    for (const id of used) if (id) expect(items).toHaveProperty(id);
    const keys = [
      ...Object.keys(resources).map((id) => `resource.${id}`),
      ...SKILLS.map((id) => `skill.${id}`),
    ];
    for (const key of keys) expect(contentTexts.pt).toHaveProperty([key]);
  });

  it('has every resource somewhere a person can stand beside', () => {
    const { nodes, isWalkable } = worldMap;
    expect(new Set(nodes.map(({ id }) => id)).size).toBe(nodes.length);
    expect([...new Set(nodes.map(({ resource }) => resource))].sort()).toEqual(Object.keys(resources).sort());
    for (const { id, x, y } of nodes) {
      const beside = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => isWalkable(x + dx, y + dy)));
      expect([id, beside.includes(true)]).toEqual([id, true]);
    }
  });

  it('has the same texts in both languages, one for each region', () => {
    expect(Object.keys(contentTexts.en)).toEqual(Object.keys(contentTexts.pt));
    for (let y = 0; y < worldMap.size; y++) {
      for (let x = 0; x < worldMap.size; x++) {
        expect(contentTexts.pt).toHaveProperty([`region.${worldMap.regionAt(x, y).id}`]);
      }
    }
  });

  it('names every option of the looks, and keeps the ones characters may already have', () => {
    const keys = [
      ...appearances.body.map(({ id }) => `body.${id}`),
      ...appearances.hair.map(({ id, style }) => `color.${id.slice(style.length + 1)}`),
      ...appearances.hair.map(({ style }) => `style.${style}`),
      ...appearances.skin.map(({ id }) => `skin.${id}`),
    ];
    for (const key of keys) expect(contentTexts.pt).toHaveProperty([`appearance.${key}`]);
    // Written in the database: they may gain company at the end, and never leave or change places (D12).
    const { first, body, hair, skin } = appearances;
    expect(first).toEqual({ body: 2, hair: 25, skin: 6 });
    expect(body.slice(0, 2).map(({ id }) => id)).toEqual(['regular_a', 'regular_b']);
    expect(hair.slice(0, 25).map(({ id }) => id)).toEqual(
      ['parted', 'cropped', 'long', 'buns', 'bearded'].flatMap((style) =>
        ['black', 'brown', 'red', 'blond', 'grey'].map((color) => `${style}_${color}`),
      ),
    );
    expect(skin.slice(0, 6).map(({ id }) => id)).toEqual([1, 2, 3, 4, 5, 6].map((tone) => `tone_${tone}`));
  });

  it('changes version with the map, the texts or the terrains', () => {
    const versions = [
      contentVersion({ a: 1 }, 'x'),
      contentVersion({ a: 2 }, 'x'),
      contentVersion({ a: 1 }, 'y'),
    ];
    expect(new Set(versions).size).toBe(3);

    expect(CONTENT_VERSION).toMatch(/^[0-9a-f]{16}$/);
  });
});
