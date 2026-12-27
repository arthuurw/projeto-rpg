import * as THREE from 'three';
import { iconOf } from '../icons.ts';
import type { GroundItem } from '../world-state.ts';

const SIZE = 0.62;

/** Draws what lies on the ground as its own picture, always facing the camera. */
export class GroundItems {
  readonly group = new THREE.Group();
  private readonly sprites = new Map<string, THREE.Sprite>();
  private readonly materials = new Map<string, THREE.SpriteMaterial>();
  private readonly loader = new THREE.TextureLoader();
  private readonly heightAt: (x: number, y: number) => number;

  constructor(heightAt: (x: number, y: number) => number) {
    this.heightAt = heightAt;
  }

  update(items: ReadonlyMap<string, GroundItem>): void {
    for (const [id, sprite] of this.sprites) {
      if (items.has(id)) continue;
      sprite.removeFromParent();
      this.sprites.delete(id);
    }
    for (const { id, item, x, y } of items.values()) {
      if (this.sprites.has(id)) continue;
      const sprite = new THREE.Sprite(this.materialFor(item));
      sprite.name = id;
      sprite.scale.setScalar(SIZE);
      // Things dropped on the same tile stay apart enough to be told, and clicked, one by one.
      const turn = Number(id.slice(1)) * 2.4;
      const offset = this.isAlone(items, x, y) ? 0 : 0.28;
      const [dx, dz] = [Math.cos(turn) * offset, Math.sin(turn) * offset];
      sprite.position.set(x + dx, this.heightAt(x, y) + SIZE / 2, y + dz);
      this.sprites.set(id, sprite);
      this.group.add(sprite);
    }
  }

  private isAlone(items: ReadonlyMap<string, GroundItem>, x: number, y: number): boolean {
    let count = 0;
    for (const item of items.values()) if (item.x === x && item.y === y) count += 1;
    return count === 1;
  }

  private materialFor(item: string): THREE.SpriteMaterial {
    let material = this.materials.get(item);
    if (!material) {
      const map = this.loader.load(iconOf(item));
      map.colorSpace = THREE.SRGBColorSpace;
      material = new THREE.SpriteMaterial({ map, alphaTest: 0.3 });
      this.materials.set(item, material);
    }
    return material;
  }
}
