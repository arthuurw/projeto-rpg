import { items } from '@rpg/content';
import type { Look } from '@rpg/protocol';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import barbarianUrl from '../assets/models/barbarian.glb?url';
import bosunUrl from '../assets/models/drowned_bosun.glb?url';
import deckhandUrl from '../assets/models/drowned_deckhand.glb?url';
import sailorUrl from '../assets/models/drowned_sailor.glb?url';
import gearUrl from '../assets/models/gear.glb?url';
import knightUrl from '../assets/models/knight.glb?url';
import mageUrl from '../assets/models/mage.glb?url';
import motionsUrl from '../assets/models/motions.glb?url';
import rogueUrl from '../assets/models/rogue.glb?url';
import { toolFor } from './workplaces.ts';

/** The models are about 2.2 units tall; this makes a person fit a door and a tile. */
const SCALE = 0.72;
const FADE_SECONDS = 0.15;
const FLASH_SECONDS = 0.2;
const FLASH_LIGHT = 0.5;
/** Turning speed, as the share of the remaining turn done per second. */
const TURN_RATE = 14;

/** Bones, under the names the loader gives them. */
type Hand = 'weapon' | 'shield';
const HANDS: Record<Hand, string> = { weapon: 'handslotr', shield: 'handslotl' };

export type Pose = 'Idle' | 'Running_A' | 'Walking_A' | '1H_Melee_Attack_Chop' | 'Use_Item' | 'Death_A';
/** Done once, over whatever the character is doing. */
export type Gesture = '1H_Melee_Attack_Chop' | 'Unarmed_Melee_Attack_Punch_A' | 'Hit_A';

/** By the `model` of the monster; the sea has been at them. */
const MONSTERS: Record<string, string> = {
  drowned_deckhand: deckhandUrl,
  drowned_sailor: sailorUrl,
  drowned_bosun: bosunUrl,
};
const DROWNED = 0x9fd8cf;

/** How each skill looks from the outside; the others are done standing still. */
const WORK: Record<string, Pose> = {
  mining: '1H_Melee_Attack_Chop',
  smithing: '1H_Melee_Attack_Chop',
  cooking: 'Use_Item',
  dead: 'Death_A',
};

export function poseFor(doing: string | null): Pose {
  return (doing && WORK[doing]) || 'Idle';
}

export interface CharacterLibrary {
  /** The same person always looks the same; `model` picks one of the bodies instead. */
  create(id: string, model?: number): Character;
  createMonster(model: string): Character;
}

export async function loadCharacters(): Promise<CharacterLibrary> {
  const loader = new GLTFLoader();
  const [motions, gear, ...models] = await Promise.all(
    [motionsUrl, gearUrl, barbarianUrl, knightUrl, mageUrl, rogueUrl].map((url) => loader.loadAsync(url)),
  );
  if (!motions || !gear) throw new Error('no motions or gear');
  const clips = new Map(motions.animations.map((clip) => [clip.name, clip]));
  const bodies = models.map(({ scene }) => mergeBody(scene));
  const monsters = new Map(
    await Promise.all(
      Object.entries(MONSTERS).map(async ([model, url]) => {
        const body = mergeBody((await loader.loadAsync(url)).scene);
        body.traverse((child) => {
          if (child instanceof THREE.SkinnedMesh) child.material.color.set(DROWNED);
        });
        return [model, body] as const;
      }),
    ),
  );
  return {
    create(id, model = hash(id)) {
      const body = bodies[model % bodies.length];
      if (!body) throw new Error('no character models');
      return new Character(clone(body), clips, gear.scene);
    },
    createMonster(model) {
      const body = monsters.get(model);
      if (!body) throw new Error(`no monster looks like ${model}`);
      return new Character(clone(body), clips, gear.scene);
    },
  };
}

