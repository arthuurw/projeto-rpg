import type { Tile, WorldMap } from '@rpg/content';
import { createPathfinder, type FindPath } from './pathfinding.ts';

/** How far a player sees, in tiles along each axis. */
export const VIEW_RANGE = 16;
export const TILES_PER_TICK = 2;

export interface Player extends Tile {
  readonly id: string;
  /** Tiles still to walk. */
  path: Tile[];
}

export interface World {
  readonly map: WorldMap;
  readonly players: Map<string, Player>;
  readonly findPath: FindPath;
}

export type Action = { action: 'walk'; target: Tile };
export type RejectionReason = 'out_of_map';

export interface TickResult {
  /** Tiles each player went through, in order; players that stood still are absent. */
  moves: Map<string, Tile[]>;
  rejections: Map<string, RejectionReason>;
}

export function createWorld(map: WorldMap): World {
  return { map, players: new Map(), findPath: createPathfinder(map) };
}

/** Puts a new player on a free tile near the spawn. `random` returns numbers in [0, 1). */
export function addPlayer(world: World, id: string, random: () => number): Player {
  if (world.players.has(id)) throw new Error(`player ${id} is already in the world`);
  const { spawn } = world.map;
  const offset = () => Math.floor(random() * 5) - 2;
  const wanted = { x: spawn.x + offset(), y: spawn.y + offset() };
  const { x, y } = world.map.isWalkable(wanted.x, wanted.y) ? wanted : spawn;
  const player: Player = { id, x, y, path: [] };
  world.players.set(id, player);
  return player;
}

export function canSee(viewer: Tile, other: Tile): boolean {
  return Math.abs(viewer.x - other.x) <= VIEW_RANGE && Math.abs(viewer.y - other.y) <= VIEW_RANGE;
}

/** Advances the world by one tick, with at most one action per player. */
export function runTick(world: World, actions: ReadonlyMap<string, Action>): TickResult {
  const result: TickResult = { moves: new Map(), rejections: new Map() };
  for (const [id, { target }] of actions) {
    const player = world.players.get(id);
    if (!player) continue;
    if (world.map.contains(target.x, target.y)) player.path = world.findPath(player, target);
    else result.rejections.set(id, 'out_of_map');
  }
  for (const player of world.players.values()) {
    const steps = player.path.splice(0, TILES_PER_TICK);
    const last = steps.at(-1);
    if (!last) continue;
    player.x = last.x;
    player.y = last.y;
    result.moves.set(player.id, steps);
  }
  return result;
}
