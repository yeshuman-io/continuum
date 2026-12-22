/**
 * Smooth noise in space, worked out once and kept on the graphics card with its
 * slope: rgb is how it changes along x, y and z, and a is its value, 0..1. One
 * read gives both, where working out a bumpy surface in the shader would take
 * dozens of them for every pixel of land.
 */
import * as THREE from 'three';

/** Texels a side, and cells of noise across them (it repeats after that many). */
const SIZE = 64, CELLS = 16;
/** The steepest slope the texture can hold, in value per cell. */
const STEEPEST = 1.6;

export const NOISE3_GLSL = /* glsl */ `
  uniform mediump sampler3D uNoise3;
  // the slope along x, y, z (per unit of p) and, in w, the value 0..1
  vec4 noise3(vec3 p) {
    vec4 n = texture(uNoise3, p / ${CELLS.toFixed(1)});
    return vec4((n.xyz * 2.0 - 1.0) * ${STEEPEST.toFixed(1)}, n.w);
  }
`;

let made: THREE.Data3DTexture | undefined;
export function noise3Texture(): THREE.Data3DTexture {
  if (made) return made;
  // values at the corners of the cells
  let seed = 20261222;
  const corners = new Float32Array(CELLS ** 3).map(() => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
  const at = (x: number, y: number, z: number) => corners[((z % CELLS) * CELLS + (y % CELLS)) * CELLS + (x % CELLS)]!;
  const data = new Uint8Array(SIZE ** 3 * 4), step = CELLS / SIZE;
  const slope = (d: number) => Math.round(255 * Math.min(1, Math.max(0, d / STEEPEST / 2 + 0.5)));
  for (let k = 0, o = 0; k < SIZE; k++) for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++, o += 4) {
    // (texel centres)
    const px = (i + 0.5) * step, py = (j + 0.5) * step, pz = (k + 0.5) * step;
    const x = Math.floor(px), y = Math.floor(py), z = Math.floor(pz), fx = px - x, fy = py - y, fz = pz - z;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    const du = 6 * fx * (1 - fx), dv = 6 * fy * (1 - fy), dw = 6 * fz * (1 - fz);
    const a = at(x, y, z), b = at(x + 1, y, z), c = at(x, y + 1, z), d = at(x + 1, y + 1, z);
    const e = at(x, y, z + 1), f = at(x + 1, y, z + 1), g = at(x, y + 1, z + 1), h = at(x + 1, y + 1, z + 1);
    const lerp = (p: number, q: number, t: number) => p + (q - p) * t;
    const near = lerp(lerp(a, b, u), lerp(c, d, u), v), far = lerp(lerp(e, f, u), lerp(g, h, u), v);
    data[o] = slope(du * lerp(lerp(b - a, d - c, v), lerp(f - e, h - g, v), w));
    data[o + 1] = slope(dv * lerp(lerp(a, b, u) * -1 + lerp(c, d, u), lerp(e, f, u) * -1 + lerp(g, h, u), w));
    data[o + 2] = slope(dw * (far - near));
    data[o + 3] = Math.round(255 * lerp(near, far, w));
  }
  made = new THREE.Data3DTexture(data, SIZE, SIZE, SIZE);
  made.format = THREE.RGBAFormat;
  made.wrapS = made.wrapT = made.wrapR = THREE.RepeatWrapping;
  made.magFilter = THREE.LinearFilter;
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.needsUpdate = true;
  return made;
}
