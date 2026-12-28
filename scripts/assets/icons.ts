/**
 * The picture of each item, drawn here for this game: solid shapes lit from the top left, each kind of metal in
 * the same shape and in a colour of its own.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = 'apps/client/src/assets/icons';

/** Lit, plain and shaded colour of what things are made of. */
const STUFF = {
  copper: ['#ffc79a', '#cc6f35', '#6e3114'],
  iron: ['#f2f5f7', '#97a2a9', '#454e55'],
  tidesteel: ['#c9fff6', '#36a3a5', '#0f4a55'],
  wood: ['#cf9a63', '#8a5a33', '#452914'],
  leather: ['#c98d5c', '#8a5433', '#42240f'],
  cloth: ['#e8d3a6', '#b8925c', '#6b4c28'],
  gold: ['#fff0a8', '#e3ac33', '#83560f'],
  stone: ['#b9b4ad', '#7a746e', '#3b3733'],
  crust: ['#f6cf8b', '#c9823a', '#74400f'],
  cooked: ['#f0bd74', '#b96f2f', '#66340f'],
  burnt: ['#6e635c', '#38302c', '#120e0c'],
  silver: ['#e3f1fa', '#8fadc4', '#425f78'],
  green: ['#c3dba6', '#728f5c', '#34492c'],
  red: ['#f2b69a', '#b4614a', '#5d271c'],
  weed: ['#a8d667', '#4f8a3a', '#1f4a22'],
  wool: ['#e39083', '#a8483e', '#56201b'],
  night: ['#7f97b5', '#3f5877', '#1a2a40'],
  glow: ['#fffbd6', '#ffc84a', '#d9731f'],
} as const;
type Stuff = keyof typeof STUFF;

const INK = '#1a110a';

/** A solid: its outline, filled with light falling off towards the bottom right. */
const solid = (d: string, stuff: Stuff, extra = '') =>
  `<path d="${d}" fill="url(#${stuff})" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"${extra}/>`;
/** Where light catches an edge, and where it does not reach. */
const shine = (d: string, width = 1.8, opacity = 0.75) =>
  `<path d="${d}" fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;
const glint = (d: string, opacity = 0.45) => `<path d="${d}" fill="#fff" opacity="${opacity}"/>`;
const shade = (d: string, opacity = 0.32) => `<path d="${d}" fill="${INK}" opacity="${opacity}"/>`;
const crease = (d: string, width = 1.4, opacity = 0.6) =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width}" stroke-linecap="round" opacity="${opacity}"/>`;
const rivet = (x: number, y: number, stuff: Stuff = 'iron') =>
  `<circle cx="${x}" cy="${y}" r="2" fill="url(#${stuff})" stroke="${INK}" stroke-width=".9"/>`;

type Metal = 'copper' | 'iron' | 'tidesteel';

const sword = (metal: Metal) =>
  [
    solid('M57 5 55 18 27 46 18 37 46 9Z', metal),
    glint('M57 5 46 9 18 37 22.500 41.500Z', 0.4),
    crease('M53 10 25 41', 1.2, 0.45),
    solid('M12 33c3-3 6-2 8 0l11 11c2 2 3 5 0 8-3 1-4-1-6-3L15 39c-2-2-4-3-3-6Z', metal),
    shine('M15 34 28 47', 1.4, 0.6),
    solid('M17 43 21 47 13 55 9 51Z', 'leather'),
    crease('M15 45 19 49M12.500 47.500 16.500 51.500'),
    solid('M9.500 50a4.500 4.500 0 1 0 .1 0Z', 'gold'),
  ].join('');

const helm = (metal: Metal) =>
  [
    solid('M10 41C8 19 19 7 32 7s24 12 22 34l-2 14H41V39c0-5-18-5-18 0v16H12Z', metal),
    glint('M14 34c0-13 6-22 15-24-6 6-9 14-9 25l-1 16h-3Z', 0.4),
    shade('M54 41C55 27 51 17 44 11c4 10 5 21 4 44h4Z', 0.28),
    solid('M28.500 6h7l1.500 33-5 5-5-5Z', metal),
    shine('M30.500 9 29.500 37', 1.5, 0.7),
    crease('M12 45h10M42 45h10', 1.2, 0.5),
    rivet(16, 50),
    rivet(48, 50),
  ].join('');

