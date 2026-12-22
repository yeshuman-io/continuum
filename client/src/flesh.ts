/**
 * An Emergent in full detail: the same body bodies.ts builds, as one
 * continuous skin instead of joined pieces.
 *
 * Every part the genome grows becomes a soft volume. Where volumes meet they
 * run into each other, so a limb grows out of a flank rather than being stuck
 * to it. The surface of all of them together is found on a grid (surface
 * nets), and then given its relief: scales, folds, ribs, a crest and veins.
 * Nothing here is sculpted. How strong each kind of relief is comes from genes
 * the lineage already passes on (its display's pattern and its song's phrase),
 * so kin wear the same skin and a mutation can change it.
 *
 * The result carries the same animation values at each point as the plain
 * body, so the same material draws it and it moves the same way.
 */
import * as THREE from 'three';
import { ADULT, layout, sanitizeDisplay, songOf, type Genome, type PlacedPart } from '@sim';
import { bodyGeometry, CLAW, FINE, hsl, motions, piece, place, tissues, vec, type Motion, type Tissue } from './bodies';

/** Cells along the longest side of a body. More is finer, and costs with the square. */
const CELLS = 150;
/** Cells in a block: whole blocks far from any surface are skipped. */
const BLOCK = 6;

/** What a volume is made of: which relief it wears. */
type Hide = 'skin' | 'tail' | 'limb' | 'plate' | 'sac' | 'gut' | 'lobe';

/** One soft volume: a tapering length from `a` to `b`, or a ball or rounded box stretched along its axes. */
interface Volume {
  form: 'length' | 'ball' | 'box';
  a: THREE.Vector3; b: THREE.Vector3; radius: (t: number) => number; widest: number;
  /** Rows: the volume's own axes (unit), and half its size along each. */
  axes: THREE.Vector3[]; half: THREE.Vector3;
  /** How widely it melts into its neighbours. */
  melt: number;
  tissue: Tissue; tip?: Tissue; motion: Motion; along: boolean; hide: Hide; size: number;
}

/** How strongly a lineage wears each kind of relief, 0..1, from genes it already passes on. */
interface Hidework { scales: number; scaleSize: number; folds: number; ribs: number; crest: number; veins: number; slit: number; iris: number }
function hidework(g: Genome): Hidework {
  const d = g.display ?? sanitizeDisplay(undefined, g.hue), s = songOf(g).phrase;
  return { scales: s[0], scaleSize: 6 + 9 * s[1], folds: 0.25 + 0.75 * s[2], ribs: 0.25 + 0.75 * s[3], crest: Math.max(0, d.ornament * 1.2 - 0.1), veins: d.pattern[2], slit: d.pattern[0], iris: d.pattern[1] };
}

// ---------------------------------------------------------------- noise

const hash = (x: number, y: number, z: number, k: number) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function smoothNoise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), s = (t: number) => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j), w = s(z - k);
  const l = (a: number, b: number, t: number) => a + (b - a) * t, at = (a: number, b: number, c: number) => hash(i + a, j + b, k + c, 1);
  return l(l(l(at(0, 0, 0), at(1, 0, 0), u), l(at(0, 1, 0), at(1, 1, 0), u), v), l(l(at(0, 0, 1), at(1, 0, 1), u), l(at(0, 1, 1), at(1, 1, 1), u), v), w);
}
/** Lines where noise crosses its middle: 1 on a line, 0 away from it. */
const line = (x: number, y: number, z: number, thin: number) => Math.max(0, 1 - Math.abs(smoothNoise(x, y, z) - 0.5) * 2 * thin);
/** A scatter of points, one a cell: how far the edge of a point's own ground is (0 on the edge), and a number of its own. */
const plate = { edge: 0, own: 0 };
function plates(x: number, y: number, z: number): typeof plate {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let near = 9, next = 9, own = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    const dx = i + a + 0.15 + 0.7 * hash(i + a, j + b, k + c, 2) - x, dy = j + b + 0.15 + 0.7 * hash(i + a, j + b, k + c, 3) - y, dz = k + c + 0.15 + 0.7 * hash(i + a, j + b, k + c, 4) - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < near) { next = near; near = d; own = hash(i + a, j + b, k + c, 5); } else if (d < next) next = d;
  }
  plate.edge = Math.sqrt(next) - Math.sqrt(near);
  plate.own = own;
  return plate;
}
const rise = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- volumes

