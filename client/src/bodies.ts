/**
 * How an Emergent looks. The genome still says everything: the program that
 * grows the body, and so which parts it has, what shape and size, where they
 * sit. This file decides how that reads to the eye.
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
 *  - A chain moves as a chain: a wave runs down a segmented tail or a tentacle
 *    and carries whatever hangs off it; a jointed leg swings from its hip, and
 *    the legs of a body step in a gait, left against right, pair after pair.
 *  - A body grows up: it is drawn as the larva, the juvenile or the adult its
 *    age makes it (the same stages the simulation goes by), swelling in between.
 *  - Big means more, not finer: a body of many parts is built from plainer
 *    pieces, so a giant costs about what a handful of motes do.
 *  - The later organs (sim/organs.ts) each read at a glance: a lantern is a bulb
 *    of the lineage's colour on a stalk that glows at night and in the deep; an
 *    ear a pale cupped dish; a voice a ribbed, banded sac; a grip a dark jointed
 *    pincer (with whatever it holds drawn in it); a float a clear, taut bladder
 *    (a second, see-through material, only for bodies that have one); a root a
 *    spray of thin pale cords reaching down; a lobe a folded, rosy kernel that
 *    pulses slowly and shines while the being thinks.
 *  - Its wings (sim/flight.ts): the flat plates it holds face to the sky beat
 *    while it flies on its wing beats and are held out still, a little raised,
 *    while it glides; what hangs off a wing goes with it.
 *  - Its display (sim/mate.ts): the pattern in its genes is drawn on its soft
 *    tissue (core, flesh, tails, legs) in its lineage's hue: bands round the
 *    body, spots, a darker back, pale or dark marks. How bold the display is
 *    decides how strongly the marks show, and a bold one shines a little. The
 *    hue still says whose kin it is; the pattern says which kind and which one.
 *  - A granted organ (sim/kinds.ts, docs/world/PETITIONS.md) wears the look its
 *    grant gave its kind, not its bearer's colour: a spike, a frond, a bulb on a
 *    stalk, a ridge of nubs, a whorl of rings or a thin veil, in the kind's own
 *    hue, glowing as much as the grant said. A part whose grant has gone is a
 *    plain husk of flesh.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ADULT, groundAt, LARVA_SIZE, layout, lightAt, phenotypeAt, sanitizeDisplay, wingOf, type Genome, type PlacedPart, type BaseRole, type Shape, kindOf, type Look } from '@sim';
import { skin } from './creature/skin';
import { dressShader, SKIN } from './creature/skinShader';

/** Ticks a newborn takes to swell from a bud to the size of a larva. */
export const GROW_TICKS = 30;

const lathe = (profile: [number, number][], segments: number) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/**
 * Unit shapes (they fill a 1 x 1 x 1 box, long axis +y), with every edge rounded.
 * A disc is thin along y; a blade is long along y, wide along x and thin along z.
 * Each comes fine and plain: small parts and the parts of big bodies are plain.
 */
function unitShapes(fine: boolean): Record<Shape, THREE.BufferGeometry> {
  const round = fine ? 12 : 7;
  const blade = lathe([[0, -0.5], [0.2, -0.42], [0.4, -0.18], [0.44, 0.04], [0.32, 0.28], [0.14, 0.44], [0, 0.5]], round);
  blade.scale(1, 1, 0.2);
  blade.computeVertexNormals();
  const shapes: Record<Shape, THREE.BufferGeometry> = {
    sphere: new THREE.SphereGeometry(0.5, fine ? 14 : 8, fine ? 10 : 6),
    cube: mergeVertices(new RoundedBoxGeometry(1, 1, 1, fine ? 3 : 1, 0.2)), // (it comes without an index; give it one so every shape merges and reshapes the same way)
    cone: lathe(fine
      ? [[0, -0.5], [0.36, -0.5], [0.47, -0.45], [0.5, -0.36], [0.44, -0.2], [0.3, 0.1], [0.17, 0.34], [0.09, 0.45], [0.03, 0.495], [0, 0.5]]
      : [[0, -0.5], [0.42, -0.47], [0.5, -0.36], [0.3, 0.1], [0.09, 0.45], [0, 0.5]], round),
    cylinder: lathe(fine
      ? [[0, -0.5], [0.36, -0.5], [0.46, -0.46], [0.5, -0.37], [0.5, 0.37], [0.46, 0.46], [0.36, 0.5], [0, 0.5]]
      : [[0, -0.5], [0.44, -0.47], [0.5, -0.37], [0.5, 0.37], [0.44, 0.47], [0, 0.5]], round),
    capsule: lathe(fine
      ? [[0, -0.5], [0.2, -0.475], [0.33, -0.41], [0.4, -0.3], [0.4, 0.3], [0.33, 0.41], [0.2, 0.475], [0, 0.5]]
      : [[0, -0.5], [0.3, -0.43], [0.4, -0.28], [0.4, 0.28], [0.3, 0.43], [0, 0.5]], round),
    disc: lathe([[0, -0.16], [0.3, -0.14], [0.45, -0.08], [0.5, 0], [0.45, 0.08], [0.3, 0.14], [0, 0.16]], fine ? 14 : 8),
    blade,
  };
  for (const g of Object.values(shapes)) g.deleteAttribute('uv');
  return shapes;
}
export const FINE = unitShapes(true);
const PLAIN = unitShapes(false);
const BLOB = new THREE.SphereGeometry(0.5, 8, 6), BLOB_PLAIN = new THREE.SphereGeometry(0.5, 6, 4);
const LIPS = new THREE.TorusGeometry(0.5, 0.17, 6, 12).rotateX(Math.PI / 2), LIPS_PLAIN = new THREE.TorusGeometry(0.5, 0.17, 4, 7).rotateX(Math.PI / 2);
/** An ear: a shallow cup open along +y, with a rim. */
const CUP = lathe([[0.06, -0.5], [0.2, -0.42], [0.36, -0.22], [0.47, 0.08], [0.5, 0.36], [0.46, 0.5], [0.4, 0.4], [0.3, 0.12], [0.16, -0.1], [0, -0.16]], 12);
/** A claw: a curved, pointed hook along +y, bent toward +x. */
export const CLAW = (() => {
  const g = lathe([[0, -0.5], [0.3, -0.4], [0.32, -0.1], [0.24, 0.2], [0.12, 0.42], [0, 0.5]], 6);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) { const t = pos.getY(i) + 0.5; pos.setX(i, pos.getX(i) + 0.35 * t * t); }
  g.computeVertexNormals();
  return g;
})();
/** A lobe: a ball whose surface folds, as a brain's does. */
const FOLDS = (() => {
  const g = new THREE.SphereGeometry(0.5, 18, 14);
  const pos = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + 0.07 * Math.sin(v.x * 23 + Math.sin(v.y * 17) * 2) * Math.cos(v.z * 19 + v.y * 9);
    pos.setXYZ(i, v.x * k, v.y * k * 0.85, v.z * k);
  }
  g.computeVertexNormals();
  return g;
})();
const RIB = new THREE.TorusGeometry(0.5, 0.07, 5, 14).rotateX(Math.PI / 2);
for (const g of [BLOB, BLOB_PLAIN, LIPS, LIPS_PLAIN, CUP, CLAW, FOLDS, RIB]) if (g.attributes.uv) g.deleteAttribute('uv');

/** What stands for each unit shape in a body seen from afar: about a tenth of the triangles. A shape not in here is too fine to be seen from there, and is left out. */
const FAR = (() => {
  const round = 6;
  const blade = lathe([[0, -0.5], [0.42, -0.1], [0.32, 0.28], [0, 0.5]], 4).scale(1, 1, 0.2);
  blade.computeVertexNormals();
  const shapes: Record<Shape, THREE.BufferGeometry> = {
    sphere: new THREE.SphereGeometry(0.5, 7, 5),
    cube: new THREE.BoxGeometry(0.94, 0.94, 0.94),
    cone: lathe([[0, -0.5], [0.49, -0.4], [0.3, 0.1], [0, 0.5]], round),
    cylinder: lathe([[0, -0.5], [0.48, -0.44], [0.48, 0.44], [0, 0.5]], round),
    capsule: lathe([[0, -0.5], [0.38, -0.3], [0.38, 0.3], [0, 0.5]], round),
    disc: lathe([[0, -0.16], [0.49, 0], [0, 0.16]], 7),
    blade,
  };
  // (with an index and no uv, as every other shape)
  const nub = mergeVertices(new THREE.OctahedronGeometry(0.5, 0).deleteAttribute('uv').deleteAttribute('normal'));
  nub.computeVertexNormals();
  for (const g of Object.values(shapes)) g.deleteAttribute('uv');
  const far = new Map<THREE.BufferGeometry, THREE.BufferGeometry>([[BLOB, nub], [BLOB_PLAIN, nub], [CUP, shapes.cone], [FOLDS, shapes.sphere]]);
  for (const from of [FINE, PLAIN]) for (const [name, g] of Object.entries(from)) far.set(g, shapes[name as Shape]);
  return far;
})();

