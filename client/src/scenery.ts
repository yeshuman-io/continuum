/**
 * The look of the world: sky, sun, clouds, the land's surface and the water.
 *
 * Everything here is drawn from formulas, like the ground itself. The sky is
 * one function of direction (`SKY_GLSL`), used by the sky dome and again by
 * the water for its reflections, so the sea always mirrors the sky above it.
 *
 * The richer parts of it (clouds with body, rock on the land, the swell) have
 * strengths of their own, in look/look.ts: at 0 each draws what stood here
 * before it.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SEA_LEVEL, sunAt, surveyAt, VOLCANO } from '@sim';
import { setLand } from './look/land';
import { look, world } from './look/look';
import { NOISE3_GLSL, noise3Texture } from './look/noise';

/** The land is drawn this far from the centre: the whole continent and the islands off its coast. */
export const TERRAIN_EXTENT = 640;
/** The ground is measured once on a grid this many cells across; the land, its colours and the water's depth all come from it. */
const TERRAIN_CELLS = 800;
/** The land is drawn in this many pieces a side, so the parts out of view cost nothing. */
const TERRAIN_CHUNKS = 8;
/** The water shader knows the depth under it from a picture of the ground this many texels wide. */
const DEPTH_TEXELS = 1600;
/** Depths beyond this all look the same from above. */
const DEPTH_RANGE = 16;

/** What the fog fades into by day: the sky near the horizon, away from the sun. */
export const HAZE = new THREE.Color(0.62, 0.66, 0.74);
const NIGHT_HAZE = new THREE.Color(0.016, 0.028, 0.065);
const DUSK_HAZE = new THREE.Color(0.55, 0.4, 0.36);

/** The sky at one moment: where the light comes from and what colour everything is. */
export interface Sky {
  /** Toward whatever lights the world: the sun by day, the moon by night. */
  light: THREE.Vector3;
  /** Colour and strength of that light as it shows in the sky and on the water. */
  glow: THREE.Color;
  /** 0 at night, 1 in full day. */
  day: number;
  /** 0..1: how much of dawn or dusk is in the air. */
  warm: number;
  /** What distance fades into. */
  haze: THREE.Color;
  /** Colour and strength for the lamp that casts the shadows. */
  lamp: THREE.Color;
  lampStrength: number;
  /** Strength of the light from the whole sky. */
  ambient: number;
}

const smooth = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
const SUN_GLOW = new THREE.Color(1.0, 0.86, 0.62), MOON_GLOW = new THREE.Color(0.5, 0.62, 0.95);
const SUN_LAMP = new THREE.Color(0xffe2b8), LOW_SUN_LAMP = new THREE.Color(0xff9a58), MOON_LAMP = new THREE.Color(0x8fa8ff), EMBER_LAMP = new THREE.Color(1.0, 0.5, 0.24);

/**
 * The sky for a tick of the world, seen from latitude z. The sun rises in the
 * east (+x), stands in the north (-z) at noon and sets in the west, so from
 * the south shore the sea glints all day. At night a moon takes its place.
 */
export function skyAt(tick: number, z: number, out: Sky = { light: new THREE.Vector3(), glow: new THREE.Color(), day: 1, warm: 0, haze: new THREE.Color(), lamp: new THREE.Color(), lampStrength: 1, ambient: 1 }): Sky {
  const sun = sunAt(tick, z);
  const a = sun.day * Math.PI * 2;
  const up = sun.height > -0.12; // the sun lights the world; otherwise the moon does
  const lift = Math.min(0.8, Math.max(0.1, 0.8 * (up ? sun.height : -sun.height)));
  const flat = Math.sqrt(1 - lift * lift);
  const side = up ? 1 : -1;
  out.light.set(Math.sin(a) * flat * side, lift, Math.cos(a) * flat * side).normalize();
  out.day = smooth(-0.25, 0.3, sun.height);
  out.warm = 1 - smooth(0.05, 0.5, Math.abs(sun.height));
  const sunPower = smooth(-0.2, 0.15, sun.height), moonPower = 0.3 * smooth(0.12, 0.45, -sun.height);
  if (up) out.glow.copy(SUN_GLOW).multiplyScalar(sunPower);
  else out.glow.copy(MOON_GLOW).multiplyScalar(moonPower);
  out.haze.copy(NIGHT_HAZE).lerp(HAZE, out.day).lerp(DUSK_HAZE, out.warm * 0.45 * Math.min(1, out.day * 3));
  if (up) { out.lamp.copy(SUN_LAMP).lerp(LOW_SUN_LAMP, out.warm * 0.8); out.lampStrength = 2.7 * sunPower; }
  else { out.lamp.copy(MOON_LAMP); out.lampStrength = 2.2 * moonPower; }
  out.ambient = 0.5 + 1.1 * out.day;
  const art = look.light.value;
  if (art > 0) {
    // the sun of a nature film: it never climbs far, so everything is lit from the side and throws a shadow
    const low = up ? 0.05 + 0.55 * Math.max(0, sun.height) : 0.42, l = lift + (low - lift) * art, f = Math.sqrt(1 - l * l);
    out.light.set(Math.sin(a) * f * side, l, Math.cos(a) * f * side).normalize();
    out.lampStrength *= 1 + (up ? 0.35 : 1.0) * art;
    out.ambient *= 1 - 0.34 * art;
    // with the sun at the edge of the world, the whole sky is the lamp: slopes it misses are dim, never black
    out.ambient += 1.1 * art * out.warm * out.day;
    if (up) out.lamp.lerp(EMBER_LAMP, art * out.warm * 0.55);
    else out.glow.multiplyScalar(1 + 0.9 * art);
  }
  return out;
}