export class Character {
  readonly object = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly clips: ReadonlyMap<string, THREE.AnimationClip>;
  private action: THREE.AnimationAction | null = null;
  private pose: Pose | null = null;
  /** Seconds left of the gesture being made. */
  private gesturing = 0;
  private readonly body: THREE.Object3D;
  private readonly shapes: THREE.Object3D;
  /** The body in its own colours, which it shares with others, and how long ago it was hit. */
  private lit: { mesh: THREE.SkinnedMesh; plain: THREE.Material; age: number } | null = null;
  /** What is in each hand, by item. */
  private readonly held: Record<Hand, { item: string | null; object: THREE.Object3D | null }> = {
    weapon: { item: null, object: null },
    shield: { item: null, object: null },
  };

  constructor(body: THREE.Object3D, clips: ReadonlyMap<string, THREE.AnimationClip>, shapes: THREE.Object3D) {
    this.body = body;
    this.shapes = shapes;
    body.scale.setScalar(SCALE);
    this.object.add(body);
    this.clips = clips;
    this.mixer = new THREE.AnimationMixer(body);
    this.play('Idle');
  }

  play(pose: Pose): void {
    if (pose === this.pose || (this.gesturing > 0 && pose === 'Idle')) return;
    this.start(pose, pose === 'Death_A');
    this.pose = pose;
    this.gesturing = 0;
  }

  /** Once, and then back to standing; nothing interrupts a death. */
  gesture(name: Gesture): void {
    if (this.pose === 'Death_A') return;
    this.gesturing = this.start(name, true);
    this.pose = null;
  }

  /** Lights the body up for a moment, as it is hit. */
  flash(): void {
    if (this.lit) {
      this.lit.age = 0;
      this.fade(0);
      return;
    }
    this.body.traverse((mesh) => {
      if (!(mesh instanceof THREE.SkinnedMesh) || this.lit) return;
      this.lit = { mesh, plain: mesh.material, age: 0 };
      mesh.material = mesh.material.clone();
      mesh.material.emissive.set(0xfff0dc);
      mesh.material.emissiveIntensity = FLASH_LIGHT;
    });
  }

  /** To be called before the blows of a frame, so that each is seen however long the frame takes. */
  fade(elapsedSeconds: number): void {
    if (!this.lit) return;
    const { mesh, plain } = this.lit;
    this.lit.age += elapsedSeconds;
    const left = 1 - this.lit.age / FLASH_SECONDS;
    if (left > 0) {
      (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = left * FLASH_LIGHT;
      return;
    }
    (mesh.material as THREE.Material).dispose();
    mesh.material = plain;
    this.lit = null;
  }

  private start(name: string, once: boolean): number {
    const clip = this.clips.get(name);
    if (!clip) throw new Error(`no motion called ${name}`);
    const next = this.mixer.clipAction(clip).reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Number.POSITIVE_INFINITY);
    next.clampWhenFinished = once;
    next.play();
    if (this.action && this.action !== next) next.crossFadeFrom(this.action, FADE_SECONDS, false);
    this.action = next;
    return clip.duration;
  }

  /** Puts things in the character's hands; cheap when nothing changed. */
  hold(look: Look): void {
    for (const hand of ['weapon', 'shield'] as const) {
      const working = look.doing && toolFor(look.doing) ? look.doing : null;
      // Work takes both hands: the tool in one, nothing in the other.
      const item = working ? (hand === 'weapon' ? `tool:${working}` : null) : look[hand];
      const held = this.held[hand];
      if (held.item === item) continue;
      held.object?.removeFromParent();
      const shape = item && items[item]?.model;
      const object = item?.startsWith('tool:')
        ? toolFor(item.slice('tool:'.length))
        : shape
          ? (this.shapes.getObjectByName(shape)?.clone() ?? null)
          : null;
      if (object) this.body.getObjectByName(HANDS[hand])?.add(object);
      this.held[hand] = { item, object };
    }
  }

