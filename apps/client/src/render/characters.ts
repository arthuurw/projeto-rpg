import { items } from '@rpg/content';
import type { Look } from '@rpg/protocol';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import bosunUrl from '../assets/models/drowned_bosun.glb?url';
import deckhandUrl from '../assets/models/drowned_deckhand.glb?url';
import sailorUrl from '../assets/models/drowned_sailor.glb?url';
import femaleUrl from '../assets/models/female.glb?url';
import gearUrl from '../assets/models/gear.glb?url';
import maleUrl from '../assets/models/male.glb?url';
import motionsUrl from '../assets/models/motions.glb?url';
import movesUrl from '../assets/models/moves.glb?url';
import peopleUrl from '../assets/textures/people.webp?url';
import {
  BODIES,
  type Dress,
  DYES,
  dressFor,
  FALL_SPEED,
  type Looks,
  looksOf,
  MOTIONS,
  type Motion,
  type Outfit,
  PICTURE,
  partNames,
  TINT,
  TINTED_LIGHT,
} from './people.ts';
import { toolFor } from './workplaces.ts';

const FADE_SECONDS = 0.15;
const FLASH_SECONDS = 0.2;
const FLASH_LIGHT = 0.5;
/** Turning speed, as the share of the remaining turn done per second. */
const TURN_RATE = 14;

export type Pose = Extract<Motion, 'idle' | 'walk' | 'run' | 'chop' | 'use' | 'die'>;
/** Done once, over whatever the character is doing. */
export type Gesture = Extract<Motion, 'strike' | 'punch' | 'hurt'>;

type Hand = 'weapon' | 'shield';

/** What it takes to move a body. */
interface Rig {
  clips: ReadonlyMap<Motion, THREE.AnimationClip>;
  /** The bone each hand holds things with, under the name the loader gives it, and how they lie in it. */
  hands: Record<Hand, { bone: string; grip: THREE.Matrix4 }>;
  /** Makes the model as tall as a person has to be to fit a door and a tile. */
  scale: number;
  fallSpeed: number;
}

/** From the bone at the wrist, whose Y goes along the fingers and whose Z leaves from the thumb. */
function grip(at: [number, number, number], turn: [number, number, number], size: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)),
    new THREE.Vector3().setScalar(size),
  );
}
const PEOPLE_HANDS: Rig['hands'] = {
  weapon: { bone: 'hand_r', grip: grip([-0.03, 0.09, 0.02], [Math.PI / 2, -Math.PI / 2, 0], 0.6) },
  shield: { bone: 'hand_l', grip: grip([-0.07, -0.05, 0], [0, -Math.PI / 2, 0], 0.62) },
};
const PEOPLE_SCALE = 0.98;

const DROWNED_HANDS: Rig['hands'] = {
  weapon: { bone: 'handslotr', grip: new THREE.Matrix4() },
  shield: { bone: 'handslotl', grip: new THREE.Matrix4() },
};
const DROWNED_SCALE = 0.72;
const DROWNED_MOTIONS: Record<Motion, string> = {
  idle: 'Idle',
  walk: 'Walking_A',
  run: 'Running_A',
  strike: '1H_Melee_Attack_Chop',
  punch: 'Unarmed_Melee_Attack_Punch_A',
  hurt: 'Hit_A',
  die: 'Death_A',
  chop: '1H_Melee_Attack_Chop',
  use: 'Use_Item',
};
/** By the `model` of the monster; the sea has been at them. */
const MONSTERS: Record<string, string> = {
  drowned_deckhand: deckhandUrl,
  drowned_sailor: sailorUrl,
  drowned_bosun: bosunUrl,
};
const DROWNED = 0x9fd8cf;

/** How each skill looks from the outside; the others are done standing still. */
const WORK: Record<string, Pose> = {
  mining: 'chop',
  smithing: 'chop',
  cooking: 'use',
  dead: 'die',
};

export function poseFor(doing: string | null): Pose {
  return (doing && WORK[doing]) || 'idle';
}

type Worn = Pick<Look, 'head' | 'body' | 'appearance'>;
const BARE: Worn = { head: null, body: null, appearance: null };

export interface CharacterLibrary {
  /** The same person always looks the same, unless told how. */
  create(id: string, look?: Worn, looks?: Looks): Character;
  createMonster(model: string): Character;
}

let library: Promise<CharacterLibrary> | null = null;

/** Once for the page: whoever creates a character sees the same bodies the world will show. */
export function loadCharacters(): Promise<CharacterLibrary> {
  library ??= load();
  // What fails may work the next time.
  library.catch(() => {
    library = null;
  });
  return library;
}