export interface Tissue {
  color: THREE.Color;
  /** How strongly it glows in its own colour. */
  glow: number;
  roughness: number;
  /** What the glow follows: 0 nothing (steady), 1 the body's energy, 2 daylight, 3 darkness (a lantern), 4 thought (a lobe). */
  follows: 0 | 1 | 2 | 3 | 4;
  /** Soft tissue, which wears the lineage's pattern (see `displayUniforms`). */
  soft?: boolean;
}

export const hsl = (h: number, s: number, l: number) => new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l);
/** A hue part of the way from `a` toward `b`, the short way round the circle. */
const toward = (a: number, b: number, k: number) => a + ((((b - a) % 1) + 1.5) % 1 - 0.5) * k;

/** The tissues of one lineage. Its colour runs through all of them, but each organ is its own material. */
export function tissues(hue: number): Record<BaseRole | 'flesh' | 'pupil' | 'lips' | 'foot' | 'stalk' | 'band' | 'claw' | 'hollow', Tissue> {
  return {
    core: { color: hsl(hue, 0.7, 0.52), glow: 1.1, roughness: 0.3, follows: 1, soft: true },
    flesh: { color: hsl(hue, 0.5, 0.4), glow: 0.05, roughness: 0.5, follows: 0, soft: true },
    // a light organ is the colour of the light its lineage drinks (kin share light; other colours don't), a touch toward leaf green
    photo: { color: hsl(toward(0.29, hue, 0.82), 0.78, 0.4), glow: 0.5, roughness: 0.45, follows: 2 },
    armor: { color: hsl(hue, 0.14, 0.7), glow: 0, roughness: 0.95, follows: 0 },
    mouth: { color: hsl(0.985, 0.7, 0.16), glow: 0, roughness: 0.25, follows: 0 },
    lips: { color: hsl(0.0, 0.62, 0.42), glow: 0.05, roughness: 0.35, follows: 0 },
    eye: { color: new THREE.Color(0.92, 0.94, 0.96), glow: 0.12, roughness: 0.08, follows: 0 },
    pupil: { color: new THREE.Color(0.015, 0.015, 0.03), glow: 0, roughness: 0.05, follows: 0 },
    store: { color: hsl(0.09, 0.92, 0.5), glow: 0.9, roughness: 0.25, follows: 1 },
    flagellum: { color: hsl(hue, 0.35, 0.64), glow: 0.04, roughness: 0.6, follows: 0, soft: true },
    leg: { color: hsl(hue, 0.32, 0.3), glow: 0, roughness: 0.8, follows: 0, soft: true },
    foot: { color: hsl(hue, 0.25, 0.16), glow: 0, roughness: 0.9, follows: 0 },
    // a lantern: the lineage's own colour, made light; it shines in the dark and pulses slowly
    lantern: { color: hsl(hue, 1, 0.5), glow: 3.0, roughness: 0.15, follows: 3 },
    stalk: { color: hsl(hue, 0.4, 0.34), glow: 0.04, roughness: 0.6, follows: 0, soft: true },
    // an ear: a pale, soft cup with a dark hollow
    ear: { color: hsl(0.06, 0.38, 0.76), glow: 0.02, roughness: 0.55, follows: 0 },
    hollow: { color: hsl(0.02, 0.45, 0.2), glow: 0, roughness: 0.7, follows: 0 },
    // a voice: a taut, glossy sac in a deep violet, banded like a throat
    voice: { color: hsl(0.8, 0.55, 0.42), glow: 0.12, roughness: 0.2, follows: 1 },
    band: { color: hsl(0.8, 0.3, 0.16), glow: 0, roughness: 0.5, follows: 0 },
    // a grip: dark, hard chitin, paler at the tips
    grip: { color: hsl(hue, 0.18, 0.22), glow: 0, roughness: 0.4, follows: 0 },
    claw: { color: hsl(0.1, 0.25, 0.72), glow: 0, roughness: 0.3, follows: 0 },
    // a float is drawn in its own see-through material (see `bladderMaterial`); this is the neck it hangs from
    float: { color: hsl(hue, 0.3, 0.6), glow: 0.05, roughness: 0.3, follows: 0 },
    // a root: thin pale cords
    root: { color: hsl(0.07, 0.32, 0.66), glow: 0, roughness: 0.85, follows: 0 },
    // a lobe: a folded, rosy kernel that pulses while the being thinks
    lobe: { color: hsl(0.86, 0.7, 0.6), glow: 1.2, roughness: 0.35, follows: 4 },
  };
}

/** The tissue of a granted organ: its kind's own colour and glow, steady (its look is what marks it as new). */
function grantTissue(look: Look): Tissue {
  return { color: hsl(look.hue, 0.85, 0.55), glow: 0.3 + look.glow * 2.2, roughness: 0.3, follows: 0 };
}

const UP = new THREE.Vector3(0, 1, 0), AHEAD = new THREE.Vector3(0, 0, 1);

/**
 * How a part moves. Two things at once:
 *  - its own stroke (`kind` 1 a tail's wave, 2 a leg's step, 3 a wing's beat), which runs along `t` (0 at the root, 1 at the tip);
 *  - the wave of the chain it is a segment of, or rides on, which runs along `u` (0 at the chain's root, 1 at its tip).
 * `t` and `u` run along the part itself (from `t0` over `dt`), so a chain bends smoothly through its segments;
 * what hangs off a moving part has `dt` 0 and is carried, whole, by the place it hangs from.
 */
export interface Motion {
  kind: 0 | 1 | 2 | 3; phase: number; amp: number; axis: THREE.Vector3; swing: THREE.Vector3; t0: number; dt: number;
  wave: THREE.Vector3; waveAmp: number; wavePhase: number; u0: number; du: number;
}
const STILL: Motion = { kind: 0, phase: 0, amp: 0, axis: UP, swing: UP, t0: 0, dt: 0, wave: UP, waveAmp: 0, wavePhase: 0, u0: 0, du: 0 };
/** How many radians of a wave a whole chain holds at once. */
const WAVE_TURNS = 3.6;

/**
 * One piece of a body: a unit shape, optionally reshaped along its length (`profile`: width at 0 root .. 1 tip),
 * placed by `matrix`, in one tissue (or shading from one to another along its length). `along` says the piece
 * runs the length of its part, so the part's motion runs along it; other pieces are carried at `at`.
 */
export function piece(
  unit: THREE.BufferGeometry, matrix: THREE.Matrix4, tissue: Tissue, motion: Motion = STILL, along = false, at = 0.5,
  profile?: (t: number) => number, tip?: Tissue,
): THREE.BufferGeometry {
  const g = unit.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const n = pos.count;
  const color = new Float32Array(n * 3), tissueAttr = new Float32Array(n * 3), anim = new Float32Array(n * 4), soft = new Float32Array(n);
  const axis = new Float32Array(n * 3), swing = new Float32Array(n * 3), wave = new Float32Array(n * 4), waveDir = new Float32Array(n * 3);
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
    soft[i] = tissue.soft ? 1 - blend : 0;
    const run = along ? t : at;
    anim.set([motion.kind, motion.phase, motion.t0 + motion.dt * run, motion.amp], i * 4);
    axis.set([motion.axis.x, motion.axis.y, motion.axis.z], i * 3);
    swing.set([motion.swing.x, motion.swing.y, motion.swing.z], i * 3);
    wave.set([motion.u0 + motion.du * run, motion.waveAmp, motion.wavePhase, WAVE_TURNS], i * 4);
    waveDir.set([motion.wave.x, motion.wave.y, motion.wave.z], i * 3);
  }
  if (profile) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('aTissue', new THREE.BufferAttribute(tissueAttr, 3));
  g.setAttribute('aSoft', new THREE.BufferAttribute(soft, 1));
  g.setAttribute('aAnim', new THREE.BufferAttribute(anim, 4));
  g.setAttribute('aAxis', new THREE.BufferAttribute(axis, 3));
  g.setAttribute('aSwing', new THREE.BufferAttribute(swing, 3));
  g.setAttribute('aWave', new THREE.BufferAttribute(wave, 4));
  g.setAttribute('aWaveDir', new THREE.BufferAttribute(waveDir, 3));
  // where it rests, and what it is covered in (see creature/form.ts): plain pieces are bare skin
  const rest = new Float32Array(n * 4), cover = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { rest.set([pos.getX(i), pos.getY(i), pos.getZ(i), 0], i * 4); cover.set([tissue.soft ? 0.8 : 0.2, 0.2, 0, 1], i * 4); }
  g.setAttribute('aRest', new THREE.BufferAttribute(rest, 4));
  g.setAttribute('aCover', new THREE.BufferAttribute(cover, 4));
  return g;
}

export const vec = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2]);
/** Place a unit shape at `at`: its long axis along `dir`, its width (x) along `lat`, sized sx, sy, sz. */
export function place(at: THREE.Vector3, dir: THREE.Vector3, lat: THREE.Vector3, sx: number, sy: number, sz: number): THREE.Matrix4 {
  const z = new THREE.Vector3().crossVectors(lat, dir);
  if (z.lengthSq() < 0.5) return new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromUnitVectors(UP, dir), new THREE.Vector3(sx, sy, sz));
  const x = new THREE.Vector3().crossVectors(dir, z.normalize()); // (square, whatever the two were)
  return new THREE.Matrix4().makeBasis(x, dir, z).scale(new THREE.Vector3(sx, sy, sz)).setPosition(at);
}