const cuirass = (metal: Metal) =>
  [
    solid('M17 9c4 5 9 7 15 7s11-2 15-7l9 7-5 13c1 9 0 17-4 25-9 4-21 4-30 0-4-8-5-16-4-25L8 16Z', metal),
    glint('M17 12c3 5 8 7 14 8-9 3-12 9-12 17l-3-8-5-12Z', 0.4),
    shade('M47 9l9 7-5 13c1 9 0 17-4 25l-9 2.500c6-10 8-22 7-32Z', 0.25),
    crease('M32 20v33M18 38c8 5 20 5 28 0', 1.4, 0.55),
    shine('M20 27c2-4 5-6 9-6M35 21c4 0 7 2 9 5', 1.6, 0.6),
    rivet(15, 18),
    rivet(49, 18),
    crease('M17 54c9 3 21 3 30 0', 1.2, 0.5),
  ].join('');

const shield = (metal: Metal) =>
  [
    solid('M32 5 55 12c1 22-7 37-23 47C16 49 8 34 9 12Z', metal),
    solid('M32 12 48 17c0 15-5 26-16 34C21 43 16 32 16 17Z', 'wood'),
    crease('M24 15v29M32 13v37M40 15v29', 1.1, 0.45),
    solid('M29 11h6v40l-3 2.500-3-2.500ZM16 24h32l-1 6H17Z', metal),
    solid('M32 20a7 7 0 1 0 .1 0Z', metal),
    glint('M32 21.500c-4 0-6 3-5.500 6 1-3 4-4 7-4Z', 0.7),
    shine('M12.500 14.500 31 8.500', 1.6, 0.6),
    rivet(13, 17),
    rivet(51, 17),
    rivet(32, 55),
  ].join('');

const bar = (metal: Metal) =>
  [
    solid('M8 42 20 27H50L58 42 54 52H12Z', metal),
    solid('M8 42 20 27H50L58 42Z', metal),
    glint('M14 39 22 29.500H36L30 39Z', 0.55),
    shade('M8 42H58L54 52H12Z', 0.25),
    shine('M10.500 43.500H55', 1.2, 0.5),
    crease('M37 34h9M36 37h6', 1.3, 0.45),
  ].join('');

const ore = (metal: Metal) =>
  [
    solid('M9 44 14 27 27 16 43 17 55 31 54 46 42 55H20Z', 'stone'),
    glint('M14 27 27 16 33 24 22 33Z', 0.35),
    shade('M55 31 54 46 42 55 38 40 43 29Z', 0.3),
    crease('M22 33 33 24 43 29M22 33 20 55M38 40 22 33M38 40 42 55', 1.2, 0.45),
    solid('M23 38 29 33 35 38 31 46 25 45Z', metal),
    solid('M38 23 44 21 48 27 43 31 38 28Z', metal),
    solid('M42 42 47 38 50 43 46 48Z', metal),
    glint('M23 38 29 33 30 37 26 41ZM38 23 44 21 42 25ZM42 42 47 38 46 42Z', 0.7),
  ].join('');

const fish = (stuff: Stuff, body: string, fins: string, marks: string) =>
  [
    solid(fins, stuff),
    solid(body, stuff),
    marks,
    `<circle cx="14.500" cy="31" r="2.600" fill="#f6ead0" stroke="${INK}" stroke-width="1"/><circle cx="14" cy="31" r="1.300" fill="${INK}"/>`,
  ].join('');
