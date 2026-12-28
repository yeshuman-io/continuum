/**
 * From the parts a genome grows to an animal's build. Each part becomes flesh:
 * soft volumes that run into each other (a thigh out of a haunch, a jaw out of
 * a skull), and the hard and thin things set into it (eyes, teeth, claws,
 * leaves). What a part is for, its shape gene and its skin genes choose how it
 * is built, so nothing here is drawn by hand for one body.
 */
import * as THREE from 'three';
import { COVERS, kindOf, layout, type Genome, type PlacedPart } from '@sim';
import { carriage } from './carriage';
import { motions, vec, type Motion } from './motion';
import { curve, Form, leaf, OUTLINES, STUFF, sweep, web, type Paint } from './form';
import { skin, type Skin } from './skin';

/** What a volume is covered in and coloured with. */
export interface Coat {
  back: THREE.Color; belly: THREE.Color;
  /** Colour toward the tip, if it changes along the volume. */
  tip?: THREE.Color;
  /** How much of the body's covering, of loose folds and of hard plate it wears, 0..1. */
  cover: number; leather: number; plate: number;
  glow: number; follows: number; roughness: number; soft: number;
  /** Relief worked into the shape: rings along a tail, lobes on a store, a brain's folds, plates. */
  shape?: 'ring' | 'lobes' | 'folds' | 'scutes' | 'cords' | 'ribs';
}

/** One soft volume: a tapering length from `a` to `b`, or a ball or rounded box stretched along its axes. */
export interface Volume {
  form: 'length' | 'ball' | 'box';
  a: THREE.Vector3; b: THREE.Vector3; radius: (t: number) => number; widest: number;
  /** Pressed flat along this way (`flat` times thinner). */
  press?: THREE.Vector3; flat: number;
  axes: THREE.Vector3[]; half: THREE.Vector3;
  /** How widely it melts into its neighbours. */
  melt: number;
  coat: Coat; motion: Motion; run: [number, number]; size: number;
}
export interface Clay { volumes: Volume[]; hollows: Volume[]; extras: Form; skin: Skin; /** Where a grip holds what it carries. */ grip?: THREE.Vector3 }

const UP = new THREE.Vector3(0, 1, 0);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const bump = (t: number, at: number, wide: number) => Math.exp(-(((t - at) / wide) ** 2));

/** A run of numbers of a part's own, the same each time it is grown. */
function dice(seed: number) {
  let h = (seed * 2654435761) >>> 0;
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; h = (h + 0x9e3779b9) | 0; return (h >>> 0) / 4294967296; };
}

