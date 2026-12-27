import type { MapObject, WorldMap } from '@rpg/content';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import sceneryUrl from '../assets/models/scenery.glb?url';

export async function loadScenery(
  map: WorldMap,
  heightAt: (x: number, y: number) => number,
): Promise<THREE.Group> {
  const { scene } = await new GLTFLoader().loadAsync(sceneryUrl);
  const byModel = Map.groupBy(map.objects, ({ model }) => model);
  const group = new THREE.Group();
  for (const [model, objects] of byModel) {
    const source = scene.getObjectByName(model);
    if (!(source instanceof THREE.Mesh)) throw new Error(`scenery has no model called ${model}`);
    const mesh = new THREE.InstancedMesh(source.geometry, source.material, objects.length);
    objects.forEach((object, index) => {
      mesh.setMatrixAt(index, placement(object, heightAt));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function placement(
  { x, y, size, rotation, scale }: MapObject,
  heightAt: (x: number, y: number) => number,
): THREE.Matrix4 {
  const centerX = x + (Math.max(size[0], 1) - 1) / 2;
  const centerY = y + (Math.max(size[1], 1) - 1) / 2;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(centerX, heightAt(centerX, centerY), centerY),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(rotation)),
    new THREE.Vector3(scale, scale, scale),
  );
}
