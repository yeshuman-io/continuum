/**
 * A body that has to swim with its own muscles (docs/world/MOVING.md). Used by the bench's breeding pool only:
 * the live world still moves a being by a formula (`thrust / mass`, see world.ts).
 *
 * Every tail and leg part is a hinge. A muscle rhythm (one shared beat; for each muscle group a reach, a timing, a lag
 * down the chain, a left/right offset, a held bend and a steering bend) swings the hinges; each part drags on the
 * water, more across its length than along it. Momentum is conserved, so any travel comes from pushing water.
 * Nothing here says which way a stroke takes a body: that falls out, and has to be learned.
 */
import type { PlacedPart } from '../sim/grow';
import type { Rng } from '../sim/rng';
import { gauss } from '../sim/rng';

type V = [number, number, number];
const VOL: Record<string, number> = { cube: 1, sphere: 0.52, cylinder: 0.79, cone: 0.26, capsule: 0.65, disc: 0.3, blade: 0.15 };
/** drag along [dir, lat, third] for each shape, times size² */
const DRAG: Record<string, V> = {
  cube: [1, 1, 1], sphere: [0.4, 0.4, 0.4], cylinder: [0.25, 1, 1], cone: [0.2, 0.7, 0.7], capsule: [0.15, 0.9, 0.9], disc: [1.2, 0.1, 0.1], blade: [0.1, 1.4, 0.15],
};
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export interface Body {
  parts: PlacedPart[]; axis: V[]; group: number[]; groups: { role: string; chain: boolean; side: boolean; n: number }[];
  mass: number[]; total: number;
  /** How the water resists each part turning on the spot. */
  roll: number[];
}
const isMuscle = (p: PlacedPart) => p.role === 'flagellum' || p.role === 'leg';

/** A tail or leg on its own is drawn as a whip that waves along its length: here it is three hinged pieces. */
function whips(parts: PlacedPart[]): PlacedPart[] {
  const out: PlacedPart[] = [], last: number[] = [];
  let chains = parts.reduce((m, p) => Math.max(m, p.chain), -1) + 1;
  for (const p of parts) {
    const parent = p.parent < 0 ? -1 : last[p.parent];
    if (!isMuscle(p) || p.chain >= 0) { out.push({ ...p, parent }); last.push(out.length - 1); continue; }
    const shape = p.shape === 'blade' ? 'blade' : 'capsule', chain = chains++;
    for (let k = 0; k < 3; k++) out.push({ ...p, shape, chain, seg: k, len: 3, size: p.size * (0.62 - 0.1 * k), parent: k ? out.length - 1 : parent });
    last.push(out.length - 1);
  }
  return out;
}

export function bodyFrom(grown: PlacedPart[]): Body {
  const parts = whips(grown);
  const keys = new Map<string, number>(), groups: Body['groups'] = [], group: number[] = [], axis: V[] = [], root: number[] = [];
  parts.forEach((p, i) => {
    root.push(p.seg > 0 && p.chain >= 0 && parts[p.parent].chain === p.chain ? root[p.parent] : i);
    let to: V = [...p.lat] as V;
    if (p.role === 'leg') { // a leg swings fore and aft
      const f: V = [-p.dir[2] * p.dir[0], -p.dir[2] * p.dir[1], 1 - p.dir[2] * p.dir[2]], l = Math.hypot(...f);
      if (l > 0.2) to = [f[0] / l, f[1] / l, f[2] / l];
    }
    axis.push(cross(p.dir, to));
    if (!isMuscle(p)) { group.push(-1); return; }
    const r = parts[root[i]];
    // the copies a mirror or a ring makes of one gene share its rhythm: they are one muscle group
    const k = [r.role, r.shape, p.len, r.rank, r.size.toFixed(2), r.side ? 'm' : '', r.spokes].join('|');
    let g = keys.get(k);
    if (g === undefined) { keys.set(k, (g = groups.length)); groups.push({ role: p.role, chain: p.chain >= 0, side: p.side !== 0, n: 0 }); }
    groups[g].n++;
    group.push(g);
  });
  const mass = parts.map((p) => Math.max(0.004, VOL[p.shape] * p.size ** 3));
  return { parts, axis, group, groups, mass, total: mass.reduce((a, b) => a + b, 0), roll: parts.map((p) => 0.03 * p.size ** 4) };
}

