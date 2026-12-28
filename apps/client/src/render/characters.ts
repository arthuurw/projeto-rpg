import { items, monsters } from '@rpg/content';
import type { Look } from '@rpg/protocol';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import femaleUrl from '../assets/models/female.glb?url';
import gearUrl from '../assets/models/gear.glb?url';
import maleUrl from '../assets/models/male.glb?url';
import movesUrl from '../assets/models/moves.glb?url';
import peopleUrl from '../assets/textures/people.webp?url';
import {
  BODIES,
  type Body,
  type Dress,
  DYES,
  dressFor,
  FALL_SPEED,
  type Looks,
  looksOf,
  MOTIONS,
  type Motion,
  monsterLooks,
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

export type Pose = 'idle' | 'walk' | 'run' | 'chop' | 'use' | 'die';
/** Done once, over whatever the character is doing. */
export type Gesture = 'strike' | 'punch' | 'hurt';

type Hand = 'weapon' | 'shield';

/** What it takes to move a body. */
type Clips = ReadonlyMap<Motion, THREE.AnimationClip>;
/** Which motion does each thing, for people and for the drowned. */
type Manner = Record<Pose | Gesture, Motion>;
const PEOPLE: Manner = {
  idle: 'idle',
  // People are always in a hurry; this is for whoever has no fight to go to.
  walk: 'run',
  run: 'run',
  chop: 'chop',
  use: 'use',
  die: 'die',
  strike: 'strike',
  punch: 'punch',
  hurt: 'hurt',
};
const DROWNED: Manner = { ...PEOPLE, idle: 'sway', walk: 'drag', strike: 'claw', punch: 'claw' };

/** From the bone at the wrist, whose Y goes along the fingers and whose Z leaves from the thumb. */
function grip(at: [number, number, number], turn: [number, number, number], size: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)),
    new THREE.Vector3().setScalar(size),
  );
}
/** The bone each hand holds things with, under the name the loader gives it, and how they lie in it. */
const HANDS: Record<Hand, { bone: string; grip: THREE.Matrix4 }> = {
  weapon: { bone: 'hand_r', grip: grip([-0.03, 0.09, 0.02], [Math.PI / 2, -Math.PI / 2, 0], 0.6) },
  shield: { bone: 'hand_l', grip: grip([-0.07, -0.05, 0], [0, -Math.PI / 2, 0], 0.62) },
};
/** Makes the model as tall as a person has to be to fit a door and a tile. */
const SCALE = 0.98;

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
  createMonster(kind: string): Character;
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
  const [moves, gear, picture, ...files] = await Promise.all([
    loader.loadAsync(movesUrl),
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
    files.map(({ scene }, i) => [BODIES[i], new Wardrobe(scene, material, movesFor(scene, moves))]),
  );
  const wardrobeOf = (body: Body) => {
    const wardrobe = wardrobes.get(body);
    if (!wardrobe) throw new Error(`no body called ${body}`);
    return wardrobe;
  };
  return {
    create(id, look = BARE, looks = looksOf(id, look.appearance)) {
      const character = new Character(looks, wardrobeOf(looks.body), gear.scene, PEOPLE, 1);
      character.wear(look);
      return character;
    },
    createMonster(kind) {
      const model = monsters[kind]?.model;
      if (!model) throw new Error(`no monster called ${kind}`);
      const { looks, dress } = monsterLooks(model);
      const monster = new Character(looks, wardrobeOf(looks.body), gear.scene, DROWNED, model.size);
      monster.dress(dress, model.wear);
      return monster;
    },
  };
}

function clipsOf(clips: THREE.AnimationClip[], names: Record<Motion, string>): Clips {
  return new Map(
    Object.entries(names).map(([motion, name]) => {
      const clip = clips.find((one) => one.name === name);
      if (!clip) throw new Error(`no motion called ${name}`);
      return [motion as Motion, clip];
    }),
  );
}