export function clay(genome: Genome, stage: number, fine = 1): Clay {
  const sk = skin(genome), pig = sk.pigments, genes = sk.genes, { parts, moved, build, stem, heads: carried } = carriage(genome, layout(genome, stage), genes), move = motions(parts);
  const volumes: Volume[] = [], hollows: Volume[] = [], x = new Form(fine), afar = fine < 0.2;
  let grip: THREE.Vector3 | undefined;
  const sides = (n: number) => Math.max(4, Math.round(n * (0.45 + 0.55 * fine)));
  const cover = COVERS[Math.min(COVERS.length - 1, Math.floor(genes.cover * COVERS.length))]!, shelled = cover === 'chitin';
  const dry = 0.78 - 0.4 * sk.wet;
  const body: Coat = { back: pig.back, belly: pig.belly, cover: 1, leather: 0.25, plate: 0, glow: 0, follows: 0, roughness: dry, soft: 1 };
  const limb: Coat = { ...body, cover: build ? 0.6 : 1, back: pig.back.clone().multiplyScalar(0.9), belly: pig.back.clone().lerp(pig.belly, 0.4), tip: pig.back.clone().multiplyScalar(0.42), leather: 0.5, soft: 0.7 };
  const paw: Coat = { ...limb, tip: undefined, back: limb.tip!, belly: limb.tip!, cover: 0.5 };
  const lip: Coat = { ...body, back: pig.lip, belly: pig.lip.clone().lerp(pig.belly, 0.3), cover: 0.15, leather: 0.7, roughness: 0.4, soft: 0 };
  const gut: Coat = { ...lip, back: pig.flesh, belly: pig.flesh, cover: 0, roughness: 0.18 };
  const shell: Coat = { ...body, back: pig.back.clone().lerp(pig.horn, 0.55), belly: pig.belly.clone().lerp(pig.horn, 0.4), cover: 0, leather: 0, plate: 1, roughness: 0.62, soft: 0.45, shape: 'scutes' };
  // a store shows its fat through the skin: warm and a little lit from inside
  const fat: Coat = { ...body, back: pig.back.clone().lerp(new THREE.Color('#a8702c'), 0.3), belly: pig.belly.clone().lerp(new THREE.Color('#d9a850'), 0.45), cover: 0.55, leather: 0.35, glow: 0.05, follows: 1, soft: 0.8, shape: 'lobes' };
  const stalk: Coat = { ...body, back: pig.leaf.clone().lerp(pig.back, 0.6), belly: pig.leafBack.clone().lerp(pig.back, 0.4), cover: 0.35, leather: 0.6, soft: 0.3, shape: 'cords' };
  const bone: Paint = { color: new THREE.Color('#d9cdb0'), roughness: 0.3, stuff: STUFF.horn }, hornPaint: Paint = { color: pig.horn, roughness: 0.42, stuff: STUFF.horn };
  const ivory = (t: number) => new THREE.Color('#8f7850').lerp(new THREE.Color('#e6dcc4'), Math.min(1, t * 2.2));
  const hornShade = (t: number) => pig.horn.clone().lerp(pig.hornTip, t ** 1.5).multiplyScalar(0.55 + 0.6 * t);

  /** A fin is the body's own skin, thinned: its colour comes through toward the edge. */
  const finTint = (q: number, t: number) => pig.back.clone().lerp(pig.belly, build?.swims ? 0.15 + 0.25 * t : 0).lerp(pig.accent, (build?.swims ? 0.4 : 1) * (0.12 + 0.3 * t + 0.08 * Math.abs(q))).multiplyScalar(0.8 - 0.3 * t);

  /** The fin at the end of a tail: two lobes with a notch between, held upright. */
  const fluke = (root: THREE.Vector3, back: THREE.Vector3, s: number, m: Motion) => {
    for (const k of [1, -1]) {
      const at = (u: number, z: number) => root.clone().addScaledVector(UP, u * k * s).addScaledVector(back, z * s);
      leaf(x, curve([at(-0.03, 0), at(0.16, 0.24), at(0.36, 0.45), at(0.54 + 0.12 * genes.figure, 0.72)], fine > 0.6 ? 18 : 6), s * 0.62, back.clone().multiplyScalar(-1), OUTLINES[0]!, { cols: fine > 0.6 ? 17 : 5, cup: 0.03, ripple: 0.05, own: 0.3, ribs: 1 }, finTint, { color: pig.back, roughness: 0.35, soft: 0.8 }, m, true);
    }
  };

  /** How deep a point lies in the flesh laid down so far (under 0), or how far outside it is. */
  const depth = (q: THREE.Vector3) => {
    let d = Infinity;
    for (const v of volumes) {
      if (v.form === 'length') {
        const ab = v.b.clone().sub(v.a), t = Math.min(1, Math.max(0, q.clone().sub(v.a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
        d = Math.min(d, q.distanceTo(v.a.clone().addScaledVector(ab, t)) - v.radius(t));
      } else {
        const o = q.clone().sub(v.a), k = Math.hypot(...v.axes.map((a, j) => o.dot(a) / Math.max(1e-6, v.half.getComponent(j))));
        d = Math.min(d, (k - 1) * Math.min(v.half.x, v.half.y, v.half.z));
      }
    }
    return d;
  };

  // where the head is, or the heads: the open end of each mouth that grows from the trunk or from a neck
  const heads = [...parts.keys()].filter((i) => parts[i]!.role === 'mouth' && !parts.some((q) => q.parent === i && q.role === 'mouth'));
  /** The head an eye of the trunk is carried on, if there is one: the nearest, on its own side. */
  const headOf = (i: number) => (parts[i]!.role !== 'eye' || parts[i]!.parent !== 0 || genome.body.sides !== 2 ? -1 : heads.reduce((best, h) => (best < 0 || vec(parts[h]!.pos).distanceTo(vec(parts[i]!.pos)) < vec(parts[best]!.pos).distanceTo(vec(parts[i]!.pos)) - 1e-6 ? h : best), -1));

  // eyes come last: each finds its way out to the surface of the flesh round it, so no head grows over an eye
  const order = [...parts.keys()].sort((a, b) => Number(parts[a]!.role === 'eye') - Number(parts[b]!.role === 'eye') || a - b);
  order.forEach((i) => {
    const p = parts[i]!, skull = headOf(i), bears = parts[skull] ?? parts[p.parent];
    // (an eye is never lost against the head that bears it)
    const s = p.role === 'eye' && bears ? (carried.has(skull) ? Math.min(0.5 * bears.size, Math.max(p.size, 0.42 * bears.size)) : Math.min(bears.size, Math.max(p.size, 0.5 * bears.size))) : p.size, m = move[skull < 0 ? i : skull]!, at = vec(p.pos), root = i === 0 || p.parent < 0, on = parts[p.parent], r = dice(i * 31 + parts.length);
    const dir = root ? UP.clone() : vec(p.dir).normalize();
    // the head at the end of a curled neck is carried level, looking where the body goes
    if (p.role === 'mouth' && p.chain >= 0 && !parts.some((q) => q.parent === i && q.chain === p.chain)) dir.multiplyScalar(0.55).add(new THREE.Vector3(0, 0, 1)).normalize();
    if (skull >= 0) { // set in the skull, behind the jaws, looking to the side it grew on; one on the midline looks up and ahead
      const h = parts[skull]!, out = Math.abs(p.dir[0]) > 0.1 ? Math.sign(p.dir[0]) : 0, nth = parts.slice(0, i).filter((q, j) => headOf(j) === skull && Math.sign(q.dir[0]) === Math.sign(p.dir[0])).length;
      at.copy(vec(h.pos)).add(new THREE.Vector3(0, (0.12 - 0.1 * nth) * h.size, (-0.12 - 0.3 * nth) * h.size));
      dir.set(out, out ? 0.4 + 0.4 * Math.max(0, p.dir[1]) : 1, out ? 0.3 : 0.7).normalize();
    }
    if (p.role === 'eye') for (let k = 0; k < 24 && depth(at.clone().addScaledVector(dir, 0.1 * s)) < (carried.has(skull) ? 0.03 * s : 0); k++) at.addScaledVector(dir, 0.1 * s);
    const lat = root ? new THREE.Vector3(1, 0, 0) : p.role === 'eye' ? new THREE.Vector3(0, 0, 1).cross(dir).normalize() : vec(p.lat);
    const up = new THREE.Vector3().crossVectors(lat, dir).normalize(), side = new THREE.Vector3().crossVectors(dir, up).normalize();
    // the way that is most nearly up, square to where the part points: brows, crests and jaws go by it
    const rise = UP.clone().addScaledVector(dir, -dir.y);
    if (rise.lengthSq() < 0.04) rise.copy(up);
    rise.normalize();
    const wide = new THREE.Vector3().crossVectors(rise, dir).normalize();
    const last = p.chain < 0 || !parts.some((q) => q.parent === i && q.chain === p.chain);
    const from = (k: number, u = 0, w = 0) => at.clone().addScaledVector(dir, k * s).addScaledVector(rise, u * s).addScaledVector(wide, w * s);
    const add = (v: Partial<Volume> & Pick<Volume, 'form' | 'a' | 'b' | 'coat'>, to = volumes) => {
      const radius = v.radius ?? (() => 0);
      let widest = v.widest ?? 0;
      if (v.form === 'length') for (let k = 0; k <= 8; k++) widest = Math.max(widest, radius(k / 8));
      to.push({ radius, flat: 1, axes: [], half: new THREE.Vector3(), melt: s * 0.3, motion: m, run: [0.5, 0.5], size: s, ...v, widest });
    };
    const length = (a: THREE.Vector3, b: THREE.Vector3, radius: (t: number) => number, coat: Coat, more: Partial<Volume> = {}, to = volumes) => add({ form: 'length', a, b, radius, coat, run: [0, 1], ...more }, to);
    const lump = (form: 'ball' | 'box', c: THREE.Vector3, axes: THREE.Vector3[], h: [number, number, number], coat: Coat, more: Partial<Volume> = {}) =>
      add({ form, a: c, b: c, axes, half: new THREE.Vector3(...h).multiplyScalar(s), widest: Math.hypot(...h) * s * (form === 'box' ? 1 : 0.8), coat, ...more });
    const ball = (c: THREE.Vector3, k: number, coat: Coat, more: Partial<Volume> = {}) => lump('ball', c, [side, dir, up], [k, k, k], coat, more);
    /** The part's own shape, by its shape gene. */
    const own = (sx: number, sy: number, sz: number, coat: Coat, more: Partial<Volume> = {}) => {
      if (p.shape === 'cube') lump('box', at, [side, dir, up], [sx / 2, sy / 2, sz / 2], coat, more);
      else if (p.shape === 'cone') length(from(-0.35 * sy), from(0.5 * sy), (t) => s * sx * (0.46 - 0.3 * t), coat, more);
      else if (p.shape === 'capsule' || p.shape === 'cylinder') length(from(-0.34 * sy), from(0.34 * sy), (t) => s * sx * (0.41 + 0.05 * Math.sin(t * Math.PI)), coat, more);
      else lump('ball', at, [side, dir, up], [sx / 2, (p.shape === 'disc' ? 0.3 : 0.5) * sy, (p.shape === 'blade' ? 0.24 : 0.5) * sz], coat, more);
    };
    const claw = (foot: THREE.Vector3, way: THREE.Vector3, down: THREE.Vector3, long: number, thick: number, paint = hornPaint, shade: (t: number) => THREE.Color = hornShade, moves = m) =>
      sweep(x, curve([foot.clone().addScaledVector(way, -0.25 * long), foot.clone().addScaledVector(way, 0.4 * long).addScaledVector(down, -0.12 * long), foot.clone().addScaledVector(way, long).addScaledVector(down, 0.3 * long)], fine > 0.6 ? 8 : 4), (t) => thick * (1 - t) ** 0.75, sides(9), new THREE.Vector3().crossVectors(way, down), shade, paint, moves, 1.35, false);

    switch (p.role) {
      case 'core': {
        // a barrel of a body along the way it goes: chest before, haunches behind, and a belly that hangs a little
        const tall = p.shape === 'disc' ? 0.34 : 0.47, o = (w: number, u: number, z: number) => at.clone().add(new THREE.Vector3(w * s, u * s, z * s));
        if (stem) { standing(o, s, m, r); break; }
        if (build?.swims) {
          // what swims: one smooth length, fullest behind the head and drawn out to the root of the tail; deep like a bream or broad like a ray, by its core's shape
          const { chest, hips, tail } = build, broad = p.shape === 'disc' || p.shape === 'blade', nosed = p.shape === 'cube' ? 0.27 : 0.17;
          length(o(0, 0, chest + 0.3), o(0, 0.02, -hips - 0.35), (t) => s * (t < 0.36 ? lerp(nosed, broad ? 0.36 : 0.42, Math.sin((t / 0.36) * (Math.PI / 2))) : 0.1 + (broad ? 0.26 : 0.32) * Math.cos(((t - 0.36) / 0.64) * (Math.PI / 2)) ** 0.9), body, { melt: s * 0.2, press: broad ? UP.clone() : new THREE.Vector3(1, 0, 0), flat: broad ? 1.35 : 1.22, run: [0.5, 0.5] });
          const swish: Motion = { ...m, kind: 1, phase: 0, amp: s * tail * 0.3, swing: new THREE.Vector3(1, 0, 0), axis: new THREE.Vector3(0, 0, -1) }, fin: Paint = { color: pig.back, roughness: 0.35, soft: 0.8 };
          if (tail) { // no tail of its own along the middle: the trunk itself ends in one
            const end = -hips - 0.3 - tail;
            length(o(0, 0.02, -hips - 0.2), o(0, 0.02, end), (t) => s * (0.15 - 0.09 * t), body, { melt: s * 0.2, run: [0, 0.8], motion: { ...swish, dt: 0.8 }, press: new THREE.Vector3(1, 0, 0), flat: 1.3 });
            fluke(o(0, 0.02, end + 0.16), new THREE.Vector3(0, 0, -1), s, { ...swish, t0: 0.85, dt: 0.15 });
          }
          if (genes.tone + genes.grain > 0.7) { // a fin along the back
            const high = 0.16 + 0.3 * genes.grain, up0 = broad ? 0.24 : 0.36;
            leaf(x, curve([o(0, up0 - 0.06, chest * 0.35), o(0, up0 + high * 0.55, chest * 0.2 - 0.12), o(0, up0 + high, -0.18), o(0, up0 + high * 1.12, -0.46)], fine > 0.6 ? 16 : 6), s * 0.62, new THREE.Vector3(0, 0, 1), OUTLINES[1]!, { cols: fine > 0.6 ? 15 : 5, cup: 0.02, ripple: 0.04, own: 0.6, ribs: 1 }, finTint, fin, m, true);
          }
        } else if (build) {
          // what walks: a deep chest and lighter hips with a back slung between them, narrower than it is deep
          const { chest, hips, tail } = build, w = p.shape === 'cube' ? 0.42 : 0.37, deep = p.shape === 'disc' ? 0.34 : 0.41;
          const fore = o(0, 0.02, chest), aft = o(0, 0.03, -hips);
          length(fore, aft, (t) => s * (deep - 0.03 - 0.05 * bump(t, 0.68, 0.22)), body, { melt: s * 0.3, press: new THREE.Vector3(1, 0, 0), flat: deep / w, run: [0.5, 0.5] });
          lump('ball', fore.clone().add(new THREE.Vector3(0, -0.05 * s, 0)), [side, dir, up], [w, deep + 0.03, 0.4], body);
          lump('ball', aft, [side, dir, up], [w * 0.94, deep * 0.92, 0.36], body);
          lump('ball', o(0, -0.09, 0.1 - 0.3 * hips), [side, dir, up], [w * 1.02, deep * 0.86, 0.42], body); // the belly
          for (const k of [1, -1]) lump('ball', o(0.17 * k, 0.14, chest * 0.8), [side, dir, up], [0.2, 0.27, 0.24], body, { melt: s * 0.16 }); // the shoulder blades
          if (tail) {
            const root = o(0, 0.08, -hips - 0.1), mid = o(0, 0.06 - 0.06 * tail, -hips - 0.3 - 0.45 * tail), tip = o(0, -0.1 - 0.26 * tail, -hips - 0.3 - tail), swish: Motion = { ...m, kind: 1, phase: 0, amp: s * tail * 0.16, swing: new THREE.Vector3(1, 0, 0), axis: new THREE.Vector3(0, 0, -1) };
            length(root, mid, (t) => s * (0.25 - 0.14 * t), { ...body, cover: 0.7 }, { melt: s * 0.26, run: [0, 0.5], motion: { ...swish, t0: 0, dt: 0.5 } });
            length(mid, tip, (t) => s * (0.11 - 0.085 * t), { ...body, cover: 0.5, tip: pig.back.clone().multiplyScalar(0.45) }, { melt: s * 0.08, run: [0.5, 1], motion: { ...swish, t0: 0.5, dt: 0.5 } });
          }
        } else if (p.shape === 'cube') {
          // a square-built one: shoulders and hips stand out at its corners, with a hollow back between
          lump('ball', at, [side, dir, up], [0.47, 0.42, 0.56], body);
          for (const k of [1, -1]) { ball(o(0.21 * k, 0.04, 0.24), 0.33, body); ball(o(0.2 * k, 0, -0.25), 0.34, body); }
        } else lump('ball', at, [side, dir, up], [0.48, tall, p.shape === 'blade' ? 0.5 : 0.55], body, {});
        if (!build) { ball(o(0, -0.07, 0.17), 0.4, body); ball(o(0, -0.02, -0.2), 0.37, body); }
        // what every animal has whatever organs it grew: a front end, and holes to breathe by
        const ahead = parts.some((q) => q.role === 'mouth' || (q.parent === i && q.dir[2] > 0.55));
        const nose = build ? build.chest - (build.swims ? 0.42 : 0) : 0;
        if (!ahead && !afar) {
          // no head has grown there: the body narrows to a blunt snout with a small lipped mouth that only sips
          const lipAt = o(0, -0.06, 0.7 + nose);
          length(o(0, -0.02, 0.3 + nose), lipAt, (t) => s * (0.34 - 0.17 * t), body, { melt: s * 0.22, run: [0.5, 0.5] });
          for (let k = 0; k < 8; k++) {
            const q = (w: number) => lipAt.clone().add(new THREE.Vector3(Math.cos(w) * 0.085 * s, Math.sin(w) * 0.05 * s, 0.035 * s));
            length(q((k / 8) * Math.PI * 2), q(((k + 1) / 8) * Math.PI * 2), () => s * 0.036, lip, { melt: s * 0.035, run: [0.5, 0.5] });
          }
          length(o(0, -0.06, 0.8 + nose), o(0, -0.05, 0.5 + nose), (t) => s * (0.042 - 0.02 * t), gut, { melt: s * 0.03 }, hollows);
          for (const k of [1, -1]) for (let j = 0; j < 3; j++) { // feelers of flesh beside it
            const w = 0.12 + 0.05 * j, u = 0.02 - 0.08 * j, long = 0.16 + 0.24 * genes.fuzz;
            sweep(x, curve([o(w * k, u - 0.04, 0.56 + nose), o((w + long * 0.35) * k, u - 0.05, 0.72 + nose + long * 0.4), o((w + long * 0.7) * k, u - 0.05 - long * 0.45, 0.72 + nose + long * 0.8)], fine > 0.6 ? 10 : 5), (t) => s * 0.024 * (1 - t) + s * 0.004, sides(6), UP, (t) => pig.back.clone().lerp(pig.lip, 0.5 - 0.3 * t), { color: pig.back, roughness: 0.5, soft: 0.4 }, m, 1, false);
          }
        }
        // gill slits down each flank, the skin behind each one lifted a little
        const slit: Coat = { ...body, back: pig.back.clone().multiplyScalar(0.3), belly: pig.back.clone().multiplyScalar(0.3), cover: 0.1, leather: 0.3 };
        const slits = afar || (build && !build.swims) ? 0 : 3 + Math.round(genes.grain * 3);
        for (let j = 0; j < slits; j++) for (const k of [1, -1]) {
          const z = 0.2 - j * 0.085, high = (0.17 - 0.018 * j) * (tall / 0.47), out = (build ? 0.36 : 0.47) * Math.sqrt(Math.max(0.2, 1 - (z / 0.62) ** 2));
          length(o((out + 0.005) * k, high, z), o((out - 0.005) * k, -high * 1.1, z + 0.03), (t) => s * (build ? 0.6 : 1) * (0.01 + 0.014 * Math.sin(t * Math.PI)), slit, { melt: s * 0.03 }, hollows);
        }
        break;
      }
      case 'store': own(1, p.shape === 'capsule' ? 1.2 : 1, 1, fat, { run: p.chain >= 0 ? [0, 1] : [0.5, 0.5] }); break;
      case 'voice': lump('ball', at, [side, dir, up], [0.52, 0.64, 0.52], { ...body, back: pig.lip.clone().lerp(pig.accent, 0.35), belly: pig.accent.clone().lerp(pig.belly, 0.4), cover: 0.2, leather: 0.6, roughness: 0.3, glow: 0.05, follows: 1, shape: 'ribs' }, { melt: s * 0.22 }); break;
      case 'lobe': lump('ball', at, [side, dir, up], [0.5, 0.46, 0.5], { ...body, back: new THREE.Color('#a8625c').lerp(pig.back, 0.25), belly: new THREE.Color('#c08a7c'), cover: 0, leather: 0.2, roughness: 0.25, glow: 0.5, follows: 4, soft: 0, shape: 'folds' }, { melt: s * 0.2 }); break;
      case 'armor': {
        if (p.shape === 'cone' || p.shape === 'capsule') {
          // a horn, ringed and swept back, out of a collar of hard skin
          ball(from(-0.25), 0.36, shell, { melt: s * 0.25 });
          const back = new THREE.Vector3(0, 0.25, -1).addScaledVector(dir, 0.2).normalize(), bend = 0.35 + 0.5 * r();
          sweep(x, curve([from(-0.3), from(0.35), from(1.0).addScaledVector(back, bend * 0.4 * s), from(1.45).addScaledVector(back, bend * 1.2 * s)], fine > 0.6 ? 26 : 10), (t) => s * 0.27 * (1 - t) ** 0.7 * (1 + 0.05 * Math.sin(t * 70) * (1 - t)), sides(18), side, hornShade, hornPaint, m, 1, false);
        } else if (p.shape === 'blade') {
          // a sail of skin on spines
          const n = 6;
          const tops: THREE.Vector3[] = [], feet: THREE.Vector3[] = [], fore = Math.abs(dir.z) > 0.8 ? rise : new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z).normalize();
          for (let k = 0; k < n; k++) {
            const q = k / (n - 1) - 0.5, high = 1.25 * Math.cos(q * 2.3) + 0.12 * r();
            feet.push(from(-0.35).addScaledVector(fore, -q * 1.3 * s));
            tops.push(from(high).addScaledVector(fore, (-q * 1.5 - 0.25) * s));
            sweep(x, curve([feet[k]!, feet[k]!.clone().lerp(tops[k]!, 0.5).addScaledVector(fore, 0.06 * s), tops[k]!], 8), (t) => s * 0.05 * (1.1 - t), sides(7), side, hornShade, hornPaint, m, 1, false);
          }
          web(x, feet, tops.map((q, k) => q.clone().lerp(feet[k]!, 0.06)), fine > 0.6 ? 12 : 5, fine > 0.6 ? 8 : 3, 0.2, (_, t) => pig.back.clone().lerp(pig.accent, 0.1 + 0.45 * t), { color: pig.back, roughness: 0.5, soft: 0.5 }, m);
          length(from(-0.4).addScaledVector(fore, -0.6 * s), from(-0.4).addScaledVector(fore, 0.6 * s), () => s * 0.16, body, { run: [0.5, 0.5] });
        } else {
          // a shield of the back: a low dome let into the skin, keeled down its middle, with a row of lesser scutes lapped round its edge
          const low = p.shape === 'disc' ? 0.26 : 0.34, c = from(-0.16), fore = new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z);
          if (fore.lengthSq() < 0.1) fore.copy(up);
          fore.normalize();
          const over = new THREE.Vector3().crossVectors(dir, fore).normalize();
          lump('ball', c, [over, dir, fore], [0.66, low, 0.78], shell, { melt: s * 0.1 });
          for (let k = 0; k < 4; k++) { const q = k / 3 - 0.5; lump('ball', c.clone().addScaledVector(fore, -q * 1.05 * s).addScaledVector(dir, low * s * Math.sqrt(1 - q * q * 1.6) * 0.86), [over, dir, fore], [0.12, 0.13, 0.19], shell, { melt: s * 0.05 }); }
          const n = afar ? 0 : 12;
          for (let k = 0; k < n; k++) {
            const a = ((k + 0.5) / n) * Math.PI * 2, out = over.clone().multiplyScalar(Math.cos(a) * 0.66).addScaledVector(fore, Math.sin(a) * 0.78), way = out.clone().normalize();
            lump('ball', c.clone().addScaledVector(out, 0.94 * s).addScaledVector(dir, -0.07 * s), [new THREE.Vector3().crossVectors(way, dir), dir.clone().addScaledVector(way, 0.45).normalize(), way.clone().addScaledVector(dir, -0.45).normalize()], [0.17, 0.07, 0.2], shell, { melt: s * 0.03 });
            if (genes.figure > 0.55) claw(c.clone().addScaledVector(out, 1.1 * s).addScaledVector(dir, -0.12 * s), way.clone().addScaledVector(fore, -0.5).normalize(), dir.clone().negate(), s * (0.14 + 0.1 * r()), s * 0.05);
          }
        }
        break;
      }
      case 'flagellum': {
        const thin = p.shape === 'blade';
        if (build?.swims && Math.abs(dir.x) > 0.45 && !thin) { // to the side: a flipper, a flat paddle of flesh with its bones just showing
          const paddle = (t: number) => (last ? s * (0.2 + 0.2 * bump(t, 0.5, 0.34)) * Math.sqrt(Math.max(0.04, 1 - t ** 5)) : s * 0.34);
          length(from(-0.6), from(last ? 1.55 : 0.62), paddle, { ...limb, tip: pig.back.clone().multiplyScalar(0.6) }, { melt: s * 0.16, press: rise, flat: 3 });
          if (last) for (let k = -1; k <= 1; k++) length(from(0.05, 0, 0.08 * k), from(1.25, 0, 0.2 * k), (t) => s * (0.075 - 0.035 * t), { ...limb, tip: pig.back.clone().multiplyScalar(0.6) }, { melt: s * 0.05 });
          break;
        }
        length(from(-0.5), from(last ? 1.9 : 0.62), last ? (t) => s * 0.36 * (1 - t) ** 0.8 + s * 0.02 : () => s * 0.36, { ...body, shape: 'ring' });
        if (build?.swims && last && !thin) fluke(from(1.5), dir, Math.max(s, 0.7 * parts[0]!.size), { ...m, t0: m.t0 + 0.85 * m.dt, dt: 0.15 * m.dt });
        if (thin) {
          const high = last ? 1.5 : 1.05;
          if (Math.abs(dir.x) > 0.45) { // to the side: one broad fin, held level and swept back
            const aft = new THREE.Vector3(0, 0, -1).addScaledVector(dir, dir.z).normalize(), o = (u: number, w: number, h: number) => from(u).addScaledVector(aft, w * s).addScaledVector(UP, h * s);
            leaf(x, curve([o(-0.25, 0.1, 0), o(0.5, 0.2, 0.08), o(1.3, 0.55, 0.05), o(last ? 2.2 : 1.7, 1.1, -0.12)], fine > 0.6 ? 26 : 9), s * 1.55, aft, OUTLINES[1]!, { cols: fine > 0.6 ? 19 : 7, cup: 0.08, ripple: 0.05, own: r(), ribs: 1 }, finTint, { color: pig.back, roughness: 0.35, soft: 0.8 }, m, true);
          } else for (const k of [1, -1]) leaf(x, curve([from(-0.1), from(0.6, 0.55 * high * k), from(1.5, 0.95 * high * k), from(last ? 2.3 : 1.9, 1.1 * high * k)], 16), s * 0.95, dir, OUTLINES[1]!, { cols: fine > 0.6 ? 15 : 6, cup: 0.05, ripple: 0.1, own: 0.2, ribs: 1 }, finTint, { color: pig.back, roughness: 0.35, soft: 0.8 }, m, true);
        }
        break;
      }
      case 'leg': {
        const len = p.chain >= 0 ? 1.55 : 1.95, start = -0.5, fore = new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z);
        if (fore.lengthSq() < 0.1) fore.copy(up);
        fore.normalize();
        if (!last) { length(from(-0.62), from(0.64), (t) => s * (shelled ? 0.15 + 0.09 * bump(t, 0.95, 0.1) + 0.03 * Math.sin(t * Math.PI) : 0.19 + 0.09 * bump(t, 0.3, 0.3) + 0.015 * bump(t, 0.97, 0.1)), limb, { melt: s * 0.2 }); break; }
        // a haunch, a thigh, a knee that bends one way before and the other way behind, a hock, a foot
        const bend = (at.z >= 0 ? -1 : 1) * (p.chain >= 0 ? 0.08 : 0.24), foot = from(start + len);
        const knee = from(start + len * 0.42).addScaledVector(fore, bend * s), hock = from(start + len * 0.8).addScaledVector(fore, -bend * 0.62 * s);
        const thick = shelled ? 0.62 : 1;
        if (p.chain < 0 && !shelled) ball(from(start + 0.12).addScaledVector(fore, bend * 0.2 * s), build ? 0.27 : 0.34, body, { melt: s * 0.3, motion: { ...m, dt: 0 } });
        length(from(start), knee, (t) => s * thick * ((build ? 0.255 : 0.3) - (build ? 0.115 : 0.13) * t - 0.04 * bump(t, 1, 0.2)), limb, { melt: s * 0.2, run: [0, 0.42] });
        length(knee, hock, (t) => s * thick * ((build ? 0.13 : 0.165) + 0.05 * bump(t, 0.25, 0.25) - (build ? 0.055 : 0.075) * t), limb, { melt: s * 0.1, run: [0.42, 0.8] });
        length(hock, foot, () => s * thick * (build ? 0.075 : 0.1), limb, { melt: s * 0.07, run: [0.8, 1] });
        const flat = new THREE.Vector3(0, 0, 1).addScaledVector(UP, 0), sole = dir.y < -0.3 ? UP : dir.clone().negate();
        flat.addScaledVector(sole, -flat.dot(sole)).normalize();
        const still = { ...m, t0: m.t0 + m.dt, dt: 0 }, toes = shelled ? 2 : 4;
        if (!shelled) add({ form: 'ball', a: foot, b: foot, axes: [new THREE.Vector3().crossVectors(sole, flat), sole, flat], half: new THREE.Vector3(0.15, 0.09, 0.17).multiplyScalar(s), widest: s * 0.2, coat: paw, melt: s * 0.08, motion: still });
        for (let k = 0; k < toes; k++) {
          const a = k === 3 ? Math.PI : (k - (Math.min(3, toes) - 1) / 2) * 0.62, way = flat.clone().applyAxisAngle(sole, a), long = (k === 3 ? 0.2 : k === 1 ? 0.42 : 0.35) * s;
          const mid = foot.clone().addScaledVector(way, long * 0.55).addScaledVector(sole, 0.05 * s), end = foot.clone().addScaledVector(way, long).addScaledVector(sole, -0.03 * s);
          if (!shelled) {
            length(foot.clone().addScaledVector(way, 0.05 * s), mid, () => s * 0.072, paw, { melt: s * 0.05, motion: still });
            length(mid, end, (t) => s * (0.062 + 0.012 * bump(t, 0.8, 0.3)), paw, { melt: s * 0.04, motion: still });
          }
          claw(shelled ? foot : end, way, sole.clone().negate(), s * (shelled ? 0.4 : 0.2), s * (shelled ? 0.07 : 0.05), hornPaint, hornShade, still); // (they go with the foot, not with the middle of the leg)
        }
        break;
      }
      case 'eye': {
        // a wet ball in a socket, under a brow, with lids that close over it
        const q = build ? (afar ? 0.42 : 0.32) : 0.3, c = from(build ? 0.11 : 0.1), bare = build ? 0.22 : 0.45; // (no hair grows close round an eye)
        if (!last) { length(from(-0.55), from(0.6), () => s * 0.24, body, { melt: s * 0.2 }); break; } // a chain of eyes is a stalk with one at its end
        ball(from(build ? -0.24 : -0.18), build ? 0.42 : 0.46, { ...body, cover: bare }, { melt: s * (build ? 0.2 : 0.3) });
        const socket: Coat = { ...body, back: pig.back.clone().multiplyScalar(0.55), belly: pig.back.clone().lerp(pig.belly, 0.3), cover: Math.min(bare, 0.35), leather: 0.9, soft: 0.3 };
        for (let k = 0; k < 12; k++) { // a ring of folded skin round it
          const a = (k / 12) * Math.PI * 2, b = ((k + 1) / 12) * Math.PI * 2, ring = (w: number) => c.clone().addScaledVector(dir, 0.1 * s).addScaledVector(rise, Math.sin(w) * 0.335 * s).addScaledVector(wide, Math.cos(w) * 0.36 * s);
          length(ring(a), ring(b), () => s * (build ? 0.06 : 0.075), socket, { melt: s * 0.07, run: [0.5, 0.5] });
        }
if (build) { // the brow: an arch of bone over the eye, heaviest in front
          const arch = (w: number) => from(0.14, Math.sin(w) * 0.37, Math.cos(w) * 0.39), turns = [0.35, 0.95, 1.57, 2.19, 2.79];
          for (let k = 0; k < 4; k++) length(arch(turns[k]!), arch(turns[k + 1]!), (t) => s * (0.075 + 0.03 * Math.sin(((k + t) / 4) * Math.PI)), { ...body, cover: bare }, { melt: s * 0.1, run: [0.5, 0.5] });
        } else length(from(0.2, 0.36, 0.34), from(0.2, 0.36, -0.34), (t) => s * ((build ? 0.05 : 0.1) + 0.05 * Math.sin(t * Math.PI)), { ...body, cover: 0.45 }, { melt: s * 0.14, run: [0.5, 0.5] });
        eye(x, c, dir, rise, wide, q * s, sk, m, socket, fine);
        break;
      }
      case 'mouth': {
        if (stem) { trap(from, s, m, wide, rise, r); break; }
        if (!last) { // a chain of mouths is a neck: the throat runs through it and only its end opens
          length(from(-0.55), from(0.6), (t) => s * (0.42 - 0.06 * Math.sin(t * Math.PI)), body, { melt: s * 0.35 });
          break;
        }
        if (carried.has(i)) lump('ball', from(-0.32, 0.06), [wide, rise, dir], [0.4, 0.4, 0.54], { ...body, cover: 0.7 }, { melt: s * 0.14 });
        else ball(from(-0.42), 0.62, body, { melt: s * 0.4 });
        for (const k of [1, -1]) ball(from(-0.2, -0.12, (carried.has(i) ? 0.24 : 0.33) * k), carried.has(i) ? 0.2 : 0.26, body, { melt: s * 0.24 }); // the muscles of the jaw
        if (p.shape === 'cylinder') round(p, from, m, s, wide, rise, dir); else jaws(p, from, m, s, wide, rise, dir, r);
        break;
      }
      case 'photo': fronds(p, from, m, s, wide, rise, dir, r, i); break;
      case 'lantern': {
        length(from(-0.45), from(0.4), (t) => s * (0.2 - 0.1 * t), stalk, { melt: s * 0.2 });
        const glowing: Paint = { color: pig.accent.clone().lerp(new THREE.Color('#ffd9a0'), 0.35), glow: 1.6, follows: 3, roughness: 0.12, stuff: STUFF.gel };
        sweep(x, curve([from(0.3), from(0.55), from(0.85), from(1.12)], fine > 0.6 ? 22 : 9), (t) => s * 0.4 * Math.sin(Math.PI * Math.min(1, t ** 0.8 * 0.98 + 0.01)) ** 0.6, sides(26), side, () => glowing.color, glowing, m, 1, false);
        for (let k = 0; k < 6; k++) { // a cup of leaves that holds it
          const a = (k / 6) * Math.PI * 2, out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)), o = (u: number, w: number) => from(u).addScaledVector(out, w * s);
          leaf(x, curve([o(0.25, 0.06), o(0.45, 0.33), o(0.72, 0.42), o(0.98, 0.34)], 9), s * 0.36, new THREE.Vector3().crossVectors(out, dir), OUTLINES[0]!, { cols: 5, cup: 0.3, own: k * 0.17 }, (_, t) => pig.back.clone().lerp(pig.accent, 0.5 * t), { color: pig.back, roughness: 0.5 }, m, false);
        }
        break;
      }
      case 'grip': {
        // an arm, and a claw: a swollen hand with one fixed finger and one that closes on it
        grip ??= from(1.3);
        const wrist = from(0.55), hand = from(0.8), hard: Coat = { ...limb, cover: shelled ? 1 : 0.6, leather: 0.2, roughness: 0.4 };
        length(from(-0.45), from(0.12, 0.08), (t) => s * (0.2 + 0.04 * Math.sin(t * Math.PI)), hard, { melt: s * 0.18, run: [0, 0.4] });
        length(from(0.12, 0.08), wrist, (t) => s * (0.15 + 0.04 * bump(t, 0.4, 0.3)), hard, { melt: s * 0.08, run: [0.4, 0.7] });
        lump('ball', hand, [wide, dir, rise], [0.23, 0.3, 0.17], hard, { melt: s * 0.1 });
        for (const k of [1, -1]) sweep(x, curve([hand.clone().addScaledVector(wide, k * 0.14 * s), from(1.15, 0, 0.27 * k), from(1.45, 0, 0.2 * k), from(1.66, 0, 0.03 * k)], fine > 0.6 ? 16 : 7), (t) => s * (0.13 - 0.02 * k) * (1 - t) ** 0.6 * (1 + 0.1 * Math.max(0, Math.sin(t * 34))), sides(12), rise, (t) => hornShade(t).lerp(pig.back, 0.35 * (1 - t)), hornPaint, m, 0.8, false);
        break;
      }
      case 'root': {
        // cords that feel their way down and out, and branch
        ball(at.clone(), 0.3, stalk);
        const down = new THREE.Vector3(0, -1, 0).lerp(dir, 0.35).normalize(), cord = pig.back.clone().lerp(new THREE.Color('#6b5238'), 0.6);
        const cords = afar ? 4 : fine > 0.6 ? 7 : 5;
        for (let k = 0; k < cords; k++) {
          const a = (k / cords) * Math.PI * 2 + i + r() * 0.5, out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), long = s * (1.7 + 0.9 * r()), bend = new THREE.Vector3(r() - 0.5, r() * 0.3, r() - 0.5).multiplyScalar(long * 0.4);
          const path = curve([at.clone(), at.clone().addScaledVector(out, long * 0.32).addScaledVector(down, long * 0.02), at.clone().addScaledVector(out, long * 0.7).addScaledVector(down, long * 0.18).add(bend), at.clone().addScaledVector(out, long).addScaledVector(down, long * 0.36).addScaledVector(bend, 0.4)], fine > 0.6 ? 18 : 7);
          sweep(x, path, (t) => s * 0.105 * (1 - t) ** 0.75 * (1 + 0.14 * Math.sin(t * 27 + k)) + s * 0.006, sides(8), UP, (t) => cord.clone().lerp(pig.belly, 0.5 * t), { color: cord, roughness: 0.85 }, STILL_OF(m));
          if (!afar) for (let b = 0; b < 3; b++) { const o = path[Math.floor(path.length * (0.35 + 0.18 * b))]!, w = out.clone().applyAxisAngle(UP, (b % 2 ? 1 : -1) * (0.7 + 0.3 * r())); sweep(x, curve([o, o.clone().addScaledVector(w, long * 0.14).addScaledVector(down, long * 0.05), o.clone().addScaledVector(w, long * 0.3).addScaledVector(down, long * 0.16)], 6), (t) => s * 0.035 * (1 - t) + s * 0.004, 5, UP, () => cord, { color: cord, roughness: 0.85 }, STILL_OF(m)); }
        }
        break;
      }
      case 'ear': {
        // a cupped shell of thin skin, dark and folded inside
        ball(from(-0.32), 0.28, body, { melt: s * 0.3 });
        const cup = from(0.05), n = fine > 0.6 ? 20 : 9;
        leaf(x, curve([from(-0.4), from(-0.05, -0.02), from(0.45, 0.02), from(0.95, 0.12)], n), s * 1.15, wide, OUTLINES[1]!, { cols: 13, cup: 0.85, ripple: 0.03, own: 0.4 }, (q, t) => pig.back.clone().lerp(pig.lip, 0.75 - 0.6 * Math.max(Math.abs(q) ** 2, t ** 2)), { color: pig.back, roughness: 0.6 }, m, false);
        void cup;
        break;
      }
      case 'float': {
        // a bladder of gas: taut clear skin, drawn up to a point, held by flesh that runs up over it in cords
        ball(from(-0.42), 0.34, body, { melt: s * 0.25 });
        const film: Paint = { color: pig.accent.clone().lerp(new THREE.Color('#e4d6cc'), 0.55).multiplyScalar(0.75), roughness: 0.1, stuff: STUFF.gel };
        sweep(x, curve([from(-0.54), from(-0.2), from(0.2), from(0.62)], fine > 0.6 ? 26 : 10), (t) => s * 0.545 * Math.sqrt(Math.max(0, 1 - (2 * Math.min(1, t * 1.02) - 1) ** 2)), sides(28), side, (t) => film.color.clone().lerp(pig.accent, 0.5 * t ** 3), film, m, 1, false);
        const n = 7, R = 0.555;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2, out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)), high = 1.5 + 0.7 * r(), path: THREE.Vector3[] = [];
          for (let j = 0; j <= 12; j++) { const w = 0.35 + (j / 12) * high; path.push(from(-Math.cos(w) * R * 1.03).addScaledVector(out, Math.sin(w) * R * s)); }
          sweep(x, path, (t) => s * 0.05 * (1 - t) ** 0.8 + s * 0.004, sides(6), side, (t) => pig.back.clone().lerp(pig.accent, 0.4 * t), { color: pig.back, roughness: 0.5 }, m, 1, false);
        }
        break;
      }
      default: granted(p, from, m, s, wide, rise, dir, r);
    }
    // the flesh between a part and what it grows from: a neck, a shoulder, the root of a tail
    if (!root && on && skull < 0) {
      const thin = p.role === 'photo' || p.role === 'lantern' || p.role === 'ear' ? 0.17 : p.role === 'leg' || p.role === 'grip' ? 0.27 : p.role === 'root' ? 0.3 : p.role === 'eye' ? 0.3 : build?.swims ? 0.24 : 0.36;
      const k = Math.min(on.size, s) * thin, foot = vec(on.pos).addScaledVector(dir, on.size * 0.28);
      if (build?.swims && p.parent === 0) foot.set(at.x * 0.4, at.y * 0.4, at.z + (p.role === 'flagellum' ? 0.2 : -0.1) * on.size);
      else if (build && p.parent === 0) foot.add(vec(moved[i]!));
      if (carried.has(i) && build && !build.swims) { // a neck, deep where it leaves the chest and slighter behind the skull
        const S = on.size, chest = vec(on.pos).add(new THREE.Vector3(0, 0.1 * S, build.chest * S)), nape = at.clone().addScaledVector(dir, -0.45 * s), mid = chest.clone().lerp(nape, 0.55).add(new THREE.Vector3(0, 0.03 * S, 0)), slim = Math.min(0.27 * S, 0.46 * s);
        length(chest, mid, (t) => lerp(0.33 * S, slim * 1.08, t ** 0.8), body, { melt: S * 0.2, run: [0.5, 0.5] });
        length(mid, nape, () => slim, body, { melt: s * 0.2, run: [0.5, 0.5] });
      } else if (stem) {
        // a bough: thin wood, from the stem a little below or from the bough before it
        if (p.role !== 'root') length(p.parent === 0 ? new THREE.Vector3(0.2 * at.x, at.y - 0.3 * Math.hypot(at.x, at.z), 0.2 * at.z) : vec(on.pos), at.clone(), (t) => Math.min(stem.thick * 0.5 * parts[0]!.size, 0.075 * s) * (1.2 - 0.5 * t), stalk, { melt: 0.05 * s, run: [0.5, 0.5], motion: { ...m, dt: 0, du: 0 } });
      } else length(foot, at.clone().addScaledVector(dir, -0.1 * s), (t) => k * (1.25 - 0.45 * t + 0.2 * t * t), p.role === 'photo' ? stalk : body, { melt: Math.min(on.size, s) * 0.34, run: [0.5, 0.5], motion: { ...m, dt: 0, du: 0 } });
    }
  });

  // every being sees a little way whether or not it grew an eye for it (the least `sight` in genome.ts): one that grew none has small plain eyes
  if (build && !parts.some((p) => p.role === 'eye')) {
    const S = parts[0]!.size, bearers = carried.size ? [...carried] : [0];
    for (const h of bearers) for (const k of [1, -1]) {
      const b = parts[h]!, small = Math.max((build.swims ? 0.085 : 0.05) * S, h ? 0.085 * b.size : 0), dir = new THREE.Vector3(0.9 * k, 0.32, 0.3).normalize(), on = vec(b.pos).add(h ? new THREE.Vector3(0.1 * k, 0.1, -0.02).multiplyScalar(b.size) : new THREE.Vector3(0.05 * k, 0.07, build.chest + (build.swims ? 0.1 : 0.3)).multiplyScalar(S));
      if (parts.length > 1 && h && k * b.pos[0] < -0.08 * S) continue; // (of two heads side by side, each has the eye on its outer side)
      for (let n = 0; n < 60 && depth(on) < -0.25 * small; n++) on.addScaledVector(dir, 0.3 * small);
      const wide = new THREE.Vector3(0, 0, 1).cross(dir).normalize(), rise = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 0, 1)).normalize();
      if (rise.y < 0) rise.negate();
      wide.crossVectors(rise, dir).normalize();
      eye(x, on, dir, rise, wide, small, sk, move[h]!, { ...body, cover: 0.2 }, fine);
    }
  }

  /** A round mouth with rings of teeth, like a lamprey's. */
  function round(_p: PlacedPart, from: (k: number, u?: number, w?: number) => THREE.Vector3, m: Motion, s: number, wide: THREE.Vector3, rise: THREE.Vector3, dir: THREE.Vector3) {
    const push = (list: Volume[], a: THREE.Vector3, b: THREE.Vector3, radius: (t: number) => number, coat: Coat, melt: number) => list.push({ form: 'length', a, b, radius, widest: Math.max(radius(0), radius(0.5), radius(1)), flat: 1, axes: [], half: new THREE.Vector3(), melt: s * melt, coat, motion: m, run: [0.5, 0.5], size: s });
    // a muzzle that narrows to a ring of lips, its opening much smaller than the head behind it
    push(volumes, from(-0.4), from(0.5), (t) => s * (0.5 - 0.24 * t ** 1.4), body, 0.3);
    push(hollows, from(0.74), from(0.12), (t) => s * (0.215 - 0.13 * t), gut, 0.05);
    const n = 18;
    for (let k = 0; k < n; k++) {
      const o = (a: number, w: number, z: number) => from(z, Math.sin(a) * w, Math.cos(a) * w), a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2;
      push(volumes, o(a, 0.25, 0.53), o(b, 0.25, 0.53), () => s * (0.052 + 0.009 * (k % 2)), lip, 0.05);
      for (let row = 0; row < 3; row++) {
        const c = a + row * 0.17, w = 0.21 - 0.045 * row, foot = o(c, w, 0.5 - 0.13 * row), way = dir.clone().multiplyScalar(0.75).addScaledVector(rise, -Math.sin(c) * 0.7).addScaledVector(wide, -Math.cos(c) * 0.7).normalize();
        const long = s * (0.11 - 0.022 * row);
        sweep(x, curve([foot.clone().addScaledVector(way, -0.3 * long), foot.clone().addScaledVector(way, 0.5 * long), foot.clone().addScaledVector(way, long).addScaledVector(dir, -0.2 * long)], 5), (t) => s * 0.021 * (1 - t) ** 0.8, sides(7), wide, ivory, bone, m, 1, false);
      }
    }
  }

  /** Jaws: a snout above, a jaw below that hangs a little open, nostrils, gums, teeth and a tongue. A blade of a mouth is a beak, a cube or a disc a broad flat one. */
  function jaws(p: PlacedPart, from: (k: number, u?: number, w?: number) => THREE.Vector3, m: Motion, s: number, wide: THREE.Vector3, rise: THREE.Vector3, dir: THREE.Vector3, r: () => number) {
    // (a fine hide goes with a longer snout, a coarse one with a blunter, so kin with the same jaw still differ in the face)
    const broad = p.shape === 'cube' ? 1.45 : p.shape === 'disc' ? 1.3 : p.shape === 'sphere' ? 1.15 : 0.9, long = (p.shape === 'cube' ? 0.62 : p.shape === 'cone' ? 1.05 : p.shape === 'disc' ? 0.78 : 0.8) * (1.3 - 0.5 * genes.grain), beak = p.shape === 'blade', grazer = genes.tone < 0.35, gape = grazer ? 0.02 * r() - 0.02 : build ? 0.1 * r() - 0.01 : 0.07 + 0.15 * r();
    const push = (list: Volume[], a: THREE.Vector3, b: THREE.Vector3, radius: (t: number) => number, flat: number, coat: Coat, melt: number) => list.push({ form: 'length', a, b, radius, widest: Math.max(radius(0), radius(0.5), radius(1)), press: rise, flat, axes: [], half: new THREE.Vector3(), melt: s * melt, coat, motion: m, run: [0.5, 0.5], size: s });
    const topEnd = from(long, 0.0), sag = build ? 0.19 : 0.26, lowEnd = from(long * 0.93, -sag - gape * long);
    if (beak) {
      push(volumes, from(-0.2, 0.05), from(0.3, 0.05), (t) => s * (0.42 - 0.08 * t), 1.1, body, 0.2);
      sweep(x, curve([from(0.05, 0.08), from(0.5, 0.13), from(0.95, 0.02), from(1.2, -0.3)], fine > 0.6 ? 20 : 8), (t) => s * 0.34 * (1 - t) ** 0.62, sides(20), wide, hornShade, hornPaint, m, 0.85, false);
      sweep(x, curve([from(0.05, -0.14), from(0.45, -0.2 - gape * 0.4), from(0.85, -0.24 - gape)], fine > 0.6 ? 14 : 6), (t) => s * 0.25 * (1 - t) ** 0.6, sides(18), wide, hornShade, hornPaint, m, 0.55, false);
      return;
    }
    push(volumes, from(-0.35, 0.05), topEnd, (t) => s * broad * (0.4 - 0.2 * t + 0.05 * bump(t, 0.93, 0.16)), 1.35, { ...body, cover: 0.62 }, 0.22);
    push(volumes, from(-0.3, -0.2), lowEnd, (t) => s * broad * (0.32 - 0.15 * t), 1.7, { ...body, cover: 0.55, back: pig.back.clone().lerp(pig.belly, 0.45) }, 0.16);
    push(hollows, from(0.02, -0.1), from(long * 1.25, -0.13 - gape * long * 0.62), (t) => s * broad * (0.17 + 0.09 * t) * (build ? 0.92 : 1), build ? 4.2 - gape * 12 : 1.9 - gape * 3, gut, 0.05);
    for (const k of [1, -1]) push(hollows, topEnd.clone().addScaledVector(rise, 0.13 * s * broad).addScaledVector(wide, 0.09 * s * broad * k).addScaledVector(dir, 0.06 * s), topEnd.clone().addScaledVector(rise, 0.02 * s).addScaledVector(wide, 0.12 * s * broad * k).addScaledVector(dir, -0.03 * s), () => s * 0.035, 1, gut, 0.03);
    // the tongue
    push(volumes, from(0.05, -0.2), from(long * 0.75, -0.17 - gape * long * 0.75), (t) => s * broad * (0.13 - 0.05 * t), 2.2, { ...gut, back: new THREE.Color('#9a4a48'), belly: new THREE.Color('#9a4a48') }, 0.03);
    if (afar) return;
    const n = Math.round(7 + 4 * r());
    for (const jaw of [1, -1]) for (const k of [1, -1]) for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n, big = grazer ? 0.75 : 0.55 + 0.75 * bump(t, 0.82, 0.12) + 0.35 * r(), z = lerp(build ? 0.42 * long : 0.18, long * (jaw > 0 ? 1.0 : 0.93), t);
      const w = broad * (jaw > 0 ? lerp(0.3, 0.17, t) : lerp(0.25, 0.14, t)) * Math.sqrt(1 - Math.max(0, (t - 0.8) / 0.2) ** 2 * 0.75) * k * (build ? 0.86 : 1), u = jaw > 0 ? lerp(-0.07, -0.1, t) : lerp(-0.2, -0.19 - gape * long, t) + (build ? 0.05 : 0);
      const foot = from(z, u, w), way = rise.clone().multiplyScalar(-jaw).addScaledVector(dir, 0.12).addScaledVector(wide, 0.12 * k).normalize(), tall = s * (grazer ? 0.05 : build ? 0.075 : 0.11) * big;
      sweep(x, curve([foot.clone().addScaledVector(way, -0.35 * tall), foot.clone().addScaledVector(way, 0.45 * tall), foot.clone().addScaledVector(way, tall).addScaledVector(dir, -0.18 * tall)], 5), grazer ? (q) => s * 0.03 * (1 - q ** 6) : (q) => s * 0.03 * Math.min(1.2, big) * (1 - q) ** 0.8, sides(7), wide, ivory, bone, m, 1, false);
    }
  }

  /** A plant's mouth: a trap of two hinged leaves, red within, with a comb of teeth along each edge. */
  function trap(from: (k: number, u?: number, w?: number) => THREE.Vector3, s: number, m: Motion, wide: THREE.Vector3, rise: THREE.Vector3, r: () => number) {
    const gape = 0.5 + 0.25 * r(), n = afar ? 0 : fine > 0.6 ? 11 : 7, inside = pig.flesh.clone().lerp(new THREE.Color('#8a2f30'), 0.45);
    for (const k of [1, -1]) {
      // each half goes along the hinge, and curves up and over from it
      const over = (t: number, q: number) => from(-0.45 + 1.15 * t, (0.06 + 0.8 * q * Math.cos(gape * 0.9)) * Math.sin(Math.PI * Math.min(1, 0.12 + 0.8 * t)) ** 0.6 - 0.18, k * (0.03 + 0.62 * Math.sin(gape) * q * (1.35 - 0.6 * q)) * Math.sin(Math.PI * Math.min(1, 0.12 + 0.8 * t)) ** 0.6);
      const feet: THREE.Vector3[] = [], tops: THREE.Vector3[] = [], ribs = fine > 0.6 ? 13 : afar ? 4 : 8;
      for (let j = 0; j < ribs; j++) { feet.push(over(j / (ribs - 1), 0)); tops.push(over(j / (ribs - 1), 1)); }
      web(x, feet, tops, fine > 0.6 ? 14 : afar ? 3 : 7, fine > 0.6 ? 3 : 1, 0.12 * k, (_, t) => inside.clone().lerp(pig.leaf, Math.max(0, t - 0.55) * 1.8), { color: inside, roughness: 0.25, soft: 0.2 }, m);
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n, foot = over(t, 0.97), way = over(t, 1).sub(over(t, 0.7)).normalize().addScaledVector(wide, -0.75 * k).addScaledVector(rise, 0.2).normalize(), long = s * 0.34 * (0.7 + 0.3 * Math.sin(Math.PI * t));
        sweep(x, curve([foot, foot.clone().addScaledVector(way, 0.55 * long).addScaledVector(rise, 0.05 * long), foot.clone().addScaledVector(way, long)], fine > 0.6 ? 7 : 4), (q) => s * 0.022 * (1 - q) + s * 0.003, sides(6), rise, (q) => pig.leaf.clone().lerp(inside, q), { color: pig.leaf, roughness: 0.4 }, m, 1, false);
      }
    }
  }

  /** A plant's own body: a stem that swells at its foot and leans a little as it rises, with young leaves at the top of it. */
  function standing(o: (w: number, u: number, z: number) => THREE.Vector3, s: number, m: Motion, r: () => number) {
    const { foot, crown, thick } = stem!, lean = 0.22 * (r() - 0.5), sway = 0.22 * (r() - 0.5), mid = 0.45 * (foot + crown), bulb = 1.25 + 1.1 * genes.figure;
    const bark: Coat = { ...stalk, back: new THREE.Color('#5d4a35').lerp(pig.back, 0.4), belly: new THREE.Color('#4a3b2a').lerp(pig.back, 0.4), tip: pig.leaf.clone().lerp(pig.back, 0.45), cover: 0.3 * genes.fuzz, soft: 0.1 };
    const push = (a: THREE.Vector3, b: THREE.Vector3, radius: (t: number) => number, run: [number, number]) => volumes.push({ form: 'length', a, b, radius, widest: Math.max(...[0, 0.25, 0.5, 0.75, 1].map(radius)), flat: 1, axes: [], half: new THREE.Vector3(), melt: s * 0.1, coat: bark, motion: m, run, size: s });
    push(o(0, foot, 0), o(lean, mid, sway), (t) => s * thick * (1 + (bulb - 1) * Math.cos(t * (Math.PI / 2)) ** 0.7), [0, 0.5]);
    push(o(lean, mid, sway), o(0, crown, 0), (t) => s * thick * (1 - 0.35 * t), [0.5, 1]);
    const n = afar ? 4 : 7, tint = (q: number, t: number) => pig.leaf.clone().lerp(pig.leafBack, 0.1 + 0.3 * t).multiplyScalar(1.05 - 0.25 * Math.abs(q));
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + r() * 0.5, open = 0.12 + 0.5 * (1 - k / n), long = 0.95 - 0.07 * k, out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), at = (u: number, w: number) => o(0, crown + u * long, 0).addScaledVector(out, w * long * s);
      leaf(x, curve([at(-0.1, 0.02), at(0.3, 0.25 * open), at(0.68, 0.7 * open), at(0.85 - 0.35 * open, 1.35 * open)], fine > 0.6 ? 14 : 7), s * (0.24 + 0.14 * genes.grain) * (afar ? 1.3 : 1), new THREE.Vector3(-out.z, 0, out.x), OUTLINES[Math.floor(genes.grain * 3.99)]!, { cols: fine > 0.6 ? 9 : afar ? 3 : 5, cup: 0.4, ripple: 0.08, own: r() }, tint, { color: pig.leaf, roughness: 0.42, glow: 0.05, follows: 2, soft: 0.35 }, m, false);
    }
  }

  /** Light organs. A blade grows as a frond (a stem with leaflets), anything else as a rosette or a fan of thick leaves. */
  function fronds(p: PlacedPart, from: (k: number, u?: number, w?: number) => THREE.Vector3, m: Motion, s: number, wide: THREE.Vector3, rise: THREE.Vector3, dir: THREE.Vector3, r: () => number, i: number) {
    const style = genes.figure, spot = pig.accent.clone().lerp(new THREE.Color('#7a2f33'), genes.warm);
    const tint = (q: number, t: number) => pig.leaf.clone().lerp(pig.leafBack, 0.15 + 0.25 * t).lerp(spot, Math.max(0, Math.abs(q) ** 4 * 0.45 + 0.3 * t ** 5)).multiplyScalar(0.9 + 0.2 * Math.abs(q));
    const paint: Paint = { color: pig.leaf, roughness: 0.42, glow: 0.05, follows: 2, soft: 0.35 };
    const push = (a: THREE.Vector3, b: THREE.Vector3, radius: (t: number) => number) => volumes.push({ form: 'length', a, b, radius, widest: Math.max(radius(0), radius(0.5), radius(1)), flat: 1, axes: [], half: new THREE.Vector3(), melt: s * 0.12, coat: stalk, motion: m, run: [0.5, 0.5], size: s });
    push(from(-0.45), from(0.05), (t) => s * (stem ? 0.055 - 0.02 * t : 0.13 - 0.05 * t));
    const sag = UP.clone().multiplyScalar(-0.16 * s);
    if (p.shape === 'blade' || p.shape === 'cone' || p.shape === 'capsule') {
      const spine = curve([from(-0.35), from(0.25, 0.04), from(0.9, 0.05).add(sag.clone().multiplyScalar(0.4)), from(1.45, -0.05).add(sag)], 20), n = afar ? 4 : Math.round((fine > 0.6 ? 7 : 5) + 4 * style);
      if (style < 0.3 || fine < 0.07) { // one great leaf, with two small ones at its foot
        leaf(x, spine, s * 1.05, wide, OUTLINES[Math.floor(genes.grain * 3.99)]!, { cols: fine > 0.6 ? 13 : 7, cup: 0.35, ripple: 0.14, own: r() }, tint, paint, m);
        if (stem && !afar) for (let j = 0; j < 3; j++) for (const k of [1, -1]) { // and on a plant a spray of lesser ones along the bough
          const z = -0.35 + 0.34 * j + 0.1 * r(), long = 0.72 - 0.1 * j + 0.15 * r(), lift = 0.12 + 0.25 * r();
          leaf(x, curve([from(z), from(z + 0.2 * long, 0.6 * lift, 0.5 * long * k), from(z + 0.45 * long, 0.5 * lift - 0.05, long * k)], fine > 0.6 ? 12 : 5), s * (0.3 + 0.14 * genes.grain), dir.clone().addScaledVector(wide, -0.5 * k).multiplyScalar(k).normalize(), OUTLINES[Math.floor(genes.grain * 3.99)]!, { cols: fine > 0.6 ? 9 : 4, cup: 0.35, ripple: 0.1, own: r() }, tint, paint, m);
        }
        for (const k of [1, -1]) leaf(x, curve([from(-0.2), from(0.1, 0.08, 0.3 * k), from(0.45, 0.02, 0.62 * k)], 10), s * 0.42, dir.clone().addScaledVector(wide, -0.6 * k).normalize(), OUTLINES[0]!, { cols: 7, cup: 0.3, ripple: 0.1, own: r() }, tint, paint, m);
      } else { // a frond
        sweep(x, spine, (t) => s * 0.05 * (1 - t) + s * 0.008, sides(8), wide, () => pig.leafBack, { color: pig.leafBack, roughness: 0.6 }, m);
        for (let k = 0; k < n; k++) for (const h of [1, -1]) {
          const t = 0.2 + (0.76 * (k + (h > 0 ? 0 : 0.3))) / n, o = spine[Math.min(spine.length - 1, Math.round(t * (spine.length - 1)))]!, long = s * (0.72 * Math.sin(Math.PI * (0.18 + 0.74 * t)) + 0.1), way = wide.clone().multiplyScalar(h).addScaledVector(dir, 0.55 + 0.5 * t).normalize();
          const up = rise.clone().multiplyScalar(0.12 + 0.1 * r());
          leaf(x, curve([o, o.clone().addScaledVector(way, long * 0.5).addScaledVector(up, long), o.clone().addScaledVector(way, long).addScaledVector(UP, -0.12 * long)], fine > 0.6 ? 9 : 7), s * (0.2 + 0.16 * genes.grain) * (afar ? 1.7 : 1), dir.clone().multiplyScalar(h).addScaledVector(way, -dir.dot(way) * h).normalize(), OUTLINES[0]!, { cols: fine > 0.6 ? 7 : 3, cup: 0.35, ripple: 0.08, own: r() }, tint, paint, { ...m, t0: m.t0 + m.dt * t, dt: 0 });
        }
      }
      return;
    }
    // a rosette: rings of thick leaves, the outer ones lying open and the inner ones still cupped
    const rings = fine > 0.6 ? 3 : afar ? 1 : 2, about = fine < 0.07 ? 5 : 5 + Math.round(4 * style);
    for (let ring = 0; ring < rings; ring++) for (let k = 0; k < about - ring; k++) {
      const a = ((k + ring * 0.5) / (about - ring)) * Math.PI * 2 + i, out = wide.clone().multiplyScalar(Math.cos(a)).addScaledVector(rise, Math.sin(a)), long = s * (0.86 - 0.22 * ring) * (0.88 + 0.24 * r()), open = 0.18 + 0.42 * ring;
      const o = from(-0.12 + 0.05 * ring), path = curve([o, o.clone().addScaledVector(out, long * 0.45).addScaledVector(dir, long * (open * 0.45 - 0.02)), o.clone().addScaledVector(out, long * (1 - open * 0.3)).addScaledVector(dir, long * (open + 0.12))], fine > 0.6 ? 14 : 10);
      leaf(x, path, s * (0.62 - 0.09 * ring), new THREE.Vector3().crossVectors(out, dir), OUTLINES[genes.grain > 0.5 ? 3 : 0]!, { cols: fine > 0.6 ? 9 : 5, cup: 0.45, ripple: 0.06, own: r() }, tint, paint, m, false);
    }
  }

  /** An organ the world granted (docs/world/PETITIONS.md): the form and colour its grant gave it, grown as flesh. */
  function granted(p: PlacedPart, from: (k: number, u?: number, w?: number) => THREE.Vector3, m: Motion, s: number, wide: THREE.Vector3, rise: THREE.Vector3, dir: THREE.Vector3, r: () => number) {
    const kind = kindOf(p.role), still: [number, number] = [0.5, 0.5];
    const push = (a: THREE.Vector3, b: THREE.Vector3, radius: (t: number) => number, coat: Coat, melt = 0.2) => volumes.push({ form: 'length', a, b, radius, widest: Math.max(radius(0), radius(0.5), radius(1)), flat: 1, axes: [], half: new THREE.Vector3(), melt: s * melt, coat, motion: m, run: still, size: s });
    push(from(-0.4), from(0), () => s * 0.24, body, 0.25);
    if (!kind) return;
    // its hue marks it as new, but it is living tissue: the bearer's own colours run into it
    const hue = new THREE.Color().setHSL(kind.look.hue, 0.34, 0.22).lerp(pig.back, 0.4), tone = (k: number) => pig.back.clone().lerp(hue, k), glow = kind.look.glow * 0.5;
    const paint: Paint = { color: hue, roughness: 0.4, glow: glow * 0.35 };
    switch (kind.look.form) {
      case 'spike':
        for (const [k, a, tilt] of [[1, 0, 0], [0.6, 1.1, 0.55], [0.5, 3.4, 0.6], [0.42, 5.0, 0.5]] as const) {
          const way = dir.clone().addScaledVector(wide, Math.cos(a) * tilt).addScaledVector(rise, Math.sin(a) * tilt).normalize();
          sweep(x, curve([from(-0.25), from(0).addScaledVector(way, 0.5 * k * s), from(0).addScaledVector(way, 1.5 * k * s).addScaledVector(rise, 0.1 * k * s)], fine > 0.6 ? 16 : 6), (t) => s * 0.15 * k * (1 - t) ** 0.9 + 0.002, sides(12), wide, (t) => tone(0.2 + 0.7 * t), { ...hornPaint, glow: glow * 0.2 }, m, 1, false);
        }
        break;
      case 'frond':
        for (let b = 0; b < 3; b++) { // plumes, like a moth's feelers
          const lean = (b - 1) * 0.6, spine = curve([from(-0.2), from(0.4, 0.1, lean * 0.4), from(1.0, 0.12, lean * 0.9), from(1.5, -0.1, lean * 1.25)], 18);
          sweep(x, spine, (t) => s * 0.045 * (1 - t) + 0.003, sides(6), rise, () => tone(0.3), { color: hue, roughness: 0.6 }, m, 1, false);
          const n = fine > 0.6 ? 17 : afar ? 5 : 7;
          for (let k = 2; k < n; k++) for (const h of [1, -1]) { const t = k / n, o = spine[Math.round(t * 18)]!, way = wide.clone().multiplyScalar(h).addScaledVector(dir, 0.7).normalize(), long = s * 0.42 * Math.sin(Math.PI * (0.15 + 0.8 * t)); leaf(x, curve([o, o.clone().addScaledVector(way, long * 0.55), o.clone().addScaledVector(way, long).addScaledVector(rise, 0.1 * long)], 4), s * (afar ? 0.2 : 0.075), dir, OUTLINES[2]!, { cols: 3, own: r() }, (_, q) => tone(0.4 + 0.5 * q), paint, m, false); }
        }
        break;
      case 'bulb':
        for (let b = 0; b < 4; b++) {
          const a = b * 1.7 + 0.4, w = b ? 0.34 : 0, k = b ? 0.55 : 1, tip = from(b ? 0.62 : 0.95, Math.sin(a) * w, Math.cos(a) * w), path = curve([from(-0.2), from(0.2, Math.sin(a) * w * 0.6, Math.cos(a) * w * 0.6), tip], 9);
          sweep(x, path, (t) => s * 0.07 * k * (1.3 - 0.6 * t), sides(8), wide, () => tone(0.25), { color: hue, roughness: 0.5 }, m, 1, false);
          sweep(x, curve([tip.clone().addScaledVector(dir, -0.08 * s * k), tip.clone().addScaledVector(dir, 0.2 * s * k), tip.clone().addScaledVector(dir, 0.52 * s * k)], fine > 0.6 ? 16 : 7), (t) => s * 0.27 * k * Math.sin(Math.PI * Math.min(1, t * 0.97 + 0.02)) ** 0.6, sides(18), wide, () => hue.clone().lerp(new THREE.Color('#ffe9c8'), 0.25), { color: hue, roughness: 0.12, glow: glow, stuff: STUFF.gel }, m, 1, false);
        }
        break;
      case 'ridge':
        push(from(0, 0, -0.62), from(0, 0, 0.62), () => s * 0.2, { ...body, back: tone(0.35) });
        for (let k = 0; k < 7; k++) { const q = k / 6 - 0.5, tall = 0.62 * Math.cos(q * 2.2); sweep(x, curve([from(0.02, 0, q * 1.35), from(tall * 0.6, 0.05, q * 1.5), from(tall, 0.2, q * 1.6)], 8), (t) => s * 0.11 * (1 - t) ** 0.8, sides(9), wide, (t) => tone(0.3 + 0.6 * t), { ...hornPaint, glow: glow * 0.25 }, m, 1.6, false); }
        break;
      case 'whorl':
        for (let k = 0; k < 6; k++) { // gills held outside the body, as a young newt's are
          const a = (k / 6) * Math.PI * 2 + 0.3, out = wide.clone().multiplyScalar(Math.cos(a)).addScaledVector(rise, Math.sin(a)), o = (u: number, w: number) => from(u).addScaledVector(out, w * s), spine = curve([o(-0.1, 0.05), o(0.35, 0.4), o(0.5, 0.85), o(0.35, 1.15)], 14);
          sweep(x, spine, (t) => s * 0.05 * (1 - 0.8 * t), sides(7), dir, () => tone(0.6), { color: hue, roughness: 0.3 }, m, 1, false);
          const n = fine > 0.6 ? 12 : 5;
          for (let j = 1; j < n; j++) for (const h of [1, -1]) { const q = spine[Math.round((j / n) * 14)]!, way = new THREE.Vector3().crossVectors(out, dir).multiplyScalar(h * 0.8).addScaledVector(out, 0.5).normalize(); sweep(x, curve([q, q.clone().addScaledVector(way, 0.12 * s), q.clone().addScaledVector(way, 0.26 * s).addScaledVector(dir, -0.06 * s)], 4), (t) => s * 0.018 * (1 - 0.7 * t), 4, dir, () => tone(0.85), { ...paint, glow: glow * 0.5 }, m, 1, false); }
        }
        break;
      case 'veil':
        for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2, out = wide.clone().multiplyScalar(Math.cos(a)).addScaledVector(rise, Math.sin(a)), o = (u: number, w: number) => from(u).addScaledVector(out, w * s); leaf(x, curve([o(-0.05, 0.05), o(0.3, 0.45), o(0.28, 0.85), o(0.02, 1.1)], fine > 0.6 ? 30 : 7), s * 1.15, new THREE.Vector3().crossVectors(out, dir), OUTLINES[1]!, { cols: fine > 0.6 ? 17 : 5, cup: 0.12, ripple: 0.16, own: k * 0.2, ribs: 1 }, (_, t) => tone(0.25 + 0.6 * t), paint, m, false); }
        break;
    }
  }
  return { volumes, hollows, extras: x, skin: sk, grip };
}

