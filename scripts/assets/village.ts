/**
 * How each model of the map is put together, in metres: which pieces, where, and how they face. The front of
 * everything looks along Z, and a tile of the map is a metre.
 *
 * The map says how much ground each one may take, and `scenery.test.ts` checks that none takes more.
 */
import type { Matter } from '../../apps/client/src/render/matter.ts';

type Point = [x: number, y: number, z: number];

export interface Piece {
  shape:
    | {
        kind: 'model';
        name: string;
        /** At most this many. */
        triangles?: number;
        /** Only what it accepts. */
        keep?: (matter: Matter, corners: number[][]) => boolean;
        /** Which share of the leaves stays, and how much larger they get. */
        leaves?: { keep: number; growth: number };
      }
    | {
        kind: 'turned';
        matter: Matter;
        sides: number;
        profile: ReadonlyArray<readonly [radius: number, height: number]>;
        /** How many times the picture goes around and how much of it goes up each metre. */
        tiling: readonly [around: number, up: number, from?: number];
      };
  at?: Point;
  /** Degrees around X, Y and Z: it leans first and faces last. */
  turn?: Point;
  size?: number | Point;
}
export type Build = Piece[];

type Extra = Omit<Extract<Piece['shape'], { kind: 'model' }>, 'kind' | 'name'>;
const put = (
  name: string,
  at: Point = [0, 0, 0],
  facing = 0,
  extra: Extra & { size?: Piece['size'] } = {},
): Piece => {
  const { size, ...shape } = extra;
  return {
    shape: { kind: 'model', name, ...shape },
    at,
    turn: [0, facing, 0],
    ...(size === undefined ? {} : { size }),
  };
};

/** A straight piece of wood, or of something else, from one point up to another height. */
function beam(
  at: Point,
  long: number,
  thick: number,
  turn: Point = [0, 0, 0],
  matter: Matter = 'wood',
): Piece {
  const r = thick / Math.SQRT2;
  const profile = [
    [0, 0],
    [r, 0],
    [r, long],
    [0, long],
  ] as const;
  // The dark planks are the second quarter of the picture of the wood.
  return {
    shape: {
      kind: 'turned',
      matter,
      sides: 4,
      profile,
      tiling: [0.22, matter === 'wood' ? 0.05 : 0.5, 0.36],
    },
    at,
    turn,
  };
}

/** A flat board: long along X, deep along Z. */
function board(
  at: Point,
  [long, thick, deep]: Point,
  turn: Point = [0, 0, 0],
  matter: Matter = 'wood',
): Piece {
  const r = Math.SQRT1_2;
  const profile = [
    [0, 0],
    [r, 0],
    [r, 1],
    [0, 1],
  ] as const;
  return {
    shape: { kind: 'turned', matter, sides: 4, profile, tiling: [2, 0.1, 0.05] },
    at,
    turn,
    size: [long, thick, deep],
  };
}

const shrunk = (build: Build, by: number, [dx, dy, dz]: Point = [0, 0, 0]): Build =>
  build.map(({ at = [0, 0, 0], size = 1, ...piece }) => ({
    ...piece,
    at: [at[0] * by + dx, at[1] * by + dy, at[2] * by + dz],
    size: typeof size === 'number' ? size * by : [size[0] * by, size[1] * by, size[2] * by],
  }));

type Wall = 'plain' | 'beams' | 'window' | 'wide' | 'door';
type Stuff = 'plaster' | 'rubble';

/** One piece of wall, with the door or the window it is made for. */
function wall(kind: Wall, stuff: Stuff, at: Point, facing: number): Build {
  const name = { plaster: 'Wall_Plaster', rubble: 'Wall_UnevenBrick' }[stuff];
  if (kind === 'plain')
    return [put(stuff === 'plaster' ? `${name}_Straight_Base` : `${name}_Straight`, at, facing)];
  if (kind === 'beams')
    return [put(stuff === 'plaster' ? 'Wall_Plaster_Straight' : `${name}_Straight`, at, facing)];
  if (kind === 'window')
    return [
      put(`${name}_Window_Thin_Round`, at, facing),
      put('Window_Thin_Round1', at, facing, { triangles: 200 }),
      put('WindowShutters_Thin_Round_Open', at, facing),
    ];
  if (kind === 'wide')
    return [put(`${name}_Window_Wide_Round`, at, facing), put('Window_Wide_Round1', at, facing)];
  const turn = (facing * Math.PI) / 180;
  const hinge: Point = [at[0] - 0.51 * Math.cos(turn), at[1], at[2] + 0.51 * Math.sin(turn)];
  return [
    put(`${name}_Door_Round`, at, facing, { triangles: 110 }),
    put('DoorFrame_Round_WoodDark', at, facing, { triangles: 120 }),
    put('Door_1_Round', hinge, facing),
  ];
}

