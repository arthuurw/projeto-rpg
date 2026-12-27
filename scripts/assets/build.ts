/**
 * Rebuilds `apps/client/src/assets/models` from the CC0 packs listed in CREDITS.md.
 *
 *   node scripts/assets/build.ts <folder with the KayKit repositories cloned side by side>
 *
 * Only what the game uses is kept: the packs ship dozens of animations and weapons per character.
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { type Animation, type Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  flatten,
  join as joinMeshes,
  mergeDocuments,
  prune,
  resample,
  unpartition,
} from '@gltf-transform/functions';

const packs = process.argv[2];
if (!packs) throw new Error('usage: node scripts/assets/build.ts <packs folder>');

const out = 'apps/client/src/assets/models';
const adventurers = join(
  packs,
  'KayKit-Character-Pack-Adventures-1.0/addons/kaykit_character_pack_adventures/Characters/gltf',
);
const medieval = join(
  packs,
  'KayKit-Medieval-Hexagon-Pack-1.0/addons/kaykit_medieval_hexagon_pack/Assets/gltf',
);

const skeletons = join(
  packs,
  'KayKit-Character-Pack-Skeletons-1.0/addons/kaykit_character_pack_skeletons/Characters/gltf',
);

/** File to write, and where each body comes from; all of them share one skeleton, and so the motions. */
const CHARACTERS: Record<string, string> = {
  barbarian: join(adventurers, 'Barbarian.glb'),
  knight: join(adventurers, 'Knight.glb'),
  mage: join(adventurers, 'Mage.glb'),
  rogue: join(adventurers, 'Rogue.glb'),
  drowned_deckhand: join(skeletons, 'Skeleton_Minion.glb'),
  drowned_sailor: join(skeletons, 'Skeleton_Rogue.glb'),
  drowned_bosun: join(skeletons, 'Skeleton_Warrior.glb'),
};
const ANIMATIONS = [
  '1H_Melee_Attack_Chop',
  'Death_A',
  'Hit_A',
  'Idle',
  'Interact',
  'PickUp',
  'Running_A',
  'Unarmed_Melee_Attack_Punch_A',
  'Use_Item',
  'Walking_A',
];
const SCENERY: Record<string, string> = {
  barrel: 'decoration/props/barrel',
  bridge_debris: 'buildings/neutral/building_destroyed',
  chapel: 'buildings/yellow/building_church_yellow',
  crate: 'decoration/props/crate_A_big',
  crate_open: 'decoration/props/crate_open',
  fence: 'buildings/neutral/fence_wood_straight',
  forge: 'buildings/blue/building_blacksmith_blue',
  home_a: 'buildings/blue/building_home_A_blue',
  home_b: 'buildings/yellow/building_home_B_yellow',
  market: 'buildings/yellow/building_market_yellow',
  mine: 'buildings/blue/building_mine_blue',
  mountain: 'decoration/nature/mountain_A',
  rock_a: 'decoration/nature/rock_single_A',
  rock_c: 'decoration/nature/rock_single_C',
  rock_e: 'decoration/nature/rock_single_E',
  sack: 'decoration/props/sack',
  tavern: 'buildings/blue/building_tavern_blue',
  tent: 'decoration/props/tent',
  tower: 'buildings/yellow/building_tower_A_yellow',
  tree_a: 'decoration/nature/tree_single_A',
  tree_b: 'decoration/nature/tree_single_B',
  tree_stump: 'decoration/nature/tree_single_A_cut',
  waterplant_a: 'decoration/nature/waterplant_A',
  waterplant_b: 'decoration/nature/waterplant_B',
  well: 'buildings/blue/building_well_blue',
  wheelbarrow: 'decoration/props/wheelbarrow',
};

/** Held in the hand; `model` in `packages/content/data/items.json` names them. */
const GEAR = [
  'axe_1handed',
  'dagger',
  'shield_round',
  'shield_square',
  'shield_badge',
  'sword_1handed',
  'sword_2handed',
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** Everything the character holds or could hold; equipment is attached by the game instead. */
function isAccessory(name: string): boolean {
  return /Sword|Shield|Axe|Mug|Spellbook|Wand|Staff|Knife|Crossbow|Throwable/.test(name);
}

/** Disposing only the animation would leave its keyframes in the file. */
function removeAnimation(animation: Animation): void {
  for (const channel of animation.listChannels()) channel.dispose();
  for (const sampler of animation.listSamplers()) sampler.dispose();
  animation.dispose();
}

async function save(document: Document, name: string): Promise<void> {
  await document.transform(dedup(), prune(), unpartition());
  await io.write(join(out, name), document);
}

await mkdir(out, { recursive: true });

for (const [name, path] of Object.entries(CHARACTERS)) {
  const document = await io.read(path);
  for (const animation of document.getRoot().listAnimations()) removeAnimation(animation);
  for (const node of document.getRoot().listNodes()) if (isAccessory(node.getName())) node.dispose();
  await save(document, `${name}.glb`);
}

const motions = await io.read(join(adventurers, 'Knight.glb'));
for (const animation of motions.getRoot().listAnimations()) {
  if (!ANIMATIONS.includes(animation.getName())) removeAnimation(animation);
}
for (const mesh of motions.getRoot().listMeshes()) mesh.dispose();
for (const skin of motions.getRoot().listSkins()) skin.dispose();
await motions.transform(resample());
await motions.transform(dedup(), prune({ keepLeaves: true }), unpartition());
await io.write(join(out, 'motions.glb'), motions);

/** Puts the single mesh of each file, under its own name, in one document sharing the textures. */
async function gather(files: ReadonlyArray<[name: string, path: string]>): Promise<Document> {
  let all: Document | null = null;
  for (const [name, path] of files) {
    const document = await io.read(path);
    await document.transform(flatten(), joinMeshes({ keepNamed: false }));
    const nodes = document
      .getRoot()
      .listNodes()
      .filter((node) => node.getMesh());
    if (nodes.length !== 1) throw new Error(`${path}: expected one mesh, got ${nodes.length}`);
    nodes[0]?.setName(name);
    if (all) mergeDocuments(all, document);
    else all = document;
  }
  if (!all) throw new Error('nothing to gather');
  const [first, ...rest] = all.getRoot().listScenes();
  for (const scene of rest) {
    for (const child of scene.listChildren()) first?.addChild(child);
    scene.dispose();
  }
  return all;
}

await save(
  await gather(Object.entries(SCENERY).map(([name, path]) => [name, join(medieval, `${path}.gltf`)])),
  'scenery.glb',
);
await save(
  await gather(GEAR.map((name) => [name, join(adventurers, '../../Assets/gltf', `${name}.gltf`)])),
  'gear.glb',
);
