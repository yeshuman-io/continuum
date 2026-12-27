/**
 * What grows and lies on the ground near the eye: grass, kelp and stones.
 *
 * Each kind is one draw call: a square carpet of them that follows the eye.
 * Each plant keeps its place in the world until it falls off one edge of the
 * carpet, and then stands at the other. Where it stands, how tall it is and
 * whether anything grows there at all is worked out on the graphics card from
 * the ground itself (land.ts), so the page does nothing for them.
 */
import * as THREE from 'three';
import { groundAt, SEA_LEVEL } from '@sim';
import { land, LAND_GLSL } from './land';
import { look, world } from './look';

const HELPERS = /* glsl */ `
  attribute vec4 aSeed; // where in the carpet (x, z), 0..1; and two numbers of its own
  uniform float uCover, uTime;
  uniform vec2 uEye;
  uniform vec3 uWalker;
  ${LAND_GLSL}
  const float SEA = ${SEA_LEVEL.toFixed(1)};
  // its place in the world: the one nearest the eye of all the places this seed could stand
  vec2 place(float carpet) { vec2 low = uEye - carpet * 0.5; return low + mod(aSeed.xy * carpet - low, carpet); }
  // plants gather in patches
  float patchy(vec2 p) { return sin(p.x * 0.42 + 1.7 * sin(p.y * 0.23)) + sin(p.y * 0.37 + 1.3 * sin(p.x * 0.31)); }
  float gust(vec2 p) { return 0.5 + 0.5 * sin(p.x * 0.11 + p.y * 0.07 - uTime * 1.1 + 1.7 * sin(p.y * 0.05 + uTime * 0.23)); }
`;

const GRASS = /* glsl */ `
  vec2 at = place(CARPET);
  vec4 ground = landAt(at);
  float up = ground.x - SEA, clump = patchy(at), away = length(at - uEye) / (CARPET * 0.5);
  float tall = (0.22 + 0.34 * aSeed.z + 0.10 * clump) * SIZE * uCover;
  // none in the wash of the waves, on rock, sand or ash, or high on the mountains; thin where the patches end
  tall *= step(0.9 + aSeed.w * 1.5, up) * step(ground.w, 0.95 - 0.2 * aSeed.z) * step(ground.y, 0.5 * aSeed.w + 0.1) * step(ground.z, 0.3) * smoothstep(34.0, 20.0, up + 8.0 * aSeed.w);
  tall *= step(-0.9 + 1.7 * aSeed.w - min(1.1, up * 0.12), clump) * smoothstep(1.0, 0.75, away) * INNER;
  float turn = aSeed.z * 40.0, c = cos(turn), s = sin(turn), h = position.y;
  // position holds a tuft: x across the blade, y up it, z which blade of the tuft it is
  float own = position.z * 2.1 + turn, wide = WIDE * step(0.02, tall);
  tall *= 0.65 + 0.35 * fract(position.z * 0.37 + aSeed.w * 7.0);
  c = cos(own), s = sin(own);
  vec3 blade = vec3(position.x * wide * c, h * tall, position.x * wide * s) + vec3(s, 0.0, -c) * SPREAD;
  float lean = (0.16 + 0.5 * gust(at) + 0.09 * sin(uTime * 3.1 + aSeed.w * 30.0)) * h * h * tall;
  blade.xz += vec2(0.82, 0.45) * lean + vec2(s, -c) * h * h * tall * 0.45;
  // it parts around whoever walks through it
  vec2 from = at - uWalker.xz;
  float pressed = smoothstep(1.3, 0.3, length(from)) * smoothstep(1.6, 0.6, abs(uWalker.y - ground.x - 0.5));
  blade.xz += normalize(from + 1e-3) * pressed * h * tall * 0.9;
  blade.y -= (lean * 0.3 + pressed * tall * 0.6) * h;
  vHeight = h;
  vTint = vec2(clamp(1.0 - up * 0.10 + aSeed.w * 0.4, 0.0, 1.0), aSeed.z);
`;

