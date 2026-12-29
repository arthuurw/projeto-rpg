/**
 * What goes in the hands, from a KayKit repository cloned in the packs folder. Only what the game uses is kept.
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { type Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  flatten,
  join as joinMeshes,
  mergeDocuments,
  prune,
  unpartition,
} from '@gltf-transform/functions';

const packs = process.argv[2] as string;
const out = 'apps/client/src/assets/models';
const adventurers = join(
  packs,
  'KayKit-Character-Pack-Adventures-1.0/addons/kaykit_character_pack_adventures/Characters/gltf',
);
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

async function save(document: Document, name: string): Promise<void> {
  await document.transform(dedup(), prune(), unpartition());
  await io.write(join(out, name), document);
}

await mkdir(out, { recursive: true });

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
  await gather(GEAR.map((name) => [name, join(adventurers, '../../Assets/gltf', `${name}.gltf`)])),
  'gear.glb',
);
