import * as THREE from 'three';

const MIN_DISTANCE = 6;
const MAX_DISTANCE = 26;
const MIN_PITCH = 0.35;
const MAX_PITCH = 1.35;
const KEY_TURN_PER_SECOND = 1.8;
const DRAG_TURN_PER_PIXEL = 0.006;

const KEYS: Record<string, [yaw: number, pitch: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

/** Camera that turns around a point: middle-button drag or arrow keys to turn, wheel to zoom. */
export class Orbit {
  /** Direction the camera is from the target, in radians; 0 is south, so north is up at the start. */
  yaw = 0;
  pitch = 0.9;
  distance = 15;
  private readonly held = new Set<string>();

  constructor(surface: HTMLElement) {
    surface.addEventListener('pointerdown', (event) => {
      if (event.button !== 1) return;
      // Keeps the browser from starting its own scroll-by-drag.
      event.preventDefault();
      surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', (event) => {
      if (event.buttons & 4)
        this.turn(-event.movementX * DRAG_TURN_PER_PIXEL, event.movementY * DRAG_TURN_PER_PIXEL);
    });
    surface.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const factor = Math.exp(Math.sign(event.deltaY) * 0.12);
        this.distance = THREE.MathUtils.clamp(this.distance * factor, MIN_DISTANCE, MAX_DISTANCE);
      },
      { passive: false },
    );
    window.addEventListener('keydown', (event) => {
      if (!(event.key in KEYS) || event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      this.held.add(event.key);
    });
    window.addEventListener('keyup', (event) => this.held.delete(event.key));
    window.addEventListener('blur', () => this.held.clear());
  }

  update(camera: THREE.Camera, target: THREE.Vector3, elapsedSeconds: number): void {
    for (const key of this.held) {
      const [yaw, pitch] = KEYS[key] ?? [0, 0];
      this.turn(yaw * KEY_TURN_PER_SECOND * elapsedSeconds, pitch * KEY_TURN_PER_SECOND * elapsedSeconds);
    }
    const flat = Math.cos(this.pitch) * this.distance;
    camera.position.set(
      target.x + Math.sin(this.yaw) * flat,
      target.y + Math.sin(this.pitch) * this.distance,
      target.z + Math.cos(this.yaw) * flat,
    );
    camera.lookAt(target);
  }

  private turn(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitch, MIN_PITCH, MAX_PITCH);
  }
}