const KELP = /* glsl */ `
  vec2 at = place(CARPET);
  vec4 ground = landAt(at);
  float deep = SEA - ground.x, stand = sin(at.x * 0.27 + sin(at.y * 0.19) * 2.0) + sin(at.y * 0.31), away = length(at - uEye) / (CARPET * 0.5);
  // none right in front of the eye, where a blade would be a wall
  float tall = smoothstep(1.2, 3.0, length(at - uEye)) * min(deep * 0.75, 1.5 + 4.5 * aSeed.z * max(stand, 0.3)) * step(2.0, deep) * step(0.7, stand) * step(ground.w, 1.0) * smoothstep(1.0, 0.85, away) * uCover;
  float turn = aSeed.w * 40.0, c = cos(turn), s = sin(turn), h = position.y;
  float wide = tall > 0.0 ? 0.24 : 0.0;
  vec3 blade = vec3(position.x * wide * c, h * tall, position.x * wide * s);
  float lean = (0.28 + 0.10 * gust(at) + 0.10 * sin(uTime * 0.9 + turn - h * 3.0)) * h * h * tall;
  blade.xz += vec2(0.82, 0.45) * lean + vec2(c, s) * sin(h * 6.0 - uTime * 0.8 + turn) * 0.28 * sqrt(h) * step(0.01, tall);
  vHeight = h;
  vTint = vec2(aSeed.z, aSeed.w);
`;

const LIT_BY_SUN = /* glsl */ `
  // light comes through a thin blade when the sun is behind it
  vec3 toEye = normalize(cameraPosition - vPlace);
  totalEmissiveRadiance += diffuseColor.rgb * uGlow * mix(vec3(1.0), vec3(1.0, 0.62, 0.38), uWarm) * pow(max(dot(-toEye, uSun), 0.0), 4.0) * vHeight * 2.2 * uDay;`;

interface Plant { count: number; carpet: number; inner?: number; size?: number; wide?: number; spread?: number; body: string; low: string; top: string; shape: THREE.BufferGeometry }

/** A carpet is drawn in this many tiles each way, so that the ones out of view can be left out. */
const TILES = 4;

/** One tile of a carpet: the plants whose place in the carpet falls in it. */
interface Tile { mesh: THREE.Mesh; i: number; j: number; carpet: number }

/** A carpet of plants, tile by tile. They are lit and shadowed like anything else. */
function carpet(p: Plant): Tile[] {
  const seed = new Float32Array(p.count * 4);
  const normal = new THREE.BufferAttribute(new Float32Array(p.shape.attributes.position!.count * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3);
  const rand = random(p.count);
  for (let i = 0; i < seed.length; i++) seed[i] = rand();
  const own: number[][] = Array.from({ length: TILES * TILES }, () => []);
  for (let n = 0; n < p.count; n++) own[Math.floor(seed[n * 4]! * TILES) * TILES + Math.floor(seed[n * 4 + 1]! * TILES)]!.push(...seed.subarray(n * 4, n * 4 + 4));
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const constants = /* glsl */ `
    #define CARPET ${p.carpet.toFixed(1)}
    #define SIZE ${(p.size ?? 1).toFixed(2)}
    #define SPREAD ${(p.spread ?? 0).toFixed(3)}
    #define WIDE ${(p.wide ?? 0.03).toFixed(3)}
    #define INNER ${p.inner ? `smoothstep(${(p.inner * 0.6).toFixed(1)}, ${p.inner.toFixed(1)}, length(at - uEye))` : '1.0'}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, land, { uCover: look.cover, uTime: world.time, uEye: world.eye, uWalker: world.walker, uSun: world.sun, uGlow: world.glow, uDay: world.day, uWarm: world.warm });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${constants}\n${HELPERS}\nvarying float vHeight;\nvarying vec2 vTint;\nvarying vec3 vPlace;`)
      .replace('#include <begin_vertex>', `${p.body}\nvec3 transformed = blade + vec3(at.x, ground.x - 0.03, at.y);\nvPlace = transformed;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vHeight;\nvarying vec2 vTint;\nvarying vec3 vPlace;\nuniform vec3 uSun, uGlow;\nuniform float uDay, uWarm;')
      // lit as the ground it stands on is, whichever side of the blade is seen
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb = mix(${p.low}, ${p.top}, vHeight) * (0.75 + 0.5 * vTint.y);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LIT_BY_SUN}`);
  };
  m.customProgramCacheKey = () => `cover-${p.count}-${p.carpet}`;
  return own.map((seeds, k) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = p.shape.index;
    g.setAttribute('position', p.shape.attributes.position!);
    g.setAttribute('normal', normal);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4));
    g.instanceCount = seeds.length / 4;
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; // (its place is worked out in the shader: see inView)
    mesh.receiveShadow = true;
    return { mesh, i: Math.floor(k / TILES), j: k % TILES, carpet: p.carpet };
  });
}