async function load(): Promise<CharacterLibrary> {
  const loader = new GLTFLoader();
  const [moves, motions, gear, picture, ...files] = await Promise.all([
    loader.loadAsync(movesUrl),
    loader.loadAsync(motionsUrl),
    loader.loadAsync(gearUrl),
    new THREE.TextureLoader().loadAsync(peopleUrl),
    ...[maleUrl, femaleUrl].map((url) => loader.loadAsync(url)),
  ]);
  picture.flipY = false;
  picture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshLambertMaterial({
    map: picture,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const wardrobes = new Map(
    files.map(({ scene }, i) => [
      BODIES[i],
      new Wardrobe(scene, material, {
        clips: movesFor(scene, moves),
        hands: PEOPLE_HANDS,
        scale: PEOPLE_SCALE,
        fallSpeed: FALL_SPEED,
      }),
    ]),
  );

  const clips = clipsOf(motions.animations, DROWNED_MOTIONS);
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
    create(id, look = BARE, looks = looksOf(id, look.appearance)) {
      const wardrobe = wardrobes.get(looks.body);
      if (!wardrobe) throw new Error(`no body called ${looks.body}`);
      const character = new Character(looks, wardrobe.newBody(), wardrobe.rig, gear.scene, wardrobe);
      character.wear(look);
      return character;
    },
    createMonster(model) {
      const body = monsters.get(model);
      if (!body) throw new Error(`no monster looks like ${model}`);
      return new Character(
        model,
        clone(body),
        { clips, hands: DROWNED_HANDS, scale: DROWNED_SCALE, fallSpeed: 1 },
        gear.scene,
      );
    },
  };
}

function clipsOf(clips: THREE.AnimationClip[], names: Record<Motion, string>): Rig['clips'] {
  return new Map(
    Object.entries(names).map(([motion, name]) => {
      const clip = clips.find((one) => one.name === name);
      if (!clip) throw new Error(`no motion called ${name}`);
      return [motion as Motion, clip];
    }),
  );
}

/** The motions were made for one height of hips; each body has its own. */
function movesFor(body: THREE.Object3D, { scene, animations }: GLTF): Rig['clips'] {
  const hipsOf = (of: THREE.Object3D) => of.getObjectByName('pelvis')?.position ?? new THREE.Vector3();
  // The bone hangs from the root, which has another idea of what is up: its length is the height.
  const share = hipsOf(body).length() / hipsOf(scene).length();
  return clipsOf(
    animations.map((original) => {
      const clip = original.clone();
      for (const track of clip.tracks)
        if (track.name === 'pelvis.position') track.values = track.values.map((value) => value * share);
      return clip;
    }),
    MOTIONS,
  );
}

/** Sews heads, hair and clothes of one kind of body into a single mesh, so that each person is one draw call. */
class Wardrobe {
  readonly rig: Rig;
  private readonly parts = new Map<string, THREE.BufferGeometry>();
  private readonly bare: THREE.Object3D;

  constructor(scene: THREE.Object3D, material: THREE.Material, rig: Rig) {
    this.rig = rig;
    const body = scene.getObjectByName('body');
    const meshes: THREE.SkinnedMesh[] = [];
    body?.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh) meshes.push(child);
    });
    const [first] = meshes;
    if (!body || !first) throw new Error('a body without parts');
    for (const mesh of meshes) {
      this.parts.set(mesh.name, mesh.geometry);
      if (mesh !== first) mesh.removeFromParent();
    }
    first.name = 'dressed';
    first.material = material;
    // The bounds of the resting pose do not follow the animation; the scene culls people by distance instead.
    first.frustumCulled = false;
    this.bare = body;
  }

  newBody(): THREE.Object3D {
    return clone(this.bare);
  }

  /** Sews what someone is wearing, and says how many triangles that is. */
  dress(body: THREE.Object3D, looks: Looks, worn: Pick<Worn, 'head' | 'body'>): Dress {
    const mesh = body.getObjectByName('dressed');
    if (!(mesh instanceof THREE.SkinnedMesh)) throw new Error('nothing to dress');
    const { outfit, dye, hood } = dressFor(looks, worn, (item) => items[item]?.model);
    const { hair, skin, hairColor } = looks;
    const parts = [
      this.part(partNames.head),
      hood === null ? this.part(partNames.hair(hair)) : this.dyed(partNames.hood, 'ranger', hood),
      this.dyed(partNames.outfit(outfit), outfit, dye),
    ];
    if (mesh.userData.isSewn) mesh.geometry.dispose();
    mesh.geometry = this.sew(parts, { [TINT.skin]: skin, [TINT.hair]: hairColor });
    mesh.userData.isSewn = true;
    return { outfit, dye, hood };
  }

  private part(name: string): THREE.BufferGeometry {
    const part = this.parts.get(name);
    if (!part) throw new Error(`no part called ${name}`);
    return part;
  }

  /** The clothes, taking their colour from another place in the picture; hands stay as they are. */
  private dyed(name: string, outfit: Outfit, dye: number): THREE.BufferGeometry {
    const plain = this.part(name);
    const [from, to] = [DYES[outfit][0], DYES[outfit][dye]];
    if (!from || !to) throw new Error(`${outfit} does not come in colour ${dye}`);
    if (from === to) return plain;
    const { width, height } = PICTURE;
    const clothes = plain.clone();
    const [uv, tint] = [clothes.getAttribute('uv'), clothes.getAttribute('_tint')];
    const share = to.size / from.size;
    for (let i = 0; i < uv.count; i++) {
      if (tint.getX(i) !== TINT.none) continue;
      const [u, v] = [uv.getX(i) * width - from.x, uv.getY(i) * height - from.y];
      uv.setXY(i, (to.x + u * share) / width, (to.y + v * share) / height);
    }
    return clothes;
  }

  private sew(parts: THREE.BufferGeometry[], tints: Record<number, string>): THREE.BufferGeometry {
    const geometry = mergeGeometries(parts);
    const slots = geometry.getAttribute('_tint');
    const colors = new Float32Array(slots.count * 3).fill(1);
    const light = Object.entries(tints).map(([slot, color]) => {
      const { r, g, b } = new THREE.Color(color).multiplyScalar(1 / TINTED_LIGHT);
      return [Number(slot), [r, g, b]] as const;
    });
    const colorOf = new Map(light);
    for (let i = 0; i < slots.count; i++) {
      const color = colorOf.get(slots.getX(i));
      if (color) colors.set(color, i * 3);
    }
    geometry.deleteAttribute('_tint');
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  }
}