/** The motions of every part of a body: who waves, who steps, and who is carried by whom. */
export function motions(parts: PlacedPart[]): Motion[] {
  // how long each chain is, root to tip
  const reach = new Map<number, number>();
  for (const p of parts) {
    if (p.chain < 0) continue;
    const on = parts[p.parent];
    reach.set(p.chain, (reach.get(p.chain) ?? p.size * 0.5) + (p.seg > 0 && on ? Math.hypot(p.pos[0] - on.pos[0], p.pos[1] - on.pos[1], p.pos[2] - on.pos[2]) : p.size * 0.5));
  }
  const out: Motion[] = [];
  parts.forEach((p, i) => {
    const on = p.parent >= 0 ? out[p.parent] : undefined, above = p.parent >= 0 ? parts[p.parent] : undefined;
    // by default a part is carried by what it hangs off: the place it hangs from moves, and it goes along whole
    const m: Motion = on
      ? { ...on, t0: on.t0 + on.dt * 0.75, dt: 0, u0: on.u0 + on.du * 0.5, du: 0 }
      : { ...STILL };
    const dir = vec(p.dir), s = p.size;
    const sameChain = !!above && p.chain >= 0 && above.chain === p.chain;
    // where along the body it sits, for the timing of a gait: the segment of the nearest chain above it
    let row = 0;
    for (let a = above; a; a = a.parent >= 0 ? parts[a.parent] : undefined) if (a.chain >= 0 && a.chain !== p.chain) { row = a.seg; break; }
    if (p.role === 'leg') {
      // a leg steps: it swings fore and aft from its hip and lifts as it comes forward. A jointed leg is one leg.
      if (sameChain && on && on.kind === 2) {
        Object.assign(m, { kind: 2, phase: on.phase, amp: on.amp, axis: on.axis, swing: on.swing, t0: p.seg / p.len, dt: 1 / p.len });
      } else {
        const fore = AHEAD.clone().addScaledVector(dir, -AHEAD.dot(dir));
        if (fore.lengthSq() < 0.05) fore.copy(vec(p.lat));
        const long = p.chain >= 0 ? reach.get(p.chain)! : s * 1.9;
        Object.assign(m, {
          kind: 2, axis: dir, swing: fore.normalize(), amp: Math.min(0.9, long * 0.3), dt: p.chain >= 0 ? 1 / p.len : 1, t0: 0,
          // left against right, each pair a beat behind the one in front, and round a ring in turn; legs on their own each keep their own time
          phase: p.side || p.ring >= 0 || row ? (p.side < 0 ? Math.PI : 0) + row * 1.25 + (p.ring >= 0 ? (p.ring * Math.PI * (p.spokes % 2 ? 2 : 1)) / Math.max(1, p.spokes % 2 ? p.spokes : 1) : 0) : i * 1.7,
        });
      }
    } else if (p.chain >= 0) {
      if (sameChain && on && on.du > 0) {
        // the next segment of a chain that waves
        Object.assign(m, { u0: p.seg / p.len, du: 1 / p.len });
      } else if (sameChain && on && on.kind === 1) {
        Object.assign(m, { t0: p.seg / p.len, dt: 1 / p.len });
      } else if (!on || on.waveAmp === 0) {
        // the root of a chain nothing above it is waving: a wave runs down it, wide for a tail, a slow sway for anything else
        const long = reach.get(p.chain)!;
        Object.assign(m, { wave: vec(p.lat), waveAmp: long * (p.role === 'flagellum' ? 0.24 : 0.07), wavePhase: p.rank * 0.9, u0: 0, du: 1 / p.len });
      } else if (p.role === 'flagellum') {
        // a tail that hangs off a waving chain: carried by it, and waving for itself
        Object.assign(m, { kind: 1, phase: p.rank * 0.9, amp: reach.get(p.chain)! * 0.2, swing: vec(p.lat), axis: dir, t0: 0, dt: 1 / p.len });
      }
    } else if (p.role === 'flagellum') {
      Object.assign(m, { kind: 1, phase: p.side || p.ring >= 0 ? p.rank * 0.9 : i * 1.7, amp: s * 0.75, swing: vec(p.lat), axis: dir, t0: 0, dt: 1 });
    }
    // a wing (a plate held face to the sky, off the midline) beats about the body's long axis, both sides together; what hangs off it goes with it
    if (m.kind === 0 && wingOf(p) > 0 && Math.abs(p.pos[0]) > 0.2) Object.assign(m, { kind: 3, amp: 0.55, phase: 0 });
    out.push(m);
  });
  return out;
}