/** Distance from a point to one volume (about right near its surface, which is where it matters), and how far along it. */
const hit = { d: 0, t: 0.5 };
function toVolume(v: Volume, x: number, y: number, z: number): typeof hit {
  if (v.form === 'length') {
    const ax = v.b.x - v.a.x, ay = v.b.y - v.a.y, az = v.b.z - v.a.z, px = x - v.a.x, py = y - v.a.y, pz = z - v.a.z;
    const t = Math.min(1, Math.max(0, (px * ax + py * ay + pz * az) / (ax * ax + ay * ay + az * az)));
    hit.t = t;
    hit.d = Math.hypot(px - ax * t, py - ay * t, pz - az * t) - v.radius(t);
    return hit;
  }
  const px = x - v.a.x, py = y - v.a.y, pz = z - v.a.z, [e, f, g] = v.axes as [THREE.Vector3, THREE.Vector3, THREE.Vector3], h = v.half;
  const u = px * e.x + py * e.y + pz * e.z, w = px * f.x + py * f.y + pz * f.z, s = px * g.x + py * g.y + pz * g.z;
  hit.t = Math.min(1, Math.max(0, w / (2 * h.y) + 0.5));
  if (v.form === 'box') {
    const round = 0.42 * Math.min(h.x, h.y, h.z), a = Math.abs(u) - h.x + round, b = Math.abs(w) - h.y + round, c = Math.abs(s) - h.z + round;
    hit.d = Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - round;
    return hit;
  }
  const k = Math.hypot(u / h.x, w / h.y, s / h.z), l = Math.hypot(u / (h.x * h.x), w / (h.y * h.y), s / (h.z * h.z));
  hit.d = l > 1e-6 ? (k * (k - 1)) / l : -Math.min(h.x, h.y, h.z);
  return hit;
}

interface Hollow { at: THREE.Vector3; r: number }
interface Clay { volumes: Volume[]; hollows: Hollow[]; extras: THREE.BufferGeometry[] }

