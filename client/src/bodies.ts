/**
 * How an Emergent looks. The genome still says everything: which parts, what
 * shape and size, where they sit. This file decides how that reads to the eye.
 *
 *  - One body, not a pile of parts: every part is rounded, and a blob of flesh
 *    fuses each part to the one it grows from. The whole body is one mesh.
 *  - Each kind of organ is its own tissue, recognisable without clicking: light
 *    organs are flat pads in the lineage's colour, armour is pale matte plate, mouths are dark
 *    with lips, eyes have pupils, stores are amber, tails taper and legs have
 *    knees and feet.
 *  - The core glows in the lineage's colour, in every body at every size.
 *  - Energy shows: the core and the stores glow with how well fed the body is,
 *    and a starving body goes dull. Light organs glow while the sun feeds them.
 *  - Tails wave and legs step, faster when the body moves.
 *  - A newborn is a bud that grows to full size.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { express, layout, type Genome, type PlacedPart, type Role, type Shape } from '@sim';

/** Ticks a newborn takes to grow from a bud to its full size. */
export const GROW_TICKS = 180;

const lathe = (profile: [number, number][], segments = 16) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/** Unit shapes (they fill a 1 x 1 x 1 box, long axis +y), with every edge rounded. */
const UNIT: Record<Shape, THREE.BufferGeometry> = {
  sphere: new THREE.SphereGeometry(0.5, 16, 12),
  cube: new RoundedBoxGeometry(1, 1, 1, 3, 0.2),
  cone: lathe([[0, -0.5], [0.36, -0.5], [0.47, -0.45], [0.5, -0.36], [0.44, -0.2], [0.3, 0.1], [0.17, 0.34], [0.09, 0.45], [0.03, 0.495], [0, 0.5]]),
  cylinder: lathe([[0, -0.5], [0.36, -0.5], [0.46, -0.46], [0.5, -0.37], [0.5, 0.37], [0.46, 0.46], [0.36, 0.5], [0, 0.5]]),
};
const BLOB = new THREE.SphereGeometry(0.5, 10, 8);
const LIPS = new THREE.TorusGeometry(0.5, 0.17, 6, 14).rotateX(Math.PI / 2);
for (const g of [...Object.values(UNIT), BLOB, LIPS]) g.deleteAttribute('uv');
// (the rounded box comes without an index; give it one so every shape merges and reshapes the same way)
UNIT.cube = mergeVertices(UNIT.cube);

interface Tissue {
  color: THREE.Color;
  /** How strongly it glows in its own colour. */
  glow: number;
  roughness: number;
  /** What the glow follows: 0 nothing (steady), 1 the body's energy, 2 daylight. */
  follows: 0 | 1 | 2;
}

const hsl = (h: number, s: number, l: number) => new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l);
/** A hue part of the way from `a` toward `b`, the short way round the circle. */
const toward = (a: number, b: number, k: number) => a + ((((b - a) % 1) + 1.5) % 1 - 0.5) * k;

/** The tissues of one lineage. Its colour runs through all of them, but each organ is its own material. */
function tissues(hue: number): Record<Role | 'flesh' | 'pupil' | 'lips' | 'foot', Tissue> {
  return {
    core: { color: hsl(hue, 0.7, 0.52), glow: 1.1, roughness: 0.3, follows: 1 },
    flesh: { color: hsl(hue, 0.5, 0.4), glow: 0.05, roughness: 0.5, follows: 0 },
    // a light organ is the colour of the light its lineage drinks (kin share light; other colours don't), a touch toward leaf green
    photo: { color: hsl(toward(0.29, hue, 0.82), 0.78, 0.4), glow: 0.5, roughness: 0.45, follows: 2 },
    armor: { color: hsl(hue, 0.14, 0.7), glow: 0, roughness: 0.95, follows: 0 },
    mouth: { color: hsl(0.985, 0.7, 0.16), glow: 0, roughness: 0.25, follows: 0 },
    lips: { color: hsl(0.0, 0.62, 0.42), glow: 0.05, roughness: 0.35, follows: 0 },
    eye: { color: new THREE.Color(0.92, 0.94, 0.96), glow: 0.12, roughness: 0.08, follows: 0 },
    pupil: { color: new THREE.Color(0.015, 0.015, 0.03), glow: 0, roughness: 0.05, follows: 0 },
    store: { color: hsl(0.09, 0.92, 0.5), glow: 0.9, roughness: 0.25, follows: 1 },
    flagellum: { color: hsl(hue, 0.35, 0.64), glow: 0.04, roughness: 0.6, follows: 0 },
    leg: { color: hsl(hue, 0.32, 0.3), glow: 0, roughness: 0.8, follows: 0 },
    foot: { color: hsl(hue, 0.25, 0.16), glow: 0, roughness: 0.9, follows: 0 },
  };
}

const UP = new THREE.Vector3(0, 1, 0);