interface House {
  /** Pieces of wall across and deep. */
  wide: number;
  deep: number;
  /** From the ground up; each side from left to right as one looks at it. */
  floors: Array<{ stuff: Stuff; front: Wall[]; right: Wall[]; back: Wall[]; left: Wall[] }>;
}

function walls({ wide, deep, floors }: House): Build {
  return floors.flatMap(({ stuff, front, right, back, left }, floor) => {
    const y = floor * 3;
    const along = (i: number, half: number) => -half + 1 + 2 * i;
    const post = stuff === 'rubble' ? 'Corner_ExteriorWide_Wood' : 'Corner_Exterior_Wood';
    return [
      ...front.flatMap((kind, i) => wall(kind, stuff, [along(i, wide), y, deep], 0)),
      ...back.flatMap((kind, i) => wall(kind, stuff, [-along(i, wide), y, -deep], 180)),
      ...right.flatMap((kind, i) => wall(kind, stuff, [wide, y, -along(i, deep)], 90)),
      ...left.flatMap((kind, i) => wall(kind, stuff, [-wide, y, along(i, deep)], -90)),
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => put(post, [x * wide, y, z * deep]))),
    ];
  });
}

const ROOF_TRIANGLES = 750;
/** A roof over 4 metres, as long as asked, with the gables that close it; `pitch` makes it lower. */
function roof(long: 4 | 6, y: number, ridge: 'x' | 'z', pitch = 1): Build {
  const [facing, ends] = ridge === 'z' ? [0, [0, 180]] : [90, [90, -90]];
  return [
    put(`Roof_RoundTiles_4x${long}`, [0, y, 0], facing, {
      triangles: long === 4 ? ROOF_TRIANGLES : 950,
      size: [1, pitch, 1],
    }),
    ...ends.map((end) => {
      const turn = (end * Math.PI) / 180;
      return put('Roof_Front_Brick4', [(Math.sin(turn) * long) / 2, y, (Math.cos(turn) * long) / 2], end, {
        triangles: 130,
        size: [1, pitch, 1],
      });
    }),
  ];
}

/** Boards leaning on something, with their high side at the back. */
const awning = (at: Point, facing = 0, size: Piece['size'] = 1) =>
  put('Roof_Wooden_2x1', at, facing, { size });

const homeA: Build = shrunk(
  [
    ...walls({
      wide: 2,
      deep: 2,
      floors: [
        {
          stuff: 'plaster',
          front: ['door', 'wide'],
          right: ['window', 'plain'],
          back: ['plain', 'window'],
          left: ['plain', 'window'],
        },
      ],
    }),
    ...roof(4, 3, 'z', 0.62),
    put('Prop_Chimney2', [1.35, 2.6, -0.8], 0, { size: 0.9 }),
  ],
  0.88,
);

const homeB: Build = shrunk(
  [
    ...walls({
      wide: 2,
      deep: 2,
      floors: [
        {
          stuff: 'rubble',
          front: ['window', 'door'],
          right: ['window', 'window'],
          back: ['window', 'plain'],
          left: ['plain', 'window'],
        },
      ],
    }),
    ...roof(4, 3, 'x', 0.85),
    put('Roof_Dormer_RoundTile', [-0.4, 3.85, 0.15], -90, { triangles: 420, size: 0.8 }),
    put('Prop_Chimney', [-1.1, 3.3, -0.95], 0, { triangles: 160, size: 0.85 }),
  ],
  0.88,
);

const tavern: Build = shrunk(
  [
    ...walls({
      wide: 3,
      deep: 2,
      floors: [
        {
          stuff: 'rubble',
          front: ['wide', 'door', 'wide'],
          right: ['window', 'plain'],
          back: ['window', 'plain', 'window'],
          left: ['plain', 'window'],
        },
        {
          stuff: 'plaster',
          front: ['window', 'beams', 'window'],
          right: ['beams', 'window'],
          back: ['beams', 'window', 'beams'],
          left: ['window', 'beams'],
        },
      ],
    }),
    ...roof(6, 6, 'x'),
    put('Prop_Chimney', [-2, 6.35, -0.95], 0, { triangles: 160 }),
    // The sign over the door.
    beam([0.95, 2.95, 2.05], 0.55, 0.1, [90, 0, 0]),
    board([0.95, 2.35, 2.42], [0.07, 0.5, 0.42]),
  ],
  0.76,
);