/** The volumes of a body, and the hard and thin things that stay pieces of their own: eyes, teeth, claws, leaves. */
function clay(genome: Genome, stage: number, work: Hidework): Clay {
  const parts = layout(genome, stage), move = motions(parts), skin = tissues(genome.hue);
  const volumes: Volume[] = [], hollows: Hollow[] = [], extras: THREE.BufferGeometry[] = [];
  // lips: the lineage's own flesh, darkened and flushed
  const lip: Tissue = { ...skin.lips, color: skin.flesh.color.clone().lerp(skin.lips.color, 0.45).multiplyScalar(0.6), glow: 0 };
  const bone: Tissue = { color: hsl(0.11, 0.3, 0.82), glow: 0, roughness: 0.3, follows: 0 };
  parts.forEach((p, i) => {
    const s = p.size, m = move[i]!, at = vec(p.pos), root = i === 0 || p.parent < 0;
    const dir = root ? new THREE.Vector3(0, 1, 0) : vec(p.dir).normalize(), lat = root ? new THREE.Vector3(1, 0, 0) : vec(p.lat);
    const up = new THREE.Vector3().crossVectors(lat, dir).normalize(), side = new THREE.Vector3().crossVectors(dir, up).normalize();
    const last = p.chain < 0 || !parts.some((q) => q.parent === i && q.chain === p.chain);
    const from = (k: number) => at.clone().addScaledVector(dir, k);
    const length = (a: THREE.Vector3, b: THREE.Vector3, radius: (t: number) => number, tissue: Tissue, hide: Hide, more: Partial<Volume> = {}) => {
      let widest = 0;
      for (let k = 0; k <= 8; k++) widest = Math.max(widest, radius(k / 8));
      volumes.push({ form: 'length', a, b, radius, widest, axes: [], half: new THREE.Vector3(), melt: s * 0.3, tissue, motion: m, along: true, hide, size: s, ...more });
    };
    const lump = (form: 'ball' | 'box', c: THREE.Vector3, sx: number, sy: number, sz: number, tissue: Tissue, hide: Hide, more: Partial<Volume> = {}) =>
      volumes.push({ form, a: c, b: c, radius: () => 0, widest: Math.hypot(sx, sy, sz) / (form === 'box' ? 1 : 1.7), axes: [side, dir, up], half: new THREE.Vector3(sx / 2, sy / 2, sz / 2), melt: s * 0.3, tissue, motion: m, along: false, hide, size: s, ...more });
    /** A part's own shape, as a volume. */
    const own = (sx: number, sy: number, sz: number, tissue: Tissue, hide: Hide, more: Partial<Volume> = {}) => {
      if (p.shape === 'cube') lump('box', at, sx, sy, sz, tissue, hide, more);
      else if (p.shape === 'cone') length(from(-sy * 0.3), from(sy * 0.46), (t) => (sx / 2) * (0.88 - 0.76 * t), tissue, hide, more);
      else if (p.shape === 'capsule' || p.shape === 'cylinder') { const r = (sx / 2) * (p.shape === 'capsule' ? 0.82 : 0.95), l = Math.max(0.02, sy / 2 - r * 0.8); length(from(-l), from(l), () => r, tissue, hide, more); }
      else lump('ball', at, sx, p.shape === 'disc' ? sy * 0.45 : sy, p.shape === 'blade' ? sz * 0.35 : sz, tissue, hide, more);
    };
    const claw = (c: THREE.Vector3, way: THREE.Vector3, k: number) => extras.push(piece(CLAW, place(c, way, lat, k * 0.5, k * 1.25, k * 0.5), bone, m, false, 1));

    switch (p.role) {
      case 'core': own(s, s, s, skin.core, 'skin'); break;
      case 'store': own(s, s * (p.shape === 'capsule' ? 1.2 : 1), s, skin.store, 'sac', { along: p.chain >= 0 }); break;
      case 'armor': own(s * (p.shape === 'disc' ? 1.5 : 1.2), s * 0.8, s * (p.shape === 'disc' ? 1.5 : 1.2), skin.armor, 'plate', { melt: s * 0.14 }); break;
      case 'lobe': lump('ball', at, s * 1.1, s, s * 1.1, skin.lobe, 'lobe', { melt: s * 0.16 }); break;
      case 'voice': lump('ball', at, s * 1.1, s * 1.35, s * 1.1, skin.voice, 'sac', { melt: s * 0.2 }); break;
      case 'flagellum': {
        const thin = p.shape === 'blade';
        if (thin) { extras.push(leaf(s * 1.5, s * (last ? 2.4 : 1.7), 0.05, place(from(s * (last ? 0.75 : 0.4)), dir, up, 1, 1, 1), skin.flagellum, m, true)); length(from(-s * 0.4), from(s * (last ? 1.5 : 0.9)), (t) => s * (0.2 - 0.17 * t), skin.flagellum, 'tail'); }
        else if (last) length(from(-s * 0.4), from(s * 2), (t) => s * 0.4 * (1 - 0.9 * t ** 1.3), skin.flagellum, 'tail');
        else length(from(-s * 0.6), from(s * 0.6), () => s * 0.38, skin.flagellum, 'tail');
        break;
      }
      case 'leg': {
        if (!last) { length(from(-s * 0.6), from(s * 0.62), (t) => s * (0.2 + 0.07 * Math.exp(-(((t - 0.95) / 0.12) ** 2)) + 0.05 * Math.sin(t * Math.PI)), skin.leg, 'limb', { melt: s * 0.2 }); break; }
        // a thigh, a knee and a shin, and toes that spread the way the body goes
        const len = s * (p.chain >= 0 ? 1.5 : 1.9), foot = from(len - s * 0.5), knee = p.chain >= 0 ? 0 : 0.06;
        length(from(-s * 0.45), foot, (t) => s * (0.27 - 0.16 * t + 0.05 * Math.sin(Math.min(1, t * 2.2) * Math.PI) + knee * Math.exp(-(((t - 0.52) / 0.09) ** 2))), skin.leg, 'limb', { melt: s * 0.2, tip: skin.foot });
        const flat = new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z);
        if (flat.lengthSq() < 0.1) flat.copy(up);
        flat.normalize();
        for (const k of [-0.75, 0, 0.75]) {
          const way = flat.clone().applyAxisAngle(dir, k).addScaledVector(dir, 0.18).normalize(), end = foot.clone().addScaledVector(way, s * 0.42);
          length(foot.clone(), end, (t) => s * (0.1 - 0.035 * t), skin.foot, 'limb', { melt: s * 0.07, along: false, motion: { ...m, t0: m.t0 + m.dt, dt: 0 } });
          claw(end.clone().addScaledVector(way, s * 0.07), way, s * 0.17);
        }
        break;
      }
      case 'eye': {
        // a wet ball deep in a socket of flesh, with a heavy brow
        extras.push(eyeball(s, place(from(s * 0.02), dir, lat, s * 0.88, s * 0.88, s * 0.88), genome.hue, work, m));
        lump('ball', from(-s * 0.2), s * 1.3, s * 1.0, s * 1.3, skin.flesh, 'skin', { melt: s * 0.2 });
        const brow = new THREE.Vector3(0, 1, 0).addScaledVector(dir, -dir.y);
        if (brow.lengthSq() > 0.05) { brow.normalize(); const c = from(s * 0.2).addScaledVector(brow, s * 0.44), w = new THREE.Vector3().crossVectors(brow, dir).multiplyScalar(s * 0.36); length(c.clone().sub(w), c.clone().add(w), () => s * 0.13, skin.flesh, 'skin', { melt: s * 0.16, along: false }); }
        break;
      }
      case 'mouth': {
        // a muzzle with a hollow in it, lips round the hollow and a ring of teeth
        length(from(-s * 0.35), from(s * 0.36), (t) => s * (0.47 - 0.09 * t), skin.flesh, 'skin', { along: false });
        const mouth = from(s * 0.5), r = s * 0.27;
        hollows.push({ at: mouth, r });
        const n = 14;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2, on = (q: number) => from(s * 0.45).addScaledVector(side, Math.cos(q) * r * 1.12).addScaledVector(up, Math.sin(q) * r * 1.12);
          length(on(a), on(b), () => s * 0.07, lip, 'gut', { melt: s * 0.12, along: false });
          const out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)), way = dir.clone().multiplyScalar(0.55).addScaledVector(out, -0.85).normalize();
          extras.push(piece(FINE.cone, place(from(s * 0.36).addScaledVector(out, r * 0.78), way, lat, s * 0.075, s * (k % 2 ? 0.2 : 0.28), s * 0.075), bone, m));
        }
        break;
      }
      case 'photo': {
        const flat = p.shape === 'blade';
        extras.push(flat ? leaf(s * 1.05, s * 1.9, 0.07, place(from(s * 0.45), dir, lat, 1, 1, 1), skin.photo, m, true) : pad(s * 1.5, s * 0.34, place(at, dir, lat, 1, 1, 1), skin.photo, m, i));
        length(from(-s * 0.4), from(flat ? s * 0.5 : s * 0.05), (t) => s * (0.2 - 0.12 * t), skin.stalk, 'limb', { along: false });
        break;
      }
      case 'lantern':
        length(from(-s * 0.35), from(s * 0.42), (t) => s * (0.2 - 0.09 * t), skin.stalk, 'tail', { melt: s * 0.2 });
        extras.push(piece(new THREE.SphereGeometry(0.5, 36, 24), place(from(s * 0.68), dir, lat, s * 0.74, s * 0.82, s * 0.74), skin.lantern, m));
        for (let k = 0; k < 5; k++) { // sepals that hold the bulb
          const a = (k / 5) * Math.PI * 2, out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
          length(from(s * 0.3).addScaledVector(out, s * 0.08), from(s * 0.66).addScaledVector(out, s * 0.4), (t) => s * (0.075 - 0.05 * t), skin.stalk, 'limb', { melt: s * 0.08, along: false });
        }
        break;
      case 'grip': {
        length(from(-s * 0.4), from(s * 0.75), (t) => s * (0.2 + 0.05 * Math.sin(t * 9)), skin.grip, 'limb', { melt: s * 0.18 });
        for (const k of [1, -1]) {
          const tip = from(s * 0.8).addScaledVector(side, k * s * 0.14);
          extras.push(piece(CLAW, place(tip, dir, side.clone().multiplyScalar(k), s * 0.42, s * 0.95, s * 0.3), skin.grip, m, false, 1, undefined, skin.claw));
        }
        break;
      }
      default: // ears, roots, floats and granted organs keep the plain body's pieces (below), rooted in flesh here
        lump('ball', from(-s * 0.3), s * 0.55, s * 0.6, s * 0.55, skin.flesh, 'skin');
    }
    // flesh from the parent into this part: a neck, not a joint
    const on = parts[p.parent];
    if (!root && on && p.role !== 'eye') {
      const r = Math.min(on.size, s) * (p.role === 'leg' || p.role === 'flagellum' ? 0.24 : p.role === 'photo' || p.role === 'lantern' ? 0.14 : 0.33);
      length(vec(on.pos).addScaledVector(dir, on.size * 0.3), at.clone(), () => r, skin.flesh, 'skin', { along: false, motion: { ...m, t0: m.t0, dt: 0, u0: m.u0, du: 0 } });
    }
  });
  const kept = new Set<PlacedPart['role']>(['core', 'store', 'armor', 'lobe', 'voice', 'flagellum', 'leg', 'eye', 'mouth', 'photo', 'lantern', 'grip']);
  if (parts.some((p) => !kept.has(p.role))) extras.push(bodyGeometry(genome, stage, (r) => !kept.has(r)));
  return { volumes, hollows, extras };
}