/** The whole body as one geometry: the grown body, or the body at a stage of its growing up. `only` picks which organs are built (see flesh.ts); `far` builds it plain, to be seen from a distance. */
export function bodyGeometry(genome: Genome, stage = ADULT, only?: (role: PlacedPart['role']) => boolean, far = false): THREE.BufferGeometry {
  const parts = layout(genome, stage);
  const skin = tissues(genome.hue);
  const move = motions(parts);
  const out: THREE.BufferGeometry[] = [], bladders: THREE.BufferGeometry[] = [], grips: THREE.Vector3[] = [];
  // seen from afar, every piece is swapped for the plainest shape that keeps the outline, and the smallest are left out
  const put = (to: THREE.BufferGeometry[], unit: THREE.BufferGeometry, ...rest: Parameters<typeof piece> extends [unknown, ...infer R] ? R : never) => {
    const shape = far ? FAR.get(unit) : unit;
    if (shape) to.push(piece(shape, ...rest));
  };
  // a body of many parts is built from plainer pieces: it is the many that reads, not the finish of each
  const many = parts.length > 24 ? 2 : parts.length > 12 ? 1.4 : 1;
  parts.forEach((p: PlacedPart, i) => {
    if (only && !only(p.role)) return;
    const s = p.size, m = move[i];
    const fine = s / many >= 0.4;
    const unit = (fine ? FINE : PLAIN)[p.shape];
    const at = vec(p.pos);
    const root = i === 0 || p.parent < 0;
    const dir = root ? UP.clone() : vec(p.dir).normalize();
    if (dir.lengthSq() < 0.5) dir.copy(UP);
    const lat = root ? new THREE.Vector3(1, 0, 0) : vec(p.lat);
    const rise = new THREE.Vector3().crossVectors(lat, dir); // the third way: up, for a part that lies level
    const last = p.chain < 0 || !parts.some((q) => q.parent === i && q.chain === p.chain); // the tip of its chain, or no chain at all
    const flat = p.shape === 'disc', thin = p.shape === 'blade';
    switch (p.role) {
      case 'core':
        put(out, unit, place(at, dir, lat, s, s, s), skin.core, m);
        break;
      case 'photo':
        if (thin) {
          // a leaf: long the way it grows, its face to the sky
          put(out, unit, place(at.clone().addScaledVector(dir, s * 0.35), dir, lat, s * 1.05, s * 1.7, s * 1.1), skin.photo, m, true);
        } else {
          // a pad turned to the light: flat along the way it grows, wide across it
          put(out, unit, place(at, dir, lat, s * (flat ? 1.45 : 1.3), s * (flat ? 0.75 : 0.32), s * (flat ? 1.45 : 1.3)), skin.photo, m);
        }
        break;
      case 'armor':
        // a plate: wider than it is thick (a blade of it is a spine)
        if (thin) put(out, unit, place(at.clone().addScaledVector(dir, s * 0.25), dir, lat, s * 0.7, s * 1.5, s * 1.4), skin.armor, m, true);
        else put(out, unit, place(at, dir, lat, s * (flat ? 1.35 : 1.15), s * (flat ? 1.5 : 0.6), s * (flat ? 1.35 : 1.15)), skin.armor, m);
        break;
      case 'store':
        // (a capsule of it is a segment of trunk, long the way the body grows)
        put(out, unit, place(at, dir, lat, s * (thin ? 0.9 : 1), s * (p.shape === 'capsule' ? 1.2 : flat ? 2 : 1), s * (thin ? 2.5 : 1)), skin.store, m, p.chain >= 0);
        break;
      case 'eye': {
        put(out, (fine ? FINE : PLAIN).sphere, place(at, dir, lat, s, s, s), skin.eye, m);
        put(out, fine ? BLOB : BLOB_PLAIN, place(at.clone().addScaledVector(dir, s * 0.3), dir, lat, s * 0.52, s * 0.5, s * 0.52), skin.pupil, m);
        break;
      }
      case 'mouth': {
        put(out, unit, place(at, dir, lat, s, flat ? s * 2.2 : s, thin ? s * 3 : s), skin.mouth, m);
        put(out, fine ? LIPS : LIPS_PLAIN, place(at.clone().addScaledVector(dir, s * 0.36), dir, lat, s * 0.72, s * 0.72, s * 0.72), skin.lips, m);
        break;
      }
      case 'flagellum': {
        if (thin) {
          // a fin: a blade standing on edge, so it cuts the water the way the tail waves
          const len = s * (last ? 2.2 : 1.5);
          put(out, unit, place(at.clone().addScaledVector(dir, len * 0.5 - s * 0.4), dir, rise, s * 1.5, len, s * 0.9), skin.flagellum, m, true, 0.5);
        } else if (last) {
          // a tail, or the tip of one: long, tapering to a point
          const len = s * 2.4;
          put(out, unit, place(at.clone().addScaledVector(dir, len * 0.5 - s * 0.35), dir, lat, s * 0.8, len, s * 0.8), skin.flagellum, m, true, 0.5, (t) => 1 - 0.8 * t * t);
        } else {
          // a segment of a jointed tail: it reaches the next one
          put(out, unit, place(at, dir, lat, s * 0.8, s * 1.3, s * 0.8), skin.flagellum, m, true);
        }
        break;
      }
      case 'lantern': {
        // a bulb on a short stalk, standing out from the body
        put(out, (fine ? FINE : PLAIN).capsule, place(at.clone().addScaledVector(dir, s * 0.15), dir, lat, s * 0.28, s * 0.9, s * 0.28), skin.stalk, m, true);
        put(out, (fine ? FINE : PLAIN).sphere, place(at.clone().addScaledVector(dir, s * 0.65), dir, lat, s * 0.78, s * 0.86, s * 0.78), skin.lantern, m);
        break;
      }
      case 'ear':
        // a cupped dish, open the way it faces
        put(out, CUP, place(at.clone().addScaledVector(dir, s * 0.1), dir, lat, s * 1.25, s * 0.75, s * 1.25), skin.ear, m);
        put(out, fine ? BLOB : BLOB_PLAIN, place(at.clone().addScaledVector(dir, -s * 0.12), dir, lat, s * 0.34, s * 0.2, s * 0.34), skin.hollow, m);
        break;
      case 'voice':
        // a banded sac, swollen like a throat
        put(out, (fine ? FINE : PLAIN).sphere, place(at, dir, lat, s * 1.05, s * 1.3, s * 1.05), skin.voice, m);
        for (const k of [-0.3, 0.05, 0.38]) put(out, RIB, place(at.clone().addScaledVector(dir, s * k), dir, lat, s * (1.02 - Math.abs(k) * 0.6), s, s * (1.02 - Math.abs(k) * 0.6)), skin.band, m);
        break;
      case 'grip': {
        // an arm, and a pair of claws that close on what it holds
        const arm = s * 1.1;
        put(out, (fine ? FINE : PLAIN).capsule, place(at.clone().addScaledVector(dir, arm * 0.3), dir, lat, s * 0.42, arm, s * 0.42), skin.grip, m, true);
        const tip = at.clone().addScaledVector(dir, arm * 0.78);
        put(out, CLAW, place(tip.clone().addScaledVector(lat, s * 0.16), dir, lat, s * 0.42, s * 0.9, s * 0.3), skin.grip, m, false, 1, undefined, skin.claw);
        put(out, CLAW, place(tip.clone().addScaledVector(lat, -s * 0.16), dir, lat.clone().negate(), s * 0.42, s * 0.9, s * 0.3), skin.grip, m, false, 1, undefined, skin.claw);
        grips.push(tip.addScaledVector(dir, s * 0.35));
        break;
      }
      case 'float':
        // the bladder itself goes in the see-through mesh; here only the neck that holds it
        put(out, fine ? BLOB : BLOB_PLAIN, place(at.clone().addScaledVector(dir, -s * 0.35), dir, lat, s * 0.32, s * 0.4, s * 0.32), skin.float, m);
        put(bladders, (fine ? FINE : PLAIN)[p.shape === 'disc' || p.shape === 'blade' ? 'sphere' : p.shape], place(at, dir, lat, s * 1.08, s * 1.12, s * 1.08), skin.float, STILL);
        break;
      case 'root': {
        // a spray of thin cords, reaching down and out
        // (they splay wide, so that on the ground they read as roots spreading into it, not legs standing on it)
        const down = new THREE.Vector3(0, -1, 0).lerp(dir, 0.35).normalize();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + i;
          const way = down.clone().multiplyScalar(0.28).add(new THREE.Vector3(Math.cos(a), 0, Math.sin(a))).normalize();
          const len = s * (2.4 + 0.7 * Math.sin(a * 3));
          put(out, PLAIN.capsule, place(at.clone().addScaledVector(way, len * 0.45), way, lat, s * 0.15, len, s * 0.15), skin.root, STILL, true, 0.5, (t) => 1 - 0.8 * t);
        }
        put(out, fine ? BLOB : BLOB_PLAIN, place(at, dir, lat, s * 0.45, s * 0.4, s * 0.45), skin.root, m);
        break;
      }
      case 'lobe':
        put(out, FOLDS, place(at, dir, lat, s * 1.1, s * 1.1, s * 1.1), skin.lobe, m);
        break;
      case 'leg': {
        if (last) {
          // a leg, or the last length of a jointed one: thin, with a dark foot (and a knee half way down, if it is all there is of the leg)
          const len = s * (p.chain >= 0 ? 1.5 : 1.9), knee = p.chain >= 0 ? 0 : 0.28;
          const profile = (t: number) => 0.5 + knee * Math.exp(-(((t - 0.5) / 0.1) ** 2)) + 0.45 * Math.max(0, (t - 0.82) / 0.18) - 0.12 * t;
          put(out, unit, place(at.clone().addScaledVector(dir, len * 0.5 - s * 0.45), dir, lat, s * 0.62, len, s * 0.62), skin.leg, m, true, 0.5, profile, skin.foot);
        } else {
          // a length of a jointed leg: it ends in the knee the next length hangs from
          put(out, unit, place(at, dir, lat, s * 0.5, s * 1.3, s * 0.5), skin.leg, m, true, 0.5, (t) => 0.62 + 0.38 * Math.exp(-(((t - 0.92) / 0.12) ** 2)));
        }
        break;
      }
      default: {
        // a granted organ, drawn from the look of its kind; a husk (its grant gone) is a nub of flesh
        const kind = kindOf(p.role);
        const U = fine ? FINE : PLAIN;
        if (!kind) {
          put(out, U.sphere, place(at, dir, lat, s * 0.7, s * 0.6, s * 0.7), skin.flesh, m);
          break;
        }
        const t = grantTissue(kind.look);
        switch (kind.look.form) {
          case 'spike':
            // a long point, standing out the way it grows
            put(out, U.cone, place(at.clone().addScaledVector(dir, s * 0.6), dir, lat, s * 0.5, s * 1.7, s * 0.5), t, m, true);
            break;
          case 'frond':
            // a feathery blade, longer than a leaf
            put(out, U.blade, place(at.clone().addScaledVector(dir, s * 0.6), dir, lat, s * 1.2, s * 2, s * 1.2), t, m, true, 0.5, (k) => 0.6 + 0.4 * Math.sin(k * Math.PI));
            break;
          case 'bulb':
            // a bright bulb on a thin stalk
            put(out, U.capsule, place(at.clone().addScaledVector(dir, s * 0.3), dir, lat, s * 0.22, s * 1.1, s * 0.22), skin.stalk, m, true);
            put(out, U.sphere, place(at.clone().addScaledVector(dir, s * 0.95), dir, lat, s * 0.7, s * 0.7, s * 0.7), t, m);
            break;
          case 'ridge':
            // a low crest with a row of nubs along it
            put(out, U.capsule, place(at, dir, lat, s * 0.6, s * 0.5, s * 1.4), t, m);
            for (const k of [-0.45, 0, 0.45]) put(out, U.cone, place(at.clone().addScaledVector(rise, s * k).addScaledVector(dir, s * 0.35), dir, lat, s * 0.3, s * 0.55, s * 0.3), t, m);
            break;
          case 'whorl':
            // rings round a disc, like gills that drink the water
            put(out, U.disc, place(at.clone().addScaledVector(dir, s * 0.1), dir, lat, s * 1.1, s * 0.3, s * 1.1), t, m);
            for (const k of [0.25, 0.55]) put(out, RIB, place(at.clone().addScaledVector(dir, s * k), dir, lat, s * (1.4 - k), s * 1.4, s * (1.4 - k)), t, m);
            break;
          case 'veil':
            // a thin, wide skin held out from the body
            put(out, U.disc, place(at.clone().addScaledVector(dir, s * 0.3), dir, lat, s * 1.9, s * 0.12, s * 1.9), t, m, true);
            break;
        }
        break;
      }
    }
    // flesh where this part grows out of its parent, so the two read as one body
    if (!root && parts[p.parent]) {
      const parent = parts[p.parent];
      const r = Math.min(parent.size, s) * (p.role === 'flagellum' || p.role === 'leg' ? 0.62 : 0.8);
      const joint = vec(parent.pos).addScaledVector(dir, parent.size * 0.42);
      put(out, fine ? BLOB : BLOB_PLAIN, place(joint, dir, lat, r, r * 0.9, r), skin.flesh, m, false, 0);
    }
  });
  const merged = mergeGeometries(out, false)!;
  for (const g of out) g.dispose();
  merged.computeBoundingSphere();
  // how far below its core the body hangs: where its feet are, if it has any
  let low = 0;
  for (const p of parts) low = Math.max(low, -p.pos[1] + p.size * (p.role === 'leg' && p.dir[1] < -0.3 ? 1.2 : 0.5));
  merged.userData.low = low;
  // the see-through bladders of a float, and where a grip holds what it carries
  merged.userData.bladder = bladders.length ? mergeGeometries(bladders, false) : undefined;
  for (const g of bladders) g.dispose();
  merged.userData.grip = grips[0];
  return merged;
}

