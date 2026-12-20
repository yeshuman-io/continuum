/**
 * The look of the world: sky, sun, clouds, the land's surface and the water.
 *
 * Everything here is drawn from formulas, like the ground itself. The sky is
 * one function of direction (`SKY_GLSL`), used by the sky dome and again by
 * the water for its reflections, so the sea always mirrors the sky above it.
 */
import * as THREE from 'three';
import { groundAt, SEA_LEVEL } from '@sim';

/** The land is drawn this far from the centre; past the mountains it sinks into an ocean. */
export const TERRAIN_EXTENT = 460;
const TERRAIN_CELLS = 560;
/** The water shader knows the depth under it from a picture of the ground this many texels wide. */
const DEPTH_TEXELS = 1400;
/** Depths beyond this all look the same from above. */
const DEPTH_RANGE = 16;

/** Where the sun stands: low in the sky, so mountains throw long shadows and the sea glints. */
export const SUN_DIR = new THREE.Vector3(-0.55, 0.4, -0.73).normalize();
/** What the fog fades into: the sky near the horizon, away from the sun. */
export const HAZE = new THREE.Color(0.62, 0.66, 0.74);

/** The ground as drawn: the real ground, falling away under the ocean far beyond where anything can go. */
export function shownGround(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const fall = Math.min(1, Math.max(0, (r - 312) / 130));
  return groundAt(x, z) - fall * fall * (3 - 2 * fall) * 130;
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
  uniform vec3 uSun;
  uniform float uTime;
  ${NOISE_GLSL}
  vec3 skyColor(vec3 d, float clouds) {
    float h = max(d.y, 0.0);
    float toSun = max(dot(d, uSun), 0.0);
    vec3 zenith = vec3(0.07, 0.19, 0.46);
    vec3 horizon = mix(vec3(0.62, 0.68, 0.78), vec3(1.0, 0.63, 0.36), pow(toSun, 3.0));
    vec3 col = mix(horizon, zenith, pow(h, 0.42));
    col += vec3(1.0, 0.55, 0.22) * pow(toSun, 10.0) * 0.45;
    col += vec3(1.0, 0.8, 0.55) * pow(toSun, 220.0) * 1.2;
    col += vec3(1.0, 0.92, 0.75) * smoothstep(0.99955, 0.9998, toSun) * 9.0;
    if (clouds > 0.0 && d.y > 0.015) {
      vec2 p = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
      float c = smoothstep(0.5, 0.82, fbm(p) + 0.18 * fbm(p * 3.1));
      vec3 lit = mix(vec3(0.84, 0.82, 0.86), vec3(1.0, 0.74, 0.5), pow(toSun, 2.0));
      col = mix(col, lit, c * clouds * smoothstep(0.015, 0.16, d.y) * 0.85);
    }
    return col;
  }
`;

export interface Scenery {
  /** Advance the waves, clouds and the light on the seabed. */
  update(seconds: number): void;
}

export function buildScenery(scene: THREE.Scene): Scenery {
  const time = { value: 0 };
  const sun = { value: SUN_DIR };

  // ---------------------------------------------------------------- sky
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(5000, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uSun: sun, uTime: time },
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
  const geo = new THREE.PlaneGeometry(TERRAIN_EXTENT * 2, TERRAIN_EXTENT * 2, TERRAIN_CELLS, TERRAIN_CELLS).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = shownGround(x, z);
    pos.setY(i, h);
    const steep = Math.hypot(shownGround(x + 1, z) - h, shownGround(x, z + 1) - h);
    terrainColor(c, h, steep, x, z);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const landMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  landMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vGround;
        uniform float uTime;
        ${NOISE_GLSL}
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
            diffuseColor.rgb += vec3(0.55, 0.9, 0.8) * caustics(vGround.xz, uTime) * 0.5 * exp(-d * 0.1) * smoothstep(0.0, 0.5, d);
          }
        }`);
  };
  const land = new THREE.Mesh(geo, landMat);
  land.castShadow = land.receiveShadow = true;
  scene.add(land);

  // ---------------------------------------------------------------- water
  // A picture of how deep the water is everywhere, so the surface can colour itself and foam at the shore.
  const depth = new Uint8Array(DEPTH_TEXELS * DEPTH_TEXELS);
  for (let j = 0; j < DEPTH_TEXELS; j++) for (let i = 0; i < DEPTH_TEXELS; i++) {
    const x = ((i + 0.5) / DEPTH_TEXELS * 2 - 1) * TERRAIN_EXTENT, z = ((j + 0.5) / DEPTH_TEXELS * 2 - 1) * TERRAIN_EXTENT;
    // a little above the waterline is stored too (as 0..32), so the shore stays sharp between texels
    const d = (SEA_LEVEL - shownGround(x, z) + 2) / (DEPTH_RANGE + 2);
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
        uSun: sun, uTime: time, uDepth: { value: depthMap },
        uFog: { value: new THREE.Vector2(600, 2600) },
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
          body *= 0.55 + 0.45 * max(uSun.y * 2.0, 0.0);
          float alpha = mix(0.12, 0.74, murk);

          vec3 col = mix(body, mirrored, fresnel);
          alpha = mix(alpha, 1.0, fresnel);

          // sun on the water: a tight glint and a wider shimmer
          float s = max(dot(r, uSun), 0.0);
          vec3 glint = vec3(1.0, 0.86, 0.62) * (pow(s, 900.0) * 6.0 + pow(s, 90.0) * 0.35);
          col += glint;
          alpha = min(1.0, alpha + dot(glint, vec3(0.3)));

          // foam where the water meets the land, pulsing in and out
          float lap = 0.18 * sin(uTime * 0.7 + p.x * 0.21 + p.y * 0.17);
          float edge = 1.0 - smoothstep(0.0, 0.55 + lap, depth);
          float lines = smoothstep(0.55, 0.9, sin(depth * 9.0 - uTime * 1.4 + 6.0 * vnoise(p * 0.4)) * 0.5 + 0.5) * (1.0 - smoothstep(0.3, 1.6, depth));
          float foam = clamp(edge * (0.55 + 0.6 * vnoise(p * 2.3 + uTime * 0.2)) + lines * 0.35 * vnoise(p * 1.3 - uTime * 0.1), 0.0, 1.0);
          foam *= smoothstep(-0.25, 0.02, depth);
          col = mix(col, vec3(0.95, 0.97, 1.0) * (0.6 + 0.4 * max(uSun.y * 2.0, 0.0)), foam * 0.85);
          alpha = max(alpha, foam * 0.85) * smoothstep(-0.25, 0.0, depth);

          // the open ocean hides its floor, and far away the water fades into the sky it meets
          alpha = mix(alpha, 1.0, smoothstep(315.0, 380.0, length(p)));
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
    update(seconds: number) {
      time.value = seconds;
    },
  };
}

