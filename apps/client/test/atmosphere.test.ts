import { worldMap } from '@rpg/content';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createAtmosphere, prepare } from '../src/render/atmosphere.ts';

const { sun, sky, haze } = createAtmosphere(worldMap.size);
const down = sun.target.position.clone().sub(sun.position).normalize();

describe('late afternoon', () => {
  it('has a low sun in the west, warmer than the sky', () => {
    const height = THREE.MathUtils.radToDeg(Math.asin(-down.y));
    expect(height).toBeGreaterThan(20);
    expect(height).toBeLessThan(45);
    expect(sun.position.x).toBeLessThan(0);
    expect(sun.color.r).toBeGreaterThan(sun.color.b);
    expect(sky.color.b).toBeGreaterThan(sky.color.r);
  });

  it('throws shadows on every corner of the world, up to the top of the tallest building', () => {
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    // As the renderer does the first time it draws the shadows.
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.updateMatrices(sun);
    const seen = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(
        sun.shadow.camera.projectionMatrix,
        sun.shadow.camera.matrixWorldInverse,
      ),
    );
    for (const x of [0, worldMap.size - 1])
      for (const z of [0, worldMap.size - 1])
        for (const y of [-1, 11])
          expect([x, y, z, seen.containsPoint(new THREE.Vector3(x, y, z))]).toEqual([x, y, z, true]);
  });

  it('melts the far end of the world before the camera stops drawing it, and what is near stays clear', () => {
    const farthestDrawn = 120;
    const farthestZoom = 26;
    expect(haze.far).toBeLessThan(farthestDrawn);
    expect(haze.near).toBeGreaterThan(farthestZoom);
  });

  it('draws the shadows once, and nothing over the whole picture', () => {
    const renderer = { shadowMap: { autoUpdate: true, needsUpdate: false }, render: vi.fn() };
    prepare(renderer as unknown as THREE.WebGLRenderer);
    expect(renderer.shadowMap).toMatchObject({ enabled: true, autoUpdate: false, needsUpdate: true });
    expect(renderer.render).not.toHaveBeenCalled();
  });

  it('looks once at the shadows for each point, however the library looks at them', () => {
    const renderer = { shadowMap: {} };
    prepare(renderer as unknown as THREE.WebGLRenderer);
    // A new version of the library may write its shader another way, and nothing would say so on screen.
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const start = chunk.indexOf('float getShadow( sampler2DShadow');
    const soft = chunk.slice(start, chunk.indexOf('return mix(', start));
    expect(soft).toContain('shadow = texture( shadowMap, shadowCoord.xyz );');
    expect(soft).not.toContain('vogelDiskSample');
  });
});
