import type { Station, Tile, WorldMap } from '@rpg/content';
import * as THREE from 'three';
import type { Label } from '../names.ts';
import type { EntityState, Hit, WorldState } from '../world-state.ts';
import { type Character, type CharacterLibrary, loadCharacters, poseFor } from './characters.ts';
import { WATER_LEVEL } from './ground.ts';
import { GroundItems } from './ground-items.ts';
import { loadGroundTextures } from './ground-material.ts';
import { Impact } from './impact.ts';
import { Orbit } from './orbit.ts';
import type { Looks } from './people.ts';
import { loadScenery, type Scenery } from './scenery.ts';
import { Sharpness } from './sharpness.ts';
import { createTerrain, type TerrainView } from './terrain.ts';
import { Workplaces } from './workplaces.ts';

const SKY = 0xa9cbd8;
const MAX_SHADOWS = 256;
/** A little above the head of a character, in tiles. */
const NAME_HEIGHT = 2.05;
const ITEM_LABEL_HEIGHT = 0.8;
/** Looks of whoever stands behind each kind of counter. */
const CLERKS: Partial<Record<Station['kind'], Looks>> = {
  bank: { body: 'male', hair: 'bearded', skin: '#c08a5e', hairColor: '#8d8a86', dye: 2 },
  shop: { body: 'male', hair: 'cropped', skin: '#6f4529', hairColor: '#1f1a18', dye: 1 },
  giver: { body: 'female', hair: 'buns', skin: '#dba77f', hairColor: '#8d8a86', dye: 0 },
};
/** Places to work are only named from this close, in tiles; there are many of them. */
const NODE_LABEL_REACH = 7;
/** Seconds a fallen monster stays where it fell. */
const FALLEN_SECONDS = 2.5;
/** How far from a monster something behind it still gets the click, in tiles: next to it, but no more. */
const REACH_BEHIND = 1.5;
/** Seconds after a blow during which those in it face each other and show their health. */
const FIGHT_SECONDS = 6;
const DAMAGE_SECONDS = 1;
const SPEECH_SECONDS = 6;
/** Longest frame to simulate, so that returning to a hidden tab does not jump. */
const MAX_FRAME_SECONDS = 0.25;

export interface FrameInfo {
  fps: number;
  calls: number;
  triangles: number;
}

export type Pick =
  | { kind: 'tile'; tile: Tile }
  | { kind: 'item'; id: string }
  | { kind: 'station' | 'node' | 'monster' | 'grave'; id: string };

export interface StageTexts {
  item: (id: string) => string;
  station: (id: string) => string;
  resource: (id: string) => string;
  monster: (kind: string) => string;
  grave: string;
  /** What floats over a counter that has something for the player, if anything. */
  mark: (station: string) => string | null;
  miss: string;
}

/** A blow that is still on show. */
interface Splat {
  id: string;
  damage: number;
  at: THREE.Vector3;
  age: number;
}