const STILL_OF = (m: Motion): Motion => ({ ...m, kind: 0, dt: 0 });

/** An eye: a ball with a domed cornea, and two lids of the body's own skin over it. The iris and pupil are drawn point by point in the shader. */
function eye(f: Form, at: THREE.Vector3, dir: THREE.Vector3, rise: THREE.Vector3, wide: THREE.Vector3, r: number, sk: Skin, m: Motion, lid: Coat, fine: number) {
  const N = fine > 0.6 ? 28 : fine < 0.2 ? 6 : 12, M = fine > 0.6 ? 20 : fine < 0.2 ? 4 : 9, first = f.count, from = f.index.length, n = new THREE.Vector3(), p = new THREE.Vector3(), rest = new THREE.Vector3(), iris = sk.pigments.iris;
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
    const out = (j / (M - 1)) * Math.PI * 0.62, turn = (i / N) * Math.PI * 2, dome = 1 + 0.09 * Math.max(0, 1 - (out / 0.72) ** 2);
    const u = Math.sin(out) * Math.cos(turn), w = Math.sin(out) * Math.sin(turn), k = Math.cos(out);
    n.copy(dir).multiplyScalar(k).addScaledVector(wide, u).addScaledVector(rise, w);
    p.copy(at).addScaledVector(n, r * dome);
    f.point(p, n, iris, { color: iris, roughness: 0.04, stuff: STUFF.eye }, m, 0.5, rest.set(u, w, k), 0.9);
  }
  f.weave(first, N, M, true);
  f.smooth(first, from);
  // the lids: parts of a slightly larger ball, folded at their edge. They turn about the line between the eye's corners to blink.
  if (fine < 0.2) return;
  const L = fine > 0.6 ? 14 : 7, K = fine > 0.6 ? 9 : 5;
  for (const h of [1, -1]) {
    const a0 = f.count, i0 = f.index.length, motion: Motion = { ...m, kind: 4 as Motion['kind'], phase: 0, amp: h > 0 ? 0.62 : -0.34, axis: wide, swing: at, t0: 1, dt: 0 };
    for (let j = 0; j < K; j++) for (let i = 0; i < L; i++) {
      const across = (i / (L - 1) - 0.5) * Math.PI * 0.86, edge = j / (K - 1), open = h > 0 ? 0.46 : 0.62;
      // from behind the rim of the socket down to the free edge, which arches over the iris
      const lift = lerp(h > 0 ? 1.22 : 1.5, open * (0.35 + 0.65 * Math.cos(across)), edge) * h, thick = 1.07 + 0.05 * bump(edge, 0.86, 0.14) - (edge === 1 ? 0.09 : 0);
      n.copy(wide).multiplyScalar(Math.sin(across)).addScaledVector(dir, Math.cos(across) * Math.cos(lift)).addScaledVector(rise, Math.cos(across) * Math.sin(lift));
      p.copy(at).addScaledVector(n, r * thick);
      f.point(p, n, lid.back.clone().multiplyScalar(edge > 0.9 ? 0.35 : 0.9), { color: lid.back, roughness: 0.7, soft: 0.2, leather: 0.9 }, motion, 0, p, 0.85);
    }
    f.weave(a0, L, K);
    if (h > 0) for (let k = i0; k < f.index.length; k += 3) [f.index[k + 1], f.index[k + 2]] = [f.index[k + 2]!, f.index[k + 1]!];
    f.smooth(a0, i0);
  }
}
