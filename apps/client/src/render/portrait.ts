import type { Appearance } from '@rpg/content';
import * as THREE from 'three';
import { bringTonesTogether } from './atmosphere.ts';
import { type Character, type CharacterLibrary, loadCharacters } from './characters.ts';

/** A person standing in front of nothing, for whoever is choosing what to look like. */
export class Portrait {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
  private readonly library: CharacterLibrary;
  private readonly canvas: HTMLCanvasElement;
  private shown: Character | null = null;
  private last = performance.now();

  static async open(canvas: HTMLCanvasElement): Promise<Portrait> {
    return new Portrait(canvas, await loadCharacters());
  }

  private constructor(canvas: HTMLCanvasElement, library: CharacterLibrary) {
    this.canvas = canvas;
    this.library = library;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    bringTonesTogether(this.renderer);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const { clientWidth, clientHeight } = canvas;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.position.set(0, 1.25, 4.9);
    this.camera.lookAt(0, 0.92, 0);
    this.camera.updateProjectionMatrix();
    const light = new THREE.DirectionalLight(0xffe3b8, 2.6);
    light.position.set(-2, 3, 4);
    this.scene.add(light, new THREE.HemisphereLight(0xdcecf5, 0x6f6550, 1.9));
    this.renderer.setAnimationLoop(() => this.draw());
  }

  show(appearance: Appearance): void {
    this.remove();
    // Nobody has an id before being created, and nothing in the looks of who chose comes from it.
    this.shown = this.library.create('', { head: null, body: null, appearance });
    this.shown.object.rotation.y = 0.35;
    this.scene.add(this.shown.object);
    this.draw();
    // For tests to read what is on show.
    this.canvas.dataset.shown = Object.values(appearance).join(' ');
  }

  close(): void {
    this.renderer.setAnimationLoop(null);
    this.remove();
    this.renderer.dispose();
    // Browsers only keep so many of these, and the world needs one.
    this.renderer.forceContextLoss();
  }

  private remove(): void {
    if (!this.shown) return;
    this.scene.remove(this.shown.object);
    this.shown.dispose();
    this.shown = null;
  }

  private draw(): void {
    const now = performance.now();
    this.shown?.update((now - this.last) / 1000, 0.35);
    this.last = now;
    this.renderer.render(this.scene, this.camera);
  }
}