const SEABED = new THREE.Color(0x6f7a72), SHALLOWS = new THREE.Color(0xa89f7c), SAND = new THREE.Color(0xc9b98a);
const MOSS = new THREE.Color(0x4d7a45), HEATH = new THREE.Color(0x7d7f52), ROCK = new THREE.Color(0x6b6562), SNOW = new THREE.Color(0xf2f5fa);

/** Colour of the ground by height and steepness: seabed, shallows, sand, moss, heath, rock, snow. */
function terrainColor(out: THREE.Color, h: number, steep: number, x: number, z: number) {
  const a = h - SEA_LEVEL; // height above the water
  const mix = (lo: number, hi: number) => Math.min(1, Math.max(0, (a - lo) / (hi - lo)));
  // beaches line the sea and the lakes; the outer coast, past the mountains, is bare rock
  const shore = Math.hypot(x, z) < 306 ? SAND : ROCK;
  if (a < -1) out.copy(SEABED).lerp(SHALLOWS, mix(-12, -1) ** 2);
  else if (a < 1.2) out.copy(SHALLOWS).lerp(shore, mix(-1, 0.3));
  else if (a < 22) out.copy(shore).lerp(MOSS, mix(1.2, 3.2)).lerp(HEATH, mix(9, 22));
  else out.copy(HEATH).lerp(ROCK, mix(22, 36)).lerp(SNOW, mix(54, 66));
  if (a > 1.5 && a < 56) out.lerp(ROCK, Math.min(1, Math.max(0, (steep - 0.9) / 0.8)));
  // snow doesn't hold on the steepest faces
  if (a >= 56) out.lerp(ROCK, Math.min(0.7, Math.max(0, (steep - 1.6) / 1.2)));
}
