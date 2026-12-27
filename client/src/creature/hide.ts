/**
 * What skin is like up close: eight kinds of hide, each a square that repeats,
 * kept together in one texture. Red and green are how the surface slopes, blue
 * is how high it stands, and alpha is a number of each scale's (or bead's, or
 * plate's) own, so neighbours can differ a little in colour and shine.
 *
 * They are drawn once, on a small canvas of their own, and read back, so any
 * page and any renderer can use them.
 */
import * as THREE from 'three';

/** The kinds, in the order they lie in the texture. */
export const HIDES = ['scales', 'leather', 'beads', 'plates', 'pores', 'fibre', 'chitin', 'warts'] as const;
export type Hide = (typeof HIDES)[number];
const SIZE = 512;
/** The steepest slope the texture holds, in height per width of the square. */
export const HIDE_SLOPE = 24;

const FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform int uKind;
out vec4 outColor;
float hash(vec2 p, float k) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + k * 0.137); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// noise that repeats every n cells
float noise(vec2 p, float n, float k) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define H(a, b) hash(mod(i + vec2(a, b), n), k)
  return mix(mix(H(0, 0), H(1, 0), f.x), mix(H(0, 1), H(1, 1), f.x), f.y);
}
float cloud(vec2 u, float n, float k) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(u * n, n, k + float(i)); n *= 2.0; a *= 0.5; } return s / 0.97; }
// a scatter of points, one a cell: x how far to the nearest, y how far to the border with the next, z the nearest one's own number
vec3 cells(vec2 p, vec2 n, float k, float loose) {
  vec2 i = floor(p), f = fract(p), best = vec2(0.0), who = vec2(0.0); float near = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), c = mod(i + g, n), o = g + 0.5 + loose * (vec2(hash(c, k), hash(c, k + 7.0)) - 0.5) - f;
    float d = dot(o, o); if (d < near) { near = d; best = o; who = c; }
  }
  float edge = 9.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 g = vec2(x, y), c = mod(i + g, n), o = g + 0.5 + loose * (vec2(hash(c, k), hash(c, k + 7.0)) - 0.5) - f, w = o - best;
    if (dot(w, w) > 1e-5) edge = min(edge, dot(0.5 * (best + o), normalize(w)));
  }
  return vec3(sqrt(near), edge, hash(who, k + 3.0));
}
// height, and the piece's own number
vec2 kind(vec2 u) {
  u = fract(u);
  if (uKind == 0) {
    // scales that lap over each other toward +x, like a snake's or a pangolin's: the one on top wins
    float n = 14.0; vec2 p = u * vec2(n, n); float top = 0.0, own = 0.5;
    p += 0.12 * (vec2(noise(u * 7.0, 7.0, 1.0), noise(u * 7.0, 7.0, 2.0)) - 0.5);
    for (int y = -2; y <= 2; y++) for (int x = -3; x <= 1; x++) {
      vec2 g = floor(p) + vec2(x, y); float odd = mod(g.y, 2.0);
      vec2 c = vec2(g.x + 0.5 * odd, g.y + 0.5), o = p - c, id = mod(vec2(g.x, g.y), n);
      float r = hash(id, 5.0), t = o.x / 1.55, w = abs(o.y) / (0.72 + 0.05 * r);
      if (t < 0.0 || t > 1.0) continue;
      float side = 1.0 - pow(w, 2.4) - pow(t, 4.0);
      if (side <= 0.0) continue;
      // rises toward its free edge, with a keel down the middle and fine lines of growth
      float h = 0.16 + 0.62 * t * (0.92 + 0.16 * r) + 0.16 * min(1.0, side * 5.0) + 0.07 * exp(-w * w * 40.0) + 0.012 * sin((t + 0.15 * w * w) * 60.0);
      if (h > top) { top = h; own = r; }
    }
    return vec2(top, own);
  }
  if (uKind == 1) {
    // leather: a net of creases at three sizes, pulled long one way, with folds under it
    vec2 q = u + 0.035 * (vec2(cloud(u, 4.0, 11.0), cloud(u, 4.0, 17.0)) - 0.5);
    vec3 a = cells(q * vec2(9.0, 15.0), vec2(9.0, 15.0), 1.0, 0.95), b = cells(q * vec2(22.0, 30.0), vec2(22.0, 30.0), 2.0, 0.95), c = cells(q * vec2(58.0), vec2(58.0), 3.0, 0.9);
    float h = 0.45 * smoothstep(0.0, 0.2, a.y) + 0.28 * smoothstep(0.0, 0.24, b.y) + 0.1 * smoothstep(0.0, 0.3, c.y) + 0.22 * cloud(u, 5.0, 23.0);
    return vec2(h, 0.5 * a.z + 0.5 * b.z);
  }
  if (uKind == 2) {
    // beads: a gecko's skin, large ones in a crowd of small ones
    vec2 q = u + 0.02 * (vec2(cloud(u, 5.0, 31.0), cloud(u, 5.0, 37.0)) - 0.5);
    vec3 a = cells(q * 26.0, vec2(26.0), 4.0, 0.7), b = cells(q * 9.0, vec2(9.0), 5.0, 0.8);
    float small = 0.55 * sqrt(clamp(a.y * 2.4, 0.0, 1.0)), big = sqrt(clamp(1.0 - pow(b.x / (0.16 + 0.17 * b.z), 2.0), 0.0, 1.0));
    return vec2(max(small, 0.98 * big * step(0.35, b.z) + 0.02), big > 0.0 && b.z > 0.35 ? b.z : a.z);
  }
  if (uKind == 3) {
    // plates: a crocodile's or a tortoise's, with rings of growth and worn faces
    vec2 q = u + 0.03 * (vec2(cloud(u, 5.0, 41.0), cloud(u, 5.0, 43.0)) - 0.5);
    vec3 a = cells(q * 6.0, vec2(6.0), 6.0, 0.6);
    float up = smoothstep(0.015, 0.11, a.y), rings = 0.5 + 0.5 * sin(a.y * 95.0 + 4.0 * cloud(u, 8.0, 47.0));
    return vec2(up * (0.62 + 0.18 * smoothstep(0.0, 0.42, a.y) + 0.035 * rings + 0.05 * a.z) + 0.13 * cloud(u, 16.0, 53.0), a.z);
  }
  if (uKind == 4) {
    // pores: soft skin, close to
    vec2 q = u + 0.012 * (vec2(cloud(u, 9.0, 61.0), cloud(u, 9.0, 67.0)) - 0.5);
    vec3 a = cells(q * 34.0, vec2(34.0), 8.0, 0.95), b = cells(q * 64.0, vec2(64.0), 9.0, 0.95);
    float pit = exp(-a.x * a.x * 70.0) * step(0.45, a.z);
    return vec2(0.5 + 0.2 * smoothstep(0.0, 0.3, a.y) + 0.1 * smoothstep(0.0, 0.3, b.y) - 0.35 * pit + 0.25 * (cloud(u, 8.0, 71.0) - 0.5), b.z);
  }
  if (uKind == 5) {
    // fibre: strands laid along +x, matted
    vec2 q = u; q.y += 0.018 * sin(u.x * 6.283 * 2.0 + 5.0 * noise(u * 4.0, 4.0, 3.0));
    float a = noise(q * vec2(6.0, 96.0), 96.0, 12.0), h = 0.0;
    { vec2 i = floor(q * vec2(5.0, 60.0)); }
    float s1 = noise(vec2(q.x * 8.0, q.y * 64.0), 64.0, 13.0), s2 = noise(vec2(q.x * 16.0, q.y * 128.0), 128.0, 14.0);
    h = 0.5 * s1 + 0.35 * s2 + 0.15 * a;
    return vec2(h, s1);
  }
  if (uKind == 6) {
    // chitin: hard and smooth, with pits and a fine net
    vec3 a = cells(u * 12.0, vec2(12.0), 15.0, 0.95), b = cells(u * 72.0, vec2(72.0), 16.0, 0.35);
    float pit = exp(-a.x * a.x * 45.0) * step(0.55, a.z);
    return vec2(0.62 + 0.18 * (cloud(u, 5.0, 81.0) - 0.5) - 0.3 * pit + 0.05 * smoothstep(0.0, 0.2, b.y), b.z);
  }
  // warts: a toad's back
  vec3 a = cells(u * 8.0, vec2(8.0), 18.0, 0.9), b = cells(u * 21.0, vec2(21.0), 19.0, 0.9), c = cells(u * 60.0, vec2(60.0), 20.0, 0.9);
  float big = pow(clamp(1.0 - a.x / (0.2 + 0.24 * a.z), 0.0, 1.0), 0.7) * step(0.3, a.z), mid = pow(clamp(1.0 - b.x / 0.38, 0.0, 1.0), 0.8);
  return vec2(0.12 + 0.55 * big + 0.24 * mid + 0.1 * smoothstep(0.0, 0.3, c.y) + 0.12 * (cloud(u, 4.0, 91.0) - 0.5), a.z);
}
void main() {
  vec2 u = gl_FragCoord.xy / ${SIZE.toFixed(1)}; float e = 0.75 / ${SIZE.toFixed(1)};
  vec2 k = kind(u);
  vec2 slope = vec2(kind(u + vec2(e, 0)).x - kind(u - vec2(e, 0)).x, kind(u + vec2(0, e)).x - kind(u - vec2(0, e)).x) / (2.0 * e);
  outColor = vec4(clamp(slope / ${(2 * HIDE_SLOPE).toFixed(1)} + 0.5, 0.0, 1.0), clamp(k.x, 0.0, 1.0), k.y);
}`;

function draw(): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(SIZE * SIZE * 4 * HIDES.length);
  for (let i = 0; i < all.length; i += 4) { all[i] = all[i + 1] = all[i + 2] = all[i + 3] = 128; } // (flat, if it can't be drawn)
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, antialias: false });
    if (!gl) return all;
    const program = gl.createProgram()!;
    for (const [type, code] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.viewport(0, 0, SIZE, SIZE);
    HIDES.forEach((_, i) => {
      gl.uniform1i(gl.getUniformLocation(program, 'uKind'), i);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(all.buffer, i * SIZE * SIZE * 4, SIZE * SIZE * 4));
    });
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (e) {
    console.warn('[continuum] skins stay smooth, their relief could not be drawn:', e);
  }
  return all;
}

let made: THREE.DataArrayTexture | undefined;
export function hideTexture(): THREE.DataArrayTexture {
  if (made) return made;
  made = new THREE.DataArrayTexture(draw(), SIZE, SIZE, HIDES.length);
  made.format = THREE.RGBAFormat;
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.magFilter = THREE.LinearFilter;
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = 4;
  made.needsUpdate = true;
  return made;
}
