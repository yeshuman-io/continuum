/**
 * What happens to the picture after the world is drawn, in order: shade where
 * things meet, beams of light, the air (or the water, when the eye is under
 * it), the lens, the glow of bright things, and the film's own colour.
 *
 * Every pass reads the world's depth, so none of them needs to know what was
 * drawn. A part of the look that is at 0 skips its pass.
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SEA_LEVEL } from '@sim';
import { look, world } from './look';

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const COMMON = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tDepth;
  uniform mat4 uInverse, uProjection;
  uniform vec3 uEye;
  const float SEA = ${SEA_LEVEL.toFixed(1)};
  /** Where in the world a point of the picture is. */
  vec3 worldAt(vec2 uv, float depth) {
    vec4 p = uInverse * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

/** Shade where things meet: how much of the space near each point is taken up by something else. */
const CONTACT = /* glsl */ `
  uniform vec2 uPixel;
  vec3 pointAt(vec2 uv) { return worldAt(uv, texture2D(tDepth, uv).r); }
  void main() {
    float depth = texture2D(tDepth, vUv).r;
    if (depth >= 1.0) { gl_FragColor = vec4(1.0); return; }
    vec3 p = worldAt(vUv, depth);
    // the surface's direction, from whichever neighbour on each side is nearer (so edges stay sharp)
    vec2 ex = vec2(uPixel.x, 0.0), ey = vec2(0.0, uPixel.y);
    vec3 right = pointAt(vUv + ex) - p, left = p - pointAt(vUv - ex), up = pointAt(vUv + ey) - p, down = p - pointAt(vUv - ey);
    vec3 n = normalize(cross(dot(left, left) < dot(right, right) ? left : right, dot(down, down) < dot(up, up) ? down : up));
    float dist = length(uEye - p);
    float reach = clamp(dist * 0.075, 0.6, 16.0), across = reach * uProjection[1][1] * 0.5 / dist;
    float spin = hash(gl_FragCoord.xy) * 6.283, taken = 0.0;
    for (int i = 0; i < 12; i++) {
      float k = (float(i) + 0.5) / 12.0, a = spin + float(i) * 2.399;
      vec2 q = vUv + vec2(cos(a) * uProjection[0][0] / uProjection[1][1], sin(a)) * across * k;
      float s = texture2D(tDepth, q).r;
      if (s >= 1.0) continue;
      vec3 o = worldAt(q, s) - p;
      float len = length(o);
      taken += max(0.0, dot(n, o / max(len, 1e-3)) - 0.12) * smoothstep(1.0, 0.25, len / reach);
    }
    gl_FragColor = vec4(vec3(clamp(1.0 - taken / 12.0 * 6.0, 0.0, 1.0)), 1.0);
  }`;

/** Beams: from each pixel, walk toward the sun and gather the open sky met on the way. */
const BEAMS = /* glsl */ `
  uniform sampler2D tMain;
  uniform vec3 uSunAt; // where the sun is in the picture, and how much of it we face
  void main() {
    vec2 stride = (uSunAt.xy - vUv) / 36.0 * 0.95, q = vUv + stride * hash(gl_FragCoord.xy);
    vec3 sum = vec3(0.0);
    float w = 1.0;
    for (int i = 0; i < 36; i++) {
      if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && texture2D(tDepth, q).r >= 1.0)
        sum += min(texture2D(tMain, q).rgb, vec3(4.0)) * w * exp(-distance(q, uSunAt.xy) * 5.0);
      q += stride;
      w *= 0.972;
    }
    gl_FragColor = vec4(sum / 36.0 * uSunAt.z, 1.0);
  }`;

/** The air between the eye and everything else, or the water when the eye is in it. */
const AIR = /* glsl */ `
  uniform sampler2D tMain, tContact, tBeams;
  uniform vec2 uPixel;
  uniform float uUnder, uContact, uShafts, uHaze, uDay, uWarm, uTime;
  uniform vec3 uSun, uGlow, uHazeColour;
  float smoothNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // the air's own colour: violet away from a low sun, ember toward it
  vec3 air(float toSun) {
    vec3 away = mix(mix(uHazeColour, vec3(0.44, 0.58, 0.80), 0.55 * uDay * (1.0 - uWarm)) * 0.92, vec3(0.25, 0.23, 0.36), uWarm * 0.75 * min(1.0, uDay * 2.0) * (1.0 - pow(toSun, 3.0)));
    vec3 toward = uGlow * mix(vec3(1.0, 0.8, 0.6), vec3(1.0, 0.42, 0.16), uWarm) * (pow(toSun, 9.0) * 0.40 + pow(toSun, 90.0) * 0.30);
    return away * mix(1.0, 0.82, uWarm) + toward;
  }
  void main() {
    vec3 col = texture2D(tMain, vUv).rgb;
    float depth = texture2D(tDepth, vUv).r;
    bool sky = depth >= 1.0;
    vec3 p = worldAt(vUv, min(depth, 0.999999)), ray = p - uEye;
    float dist = length(ray);
    vec3 dir = ray / dist;
    // the sea leaves no depth of its own, so find where the ray meets it
    float toSea = dir.y != 0.0 ? (SEA - uEye.y) / dir.y : -1.0;
    bool sea = toSea > 0.0 && (sky || toSea < dist);
    if (sea) dist = toSea;
    if (uContact > 0.0 && !sky) {
      float open = 0.0;
      for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) open += texture2D(tContact, vUv + (vec2(i, j) - 0.5) * uPixel * 2.0).r;
      // little of it shows through the water, and none on things that shine
      float shows = (sea && uUnder < 0.5 ? 0.25 : 1.0) * smoothstep(1.6, 0.6, dot(col, vec3(0.3, 0.59, 0.11)));
      col *= mix(1.0, open / 16.0, min(uContact, 1.0) * shows);
    }
    float toSun = max(dot(dir, uSun), 0.0);
    if (uUnder < 0.5) {
      if (uHaze > 0.0 && (!sky || sea)) {
        // thickest near the sea and thinning over a few dozen metres: how much of it this ray goes through
        float H = 26.0, up = clamp(uEye.y - SEA, 0.0, 1800.0), rise = clamp(dir.y * dist / H, -70.0, 70.0);
        float through = abs(rise) < 0.01 ? 1.0 : (1.0 - exp(-rise)) / rise;
        float amount = 0.0008 * exp(-up / H) * dist * through + 0.00022 * dist;
        float drift = 0.75 + 0.5 * smoothNoise(p.xz * 0.012 + uTime * 0.02);
        float k = 1.0 - exp(-amount * mix(1.0, drift, smoothstep(60.0, 200.0, dist)));
        col = mix(col, air(toSun), uHaze * min(k, 0.96));
      } else if (uHaze > 0.0) {
        // the rim of the sky is seen through the same air
        col = mix(col, air(toSun), uHaze * (0.7 * exp(-max(dir.y, 0.0) * 26.0) + 0.12 * exp(-max(dir.y, 0.0) * 6.0)));
      }
      if (uShafts > 0.0) col += texture2D(tBeams, vUv).rgb * uShafts * vec3(1.0, 0.72, 0.48) * 0.8;
    } else {
      // under the sea: red goes first, distance goes to blue, and light comes down in moving curtains
      float reach = min(dist, 140.0);
      vec3 deep = mix(vec3(0.002, 0.010, 0.022), vec3(0.010, 0.115, 0.155), uDay) * (0.35 + 0.65 * smoothstep(-0.7, 0.7, dir.y)) * 1.5;
      // and the further down the eye is, the less of the day is left
      deep *= 0.12 + 0.88 * exp(-max(SEA - uEye.y - 6.0, 0.0) * 0.06);
      vec3 left = exp(-reach * vec3(0.075, 0.040, 0.034));
      col = mix(col, col * left + deep * (1.0 - left.b), uHaze);
      if (uShafts > 0.0) {
        float sum = 0.0, far = min(reach, 55.0), stride = far / 16.0, t = stride * hash(gl_FragCoord.xy + fract(uTime) * 61.0);
        vec3 L = normalize(vec3(uSun.x, max(uSun.y, 0.55), uSun.z));
        for (int i = 0; i < 16; i++) {
          vec3 q = uEye + dir * t;
          vec2 s = (q + L * (SEA - q.y) / L.y).xz; // where the light at this point came through the surface
          float w = smoothNoise(s * 0.42 + uTime * 0.10) * smoothNoise(s * 0.23 - uTime * 0.07 + 9.0);
          sum += smoothstep(0.24, 0.62, w) * exp(-(SEA - q.y) * 0.075 - t * 0.035);
          t += stride;
        }
        vec3 lit = vec3(0.30, 0.95, 0.90) * uDay + vec3(0.10, 0.20, 0.45) * (1.0 - uDay) * 0.35;
        col += lit * sum / 16.0 * (1.0 - exp(-far / 16.0)) * (0.35 + 1.6 * pow(max(dot(dir, L), 0.0), 2.0)) * uShafts * 0.85;
      }
    }
    gl_FragColor = vec4(max(col, 0.0), 1.0);
  }`;

/** A long lens: what is much nearer or further than what you are looking at goes soft. */
const LENS = /* glsl */ `
  uniform sampler2D tMain;
  uniform float uFocus, uLens, uAspect;
  const float WIDEST = 0.010;
  float softness(vec2 uv) {
    float d = texture2D(tDepth, uv).r, z = d >= 1.0 ? 4000.0 : length(worldAt(uv, d) - uEye);
    vec3 dir = normalize(worldAt(uv, 0.9999) - uEye);
    float toSea = (SEA - uEye.y) / dir.y;
    if (toSea > 0.0) z = min(z, toSea);
    return clamp(abs(1.0 / uFocus - 1.0 / z) * uFocus * 0.011, 0.0, WIDEST) * uLens;
  }
  void main() {
    float r = softness(vUv), w = 1.0, spin = hash(gl_FragCoord.xy) * 0.75;
    vec3 sum = texture2D(tMain, vUv).rgb;
    if (r > 0.0004) for (int i = 1; i < 32; i++) {
      float k = sqrt(float(i) / 32.0) * WIDEST * uLens, a = float(i) * 2.399 + spin;
      vec2 q = vUv + vec2(cos(a) / uAspect, sin(a)) * k;
      // only what is itself soft may spill this far; bright points spill a little more, as in a lens
      float m = smoothstep(k - 0.0012, k, min(softness(q), r * 1.4));
      vec3 s = min(texture2D(tMain, q).rgb, vec3(12.0));
      m *= 1.0 + 0.5 * max(max(s.r, s.g), s.b);
      sum += s * m;
      w += m;
    }
    gl_FragColor = vec4(sum / w, 1.0);
  }`;

/** From light to a picture: the same filmic curve three.js uses, then the film's colour, contrast, edges and grain. */
const FILM = /* glsl */ `
  uniform sampler2D tMain;
  uniform float uExposure, uFilm, uTime, uAspect;
  vec3 filmic(vec3 c) {
    const mat3 A = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
    const mat3 B = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
    c = A * (c * uExposure / 0.6);
    c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
    return clamp(B * c, 0.0, 1.0);
  }
  vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0031308), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  void main() {
    vec3 c = filmic(texture2D(tMain, vUv).rgb);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // richer colour, cool shadows and warm lights
    c = max(mix(vec3(l), c, 1.0 + 0.22 * uFilm), 0.0);
    c *= mix(vec3(1.0), mix(vec3(0.92, 0.98, 1.06), vec3(1.04, 1.0, 0.95), smoothstep(0.0, 0.75, l)), uFilm);
    c = toScreen(c);
    c = mix(vec3(0.44), c, 1.0 + 0.16 * uFilm);
    vec2 q = (vUv - 0.5) * vec2(min(uAspect, 1.7) / 1.7 + 0.25, 1.05);
    c *= 1.0 - 0.22 * uFilm * smoothstep(0.3, 1.0, length(q) * 1.35);
    // a grain this fine is not seen, but it keeps smooth skies from showing bands
    c += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * (0.006 + 0.008 * uFilm);
    gl_FragColor = vec4(c, 1.0);
  }`;

export class Post {
  /** Anything brighter than the scene's whites (finished structures, vents, the sun) bleeds light. */
  readonly bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.7, 0.92);
  /** How far off the lens is focused, and how wide it is open (0 is everything sharp). */
  focus = 12;
  aperture = 0;
  /** The eye is under the sea. */
  under = false;

  private readonly quad = new FullScreenQuad();
  private readonly main: THREE.WebGLRenderTarget;
  private readonly spares: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly contact: THREE.WebGLRenderTarget;
  private readonly beams: THREE.WebGLRenderTarget;
  private readonly shared = { tDepth: { value: null as THREE.Texture | null }, uInverse: { value: new THREE.Matrix4() }, uProjection: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() } };
  private readonly half = { value: new THREE.Vector2() };
  private readonly whole = { value: new THREE.Vector2() };
  private readonly aspect = { value: 1 };
  private readonly contactPass: THREE.ShaderMaterial;
  private readonly beamsPass: THREE.ShaderMaterial;
  private readonly airPass: THREE.ShaderMaterial;
  private readonly lensPass: THREE.ShaderMaterial;
  private readonly filmPass: THREE.ShaderMaterial;
  private readonly sunAt = new THREE.Vector3();
  private readonly facing = new THREE.Vector3();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const light = { type: THREE.HalfFloatType };
    this.main = new THREE.WebGLRenderTarget(1, 1, { ...light, samples: 4 });
    this.main.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.shared.tDepth.value = this.main.depthTexture;
    this.spares = [new THREE.WebGLRenderTarget(1, 1, { ...light, depthBuffer: false }), new THREE.WebGLRenderTarget(1, 1, { ...light, depthBuffer: false })];
    this.contact = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.beams = new THREE.WebGLRenderTarget(1, 1, { ...light, depthBuffer: false });
    const pass = (body: string, uniforms: Record<string, THREE.IUniform> = {}) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: COMMON + body, uniforms: { tMain: { value: null }, ...this.shared, ...uniforms }, depthTest: false, depthWrite: false,
    });
    this.contactPass = pass(CONTACT, { uPixel: this.half });
    this.beamsPass = pass(BEAMS, { uSunAt: { value: this.sunAt } });
    this.airPass = pass(AIR, {
      tContact: { value: this.contact.texture }, tBeams: { value: this.beams.texture }, uPixel: this.whole, uUnder: { value: 0 }, uContact: look.contact, uShafts: look.shafts, uHaze: look.haze,
      uSun: world.sun, uGlow: world.glow, uHazeColour: world.haze, uDay: world.day, uWarm: world.warm, uTime: world.time,
    });
    this.lensPass = pass(LENS, { uFocus: { value: 12 }, uLens: { value: 0 }, uAspect: this.aspect });
    this.filmPass = pass(FILM, { uExposure: { value: 1 }, uFilm: look.film, uTime: world.time, uAspect: this.aspect });
  }

  /** In pixels drawn, not pixels of the page. */
  setSize(w: number, h: number) {
    this.main.setSize(w, h);
    for (const s of this.spares) s.setSize(w, h);
    this.contact.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.beams.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.bloom.setSize(w, h);
    this.half.value.set(2 / w, 2 / h);
    this.whole.value.set(1 / w, 1 / h);
    this.aspect.value = w / h;
  }

  private draw(pass: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget | null) {
    pass.uniforms.tMain!.value = from.texture;
    this.quad.material = pass;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const r = this.renderer;
    r.setRenderTarget(this.main);
    r.render(scene, camera); // (this also brings the camera's matrices up to date)
    this.shared.uProjection.value.copy(camera.projectionMatrix);
    this.shared.uInverse.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    this.shared.uEye.value.setFromMatrixPosition(camera.matrixWorld);

    if (look.contact.value > 0) this.draw(this.contactPass, this.main, this.contact);
    if (look.shafts.value > 0 && !this.under) {
      const ahead = world.sun.value.dot(camera.getWorldDirection(this.facing));
      this.sunAt.copy(world.sun.value).multiplyScalar(4000).add(this.shared.uEye.value).project(camera);
      this.sunAt.set(this.sunAt.x * 0.5 + 0.5, this.sunAt.y * 0.5 + 0.5, THREE.MathUtils.smoothstep(ahead, 0.15, 0.7));
      this.draw(this.beamsPass, this.main, this.beams);
    }
    let now = this.main;
    let [spare, next] = this.spares;
    const step = (pass: THREE.ShaderMaterial) => {
      this.draw(pass, now, spare);
      now = spare;
      [spare, next] = [next, spare];
    };
    if (look.contact.value + look.shafts.value + look.haze.value > 0) {
      this.airPass.uniforms.uUnder!.value = this.under ? 1 : 0;
      step(this.airPass);
    }
    const open = look.lens.value * this.aperture;
    if (open > 0.02) {
      this.lensPass.uniforms.uFocus!.value = this.focus;
      this.lensPass.uniforms.uLens!.value = open;
      step(this.lensPass);
    }
    if (this.bloom.strength > 0) this.bloom.render(r, spare, now, 0, false);
    this.filmPass.uniforms.uExposure!.value = r.toneMappingExposure;
    this.draw(this.filmPass, now, null);
  }
}