/** A gait: gene 0 is the beat; then six for each muscle group. All in units where 0 ± 1 is the usual range. */
export const PER = 6;
export const genes = (b: Body) => 1 + PER * b.groups.length;
/** One moment of a swim: where the core is and how it is turned (row by row), and each part's place and turn in the core's frame. */
export interface Pose { x: V; R: number[]; pos: Float64Array; rot: Float64Array }
export interface Run { x: number; y: number; z: number; work: number; path?: Pose[]; score: number }

export const DT = 1 / 30;
const HALF = DT / 2;
const AHEAD: V = [0, 0, 1], RIGHT: V = [1, 0, 0];
/** Seconds a muscle takes to follow a change of mind. */
const STEER_LAG = 0.3;
const follow = 1 - Math.exp(-DT / STEER_LAG);
const RIGHTING = 1.5;
/** What a unit of muscle work costs, next to a unit of speed. */
const EFFORT = 0.02;
/** The rhythm of each hinge, worked out once from a gait: its reach, its timing, the bend it holds and the bend it steers with. */
function rhythm(b: Body, w: readonly number[]) {
  const n = b.parts.length, reach = new Float64Array(n), phase = new Float64Array(n), held = new Float64Array(n), steer = new Float64Array(n);
  b.parts.forEach((p, i) => {
    const g = b.group[i];
    if (g < 0) return;
    const o = 1 + g * PER, seg = p.chain >= 0 ? p.seg : 0;
    // steering bends every part the same way in the world, so a mirrored part's own bend is reversed
    const way = p.role === 'leg' ? p.side || 1 : p.lat[0] >= 0 ? 1 : -1;
    reach[i] = 0.9 * Math.abs(Math.tanh(w[o]));
    phase[i] = Math.PI * (w[o + 1] - (seg * w[o + 2]) / 2 + (p.side < 0 ? w[o + 3] : 0) + (p.ring > 0 ? p.ring * w[o + 3] : 0));
    held[i] = (0.5 * Math.tanh(w[o + 4])) / (p.len || 1);
    steer[i] = (0.6 * way * Math.tanh(w[o + 5])) / (p.len || 1);
  });
  return { beat: 2 * Math.PI * (1.2 + 0.9 * Math.tanh(w[0])), reach, phase, held, steer };
}

/** Lay the body out with its hinges bent by `a`: each part's centre (3 numbers) and turn (9, row by row) in the core's frame. */
function bend(b: Body, a: Float64Array, pos: Float64Array, rot: Float64Array) {
  const P = b.parts;
  pos[0] = pos[1] = pos[2] = 0;
  for (let k = 0; k < 9; k++) rot[k] = k % 4 ? 0 : 1;
  for (let i = 1; i < P.length; i++) {
    const p = P[i], q = p.parent, Q = q * 9, I = i * 9, ang = a[i];
    if (ang) {
      const [x, y, z] = b.axis[i], c = Math.cos(ang), s = Math.sin(ang), k = 1 - c;
      const m0 = c + x * x * k, m1 = x * y * k - z * s, m2 = x * z * k + y * s, m3 = y * x * k + z * s, m4 = c + y * y * k, m5 = y * z * k - x * s, m6 = z * x * k - y * s, m7 = z * y * k + x * s, m8 = c + z * z * k;
      for (let r = 0; r < 9; r += 3) {
        const u = rot[Q + r], v = rot[Q + r + 1], w = rot[Q + r + 2];
        rot[I + r] = u * m0 + v * m3 + w * m6; rot[I + r + 1] = u * m1 + v * m4 + w * m7; rot[I + r + 2] = u * m2 + v * m5 + w * m8;
      }
    } else for (let k = 0; k < 9; k++) rot[I + k] = rot[Q + k];
    // from the parent's centre out to its skin (turned as the parent is), then on to this part's own centre
    const [dx, dy, dz] = p.dir, s = P[q].size * 0.45, k = p.size * 0.45;
    for (let r = 0; r < 3; r++) {
      const c = r * 3;
      pos[i * 3 + r] = pos[q * 3 + r] + (rot[Q + c] * dx + rot[Q + c + 1] * dy + rot[Q + c + 2] * dz) * s + (rot[I + c] * dx + rot[I + c + 1] * dy + rot[I + c + 2] * dz) * k;
    }
  }
}

