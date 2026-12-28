/**
 * How an animal carries itself. The rules grow every part straight off one
 * round core, which on legs reads as a face painted on an egg. What walks has
 * its weight slung between shoulders and hips, and a head held clear of its
 * chest, so here a two-sided walker's parts are moved to where such a body has
 * them. What swims by its tails gets the build the water gives such animals: one
 * smooth length from snout to tail, with paired tails held out as flippers.
 * Only the look moves: what the parts do, and what the rules see, does not.
 */
import * as THREE from 'three';
import type { Genome, PlacedPart, Vec3 } from '@sim';

export interface Carriage {
  parts: PlacedPart[];
  /** How far each part has been moved from where the rules put it. */
  moved: Vec3[];
  /** A walker's build, in sizes of its core: how far its shoulders and hips are from its middle, how long its tail is (0 where a tail has grown already). */
  build?: { chest: number; hips: number; neck: number; tail: number; /** It swims. */ swims: boolean };
  /** The heads it carries on a neck. */
  heads: Set<number>;
}

/** How big the trunk is to look: the core's own size, or more when lineage after lineage has shrunk the core and swelled what hangs on it. */
const frame = (grown: PlacedPart[], share: number) => Math.max(grown[0]!.size, share * Math.cbrt(grown.reduce((sum, p) => sum + p.size ** 3, 0)));
/** An eye grown on the midline is worn as a pair, one on each side of the head, as every two-sided animal wears its eyes. */
function paired(c: Carriage): Carriage {
  c.parts.slice().forEach((p, i) => {
    if (p.role !== 'eye' || p.parent !== 0 || p.chain >= 0 || Math.abs(p.dir[0]) > 0.1 || c.parts.some((q) => q.parent === i)) return;
    const x = Math.max(Math.abs(p.pos[0]), 0.24 * c.parts[0]!.size), eye = (k: number): PlacedPart => ({ ...p, pos: [x * k, p.pos[1] - 0.1 * c.parts[0]!.size, p.pos[2]], dir: [0.9 * k, 0.3, 0.3], lat: [0, 0, 1], side: k });
    c.parts[i] = eye(1);
    c.parts.push(eye(-1));
    c.moved.push([...c.moved[i]!]);
  });
  return c;
}