/** The motions were made for one height of hips; each body has its own. */
function movesFor(body: THREE.Object3D, { scene, animations }: GLTF): Clips {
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
  readonly clips: Clips;
  private readonly parts = new Map<string, THREE.BufferGeometry>();
  private readonly bare: THREE.Object3D;

  constructor(scene: THREE.Object3D, material: THREE.Material, clips: Clips) {
    this.clips = clips;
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

  /** Sews what someone is wearing; `wear` is what is left of its colours. */
  dress(body: THREE.Object3D, looks: Looks, { outfit, dye, hood }: Dress, wear = '#ffffff'): void {
    const mesh = body.getObjectByName('dressed');
    if (!(mesh instanceof THREE.SkinnedMesh)) throw new Error('nothing to dress');
    const { hair, skin, hairColor } = looks;
    const parts = [
      this.part(partNames.head),
      hood === null ? this.part(partNames.hair(hair)) : this.dyed(partNames.hood, 'ranger', hood),
      this.dyed(partNames.outfit(outfit), outfit, dye),
    ];
    if (mesh.userData.isSewn) mesh.geometry.dispose();
    mesh.geometry = this.sew(parts, { [TINT.skin]: skin, [TINT.hair]: hairColor }, wear);
    mesh.userData.isSewn = true;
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

  private sew(
    parts: THREE.BufferGeometry[],
    tints: Record<number, string>,
    wear: string,
  ): THREE.BufferGeometry {
    const geometry = mergeGeometries(parts);
    const slots = geometry.getAttribute('_tint');
    const colors = new Float32Array(slots.count * 3);
    const cloth = new THREE.Color(wear).toArray();
    const light = Object.entries(tints).map(([slot, color]) => {
      const { r, g, b } = new THREE.Color(color).multiplyScalar(1 / TINTED_LIGHT);
      return [Number(slot), [r, g, b]] as const;
    });
    const colorOf = new Map(light);
    for (let i = 0; i < slots.count; i++) {
      colors.set(colorOf.get(slots.getX(i)) ?? cloth, i * 3);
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
    looks: Looks;
    wearing: Dress | null;
    meshes: number;
    triangles: number;
    doing: Motion;
    holding: Record<Hand, string | null>;
  };
  private readonly mixer: THREE.AnimationMixer;
  private readonly manner: Manner;
  /** How tall, next to a person. */
  readonly size: number;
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
  private readonly wardrobe: Wardrobe;

  constructor(looks: Looks, wardrobe: Wardrobe, shapes: THREE.Object3D, manner: Manner, size: number) {
    this.wardrobe = wardrobe;
    this.body = wardrobe.newBody();
    this.shapes = shapes;
    this.manner = manner;
    this.size = size;
    this.body.scale.setScalar(SCALE * size);
    this.object.add(this.body);
    this.info = {
      looks,
      wearing: null,
      meshes: 0,
      triangles: 0,
      doing: 'idle',
      holding: { weapon: null, shield: null },
    };
    this.mixer = new THREE.AnimationMixer(this.body);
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

  private start(thing: Pose | Gesture, once: boolean): number {
    const name = this.manner[thing];
    const clip = this.wardrobe.clips.get(name);
    if (!clip) throw new Error(`no motion called ${name}`);
    this.info.doing = name;
    const next = this.mixer.clipAction(clip).reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Number.POSITIVE_INFINITY);
    next.clampWhenFinished = once;
    next.timeScale = name === 'die' ? FALL_SPEED : 1;
    next.play();
    if (this.action && this.action !== next) next.crossFadeFrom(this.action, FADE_SECONDS, false);
    this.action = next;
    return clip.duration / next.timeScale;
  }

  /** Changes the clothes; cheap when nothing changed. */
  wear({ head, body }: Pick<Worn, 'head' | 'body'>): void {
    if (this.worn?.head === head && this.worn.body === body) return;
    this.dress(dressFor(this.info.looks, { head, body }, (item) => items[item]?.model));
    this.worn = { head, body };
  }

  /** For good, unless something is worn over it. */
  dress(dress: Dress, wear?: string): void {
    const { info } = this;
    this.wardrobe.dress(this.body, info.looks, dress, wear);
    this.worn = { head: null, body: null };
    info.wearing = dress;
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
        const { bone, grip } = HANDS[hand];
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
      // Sewn for this body alone.
      child.geometry.dispose();
    });
  }
}