interface Motion { kind: 0 | 1 | 2; phase: number; amp: number; pivot: THREE.Vector3; axis: THREE.Vector3 }
const STILL: Motion = { kind: 0, phase: 0, amp: 0, pivot: new THREE.Vector3(), axis: UP };

/**
 * One piece of a body: a unit shape, optionally reshaped along its length (`profile`: width at t = 0 root .. 1 tip),
 * placed by `matrix`, in one tissue (or shading from one to another along its length).
 */
function piece(
  unit: THREE.BufferGeometry, matrix: THREE.Matrix4, tissue: Tissue, motion: Motion = STILL,
  profile?: (t: number) => number, tip?: Tissue,
): THREE.BufferGeometry {
  const g = unit.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const color = new Float32Array(n * 3), tissueAttr = new Float32Array(n * 3), anim = new Float32Array(n * 4);
  const pivot = new Float32Array(n * 3), axis = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Math.max(0, pos.getY(i) + 0.5));
    if (profile) {
      const k = profile(t);
      pos.setX(i, pos.getX(i) * k);
      pos.setZ(i, pos.getZ(i) * k);
    }
    const blend = tip ? Math.min(1, Math.max(0, (t - 0.72) / 0.2)) : 0;
    c.copy(tissue.color);
    if (tip) c.lerp(tip.color, blend);
    color.set([c.r, c.g, c.b], i * 3);
    tissueAttr.set([tissue.glow * (1 - blend), tip ? tissue.roughness + (tip.roughness - tissue.roughness) * blend : tissue.roughness, tissue.follows], i * 3);
    anim.set([motion.kind, motion.phase, t, motion.amp], i * 4);
    pivot.set([motion.pivot.x, motion.pivot.y, motion.pivot.z], i * 3);
    axis.set([motion.axis.x, motion.axis.y, motion.axis.z], i * 3);
  }
  if (profile) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('aTissue', new THREE.BufferAttribute(tissueAttr, 3));
  g.setAttribute('aAnim', new THREE.BufferAttribute(anim, 4));
  g.setAttribute('aPivot', new THREE.BufferAttribute(pivot, 3));
  g.setAttribute('aAxis', new THREE.BufferAttribute(axis, 3));
  return g;
}

const place = (at: THREE.Vector3, dir: THREE.Vector3, sx: number, sy: number, sz: number) =>
  new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromUnitVectors(UP, dir), new THREE.Vector3(sx, sy, sz));