  update(elapsedSeconds: number, heading: number): void {
    this.gesturing -= elapsedSeconds;
    const turn =
      THREE.MathUtils.euclideanModulo(heading - this.object.rotation.y + Math.PI, Math.PI * 2) - Math.PI;
    this.object.rotation.y += turn * Math.min(1, TURN_RATE * elapsedSeconds);
    this.mixer.update(elapsedSeconds);
  }

  dispose(): void {
    this.fade(FLASH_SECONDS);
    this.mixer.stopAllAction();
    this.object.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose();
    });
  }
}

/**
 * Turns the dozen meshes of a character into one, so that each person costs a single draw call. Hats and
 * capes hang from a bone instead of being skinned, so their vertices are tied to that bone here.
 */
function mergeBody(scene: THREE.Group): THREE.Group {
  scene.updateMatrixWorld(true);
  const skinned: THREE.SkinnedMesh[] = [];
  const rigid: THREE.Mesh[] = [];
  scene.traverse((child) => {
    if (child instanceof THREE.SkinnedMesh) skinned.push(child);
    else if (child instanceof THREE.Mesh) rigid.push(child);
  });
  const main = skinned[0];
  if (!main) throw new Error('character without a body');
  const { bones, boneInverses } = main.skeleton;

  const parts = skinned.map((mesh) => {
    if (mesh.skeleton.bones.some((bone, index) => bone !== bones[index]))
      throw new Error('mismatched skeletons');
    return cleanGeometry(mesh.geometry);
  });
  for (const mesh of rigid) {
    let bone: THREE.Object3D | null = mesh;
    const local = new THREE.Matrix4();
    while (bone && !bones.includes(bone as THREE.Bone)) {
      local.premultiply(bone.matrix);
      bone = bone.parent;
    }
    const index = bones.indexOf(bone as THREE.Bone);
    const inverse = boneInverses[index];
    if (!inverse) throw new Error(`${mesh.name} hangs from no bone`);
    const geometry = mesh.geometry.clone().applyMatrix4(local.premultiply(inverse.clone().invert()));
    const vertices = geometry.getAttribute('position').count;
    const indices = new Uint16Array(vertices * 4);
    const weights = new Float32Array(vertices * 4);
    for (let i = 0; i < vertices; i++) {
      indices[i * 4] = index;
      weights[i * 4] = 1;
    }
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
    parts.push(cleanGeometry(geometry));
  }

  const body = new THREE.SkinnedMesh(mergeGeometries(parts), main.material);
  body.bind(main.skeleton, main.bindMatrix);
  // The bounds of the resting pose do not follow the animation; the scene culls people by distance instead.
  body.frustumCulled = false;
  main.parent?.add(body);
  for (const mesh of [...skinned, ...rigid]) mesh.removeFromParent();
  return scene;
}

/** Same attributes in the same formats, which merging requires. */
function cleanGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const clean = new THREE.BufferGeometry();
  clean.setIndex(geometry.index);
  for (const [name, ArrayType] of [
    ['position', Float32Array],
    ['normal', Float32Array],
    ['uv', Float32Array],
    ['skinIndex', Uint16Array],
    ['skinWeight', Float32Array],
  ] as const) {
    const source = geometry.getAttribute(name);
    if (!source) {
      // Parts painted in one colour, such as the eyes of the drowned: any spot of the texture will do.
      const { count } = geometry.getAttribute('position');
      clean.setAttribute(name, new THREE.BufferAttribute(new ArrayType(count * 2), 2));
      continue;
    }
    const values = new ArrayType(source.count * source.itemSize);
    for (let i = 0; i < source.count; i++) {
      for (let j = 0; j < source.itemSize; j++) values[i * source.itemSize + j] = source.getComponent(i, j);
    }
    clean.setAttribute(name, new THREE.BufferAttribute(values, source.itemSize));
  }
  return clean;
}

function hash(text: string): number {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return value;
}
