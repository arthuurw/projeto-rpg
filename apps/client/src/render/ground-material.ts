import type { WorldMap } from '@rpg/content';
import * as THREE from 'three';
import groundUrl from '../assets/textures/ground.webp?url';
import { DEPTH_FROM_BYTE, depthByte, TEXTURE_SIZE, TEXTURES, texturesByTile } from './ground.ts';

/** How many tiles a texture covers before it repeats. */
const TILES_PER_TEXTURE = 4;

/** Every ground texture, one per layer, in the order of `TEXTURES`. */
export async function loadGroundTextures(): Promise<THREE.DataArrayTexture> {
  const image = await new THREE.ImageLoader().loadAsync(groundUrl);
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE * TEXTURES.length;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no 2d context');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const textures = new THREE.DataArrayTexture(
    new Uint8Array(data.buffer),
    TEXTURE_SIZE,
    TEXTURE_SIZE,
    TEXTURES.length,
  );
  textures.colorSpace = THREE.SRGBColorSpace;
  textures.wrapS = THREE.RepeatWrapping;
  textures.wrapT = THREE.RepeatWrapping;
  textures.magFilter = THREE.LinearFilter;
  textures.minFilter = THREE.LinearMipmapLinearFilter;
  textures.generateMipmaps = true;
  textures.needsUpdate = true;
  return textures;
}

/** Blends, at each point, the textures of the four tiles around it. */
export function groundMaterial(map: WorldMap, textures: THREE.DataArrayTexture): THREE.Material {
  const kinds = new THREE.DataTexture(texturesByTile(map), map.size, map.size, THREE.RedFormat);
  kinds.needsUpdate = true;
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { textures: { value: textures }, kinds: { value: kinds } });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float shade;
        varying float vShade;
        varying vec2 vTile;
        varying vec2 vLie;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vShade = shade;
        vTile = position.xz;
        vLie = uv / ${TILES_PER_TEXTURE.toFixed(1)};`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2DArray textures;
        uniform sampler2D kinds;
        varying float vShade;
        varying vec2 vTile;
        varying vec2 vLie;
        float kindAt(vec2 tile) {
          return floor(texelFetch(kinds, ivec2(clamp(tile, 0.0, ${(map.size - 1).toFixed(1)})), 0).r * 255.0 + 0.5);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `// The border wanders, or it would show the squares of the map.
        vec2 at = vTile + 0.16 * vec2(
          sin(vTile.y * 4.3 + sin(vTile.x * 2.1) * 1.7),
          sin(vTile.x * 4.7 + sin(vTile.y * 1.9) * 1.7)
        );
        vec2 first = floor(at);
        vec2 part = at - first;
        vec4 kind = vec4(
          kindAt(first), kindAt(first + vec2(1.0, 0.0)), kindAt(first + vec2(0.0, 1.0)), kindAt(first + 1.0)
        );
        vec3 ground = texture(textures, vec3(vLie, kind.x)).rgb;
        if (any(notEqual(kind.yzw, kind.xxx))) {
          vec4 share = vec4((1.0 - part.x) * (1.0 - part.y), part.x * (1.0 - part.y), (1.0 - part.x) * part.y, part.x * part.y);
          vec3 total = vec3(0.0);
          float sum = 0.0;
          for (int i = 0; i < 4; i++) {
            vec3 one = i == 0 ? ground : texture(textures, vec3(vLie, kind[i])).rgb;
            // What is lit stands out of what is in the shade, as blades of grass do out of the sand.
            float weight = share[i] * share[i] * (0.15 + dot(one, vec3(0.333)));
            total += one * weight;
            sum += weight;
          }
          ground = total / sum;
        }
        diffuseColor.rgb *= ground * vShade;`,
      );
  };
  return material;
}

/** Boards run along the pier, each with its own stretch of wood. */
export function plankMaterial(textures: THREE.DataArrayTexture): THREE.Material {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.textures = { value: textures };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLie;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 lie = position + instanceMatrix[3].xyz;
        vLie = vec2(lie.z, lie.x + lie.y) / ${(TILES_PER_TEXTURE / 2).toFixed(1)};`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2DArray textures;\nvarying vec2 vLie;')
      .replace(
        '#include <map_fragment>',
        `diffuseColor.rgb *= texture(textures, vec3(vLie, ${TEXTURES.indexOf('plank').toFixed(1)})).rgb;`,
      );
  };
  return material;
}