const survey = { h: 0, dry: 0, fire: 0 };
/** The ground as drawn: the real ground, with the furthest islands sinking away at the edge of what is drawn. */
function shownGround(x: number, z: number): typeof survey {
  surveyAt(x, z, survey);
  const fall = Math.min(1, Math.max(0, (Math.hypot(x, z) - (TERRAIN_EXTENT - 60)) / 60));
  survey.h -= fall * fall * (3 - 2 * fall) * 90;
  return survey;
}

const NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }
`;

/** What lights the sky, and the colours it goes between: from overhead down to the horizon. */
const AIR_GLSL = /* glsl */ `
  uniform vec3 uSun;   // toward the sun, or the moon at night
  uniform vec3 uGlow;  // its colour and strength
  uniform float uDay;  // 0 night .. 1 day
  uniform float uWarm; // dawn and dusk
  uniform float uTime;
  ${NOISE_GLSL}
  vec3 zenithColor() { return mix(vec3(0.003, 0.007, 0.028), vec3(0.07, 0.19, 0.46), uDay); }
  vec3 horizonColor(float toSun) {
    vec3 low = mix(vec3(0.016, 0.028, 0.065), vec3(0.62, 0.68, 0.78), uDay);
    vec3 ember = mix(vec3(1.0, 0.63, 0.36), vec3(1.0, 0.36, 0.16), uWarm) * (0.2 + 0.8 * uDay);
    vec3 horizon = mix(low, ember, pow(toSun, mix(3.0, 1.6, uWarm)) * max(uDay, uWarm * 0.8) * step(0.5, uDay + uWarm));
    // the whole rim of the sky warms at dawn and dusk
    return mix(horizon, ember, uWarm * 0.25 * min(1.0, uDay * 3.0));
  }
`;

/**
 * Clouds with body, each lit by how much cloud stands between it and the sun,
 * and the milky way behind them. They are painted onto a picture of the whole
 * sky a strip at a time (see `Heavens`), because working them out for every
 * pixel of every frame would cost more than all the rest of the world.
 */
const HEAVENS_GLSL = /* glsl */ `
  varying vec2 vUv;
  ${AIR_GLSL}
  float cloudAt(vec2 p) {
    vec2 w = vec2(fbm(p * 0.7 + 3.1), fbm(p * 0.7 + 9.7));
    return smoothstep(0.40, 0.80, fbm(p + 1.5 * w) + 0.24 * (fbm(p * 4.3 + w * 2.0) - 0.5));
  }
  void main() {
    // the picture is a disc: overhead in the middle, the horizon at the rim, every direction given the same room
    vec2 q = vUv * 2.0 - 1.0;
    float rr = min(dot(q, q), 1.0);
    vec3 d = vec3(q.x * sqrt(2.0 - rr), 1.0 - rr, q.y * sqrt(2.0 - rr));
    float toSun = max(dot(d, uSun), 0.0);
    vec2 p = d.xz / (d.y + 0.16) * 0.95 + vec2(uTime * 0.004, uTime * 0.0015);
    vec2 s = normalize(uSun.xz + 1e-4) * (0.10 + 0.25 * (1.0 - uSun.y));
    float c = cloudAt(p), over = 0.0;
    if (c > 0.0) over = cloudAt(p + s * 0.35) + cloudAt(p + s * 0.9) + cloudAt(p + s * 1.8);
    float light = exp(-over * 0.85);
    float silver = pow(toSun, 7.0) * exp(-c * 2.2);
    vec3 shaded = mix(zenithColor() * 0.9 + vec3(0.05, 0.045, 0.07) * uDay, horizonColor(toSun), 0.34);
    vec3 lit = mix(vec3(0.95, 0.91, 0.87), vec3(1.7, 0.50, 0.20), uWarm) * uDay + uGlow * 0.12 * (1.0 - uDay);
    vec3 cloud = shaded + lit * light * (0.35 + 0.65 * pow(toSun, 1.5)) + uGlow * vec3(1.0, 0.72, 0.5) * silver * 2.2;
    float a = c * smoothstep(0.01, 0.14, d.y) * 0.96;
    vec3 behind = vec3(0.0);
    if (uDay < 0.7) {
      // the milky way: a band of dust and faint light across the night
      float band = dot(d, normalize(vec3(0.55, 0.42, 0.72))), dust = fbm(d.xz * 5.0 + d.y * 3.0);
      float river = exp(-band * band * 16.0) * (0.35 + 0.9 * dust) * (1.0 - 0.8 * smoothstep(0.3, 0.75, fbm(d.zx * 9.0 + 4.0) * exp(-band * band * 60.0) * 1.3));
      behind = (1.0 - uDay / 0.7) * smoothstep(0.0, 0.3, d.y) * river * mix(vec3(0.05, 0.07, 0.16), vec3(0.17, 0.11, 0.15), dust);
    }
    gl_FragColor = vec4(cloud * a + behind * (1.0 - a), a);
  }
