/** What the parts of the art script do to a mesh, whoever it belongs to. */
import { MeshoptSimplifier } from 'meshoptimizer';

/** Fewer triangles, choosing the corners that change the shape the least. `looks` has 5 numbers for each corner. */
export function fewer(
  { positions, looks, indices }: { positions: number[]; looks: Float32Array; indices: number[] },
  triangles: number,
): { indices: Uint32Array; error: number } {
  const [kept, error] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(indices),
    new Float32Array(positions),
    3,
    looks,
    5,
    [0.2, 0.2, 0.2, 1, 1],
    null,
    Math.min(triangles * 3, indices.length),
    1,
    ['Permissive'],
  );
  return { indices: kept, error };
}
