import * as THREE from 'three';

/** Particles there can be at once, however many fights are in sight; the oldest give way. */
export const MAX_SPARKS = 256;
export const SHAKE_SECONDS = 0.2;
/** How far the picture goes, in tiles, when it shakes the most. */
const SHAKE_REACH = 0.07;
const GRAVITY = 7;

export interface Blow {
  by: string;
  target: string;
  damage: number;
  /** What the target is left with. */
  health: number;
}

/** What a blow sets off, for whoever plays as `self`. */
export function impactOf({ by, target, damage, health }: Blow, self: string, isCalm: boolean) {
  const lands = damage > 0;
  return {
    flash: lands,
    sparks: lands ? Math.min(8 + damage * 2, 20) + (health === 0 ? 8 : 0) : 0,
    /** People who ask the system for less motion get none; other people's fights are not theirs. */
    shake: lands && !isCalm && (by === self || target === self),
  };
}

interface Spark {
  at: THREE.Vector3;
  speed: THREE.Vector3;
  gravity: number;
  age: number;
  life: number;
  size: number;
  color: THREE.Color;
}

type Place = { x: number; y: number; z: number };
type Random = () => number;

/** Where each particle is; what is new is there for at least one look, however long the frames take. */
export class Sparks {
  readonly all: Spark[] = [];
  private readonly random: Random;

  constructor(random: Random = Math.random) {
    this.random = random;
  }

  /** To be called before anything new is added. */
  update(elapsed: number): void {
    for (const spark of this.all) {
      spark.age += elapsed;
      spark.speed.y -= spark.gravity * elapsed;
      spark.at.addScaledVector(spark.speed, elapsed);
    }
    const alive = this.all.filter(({ age, life }) => age < life);
    this.all.splice(0, this.all.length, ...alive);
  }

  /** Out of a body, away from whoever hit it. */
  burst(at: Place, from: { x: number; z: number }, count: number): void {
    const away = Math.atan2(at.x - from.x, at.z - from.z);
    for (let i = 0; i < count; i++) {
      const turn = away + (this.random() - 0.5) * 2.2;
      const pace = 1.2 + this.random() * 2.4;
      this.add({
        at: new THREE.Vector3(at.x, at.y, at.z),
        speed: new THREE.Vector3(Math.sin(turn) * pace, 1 + this.random() * 2.4, Math.cos(turn) * pace),
        gravity: GRAVITY,
        age: 0,
        life: 0.3 + this.random() * 0.3,
        size: 0.1 + this.random() * 0.12,
        color: new THREE.Color().setHSL(0.09 + this.random() * 0.05, 1, 0.6 + this.random() * 0.25),
      });
    }
  }

  /** Up around someone who gained something. */
  glow(feet: Place, isLevel: boolean): void {
    const count = isLevel ? 40 : 12;
    for (let i = 0; i < count; i++) {
      const turn = (i / count) * Math.PI * 2;
      const reach = 0.3 + this.random() * 0.15;
      this.add({
        at: new THREE.Vector3(
          feet.x + Math.sin(turn) * reach,
          feet.y + this.random() * (isLevel ? 0.9 : 0.4),
          feet.z + Math.cos(turn) * reach,
        ),
        speed: new THREE.Vector3(0, 0.9 + this.random() * (isLevel ? 1.6 : 0.6), 0),
        gravity: 0,
        age: 0,
        life: isLevel ? 0.9 + this.random() * 0.5 : 0.5 + this.random() * 0.3,
        size: isLevel ? 0.2 : 0.14,
        color: new THREE.Color(isLevel ? 0xffd166 : 0xc9f2c0),
      });
    }
  }

  private add(spark: Spark): void {
    if (this.all.length === MAX_SPARKS) this.all.shift();
    this.all.push(spark);
  }
}

/** How far the picture is from its place, going still by the end. */
export function shakeAt(age: number): { x: number; y: number } {
  if (age >= SHAKE_SECONDS) return { x: 0, y: 0 };
  const left = (1 - age / SHAKE_SECONDS) * SHAKE_REACH;
  return { x: Math.cos(age * 70) * left, y: Math.sin(age * 90 + 1) * left };
}

/** Blows and gains as they are seen: particles, all in one draw, and the shaking of the picture. */
export class Impact {
  readonly points: THREE.Points;
  /** What happened since the page was opened, for tests to look at. */
  readonly info = { flashes: 0, sparks: 0, shakes: 0, glows: 0 };
  private readonly sparks = new Sparks();
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly spots = new THREE.BufferAttribute(new Float32Array(MAX_SPARKS * 3), 3);
  private readonly colors = new THREE.BufferAttribute(new Float32Array(MAX_SPARKS * 4), 4);
  private readonly sizes = new THREE.BufferAttribute(new Float32Array(MAX_SPARKS), 1);
  private shakeAge = Number.POSITIVE_INFINITY;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.spots);
    geometry.setAttribute('color', this.colors);
    geometry.setAttribute('spread', this.sizes);
    const material = new THREE.PointsMaterial({ size: 1, vertexColors: true, transparent: true });
    material.depthWrite = false;
    material.fog = false;
    material.blending = THREE.AdditiveBlending;
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('uniform float size;', 'uniform float size;\nattribute float spread;')
        // `scale` leaves out how wide the camera sees; this puts sizes in tiles.
        .replace('gl_PointSize = size;', 'gl_PointSize = size * spread * projectionMatrix[1][1];');
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.a *= 1.0 - smoothstep(0.1, 0.5, distance(gl_PointCoord, vec2(0.5)));`,
      );
    };
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** To be called once per frame, before the blows of that frame. */
  update(elapsed: number): void {
    this.sparks.update(elapsed);
    this.shakeAge += elapsed;
  }

  /** Returns whether the body it landed on lights up. */
  strike(blow: Blow, self: string, feet: Place, from: { x: number; z: number }): boolean {
    const { flash, sparks, shake } = impactOf(blow, self, this.calm.matches);
    this.sparks.burst({ x: feet.x, y: feet.y + 0.9, z: feet.z }, from, sparks);
    this.info.sparks += sparks;
    if (flash) this.info.flashes += 1;
    if (shake) {
      this.shakeAge = 0;
      this.info.shakes += 1;
    }
    return flash;
  }

  glow(feet: Place, isLevel: boolean): void {
    this.sparks.glow(feet, isLevel);
    this.info.glows += 1;
  }

  /** The camera is only off its place while it draws, so that clicks and names stay where they were. */
  drawWith(camera: THREE.Camera, draw: () => void): void {
    this.place();
    const { x, y } = shakeAt(this.shakeAge);
    const still = camera.position.clone();
    camera.translateX(x);
    camera.translateY(y);
    draw();
    camera.position.copy(still);
    camera.updateMatrixWorld();
  }

  private place(): void {
    const { all } = this.sparks;
    this.points.visible = all.length > 0;
    this.points.geometry.setDrawRange(0, all.length);
    for (const [i, { at, color, age, life, size }] of all.entries()) {
      this.spots.setXYZ(i, at.x, at.y, at.z);
      this.colors.setXYZW(i, color.r, color.g, color.b, 1 - (age / life) ** 2);
      this.sizes.setX(i, size);
    }
    for (const attribute of [this.spots, this.colors, this.sizes]) attribute.needsUpdate = true;
  }
}