const VERTEX_HEAD = /* glsl */ `
  attribute vec3 aTissue;
  attribute vec4 aAnim;
  attribute vec3 aAxis;
  attribute vec3 aSwing;
  attribute vec4 aWave;
  attribute vec3 aWaveDir;
  attribute float aSoft;
  ${SKIN.VERTEX_HEAD}
  uniform float uTime;
  uniform vec4 uBody; // how well fed 0..1, speed, a phase of its own, daylight 0..1
  uniform vec4 uOrgan; // how dark it is where it is 0..1 (a lantern shines), how hard it is thinking 0..1 (a lobe shines), speaking 0..1, singing 0..1
  uniform vec4 uFly; // in the air (see sim/flight.ts): how hard its wings beat 0..1, how much it holds them out to glide 0..1
  varying vec3 vTissue;
  varying vec3 vSkin; // where on the body, before it moves: the pattern stays on the tissue
  varying float vSoft;
`;
const VERTEX_MOVE = /* glsl */ `
  vTissue = aTissue;
  ${SKIN.VERTEX_READ}
  vSkin = position;
  vSoft = aSoft;
  float go = min(1.0, uBody.y);
  if (aAnim.x > 3.5) {
    // an eyelid: it turns about the line between the eye's corners. Eyes close for a moment every few seconds, and droop when the body starves
    float since = mod(uTime + uBody.z * 3.1, 3.4 + sin(uBody.z * 7.0) * 1.2), blink = max(smoothstep(0.0, 0.07, since) * smoothstep(0.24, 0.1, since), 0.45 * (1.0 - smoothstep(0.05, 0.3, uBody.x)));
    float turn = -aAnim.w * blink;
    vec3 arm = transformed - aSwing;
    transformed = aSwing + arm * cos(turn) + cross(aAxis, arm) * sin(turn) + aAxis * dot(aAxis, arm) * (1.0 - cos(turn));
  }
  if (aWave.y > 0.0) {
    // a chain: a wave runs down it, wider toward the tip, harder when the body moves; what hangs off it is carried
    float u = aWave.x;
    float w = sin(uTime * (2.6 + go * 5.0) + uBody.z + aWave.z - u * aWave.w);
    transformed += aWaveDir * w * aWave.y * u * (0.3 + 0.7 * go);
  }
  if (aAnim.x > 0.5) {
    float t = aAnim.z;
    if (aAnim.x > 2.5) {
      // (a wing: below)
    } else if (aAnim.x < 1.5) {
      // a tail: a wave runs down it, wider toward the tip, harder when swimming
      float w = sin(uTime * (4.0 + go * 6.0) + uBody.z + aAnim.y - t * 3.4);
      transformed += aSwing * w * aAnim.w * t * t * (0.3 + 0.7 * go);
    } else {
      // a leg: swings from the hip, more below the knee, and lifts as it comes forward
      float a = uTime * (3.0 + go * 7.0) + uBody.z + aAnim.y;
      float swing = sin(a) * (0.06 + 0.94 * go);
      transformed += aSwing * swing * aAnim.w * t * (1.0 + max(0.0, t - 0.5) * 1.4);
      transformed -= aAxis * max(0.0, cos(a)) * go * aAnim.w * 0.5 * smoothstep(0.4, 1.0, t);
    }
  }
  if (aAnim.x > 2.5 && aAnim.x < 3.5) {
    // a wing: beats about the body's long axis while it flies on its wings, the tips furthest (uFly.x),
    // and is held out still and a little raised while it glides (uFly.y)
    float reach = abs(position.x);
    float beat = sin(uTime * 11.0 + uBody.z);
    transformed.y += reach * aAnim.w * (beat * uFly.x + 0.18 * uFly.y);
    transformed.x *= 1.0 - 0.08 * uFly.x * abs(beat);
  }
`;
const FRAGMENT_HEAD = /* glsl */ `
  uniform float uTime;
  uniform vec4 uBody;
  uniform vec4 uOrgan;
  uniform vec4 uHide; // its covering: which hide, how often it repeats, how strongly it stands out, how wet (creature/skin.ts)
  uniform vec4 uSkin; // which figure its marks make, a number of its own, how narrow its pupils are, hair
  uniform vec4 uInk; // the colour of the marks, and how strongly they show (0 for a plain body)
  varying vec3 vTissue;
  varying vec3 vSkin;
  varying float vSoft;
  uniform float uLookSkin, uLookDay, uLookDry;
  uniform vec3 uLookSun, uLookGlow;
  vec3 skinColor;
  float inked;
  ${SKIN.FRAGMENT_HEAD}
  uniform float uThere; // how much of it is there yet, 0..1 (a body in full detail fades in)
`;

const time = { value: 0 };
/** Values each body hands its shader, as vec4s: how it is (uBody), its organs, its wings, its covering, its ink and its skin. */
const BODY_SLOTS = 6;
/** Texels in a row of the batch's data texture. */
const BODY_DATA_WIDTH = 1024;
/** Advance every body's clock. */
export function setBodyTime(seconds: number) {
  time.value = seconds;
}

/**
 * What a lineage's skin tells the shader: its covering, its marks (which figure they make, see sim/mate.ts
 * for how bold), and the ink they are drawn in.
 */
export function displayUniforms(genome: Genome): { hide: THREE.Vector4; ink: THREE.Vector4; skin: THREE.Vector4 } {
  const d = genome.display ?? sanitizeDisplay(undefined, genome.hue), k = skin(genome), ink = k.pigments.mark;
  const strength = Math.min(1, (0.3 + 0.7 * d.ornament) * (0.7 + 0.8 * Math.abs(d.pattern[3] - 0.5)));
  return {
    hide: new THREE.Vector4(k.hide, k.scale, k.relief, k.wet), ink: new THREE.Vector4(ink.r, ink.g, ink.b, strength),
    skin: new THREE.Vector4(k.genes.figure, k.genes.tone, d.pattern[0], k.hair),
  };
}

/** The most layers a coat of hair is drawn in, close to. */
const HAIR_LAYERS = 20;
const hairEye = new THREE.Vector3(), hairAt = new THREE.Vector3();
/**
 * Hair on a skin in detail: the same skin drawn again in layers, each a little further out, of which only the hairs are kept.
 * Fewer layers from further off, and none at all from where a hair could not be seen.
 */
function hairOn(on: THREE.Mesh, material: THREE.MeshStandardMaterial, long: number, uniform: { value: THREE.Vector2 }): THREE.Mesh | undefined {
  const from = on.geometry, skinEnd = from.userData.hide as number | undefined;
  if (!long || !skinEnd) return undefined;
  const g = new THREE.InstancedBufferGeometry();
  for (const [name, a] of Object.entries(from.attributes)) g.setAttribute(name, a);
  g.setIndex(from.index);
  g.setDrawRange(0, skinEnd);
  g.boundingSphere = from.boundingSphere;
  const hair = new THREE.Mesh(g, material);
  hair.receiveShadow = true;
  hair.raycast = () => {};
  hair.onBeforeRender = (_r, _s, camera) => {
    const far = hairEye.setFromMatrixPosition(camera.matrixWorld).distanceTo(hairAt.setFromMatrixPosition(hair.matrixWorld)) - (g.boundingSphere?.radius ?? 0);
    g.instanceCount = uniform.value.y = Math.round(HAIR_LAYERS * Math.min(1, Math.max(0.25, 1.25 - far / 16)));
    uniform.value.x = long;
  };
  on.add(hair);
  return hair;
}

/** One body's own material: its values are uniforms (the bench draws bodies this way). */
function bodyMaterial(state: { value: THREE.Vector4 }, organ: { value: THREE.Vector4 }, fly: { value: THREE.Vector4 }, display: ReturnType<typeof displayUniforms>, there = { value: 1 }, hair?: { value: THREE.Vector2 }): THREE.MeshStandardMaterial {
  const m: THREE.MeshStandardMaterial & { defines?: Record<string, string> } = bodyShader((shader) => {
    if (hair) shader.uniforms.uHair = hair;
    shader.uniforms.uThere = there;
    shader.uniforms.uBody = state;
    shader.uniforms.uOrgan = organ;
    shader.uniforms.uFly = fly;
    shader.uniforms.uHide = { value: display.hide };
    shader.uniforms.uSkin = { value: display.skin };
    shader.uniforms.uInk = { value: display.ink };
  });
  if (hair) m.defines = { ...m.defines, HAIR: '' };
  return m;
}