/** Multiply a piece's colours, point by point: `shade` is given where the point was on the unit shape. */
function shaded(unit: THREE.BufferGeometry, made: THREE.BufferGeometry, shade: (x: number, y: number, z: number, c: THREE.Color) => void): THREE.BufferGeometry {
  const pos = unit.attributes.position!, col = made.attributes.color!, c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { c.fromBufferAttribute(col as THREE.BufferAttribute, i); shade(pos.getX(i), pos.getY(i), pos.getZ(i), c); col.setXYZ(i, c.r, c.g, c.b); }
  return made;
}

/** An eye: a dark ring round a streaked iris, and a pupil that is round in some lineages and a slit in others. */
function eyeball(size: number, at: THREE.Matrix4, hue: number, w: Hidework, m: Motion): THREE.BufferGeometry {
  const unit = new THREE.SphereGeometry(0.5, 64, 64), iris = hsl(hue + 0.35 + 0.3 * w.iris, 0.85, 0.5), pale = hsl(hue + 0.05, 0.25, 0.75);
  unit.deleteAttribute('uv');
  const made = piece(unit, at, { color: new THREE.Color(1, 1, 1), glow: 0.1, roughness: 0.04, follows: 0 }, m);
  return shaded(unit, made, (x, y, z, c) => {
    const out = Math.acos(Math.min(1, Math.max(-1, y * 2))), turn = Math.atan2(z, x), slit = 0.75 * w.slit;
    const pupil = Math.hypot(x * 2 * (1 + 3 * slit), z * 2 * (1 - 0.35 * slit));
    const streak = 0.55 + 0.45 * smoothNoise(turn * 9 + 40, out * 3, 3) + 0.3 * smoothNoise(turn * 26 + 90, out * 2, 7);
    c.copy(pale);
    c.lerp(new THREE.Color(0.35, 0.08, 0.07), 0.55 * line(x * 9, y * 9, z * 9, 7) * rise(0.8, 1.4, out));
    if (out < 0.92) c.copy(iris).multiplyScalar(streak * (0.5 + 0.9 * rise(0.75, 0.3, out)));
    c.multiplyScalar(1 - 0.9 * Math.exp(-(((out - 0.92) / 0.07) ** 2)));
    c.lerp(new THREE.Color(0.004, 0.004, 0.008), 1 - rise(0.27, 0.33, pupil));
  });
}

