/**
 * The ground as the graphics card can read it: one texel for each corner of
 * the land's mesh, holding its height, how dry and how volcanic it is, and how
 * steep. What grows or lies on the land stands on it by reading this, so
 * nothing has to be placed from the page.
 */
import * as THREE from 'three';

export const land = {
  uLand: { value: null as THREE.DataTexture | null },
  /** Half the width of the land, and the mesh's cells across it. */
  uLandSize: { value: new THREE.Vector2(1, 1) },
};

export function setLand(extent: number, cells: number, height: Float32Array, dry: Float32Array, fire: Float32Array) {
  const W = cells + 1, data = new Float32Array(W * W * 4), cell = (extent * 2) / cells;
  const at = (i: number, j: number) => height[Math.min(cells, Math.max(0, j)) * W + Math.min(cells, Math.max(0, i))]!;
  for (let j = 0, k = 0; j < W; j++) for (let i = 0; i < W; i++, k++) {
    const slope = Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / (2 * cell);
    data.set([height[k]!, dry[k]!, fire[k]!, slope], k * 4);
  }
  land.uLand.value?.dispose();
  land.uLand.value = new THREE.DataTexture(data, W, W, THREE.RGBAFormat, THREE.FloatType);
  land.uLand.value.needsUpdate = true;
  land.uLandSize.value.set(extent, cells);
}

export const LAND_GLSL = /* glsl */ `
  uniform highp sampler2D uLand;
  uniform vec2 uLandSize;
  // height, dryness, fire and steepness at (x, z): exactly the surface of the mesh, triangle by triangle
  vec4 landAt(vec2 p) {
    vec2 g = clamp((p / (uLandSize.x * 2.0) + 0.5) * uLandSize.y, vec2(0.0), vec2(uLandSize.y - 0.001));
    ivec2 i = ivec2(g);
    vec2 f = fract(g);
    vec4 b = texelFetch(uLand, i + ivec2(1, 0), 0), d = texelFetch(uLand, i + ivec2(0, 1), 0);
    if (f.x + f.y < 1.0) { vec4 a = texelFetch(uLand, i, 0); return a + (b - a) * f.x + (d - a) * f.y; }
    vec4 e = texelFetch(uLand, i + ivec2(1, 1), 0);
    return e + (d - e) * (1.0 - f.x) + (b - e) * (1.0 - f.y);
  }
`;