const chapel: Build = [
  ...shrunk(
    [
      ...walls({
        wide: 2,
        deep: 2,
        floors: [
          {
            stuff: 'rubble',
            front: ['plain', 'plain'],
            right: ['window', 'window'],
            back: ['window', 'window'],
            left: ['window', 'window'],
          },
        ],
      }),
      ...roof(4, 3, 'z'),
    ],
    0.86,
    [0, 0, -0.4],
  ),
  ...shrunk(
    [
      ...walls({
        wide: 1,
        deep: 1,
        floors: [
          { stuff: 'rubble', front: ['door'], right: ['plain'], back: ['plain'], left: ['plain'] },
          { stuff: 'rubble', front: ['window'], right: ['plain'], back: ['plain'], left: ['plain'] },
        ],
      }),
      put('Roof_Tower_RoundTiles', [0, 6, 0], 0, { triangles: 900, size: [0.5, 0.5, 0.5] }),
    ],
    0.9,
    [0, 0, 1.3],
  ),
];

const tower: Build = shrunk(
  [
    ...walls({
      wide: 1,
      deep: 1,
      floors: [
        { stuff: 'rubble', front: ['door'], right: ['plain'], back: ['plain'], left: ['plain'] },
        { stuff: 'plaster', front: ['wide'], right: ['wide'], back: ['wide'], left: ['wide'] },
      ],
    }),
    ...[0, 90, 180, 270].map((facing) =>
      put('Balcony_Cross_Straight', [0, 3, 0], facing, { triangles: 110 }),
    ),
    ...[0, 90, 180, 270].map((facing) => {
      const turn = (facing * Math.PI) / 180;
      return board([Math.sin(turn) * 1.05, 2.9, Math.cos(turn) * 1.05], [2.2, 0.1, 0.4], [0, facing, 0]);
    }),
    put('Roof_Tower_RoundTiles', [0, 6, 0], 0, { triangles: 1000, size: [0.52, 0.5, 0.52] }),
  ],
  1.16,
);

const market: Build = [
  // Four posts and a roof of boards on both sides, over a counter with things for sale.
  ...[-2.2, 0, 2.2].flatMap((x) => [-1.35, 1.35].map((z) => beam([x, 0, z], 2.35, 0.16))),
  ...[-1.12, 1.12].flatMap((x) => [
    awning([x, 2.3, 0], 0, [1.03, 1, 1.12]),
    awning([x, 2.3, 0], 180, [1.03, 1, 1.12]),
  ]),
  ...[-1.35, 1.35].map((z) => board([0, 2.25, z], [4.6, 0.14, 0.16])),
  board([0, 3.33, 0], [4.7, 0.12, 0.3]),
  board([-0.9, 0.85, 0.85], [2.4, 0.08, 0.7]),
  board([-0.9, 0, 0.85], [2.2, 0.85, 0.5], [0, 0, 0], 'wood'),
  put('Prop_Crate', [1.3, 0, 0.7], 12, { size: 0.75 }),
  put('Prop_Crate', [1.55, 0, -0.55], -8, { size: 0.85 }),
  put('Prop_Crate', [1.45, 0.9, -0.5], 20, { size: 0.55 }),
  ...[-1.7, -1.1, -0.5].map((x, i): Piece => sack([x, 0.93, 0.85], 0.5 + i * 0.04)),
  put('Prop_Wagon', [-0.8, 0, -0.75], 90, { triangles: 420, size: 0.42 }),
];

function sack(at: Point, size = 1): Piece {
  const profile = [
    [0.0, 0],
    [0.3, 0.02],
    [0.38, 0.2],
    [0.33, 0.45],
    [0.12, 0.62],
    [0.17, 0.72],
    [0, 0.7],
  ] as const;
  return { shape: { kind: 'turned', matter: 'cloth', sides: 9, profile, tiling: [2, 1] }, at, size };
}

