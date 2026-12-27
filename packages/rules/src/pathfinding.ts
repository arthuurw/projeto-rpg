import type { Tile, WorldMap } from '@rpg/content';

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** Steps from the tile after `from` to the destination; empty when already there. */
export type FindPath = (from: Tile, to: Tile) => Tile[];

/**
 * Shortest walks over the 8 directions, never entering a blocked tile nor cutting its corner. When `to`
 * cannot be reached the walk ends at the reachable tile closest to it; ties go to the shortest walk.
 */
export function createPathfinder(map: WorldMap): FindPath {
  const { size } = map;
  // Reused between calls: a search touches up to every tile, and every player may ask for one each tick.
  const distance = new Int32Array(size * size);
  const queue = new Int32Array(size * size);

  function canStep(x: number, y: number, dx: number, dy: number): boolean {
    if (!map.isWalkable(x + dx, y + dy)) return false;
    return dx === 0 || dy === 0 || (map.isWalkable(x + dx, y) && map.isWalkable(x, y + dy));
  }

  return (from, to) => {
    distance.fill(-1);
    const start = from.y * size + from.x;
    const target = map.contains(to.x, to.y) ? to.y * size + to.x : -1;
    let goal = start;
    let goalGap = (from.x - to.x) ** 2 + (from.y - to.y) ** 2;
    distance[start] = 0;
    queue[0] = start;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
      const index = queue[head] as number;
      const x = index % size;
      const y = (index - x) / size;
      const gap = (x - to.x) ** 2 + (y - to.y) ** 2;
      // Tiles leave the queue by distance, so the first of equally close ones has the shortest walk.
      if (gap < goalGap) {
        goal = index;
        goalGap = gap;
      }
      if (index === target) break;
      for (const [dx, dy] of NEIGHBOURS) {
        const next = (y + dy) * size + x + dx;
        if (!canStep(x, y, dx, dy) || distance[next] !== -1) continue;
        distance[next] = (distance[index] as number) + 1;
        queue[tail++] = next;
      }
    }
    return trace(from, goal);
  };

  /** Walks back from the goal, choosing among equally short ways the one closest to a straight line. */
  function trace(from: Tile, goal: number): Tile[] {
    const goalX = goal % size;
    const goalY = (goal - goalX) / size;
    const path: Tile[] = [];
    let x = goalX;
    let y = goalY;
    while (x !== from.x || y !== from.y) {
      path.push({ x, y });
      const before = (distance[y * size + x] as number) - 1;
      let best: Tile | null = null;
      let bestOffset = Number.POSITIVE_INFINITY;
      for (const [dx, dy] of NEIGHBOURS) {
        const px = x + dx;
        const py = y + dy;
        if (!map.contains(px, py) || distance[py * size + px] !== before || !canStep(px, py, -dx, -dy))
          continue;
        const offset = Math.abs((px - from.x) * (goalY - from.y) - (py - from.y) * (goalX - from.x));
        if (offset < bestOffset) {
          best = { x: px, y: py };
          bestOffset = offset;
        }
      }
      if (!best) throw new Error('path has no way back');
      ({ x, y } = best);
    }
    return path.reverse();
  }
}