/** A leaf or a fin: a thin blade with a rib down it, veins off the rib, and an edge that ruffles. */
function leaf(width: number, long: number, thick: number, at: THREE.Matrix4, tissue: Tissue, m: Motion, along: boolean): THREE.BufferGeometry {
  const A = 28, B = 56, g = new THREE.PlaneGeometry(1, 1, A, B), back = g.clone(), pos = g.attributes.position!, rear = back.attributes.position!;
  const vein = (x: number, t: number) => Math.max(Math.exp(-((x / 0.035) ** 2)), 0.8 * Math.max(0, 1 - Math.abs((((t * 11 - Math.abs(x) * 7) % 1) + 1) % 1 - 0.5) * 7)) ;
  const units = [g, back], tints: number[][] = [[], []];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), t = pos.getY(i) + 0.5, w = Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.05)) ** 0.75, edge = Math.abs(x) * 2;
    const ruffle = 0.1 * edge * edge * Math.sin(t * 34 + (x > 0 ? 1 : 0)) + 0.16 * edge * edge - 0.1 * t * t, v = vein(x, t) * (1 - edge * 0.6), body = thick * (1 - edge * edge) + 0.004;
    pos.setXYZ(i, x * w * width, (t - 0.5) * long, (ruffle * width) + (body + v * 0.02) * width);
    rear.setXYZ(i, x * w * width, (t - 0.5) * long, (ruffle * width) - body * width);
    tints[0]!.push(0.75 + 0.75 * v); tints[1]!.push(0.6 + 0.3 * v);
  }
  back.setIndex([...(back.index!.array as ArrayLike<number> & Iterable<number>)].map((_, k, a) => a[k - (k % 3) + [0, 2, 1][k % 3]!]!));
  return joined(units.map((u, k) => {
    u.deleteAttribute('uv');
    u.computeVertexNormals();
    // `piece` reads how far along from y, from -0.5 to 0.5
    const scaled = u.clone().scale(1, 1 / long, 1), made = piece(scaled, at.clone().multiply(new THREE.Matrix4().makeScale(1, long, 1)), tissue, m, along);
    const col = made.attributes.color!;
    for (let i = 0; i < col.count; i++) { const q = tints[k]![i]!; col.setXYZ(i, col.getX(i) * q, col.getY(i) * q, col.getZ(i) * q); }
    return made;
  }));
}

/** A light pad: a lens of flesh with ribs running out to a scalloped rim, like a water lily or a sea fan. */
function pad(width: number, thick: number, at: THREE.Matrix4, tissue: Tissue, m: Motion, own: number): THREE.BufferGeometry {
  const unit = new THREE.SphereGeometry(0.5, 96, 40), pos = unit.attributes.position!, tint = new Float32Array(pos.count), ribs = 7 + (own * 5) % 6;
  unit.deleteAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), r = Math.hypot(x, z) * 2, a = Math.atan2(z, x);
    const split = r > 0.55 ? 2 : 1, rib = Math.max(0, 1 - Math.abs((((a / (Math.PI * 2)) * ribs * split + 0.5 + 20) % 1) - 0.5) * (split === 2 ? 5 : 9) * (0.5 + r));
    const rim = 1 + 0.07 * r ** 6 * Math.cos(a * ribs * 2), cell = plates(x * 13 + own, 0, z * 13);
    const lift = (rib * 0.16 + 0.1 * rise(0, 0.25, cell.edge)) * (1 - r ** 4);
    pos.setXYZ(i, x * rim * width, (y * (1 + 0.2 * r) + Math.sign(y) * lift * 0.5 + 0.28 * r * r - 0.12) * thick, z * rim * width);
    tint[i] = (0.62 + 0.45 * rise(0.02, 0.3, cell.edge) + 0.55 * rib) * (0.8 + 0.5 * r ** 3);
  }
  unit.computeVertexNormals();
  const made = piece(unit, at, { ...tissue, glow: tissue.glow * 0.7 }, m), col = made.attributes.color!;
  for (let i = 0; i < col.count; i++) col.setXYZ(i, col.getX(i) * tint[i]!, col.getY(i) * tint[i]!, col.getZ(i) * tint[i]!);
  return made;
}

// ---------------------------------------------------------------- the skin

const NAMES = ['position', 'normal', 'color', 'aTissue', 'aSoft', 'aAnim', 'aAxis', 'aSwing', 'aWave', 'aWaveDir'] as const;

function joined(all: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), index: number[] = [];
  let base = 0;
  for (const p of all) { const n = p.index!; for (let i = 0; i < n.count; i++) index.push(n.getX(i) + base); base += p.attributes.position!.count; }
  for (const name of NAMES) {
    const size = all[0]!.attributes[name]!.itemSize, a = new Float32Array(base * size);
    let at = 0;
    for (const p of all) { a.set(p.attributes[name]!.array as Float32Array, at); at += p.attributes[name]!.count * size; }
    g.setAttribute(name, new THREE.BufferAttribute(a, size));
  }
  g.setIndex(index);
  return g;
}