function barrel(at: Point, size = 1): Build {
  const shell = [
    [0, 0.03],
    [0.3, 0],
    [0.37, 0.28],
    [0.39, 0.45],
    [0.37, 0.62],
    [0.3, 0.9],
    [0.27, 0.9],
    [0.26, 0.84],
    [0, 0.84],
  ] as const;
  const hoop = [
    [0.355, 0.17],
    [0.375, 0.17],
    [0.385, 0.25],
    [0.36, 0.25],
  ] as const;
  const iron = (y: number, turn: Point): Piece => ({
    shape: { kind: 'turned', matter: 'metal', sides: 12, profile: hoop, tiling: [1, 0.2, 0.05] },
    at: [at[0], at[1] + y * size, at[2]],
    turn,
    size,
  });
  return [
    {
      shape: { kind: 'turned', matter: 'wood', sides: 12, profile: shell, tiling: [1.5, 0.11, 0.02] },
      at,
      size,
    },
    iron(0, [0, 0, 0]),
    iron(0.9, [180, 0, 0]),
  ];
}

const forge: Build = [
  ...shrunk(
    [
      ...walls({
        wide: 2,
        deep: 2,
        floors: [
          {
            stuff: 'rubble',
            front: ['door', 'wide'],
            right: ['plain', 'plain'],
            back: ['plain', 'window'],
            left: ['window', 'plain'],
          },
        ],
      }),
      ...roof(4, 3, 'x', 0.62),
      put('Prop_Chimney', [1.05, 2.05, -0.75], 0, { triangles: 200, size: 1.2 }),
    ],
    0.8,
    [-0.55, 0, -0.2],
  ),
  // Where the work is done, under boards, against the side of the house.
  ...[-1.6, 1.2].map((z) => beam([2.35, 0, z], 1.95, 0.15)),
  put('Roof_Wooden_2x1', [1.02, 1.95, -0.2], 90, { size: [1.45, 0.9, 0.95] }),
  ...barrel([2.05, 0, -1.25], 0.75),
  put('Prop_Crate', [1.35, 0, -1.3], 10, { size: 0.6 }),
];

const stone = (name: '1' | '2' | '3', at: Point, facing: number, size: Piece['size'], triangles = 160) =>
  put(`Rock_Medium_${name}`, at, facing, { triangles, size });

const mine: Build = [
  // A hill of stones, with the way in propped up with wood.
  stone('3', [-1.45, 0, -0.5], 20, [0.72, 1.35, 0.85]),
  stone('1', [1.5, 0, -0.55], 200, [0.76, 1.45, 0.85]),
  stone('2', [0.1, 0.2, -1.1], 80, [0.75, 1.95, 1.2]),
  stone('2', [0, 2.15, -0.35], 10, [0.95, 0.75, 0.75]),
  stone('1', [-2.1, 0, 1.2], 130, [0.32, 0.55, 0.4], 110),
  stone('3', [2.2, 0, 1.3], 40, [0.3, 0.5, 0.3], 110),
  board([0, 0.05, 0.86], [1.75, 2.15, 0.5], [0, 0, 0], 'dark'),
  beam([-0.95, 0, 1.15], 2.25, 0.28, [0, 0, -3]),
  beam([0.95, 0, 1.15], 2.25, 0.28, [0, 0, 3]),
  beam([-1.3, 2.3, 1.15], 2.6, 0.3, [0, 0, -90]),
  beam([-0.7, 0, 1.55], 2.15, 0.2, [0, 0, -2]),
  beam([0.7, 0, 1.55], 2.15, 0.2, [0, 0, 2]),
  beam([-1, 2.15, 1.55], 2, 0.2, [0, 0, -90]),
  // Rails going in.
  ...[-0.3, 0.3].map((x) => board([x, 0.05, 1.65], [0.07, 0.08, 1.5], [0, 0, 0], 'metal')),
  ...[1.1, 1.6, 2.1].map((z) => board([0, 0, z], [0.95, 0.06, 0.16])),
];

const well: Build = [
  {
    shape: {
      kind: 'turned',
      matter: 'brick',
      sides: 12,
      profile: [
        [0.78, 0],
        [0.74, 0.75],
        [0.8, 0.77],
        [0.8, 0.88],
        [0.55, 0.88],
        [0.55, 0.3],
      ],
      tiling: [3, 0.6],
    },
  },
  {
    shape: {
      kind: 'turned',
      matter: 'dark',
      sides: 12,
      profile: [
        [0.56, 0],
        [0, 0],
      ],
      tiling: [1, 1],
    },
    at: [0, 0.5, 0],
  },
  ...[-0.68, 0.68].map((x) => beam([x, 0.8, 0], 1.25, 0.13)),
  beam([-0.72, 1.6, 0], 1.44, 0.1, [0, 0, -90]),
  {
    shape: {
      kind: 'turned',
      matter: 'cloth',
      sides: 8,
      profile: [
        [0.1, 0],
        [0.1, 0.5],
      ],
      tiling: [1, 2],
    },
    at: [-0.25, 1.6, 0],
    turn: [0, 0, -90],
  },
  awning([0, 2.02, 0], 0, [0.82, 0.62, 0.62]),
  awning([0, 2.02, 0], 180, [0.82, 0.62, 0.62]),
];

