/** What the scenery is made of: each is a square of `scenery.webp`, in this order, and repeats over a surface. */
export const MATTERS = [
  'wood',
  'stone',
  'brick',
  'rubble',
  'plaster',
  'tiles',
  'metal',
  'bark',
  'leaves',
  'needles',
  'rock',
  'plants',
  'grass',
  'cloth',
  'glass',
  'dark',
] as const;
export type Matter = (typeof MATTERS)[number];

export const MATTER_SIZE = 512;
/** Those one sees through between the leaves. */
export const CUT_OUT: readonly Matter[] = ['leaves', 'needles', 'plants'];

/** Models of `scenery.glb` that are not objects of the map: the game puts them where one works or fell. */
export const FURNITURE = ['vein', 'anvil', 'oven', 'grave'] as const;
export type Furniture = (typeof FURNITURE)[number];