/** Solve A x = y in place for a symmetric positive definite 6x6 `A`. */
function solve6(A: Float64Array, y: Float64Array) {
  for (let i = 0; i < 6; i++) {
    const d = A[i * 6 + i];
    for (let r = i + 1; r < 6; r++) {
      const k = A[r * 6 + i] / d;
      if (!k) continue;
      for (let c = i; c < 6; c++) A[r * 6 + c] -= k * A[i * 6 + c];
      y[r] -= k * y[i];
    }
  }
  for (let i = 5; i >= 0; i--) {
    let s = y[i];
    for (let c = i + 1; c < 6; c++) s -= A[i * 6 + c] * y[c];
    y[i] = s / A[i * 6 + i];
  }
}

/**
 * What a swimmer is after, asked before every step (see life.ts): set `x`, `z` to the way it wants to go (a unit vector;
 * nothing to keep on as it is heading) and `drive` to how hard it swims (0..1 of its stroke's reach), or `stop` to end the swim.
 */
export interface Wish { x: number; z: number; drive: number; stop: boolean }
export type Guide = (t: number, at: V, heading: number[], work: number, wish: Wish) => void;

/** Swim for `secs`, toward `aim` (radians off straight ahead, about the vertical). Returns where it got to and the work its muscles did. */
export function swim(b: Body, w: readonly number[], secs: number, aim = 0, keep = false, guide?: Guide): Run {
  const n = b.parts.length, steps = Math.round(secs / DT), h = rhythm(b, w);
  const a = new Float64Array(n), W = new Float64Array(n * 6), G = new Float64Array(36), y = new Float64Array(6);
  let pos = new Float64Array(n * 3), rot = new Float64Array(n * 9), was = new Float64Array(n * 3), spare = new Float64Array(n * 9);
  let R = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const x: V = [0, 0, 0], wish: Wish = { x: Math.sin(aim), z: Math.cos(aim), drive: 1, stop: false }, ax = wish.x, az = wish.z;
  // momentum, and its moment about the world's origin: only the water changes them
  let Px = 0, Py = 0, Pz = 0, Lx = 0, Ly = 0, Lz = 0, work = 0, steer = 0, drive = 1;
  const path: Pose[] = [], o = new Float64Array(9);
  bend(b, a, pos, rot);
  for (let s = 0; s < steps; s++) {
    // where it wants to go, as it sees it from its own head: how far off its nose, -1..1
    if (guide) { guide(s * DT, x, R, work, wish); if (wish.stop) break; }
    const right = R[0] * wish.x + R[6] * wish.z, ahead = R[2] * wish.x + R[8] * wish.z;
    // (its muscles take a moment to follow: a bend that jumped would hit the water with a blow no muscle could give, and evolution finds that)
    steer += ((ahead < 0 ? Math.sign(right || 1) : right) - steer) * follow;
    drive += (wish.drive - drive) * follow;
    const t = (s + 1) * DT, ease = Math.min(1, t / 0.5); // it eases into its stroke
    for (let i = 0; i < n; i++) if (b.group[i] >= 0) a[i] = ease * (drive * h.reach[i] * Math.sin(h.beat * t + h.phase[i]) + h.held[i] + h.steer[i] * steer);
    [pos, was] = [was, pos]; [rot, spare] = [spare, rot];
    bend(b, a, pos, rot);
    // Everything is worked out at the middle of the step, where a body turning fast is half way round. (Taking the turn it
    // had at the start skews every push the same way, and evolution breeds bodies that whirl to swim on that error.)
    const v0 = y[0], v1 = y[1], v2 = y[2], w0 = y[3], w1 = y[4], w2 = y[5], R0 = R;
    const xm = x[0] + (R0[0] * v0 + R0[1] * v1 + R0[2] * v2) * HALF, ym = x[1] + (R0[3] * v0 + R0[4] * v1 + R0[5] * v2) * HALF, zm = x[2] + (R0[6] * v0 + R0[7] * v1 + R0[8] * v2) * HALF;
    R = turned(R0, w0, w1, w2, HALF);
    // the momentum it has, seen from its core
    const mx = Lx - (ym * Pz - zm * Py), my = Ly - (zm * Px - xm * Pz), mz = Lz - (xm * Py - ym * Px);
    G.fill(0);
    y[0] = R[0] * Px + R[3] * Py + R[6] * Pz; y[1] = R[1] * Px + R[4] * Py + R[7] * Pz; y[2] = R[2] * Px + R[5] * Py + R[8] * Pz;
    y[3] = R[0] * mx + R[3] * my + R[6] * mz; y[4] = R[1] * mx + R[4] * my + R[7] * mz; y[5] = R[2] * mx + R[5] * my + R[8] * mz;
    // the speed this step has to square the momentum with the hinges' own motion and with the drag it meets (taken at the new speed, so it stays steady)
    for (let i = 0; i < n; i++) {
      const p = b.parts[i], m = b.mass[i], j = i * 3, I = i * 9, rx = (pos[j] + was[j]) / 2, ry = (pos[j + 1] + was[j + 1]) / 2, rz = (pos[j + 2] + was[j + 2]) / 2;
      const qx = (pos[j] - was[j]) / DT, qy = (pos[j + 1] - was[j + 1]) / DT, qz = (pos[j + 2] - was[j + 2]) / DT;
      const ux = v0 + w1 * rz - w2 * ry + qx, uy = v1 + w2 * rx - w0 * rz + qy, uz = v2 + w0 * ry - w1 * rx + qz;
      const c = DRAG[p.shape], A = 0.5 * p.size * p.size * (Math.sqrt(ux * ux + uy * uy + uz * uz) + 0.15);
      const [dx, dy, dz] = i ? p.dir : AHEAD, [lx, ly, lz] = i ? p.lat : RIGHT;
      for (let k = 0; k < 9; k++) o[k] = (rot[I + k] + spare[I + k]) / 2;
      const ex = o[0] * dx + o[1] * dy + o[2] * dz, ey = o[3] * dx + o[4] * dy + o[5] * dz, ez = o[6] * dx + o[7] * dy + o[8] * dz;
      const c2 = A * c[2], cd = A * (c[0] - c[2]), cl = A * (c[1] - c[2]);
      let D0 = c2 + cd * ex * ex, D1 = cd * ex * ey, D2 = cd * ex * ez, D3 = c2 + cd * ey * ey, D4 = cd * ey * ez, D5 = c2 + cd * ez * ez;
      if (cl) {
        const fx = o[0] * lx + o[1] * ly + o[2] * lz, fy = o[3] * lx + o[4] * ly + o[5] * lz, fz = o[6] * lx + o[7] * ly + o[8] * lz;
        D0 += cl * fx * fx; D1 += cl * fx * fy; D2 += cl * fx * fz; D3 += cl * fy * fy; D4 += cl * fy * fz; D5 += cl * fz * fz;
      }
      const k = i * 6;
      W[k] = D0; W[k + 1] = D1; W[k + 2] = D2; W[k + 3] = D3; W[k + 4] = D4; W[k + 5] = D5;
      const M0 = m + HALF * D0, M1 = HALF * D1, M2 = HALF * D2, M3 = m + HALF * D3, M4 = HALF * D4, M5 = m + HALF * D5;
      // M times the matrix that turns a spin into this part's speed
      const a0 = ry * M2 - rz * M1, a1 = rz * M0 - rx * M2, a2 = rx * M1 - ry * M0;
      const b0 = ry * M4 - rz * M3, b1 = rz * M1 - rx * M4, b2 = rx * M3 - ry * M1;
      const d0 = ry * M5 - rz * M4, d1 = rz * M2 - rx * M5, d2 = rx * M4 - ry * M2;
      G[0] += M0; G[1] += M1; G[2] += M2; G[7] += M3; G[8] += M4; G[14] += M5;
      G[3] += a0; G[4] += a1; G[5] += a2; G[9] += b0; G[10] += b1; G[11] += b2; G[15] += d0; G[16] += d1; G[17] += d2;
      const own = m * p.size * p.size * 0.1 + HALF * b.roll[i]; // its own slowness to turn
      G[21] += ry * d0 - rz * b0 + own; G[22] += ry * d1 - rz * b1; G[23] += ry * d2 - rz * b2;
      G[28] += rz * a1 - rx * d1 + own; G[29] += rz * a2 - rx * d2; G[35] += rx * b2 - ry * a2 + own;
      const fx = M0 * qx + M1 * qy + M2 * qz, fy = M1 * qx + M3 * qy + M4 * qz, fz = M2 * qx + M4 * qy + M5 * qz;
      y[0] -= fx; y[1] -= fy; y[2] -= fz;
      y[3] -= ry * fz - rz * fy; y[4] -= rz * fx - rx * fz; y[5] -= rx * fy - ry * fx;
    }
    for (let r = 1; r < 6; r++) for (let c = 0; c < r; c++) G[r * 6 + c] = G[c * 6 + r];
    solve6(G, y);
    // the water's push on the whole body changes its momentum
    let Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0;
    for (let i = 0; i < n; i++) {
      const j = i * 3, k = i * 6, rx = (pos[j] + was[j]) / 2, ry = (pos[j + 1] + was[j + 1]) / 2, rz = (pos[j + 2] + was[j + 2]) / 2;
      const qx = (pos[j] - was[j]) / DT, qy = (pos[j + 1] - was[j + 1]) / DT, qz = (pos[j + 2] - was[j + 2]) / DT;
      const ux = y[0] + y[4] * rz - y[5] * ry + qx, uy = y[1] + y[5] * rx - y[3] * rz + qy, uz = y[2] + y[3] * ry - y[4] * rx + qz;
      const fx = W[k] * ux + W[k + 1] * uy + W[k + 2] * uz, fy = W[k + 1] * ux + W[k + 3] * uy + W[k + 4] * uz, fz = W[k + 2] * ux + W[k + 4] * uy + W[k + 5] * uz;
      Fx -= fx; Fy -= fy; Fz -= fz;
      Tx -= ry * fz - rz * fy + b.roll[i] * y[3]; Ty -= rz * fx - rx * fz + b.roll[i] * y[4]; Tz -= rx * fy - ry * fx + b.roll[i] * y[5];
      work += Math.abs(fx * qx + fy * qy + fz * qz) * DT;
    }
    // the light parts ride high and the heavy ones low: the water rights a body that tips over
    Tx += RIGHTING * b.total * R[5]; Tz -= RIGHTING * b.total * R[3];
    const gx = R[0] * Fx + R[1] * Fy + R[2] * Fz, gy = R[3] * Fx + R[4] * Fy + R[5] * Fz, gz = R[6] * Fx + R[7] * Fy + R[8] * Fz;
    Px += gx * DT; Py += gy * DT; Pz += gz * DT;
    Lx += (R[0] * Tx + R[1] * Ty + R[2] * Tz + ym * gz - zm * gy) * DT;
    Ly += (R[3] * Tx + R[4] * Ty + R[5] * Tz + zm * gx - xm * gz) * DT;
    Lz += (R[6] * Tx + R[7] * Ty + R[8] * Tz + xm * gy - ym * gx) * DT;
    for (let r = 0; r < 3; r++) x[r] += (R[r * 3] * y[0] + R[r * 3 + 1] * y[1] + R[r * 3 + 2] * y[2]) * DT;
    R = turned(R0, y[3], y[4], y[5], DT);
    if (keep) path.push({ x: [...x] as V, R, pos: pos.slice(), rot: rot.slice() });
  }
  const gone = (x[0] * ax + x[2] * az) / secs;
  return { x: x[0], y: x[1], z: x[2], work, score: gone - (EFFORT * work) / secs / b.total, ...(keep ? { path } : {}) };
}