const tent: Build = [
  // Cloth over a ridge, open at the front, held by poles that cross.
  board([-0.5, 0.8, 0], [1.85, 0.03, 1.8], [0, 0, 61], 'cloth'),
  board([0.5, 0.8, 0], [1.85, 0.03, 1.8], [0, 0, -61], 'cloth'),
  {
    shape: {
      kind: 'turned',
      matter: 'dark',
      sides: 3,
      profile: [
        [0, 0],
        [1.05, 0],
      ],
      tiling: [1, 1],
    },
    at: [0, 0.52, -0.6],
    turn: [90, 0, 0],
    size: [0.85, 1, 0.98],
  },
  ...[-0.85, 0.85].flatMap((z) => [
    beam([-0.92, 0, z], 2, 0.07, [0, 0, -29]),
    beam([0.92, 0, z], 2, 0.07, [0, 0, 29]),
  ]),
  beam([0, 1.62, -0.92], 1.84, 0.07, [90, 0, 0]),
  board([0.08, 0, 0.2], [0.95, 0.12, 1.2], [0, 6, 0], 'cloth'),
];

const debris: Build = [
  // What is left of a bridge.
  beam([-0.75, -0.3, -0.7], 1.7, 0.2, [6, 0, 4]),
  beam([0.8, -0.3, -0.75], 1.15, 0.2, [-8, 0, -5]),
  beam([-0.8, -0.3, 0.75], 0.95, 0.2, [-10, 0, 8]),
  ...[-0.75, -0.42, -0.08, 0.3].map((z, i) =>
    board(
      [-0.1 + i * 0.05, 0.42 - i * 0.06, z],
      [1.75 - i * 0.15, 0.07, 0.27],
      [4 * i - 5, 6 * i - 9, 5 - i * 6],
    ),
  ),
  board([0.35, 0.02, 0.7], [1.2, 0.07, 0.26], [0, 35, 4]),
  stone('1', [0.6, -0.1, 0.55], 40, 0.17, 60),
];

const wagon: Build = [put('Prop_Wagon', [0, 0, 0.34], 0, { triangles: 520, size: 0.3 })];

const openCrate: Build = [
  ...[-0.36, 0.36].map((x) => board([x, 0, 0], [0.06, 0.55, 0.78])),
  ...[-0.36, 0.36].map((z) => board([0, 0, z], [0.72, 0.55, 0.06])),
  board([0, 0.02, 0], [0.7, 0.3, 0.7], [0, 0, 0], 'dark'),
  sack([-0.12, 0.2, 0.08], 0.5),
  sack([0.16, 0.18, -0.12], 0.45),
  board([0.4, 0, 0.05], [0.05, 0.62, 0.6], [0, 8, -12]),
];

const stump: Build = [
  {
    shape: {
      kind: 'turned',
      matter: 'bark',
      sides: 9,
      profile: [
        [0.42, -0.1],
        [0.3, 0.1],
        [0.25, 0.32],
        [0.24, 0.42],
      ],
      tiling: [1, 1],
    },
  },
  {
    shape: {
      kind: 'turned',
      matter: 'wood',
      sides: 9,
      profile: [
        [0.24, 0],
        [0, 0.02],
      ],
      tiling: [0.5, 0.3, 0.66],
    },
    at: [0, 0.42, 0],
  },
];

/** The stones of a vein; what can be taken from it is drawn by the game, over them. */
const vein: Build = [
  stone('1', [0.02, -0.06, -0.08], 30, [0.3, 0.33, 0.3], 120),
  stone('2', [0.3, -0.03, 0.22], 100, [0.13, 0.17, 0.14], 60),
  stone('2', [-0.32, -0.03, -0.2], 250, [0.12, 0.14, 0.13], 60),
];