const SARDINE = [
  'M5 33c9-9 29-11 43-1-13 10-34 10-43 1Z',
  'M45 32 59 21c-2 7-2 15 0 22ZM24 26l9-7 4 8Z',
] as const;
const SEABASS = [
  'M5 33C12 19 33 16 48 31 34 48 13 47 5 33Z',
  'M45 31 59 19c-2 8-2 17 0 25ZM20 22c5-9 13-10 20-7l-3 9Z',
] as const;
const GROUPER = [
  'M4 34C9 15 34 11 49 30 38 53 12 54 4 34Z',
  'M46 30 60 22c-1 6-1 13 0 19ZM17 21c5-11 17-13 26-6l-5 9ZM25 46l8 9 5-10Z',
] as const;
const flank = shine('M12 27c8-6 20-6 29 0', 1.8, 0.6) + crease('M20 27c3 4 3 9 0 13', 1.4, 0.55);
const grill = crease('M25 26l5 13M32 25l5 12M39 27l3 7', 2.2, 0.7) + shine('M12 27c5-4 10-5 15-5', 1.6, 0.5);
const scales = crease('M26 28c2 2 2 5 0 7M32 27c2 3 2 6 0 9M38 28c1 2 1 5 0 7', 1.1, 0.45);
const spots = shade(
  'M27 27a2 2 0 1 0 .1 0ZM35 24a2.500 2.500 0 1 0 .1 0ZM36 35a2 2 0 1 0 .1 0ZM28 39a2 2 0 1 0 .1 0Z',
  0.45,
);

const handle = (d: string) => solid(d, 'wood');