const level = (d: Vec3, k: number): Vec3 => {
  const v: Vec3 = [d[0] * (1 - k), d[1] * (1 - k), d[2] * (1 - k) + k], l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export function carriage(genome: Genome, grown: PlacedPart[], genes: { warm: number; figure: number; grain: number }): Carriage {
  const core = grown[0], stays: Carriage = { parts: grown, moved: grown.map((): Vec3 => [0, 0, 0]), heads: new Set() };
  const legs = grown.map((_, i) => i).filter((i) => grown[i]!.role === 'leg' && grown[i]!.parent === 0 && grown[i]!.dir[1] < 0.25);
  if (!core || genome.body.sides !== 2) return stays;
  const tails = grown.filter((p) => p.role === 'flagellum' && p.parent === 0), most = (list: PlacedPart[]) => Math.max(0, ...list.map((p) => p.size));
  // (small legs under a big tail are a swimmer's)
  if (tails.length && most(legs.map((i) => grown[i]!)) < 0.6 * most(tails)) return paired(swimmer(grown, genes));
  if (!legs.length) return stays;

  const S = frame(grown, 0.55), parts = grown.map((p) => ({ ...p })), moved = stays.moved, heads = new Set<number>(), stalks = new Set<number>();
  // legs that stand level with each other are one pair; the pairs are shared out from the shoulders to the hips
  const row = (i: number) => Math.round((grown[i]!.pos[2] / S) * 8), rows = [...new Set(legs.map(row))].sort((a, b) => b - a);
  const long = rows.length > 1 ? 0.5 + 0.16 * genes.figure : 0.34 + 0.12 * genes.figure;
  const build = { chest: long * 0.82, hips: long, neck: 0.16 + 0.5 * genes.warm ** 1.5, tail: grown.some((p) => p.role === 'flagellum') ? 0 : 0.55 + 1.1 * (1 - genes.grain), swims: false };

  parts[0]!.size = S;

  /** The head an eye of the trunk goes to: the nearest that is carried. */
  const near = (p: PlacedPart) => grown.map((_, i) => i).filter((i) => grown[i]!.role === 'mouth' && grown[i]!.parent === 0 && grown[i]!.dir[2] > 0.2)
    .sort((a, b) => Math.hypot(...grown[a]!.pos.map((x, k) => x - p.pos[k]!)) - Math.hypot(...grown[b]!.pos.map((x, k) => x - p.pos[k]!)))[0];

  // heads first, since eyes go to them
  const order = grown.map((_, i) => i).sort((a, b) => Number(grown[b]!.role === 'mouth' && grown[b]!.parent === 0) - Number(grown[a]!.role === 'mouth' && grown[a]!.parent === 0) || a - b);
  for (const i of order) {
    const p = grown[i]!, head = p.role === 'eye' && p.parent === 0 ? near(p) : undefined;
    if (i === 0) continue;
    if (p.parent !== 0) {
      moved[i] = [...moved[p.parent]!]; // what hangs off a part goes where it goes
      const on = grown[p.parent]!;
      if (p.role === 'eye' && on.role === 'eye' && p.chain === on.chain && stalks.has(p.parent)) {
        // a chain of eyes stands up from the head as a stalk, and the eye at its end looks out to its side
        stalks.add(i);
        const out = Math.sign(p.side) || 0, k = 0.42 * p.size, at = parts[p.parent]!.pos;
        parts[i]!.dir = p.seg === p.len - 1 ? level([out * 0.95, 0.3, 0], 0.3) : level([out * 0.35, 0.93, 0], 0.05);
        moved[i] = [at[0] + out * 0.35 * k - p.pos[0], at[1] + 0.9 * k - p.pos[1], at[2] - p.pos[2]];
      }
    }
    else if (head !== undefined) {
      const h = parts[head]!;
      if (p.chain >= 0) stalks.add(i);
      moved[i] = [h.pos[0] - p.pos[0] + Math.sign(Math.round(p.dir[0] * 5)) * 0.2 * h.size, h.pos[1] - p.pos[1] + 0.15 * h.size, h.pos[2] - p.pos[2] - 0.12 * h.size];
    }
    else if (p.role === 'leg' && legs.includes(i)) {
      const k = rows.indexOf(row(i)), z = rows.length > 1 ? build.chest * 0.9 - (k / (rows.length - 1)) * (build.chest * 0.9 + build.hips * 0.86) : -0.08;
      moved[i] = [-0.1 * p.pos[0], 0.04 * S, z * S - p.pos[2]];
    } else if (p.role === 'mouth' && p.dir[2] > 0.2) {
      heads.add(i);
      moved[i] = [-0.25 * p.pos[0], (0.3 + 0.75 * build.neck) * S - 0.55 * p.pos[1], (build.chest + 0.12 + 0.6 * build.neck) * S];
      parts[i]!.dir = level(p.dir, 0.7);
      if (p.size > 0.62 * S) parts[i]!.size = (0.62 + 0.3 * (1 - Math.exp(-(p.size / S - 0.62)))) * S; // no head outgrows the chest that carries it
    } else {
      const ahead = p.pos[2] > 0 ? build.chest : build.hips;
      moved[i] = [-0.12 * p.pos[0], 0, 0.8 * ahead * p.pos[2]];
    }
    const m = moved[i]!;
    parts[i]!.pos = [p.pos[0] + m[0], p.pos[1] + m[1], p.pos[2] + m[2]];
  }
  return paired({ parts, moved, build, heads });
}

/** How big a part of a swimmer may look beside its trunk. */
const MOST: Partial<Record<PlacedPart['role'], number>> = { flagellum: 0.62, mouth: 0.62, eye: 0.29, grip: 0.36, leg: 0.5, photo: 0.6, armor: 0.55, store: 0.55 };

/** A swimmer: a long trunk, its middle tail straight behind it, paired ones out to the sides, and whatever feels, sees or takes hold set round its snout. */
function swimmer(grown: PlacedPart[], genes: { warm: number; figure: number; grain: number }): Carriage {
  const S = frame(grown, 0.62), parts = grown.map((p) => ({ ...p, size: Math.min(p.size, (MOST[p.role] ?? 0.4) * S) })), moved = grown.map((): Vec3 => [0, 0, 0]), turned = grown.map(() => new THREE.Quaternion()), heads = new Set<number>();
  const long = 0.5 + 0.35 * genes.figure, middle = grown.some((p) => p.role === 'flagellum' && p.parent === 0 && Math.abs(p.pos[0]) < 0.12 * S);
  const build = { chest: long * 0.8, hips: long, neck: 0, tail: middle ? 0 : 0.7 + 0.6 * (1 - genes.grain), swims: true };
  parts[0]!.size = S;
  const v = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]), three = (a: THREE.Vector3): Vec3 => [a.x, a.y, a.z], front = build.chest + 0.3;
  const pairs: Partial<Record<string, number[]>> = {}; // how far back each pair in turn is set
  const turn = (role: string, z: number) => { const seen = (pairs[role] ??= []), had = seen.findIndex((o) => Math.abs(o - z) < 0.02 * S); return had >= 0 ? had : seen.push(z) - 1; };
  grown.forEach((p, i) => {
    if (i === 0) return;
    if (p.parent !== 0) { // what hangs off a part turns with it
      const q = turned[p.parent]!;
      turned[i] = q;
      parts[i]!.pos = three(v(p.pos).sub(v(grown[p.parent]!.pos)).applyQuaternion(q).setLength(0.45 * (parts[i]!.size + parts[p.parent]!.size)).add(v(parts[p.parent]!.pos)));
      parts[i]!.dir = three(v(p.dir).applyQuaternion(q));
      parts[i]!.lat = three(v(p.lat).applyQuaternion(q));
    } else {
      const out = Math.abs(p.pos[0]) < 0.12 * S ? 0 : Math.sign(p.pos[0]), nth = turn(p.role, p.pos[2]);
      let dir: Vec3 = p.dir, pos: Vec3;
      if (p.role === 'flagellum') {
        dir = out ? [0.82 * out, -0.2, -0.62] : [0, 0.12 * p.dir[1], -1];
        pos = out ? [0.42 * out * S + 0.16 * out * parts[i]!.size, -0.2 * S, (0.5 * build.chest - 0.62 * nth) * S] : [0, 0.02 * S, -(build.hips + 0.2) * S - 0.3 * parts[i]!.size];
      } else if (p.role === 'mouth') {
        heads.add(i);
        dir = [0.15 * p.dir[0], 0.1 * p.dir[1], 1];
        pos = [0.5 * p.pos[0], 0, (front - 0.22) * S + 0.25 * parts[i]!.size];
      } else if (p.role === 'eye') {
        dir = out ? [0.9 * out, 0.3, 0.3] : [0, 0.9, 0.5];
        pos = [0.24 * out * S, (out ? 0.1 : 0.2) * S, (front - 0.24 - 0.2 * nth) * S];
      } else if (p.role === 'grip') {
        dir = [0.3 * out, -0.3, 0.9];
        pos = [0.24 * out * S, -0.24 * S, (front - 0.2 - 0.25 * nth) * S];
      } else { // anything else sits on the skin, on the side it grew on
        const d = v(p.dir).normalize(), k = 0.45 * parts[i]!.size;
        pos = [d.x * (0.3 * S + k), d.y * (0.36 * S + k), d.z * (0.8 * (d.z > 0 ? build.chest : build.hips) * S + k)];
      }
      const to = v(dir).normalize(), q = new THREE.Quaternion().setFromUnitVectors(v(p.dir).normalize(), to);
      turned[i] = q;
      parts[i]!.pos = pos;
      parts[i]!.dir = three(to);
      parts[i]!.lat = p.role === 'flagellum' ? (out ? [0, 1, 0] : [1, 0, 0]) : three(v(p.lat).applyQuaternion(q)); // (flippers row up and down; a tail goes from side to side)
    }
    moved[i] = parts[i]!.pos.map((x, k) => x - p.pos[k]!) as Vec3;
  });
  return { parts, moved, build, heads };
}