export class Character {
  readonly object = new THREE.Group();
  /** For tests to look at: how it looks, what it is made of, and what it was last seen doing. */
  readonly info: {
    looks: Looks | string;
    wearing: Dress | null;
    meshes: number;
    triangles: number;
    doing: Motion;
    holding: Record<Hand, string | null>;
  };
  private readonly mixer: THREE.AnimationMixer;
  private readonly rig: Rig;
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

  private worn: Pick<Worn, 'head' | 'body'> | null = null;
  private readonly wardrobe: Wardrobe | null;

  /** `wardrobe` is where the clothes come from, for whoever changes them. */
  constructor(
    looks: Looks | string,
    body: THREE.Object3D,
    rig: Rig,
    shapes: THREE.Object3D,
    wardrobe: Wardrobe | null = null,
  ) {
    this.wardrobe = wardrobe;
    this.body = body;
    this.shapes = shapes;
    body.scale.setScalar(rig.scale);
    this.object.add(body);
    this.info = {
      looks,
      wearing: null,
      meshes: 0,
      triangles: 0,
      doing: 'idle',
      holding: { weapon: null, shield: null },
    };
    this.rig = rig;
    this.mixer = new THREE.AnimationMixer(body);
    this.play('idle');
  }

  play(pose: Pose): void {
    if (pose === this.pose || (this.gesturing > 0 && pose === 'idle')) return;
    this.start(pose, pose === 'die');
    this.pose = pose;
    this.gesturing = 0;
  }

  /** Once, and then back to standing; nothing interrupts a death. */
  gesture(name: Gesture): void {
    if (this.pose === 'die') return;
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

  private start(name: Motion, once: boolean): number {
    const clip = this.rig.clips.get(name);
    if (!clip) throw new Error(`no motion called ${name}`);
    this.info.doing = name;
    const next = this.mixer.clipAction(clip).reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Number.POSITIVE_INFINITY);
    next.clampWhenFinished = once;
    next.timeScale = name === 'die' ? this.rig.fallSpeed : 1;
    next.play();
    if (this.action && this.action !== next) next.crossFadeFrom(this.action, FADE_SECONDS, false);
    this.action = next;
    return clip.duration / next.timeScale;
  }

  /** Changes the clothes; cheap when nothing changed. */
  wear({ head, body }: Pick<Worn, 'head' | 'body'>): void {
    const { info, worn, wardrobe } = this;
    if (!wardrobe || typeof info.looks === 'string' || (worn?.head === head && worn.body === body)) return;
    this.worn = { head, body };
    info.wearing = wardrobe.dress(this.body, info.looks, this.worn);
    [info.meshes, info.triangles] = [0, 0];
    this.body.traverse((mesh) => {
      if (!(mesh instanceof THREE.SkinnedMesh)) return;
      info.meshes++;
      info.triangles += (mesh.geometry.index?.count ?? 0) / 3;
    });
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
      let object = item?.startsWith('tool:')
        ? toolFor(item.slice('tool:'.length))
        : shape
          ? (this.shapes.getObjectByName(shape)?.clone() ?? null)
          : null;
      if (object) {
        const { bone, grip } = this.rig.hands[hand];
        const holder = new THREE.Group();
        holder.applyMatrix4(grip);
        holder.add(object);
        const wrist = this.body.getObjectByName(bone);
        if (!wrist) throw new Error(`no hand called ${bone}`);
        wrist.add(holder);
        object = holder;
      }
      this.info.holding[hand] = object && item;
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
      if (!(child instanceof THREE.SkinnedMesh)) return;
      child.skeleton.dispose();
      if (this.wardrobe) child.geometry.dispose();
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
