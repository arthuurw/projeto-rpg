import type { MapObject, WorldMap } from '@rpg/content';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import sceneryUrl from '../assets/models/scenery.glb?url';
import picturesUrl from '../assets/textures/scenery.webp?url';
import { loadLayers } from './layers.ts';
import { CUT_OUT, type Furniture, MATTER_SIZE, MATTERS } from './matter.ts';

/** Small enough to look through from any side: one sees the far end between the rim and the roof. */
const OPEN: ReadonlySet<string> = new Set(['well']);

/** How solid a point of a leaf has to be to be drawn. */
const SOLID = 0.4;

export interface Scenery {
  /** Everything on the map, where it stands. */
  group: THREE.Group;
  /** What the game puts elsewhere, to be placed, copied or repeated. */
  piece(name: Furniture): THREE.Mesh;
}

export async function loadScenery(
  map: WorldMap,
  heightAt: (x: number, y: number) => number,
): Promise<Scenery> {
  const [{ scene }, pictures] = await Promise.all([
    new GLTFLoader().loadAsync(sceneryUrl),
    loadLayers(picturesUrl, MATTER_SIZE, MATTERS.length),
  ]);
  // One size of the picture for each point, without blending the next: on parts this small no seam shows,
  // and it halves what reading them costs.
  pictures.minFilter = THREE.LinearMipmapNearestFilter;
  const material = sceneryMaterial(pictures);
  const shade = shadeMaterial(pictures);
  const shapeOf = (model: string) => {
    const source = scene.getObjectByName(model);
    if (!(source instanceof THREE.Mesh)) throw new Error(`scenery has no model called ${model}`);
    return source.geometry as THREE.BufferGeometry;
  };
  const byModel = Map.groupBy(map.objects, ({ model }) => model);
  const group = new THREE.Group();
  for (const [model, objects] of byModel) {
    const geometry = shapeOf(model);
    const mesh = new THREE.InstancedMesh(geometry, material, objects.length);
    geometry.computeBoundingBox();
    const height = geometry.boundingBox?.max.y ?? 0;
    mesh.customDepthMaterial = shade;
    mesh.raycast = (ray, hits) => {
      const all: THREE.Intersection[] = [];
      THREE.InstancedMesh.prototype.raycast.call(mesh, ray, all);
      // What is seen through a hole between the leaves is what gets the click.
      for (const hit of all) {
        const object = objects[hit.instanceId ?? -1];
        if (!object || !isSolid(hit, geometry, pictures)) continue;
        const ground = heightAt(object.x, object.y);
        const top = ground + height * object.scale;
        hits.push(OPEN.has(model) ? { ...hit, point: nearSide(ray.ray, object, top, hit.point) } : hit);
      }
    };
    objects.forEach((object, index) => {
      mesh.setMatrixAt(index, placement(object, heightAt));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return {
    group,
    piece(name) {
      const mesh = new THREE.Mesh(shapeOf(name), material);
      mesh.customDepthMaterial = shade;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    },
  };
}

/** Whether a ray met something, or went by where a leaf is not drawn. */
export function isSolid(
  { face, uv }: Pick<THREE.Intersection, 'face' | 'uv'>,
  geometry: THREE.BufferGeometry,
  pictures: THREE.DataArrayTexture,
): boolean {
  const layer = face ? geometry.getAttribute('_matter').getX(face.a) : -1;
  const matter = MATTERS[layer];
  if (!uv || !matter || !CUT_OUT.includes(matter)) return true;
  const { data, width } = pictures.image;
  const at = (value: number) => Math.floor(THREE.MathUtils.euclideanModulo(value, 1) * width);
  const alpha = data?.[((layer * width + at(uv.y)) * width + at(uv.x)) * 4 + 3] ?? 255;
  return alpha / 255 >= SOLID;
}

/**
 * The side of a building that is towards whoever looks, up to its `top`: a click that lands on the far end
 * of a well would send people around it.
 */
export function nearSide(
  ray: THREE.Ray,
  { x, y, size }: Pick<MapObject, 'x' | 'y' | 'size'>,
  top: number,
  met: THREE.Vector3,
): THREE.Vector3 {
  const area = new THREE.Box3(
    new THREE.Vector3(x - 0.49, Number.NEGATIVE_INFINITY, y - 0.49),
    new THREE.Vector3(x + size[0] - 0.51, top, y + size[1] - 0.51),
  );
  // Whoever clicks on the eaves is already on this side.
  return ray.intersectBox(area, new THREE.Vector3()) ?? met;
}

/** Reads the colour of each point from the picture of what that corner of the mesh is made of. */
function takePictures(shader: THREE.WebGLProgramParametersWithUniforms, pictures: THREE.Texture): void {
  shader.uniforms.pictures = { value: pictures };
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute float _matter;
      flat varying float vMatter;
      varying vec2 vLie;`,
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vMatter = _matter;
      vLie = uv;`,
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <common>',
    `#include <common>
    uniform sampler2DArray pictures;
    flat varying float vMatter;
    varying vec2 vLie;`,
  );
}

function sceneryMaterial(pictures: THREE.Texture): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    takePictures(shader, pictures);
    const isLeaf = CUT_OUT.map((matter) => `vMatter == ${MATTERS.indexOf(matter).toFixed(1)}`).join(' || ');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `vec4 matter = texture(pictures, vec3(vLie, vMatter));
        if (matter.a < ${SOLID.toFixed(2)}) discard;
        diffuseColor.rgb *= matter.rgb;`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
        // Leaves take the light of the whole crown, whichever side of them is seen.
        if (${isLeaf}) normal = normalize(vNormal);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `if (vMatter == ${MATTERS.indexOf('glass').toFixed(1)}) totalEmissiveRadiance += matter.rgb * vec3(0.75, 0.6, 0.35);`,
      );
  };
  return material;
}

/** For the shadows, which have the holes between the leaves. */
function shadeMaterial(pictures: THREE.Texture): THREE.Material {
  const material = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    takePictures(shader, pictures);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `if (texture(pictures, vec3(vLie, vMatter)).a < ${SOLID.toFixed(2)}) discard;`,
    );
  };
  return material;
}

export function placement(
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
