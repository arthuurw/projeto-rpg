import * as THREE from 'three';

/** Pictures of the same size, one below the other in a file, as the layers of a texture that repeats. */
export async function loadLayers(url: string, size: number, count: number): Promise<THREE.DataArrayTexture> {
  const image = await new THREE.ImageLoader().loadAsync(url);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size * count;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no 2d context');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let layer = 0; layer < count; layer++)
    fillHoles(data.subarray(layer * size * size * 4, (layer + 1) * size * size * 4));
  const textures = new THREE.DataArrayTexture(new Uint8Array(data.buffer), size, size, count);
  textures.colorSpace = THREE.SRGBColorSpace;
  textures.wrapS = THREE.RepeatWrapping;
  textures.wrapT = THREE.RepeatWrapping;
  textures.magFilter = THREE.LinearFilter;
  textures.minFilter = THREE.LinearMipmapLinearFilter;
  textures.generateMipmaps = true;
  textures.needsUpdate = true;
  return textures;
}

/** Where one sees through, the colour is lost and comes out black, and it would show around every leaf. */
export function fillHoles(pixels: Uint8ClampedArray): void {
  const sum = [0, 0, 0];
  let solid = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if ((pixels[i + 3] as number) < 250) continue;
    solid++;
    for (let c = 0; c < 3; c++) sum[c] = (sum[c] as number) + (pixels[i + c] as number);
  }
  if (solid === 0 || solid * 4 === pixels.length) return;
  const mean = sum.map((value) => value / solid);
  for (let i = 0; i < pixels.length; i += 4)
    if ((pixels[i + 3] as number) < 250) for (let c = 0; c < 3; c++) pixels[i + c] = mean[c] as number;
}
