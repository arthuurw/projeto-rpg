import { type Appearance, type AppearanceOptions, appearances, type MonsterKind } from '@rpg/content';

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
  run: 'Jog_Fwd_Loop',
  strike: 'Sword_Attack',
  punch: 'Punch_Cross',
  hurt: 'Hit_Chest',
  die: 'Death01',
  chop: 'TreeChopping_Loop',
  use: 'Interact',
  /** Of the drowned: they stand swaying, drag themselves along and tear at people. */
  sway: 'Zombie_Idle_Loop',
  drag: 'Zombie_Walk_Fwd_Loop',
  claw: 'Zombie_Scratch',
} as const;
export type Motion = keyof typeof MOTIONS;
/** Whoever falls wakes up in town a tick later, 600 ms, and has to be seen on the ground before that. */
export const FALL_SPEED = 3;

/** How someone looks under the clothes: the parts and the colours that the options stand for. */
export interface Looks {
  body: Body;
  hair: Hair;
  skin: string;
  hairColor: string;
  /** Which of the colours of the common clothes. */
  dye: number;
}

/** Those there were when characters began to be made: one more would change the clothes of everybody. */
const COMMON_DYES = 3;

/** Clothes over a body, and which of their colours. */
export interface Dress {
  outfit: Outfit;
  dye: number;
  /** The colour of the hood, if there is one; it covers the hair. */
  hood: number | null;
}

/** What someone is seen in: what the items they wear say, and the common clothes for the rest. */
export function dressFor(
  { dye }: Pick<Looks, 'dye'>,
  { head, body }: { head: string | null; body: string | null },
  modelOf: (item: string) => string | undefined,
): Dress {
  const [clothes, cover] = [body, head].map((item) => (item ? worn(modelOf(item)) : null));
  const outfit = OUTFITS.find((name) => name === clothes?.shape);
  const isThere = (name: Outfit, colour: number) => DYES[name][colour] !== undefined;
  const isHooded = cover?.shape === partNames.hood && isThere('ranger', cover.dye);
  return {
    ...(outfit && clothes && isThere(outfit, clothes.dye)
      ? { outfit, dye: clothes.dye }
      : { outfit: 'peasant' as const, dye }),
    hood: isHooded ? cover.dye : null,
  };
}

/** How one of the drowned looks, in the same terms as people. */
export function monsterLooks({ body, hair, hairColor, skin, clothes, hood }: MonsterKind['model']): {
  looks: Looks;
  dress: Dress;
} {
  const style = HAIR.find((name) => name === hair);
  const [outfit, cover] = [worn(clothes), worn(hood)];
  const shape = OUTFITS.find((name) => name === outfit?.shape);
  if (!style || !shape || !outfit || !DYES[shape][outfit.dye] || (hood && cover?.shape !== partNames.hood))
    throw new Error(`no monster can wear ${clothes} and ${hair}`);
  return {
    looks: { body, hair: style, hairColor, skin, dye: outfit.dye },
    dress: { outfit: shape, dye: outfit.dye, hood: cover?.dye ?? null },
  };
}

/** `ranger/2` is the third colour of the clothes of a ranger. */
export function worn(model: string | undefined): { shape: string; dye: number } | null {
  const [, shape, dye] = /^([a-z]+)\/(\d)$/.exec(model ?? '') ?? [];
  return shape && dye ? { shape, dye: Number(dye) } : null;
}

/** What someone looks like: as they chose, or else what comes out of their id, always the same. */
export function looksOf(id: string, chosen: Appearance | null): Looks {
  const { body, hair, skin } = chosen ?? appearanceFrom(id);
  const [model, cut, tone] = [
    appearances.body.find((option) => option.id === body),
    appearances.hair.find((option) => option.id === hair),
    appearances.skin.find((option) => option.id === skin),
  ];
  const style = HAIR.find((name) => name === cut?.style);
  if (!model || !cut || !style || !tone) throw new Error(`no looks called ${body}, ${hair}, ${skin}`);
  return {
    body: model.model,
    hair: style,
    skin: tone.color,
    hairColor: cut.color,
    // Out of the rest, and not of the id, which nobody has while choosing: the portrait has to be right.
    dye: hash(`${body} ${hair} ${skin}`) % COMMON_DYES,
  };
}

/** Out of the first options only, so that one more option changes nobody who never chose (D12). */
export function appearanceFrom(id: string, options: AppearanceOptions = appearances): Appearance {
  let seed = hash(id);
  const pick = <T extends { id: string }>(from: readonly T[]): T => {
    const chosen = from[seed % from.length] as T;
    seed = Math.floor(seed / from.length);
    return chosen;
  };
  const { first } = options;
  const body = pick(options.body.slice(0, first.body));
  const hair = options.hair.slice(0, first.hair);
  return {
    body: body.id,
    // Anyone may choose a beard, but nobody is given one with this body.
    hair: pick(hair.filter(({ style }) => body.model === 'male' || style !== 'bearded')).id,
    skin: pick(options.skin.slice(0, first.skin)).id,
  };
}

/** FNV-1a, stirred: ids that only differ in the last letters have to look different too. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 0x01000193);
  value = Math.imul(value ^ (value >>> 15), 0x85ebca6b);
  return (value ^ (value >>> 13)) >>> 0;
}
