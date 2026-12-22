/**
 * Small life that nobody simulates: motes in the air, fireflies at night,
 * marine snow, and far-off flocks and shoals. All of it moves on the graphics
 * card. None of it is an Emergent: nothing feeds on it, and it feeds on
 * nothing.
 */
import * as THREE from 'three';
import { SEA_LEVEL } from '@sim';
import { land, LAND_GLSL } from './land';
import { look, world } from './look';

const MOTES = 3000, BIRDS = 5 * 34, FISH = 4 * 90;

function seeds(count: number, size: number): THREE.InstancedBufferAttribute {
  const a = new Float32Array(count * size);
  let s = 7 + count;
  for (let i = 0; i < a.length; i++) { s = (s * 16807) % 2147483647; a[i] = s / 2147483647; }
  return new THREE.InstancedBufferAttribute(a, size);
}

/** Specks that drift in a box that follows the eye. */
function motes(under: THREE.IUniform<number>, pixels: THREE.IUniform<number>, centre: THREE.IUniform<THREE.Vector3>): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(seeds(MOTES, 3).array, 3));
  g.setAttribute('aOwn', new THREE.BufferAttribute(seeds(MOTES, 2).array, 2));
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOn: look.motes, uTime: world.time, uSun: world.sun, uGlow: world.glow, uDay: world.day, uUnder: under, uPixels: pixels, uCentre: centre },
    vertexShader: /* glsl */ `
      attribute vec2 aOwn;
      uniform float uOn, uTime, uUnder, uPixels, uDay;
      uniform vec3 uSun, uGlow, uCentre;
      varying vec3 vColour;
      void main() {
        vec3 box = mix(vec3(46.0, 13.0, 46.0), vec3(40.0, 14.0, 40.0), uUnder);
        vec3 drift = vec3(0.35, 0.05, 0.2) * uTime * (0.5 + aOwn.x) + vec3(sin(uTime * 0.7 + aOwn.y * 40.0), sin(uTime * 0.9 + aOwn.x * 50.0), cos(uTime * 0.6 + aOwn.y * 60.0)) * 0.5;
        vec3 low = uCentre - box * 0.5, w = low + mod(position * box + drift - low, box);
        float sea = ${SEA_LEVEL.toFixed(1)}, here = uUnder > 0.5 ? step(w.y, sea - 0.4) : step(sea + 0.6, w.y);
        vec4 e = viewMatrix * vec4(w, 1.0);
        float d = -e.z, toSun = pow(max(dot(normalize(w - cameraPosition), uSun), 0.0), 3.0);
        float night = 1.0 - smoothstep(0.1, 0.65, uDay), blink = 0.5 + 0.5 * sin(uTime * (0.8 + aOwn.x * 1.7) + aOwn.y * 50.0), alive = step(0.72, aOwn.y);
        // by day dust that shows against the sun, by night a few that light themselves; under the sea, falling specks
        vec3 dust = uGlow * vec3(1.0, 0.82, 0.6) * (0.10 + 1.5 * toSun) * uDay;
        vec3 fly = mix(vec3(0.5, 1.0, 0.35), vec3(0.25, 0.85, 1.0), step(0.5, aOwn.x)) * pow(blink, 3.0) * 2.6 * night * alive;
        vec3 snow = mix(vec3(0.10, 0.17, 0.18) * (0.3 + uDay), vec3(0.2, 0.9, 1.0) * blink * 1.3, alive * (0.25 + 0.75 * night));
        vColour = mix(dust + fly, snow, uUnder) * uOn * here * smoothstep(0.6, 2.2, d) * smoothstep(34.0, 14.0, d);
        gl_Position = projectionMatrix * e;
        gl_PointSize = clamp(mix(0.022, 0.055, alive * max(night, uUnder * 0.5)) * (0.6 + aOwn.x) * uPixels / d, 1.0, 26.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColour;
      void main() { float a = smoothstep(1.0, 0.0, length(gl_PointCoord - 0.5) * 2.0); gl_FragColor = vec4(vColour * a * a, 1.0); }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 4;
  return points;
}

/** Many of one small creature, following each other along slow paths. */
function crowd(count: number, shape: THREE.BufferGeometry, path: string, body: string, colour: string): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry();
  g.index = shape.index;
  g.setAttribute('position', shape.attributes.position!);
  g.setAttribute('aOwn', seeds(count, 4));
  g.instanceCount = count;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...land, uOn: look.flocks, uTime: world.time, uSun: world.sun, uGlow: world.glow, uDay: world.day, uHaze: world.haze },
    vertexShader: /* glsl */ `
      attribute vec4 aOwn;
      uniform float uOn, uTime;
      varying float vOwn;
      varying vec3 vPlace;
      ${LAND_GLSL}
      ${path}
      void main() {
        float group = floor(aOwn.w * GROUPS), t = uTime + aOwn.x * LONG;
        vec3 c = path(t, group), ahead = normalize(path(t + 0.4, group) - c), side = normalize(cross(vec3(0.0, 1.0, 0.0), ahead)), up = cross(ahead, side);
        c += (aOwn.yzx - 0.5) * SPREAD + 0.8 * vec3(sin(uTime * 0.9 + aOwn.y * 30.0), sin(uTime * 0.7 + aOwn.z * 30.0), cos(uTime * 0.8 + aOwn.x * 30.0));
        ${body}
        vPlace = c + (side * p.x + up * p.y + ahead * p.z) * uOn;
        vOwn = aOwn.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uGlow, uHaze;
      uniform float uDay;
      varying float vOwn;
      varying vec3 vPlace;
      void main() { ${colour} }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

function shape(points: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
  g.setIndex(index);
  return g;
}

const birds = () => crowd(BIRDS,
  // a thin body and two wings
  shape([0, 0, 0.6, 0.07, 0, 0, 0, 0, -0.7, -0.07, 0, 0, 0.07, 0, 0.15, 1.1, 0, -0.1, 0.07, 0, -0.2, -0.07, 0, 0.15, -1.1, 0, -0.1, -0.07, 0, -0.2], [0, 1, 3, 1, 2, 3, 4, 5, 6, 7, 9, 8]),
  /* glsl */ `
  #define GROUPS 5.0
  #define LONG 5.0
  #define SPREAD vec3(15.0, 5.0, 15.0)
  // each flock circles a country of its own, well clear of the ground under it
  vec3 path(float t, float g) {
    vec2 home = vec2(sin(g * 2.4 + 0.4), cos(g * 2.4 + 0.4)) * (20.0 + 75.0 * g);
    float a = t * 0.085 + g * 2.6;
    vec2 p = home + vec2(sin(a) * (38.0 + 9.0 * g), cos(a) * (30.0 + 11.0 * g));
    float floor_ = max(max(landAt(home).x, landAt(home + vec2(30.0, 0.0)).x), max(landAt(home - vec2(30.0, 0.0)).x, landAt(home + vec2(0.0, 30.0)).x));
    return vec3(p.x, max(floor_, ${SEA_LEVEL.toFixed(1)}) + 24.0 + 6.0 * g + 5.0 * sin(t * 0.11 + g * 3.0), p.y);
  }`,
  /* glsl */ `
        float beat = sin(uTime * (4.0 + 2.0 * aOwn.y) + aOwn.x * 40.0) * smoothstep(-0.2, 0.6, sin(uTime * 0.4 + aOwn.z * 12.0)) * 0.55 + 0.12;
        vec3 p = position * 0.62;
        p.y += abs(p.x) * beat;`,
  /* glsl */ `
        vec3 v = vPlace - cameraPosition;
        float far = length(v);
        vec3 c = mix(vec3(0.045, 0.05, 0.07), uHaze, 0.12) + uGlow * pow(max(dot(v / far, uSun), 0.0), 6.0) * 0.5 + vec3(0.2, 0.7, 0.9) * (1.0 - uDay) * 0.14;
        gl_FragColor = vec4(c, 1.0);`);

const fish = () => crowd(FISH,
  // tall and thin, with a forked tail
  shape([0, 0, 1, 0, 0.30, 0.25, 0, -0.26, 0.25, 0, 0, -0.62, 0, 0.30, -1.0, 0, -0.30, -1.0, 0, 0, -0.82, 0.10, 0, 0.3, -0.10, 0, 0.3], [0, 1, 7, 0, 7, 2, 1, 3, 7, 7, 3, 2, 0, 8, 1, 0, 2, 8, 1, 8, 3, 8, 2, 3, 3, 4, 6, 3, 6, 5]),
  /* glsl */ `
  #define GROUPS 4.0
  #define LONG 3.2
  #define SPREAD vec3(5.0, 2.4, 5.0)
  // each shoal goes round its own part of the middle sea, between the floor and the surface
  vec3 path(float t, float g) {
    vec2 home = vec2(sin(g * 1.571 + 0.6), cos(g * 1.571 + 0.6)) * 40.0;
    vec2 p = home + vec2(15.0 * sin(t * 0.21 + g * 2.0) + 5.0 * sin(t * 0.13), 13.0 * cos(t * 0.19 + g * 2.0));
    float ground = landAt(p).x;
    return vec3(p.x, mix(ground + 1.8, ${(SEA_LEVEL - 1.8).toFixed(1)}, 0.5 + 0.3 * sin(t * 0.17 + g)), p.y);
  }`,
  /* glsl */ `
        vec3 p = position * 0.30;
        p.x += sin(uTime * 9.0 + aOwn.x * 40.0 + position.z * 3.0) * 0.12 * (0.4 - position.z) * 0.3;`,
  /* glsl */ `
        float flash = pow(0.5 + 0.5 * sin(vPlace.x * 1.3 + vPlace.z * 0.9 + vOwn * 5.0), 6.0);
        gl_FragColor = vec4((vec3(0.10, 0.22, 0.26) + flash * vec3(0.7, 0.95, 0.9)) * (0.12 + 0.88 * uDay), 1.0);`);

export class SmallLife {
  private readonly under = { value: 0 };
  private readonly pixels = { value: 900 };
  private readonly centre = { value: new THREE.Vector3() };
  private readonly motes: THREE.Points;
  private readonly birds = birds();
  private readonly fish = fish();

  constructor(scene: THREE.Scene) {
    this.motes = motes(this.under, this.pixels, this.centre);
    scene.add(this.motes, this.birds, this.fish);
  }

  update(eye: THREE.Vector3, target: THREE.Vector3, under: boolean, pixelsHigh: number) {
    this.under.value = under ? 1 : 0;
    this.pixels.value = pixelsHigh * 1.1;
    this.centre.value.copy(target).sub(eye).clampLength(0, 16).multiplyScalar(0.5).add(eye);
    this.motes.visible = look.motes.value > 0;
    this.birds.visible = look.flocks.value > 0 && !under;
    this.fish.visible = look.flocks.value > 0;
  }
}