/**
 * The material all bodies share when they are drawn together (BodyBatch): each body's values are read
 * from a texture, six texels a body, by the index of its instance.
 */
function batchedBodyMaterial(data: { value: THREE.DataTexture }): THREE.MeshStandardMaterial {
  return bodyShader((shader) => { shader.uniforms.uBodyData = data; }, true);
}

/** How a body's values come from the texture (batched) instead of uniforms. */
const BATCH_VERTEX_HEAD = /* glsl */ `
  uniform highp sampler2D uBodyData;
  varying vec4 vBody;
  varying vec4 vOrgan;
  varying vec4 vHide;
  varying vec4 vDress;
  varying vec4 vInk;
  vec4 bodyData(int i, int k) {
    int t = i * ${BODY_SLOTS} + k;
    return texelFetch(uBodyData, ivec2(t % ${BODY_DATA_WIDTH}, t / ${BODY_DATA_WIDTH}), 0);
  }
`;
const BATCH_VERTEX_READ = /* glsl */ `
  {
    int bi = int(getIndirectIndex(gl_DrawID));
    uBody = bodyData(bi, 0); uOrgan = bodyData(bi, 1); uFly = bodyData(bi, 2); 
    vBody = uBody; vOrgan = uOrgan; vHide = bodyData(bi, 3); vInk = bodyData(bi, 4); vDress = bodyData(bi, 5);
  }
`;
const BATCH_FRAGMENT_HEAD = /* glsl */ `
  varying vec4 vBody;
  varying vec4 vOrgan;
  varying vec4 vHide;
  varying vec4 vDress;
  varying vec4 vInk;
  #define uBody vBody
  #define uOrgan vOrgan
  #define uHide vHide
  #define uSkin vDress
  #define uInk vInk
`;
const unUniform = (glsl: string) => glsl.replace(/uniform vec4 (uBody|uOrgan|uHide|uSkin|uFly|uInk);[^\n]*/g, '');

function bodyShader(bind: (shader: THREE.WebGLProgramParametersWithUniforms) => void, batched = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    dressShader(shader);
    bind(shader);
    const vHead = batched ? VERTEX_HEAD.replace(/uniform vec4 (uBody|uOrgan|uFly);/g, 'vec4 $1;') + BATCH_VERTEX_HEAD : VERTEX_HEAD;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vHead}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${batched ? BATCH_VERTEX_READ : ''}${VERTEX_MOVE}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${batched ? BATCH_FRAGMENT_HEAD + unUniform(FRAGMENT_HEAD) : FRAGMENT_HEAD}`)
      // what each place is made of, its marks, and a hungry body dull
      .replace('#include <color_fragment>', `#include <color_fragment>\ninked = 0.0;\n${SKIN.COLOUR}\ndiffuseColor.rgb *= 0.62 + 0.38 * uBody.x;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vTissue.y * hideRough, 0.03, 1.0);')
      // a skin being put on comes in as a scatter of points
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${batched ? '' : '\nif (uThere < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > uThere) discard;'}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SKIN.NORMAL}`)
      .replace('#include <aomap_fragment>', SKIN.LIGHT)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          // the core and the stores beat with how well fed the body is; light organs glow while the sun feeds them
          float beat = 0.82 + 0.18 * sin(uTime * 2.4 + uBody.z);
          float fed = (0.12 + 0.88 * uBody.x) * beat;
          float lit = vTissue.z < 0.5 ? 1.0 : (vTissue.z < 1.5 ? fed : uBody.w * (0.4 + 0.6 * uBody.x));
          // a lantern shines where it is dark, in a slow pulse; a lobe pulses slowly, and shines while the being thinks
          if (vTissue.z > 2.5 && vTissue.z < 3.5) lit = (0.08 + 0.92 * uOrgan.x) * (0.72 + 0.28 * sin(uTime * 1.3 + uBody.z));
          if (vTissue.z > 3.5) lit = (0.18 + 0.12 * sin(uTime * 1.1 + uBody.z)) + uOrgan.y * (1.8 + 0.6 * sin(uTime * 5.0 + uBody.z));
          // (dark marks do not glow: a glowing core shows them as clearly as a dull tail)
          float dim = dot(uInk.rgb, vec3(0.3, 0.59, 0.11)) < 0.3 ? 1.0 - 0.8 * inked : 1.0;
          totalEmissiveRadiance += skinColor * vTissue.x * lit * dim;
          ${SKIN.GLOW}
          // a bold display shines a little where it is marked
          totalEmissiveRadiance += uInk.rgb * inked * max(0.0, uInk.w - 0.55) * 0.9;
          // speaking: patterns of light run along the body, over and over, while it speaks (see sim/voices.ts)
          if (uOrgan.z > 0.001) {
            float run = pow(max(0.0, sin(vSkin.z * 4.0 - uTime * 7.0 + sin(vSkin.x * 3.0 + uTime) * 0.8)), 6.0);
            float ripple = pow(max(0.0, sin(vSkin.y * 6.0 + uTime * 5.0)), 10.0);
            totalEmissiveRadiance += mix(skinColor, vec3(1.0), 0.45) * uOrgan.z * (run * 1.8 + ripple * 0.6);
          }
          // singing in the dusk chorus: the body flashes on the beat
          totalEmissiveRadiance += mix(skinColor, vec3(1.0), 0.25) * uOrgan.w * (0.5 + 0.9 * vSoft + 1.5 * vTissue.x);
        }`);
  };
  m.customProgramCacheKey = () => (batched ? 'emergent-body-9-batched' : 'emergent-body-9');
  return m;
}

/** A float's bladder: clear and taut, tinted with the lineage's colour, catching the light at its edges. */
function bladderMaterial(hue: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: hsl(hue, 0.35, 0.82), roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08,
    transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, emissive: hsl(hue, 0.5, 0.25), emissiveIntensity: 0.25,
  });
}
const CARRIED = new THREE.IcosahedronGeometry(0.22, 0);
const carriedMaterial = new THREE.MeshStandardMaterial({ color: 0xc8ff7a, emissive: 0x6a9a20, roughness: 0.6 });


/**
 * All the world's bodies drawn together: one BatchedMesh holds every body's geometry, so the whole crowd
 * is a handful of draw calls (and one for the sun's shadows) instead of one or two for each body.
 * What differs between bodies frame to frame (how fed, its organs, its wings) goes in a small texture.
 * Bodies near the eye cast shadows; the rest are left out of the shadow pass.
 */
export class BodyBatch {
  readonly mesh: THREE.BatchedMesh;
  /** Which being each instance draws. */
  readonly beingOf = new Map<number, number>();
  private readonly data: { value: THREE.DataTexture };
  /** The floats' bladders: see-through, so drawn apart from the bodies, after them, sorted back to front. */
  readonly bladders: THREE.BatchedMesh;
  private capacity: number;
  private readonly slots: Slots;
  private readonly bladderSlots: Slots;

  constructor(capacity = 2048, vertices = 3 << 18, indices = 3 << 20) {
    this.capacity = capacity;
    this.data = { value: BodyBatch.texture(capacity) };
    this.mesh = new THREE.BatchedMesh(capacity, vertices, indices, batchedBodyMaterial(this.data));
    this.slots = new Slots(this.mesh, vertices, indices);
    const bv = 1 << 17, bi = 1 << 19;
    this.bladders = new THREE.BatchedMesh(1024, bv, bi, batchedBladderMaterial());
    this.bladderSlots = new Slots(this.bladders, bv, bi);
    this.bladders.frustumCulled = false;
    this.bladders.renderOrder = 2;
    this.mesh.frustumCulled = false; // (each body is culled on its own; the batch's own bounds go stale as bodies move)
    this.mesh.castShadow = true;
    // the sun's shadow map covers the whole world: only bodies near the eye are drawn into it
    const shadowPass = this.mesh.onBeforeShadow.bind(this.mesh);
    this.mesh.onBeforeShadow = (...args) => {
      const hidden: number[] = [];
      for (const id of this.shadowless) if (this.mesh.getVisibleAt(id)) { this.mesh.setVisibleAt(id, false); hidden.push(id); }
      shadowPass(...args);
      for (const id of hidden) this.mesh.setVisibleAt(id, true);
    };
  }

  /** Instances that cast no shadow. */
  private readonly shadowless = new Set<number>();
  castsShadow(instanceId: number, on: boolean) {
    if (on) this.shadowless.delete(instanceId);
    else this.shadowless.add(instanceId);
  }