/** A frame turned for `dt` by a spin given in that frame. */
function turned(R: number[], wx: number, wy: number, wz: number, dt: number): number[] {
  const om = Math.hypot(wx, wy, wz);
  if (om < 1e-9) return R;
  const x = wx / om, y = wy / om, z = wz / om, c = Math.cos(om * dt), s = Math.sin(om * dt), k = 1 - c;
  const m = [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
  const out = new Array<number>(9);
  for (let r = 0; r < 9; r += 3) for (let q = 0; q < 3; q++) out[r + q] = R[r] * m[q] + R[r + 1] * m[3 + q] + R[r + 2] * m[6 + q];
  return out;
}

/** How well a gait serves: it is asked to go straight ahead, a third of a turn left, and a third right. */
export const AIMS = [0, 1.2, -1.2];
export const trial = (b: Body, w: number[], secs = 6, aims = AIMS) => aims.reduce((s, a) => s + swim(b, w, secs, a).score, 0) / aims.length;

/**
 * Learning by trying: a small evolution strategy (separable CMA-ES) over the gait's genes. It holds a best guess and
 * how unsure it is of each gene, tries a dozen variations, and moves toward those that went furthest for their effort.
 */
export class Learner {
  mean: number[]; sig: number; c: number[]; ps: number[]; pc: number[];
  best: number[]; bestScore = -Infinity; tries = 0; gen = 0;
  readonly lam: number; private mu: number; private wt: number[]; private mueff: number;
  constructor(readonly n: number, start: number[] | undefined, sigma: number, private rng: Rng, lam?: number) {
    this.mean = start ? [...start] : new Array(n).fill(0);
    this.best = [...this.mean];
    this.sig = sigma; this.c = new Array(n).fill(1); this.ps = new Array(n).fill(0); this.pc = new Array(n).fill(0);
    this.lam = lam ?? 12; this.mu = this.lam >> 1;
    const w = Array.from({ length: this.mu }, (_, i) => Math.log(this.mu + 0.5) - Math.log(i + 1)), s = w.reduce((a, b) => a + b, 0);
    this.wt = w.map((x) => x / s); this.mueff = 1 / this.wt.reduce((a, x) => a + x * x, 0);
  }
  /** One generation: `lam` tries. */
  step(f: (w: number[]) => number) {
    const { n, lam, mu } = this;
    const pop = Array.from({ length: lam }, () => { const z = Array.from({ length: n }, () => gauss(this.rng)); const w = z.map((v, i) => this.mean[i] + this.sig * Math.sqrt(this.c[i]) * v); return { z, w, s: f(w) }; });
    this.tries += lam; this.gen++;
    pop.sort((a, b) => b.s - a.s);
    if (pop[0].s > this.bestScore) { this.bestScore = pop[0].s; this.best = pop[0].w; }
    const cs = (this.mueff + 2) / (n + this.mueff + 5), cc = 4 / (n + 4), c1 = ((n + 2) / 3) * (2 / ((n + 1.3) ** 2 + this.mueff));
    const cmu = Math.min(1 - c1, ((n + 2) / 3) * ((2 * (this.mueff - 2 + 1 / this.mueff)) / ((n + 2) ** 2 + this.mueff)));
    const damps = 1 + cs + 2 * Math.max(0, Math.sqrt((this.mueff - 1) / (n + 1)) - 1), chi = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
    const c1b = Math.min(0.5, c1), cmb = Math.min(0.5, cmu);
    let ps2 = 0;
    for (let i = 0; i < n; i++) {
      let z = 0; for (let k = 0; k < mu; k++) z += this.wt[k] * pop[k].z[i];
      const d = Math.sqrt(this.c[i]);
      this.mean[i] += this.sig * d * z;
      this.ps[i] = (1 - cs) * this.ps[i] + Math.sqrt(cs * (2 - cs) * this.mueff) * z; ps2 += this.ps[i] ** 2;
      this.pc[i] = (1 - cc) * this.pc[i] + Math.sqrt(cc * (2 - cc) * this.mueff) * d * z;
      let r = 0; for (let k = 0; k < mu; k++) r += this.wt[k] * this.c[i] * pop[k].z[i] ** 2;
      this.c[i] = Math.max(1e-6, (1 - c1b - cmb) * this.c[i] + c1b * this.pc[i] ** 2 + cmb * r);
    }
    this.sig = Math.min(2, this.sig * Math.exp((cs / damps) * (Math.sqrt(ps2) / chi - 1)));
  }
}

/** A newborn's first guess: it flails, every muscle to the same beat. */
export function flail(b: Body): number[] {
  const w = [0];
  for (const _ of b.groups) w.push(0.6, 0, 0, 0, 0, 0);
  return w;
}

/** The gait we would hand a body today: the wave the client draws, in this rig's terms. */
export function told(b: Body): number[] {
  const w = [0];
  for (const g of b.groups) w.push(0.45, 0, g.chain ? 0.5 : 0, g.side ? 1 : 0, 0, 0.8);
  return w;
}