const ICONS: Record<string, string> = {
  bread: [
    solid('M7 39c0-14 11-22 25-22s25 8 25 22c0 7-5 11-11 11H18c-6 0-11-4-11-11Z', 'crust'),
    glint('M12 34c2-9 10-14 20-14-7 3-12 8-14 15Z', 0.4),
    shade('M7 41c8 5 42 5 50 0-1 6-5 9-11 9H18c-6 0-10-3-11-9Z', 0.22),
    `<path d="M20 26l6 11M31 22l5 13M43 24l3 11" fill="none" stroke="#fbe6b9" stroke-width="3.500" stroke-linecap="round"/>`,
    crease('M18.500 27l6 11M29.500 23l5 13M41.500 25l3 11', 1.2, 0.5),
  ].join(''),
  coin: [
    ...[
      [25, 47],
      [25, 41],
      [40, 34],
      [40, 28],
    ].map(
      ([x = 0, y = 0]) =>
        solid(`M${x - 17} ${y}v4c0 5 8 8 17 8s17-3 17-8v-4Z`, 'gold') +
        `<ellipse cx="${x}" cy="${y}" rx="17" ry="8" fill="url(#gold)" stroke="${INK}" stroke-width="1.800"/>`,
    ),
    `<ellipse cx="40" cy="28" rx="12" ry="5" fill="none" stroke="#83560f" stroke-width="1.300"/>`,
    crease('M40 24.500v7M36 28h8', 1.6, 0.6),
    shine('M25.500 25c3-3 7-4 12-4', 1.6, 0.85),
    shine('M10.500 38c2-2 5-3 9-3.500', 1.6, 0.6),
  ].join(''),
  deck_knife: [
    solid('M56 8C58 22 46 33 31 41l-7-7C33 24 43 12 56 8Z', 'iron'),
    glint('M56 8C43 13 33 24 24 34l3 3C36 27 46 17 56 8Z', 0.5),
    solid('M21 31 34 44 30 48 17 35Z', 'gold'),
    solid('M19 37 28 46 15 58C10 60 5 55 7 50Z', 'wood'),
    rivet(20, 45, 'gold'),
    rivet(14, 51, 'gold'),
    shine('M19.500 40 10 50', 1.3, 0.45),
  ].join(''),
  fishing_line: [
    solid('M15 14h26v6H15ZM15 44h26v6H15Z', 'wood'),
    solid('M18 20h20v24H18Z', 'cloth'),
    crease('M18 24h20M18 28h20M18 32h20M18 36h20M18 40h20', 1.1, 0.55),
    shine('M21 21v22', 2, 0.45),
    `<path d="M38 40c10 0 14-3 14-12V12" fill="none" stroke="#efe2c0" stroke-width="1.800"/>`,
    `<path d="M52 12v22c0 9-12 9-12 1" fill="none" stroke="${INK}" stroke-width="4.200" stroke-linecap="round"/><path d="M52 12v22c0 9-12 9-12 1l3 2" fill="none" stroke="#c3ccd0" stroke-width="2.200" stroke-linecap="round"/>`,
    shine('M16.500 16h10', 1.3, 0.5),
  ].join(''),
  hammer: [
    handle('M29 25 36 24 41 57c0 3-6 4-7 1Z'),
    shine('M31.500 29 36 55', 1.3, 0.45),
    solid('M9 11 45 7l10 6-1 7-8 3-35 4Z', 'iron'),
    glint('M9 11 45 7l3 3-37 5Z', 0.6),
    shade('M11 21 46 17l8-3v6l-8 3-35 4Z', 0.28),
    solid('M27 8.500 37 7.500 38 25 29 26Z', 'iron'),
  ].join(''),
  padded_vest: [
    solid('M18 9c4 6 24 6 28 0l10 8-6 12v26H14V29L8 17Z', 'cloth'),
    glint('M18 12 11 18l5 10v24h5V24Z', 0.35),
    shade('M46 9l10 8-6 12v26h-9c3-14 4-30 5-46Z', 0.24),
    crease('M32 15v40M14 31h36M14 39h36M14 47h36M23 16v39M41 16v39', 1.2, 0.42),
    solid('M30 22h4v4h-4ZM30 33h4v4h-4ZM30 44h4v4h-4Z', 'leather'),
  ].join(''),
  pickaxe: [
    handle('M29 18 35 16 40 57c0 3-6 4-6 1Z'),
    shine('M32 24 36 55', 1.3, 0.45),
    solid('M5 30C13 13 30 6 58 17 44 16 36 18 34 21l-7 2C19 21 12 23 5 30Z', 'iron'),
    glint('M8 26C16 14 31 9 50 14 34 12 18 17 8 26Z', 0.6),
    solid('M26 11 36 9 38 22 28 24Z', 'iron'),
    rivet(32, 16),
  ].join(''),
  plank_shield: [
    solid('M10 12 22 8v48L13 47C10 36 9 24 10 12Z', 'wood'),
    solid('M22 8h20v48l-10 4-10-4Z', 'wood'),
    solid('M42 8l12 4c1 12 0 24-3 35l-9 9Z', 'wood'),
    crease('M27 12v14M36 30v18M47 16v14M16 20v16M31 40v14', 1.2, 0.4),
    solid('M9 19 55 19v7H9.500ZM11 39h42l-2 7H13Z', 'iron'),
    shine('M11 20.500h42M13 40.500h38', 1.2, 0.6),
    ...[15, 32, 49].flatMap((x) => [rivet(x, 22.5), rivet(x, 42.5)]),
  ].join(''),
  wool_cap: [
    solid('M12 41C12 21 20 12 32 12s20 9 20 29Z', 'wool'),
    glint('M16 38c0-13 5-20 13-23-4 6-6 13-6 23Z', 0.35),
    crease('M22 40c0-12 2-19 6-26M32 40V13M42 40c0-12-2-19-6-26', 1.3, 0.45),
    solid('M9 40c0-3 2-4 5-4h36c3 0 5 1 5 4v7c0 3-2 4-5 4H14c-3 0-5-1-5-4Z', 'cloth'),
    crease('M16 38v11M22 38v11M28 38v11M34 38v11M40 38v11M46 38v11', 1.3, 0.4),
    solid('M32 5a5.500 5.500 0 1 0 .1 0Z', 'cloth'),
  ].join(''),
  keeper_hood: [
    solid('M32 6C16 8 10 22 11 38l-4 17h50l-4-17C54 22 48 8 32 6Z', 'night'),
    glint('M30 9C19 12 14 24 15 38l-3 13h6c-2-16 2-32 12-42Z', 0.3),
    `<path d="M32 17c-9 1-12 9-12 18 0 8 5 13 12 13s12-5 12-13c0-9-3-17-12-18Z" fill="#0c1420" stroke="${INK}" stroke-width="1.800"/>`,
    shine('M21 27c1-6 5-9 11-9.500', 1.5, 0.35),
    crease('M20 48c-2 3-4 5-6 6M44 48c2 3 4 5 6 6', 1.4, 0.5),
    solid('M28 47h8l-1 7h-6Z', 'gold'),
  ].join(''),
  lantern: [
    `<path d="M22 17c0-13 20-13 20 0" fill="none" stroke="${INK}" stroke-width="4.400"/><path d="M22 17c0-13 20-13 20 0" fill="none" stroke="#97a2a9" stroke-width="2.200"/>`,
    solid('M20 23h24l3 25H17Z', 'glow'),
    `<path d="M32 28c5 6 5 9 5 12a5 5 0 0 1-10 0c0-3 2-6 5-12Z" fill="#fff6cf"/><path d="M32 34c3 3 3 5 3 7a3 3 0 0 1-6 0c0-2 1-4 3-7Z" fill="#ff9a35"/>`,
    solid('M18 17h28l3 7H15Z', 'iron'),
    solid('M14 48h36l2 8H12Z', 'iron'),
    crease('M25 24 23 48M39 24 41 48', 2.2, 0.8),
    shine('M20 19h20M16 50h28', 1.3, 0.6),
  ].join(''),
  burnt_fish: fish(
    'burnt',
    ...SEABASS,
    crease('M22 26l6 14M30 24l6 13', 2, 0.9) + shine('M12 27c5-4 10-5 14-5', 1.4, 0.25),
  ),
  cooked_sardine: fish('cooked', ...SARDINE, grill),
  cooked_seabass: fish('cooked', ...SEABASS, grill),
  cooked_grouper: fish('cooked', ...GROUPER, grill),
  raw_sardine: fish('silver', ...SARDINE, flank),
  raw_seabass: fish('green', ...SEABASS, flank + scales),
  raw_grouper: fish('red', ...GROUPER, flank + spots),
  seaweed: [
    solid('M29 58C21 46 30 38 22 28 17 21 18 13 24 6c1 9 8 12 9 21 1 8-5 15 1 31Z', 'weed'),
    solid('M33 58c1-12 11-14 11-25 0-7 4-11 11-13-3 6-1 11-3 18-3 9-13 10-14 20Z', 'weed'),
    solid('M27 58C24 48 13 47 9 37c-1-5 0-8 2-11 2 7 9 9 13 15 4 5 5 11 8 17Z', 'weed'),
    crease('M26 14c1 7 5 10 4 18-1 7-3 12 0 24M50 25c-3 8-3 16-15 30M13 34c3 7 12 9 17 22', 1.2, 0.45),
    shine('M22 14c0 5 3 8 5 13M47 28c1-2 2-3 4-5M12 32c1 4 4 7 7 9', 1.4, 0.45),
  ].join(''),
  tide_ore: ore('tidesteel'),
};
for (const metal of ['copper', 'iron', 'tidesteel'] as const) {
  ICONS[`${metal}_sword`] = sword(metal);
  ICONS[`${metal}_helm`] = helm(metal);
  ICONS[`${metal}_cuirass`] = cuirass(metal);
  ICONS[`${metal}_shield`] = shield(metal);
  ICONS[`${metal}_bar`] = bar(metal);
  if (metal !== 'tidesteel') ICONS[`${metal}_ore`] = ore(metal);
}

mkdirSync(out, { recursive: true });
for (const [name, drawing] of Object.entries(ICONS)) {
  const used = (Object.keys(STUFF) as Stuff[]).filter((stuff) => drawing.includes(`url(#${stuff})`));
  const lights = used.map((stuff) => {
    const [lit, plain, dark] = STUFF[stuff];
    const stops = `<stop offset="0" stop-color="${lit}"/><stop offset=".45" stop-color="${plain}"/><stop offset="1" stop-color="${dark}"/>`;
    return `<linearGradient id="${stuff}" x1=".1" y1="0" x2=".9" y2="1">${stops}</linearGradient>`;
  });
  const cast =
    '<radialGradient id="cast"><stop offset=".3" stop-opacity=".5"/><stop offset="1" stop-opacity="0"/></radialGradient>';
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">',
    `<title>${name}</title><defs>${lights.join('')}${cast}</defs>`,
    '<ellipse cx="33" cy="57" rx="24" ry="5" fill="url(#cast)"/>',
    `${drawing}</svg>\n`,
  ].join('');
  // One decimal is more than anyone sees, and some numbers come out with a tail.
  writeFileSync(join(out, `${name}.svg`), svg.replace(/(\d*\.\d)\d+/g, '$1'));
}