  private static texture(capacity: number): THREE.DataTexture {
    const rows = Math.ceil((capacity * BODY_SLOTS) / BODY_DATA_WIDTH);
    const t = new THREE.DataTexture(new Float32Array(BODY_DATA_WIDTH * rows * 4), BODY_DATA_WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    return t;
  }

  /** Put a body's geometry into the batch. */
  addGeometry(g: THREE.BufferGeometry): number {
    return this.slots.put(g);
  }

  /** Let go of a geometry that no instance draws any more. */
  releaseGeometry(id: number) {
    this.slots.release(id);
  }

  /** Bytes of the bodies' shapes. */
  get bytes() {
    return this.slots.bytes + this.bladderSlots.bytes;
  }

  /** Put a float's bladder into the bladders' batch, tinted with its lineage's colour; returns [geometry, instance]. */
  addBladder(g: THREE.BufferGeometry, hue: number): [number, number] {
    const geometryId = this.bladderSlots.put(g);
    if (this.bladders.instanceCount >= this.bladders.maxInstanceCount) this.bladders.setInstanceCount(this.bladders.maxInstanceCount * 2);
    const instanceId = this.bladders.addInstance(geometryId);
    this.bladders.setColorAt(instanceId, hsl(hue, 0.35, 0.82));
    return [geometryId, instanceId];
  }

  removeBladder(geometryId: number, instanceId: number) {
    this.bladders.deleteInstance(instanceId);
    this.bladderSlots.release(geometryId);
  }

  addInstance(geometryId: number, beingId: number): number {
    if (this.mesh.instanceCount >= this.capacity) this.grow();
    const id = this.mesh.addInstance(geometryId);
    this.beingOf.set(id, beingId);
    return id;
  }

  private grow() {
    const was = this.data.value;
    this.capacity *= 2;
    this.mesh.setInstanceCount(this.capacity);
    const next = BodyBatch.texture(this.capacity);
    (next.image.data as Float32Array).set(was.image.data as Float32Array);
    this.data.value = next;
    was.dispose();
  }

  remove(instanceId: number, geometryId: number) {
    this.mesh.deleteInstance(instanceId);
    this.slots.release(geometryId);
    this.beingOf.delete(instanceId);
    this.shadowless.delete(instanceId);
  }

  /** Set one of an instance's values (slot: 0 body, 1 organs, 2 wings, 3 covering, 4 ink, 5 skin). */
  write(instanceId: number, slot: number, v: THREE.Vector4) {
    v.toArray(this.data.value.image.data as Float32Array, (instanceId * BODY_SLOTS + slot) * 4);
  }

  /** Send this frame's values to the graphics card (once a frame, after every body has been shown). */
  commit() {
    this.data.value.needsUpdate = true;
  }

  dispose() {
    this.mesh.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.bladders.dispose();
    (this.bladders.material as THREE.Material).dispose();
    this.data.value.dispose();
  }
}

/**
 * The geometries of one batch. What a body leaves behind is kept as an empty slot for the next one that
 * fits, so births and deaths write only their own few kilobytes. Moving everything together to make room
 * (repacking) sends the whole buffer to the graphics card again, so it is the last resort, and then the
 * buffer grows too unless a good part of it came free.
 */
class Slots {
  /** Empty slots: the id of the geometry that was there, and what fits. */
  private free: { id: number; v: number; i: number }[] = [];
  private readonly held = new Map<number, { v: number; i: number }>();

  constructor(readonly mesh: THREE.BatchedMesh, private vertices: number, private indices: number) {}

  put(g: THREE.BufferGeometry): number {
    const v = g.attributes.position.count, i = g.index!.count, mesh = this.mesh;
    let best = -1;
    // the tightest slot it fits (and not one far too big for it: a bigger body will want that)
    for (let k = 0; k < this.free.length; k++) {
      const f = this.free[k];
      if (f.v >= v && f.i >= i && f.v <= v * 2 + 64 && (best < 0 || f.v < this.free[best].v)) best = k;
    }
    if (best >= 0) {
      const f = this.free[best];
      this.free[best] = this.free[this.free.length - 1];
      this.free.pop();
      this.held.set(f.id, f);
      return mesh.setGeometryAt(f.id, g);
    }
    // a little room to spare, so that the slot suits more of those that come after
    const rv = Math.ceil(v / 64) * 64, ri = Math.ceil(i / 384) * 384;
    const fits = (spare = 0) => mesh.unusedVertexCount >= rv + spare * this.vertices && mesh.unusedIndexCount >= ri + spare * this.indices;
    if (!fits()) {
      for (const f of this.free) mesh.deleteGeometry(f.id);
      this.free = [];
      mesh.optimize();
      bodyWork.repacks++;
      if (!fits(0.25)) {
        this.vertices = Math.ceil(Math.max(this.vertices * 1.5, this.vertices + rv));
        this.indices = Math.ceil(Math.max(this.indices * 1.5, this.indices + ri));
        mesh.setGeometrySize(this.vertices, this.indices);
      }
    }
    const id = mesh.addGeometry(g, rv, ri);
    this.held.set(id, { v: rv, i: ri });
    return id;
  }

  /** The body that was here is gone (whatever instance drew it must be gone too, or draw another by now). */
  release(id: number) {
    const h = this.held.get(id);
    if (!h) return;
    this.held.delete(id);
    this.free.push({ id, v: h.v, i: h.i });
  }

  /** Bytes the batch's buffers take (once on the graphics card, and once more in the page). */
  get bytes(): number {
    const g = this.mesh.geometry;
    let n = g.index?.array.byteLength ?? 0;
    for (const a of Object.values(g.attributes)) n += a.array.byteLength;
    return n;
  }
}

/** Counted since the page opened, for the console and the telemetry: bodies built, the time that took (ms), and how often a whole batch had to be repacked. */
export const bodyWork = { built: 0, ms: 0, repacks: 0 };

/** The bladders' shared material: as bladderMaterial(), the lineage's tint coming from each instance's colour. */
function batchedBladderMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08,
    transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, emissive: 0xffffff, emissiveIntensity: 0.25,
  });
  // (the glow takes the tint too: about the lineage's colour at a third of its lightness)
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb * 0.3;\n#endif');
  };
  m.customProgramCacheKey = () => 'emergent-bladder-batched-1';
  return m;
}

/** What the renderer knows of a being each frame. */
export interface Shown { x: number; y: number; z: number; energy: number; age: number }
/**
 * What its later organs are doing this frame: whether its grip holds a nutrient, how hard it is thinking, speaking and singing (each 0..1),
 * and in the air whether its wings beat (`flap`) or are held out to glide (`glide`), each 0..1.
 */
export interface Doing { held: boolean; think: number; speak?: number; sing?: number; flap?: number; glide?: number }

export interface Body {
  group: THREE.Group;
  /** The tick this being was born at. */
  born: number;
  /** What the body it has grown so far can hold. */
  capacity: number;
  /** The stage of growing up it is drawn at. */
  stage: number;
  /** The genome it was grown from (a being that grafts gets a new one: see sim/shape.ts). */
  readonly genome: Genome;
  /** Set how it looks this frame. */
  show(being: Shown, speed: number, daylight: number, frame: number, doing?: Doing): void;
  /** How far its grown body reaches from its centre at full size (metres), for judging how big it looks. */
  readonly reach: number;
  /** Whether it is built in its finer shape. In the world a body is plain until it looks big (see bodies in render.ts). */
  readonly fine: boolean;
  refine(on: boolean): void;
  /** Whether it casts a shadow (only bodies near the eye do). */
  shadow(on: boolean): void;
  /** Draw it in this skin instead (full detail, see flesh.ts), faded in; or, with none, as it was. */
  wear(skin: THREE.BufferGeometry | undefined): void;
  /** Whether it is drawn at all. */
  setVisible(on: boolean): void;
  /** The box it fills in the world now. */
  box(target: THREE.Box3): THREE.Box3;
  /** Whether its body has a lobe (only those are asked whether they are thinking). */
  readonly minded: boolean;
  /** Whether its grown body can sing (a voice or a lantern): only those are asked whether they sing at dusk. */
  readonly singer: boolean;
  dispose(): void;
}

const sizeAt = (maturity: number) => LARVA_SIZE + (1 - LARVA_SIZE) * maturity;

/**
 * A being's body. With a batch it is drawn as one instance of the batch (the world); without one it is
 * its own mesh with its own material (the bench).
 */
