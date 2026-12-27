import type { Tile, WorldMap } from '@rpg/content';
import * as THREE from 'three';
import type { WorldState } from '../world-state.ts';
import { type Character, type CharacterLibrary, loadCharacters } from './characters.ts';
import { Orbit } from './orbit.ts';
import { loadScenery } from './scenery.ts';
import { createTerrain, type TerrainView } from './terrain.ts';

const SKY = 0xa9cbd8;
const MAX_SHADOWS = 256;
/** A little above the head of a character, in tiles. */
const NAME_HEIGHT = 1.9;
/** Longest frame to simulate, so that returning to a hidden tab does not jump. */
const MAX_FRAME_SECONDS = 0.25;

export interface FrameInfo {
  fps: number;
  calls: number;
  triangles: number;
}

/** Draws the world and turns clicks into tiles. */
export class Stage {
  readonly info: FrameInfo = { fps: 0, calls: 0, triangles: 0 };
  onPick: (tile: Tile) => void = () => {};

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.5, 120);
  private readonly orbit: Orbit;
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

  static async load(canvas: HTMLCanvasElement, map: WorldMap, state: WorldState): Promise<Stage> {
    const terrain = createTerrain(map);
    const [scenery, library] = await Promise.all([loadScenery(map, terrain.heightAt), loadCharacters()]);
    return new Stage(canvas, map, state, terrain, scenery, library);
  }

  private constructor(
    canvas: HTMLCanvasElement,
    map: WorldMap,
    state: WorldState,
    terrain: TerrainView,
    scenery: THREE.Group,
    library: CharacterLibrary,
  ) {
    this.map = map;
    this.state = state;
    this.terrain = terrain;
    this.library = library;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.orbit = new Orbit(canvas);

    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 34, 70);
    this.scene.add(terrain.group, scenery, new THREE.HemisphereLight(0xdcecf5, 0x6f6550, 1.9));
    this.addSun(map.size);
    this.pickable = [...terrain.ground, scenery];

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
    this.scene.add(this.shadows, this.marker);

    canvas.addEventListener('click', (event) => {
      const tile = this.tileAt(event.clientX, event.clientY);
      if (!tile) return;
      this.marker.position.set(tile.x, terrain.heightAt(tile.x, tile.y) + 0.04, tile.y);
      this.markerAge = 0;
      this.onPick(tile);
    });
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Where a tile is on the page, for tests to click on. */
  screenOf({ x, y }: Tile): { x: number; y: number } {
    const point = new THREE.Vector3(x, this.terrain.heightAt(x, y), y).project(this.camera);
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    return { x: left + ((point.x + 1) / 2) * width, y: top + ((1 - point.y) / 2) * height };
  }

  /** Where each character's name goes: above the head, for those in front of the camera. */
  labels(): Array<{ id: string; name: string; x: number; y: number }> {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    const point = new THREE.Vector3();
    const result = [];
    for (const { id, name } of this.state.entities.values()) {
      const character = this.characters.get(id);
      if (!character) continue;
      point.copy(character.object.position);
      point.y += NAME_HEIGHT;
      point.project(this.camera);
      if (point.z > 1) continue;
      result.push({
        id,
        name,
        x: left + ((point.x + 1) / 2) * width,
        y: top + ((1 - point.y) / 2) * height,
      });
    }
    return result;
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

  private tileAt(clientX: number, clientY: number): Tile | null {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, this.camera);
    const point = ray.intersectObjects(this.pickable)[0]?.point;
    if (!point) return null;
    const tile = { x: Math.round(point.x), y: Math.round(point.z) };
    return this.map.contains(tile.x, tile.y) ? tile : null;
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

    this.updateCharacters(elapsed);
    this.followSelf(elapsed);
    this.markerAge += elapsed;
    this.marker.visible = this.markerAge < 1;
    (this.marker.material as THREE.MeshBasicMaterial).opacity = 1 - this.markerAge;

    this.renderer.render(this.scene, this.camera);
    this.info.calls = this.renderer.info.render.calls;
    this.info.triangles = this.renderer.info.render.triangles;
  }

  private updateCharacters(elapsed: number): void {
    const { entities } = this.state;
    for (const [id, character] of this.characters) {
      if (entities.has(id)) continue;
      character.dispose();
      this.scene.remove(character.object);
      this.characters.delete(id);
    }
    const matrix = new THREE.Matrix4();
    let count = 0;
    for (const { id, motion } of entities.values()) {
      let character = this.characters.get(id);
      if (!character) {
        character = this.library.create(id);
        this.characters.set(id, character);
        this.scene.add(character.object);
      }
      motion.update(elapsed * 1000);
      character.object.position.set(motion.x, this.terrain.heightAt(motion.x, motion.y), motion.y);
      character.play(motion.moving ? 'Running_A' : 'Idle');
      character.update(elapsed, motion.heading);
      if (count < MAX_SHADOWS) {
        const { x, y, z } = character.object.position;
        this.shadows.setMatrixAt(count++, matrix.makeTranslation(x, y + 0.02, z));
      }
    }
    this.shadows.count = count;
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  private followSelf(elapsed: number): void {
    const self = this.characters.get(this.state.selfId);
    if (self) {
      const { x, y, z } = self.object.position;
      const target = new THREE.Vector3(x, y + 1, z);
      // Glides after the player, but starts right on them when the world (re)appears.
      if (this.focusedId === this.state.selfId) this.focus.lerp(target, Math.min(1, elapsed * 10));
      else this.focus.copy(target);
      this.focusedId = this.state.selfId;
    } else if (this.focusedId === '') {
      this.focus.set(this.map.spawn.x, 1, this.map.spawn.y);
    }
    this.orbit.update(this.camera, this.focus, elapsed);
  }
}
