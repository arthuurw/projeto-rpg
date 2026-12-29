import * as THREE from 'three';

/** Late afternoon, for good: the sun is low over the sea, in the west, and everything throws a long shadow. */
const SUN = { color: 0xffc288, light: 3.4, west: 0.8, south: 0.42, height: 0.62 };
/** What the shade gets: the blue of the sky from above, and the warmth of the ground from below. */
const SKYLIGHT = { sky: 0xa9bce6, ground: 0x6b5140, light: 2.3 };
/** The haze over the land, which the far end of the world melts into, and the sky behind it. */
const HAZE = { color: 0xd9ab86, from: 30, to: 66 };
/** How much light the picture is exposed to, once the tones are brought together. */
const EXPOSURE = 1.18;

const SHADOW_PIXELS = 4096;

export interface Atmosphere {
  sun: THREE.DirectionalLight;
  sky: THREE.HemisphereLight;
  haze: THREE.Fog;
}

/** Light and air for a square world of `size` tiles. */
export function createAtmosphere(size: number): Atmosphere {
  const sun = new THREE.DirectionalLight(SUN.color, SUN.light);
  const middle = new THREE.Vector3(size / 2, 0, size / 2);
  const from = new THREE.Vector3(-SUN.west, SUN.height, SUN.south).normalize();
  // Far enough for its camera to see the whole world, corners included.
  const reach = (size * Math.SQRT2) / 2 + 2;
  sun.position.copy(middle).addScaledVector(from, reach + 20);
  sun.target.position.copy(middle);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_PIXELS, SHADOW_PIXELS);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.12;
  Object.assign(sun.shadow.camera, {
    left: -reach,
    right: reach,
    // The ground is seen at a slant, so it takes less of the picture up than across; the rest is for roofs.
    top: reach * from.y + 12,
    bottom: -reach * from.y - 12,
    near: 1,
    far: reach * 2 + 40,
  });
  const sky = new THREE.HemisphereLight(SKYLIGHT.sky, SKYLIGHT.ground, SKYLIGHT.light);
  return { sun, sky, haze: new THREE.Fog(HAZE.color, HAZE.from, HAZE.to) };
}

/**
 * Tones are brought together as each point is painted, and never over the whole picture again (D11). What does
 * not move is all that throws a shadow, so shadows are drawn once instead of every frame.
 */
export function prepare(renderer: THREE.WebGLRenderer): void {
  bringTonesTogether(renderer);
  cheapenShadows();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
}

/** Where the library compares the point with its shadow: five places around it, turned by chance. */
const FIVE_LOOKS =
  /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0,[\s\S]*?\) \* 0\.2;/;
/** The corners of a small square around the point, always the same, so that nothing is left to work out. */
const FOUR_LOOKS = `vec2 half_ = 0.8 / shadowMapSize;
vec2 across = vec2( half_.x, -half_.y );
shadow = 0.25 * (
	texture( shadowMap, vec3( shadowCoord.xy + half_, shadowCoord.z ) ) +
	texture( shadowMap, vec3( shadowCoord.xy - half_, shadowCoord.z ) ) +
	texture( shadowMap, vec3( shadowCoord.xy + across, shadowCoord.z ) ) +
	texture( shadowMap, vec3( shadowCoord.xy - across, shadowCoord.z ) )
);`;

/**
 * The same soft edge for less, on every point of the ground and of the scenery: without a graphics card,
 * finding the places to look at costs as much as looking. A single look is cheaper still, but hardens the
 * edge and streaks the leaves.
 */
export function cheapenShadows(): void {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(FIVE_LOOKS, FOUR_LOOKS);
}

/** Also for whoever draws a person outside the world, who has to look the same in it. */
export function bringTonesTogether(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
}