export function buildBody(genome: Genome, id: number, born: number, age = 0, batch?: BodyBatch, shape: (genome: Genome, stage: number) => THREE.BufferGeometry = bodyGeometry): Body {
  // (in the world every body starts plain, and those that look big are made fine: see refine)
  let fine = !batch;
  const make = (stage: number) => {
    if (!batch) return shape(genome, stage);
    const t = performance.now(), g = bodyGeometry(genome, stage, undefined, !fine);
    bodyWork.built++;
    bodyWork.ms += performance.now() - t;
    return g;
  };
  let ph = phenotypeAt(genome, age);
  let geometry = make(ph.stage);
  const state = { value: new THREE.Vector4(1, 0, (id * 2.399) % 6.283, 1) };
  const organ = { value: new THREE.Vector4(0, 0, 0, 0) };
  const fly = { value: new THREE.Vector4(0, 0, 0, 0) };
  const display = displayUniforms(genome);
  const material = batch ? undefined : bodyMaterial(state, organ, fly, display);
  // what is kept of the geometry once the batch has its own copy
  let low = geometry.userData.low as number, grip = geometry.userData.grip as THREE.Vector3 | undefined;
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!.clone();
  let reach = geometry.boundingSphere?.radius ?? 1;
  // the body's own mesh, or (batched) just where the instance sits: the batch draws it there
  const mesh: THREE.Object3D = batch ? new THREE.Object3D() : new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  let geometryId = -1, instanceId = -1;
  // full detail, worn over the batched body and then instead of it
  let skin: THREE.Mesh | undefined, seen = true;
  const there = { value: 0 };
  if (batch) {
    geometryId = batch.addGeometry(geometry);
    instanceId = batch.addInstance(geometryId, id);
    batch.write(instanceId, 3, display.hide);
    batch.write(instanceId, 4, display.ink);
    batch.write(instanceId, 5, display.skin);
  }
  // hair, on the skins of those whose kind has it
  const hairLook = { value: new THREE.Vector2(0, HAIR_LAYERS) };
  let hair: THREE.Mesh | undefined;
  const comb = (on: THREE.Mesh | undefined) => {
    if (hair) { hair.removeFromParent(); (hair.material as THREE.Material).dispose(); hair = undefined; }
    if (on && display.skin.w > 0 && on.geometry.userData.hide) hair = hairOn(on, bodyMaterial(state, organ, fly, display, there, hairLook), 0.05 + 0.13 * display.skin.w, hairLook);
  };
  if (!batch) { there.value = 1; comb(mesh as THREE.Mesh); }
  const group = new THREE.Group();
  // (its rotation is never read: skip working out the Euler angles each time the quaternion turns)
  (group.quaternion as unknown as { _onChange(cb: () => void): void })._onChange(() => {});
  group.add(mesh);
  // a float's bladder, see-through, and what a grip carries: separate meshes, only for bodies that have them
  let bladder: THREE.Mesh | undefined, carried: THREE.Mesh | undefined;
  let bladderGeometry = -1, bladderInstance = -1; // (batched: the bladder is an instance of the bladders' batch)
  const fit = () => {
    const bg = geometry.userData.bladder as THREE.BufferGeometry | undefined;
    if (batch) {
      if (bladderInstance >= 0) { batch.removeBladder(bladderGeometry, bladderInstance); bladderGeometry = bladderInstance = -1; }
      if (bg) { [bladderGeometry, bladderInstance] = batch.addBladder(bg, genome.hue); bg.dispose(); }
    } else if (bg && !bladder) { bladder = new THREE.Mesh(bg, bladderMaterial(genome.hue)); bladder.renderOrder = 2; mesh.add(bladder); }
    else if (bladder) { bladder.geometry.dispose(); if (bg) bladder.geometry = bg; else { mesh.remove(bladder); (bladder.material as THREE.Material).dispose(); bladder = undefined; } }
    const at = geometry.userData.grip as THREE.Vector3 | undefined;
    if (at && !carried) { carried = new THREE.Mesh(CARRIED, carriedMaterial); mesh.add(carried); }
    if (carried) { if (at) carried.position.copy(at); else carried.visible = false; }
    low = geometry.userData.low as number;
    grip = at;
    geometry.computeBoundingBox();
    bounds.copy(geometry.boundingBox!);
    reach = geometry.boundingSphere?.radius ?? 1;
  };
  fit();
  // (the batch holds its own copy: let go of this one)
  const release = () => { if (batch) { geometry.dispose(); geometry = EMPTY; } };
  release();
  /** Its shape has changed (it grew, or is seen from nearer or further): build it again. */
  const rebuild = () => {
    geometry.dispose();
    geometry = make(body.stage);
    if (batch) {
      const next = batch.addGeometry(geometry);
      batch.mesh.setGeometryIdAt(instanceId, next);
      batch.releaseGeometry(geometryId);
      geometryId = next;
    } else { (mesh as THREE.Mesh).geometry = geometry; comb(mesh as THREE.Mesh); }
    fit();
    release();
  };
  let settle = 0;
  const instance = new THREE.Matrix4();
  const body: Body = {
    group, born, capacity: ph.capacity, stage: ph.stage, genome,
    get reach() { return reach; },
    get fine() { return fine; },
    refine(on) { if (batch && on !== fine) { fine = on; rebuild(); } },
    shadow(on) { if (skin) skin.castShadow = on; if (batch) batch.castsShadow(instanceId, on && !skin); else mesh.castShadow = on; },
    wear(next) {
      if (!next) {
        if (!skin) return;
        comb(undefined);
        mesh.remove(skin); // (whoever grew the skin keeps it)
        (skin.material as THREE.Material).dispose();
        skin = undefined;
        body.setVisible(seen);
        return;
      }
      if (skin) { skin.geometry = next; comb(skin); return; }
      there.value = 0;
      skin = new THREE.Mesh(next, bodyMaterial(state, organ, fly, display, there));
      mesh.add(skin);
      comb(skin);
    },
    setVisible(on) {
      seen = on;
      if (!batch) { group.visible = on; return; }
      if (skin) skin.visible = on;
      batch.mesh.setVisibleAt(instanceId, on && !(skin && there.value >= 1));
      if (bladderInstance >= 0) batch.bladders.setVisibleAt(bladderInstance, on);
      if (carried && !on) carried.visible = false;
    },
    box(target) { group.updateMatrixWorld(true); return target.copy(bounds).applyMatrix4(mesh.matrixWorld); },
    minded: phenotypeAt(genome, Infinity).lobe > 0,
    singer: phenotypeAt(genome, Infinity).voice > 0 || phenotypeAt(genome, Infinity).lantern > 0,
    show(b, speed, daylight, frame, doing) {
      // it grows up: when its age takes it to the next stage it is rebuilt as the body it now has
      const now = phenotypeAt(genome, b.age);
      if (now !== ph) {
        ph = now;
        body.capacity = ph.capacity;
        if (ph.stage !== body.stage) {
          body.stage = ph.stage;
          rebuild();
        }
      }
      // a lantern shines in the dark: at night, and in the deep where the sun does not reach
      organ.value.x = 1 - Math.min(1, daylight * Math.min(1, lightAt(b.y)));
      organ.value.y += ((doing?.think ?? 0) - organ.value.y) * 0.15;
      organ.value.z += ((doing?.speak ?? 0) - organ.value.z) * 0.2;
      organ.value.w = doing?.sing ?? 0;
      fly.value.x += ((doing?.flap ?? 0) - fly.value.x) * 0.2;
      fly.value.y += ((doing?.glide ?? 0) - fly.value.y) * 0.1;
      if (carried) carried.visible = !!doing?.held && !!grip;
      state.value.x = Math.min(1, Math.max(0, b.energy / ph.capacity));
      state.value.y += (speed - state.value.y) * 0.15;
      state.value.w = daylight;
      // a newborn is a bud that swells to a larva; from then on it swells toward the size of its next stage
      const bud = Math.min(1, Math.max(0, b.age / GROW_TICKS));
      const within = ph.stage < ADULT ? sizeAt(Math.min(1, b.age / ph.grownAt)) / sizeAt(ph.stage / ADULT) : 1;
      group.scale.setScalar((0.3 + 0.7 * bud * bud * (3 - 2 * bud)) * within);
      // Standing on the ground, it stands on its feet: the world holds it as a sphere, and its legs may end short of that or below it.
      // (looked at for a few bodies each frame: finding the ground is not free)
      if ((frame + id) % 6 === 0) settle = b.y - ph.radius - groundAt(b.x, b.z) < 0.12 ? ((skin?.geometry.userData.low as number | undefined) ?? low) * group.scale.x - ph.radius : 0;
      if (skin && there.value < 1) there.value = Math.min(1, there.value + 0.03);
      mesh.position.y += (settle / group.scale.x - mesh.position.y) * 0.2;
      if (batch) {
        // hand the batch where it is and how it is this frame
        group.updateMatrix();
        mesh.updateMatrix();
        batch.mesh.setMatrixAt(instanceId, instance.multiplyMatrices(group.matrix, mesh.matrix));
        if (bladderInstance >= 0) batch.bladders.setMatrixAt(bladderInstance, instance);
        batch.write(instanceId, 0, state.value);
        batch.write(instanceId, 1, organ.value);
        batch.write(instanceId, 2, fly.value);
      }
    },
    dispose() {
      geometry.dispose();
      material?.dispose();
      body.wear(undefined);
      comb(undefined);
      if (batch) {
        batch.remove(instanceId, geometryId);
        if (bladderInstance >= 0) batch.removeBladder(bladderGeometry, bladderInstance);
      }
      if (bladder) { bladder.geometry.dispose(); (bladder.material as THREE.Material).dispose(); }
    },
  };
  return body;
}

/** An Object3D used only to compose matrices: its Euler angles are never read, so skip working them out each time its quaternion turns. */
export function scratchObject(): THREE.Object3D {
  const o = new THREE.Object3D();
  (o.quaternion as unknown as { _onChange(cb: () => void): void })._onChange(() => {});
  return o;
}

/** What a batched body keeps in place of its geometry once the batch has copied it. */
const EMPTY = new THREE.BufferGeometry();