/** Rolls with the seconds that went by, pale and foamy where it is shallow. It mirrors nothing. */
export function waterMaterial(size: number, heights: Float32Array, seconds: { value: number }) {
  const depths = new THREE.DataTexture(
    Uint8Array.from(heights, depthByte),
    size * 2 + 1,
    size * 2 + 1,
    THREE.RedFormat,
  );
  depths.minFilter = THREE.LinearFilter;
  depths.magFilter = THREE.LinearFilter;
  depths.unpackAlignment = 1;
  depths.needsUpdate = true;
  const material = new THREE.MeshLambertMaterial({ transparent: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { depths: { value: depths }, seconds });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSea;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSea = (modelMatrix * vec4(position, 1.0)).xz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D depths;
        uniform float seconds;
        varying vec2 vSea;
        /** Slope of the waves, east and south, and how high the water is. */
        vec3 wavesAt(vec2 at) {
          vec3 sum = vec3(0.0);
          vec2 bent = at + 0.6 * vec2(sin(at.y * 0.7 + seconds * 0.3), sin(at.x * 0.6 - seconds * 0.25));
          for (int i = 0; i < 4; i++) {
            float turn = 0.5 + float(i) * 1.9;
            vec2 way = vec2(cos(turn), sin(turn)) * (1.1 + float(i) * 0.9);
            float phase = dot(bent, way) + seconds * (0.9 + float(i) * 0.35);
            float high = 1.0 / (1.0 + float(i));
            sum += vec3(way * cos(phase) * high * 0.5, sin(phase) * high);
          }
          return sum;
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 waves = wavesAt(vSea);
        // There are two texels for each tile, and the first is on the corner of the map.
        float texel = texture2D(depths, (vSea * 2.0 + 1.5) / ${(size * 2 + 1).toFixed(1)}).r;
        float depth = ${DEPTH_FROM_BYTE};
        vec2 outside = max(-0.5 - vSea, vSea - ${(size - 0.5).toFixed(1)});
        depth = mix(depth, 1.0, smoothstep(0.0, 2.0, max(outside.x, outside.y)));
        float crest = smoothstep(0.75, 1.7, waves.z);
        vec3 sea = mix(vec3(0.19, 0.50, 0.50), vec3(0.018, 0.105, 0.17), smoothstep(0.05, 0.95, depth));
        sea = mix(sea, sea * 1.7 + 0.03, crest * 0.7);
        // The margin is torn, and comes and goes with the waves; past it one sees the ground.
        float torn = sin(vSea.x * 5.3 + sin(vSea.y * 3.1) * 1.6) * sin(vSea.y * 4.9 + sin(vSea.x * 2.7) * 1.6)
          + 0.5 * sin(vSea.x * 11.7 + vSea.y * 3.9) * sin(vSea.y * 12.3 - vSea.x * 4.1);
        float lap = depth + 0.02 * sin(seconds * 1.1 + vSea.x * 0.7 + vSea.y * 0.5) + torn * 0.045;
        float foam = 0.75 * smoothstep(0.05, 0.08, lap) * (1.0 - smoothstep(0.08, 0.15, lap));
        foam += 0.2 * smoothstep(0.2, 0.23, lap) * (1.0 - smoothstep(0.23, 0.28, lap));
        diffuseColor.rgb = mix(sea, vec3(0.75, 0.82, 0.80), foam);
        diffuseColor.a = mix(mix(0.42, 0.94, smoothstep(0.0, 0.7, depth)), 0.85, foam) * smoothstep(0.03, 0.08, lap);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        'normal = normalize((viewMatrix * vec4(-waves.x * 0.22, 1.0, -waves.y * 0.22, 0.0)).xyz);',
      );
  };
  return material;
}