const anvil: Build = [
  // Iron over what is left of a trunk.
  {
    shape: {
      kind: 'turned',
      matter: 'bark',
      sides: 10,
      profile: [
        [0.36, -0.05],
        [0.31, 0.06],
        [0.3, 0.42],
      ],
      tiling: [2, 1.5],
    },
  },
  {
    shape: {
      kind: 'turned',
      matter: 'wood',
      sides: 10,
      profile: [
        [0.3, 0],
        [0, 0.005],
      ],
      tiling: [0.5, 0.3, 0.66],
    },
    at: [0, 0.42, 0],
  },
  board([0, 0.42, 0], [0.36, 0.09, 0.27], [0, 0, 0], 'metal'),
  board([0, 0.5, 0], [0.18, 0.15, 0.17], [0, 0, 0], 'metal'),
  board([0.04, 0.64, 0], [0.54, 0.15, 0.26], [0, 0, 0], 'metal'),
  {
    shape: {
      kind: 'turned',
      matter: 'metal',
      sides: 8,
      profile: [
        [0.1, 0],
        [0.07, 0.17],
        [0.01, 0.32],
      ],
      tiling: [1, 0.6, 0.1],
    },
    at: [-0.22, 0.72, 0],
    turn: [0, 0, 90],
  },
];

const oven: Build = [
  board([0, 0, 0], [0.95, 0.45, 0.95], [0, 0, 0], 'brick'),
  {
    shape: {
      kind: 'turned',
      matter: 'plaster',
      sides: 14,
      profile: [
        [0.47, 0],
        [0.45, 0.17],
        [0.34, 0.34],
        [0.17, 0.44],
        [0, 0.46],
      ],
      tiling: [2, 0.8],
    },
    at: [0, 0.45, 0],
  },
  {
    shape: {
      kind: 'turned',
      matter: 'brick',
      sides: 8,
      profile: [
        [0.12, 0],
        [0.1, 0.55],
        [0.14, 0.56],
        [0.14, 0.62],
        [0.06, 0.62],
      ],
      tiling: [0.6, 0.8],
    },
    at: [0, 0.78, -0.18],
  },
  // The mouth, with the fire in it.
  board([0, 0.45, 0.4], [0.46, 0.33, 0.14], [0, 0, 0], 'brick'),
  board([0, 0.46, 0.41], [0.32, 0.26, 0.14], [0, 0, 0], 'dark'),
  board([0, 0.46, 0.42], [0.24, 0.1, 0.13], [0, 0, 0], 'glass'),
];

const grave: Build = [
  // A cross of driftwood over a mound of stones.
  stone('2', [0, -0.03, 0.05], 20, [0.26, 0.17, 0.2], 90),
  stone('1', [0.24, -0.03, 0.12], 140, [0.1, 0.12, 0.12], 50),
  beam([0, 0, -0.12], 1, 0.12, [-4, 0, 3]),
  beam([-0.29, 0.7, -0.13], 0.58, 0.1, [0, 0, -86]),
];

export const MODELS: Record<string, Build> = {
  vein,
  anvil,
  oven,
  grave,
  tower,
  tavern,
  chapel,
  market,
  forge,
  home_a: homeA,
  home_b: homeB,
  well: shrunk(well, 0.92),
  mine,
  tent,
  bridge_debris: shrunk(debris, 0.8),
  barrel: barrel([0, 0, 0]),
  crate: [put('Prop_Crate', [0, 0, 0], 0, { size: 0.72 })],
  sack: [sack([0, 0, 0], 0.95), sack([0.34, 0, 0.2], 0.7)],
  crate_open: shrunk(openCrate, 0.9),
  wheelbarrow: wagon,
  tree_a: [put('Pine_2', [0, 0, 0], 0, { triangles: 700, size: [0.42, 0.6, 0.42] })],
  tree_b: [
    put('CommonTree_5', [0, 0, 0], 0, {
      triangles: 190,
      leaves: { keep: 0.34, growth: 1.75 },
      size: [0.56, 0.6, 0.56],
    }),
  ],
  tree_stump: stump,
  rock_c: [stone('2', [0, -0.05, 0], 0, [0.27, 0.36, 0.3], 130)],
  rock_e: [stone('3', [0, 0, -0.2], 0, [0.28, 0.34, 0.24], 160)],
  waterplant_a: [put('Plant_1', [0, 0, 0], 0, { size: 0.55 })],
  waterplant_b: [put('Grass_Wispy_Tall', [0, 0, 0], 0, { triangles: 170, size: 0.75 })],
};
