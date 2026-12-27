import type { WorldMap } from '@rpg/content';
import { terrainColor } from './render/terrain.ts';
import type { WorldState } from './world-state.ts';

/** Tiles from one side of the minimap to the other: a little more than the player can see. */
const TILES_ACROSS = 40;

/** Draws the ground around the player, north up, with everyone in sight. */
export function createMinimap(canvas: HTMLCanvasElement, map: WorldMap): (state: WorldState) => void {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d context');
  const ground = drawGround(map);
  const scale = canvas.width / TILES_ACROSS;

  return (state) => {
    const { self } = state;
    if (!self) return;
    const toCanvas = (tile: number, center: number) => (tile - center + 0.5) * scale + canvas.width / 2;
    context.fillStyle = terrainColor('water');
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(
      ground,
      toCanvas(0, self.motion.x) - scale / 2,
      toCanvas(0, self.motion.y) - scale / 2,
      map.size * scale,
      map.size * scale,
    );
    for (const { x, y } of state.graves) {
      // From afar it sits on the edge, showing which way to go.
      const inside = (value: number) => Math.min(canvas.width - 8, Math.max(8, value));
      const at = { x: inside(toCanvas(x, self.motion.x)), y: inside(toCanvas(y, self.motion.y)) };
      context.lineWidth = 7;
      for (const color of ['#14202b', '#ffb4a1']) {
        context.strokeStyle = color;
        context.beginPath();
        context.moveTo(at.x, at.y - 7);
        context.lineTo(at.x, at.y + 7);
        context.moveTo(at.x - 5, at.y - 2);
        context.lineTo(at.x + 5, at.y - 2);
        context.stroke();
        context.lineWidth = 3;
      }
    }
    for (const entity of state.entities.values()) {
      context.beginPath();
      const isSelf = entity === self;
      context.arc(
        toCanvas(entity.motion.x, self.motion.x),
        toCanvas(entity.motion.y, self.motion.y),
        isSelf ? 5 : 4,
        0,
        Math.PI * 2,
      );
      context.fillStyle = isSelf ? '#f2b544' : entity.monster ? '#d9534a' : '#ffffff';
      context.strokeStyle = '#14202b';
      context.lineWidth = 1.5;
      context.fill();
      context.stroke();
    }
  };
}

function drawGround(map: WorldMap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = map.size;
  canvas.height = map.size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d context');
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      context.fillStyle = terrainColor(map.terrainAt(x, y));
      context.fillRect(x, y, 1, 1);
    }
  }
  for (const { x, y, size } of map.objects) {
    context.fillStyle = size[0] > 1 ? '#5a3d33' : '#4c6b38';
    context.fillRect(x, y, size[0], size[1]);
  }
  return canvas;
}
