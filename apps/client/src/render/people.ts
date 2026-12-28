/** What people are made of: the names the art script gives to the parts of a body, and the game asks for. */

/** Triangles a dressed body may have, whatever is in its hands apart (D10). */
export const LIMIT = 6000;

export const BODIES = ['male', 'female'] as const;
export type Body = (typeof BODIES)[number];

export const HAIR = ['parted', 'cropped', 'long', 'buns', 'bearded'] as const;
export type Hair = (typeof HAIR)[number];

export const OUTFITS = ['peasant', 'ranger'] as const;
export type Outfit = (typeof OUTFITS)[number];

/** Where each colour of the clothes is in the picture, in pixels. The parts come with the first one. */
export const PICTURE = { width: 2048, height: 3584 };
export const DYES: Record<Outfit, ReadonlyArray<{ x: number; y: number; size: number }>> = {
  peasant: [
    { x: 0, y: 0, size: 1024 },
    { x: 512, y: 2560, size: 512 },
    { x: 1024, y: 2560, size: 512 },
  ],
  ranger: [
    { x: 1024, y: 0, size: 1024 },
    { x: 1536, y: 2560, size: 512 },
    { x: 0, y: 3072, size: 512 },
  ],
};

/** Which colour of the person each vertex takes, over the one in the picture. */
export const TINT = { none: 0, skin: 1, hair: 2 } as const;
/** The linear light that skin and hair have in the picture, on average, before they are tinted. */
export const TINTED_LIGHT = 0.5;

/** Meshes of the file of each body. */
export const partNames = {
  head: 'head',
  hood: 'hood',
  hair: (hair: Hair) => `hair_${hair}`,
  outfit: (outfit: Outfit) => `outfit_${outfit}`,
};

/** What the game asks a body to do, and the motion of the packs that does it; where there is none, the closest. */
export const MOTIONS = {
  idle: 'Idle_Loop',
  walk: 'Walk_Loop',
  run: 'Jog_Fwd_Loop',
  strike: 'Sword_Attack',
  punch: 'Punch_Cross',
  hurt: 'Hit_Chest',
  die: 'Death01',
  chop: 'TreeChopping_Loop',
  use: 'Interact',
} as const;
export type Motion = keyof typeof MOTIONS;
/** Whoever falls wakes up in town a tick later, 600 ms, and has to be seen on the ground before that. */
export const FALL_SPEED = 3;

/** How someone looks under the clothes. */
export interface Appearance {
  body: Body;
  hair: Hair;
  /** Colours, as in a style sheet. */
  skin: number;
  hairColor: number;
  /** Which of the colours of the common clothes. */
  dye: number;
}

const SKINS = [0xf0c8a8, 0xdba77f, 0xc08a5e, 0x9a6640, 0x6f4529, 0x4a2d1c];
const HAIR_COLORS = [0x1f1a18, 0x3d2517, 0x6b4426, 0x8a3d1e, 0xb08a4a, 0x8d8a86];

/** Clothes over a body, and which of their colours. */
export interface Dress {
  outfit: Outfit;
  dye: number;
  /** The colour of the hood, if there is one; it covers the hair. */
  hood: number | null;
}

/** What someone is seen in: what the items they wear say, and the common clothes for the rest. */
export function dressFor(
  { dye }: Appearance,
  { head, body }: { head: string | null; body: string | null },
  modelOf: (item: string) => string | undefined,
): Dress {
  const [clothes, cover] = [body, head].map((item) => (item ? worn(modelOf(item)) : null));
  const outfit = OUTFITS.find((name) => name === clothes?.shape);
  return {
    ...(outfit && clothes ? { outfit, dye: clothes.dye } : { outfit: 'peasant' as const, dye }),
    hood: cover?.shape === partNames.hood ? cover.dye : null,
  };
}

/** `ranger/2` is the third colour of the clothes of a ranger. */
export function worn(model: string | undefined): { shape: string; dye: number } | null {
  const [, shape, dye] = /^([a-z]+)\/(\d)$/.exec(model ?? '') ?? [];
  return shape && dye ? { shape, dye: Number(dye) } : null;
}

/** The same person always looks the same. */
export function appearanceOf(id: string): Appearance {
  let seed = hash(id);
  const pick = <T>(options: readonly T[]): T => {
    const chosen = options[seed % options.length] as T;
    seed = Math.floor(seed / options.length);
    return chosen;
  };
  const body = pick(BODIES);
  return {
    body,
    hair: pick(HAIR.filter((hair) => body === 'male' || hair !== 'bearded')),
    skin: pick(SKINS),
    hairColor: pick(HAIR_COLORS),
    dye: pick([0, 1, 2]),
  };
}

/** FNV-1a, stirred: ids that only differ in the last letters have to look different too. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 0x01000193);
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b);
  return (value ^ (value >>> 13)) >>> 0;
}