/** The whole body as one geometry. */
export function bodyGeometry(genome: Genome): THREE.BufferGeometry {
  const parts = layout(genome);
  const skin = tissues(genome.hue);
  const out: THREE.BufferGeometry[] = [];
  parts.forEach((p: PlacedPart, i) => {
    const s = p.size;
    const at = new THREE.Vector3(...p.pos);
    const dir = p.parent >= 0 && i > 0 ? new THREE.Vector3(...p.dir).normalize() : UP.clone();
    if (dir.lengthSq() < 0.5) dir.copy(UP);
    const unit = UNIT[p.shape];
    const phase = i * 1.7;
    switch (p.role) {
      case 'core':
        out.push(piece(unit, place(at, dir, s, s, s), skin.core));
        break;
      case 'photo':
        // a pad turned to the light: flat along the way it grows, wide across it
        out.push(piece(unit, place(at, dir, s * 1.3, s * 0.32, s * 1.3), skin.photo));
        break;
      case 'armor':
        // a plate: wider than it is thick
        out.push(piece(unit, place(at, dir, s * 1.15, s * 0.6, s * 1.15), skin.armor));
        break;
      case 'store':
        out.push(piece(unit, place(at, dir, s, s, s), skin.store));
        break;
      case 'eye': {
        out.push(piece(UNIT.sphere, place(at, dir, s, s, s), skin.eye));
        out.push(piece(BLOB, place(at.clone().addScaledVector(dir, s * 0.3), dir, s * 0.52, s * 0.5, s * 0.52), skin.pupil));
        break;
      }
      case 'mouth': {
        out.push(piece(unit, place(at, dir, s, s, s), skin.mouth));
        out.push(piece(LIPS, place(at.clone().addScaledVector(dir, s * 0.36), dir, s * 0.72, s * 0.72, s * 0.72), skin.lips));
        break;
      }
      case 'flagellum': {
        // a tail: long, tapering to a point, hung off the body
        const len = s * 2.4;
        const root = at.clone().addScaledVector(dir, s * 0.1 - len * 0.05);
        const motion: Motion = { kind: 1, phase, amp: s * 0.75, pivot: root, axis: dir };
        out.push(piece(unit, place(at.clone().addScaledVector(dir, len * 0.5 - s * 0.35), dir, s * 0.8, len, s * 0.8), skin.flagellum, motion, (t) => 1 - 0.8 * t * t));
        break;
      }
      case 'leg': {
        // a leg: thin, with a knee half way down and a dark foot
        const len = s * 1.9;
        const hip = at.clone().addScaledVector(dir, -s * 0.3);
        const motion: Motion = { kind: 2, phase, amp: s * 0.55, pivot: hip, axis: dir };
        const profile = (t: number) => 0.5 + 0.28 * Math.exp(-(((t - 0.5) / 0.1) ** 2)) + 0.45 * Math.max(0, (t - 0.82) / 0.18) - 0.12 * t;
        out.push(piece(unit, place(at.clone().addScaledVector(dir, len * 0.5 - s * 0.45), dir, s * 0.62, len, s * 0.62), skin.leg, motion, profile, skin.foot));
        break;
      }
    }
    // flesh where this part grows out of its parent, so the two read as one body
    if (i > 0 && p.parent >= 0 && parts[p.parent]) {
      const parent = parts[p.parent];
      const r = Math.min(parent.size, s) * (p.role === 'flagellum' || p.role === 'leg' ? 0.62 : 0.8);
      const joint = new THREE.Vector3(...parent.pos).addScaledVector(dir, parent.size * 0.42);
      out.push(piece(BLOB, place(joint, dir, r, r * 0.9, r), skin.flesh));
    }
  });
  const merged = mergeGeometries(out, false)!;
  for (const g of out) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

const VERTEX_HEAD = /* glsl */ `
  attribute vec3 aTissue;
  attribute vec4 aAnim;
  attribute vec3 aPivot;
  attribute vec3 aAxis;
  uniform float uTime;
  uniform vec4 uBody; // how well fed 0..1, speed, a phase of its own, daylight 0..1
  varying vec3 vTissue;
`;
const VERTEX_MOVE = /* glsl */ `
  vTissue = aTissue;
  if (aAnim.x > 0.5) {
    float t = aAnim.z;
    vec3 side = normalize(cross(aAxis, abs(aAxis.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
    float go = min(1.0, uBody.y);
    if (aAnim.x < 1.5) {
      // a tail: a wave runs down it, wider toward the tip, harder when swimming
      float w = sin(uTime * (4.0 + go * 6.0) + uBody.z + aAnim.y - t * 3.4);
      transformed += side * w * aAnim.w * t * t * (0.3 + 0.7 * go);
    } else {
      // a leg: swings from the hip and folds at the knee, when walking
      float s = sin(uTime * (3.0 + go * 7.0) + uBody.z + aAnim.y);
      float swing = s * (0.06 + 0.94 * go);
      transformed += side * swing * aAnim.w * t * (1.0 + max(0.0, t - 0.5) * 1.4);
      transformed -= aAxis * max(0.0, -s) * go * aAnim.w * 0.5 * smoothstep(0.4, 1.0, t);
    }
  }
`;
const FRAGMENT_HEAD = /* glsl */ `
  uniform float uTime;
  uniform vec4 uBody;
  varying vec3 vTissue;
`;

const time = { value: 0 };
/** Advance every body's clock. */
export function setBodyTime(seconds: number) {
  time.value = seconds;
}

function bodyMaterial(state: { value: THREE.Vector4 }): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.35 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uBody = state;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MOVE}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
      // a hungry body is dull
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.55 + 0.45 * uBody.x;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vTissue.y;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          // the core and the stores beat with how well fed the body is; light organs glow while the sun feeds them
          float beat = 0.82 + 0.18 * sin(uTime * 2.4 + uBody.z);
          float fed = (0.12 + 0.88 * uBody.x) * beat;
          float lit = vTissue.z < 0.5 ? 1.0 : (vTissue.z < 1.5 ? fed : uBody.w * (0.4 + 0.6 * uBody.x));
          totalEmissiveRadiance += vColor.rgb * vTissue.x * lit;
        }`);
  };
  m.customProgramCacheKey = () => 'emergent-body-1';
  return m;
}

export interface Body {
  group: THREE.Group;
  /** The tick this being was born at (for growing from a bud). */
  born: number;
  capacity: number;
  /** Set how it looks this frame. */
  show(energy: number, speed: number, daylight: number, tick: number): void;
  dispose(): void;
}

export function buildBody(genome: Genome, id: number, born: number): Body {
  const geometry = bodyGeometry(genome);
  const state = { value: new THREE.Vector4(1, 0, (id * 2.399) % 6.283, 1) };
  const material = bodyMaterial(state);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  const capacity = express(genome).capacity;
  return {
    group, born, capacity,
    show(energy, speed, daylight, tick) {
      state.value.x = Math.min(1, Math.max(0, energy / capacity));
      state.value.y += (speed - state.value.y) * 0.15;
      state.value.w = daylight;
      // a newborn is a bud that swells to full size
      const age = Math.min(1, Math.max(0, (tick - born) / GROW_TICKS));
      group.scale.setScalar(0.22 + 0.78 * age * age * (3 - 2 * age));
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