/** The surface of the volumes: points and the triangles between them. */
function surface(volumes: Volume[], hollows: Hollow[]): { points: number[]; index: number[] } {
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate();
  for (const v of volumes) for (const c of [v.a, v.b]) { lo.min(c.clone().subScalar(v.widest)); hi.max(c.clone().addScalar(v.widest)); }
  const span = hi.clone().sub(lo), cell = Math.max(span.x, span.y, span.z) / CELLS;
  lo.subScalar(cell * 3); hi.addScalar(cell * 3);
  const nb = [0, 1, 2].map((k) => Math.ceil((hi.getComponent(k) - lo.getComponent(k)) / cell / BLOCK)) as [number, number, number];
  const nx = nb[0] * BLOCK + 1, ny = nb[1] * BLOCK + 1, nz = nb[2] * BLOCK + 1;
  const field = new Float32Array(nx * ny * nz).fill(1e3), reach = (BLOCK * cell * Math.sqrt(3)) / 2, wide = Math.max(...volumes.map((v) => v.melt));
  const live: number[] = [];
  for (let bz = 0; bz < nb[2]; bz++) for (let by = 0; by < nb[1]; by++) for (let bx = 0; bx < nb[0]; bx++) {
    // which volumes could matter in this block
    const cx = lo.x + (bx + 0.5) * BLOCK * cell, cy = lo.y + (by + 0.5) * BLOCK * cell, cz = lo.z + (bz + 0.5) * BLOCK * cell;
    const near: Volume[] = [];
    let least = Infinity;
    for (const v of volumes) { const d = toVolume(v, cx, cy, cz).d; least = Math.min(least, d); if (d < reach * 1.3 + wide) near.push(v); }
    if (!near.length || least < -reach * 1.6 - wide && !hollows.some((h) => Math.hypot(h.at.x - cx, h.at.y - cy, h.at.z - cz) < h.r + reach)) { if (least < 0) fillBlock(field, nx, ny, bx, by, bz); continue; }
    if (least > reach * 1.3 + wide) continue;
    live.push(bx, by, bz);
    for (let k = 0; k <= BLOCK; k++) for (let j = 0; j <= BLOCK; j++) for (let i = 0; i <= BLOCK; i++) {
      const at = (bz * BLOCK + k) * nx * ny + (by * BLOCK + j) * nx + bx * BLOCK + i;
      if (field[at] !== 1e3 && field[at] !== -1e3) continue;
      field[at] = blend(near, hollows, lo.x + (bx * BLOCK + i) * cell, lo.y + (by * BLOCK + j) * cell, lo.z + (bz * BLOCK + k) * cell);
    }
  }
  // one point in each cell the surface passes through, and a face across each edge it cuts
  const points: number[] = [], index: number[] = [], of = new Map<number, number>();
  const point = (x: number, y: number, z: number): number => {
    const key = z * nx * ny + y * nx + x, had = of.get(key);
    if (had !== undefined) return had;
    let sx = 0, sy = 0, sz = 0, n = 0;
    const f = (a: number, b: number, c: number) => field[key + c * nx * ny + b * nx + a]!;
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2, p = e & 1, q = (e >> 1) & 1, a = [0, 0, 0], b = [0, 0, 0];
      a[(axis + 1) % 3] = b[(axis + 1) % 3] = p; a[(axis + 2) % 3] = b[(axis + 2) % 3] = q; b[axis] = 1;
      const u = f(a[0]!, a[1]!, a[2]!), v = f(b[0]!, b[1]!, b[2]!);
      if (u < 0 === v < 0) continue;
      const t = u / (u - v);
      sx += a[0]! + (b[0]! - a[0]!) * t; sy += a[1]! + (b[1]! - a[1]!) * t; sz += a[2]! + (b[2]! - a[2]!) * t; n++;
    }
    n ||= 1;
    points.push(lo.x + (x + sx / n) * cell, lo.y + (y + sy / n) * cell, lo.z + (z + sz / n) * cell);
    of.set(key, points.length / 3 - 1);
    return points.length / 3 - 1;
  };
  const steps = [1, nx, nx * ny];
  for (let l = 0; l < live.length; l += 3) for (let k = 0; k < BLOCK; k++) for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) {
    const c = [live[l]! * BLOCK + i, live[l + 1]! * BLOCK + j, live[l + 2]! * BLOCK + k] as const, at = c[2] * nx * ny + c[1] * nx + c[0], inside = field[at]! < 0;
    for (let axis = 0; axis < 3; axis++) {
      if (field[at + steps[axis]!]! < 0 === inside) continue;
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      if (!c[u] || !c[v]) continue;
      const corner = (du: number, dv: number) => { const q = [...c]; q[u]! -= du; q[v]! -= dv; return point(q[0]!, q[1]!, q[2]!); };
      const p = corner(1, 1), q = corner(0, 1), r = corner(0, 0), s = corner(1, 0);
      if (inside) index.push(p, q, r, p, r, s); else index.push(p, r, q, p, s, r);
    }
  }
  return { points, index };
}