`;

/** The sky as a function of direction: gradient, sun and its glow, drifting clouds. Linear colour. */
const SKY_GLSL = /* glsl */ `
  ${AIR_GLSL}
  uniform float uSky;          // 0 flat clouds .. 1 clouds with body
  uniform sampler2D uHeavens;  // those, painted ahead of time
  vec3 skyColor(vec3 d, float clouds) {
    float h = max(d.y, 0.0);
    float toSun = max(dot(d, uSun), 0.0);
    vec3 col = mix(horizonColor(toSun), zenithColor(), pow(h, 0.42));
    col += uGlow * vec3(1.0, 0.64, 0.36) * pow(toSun, 10.0) * 0.45;
    col += uGlow * vec3(1.0, 0.93, 0.89) * pow(toSun, 220.0) * 1.2;
    col += uGlow * vec3(1.0, 1.07, 1.2) * smoothstep(0.99955, 0.9998, toSun) * 9.0;
    // stars come out as the day goes
    if (uDay < 0.6 && d.y > 0.0) {
      vec2 g = d.xz / (d.y + 0.35) * 140.0;
      vec2 cell = floor(g);
      float pick = hash21(cell);
      float r = length(fract(g) - 0.5 - 0.3 * (vec2(hash21(cell + 7.1), hash21(cell + 3.7)) - 0.5));
      float star = step(0.965, pick) * smoothstep(0.16, 0.0, r) * (0.5 + 0.5 * sin(uTime * (1.0 + 3.0 * pick) + pick * 40.0));
      col += vec3(0.85, 0.9, 1.0) * star * (1.0 - uDay / 0.6) * smoothstep(0.02, 0.25, d.y) * 1.6;
    }
    if (uSky > 0.0 && clouds > 0.0) {
      vec4 heavens = texture2D(uHeavens, d.xz / sqrt(1.0 + h) * 0.5 + 0.5);
      col = mix(col, col * (1.0 - heavens.a) + heavens.rgb, uSky * clouds);
    }
    if (uSky < 1.0 && clouds > 0.0 && d.y > 0.015) {
      vec2 p = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
      float c = smoothstep(0.5, 0.82, fbm(p) + 0.18 * fbm(p * 3.1));
      vec3 lit = mix(vec3(0.84, 0.82, 0.86), mix(vec3(1.0, 0.74, 0.5), vec3(1.0, 0.5, 0.3), uWarm), pow(toSun, 2.0));
      lit = lit * (0.06 + 0.94 * uDay) + uGlow * 0.12 * pow(toSun, 4.0) * (1.0 - uDay);
      col = mix(col, lit, (1.0 - uSky) * c * clouds * smoothstep(0.015, 0.16, d.y) * 0.85);
    }
    return col;
  }
`;

/** The picture of the clouds, painted a strip a frame: a cloud takes far longer to change than the picture takes to go round. */
class Heavens {
  private static readonly SIZE = 1024;
  private static readonly STRIPS = 16;
  private readonly target = new THREE.WebGLRenderTarget(Heavens.SIZE, Heavens.SIZE, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly quad: FullScreenQuad;
  private strip = 0;
  private painted = false;
  /** The light it was last painted in. */
  private readonly lit = new THREE.Vector3();
  private day = 0;
  get texture() { return this.target.texture; }

  constructor(uniforms: Record<string, THREE.IUniform>) {
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms, depthTest: false, depthWrite: false, fragmentShader: HEAVENS_GLSL,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    }));
  }

  paint(renderer: THREE.WebGLRenderer) {
    if (look.sky.value <= 0) { this.painted = false; return; }
    const S = Heavens.SIZE, high = S / Heavens.STRIPS, t = this.target;
    // the first time, and when the hour has jumped, all of it
    if (this.lit.dot(world.sun.value) < 0.9995 || Math.abs(this.day - world.day.value) > 0.02) this.painted = false;
    if (!this.painted || this.strip === 0) { this.lit.copy(world.sun.value); this.day = world.day.value; }
    t.scissorTest = this.painted;
    if (this.painted) t.scissor.set(0, this.strip * high, S, high);
    this.strip = (this.strip + 1) % Heavens.STRIPS;
    this.painted = true;
    renderer.setRenderTarget(t);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
  }
}

/** The shape of the sea when it has weight: long swells that sharpen toward their crests. The same sum as `heave` below. */
const HEAVE_GLSL = /* glsl */ `
  float heave(vec2 p, float t) {
    p += 5.0 * vec2(sin(p.y * 0.031 + t * 0.11), sin(p.x * 0.037 - t * 0.09)); // so that no two crests run quite the same way
    float a = sin(dot(p, vec2(0.052, 0.090)) + t * 0.75), b = sin(dot(p, vec2(-0.105, 0.121)) + t + 1.3);
    float c = sin(dot(p, vec2(0.21, 0.13)) - t * 1.35), d = sin(dot(p, vec2(-0.31, 0.27)) + t * 1.9);
    return ((1.0 - abs(a)) * 0.9 + (1.0 - abs(b)) * 0.52 + c * 0.19 + d * 0.12 - 0.46) * 0.7;
  }
