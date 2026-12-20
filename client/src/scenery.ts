/**
 * The look of the world: sky, sun, clouds, the land's surface and the water.
 *
 * Everything here is drawn from formulas, like the ground itself. The sky is
 * one function of direction (`SKY_GLSL`), used by the sky dome and again by
 * the water for its reflections, so the sea always mirrors the sky above it.
 */
import * as THREE from 'three';
import { SEA_LEVEL, sunAt, surveyAt, VOLCANO } from '@sim';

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
const SUN_LAMP = new THREE.Color(0xffe2b8), LOW_SUN_LAMP = new THREE.Color(0xff9a58), MOON_LAMP = new THREE.Color(0x8fa8ff);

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

/** The sky as a function of direction: gradient, sun and its glow, drifting clouds. Linear colour. */
const SKY_GLSL = /* glsl */ `
  uniform vec3 uSun;   // toward the sun, or the moon at night
  uniform vec3 uGlow;  // its colour and strength
  uniform float uDay;  // 0 night .. 1 day
  uniform float uWarm; // dawn and dusk
  uniform float uTime;
  ${NOISE_GLSL}
  vec3 skyColor(vec3 d, float clouds) {
    float h = max(d.y, 0.0);
    float toSun = max(dot(d, uSun), 0.0);
    vec3 zenith = mix(vec3(0.003, 0.007, 0.028), vec3(0.07, 0.19, 0.46), uDay);
    vec3 low = mix(vec3(0.016, 0.028, 0.065), vec3(0.62, 0.68, 0.78), uDay);
    vec3 ember = mix(vec3(1.0, 0.63, 0.36), vec3(1.0, 0.36, 0.16), uWarm) * (0.2 + 0.8 * uDay);
    vec3 horizon = mix(low, ember, pow(toSun, mix(3.0, 1.6, uWarm)) * max(uDay, uWarm * 0.8) * step(0.5, uDay + uWarm));
    // the whole rim of the sky warms at dawn and dusk
    horizon = mix(horizon, ember, uWarm * 0.25 * min(1.0, uDay * 3.0));
    vec3 col = mix(horizon, zenith, pow(h, 0.42));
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
    if (clouds > 0.0 && d.y > 0.015) {
      vec2 p = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
      float c = smoothstep(0.5, 0.82, fbm(p) + 0.18 * fbm(p * 3.1));
      vec3 lit = mix(vec3(0.84, 0.82, 0.86), mix(vec3(1.0, 0.74, 0.5), vec3(1.0, 0.5, 0.3), uWarm), pow(toSun, 2.0));
      lit = lit * (0.06 + 0.94 * uDay) + uGlow * 0.12 * pow(toSun, 4.0) * (1.0 - uDay);
      col = mix(col, lit, c * clouds * smoothstep(0.015, 0.16, d.y) * 0.85);
    }
    return col;
  }
`;

export interface Scenery {
  /** Advance the waves, clouds and the light on the seabed, under this sky. */
  update(seconds: number, sky: Sky): void;
}

export function buildScenery(scene: THREE.Scene): Scenery {
  const time = { value: 0 };
  const sun = { value: new THREE.Vector3(-0.55, 0.4, -0.73).normalize() };
  const glow = { value: new THREE.Color(1.0, 0.86, 0.62) };
  const day = { value: 1 };
  const warm = { value: 0 };
  const skyUniforms = { uSun: sun, uGlow: glow, uDay: day, uWarm: warm, uTime: time };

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
  const hAt = (i: number, j: number) => heights[Math.min(N, Math.max(0, j)) * W + Math.min(N, Math.max(0, i))]!;
  const landMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  landMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uDay = day;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vGround;
        uniform float uTime;
        uniform float uDay;
        ${NOISE_GLSL}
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
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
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
  const sharedIndex = new THREE.BufferAttribute(index, 1);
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
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const land = new THREE.Mesh(geo, landMat);
    land.castShadow = land.receiveShadow = true;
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
    new THREE.CircleGeometry(6000, 96).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: {
        ...skyUniforms, uDepth: { value: depthMap },
        uFog: { value: new THREE.Vector2(750, 3000) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vWorld;
        uniform sampler2D uDepth;
        uniform vec2 uFog;
        ${SKY_GLSL}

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

          vec3 col = mix(body, mirrored, fresnel);
          alpha = mix(alpha, 1.0, fresnel);

          // sun on the water: a tight glint and a wider shimmer
          float s = max(dot(r, uSun), 0.0);
          vec3 glint = uGlow * (pow(s, 900.0) * 6.0 + pow(s, 90.0) * 0.35);
          col += glint;
          alpha = min(1.0, alpha + dot(glint, vec3(0.3)));

          // foam where the water meets the land, pulsing in and out
          float lap = 0.18 * sin(uTime * 0.7 + p.x * 0.21 + p.y * 0.17);
          float edge = 1.0 - smoothstep(0.0, 0.55 + lap, depth);
          float lines = smoothstep(0.55, 0.9, sin(depth * 9.0 - uTime * 1.4 + 6.0 * vnoise(p * 0.4)) * 0.5 + 0.5) * (1.0 - smoothstep(0.3, 1.6, depth));
          float foam = clamp(edge * (0.55 + 0.6 * vnoise(p * 2.3 + uTime * 0.2)) + lines * 0.35 * vnoise(p * 1.3 - uTime * 0.1), 0.0, 1.0);
          foam *= smoothstep(-0.25, 0.02, depth);
          col = mix(col, vec3(0.95, 0.97, 1.0) * (0.6 + 0.4 * max(uSun.y * 2.0, 0.0)) * (0.12 + 0.88 * uDay), foam * 0.85);
          alpha = max(alpha, foam * 0.85) * smoothstep(-0.25, 0.0, depth);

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
    update(seconds: number, sky: Sky) {
      time.value = seconds;
      sun.value.copy(sky.light);
      glow.value.copy(sky.glow);
      day.value = sky.day;
      warm.value = sky.warm;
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