function fillBlock(field: Float32Array, nx: number, ny: number, bx: number, by: number, bz: number) {
  for (let k = 0; k <= BLOCK; k++) for (let j = 0; j <= BLOCK; j++) for (let i = 0; i <= BLOCK; i++) {
    const at = (bz * BLOCK + k) * nx * ny + (by * BLOCK + j) * nx + bx * BLOCK + i;
    if (field[at] === 1e3) field[at] = -1e3;
  }
}

/** The distance to all the volumes run together, less the hollows. */
function blend(volumes: Volume[], hollows: Hollow[], x: number, y: number, z: number): number {
  let d = 1e3;
  for (const v of volumes) {
    const e = toVolume(v, x, y, z).d, k = v.melt, h = Math.max(0, k - Math.abs(d - e)) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  for (const c of hollows) {
    const e = c.r - Math.hypot(x - c.at.x, y - c.at.y, z - c.at.z), k = c.r * 0.35, h = Math.max(0, k - Math.abs(d - e)) / k;
    d = Math.max(d, e) + h * h * k * 0.25;
  }
  return d;
}

/** What a point of the skin wears: how far it stands out (in body units), how light it is, and how much shows from within. */
const relief = { out: 0, light: 1, within: 0 };
function wear(v: Volume, t: number, seam: number, x: number, y: number, z: number, w: Hidework): typeof relief {
  const s = Math.min(1, v.size), back = rise(0.1, 0.6, y / (v.size + 0.2));
  // skin creases where two volumes run together
  const crease = Math.exp(-seam / (0.13 * s)) * w.folds, fold = Math.sin(seam * (55 / s) + 3 * smoothNoise(x * 6, y * 6, z * 6));
  let out = 0.012 * s * crease * fold, light = 1 + 0.22 * crease * fold, within = 0;
  const grain = smoothNoise(x * 22, y * 22, z * 22) - 0.5;
  if (v.hide === 'plate') {
    const p = plates(x * 5 / s, y * 5 / s, z * 5 / s), up = rise(0, 0.22, p.edge), rings = Math.sin(p.edge * 42);
    out += s * (0.05 * up + 0.005 * rings * up + 0.03 * (p.own - 0.5) * up); light *= (0.35 + 0.65 * up) * (0.85 + 0.3 * p.own) * (1 + 0.1 * rings);
  } else if (v.hide === 'lobe') {
    const f = Math.abs(smoothNoise(x * 7 / s, y * 7 / s, z * 7 / s) - 0.5) * 2, g = rise(0.02, 0.28, f);
    out += s * 0.09 * (g - 0.5); light *= 0.5 + 0.6 * g; within = 1 - g;
  } else if (v.hide === 'sac') {
    // a taut bag: lobes of fat under a thin skin, with vessels over them
    const p = plates(x * 3.2 / s, y * 3.2 / s, z * 3.2 / s), up = rise(0, 0.5, p.edge), vessel = line(x * 4 / s + 9, y * 4 / s, z * 4 / s, 13);
    out += s * (0.05 * up + 0.014 * vessel); light *= (0.7 + 0.4 * up) * (1 - 0.45 * vessel); within = up;
  } else if (v.hide === 'gut') {
    out += 0.006 * s * grain; light *= 0.9 + 0.4 * grain;
  } else {
    const limb = v.hide !== 'skin', f = w.scaleSize / Math.max(0.45, s) * (limb ? 1.5 : 1);
    const p = plates(x * f, y * f, z * f), up = rise(0, 0.3, p.edge), scaly = w.scales * (0.35 + 0.65 * back);
    const vein = line(x * 3.1 + 5, y * 3.1, z * 3.1, 15) * w.veins * (1 - back);
    out += (0.3 / f) * scaly * (up - 0.5) * (0.6 + 0.8 * p.own) + 0.014 * s * vein + 0.012 * s * (1 - scaly) * grain;
    light *= (1 - 0.5 * scaly * (1 - up)) * (1 + 0.22 * (p.own - 0.5) * scaly) * (1 - 0.3 * vein) * (0.92 + 0.25 * grain);
    within = scaly * (1 - up) + 0.5 * vein;
    if (v.hide === 'tail') { const ring = Math.sin(t * Math.PI * 2 * Math.round(5 + 5 * w.ribs)); out += 0.03 * s * w.ribs * ring * (1 - t * 0.7); light *= 1 + 0.2 * w.ribs * ring; }
    if (v.hide === 'limb') { const cord = Math.sin(t * 60 + 5 * grain); out += 0.006 * s * cord * rise(0.4, 0.5, t) * rise(0.66, 0.56, t); }
    if (v.hide === 'skin') { // a crest down the middle of the back, for a bold lineage
      const mid = Math.exp(-((x / (0.085 * s)) ** 2)) * back, comb = 0.45 + 0.55 * Math.abs(Math.sin(z * (13 / s)));
      out += 0.17 * s * w.crest * mid * comb; light *= 1 + 0.5 * w.crest * mid * comb;
    }
  }
  relief.out = out; relief.light = light; relief.within = within;
  return relief;
}

/** A body in full detail, ready for the same material as the plain one. */
export function fleshGeometry(genome: Genome, stage = ADULT): THREE.BufferGeometry {
  const work = hidework(genome), { volumes, hollows, extras } = clay(genome, stage, work), { points, index } = surface(volumes, hollows), n = points.length / 3;
  const size: Record<(typeof NAMES)[number], number> = { position: 3, normal: 3, color: 3, aTissue: 3, aSoft: 1, aAnim: 4, aAxis: 3, aSwing: 3, aWave: 4, aWaveDir: 3 };
  const data = Object.fromEntries(NAMES.map((k) => [k, new Float32Array(n * size[k])])) as Record<(typeof NAMES)[number], Float32Array>;
  data.position.set(points);
  const g = new THREE.BufferGeometry();
  for (const k of NAMES) g.setAttribute(k, new THREE.BufferAttribute(data[k], size[k]));
  g.setIndex(index);
  g.computeVertexNormals();

  const smooth = data.normal.slice(), d = new Float32Array(volumes.length), t = new Float32Array(volumes.length), col = new THREE.Color(), gut = new THREE.Color(0.2, 0.015, 0.025);
  for (let i = 0; i < n; i++) {
    const x = points[i * 3]!, y = points[i * 3 + 1]!, z = points[i * 3 + 2]!;
    let best = 0, near = Infinity, next = Infinity;
    for (let k = 0; k < volumes.length; k++) {
      const h = toVolume(volumes[k]!, x, y, z);
      d[k] = h.d; t[k] = h.t;
      if (h.d < near) { next = near; near = h.d; best = k; } else if (h.d < next) next = h.d;
    }
    const v = volumes[best]!, m = v.motion;
    // the colour, the shine and the relief run from one volume into the next; so does how far along a moving part this is
    let sum = 0, r = 0, gr = 0, b = 0, glow = 0, rough = 0, soft = 0, out = 0, light = 0, within = 0, along = 0, wave = 0, moving = 0;
    for (let k = 0; k < volumes.length; k++) {
      const q = volumes[k]!, over = (d[k]! - near) / (0.35 * q.melt + 0.01);
      if (over > 5) continue;
      const f = Math.exp(-over), tip = q.tip ? rise(0.72, 0.92, t[k]!) : 0;
      sum += f;
      col.copy(q.tissue.color);
      if (q.tip) col.lerp(q.tip.color, tip);
      r += f * col.r; gr += f * col.g; b += f * col.b;
      glow += f * q.tissue.glow; rough += f * q.tissue.roughness; soft += f * (q.tissue.soft ? 1 - tip : 0);
      const e = wear(q, t[k]!, next - near, x, y, z, work);
      out += f * e.out; light += f * e.light; within += f * e.within;
      if (q.motion.kind === m.kind && q.motion.phase === m.phase && q.motion.wavePhase === m.wavePhase) { const run = q.along ? t[k]! : 0.5; along += f * (q.motion.t0 + q.motion.dt * run); wave += f * (q.motion.u0 + q.motion.du * run); moving += f; }
    }
    let inner = 0;
    for (const h of hollows) inner = Math.max(inner, 1 - rise(0.94, 1.12, Math.hypot(x - h.at.x, y - h.at.y, z - h.at.z) / h.r));
    out = (out / sum) * (1 - inner); light = Math.max(0.12, light / sum); within /= sum;
    col.setRGB(r / sum, gr / sum, b / sum).multiplyScalar(light).lerp(gut, inner);
    for (let k = 0; k < 3; k++) data.position[i * 3 + k]! += smooth[i * 3 + k]! * out;
    data.color.set([col.r, col.g, col.b], i * 3);
    // light from within shows between the scales, not over the whole skin
    data.aTissue.set([(glow / sum) * (0.18 + 0.9 * within) * (1 - inner), (rough / sum) * (1 - inner) + 0.15 * inner, v.tissue.follows], i * 3);
    data.aSoft[i] = (soft / sum) * (1 - inner);
    data.aAnim.set([m.kind, m.phase, along / moving, m.amp], i * 4);
    data.aAxis.set([m.axis.x, m.axis.y, m.axis.z], i * 3);
    data.aSwing.set([m.swing.x, m.swing.y, m.swing.z], i * 3);
    data.aWave.set([wave / moving, m.waveAmp, m.wavePhase, 3.6], i * 4);
    data.aWaveDir.set([m.wave.x, m.wave.y, m.wave.z], i * 3);
  }
  g.computeVertexNormals();
  const whole = joined([g, ...extras]);
  g.dispose();
  whole.computeBoundingSphere();
  whole.computeBoundingBox();
  whole.userData.low = -whole.boundingBox!.min.y;
  const plain = extras.find((e) => e.userData.bladder || e.userData.grip);
  whole.userData.bladder = plain?.userData.bladder;
  for (const e of extras) e.dispose();
  return whole;
}