`;
function heave(px: number, pz: number, t: number): number {
  const x = px + 5 * Math.sin(pz * 0.031 + t * 0.11), z = pz + 5 * Math.sin(px * 0.037 - t * 0.09);
  return ((1 - Math.abs(Math.sin(x * 0.052 + z * 0.09 + t * 0.75))) * 0.9 + (1 - Math.abs(Math.sin(x * -0.105 + z * 0.121 + t + 1.3))) * 0.52
    + Math.sin(x * 0.21 + z * 0.13 - t * 1.35) * 0.19 + Math.sin(x * -0.31 + z * 0.27 + t * 1.9) * 0.12 - 0.46) * 0.7;
}
/** How far the swell lifts the sea here, now, above `SEA_LEVEL` (or below it), where the water is `depth` deep. For things that float. */
export function seaLift(x: number, z: number, depth: number): number {
  return look.water.value * heave(x, z, world.time.value) * (0.1 + 0.9 * smooth(0, 5, depth));
}

/** The sea's surface: fine in the middle, where the eye is, and coarser out to the horizon. */
function seaSheet(): THREE.BufferGeometry {
  const rings = 240, spokes = 288, position = new Float32Array((rings + 1) * spokes * 3), index = new Uint32Array(rings * spokes * 6);
  for (let r = 0, n = 0; r <= rings; r++) {
    const t = r / rings, radius = 150 * t + 5850 * t ** 9;
    for (let s = 0; s < spokes; s++, n += 3) {
      const a = (s / spokes) * Math.PI * 2;
      position[n] = Math.cos(a) * radius;
      position[n + 2] = Math.sin(a) * radius;
    }
  }
  for (let r = 0, n = 0; r < rings; r++) for (let s = 0; s < spokes; s++, n += 6) {
    const a = r * spokes + s, b = r * spokes + ((s + 1) % spokes), c = a + spokes, d = b + spokes;
    index.set([a, b, c, b, d, c], n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

export interface Scenery {
  /** Advance the waves, clouds and the light on the seabed, under this sky, seen from around (x, z). */
  update(renderer: THREE.WebGLRenderer, seconds: number, sky: Sky, x: number, z: number): void;
}

export function buildScenery(scene: THREE.Scene): Scenery {
  const { time, sun, glow, day, warm } = world;
  const airUniforms = { uSun: sun, uGlow: glow, uDay: day, uWarm: warm, uTime: time };
  const heavens = new Heavens(airUniforms);
  const skyUniforms = { ...airUniforms, uSky: look.sky, uHeavens: { value: heavens.texture } };

  // ---------------------------------------------------------------- sky
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(5000, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { ...skyUniforms },
      vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        ${SKY_GLSL}
        void main() {
          vec3 d = normalize(vDir);
          vec3 col = skyColor(vec3(d.x, abs(d.y), d.z), 1.0);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  // ---------------------------------------------------------------- land
  // measure the ground once
  const N = TERRAIN_CELLS, W = N + 1, cell = (TERRAIN_EXTENT * 2) / N;
  const heights = new Float32Array(W * W), dry = new Float32Array(W * W), fire = new Float32Array(W * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const g = shownGround(i * cell - TERRAIN_EXTENT, j * cell - TERRAIN_EXTENT), k = j * W + i;
    heights[k] = g.h; dry[k] = g.dry; fire[k] = g.fire;
  }
  setLand(TERRAIN_EXTENT, N, heights, dry, fire);
  const hAt = (i: number, j: number) => heights[Math.min(N, Math.max(0, j)) * W + Math.min(N, Math.max(0, i))]!;
  const landMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  landMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uDay = day;
    shader.uniforms.uGround = look.ground;
    shader.uniforms.uNoise3 = { value: noise3Texture() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;\nvarying vec3 vLandNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvLandNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vGround;
        varying vec3 vLandNormal;
        uniform float uTime;
        uniform float uDay;
        uniform float uGround;
        ${NOISE_GLSL}
        ${NOISE3_GLSL}
        // The small shape of the land, in metres (w), and which way it slopes (xyz): boulders and
        // cracks on steep ground, laid in courses where rock shows; tufts and pebbles on flat.
        vec4 relief(vec3 p, float steep, float fine) {
          vec4 big = noise3(p * 0.16), mid = noise3(p * 0.55 + 7.0), soft = noise3(p * vec3(0.5, 0.2, 0.5)), warp = noise3(p * 0.06);
          // folding the noise at its middle turns its smooth hills into sharp ridges
          vec4 h = steep * 2.6 * vec4(-sign(big.w - 0.5) * 2.0 * 0.16 * big.xyz, 1.0 - abs(big.w * 2.0 - 1.0));
          h += steep * 0.8 * vec4(-sign(mid.w - 0.5) * 2.0 * 0.55 * mid.xyz, 1.0 - abs(mid.w * 2.0 - 1.0));
          h += (1.0 - steep) * 0.35 * vec4(soft.xyz * vec3(0.5, 0.2, 0.5), soft.w);
          // (the beds are uneven, tilt, and are lost in places)
          float bed = fract(p.y * 0.21 + p.x * 0.02 + 3.2 * warp.w) - 0.5, t = clamp((abs(bed) - 0.15) / 0.35, 0.0, 1.0), much = steep * (0.3 + 0.4 * fine) * smoothstep(0.35, 0.65, soft.w);
          h += much * vec4(6.0 * t * (1.0 - t) / 0.35 * sign(bed) * (vec3(0.02, 0.21, 0.0) + 3.2 * 0.06 * warp.xyz), t * t * (3.0 - 2.0 * t));
          if (fine > 0.01) {
            vec4 grit = noise3(p * 2.7), sand = noise3(p * 7.0);
            h += fine * (vec4(grit.xyz * 2.7, grit.w) * 0.16 + vec4(sand.xyz * 7.0, sand.w) * 0.05);
          }
          return h;
        }
        float gSteep = 0.0, gFine = 0.0;
        vec4 gRelief = vec4(0.0);
        // molten rock in the volcano's crater
        float lava(vec3 p, float t) {
          float d = length(p.xz - vec2(${VOLCANO[0].toFixed(1)}, ${VOLCANO[1].toFixed(1)}));
          float pool = 1.0 - smoothstep(5.0, 13.0, d + 3.0 * vnoise(p.xz * 0.5));
          float crust = smoothstep(0.35, 0.75, fbm(p.xz * 0.45 + vec2(t * 0.03, -t * 0.02)));
          return pool * (0.25 + 0.75 * crust) * (0.85 + 0.15 * sin(t * 0.8));
        }
        // light focused by the waves into moving lines on the seabed
        float caustics(vec2 p, float t) {
          float c = 0.0;
          vec2 q = p * 0.42;
          for (int i = 0; i < 3; i++) {
            float fi = float(i);
            q += 0.55 * vec2(sin(q.y * 1.7 + t * 0.55 + fi * 2.1), cos(q.x * 1.5 - t * 0.45 + fi * 1.3));
            c += 0.2 / (abs(sin(q.x + q.y + fi)) + 0.18);
          }
          return clamp(c / 3.0 - 0.35, 0.0, 1.0);
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(3.2, 0.7, 0.08) * lava(vGround, uTime);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        if (uGround > 0.0) {
          vec3 slope = gRelief.xyz - dot(gRelief.xyz, vLandNormal) * vLandNormal;
          normal = normalize(normal - uGround * 0.85 * (viewMatrix * vec4(slope, 0.0)).xyz);
        }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        if (uGround > 0.0) {
          gSteep = smoothstep(0.93, 0.72, normalize(vLandNormal).y);
          gFine = 1.0 - smoothstep(25.0, 110.0, length(vViewPosition));
          gRelief = relief(vGround, gSteep, gFine);
          // dark in the cracks and pale on the edges; dry patches in the green, lichen on the rock
          vec3 c = diffuseColor.rgb * mix(1.0, clamp(0.34 + 0.34 * gRelief.w, 0.3, 1.45), gSteep);
          c *= 1.0 - (1.0 - gSteep) * 0.2 * smoothstep(0.55, 0.3, noise3(vGround * 0.9).w);
          c = mix(c, c * vec3(1.35, 1.12, 0.62), (1.0 - gSteep) * smoothstep(0.5, 0.72, fbm(vGround.xz * 0.045)) * step(1.5, vGround.y - ${SEA_LEVEL.toFixed(1)}));
          c = mix(c, vec3(0.30, 0.31, 0.17), gSteep * 0.35 * smoothstep(0.62, 0.78, noise3(vGround * 0.33 + 3.0).w));
          diffuseColor.rgb = mix(diffuseColor.rgb, c, uGround);
        }
        {
          float above = vGround.y - ${SEA_LEVEL.toFixed(1)};
          // grain: broad patches and fine speckle, so slopes aren't flat colour
          float grain = fbm(vGround.xz * 0.35) * 0.6 + vnoise(vGround.xz * 3.1) * 0.4;
          diffuseColor.rgb *= 0.8 + 0.4 * grain;
          // sand is dark where the water has just been
          float lap = 0.18 * sin(uTime * 0.7 + vGround.x * 0.21 + vGround.z * 0.17);
          diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.05 + lap, 0.75 + lap, above));
          if (above < 0.0) {
            float d = -above;
            // water takes the red out of the light first, then everything
            diffuseColor.rgb *= mix(vec3(1.0), vec3(0.16, 0.5, 0.62), 1.0 - exp(-d * 0.16));
            diffuseColor.rgb += vec3(0.55, 0.9, 0.8) * caustics(vGround.xz, uTime) * 0.5 * uDay * exp(-d * 0.1) * smoothstep(0.0, 0.5, d);
          }
        }`);
  };
  const per = N / TERRAIN_CHUNKS, side = per + 1;
  const index = new Uint16Array(per * per * 6);
  for (let j = 0, n = 0; j < per; j++) for (let i = 0; i < per; i++) {
    const a = j * side + i, b = a + 1, d = a + side, e = d + 1;
    index.set([a, d, b, b, d, e], n); n += 6;
  }
  // Seen from the sun, the land is drawn from every other corner: a quarter of the triangles, for a shadow nobody can tell apart.
  // Both lists are in one index, the full one first, and a tile switches between them for the shadow pass.
  const coarse: number[] = [];
  for (let j = 0; j + 2 <= per; j += 2) for (let i = 0; i + 2 <= per; i += 2) {
    const a = j * side + i, b = a + 2, d = a + side * 2, e = d + 2;
    coarse.push(a, d, b, b, d, e);
  }
  const both = new Uint16Array(index.length + coarse.length);
  both.set(index);
  both.set(coarse, index.length);
  const sharedIndex = new THREE.BufferAttribute(both, 1);
  const c = new THREE.Color();
  for (let cj = 0; cj < TERRAIN_CHUNKS; cj++) for (let ci = 0; ci < TERRAIN_CHUNKS; ci++) {
    const position = new Float32Array(side * side * 3), normal = new Float32Array(side * side * 3), color = new Float32Array(side * side * 3);
    let top = -Infinity;
    for (let j = 0, n = 0; j < side; j++) for (let i = 0; i < side; i++, n += 3) {
      const gi = ci * per + i, gj = cj * per + j, k = gj * W + gi;
      const x = gi * cell - TERRAIN_EXTENT, z = gj * cell - TERRAIN_EXTENT, h = heights[k]!;
      top = Math.max(top, h);
      position[n] = x; position[n + 1] = h; position[n + 2] = z;
      const sx = (hAt(gi + 1, gj) - hAt(gi - 1, gj)) / (2 * cell), sz = (hAt(gi, gj + 1) - hAt(gi, gj - 1)) / (2 * cell);
      const len = Math.hypot(sx, 1, sz);
      normal[n] = -sx / len; normal[n + 1] = 1 / len; normal[n + 2] = -sz / len;
      terrainColor(c, h, Math.hypot(sx, sz), x, z, dry[k]!, fire[k]!);
      color[n] = c.r; color[n + 1] = c.g; color[n + 2] = c.b;
    }
    // the deep ocean floor is never seen (the water over it is opaque), so it isn't drawn
    if (top < SEA_LEVEL - DEPTH_RANGE) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.setIndex(sharedIndex);
    geo.setDrawRange(0, index.length);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const land = new THREE.Mesh(geo, landMat);
    land.castShadow = land.receiveShadow = true;
    land.onBeforeShadow = () => geo.setDrawRange(index.length, coarse.length);
    land.onAfterShadow = () => geo.setDrawRange(0, index.length);
    scene.add(land);
  }

  // ---------------------------------------------------------------- water
  // A picture of how deep the water is everywhere, so the surface can colour itself and foam at the shore.
  const depth = new Uint8Array(DEPTH_TEXELS * DEPTH_TEXELS);
  for (let j = 0; j < DEPTH_TEXELS; j++) for (let i = 0; i < DEPTH_TEXELS; i++) {
    // the ground under this texel, read off the grid the land was drawn from
    const u = ((i + 0.5) / DEPTH_TEXELS) * N, v = ((j + 0.5) / DEPTH_TEXELS) * N;
    const i0 = Math.floor(u), j0 = Math.floor(v), fu = u - i0, fv = v - j0;
    const ground = (hAt(i0, j0) * (1 - fu) + hAt(i0 + 1, j0) * fu) * (1 - fv) + (hAt(i0, j0 + 1) * (1 - fu) + hAt(i0 + 1, j0 + 1) * fu) * fv;
    // a little above the waterline is stored too, so the shore stays sharp between texels
    const d = (SEA_LEVEL - ground + 2) / (DEPTH_RANGE + 2);
    depth[j * DEPTH_TEXELS + i] = Math.round(255 * Math.min(1, Math.max(0, d)));
  }
  const depthMap = new THREE.DataTexture(depth, DEPTH_TEXELS, DEPTH_TEXELS, THREE.RedFormat, THREE.UnsignedByteType);
  depthMap.minFilter = depthMap.magFilter = THREE.LinearFilter;
  depthMap.needsUpdate = true;

  const water = new THREE.Mesh(
    seaSheet(),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: {
        ...skyUniforms, uDepth: { value: depthMap },
        uFog: { value: new THREE.Vector2(750, 3000) },
        uSwell: look.water, uGlowSea: look.glowSea, uWave: world.wave, uCentre: world.centre,
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        uniform float uTime, uSwell;
        uniform vec2 uCentre;
        uniform sampler2D uDepth;
        ${HEAVE_GLSL}
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          w.xz += uCentre;
          float deep = smoothstep(0.0, 5.0, texture2D(uDepth, w.xz / ${(TERRAIN_EXTENT * 2).toFixed(1)} + 0.5).r * ${(DEPTH_RANGE + 2).toFixed(1)} - 2.0);
          float near = 1.0 - smoothstep(90.0, 260.0, length(w.xz - cameraPosition.xz));
          w.y += uSwell * heave(w.xz, uTime) * (0.1 + 0.9 * deep) * near;
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWorld;
        uniform sampler2D uDepth;
        uniform vec2 uFog;
        uniform float uSwell, uGlowSea;
        uniform vec4 uWave; // where a ring of light is crossing the sea from (x, z), how far it has got, how strong it is
        ${SKY_GLSL}
        ${HEAVE_GLSL}

        // height of the surface: a few swells crossing each other plus fine chop
        float waves(vec2 p, float t) {
          float h = 0.0;
          h += 0.50 * sin(dot(p, vec2(0.21, 0.13)) + t * 0.9);
          h += 0.32 * sin(dot(p, vec2(-0.17, 0.29)) + t * 1.1);
          h += 0.20 * sin(dot(p, vec2(0.43, -0.37)) + t * 1.6);
          h += 0.12 * sin(dot(p, vec2(-0.71, -0.52)) + t * 2.1);
          h += 0.55 * (fbm(p * 0.33 + vec2(t * 0.11, -t * 0.07)) - 0.5);
          h += 0.22 * (vnoise(p * 1.9 + vec2(-t * 0.5, t * 0.35)) - 0.5);
          return h;
        }

        void main() {
          vec2 p = vWorld.xz;
          vec2 uv = p / ${(TERRAIN_EXTENT * 2).toFixed(1)} + 0.5;
          float stored = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? 1.0 : texture2D(uDepth, uv).r;
          float depth = stored * ${(DEPTH_RANGE + 2).toFixed(1)} - 2.0;
          if (depth < -0.25) discard;

          float dist = length(cameraPosition - vWorld);
          // far away the ripples blur into a smooth sheet
          float calm = 1.0 / (1.0 + dist * 0.004);
          // and in the shallows there is less water to move
          float swell = (0.35 + 0.65 * smoothstep(0.0, 6.0, depth)) * calm;
          float e = 0.35;
          float h0 = waves(p, uTime);
          vec3 n = normalize(vec3((h0 - waves(p + vec2(e, 0.0), uTime)) * swell, e * 1.6, (h0 - waves(p + vec2(0.0, e), uTime)) * swell));

          float s0 = 0.0;
          if (uSwell > 0.0) {
            // the long swell, and chop on its back
            float at = 0.5;
            s0 = heave(p, uTime);
            vec2 g = vec2(heave(p + vec2(at, 0.0), uTime), heave(p + vec2(0.0, at), uTime)) - s0;
            vec2 q = p * 0.9 + uTime * vec2(0.35, 0.2);
            float c0 = fbm(q);
            vec2 chop = vec2(fbm(q + vec2(0.12, 0.0)), fbm(q + vec2(0.0, 0.12))) - c0;
            float deep = 0.15 + 0.85 * smoothstep(0.0, 5.0, depth), near = 1.0 - 0.75 * smoothstep(90.0, 400.0, dist);
            vec3 m = normalize(vec3(-g.x / at * deep * near - chop.x * 1.9 * calm, 1.0, -g.y / at * deep * near - chop.y * 1.9 * calm));
            n = normalize(mix(n, m, uSwell));
          }

          vec3 v = normalize(cameraPosition - vWorld);
          if (v.y < 0.0) { n = -n; }
          float facing = max(dot(n, v), 0.0);
          float fresnel = 0.03 + 0.97 * pow(1.0 - facing, 5.0);
          vec3 r = reflect(-v, n);
          r.y = abs(r.y);
          vec3 mirrored = skyColor(r, 0.8);

          // the water itself: clear turquoise over the shallows, deep blue over the deep
          float murk = 1.0 - exp(-max(depth, 0.0) * 0.2);
          vec3 body = mix(vec3(0.07, 0.5, 0.5), vec3(0.01, 0.1, 0.24), murk);
          body *= (0.55 + 0.45 * max(uSun.y * 2.0, 0.0)) * (0.1 + 0.9 * uDay);
          float alpha = mix(0.12, 0.74, murk);
          if (uSwell > 0.0) {
            // clearer near the shore, darker out at sea, and light comes through the thin tops of the waves
            float crest = smoothstep(0.12, 0.6, s0) * smoothstep(0.5, 4.0, depth) * (1.0 - smoothstep(25.0, 130.0, dist)) * (0.5 + 0.8 * vnoise(p * 0.21 + 3.0));
            float through = pow(max(dot(-v, normalize(uSun + n * 0.35)), 0.0), 3.0);
            vec3 rich = mix(vec3(0.05, 0.42, 0.42), vec3(0.004, 0.05, 0.11), 1.0 - exp(-max(depth, 0.0) * 0.32));
            rich *= (0.45 + 0.55 * max(uSun.y * 2.0, 0.0)) * (0.06 + 0.94 * uDay);
            rich += (vec3(0.03, 0.34, 0.30) * uDay * 0.5 + uGlow * vec3(0.10, 0.62, 0.48) * through * 0.9) * crest;
            body = mix(body, rich, uSwell);
            alpha = mix(alpha, mix(0.14, 0.80, 1.0 - exp(-max(depth, 0.0) * 0.4)), uSwell);
          }

          vec3 col = mix(body, mirrored, fresnel);
          alpha = mix(alpha, 1.0, fresnel);

          // sun on the water: a tight glint and a wider shimmer
          float s = max(dot(r, uSun), 0.0);
          vec3 glint = uGlow * (pow(s, 900.0) * 6.0 + pow(s, 90.0) * mix(0.35, 0.14, uSwell));
          col += glint;
          alpha = min(1.0, alpha + dot(glint, vec3(0.3)));

          // foam where the water meets the land, pulsing in and out
          float lap = 0.18 * sin(uTime * 0.7 + p.x * 0.21 + p.y * 0.17);
          float edge = 1.0 - smoothstep(0.0, 0.55 + lap, depth);
          float lines = smoothstep(0.55, 0.9, sin(depth * 9.0 - uTime * 1.4 + 6.0 * vnoise(p * 0.4)) * 0.5 + 0.5) * (1.0 - smoothstep(0.3, 1.6, depth));
          float foam = clamp(edge * (0.55 + 0.6 * vnoise(p * 2.3 + uTime * 0.2)) + lines * 0.35 * vnoise(p * 1.3 - uTime * 0.1), 0.0, 1.0);
          if (uSwell > 0.0) {
            float lace = smoothstep(0.42, 0.75, fbm(p * 1.7 + uTime * 0.12)) * smoothstep(0.35, 0.6, vnoise(p * 5.0 - uTime * 0.2));
            float caps = smoothstep(0.4, 0.75, s0) * lace * smoothstep(3.0, 7.0, depth) * calm;
            foam = mix(foam, clamp(foam * (0.55 + 0.9 * lace) + caps, 0.0, 1.0), uSwell);
          }
          foam *= smoothstep(-0.25, 0.02, depth);
          col = mix(col, vec3(0.95, 0.97, 1.0) * (0.6 + 0.4 * max(uSun.y * 2.0, 0.0)) * (0.12 + 0.88 * uDay), foam * 0.85);
          alpha = max(alpha, foam * 0.85) * smoothstep(-0.25, 0.0, depth);

          {
            // living light in the water: it wakes in the dark where the water is stirred, and where a ring of light passes
            float ring = uWave.w > 0.0 ? uWave.w * (1.0 - 0.75 * uDay) * exp(-pow((length(p - uWave.xy) - uWave.z) / 26.0, 2.0)) : 0.0;
            float dark = uGlowSea * (1.0 - smoothstep(0.05, 0.6, uDay));
            if (dark + ring > 0.001) {
              float sparkle = pow(vnoise(p * 6.0 + uTime * 0.6), 6.0) * 5.0 + 0.35;
              float veins = pow(1.0 - abs(fbm(p * 0.16 + uTime * 0.02) * 2.0 - 0.95), 7.0);
              float lapping = (1.0 - smoothstep(0.0, 1.9, depth)) * (0.4 + 0.6 * sin(depth * 5.0 - uTime * 1.3 + 4.0 * vnoise(p * 0.3)));
              float live = dark * 0.65 * sparkle * (veins * 0.2 + max(lapping, 0.0) * 0.5 * smoothstep(-0.2, 0.1, depth)) + ring * (0.12 + sparkle * (0.75 * veins + 0.25));
              live *= 1.0 / (1.0 + dist * 0.0025);
              col += vec3(0.05, 0.75, 0.95) * live;
              alpha = min(1.0, alpha + live * 0.6);
            }
          }

          // deep water hides its floor, and far away the water fades into the sky it meets
          alpha = mix(alpha, 1.0, smoothstep(0.92, 0.995, stored));
          vec3 far = skyColor(normalize(vec3(-v.x, 0.015, -v.z)), 0.0);
          col = mix(col, far, smoothstep(uFog.x, uFog.y, dist));
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  water.position.y = SEA_LEVEL;
  water.frustumCulled = false;
  scene.add(water);

  return {
    update(renderer: THREE.WebGLRenderer, seconds: number, sky: Sky, x: number, z: number) {
      time.value = seconds;
      sun.value.copy(sky.light);
      glow.value.copy(sky.glow);
      day.value = sky.day;
      warm.value = sky.warm;
      world.haze.value.copy(sky.haze);
      // (in whole steps, or the sheet's corners would be seen sliding over the waves)
      world.centre.value.set(Math.round(x / 4) * 4, Math.round(z / 4) * 4);
      heavens.paint(renderer);
    },
  };
}

const SEABED = new THREE.Color(0x6f7a72), SHALLOWS = new THREE.Color(0xa89f7c), SAND = new THREE.Color(0xc9b98a);
const MOSS = new THREE.Color(0x4d7a45), HEATH = new THREE.Color(0x7d7f52), ROCK = new THREE.Color(0x6b6562), SNOW = new THREE.Color(0xf2f5fa);

/** Colour of the ground by height and steepness: seabed, shallows, sand, moss, heath, rock, snow. */
const tint = new THREE.Color();
const DESERT = new THREE.Color(0.78, 0.62, 0.4), MESA = new THREE.Color(0.56, 0.24, 0.14), MESA_PALE = new THREE.Color(0.8, 0.5, 0.3);
const BASALT = new THREE.Color(0.075, 0.07, 0.075), ASH = new THREE.Color(0.19, 0.18, 0.18);

function terrainColor(out: THREE.Color, h: number, steep: number, x: number, z: number, dry: number, fire: number) {
  const a = h - SEA_LEVEL; // height above the water
  const mix = (lo: number, hi: number) => Math.min(1, Math.max(0, (a - lo) / (hi - lo)));
  if (a < -1) out.copy(SEABED).lerp(SHALLOWS, mix(-12, -1) ** 2);
  else if (a < 1.2) out.copy(SHALLOWS).lerp(SAND, mix(-1, 0.3));
  else if (a < 22) out.copy(SAND).lerp(MOSS, mix(1.2, 3.2)).lerp(HEATH, mix(9, 22));
  else out.copy(HEATH).lerp(ROCK, mix(22, 36)).lerp(SNOW, mix(54, 66));
  if (a > 1.5 && a < 56) out.lerp(ROCK, Math.min(1, Math.max(0, (steep - 0.9) / 0.8)));
  // snow doesn't hold on the steepest faces
  if (a >= 56) out.lerp(ROCK, Math.min(0.7, Math.max(0, (steep - 1.6) / 1.2)));
  if (dry > 0 && a > 0.4) {
    // desert: pale sand on the flats, red rock in bands on the cliffs and tables
    const band = 0.5 + 0.5 * Math.sin(a * 1.15 + 0.02 * (x + z));
    tint.copy(MESA).lerp(MESA_PALE, band);
    const rocky = Math.max(Math.min(1, Math.max(0, (steep - 0.35) / 0.5)), 0.75 * mix(9, 13));
    tint.lerpColors(DESERT, tint, rocky);
    out.lerp(tint, dry * (1 - 0.8 * mix(60, 75)));
  }
  if (fire > 0 && a > -1) {
    // the volcano: black sand and basalt, greyer with ash toward the top
    tint.copy(BASALT).lerp(ASH, mix(30, 95));
    out.lerp(tint, fire);
  }
}