/** Stones, on the land and on the sea's floor. */
function stones(count: number, across: number): THREE.Mesh {
  const shape = new THREE.IcosahedronGeometry(1, 2), pos = shape.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 0.8 + 0.22 * Math.sin(v.x * 3.1 + v.y * 1.7) * Math.cos(v.z * 2.7 - v.y * 2.2) + 0.08 * Math.sin(v.x * 9 + v.z * 7);
    pos.setXYZ(i, v.x * k, v.y * k * 0.72, v.z * k);
  }
  shape.computeVertexNormals();
  const g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(count * 4), rand = random(count + 1);
  for (const name of ['position', 'normal']) g.setAttribute(name, shape.attributes[name]!);
  for (let i = 0; i < seed.length; i++) seed[i] = rand();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = count;
  const m = new THREE.MeshLambertMaterial({ color: 0x77716a });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, land, { uCover: look.cover, uTime: world.time, uEye: world.eye, uWalker: world.walker });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${HELPERS}\nvarying vec3 vStone;`)
      .replace('#include <beginnormal_vertex>', /* glsl */ `
        vec2 at = place(${across.toFixed(1)});
        vec4 ground = landAt(at);
        float up = ground.x - SEA, away = length(at - uEye) / ${(across / 2).toFixed(1)};
        // most are small, a few are not; they lie where the ground is broken, not out in the grass or under deep sea
        float size = (0.10 + 0.75 * pow(aSeed.z, 6.0)) * step(0.1, sin(at.x * 0.21) + sin(at.y * 0.17 + 2.0) + ground.w) * step(-14.0, up) * step(up, 60.0) * smoothstep(1.0, 0.85, away) * uCover;
        float turn = aSeed.w * 40.0;
        mat2 yaw = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
        vec3 objectNormal = normal;
        objectNormal.xz = yaw * objectNormal.xz;`)
      .replace('#include <begin_vertex>', /* glsl */ `
        vec3 transformed = position * size * vec3(0.8 + 0.7 * aSeed.w, 1.0, 1.1);
        transformed.xz = yaw * transformed.xz;
        transformed += vec3(at.x, ground.x + size * 0.1, at.y);
        vStone = vec3(aSeed.z, ground.yz);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStone;')
      // the colour of the country they lie in: red in the desert, black on the volcano
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= 0.8 + 0.6 * fract(vStone.x * 17.0);
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.42, 0.22, 0.13), vStone.y), vec3(0.05, 0.048, 0.05), vStone.z);`);
  };
  m.customProgramCacheKey = () => 'cover-stones';
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** The same numbers every time, so that every visit finds the same meadow. */
function random(seed: number) {
  let s = (seed * 7919) % 2147483647 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** A tuft of `blades`: they are turned and spread in the shader. */
function tuftShape(blades: number): THREE.BufferGeometry {
  const p: number[] = [], index: number[] = [];
  for (let i = 0; i < blades; i++) {
    p.push(-0.5, 0, i, 0.5, 0, i, -0.38, 0.45, i, 0.38, 0.45, i, 0, 1, i);
    index.push(...[0, 1, 2, 2, 1, 3, 2, 3, 4].map((v) => v + i * 5));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
  g.setIndex(index);
  return g;
}
function ribbonShape(): THREE.BufferGeometry {
  const p: number[] = [], index: number[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, w = 0.5 * Math.min(1, (1 - t) * 3) * (0.55 + 0.45 * Math.abs(Math.sin(t * 16)));
    p.push(-w, t, 0, w, t, 0);
    if (i) { const a = i * 2 - 2; index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3));
  g.setIndex(index);
  return g;
}

const box = new THREE.Box3(), frustum = new THREE.Frustum(), lens = new THREE.Matrix4();
/** The stretches of the world a tile covers along one axis: one, or two where the carpet's edge runs through it (see `place` in the shader). */
function stretches(tile: number, carpet: number, eye: number): [number, number][] {
  const wide = carpet / TILES, low = eye - carpet / 2, from = (((tile * wide - low) % carpet) + carpet) % carpet;
  return from + wide <= carpet ? [[low + from, low + from + wide]] : [[low + from, low + carpet], [low, low + from + wide - carpet]];
}
/** Whether any of a tile can be in the picture. */
function inView(t: Tile, eye: THREE.Vector3): boolean {
  for (const [x0, x1] of stretches(t.i, t.carpet, eye.x)) for (const [z0, z1] of stretches(t.j, t.carpet, eye.z)) {
    // how high the ground is there, from its corners and its middle, with room for what lies between them
    const h = [groundAt(x0, z0), groundAt(x1, z0), groundAt(x0, z1), groundAt(x1, z1), groundAt((x0 + x1) / 2, (z0 + z1) / 2)];
    const low = Math.min(...h), high = Math.max(...h), spare = 3 + (high - low) * 0.5;
    // (and a metre to the sides: plants lean, and are wider than their roots)
    box.min.set(x0 - 1, low - spare, z0 - 1);
    box.max.set(x1 + 1, high + spare + 5, z1 + 1);
    if (frustum.intersectsBox(box)) return true;
  }
  return false;
}

/** Above this many metres over the ground none of it can be made out, and none is drawn. */
const TOO_HIGH = 60;

export class Cover {
  private readonly grass: Tile[];
  private readonly kelp: Tile[];
  private readonly stones = stones(420, 110);

  constructor(scene: THREE.Scene) {
    // a blade starts in the colour of the ground it stands in: moss inland, sand near the shore
    const low = 'mix(vec3(0.055, 0.135, 0.04), vec3(0.34, 0.29, 0.17), vTint.x * vTint.x)', top = 'mix(vec3(0.17, 0.33, 0.07), vec3(0.46, 0.43, 0.19), vTint.x)';
    this.kelp = carpet({ count: 2600, carpet: 90, body: KELP, low: 'vec3(0.03, 0.09, 0.05)', top: 'mix(vec3(0.20, 0.24, 0.06), vec3(0.32, 0.16, 0.05), vTint.y)', shape: ribbonShape() });
    this.grass = [
      // fine grass underfoot, and coarser tufts from where it thins out to where it can't be told from the ground
      ...carpet({ count: 30000, carpet: 34, wide: 0.022, spread: 0.07, body: GRASS, low, top, shape: tuftShape(4) }),
      ...carpet({ count: 45000, carpet: 120, inner: 14, size: 1.15, wide: 0.07, spread: 0.22, body: GRASS, low, top, shape: tuftShape(3) }),
    ];
    scene.add(this.stones, ...[...this.grass, ...this.kelp].map((t) => t.mesh));
  }

  /** `height` is how far the eye is above the ground or the sea under it. */
  update(height: number, camera: THREE.Camera) {
    const on = look.cover.value > 0 && height < TOO_HIGH;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.stones.visible = on;
    for (const t of this.grass) t.mesh.visible = on && inView(t, camera.position);
    for (const t of this.kelp) t.mesh.visible = on && height < 25 && inView(t, camera.position);
  }
}