/** Draws the world and turns clicks into what was clicked on. */
export class Stage {
  readonly info: FrameInfo = { fps: 0, calls: 0, triangles: 0 };
  onPick: (pick: Pick) => void = () => {};
  /** The right button over somebody else. */
  onPerson: (person: { id: string; name: string }, at: { x: number; y: number }) => void = () => {};

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.5, 120);
  private readonly orbit: Orbit;
  private readonly sharpness = new Sharpness();
  private readonly characters = new Map<string, Character>();
  private readonly focus = new THREE.Vector3();
  private focusedId = '';
  private readonly shadows: THREE.InstancedMesh;
  private readonly marker: THREE.Mesh;
  private markerAge = Number.POSITIVE_INFINITY;
  private readonly pickable: THREE.Object3D[];
  private lastFrame = performance.now();
  private readonly map: WorldMap;
  private readonly state: WorldState;
  private readonly terrain: TerrainView;
  private readonly library: CharacterLibrary;
  private readonly scenery: Scenery;
  private readonly items: GroundItems;
  private readonly workplaces: Workplaces;
  /** Where a click on each monster lands; bodies in motion are poor targets. */
  private readonly targets = new THREE.Group();
  private readonly graves = new Map<string, THREE.Object3D>();
  /** Who each one is fighting, and for how many more seconds it matters. */
  private readonly fights = new Map<string, { foe: string; left: number }>();
  /** Seconds since each monster fell. */
  private readonly fallen = new Map<string, number>();
  private readonly impact = new Impact();
  private splats: Splat[] = [];
  private splatCount = 0;
  /** The last thing each one said, while it is over their head. */
  private readonly bubbles = new Map<string, { text: string; age: number }>();
  private heard = 0;
  private readonly clerks: Array<{ character: Character; heading: number }>;

  static async load(canvas: HTMLCanvasElement, map: WorldMap, state: WorldState): Promise<Stage> {
    const terrain = createTerrain(map, await loadGroundTextures());
    const [scenery, library] = await Promise.all([loadScenery(map, terrain.heightAt), loadCharacters()]);
    return new Stage(canvas, map, state, terrain, scenery, library);
  }

  private constructor(
    canvas: HTMLCanvasElement,
    map: WorldMap,
    state: WorldState,
    terrain: TerrainView,
    scenery: Scenery,
    library: CharacterLibrary,
  ) {
    this.map = map;
    this.state = state;
    this.terrain = terrain;
    this.library = library;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.applySharpness();
    this.orbit = new Orbit(canvas);

    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 34, 70);
    this.scenery = scenery;
    this.scene.add(terrain.group, scenery.group, new THREE.HemisphereLight(0xdcecf5, 0x6f6550, 1.9));
    this.addSun(map.size);
    this.pickable = [...terrain.ground, scenery.group];

    this.shadows = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.42, 12).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }),
      MAX_SHADOWS,
    );
    this.shadows.frustumCulled = false;
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.4, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xf2b544, transparent: true, depthWrite: false }),
    );
    this.scene.add(this.shadows, this.marker, this.impact.points);
    this.items = new GroundItems(terrain.heightAt);
    this.scene.add(this.items.group);
    this.pickable.push(this.items.group);
    this.workplaces = new Workplaces(map, terrain.heightAt, scenery.piece);
    this.scene.add(this.workplaces.group);
    this.pickable.push(...this.workplaces.targets);
    this.scene.add(this.targets);
    this.pickable.push(this.targets);
    this.clerks = map.stations.flatMap((station) => this.addClerk(station) ?? []);

    canvas.addEventListener('click', (event) => {
      const pick = this.pickAt(event.clientX, event.clientY);
      if (!pick) return;
      if (pick.kind === 'tile') {
        const { x, y } = pick.tile;
        this.marker.position.set(x, terrain.heightAt(x, y) + 0.04, y);
        this.markerAge = 0;
      }
      this.onPick(pick);
    });
    canvas.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const person = this.personAt(event.clientX, event.clientY);
      if (person) this.onPerson(person, { x: event.clientX, y: event.clientY });
    });
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Where a tile is on the page, for tests to click on. */
  screenOf({ x, y }: Tile): { x: number; y: number } {
    // Of a tile at sea, what one sees is the water.
    const surface = Math.max(WATER_LEVEL, this.terrain.heightAt(x, y));
    const point = new THREE.Vector3(x, surface, y).project(this.camera);
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    return { x: left + ((point.x + 1) / 2) * width, y: top + ((1 - point.y) / 2) * height };
  }

  /** What the ground is showing, for tests to look at. */
  get ground(): TerrainView['info'] {
    return this.terrain.info;
  }

  /** Blows and gains shown so far, for tests to look at. */
  get effects(): Impact['info'] {
    return this.impact.info;
  }

  /** Everybody who has a body right now, for tests to look at. */
  get people(): Record<string, Character['info']> {
    return Object.fromEntries([...this.characters].map(([id, { info }]) => [id, info]));
  }

  /** Names of people, counters and things in sight, for those in front of the camera. */
  labels(texts: StageTexts): Label[] {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    const point = new THREE.Vector3();
    const labels: Label[] = [];
    const place = (id: string, kind: Label['kind'], name: string, above: number, health?: number) => {
      point.y += above;
      point.project(this.camera);
      if (point.z > 1) return;
      const x = left + ((point.x + 1) / 2) * width;
      const y = top + ((1 - point.y) / 2) * height;
      labels.push({ id, kind, name, x, y, health });
    };
    for (const { id, name, monster, health } of this.state.entities.values()) {
      const character = this.characters.get(id);
      if (!character) continue;
      point.copy(character.object.position);
      const share = health && this.fights.has(id) ? health.now / health.max : undefined;
      if (monster) place(id, 'monster', texts.monster(monster), NAME_HEIGHT * character.size, share);
      else place(id, 'player', name, NAME_HEIGHT, share);
    }
    for (const [id, { text }] of this.bubbles) {
      const character = this.characters.get(id);
      if (!character) continue;
      point.copy(character.object.position);
      place(`speech${id}`, 'speech', text, NAME_HEIGHT + 0.45);
    }
    for (const { id, damage, at, age } of this.splats) {
      point.copy(at);
      place(id, damage > 0 ? 'damage' : 'miss', damage > 0 ? String(damage) : texts.miss, 1.2 + age * 0.8);
    }
    for (const { id, x, y } of this.state.graves) {
      point.set(x, this.terrain.heightAt(x, y), y);
      place(id, 'grave', texts.grave, 1.1);
    }
    for (const { id, kind, x, y } of this.map.stations) {
      point.set(x, this.terrain.heightAt(x, y), y);
      // Fog hides them by then.
      if (point.distanceTo(this.focus) > 30) continue;
      const at = point.clone();
      place(id, 'station', texts.station(id), CLERKS[kind] === undefined ? 1.4 : NAME_HEIGHT);
      const mark = texts.mark(id);
      point.copy(at);
      if (mark) place(`mark${id}`, 'mark', mark, NAME_HEIGHT + 0.5);
    }
    for (const { id, resource, x, y } of this.map.nodes) {
      if (Math.hypot(x - this.focus.x, y - this.focus.z) > NODE_LABEL_REACH) continue;
      point.set(x, Math.max(0, this.terrain.heightAt(x, y)), y);
      place(id, 'node', texts.resource(resource), 1);
    }
    /** How many are already named on each tile, so that the names pile up instead of overlapping. */
    const named = new Map<string, number>();
    for (const { id, item, quantity, x, y } of this.state.ground.values()) {
      const below = named.get(`${x},${y}`) ?? 0;
      named.set(`${x},${y}`, below + 1);
      const name = quantity > 1 ? `${texts.item(item)} (${quantity})` : texts.item(item);
      point.set(x, this.terrain.heightAt(x, y), y);
      place(id, 'item', name, ITEM_LABEL_HEIGHT - below * 0.35);
    }
    return labels;
  }

  /** The scenery never moves, so its shadows are drawn once instead of every frame. */
  private addSun(size: number): void {
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.position.set(size / 2 - 40, 70, size / 2 + 30);
    sun.target.position.set(size / 2, 0, size / 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.05;
    const reach = size * 0.72;
    Object.assign(sun.shadow.camera, {
      left: -reach,
      right: reach,
      top: reach,
      bottom: -reach,
      near: 1,
      far: 220,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.scene.add(sun, sun.target);
  }

  private addClerk({ id, kind, x, y, rotation }: Station) {
    const looks = CLERKS[kind];
    if (!looks) return null;
    const character = this.library.create(id, undefined, looks);
    const heading = THREE.MathUtils.degToRad(rotation);
    character.object.position.set(x, this.terrain.heightAt(x, y), y);
    character.object.rotation.y = heading;
    this.scene.add(character.object);
    // Never drawn: a body in motion is a poor target, and this one is the same size from any side.
    const target = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.8));
    target.visible = false;
    target.name = id;
    target.userData.station = true;
    target.position.set(x, character.object.position.y + 0.9, y);
    target.updateMatrixWorld();
    this.pickable.push(target);
    return { character, heading };
  }

  /** The closest person to the pointer, if any is under it; people do not get in the way of other clicks. */
  private personAt(clientX: number, clientY: number): { id: string; name: string } | null {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    const point = new THREE.Vector3();
    let closest: { id: string; name: string } | null = null;
    let shortest = 45;
    for (const { id, name, monster } of this.state.entities.values()) {
      const character = this.characters.get(id);
      if (monster || !character || id === this.state.selfId) continue;
      point.copy(character.object.position).setY(character.object.position.y + 0.9);
      point.project(this.camera);
      const x = left + ((point.x + 1) / 2) * width;
      const y = top + ((1 - point.y) / 2) * height;
      const distance = Math.hypot(x - clientX, y - clientY);
      if (point.z > 1 || distance >= shortest) continue;
      closest = { id, name };
      shortest = distance;
    }
    return closest;
  }

  /**
   * Once the world has been drawn. The first time takes the browser away for seconds on a slow machine, and
   * nothing else gets done meanwhile.
   */
  drawn(): Promise<void> {
    return new Promise((resolve) => {
      let left = 2;
      const next = () => (left-- > 0 ? requestAnimationFrame(next) : resolve());
      next();
    });
  }

  /** For good: drawing a world nobody sees holds back whatever the page does next. */
  stop(): void {
    this.renderer.setAnimationLoop(null);
  }

  private pickAt(clientX: number, clientY: number): Pick | null {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, this.camera);
    const hits = ray.intersectObjects(this.pickable);
    const behind = hits.findIndex(({ object }) => !object.userData.monster);
    const [first] = hits;
    if (!first) return null;
    const next = hits[behind];
    // What lies at the feet of a monster would be out of reach: around its body there is a lot of target.
    const isUnder =
      next?.object instanceof THREE.Sprite &&
      Math.max(
        Math.abs(next.object.position.x - first.object.position.x),
        Math.abs(next.object.position.z - first.object.position.z),
      ) < REACH_BEHIND;
    const hit = isUnder ? next : first;
    const { object, point } = hit;
    if (object instanceof THREE.Sprite) return { kind: 'item', id: object.name };
    if (object.userData.station) return { kind: 'station', id: object.name };
    if (object.userData.node) return { kind: 'node', id: object.name };
    if (object.userData.monster) return { kind: 'monster', id: object.name };
    if (object.userData.grave) return { kind: 'grave', id: object.name };
    const tile = { x: Math.round(point.x), y: Math.round(point.z) };
    return this.map.contains(tile.x, tile.y) ? { kind: 'tile', tile } : null;
  }

  private applySharpness(): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5) * this.sharpness.share);
  }

  private resize(): void {
    const { clientWidth, clientHeight } = this.renderer.domElement;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
  }

  private frame(): void {
    const now = performance.now();
    const elapsed = Math.min((now - this.lastFrame) / 1000, MAX_FRAME_SECONDS);
    if (now > this.lastFrame) this.info.fps += (1000 / (now - this.lastFrame) - this.info.fps) * 0.05;
    this.lastFrame = now;
    if (this.sharpness.frame(now)) this.applySharpness();

    this.updateCharacters(elapsed);
    this.followSelf(elapsed);
    this.markerAge += elapsed;
    this.marker.visible = this.markerAge < 1;
    (this.marker.material as THREE.MeshBasicMaterial).opacity = 1 - this.markerAge;

    this.terrain.update(elapsed, this.focus);
    this.impact.drawWith(this.camera, () => this.renderer.render(this.scene, this.camera));
    this.info.calls = this.renderer.info.render.calls;
    this.info.triangles = this.renderer.info.render.triangles;
  }

  private updateCharacters(elapsed: number): void {
    const { entities } = this.state;
    this.impact.update(elapsed);
    for (const character of this.characters.values()) character.fade(elapsed);
    this.showHits(elapsed);
    this.showSpeech(elapsed);
    for (const [id, character] of this.characters) {
      if (entities.has(id)) continue;
      // It lies where its loot is, and there is nothing left to attack.
      this.targets.getObjectByName(id)?.removeFromParent();
      const since = this.fallen.get(id);
      if (since !== undefined && since < FALLEN_SECONDS) {
        this.fallen.set(id, since + elapsed);
        character.play('die');
        character.update(elapsed, character.object.rotation.y);
        continue;
      }
      this.fallen.delete(id);
      character.dispose();
      this.scene.remove(character.object);
      this.characters.delete(id);
    }
    const matrix = new THREE.Matrix4();
    let count = 0;
    for (const entity of entities.values()) {
      const { id, motion, look, monster } = entity;
      const character = this.characters.get(id) ?? this.appear(entity);
      motion.update(elapsed * 1000);
      this.stand(character, entity);
      const doing = motion.moving ? null : look.doing;
      const pace = monster && !this.fights.has(id) ? 'walk' : 'run';
      character.play(motion.moving ? pace : poseFor(doing));
      character.hold({ ...look, doing });
      character.wear(look);
      const { x: mx, y: my } = motion;
      const work = doing && this.workplaces.nearest(doing, mx, my, this.map.stations);
      const facing = motion.moving ? null : work || this.foeOf(entity);
      character.update(elapsed, facing ? Math.atan2(facing.x - mx, facing.y - my) : motion.heading);
      if (monster)
        this.targets
          .getObjectByName(id)
          ?.position.copy(character.object.position)
          .setY(character.object.position.y + 0.9);
      if (count < MAX_SHADOWS) {
        const { x, y, z } = character.object.position;
        this.shadows.setMatrixAt(count++, matrix.makeTranslation(x, y + 0.02, z));
      }
    }
    for (const { character, heading } of this.clerks) {
      character.update(elapsed, heading);
      const { x, y, z } = character.object.position;
      if (count < MAX_SHADOWS) this.shadows.setMatrixAt(count++, matrix.makeTranslation(x, y + 0.02, z));
    }
    this.showGlows();
    this.items.update(this.state.ground);
    this.updateGraves();
    this.workplaces.update(elapsed, new Set(this.state.spent.values()));
    this.shadows.count = count;
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  /** Someone who just came into sight. */
  private appear(entity: EntityState): Character {
    const { id, monster, look } = entity;
    const character = monster ? this.addMonster(id, monster) : this.library.create(id, look);
    this.stand(character, entity);
    this.characters.set(id, character);
    this.scene.add(character.object);
    return character;
  }

  private stand({ object }: Character, { motion: { x, y } }: EntityState): void {
    object.position.set(x, this.terrain.heightAt(x, y), y);
  }

  private addMonster(id: string, kind: string): Character {
    this.targets.getObjectByName(id)?.removeFromParent();
    const target = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1.8));
    target.visible = false;
    target.name = id;
    target.userData.monster = true;
    this.targets.add(target);
    return this.library.createMonster(kind);
  }

  private showSpeech(elapsed: number): void {
    for (const [id, bubble] of this.bubbles) {
      bubble.age += elapsed;
      if (bubble.age > SPEECH_SECONDS) this.bubbles.delete(id);
    }
    for (; this.heard < this.state.chat.length; this.heard++) {
      const speech = this.state.chat[this.heard];
      if (speech) this.bubbles.set(speech.id, { text: speech.text, age: 0 });
    }
  }

  /** Blows since the last frame, and what is left on show of the ones before. */
  private showHits(elapsed: number): void {
    for (const [id, fight] of this.fights) {
      fight.left -= elapsed;
      if (fight.left <= 0) this.fights.delete(id);
    }
    for (const splat of this.splats) splat.age += elapsed;
    this.splats = this.splats.filter(({ age }) => age < DAMAGE_SECONDS);
    for (const hit of this.state.hits.splice(0)) this.showHit(hit);
  }

  private showGlows(): void {
    const self = this.characters.get(this.state.selfId);
    if (!self) return;
    for (const kind of this.state.glows.splice(0)) this.impact.glow(self.object.position, kind === 'level');
  }

  private showHit(hit: Hit): void {
    const { by, target, damage, health, striker, struck } = hit;
    this.fights.set(by, { foe: target, left: FIGHT_SECONDS });
    this.fights.set(target, { foe: by, left: FIGHT_SECONDS });
    const armed = this.state.entities.get(by)?.look.weapon;
    this.characters.get(by)?.gesture(armed ? 'strike' : 'punch');
    // Whoever came into sight since the last frame has no body yet, and may even have fallen already.
    const body = this.characters.get(target) ?? (struck && this.appear(struck));
    if (!body) return;
    // The camera follows the player: whoever fell and woke up in town since the last frame sees it there.
    const self = target === this.state.selfId ? this.state.self : undefined;
    if (self && self !== struck) this.stand(body, self);
    if (damage > 0 && health > 0) body.gesture('hurt');
    if (health === 0) this.fallen.set(target, 0);
    const at = body.object.position.clone();
    const from = striker ? { x: striker.motion.x, z: striker.motion.y } : at;
    if (this.impact.strike(hit, this.state.selfId, at, from)) body.flash();
    this.splats.push({ id: `hit${++this.splatCount}`, damage, at, age: 0 });
  }

  private foeOf({ id }: EntityState): { x: number; y: number } | null {
    const fight = this.fights.get(id);
    return (fight && this.state.entities.get(fight.foe)?.motion) ?? null;
  }

  private updateGraves(): void {
    const present = new Set(this.state.graves.map(({ id }) => id));
    for (const [id, stone] of this.graves) {
      if (present.has(id)) continue;
      stone.removeFromParent();
      this.pickable.splice(this.pickable.indexOf(stone), 1);
      this.graves.delete(id);
    }
    for (const { id, x, y } of this.state.graves) {
      if (this.graves.has(id)) continue;
      const stone = this.scenery.piece('grave');
      stone.name = id;
      stone.userData.grave = true;
      stone.position.set(x, this.terrain.heightAt(x, y), y);
      this.graves.set(id, stone);
      this.scene.add(stone);
      this.pickable.push(stone);
    }
  }

  private followSelf(elapsed: number): void {
    const self = this.characters.get(this.state.selfId);
    if (self) {
      const { x, y, z } = self.object.position;
      const target = new THREE.Vector3(x, y + 1, z);
      // Glides after the player, but starts right on them when the world (re)appears.
      const near = this.focus.distanceTo(target) < 12;
      if (this.focusedId === this.state.selfId && near) this.focus.lerp(target, Math.min(1, elapsed * 10));
      else this.focus.copy(target);
      this.focusedId = this.state.selfId;
    } else if (this.focusedId === '') {
      this.focus.set(this.map.spawn.x, 1, this.map.spawn.y);
    }
    this.orbit.update(this.camera, this.focus, elapsed);
  }
}
