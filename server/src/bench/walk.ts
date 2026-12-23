/**
 * A body that has to walk with its own legs on real ground (docs/world/WALKING.md). Used by the bench only.
 *
 * The physics is MuJoCo's, a robotics engine: every part has weight, every leg part hangs on hinges, and every hinge has
 * a motor of limited strength. The engine is handed in by the caller (the page and the tests load it their own way), so
 * nothing here needs it to be installed.
 *
 * A walk is a rhythm like a swimmer's stroke (swim.ts), but it is written for legs rather than for one body's muscles:
 * the same 14 numbers can be tried in any body that has legs.
 */
import { layout, type Genome } from '../sim/genome';
import type { PlacedPart } from '../sim/grow';
import { mulberry32, type Rng } from '../sim/rng';
import { bodyFrom, Learner, type Body } from './swim';

type V = [number, number, number];

/** The little of MuJoCo's own interface that is used here. */
export interface MjModel { nbody: number; hfield_data: Float32Array; delete(): void }
export interface MjData { qpos: Float64Array; qvel: Float64Array; ctrl: Float64Array; actuator_force: Float64Array; sensordata: Float64Array; xpos: Float64Array; xquat: Float64Array; delete(): void }
export interface Mj {
  MjModel: { from_xml_string(xml: string): MjModel };
  MjData: new (m: MjModel) => MjData;
  mj_step(m: MjModel, d: MjData): void;
  mj_resetData(m: MjModel, d: MjData): void;
}

/** Four legs, a trunk and nothing else: the plainest thing that can trot. */
const leg = (z: number) => ({ op: 'mirror', of: { op: 'repeat', n: 2, taper: 0.9, bend: -0.5, twist: 0, of: { op: 'part', shape: 'capsule', role: 'leg', size: 0.7, dir: [0.75, -0.45, z] } } });
export const TROTTER = {
  op: 'part', shape: 'sphere', role: 'core', size: 0.9, dir: [0, 0, 0],
  kids: [leg(0.45), { op: 'part', shape: 'capsule', role: 'store', size: 1, dir: [0, 0, -1], kids: [leg(-0.45)] }],
} as unknown as Genome['body'];

/** The same trunk on legs that stand under it: taller, faster on its feet, and easy to knock over. */
const post = (z: number) => ({ op: 'mirror', of: { op: 'repeat', n: 2, taper: 0.9, bend: 0, twist: 0, of: { op: 'part', shape: 'capsule', role: 'leg', size: 1, dir: [0.35, -1, z] } } });
export const STANDER = {
  op: 'part', shape: 'sphere', role: 'core', size: 0.9, dir: [0, 0, 0],
  kids: [post(0.2), { op: 'part', shape: 'capsule', role: 'store', size: 1, dir: [0, 0, -1], kids: [post(-0.2)] }],
} as unknown as Genome['body'];

/** The ground is a square of GRID x GRID heights, reaching HALF metres each way from the middle. */
export const GRID = 192, HALF = 24;
/** Tallest ground the engine is told of, in metres. */
const TALL = 6;
/** Seconds between two orders to the motors. */
export const BEAT = 0.02;
const GRAVITY = 9.81;

/** Our axes are x right, y up, z forward; MuJoCo's here are x forward, y left-to-right as our x, z up. */
export const toMj = (v: readonly number[]): V => [v[2], v[0], v[1]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const say = (v: readonly number[]) => v.map((x) => x.toFixed(5)).join(' ');

/** One hinge: which leg it belongs to, whether it swings the leg fore and aft or lifts and folds it, and where the leg joins the body. */
export interface Hinge { leg: number; swings: boolean; seg: number; along: number; side: number }

/** The engine's description of a body: its parts, hinges and motors, on ground that can be reshaped. Undefined if it has no legs. */
export function describe(b: Body, step: number): { xml: string; hinges: Hinge[]; legOf: number[]; legs: number; feet: number[] } | undefined {
  const P = b.parts, kids: number[][] = P.map(() => []), hinges: Hinge[] = [], motors: string[] = [], legOf = P.map(() => -1);
  P.forEach((p, i) => { if (i) kids[p.parent].push(i); });
  const weight = b.total * GRAVITY;
  let legs = 0;
  const flesh = (p: PlacedPart, m: number) => {
    const d = toMj(p.dir), l = Math.max(0.01, p.size * 0.45);
    return p.shape === 'capsule' || p.role === 'leg'
      ? `<geom type="capsule" fromto="${say(d.map((x) => -x * l))} ${say(d.map((x) => x * l))}" size="${Math.max(0.01, p.size * 0.17).toFixed(4)}" mass="${m.toFixed(5)}"/>`
      : `<geom type="sphere" size="${Math.max(0.01, p.size * (p.shape === 'sphere' || p.shape === 'cube' ? 0.5 : 0.3)).toFixed(4)}" mass="${m.toFixed(5)}"/>`;
  };
  const grow = (i: number): string => {
    const p = P[i], d = toMj(p.dir);
    let joints = '';
    if (i && p.role === 'leg') {
      const seg = p.seg > 0 && legOf[p.parent] >= 0 ? p.seg : 0, at = d.map((x) => -x * p.size * 0.45), hip = toMj(p.pos);
      legOf[i] = seg ? legOf[p.parent] : legs++;
      const strength = weight * Math.max(0.4, p.size);
      const hinge = (axis: V, swings: boolean, limit: number) => {
        const name = `h${hinges.length}`;
        joints += `<joint name="${name}" type="hinge" pos="${say(at)}" axis="${say(axis)}" range="${-limit} ${limit}" damping="${(0.054 * strength).toFixed(5)}" armature="${(0.01 * b.total).toFixed(5)}"/>`;
        motors.push(`<position joint="${name}" kp="${(1.8 * strength).toFixed(4)}" forcerange="${(-0.8 * strength).toFixed(4)} ${(0.8 * strength).toFixed(4)}"/>`);
        hinges.push({ leg: legOf[i], swings, seg, along: hip[0], side: Math.sign(hip[1]) || 1 });
      };
      // a hip turns two ways: about the upright, where more is always further forward, and up and down; a knee only folds
      // (a leg that stands under the body swings like a pendulum, and its knees fold fore and aft)
      const under = d[2] < -0.75, swing = cross(d, [1, 0, 0]), n = Math.hypot(...swing);
      if (!seg) hinge(under && n > 0.2 ? [swing[0] / n, swing[1] / n, swing[2] / n] : [0, 0, cross([0, 0, 1], d)[0] >= 0 ? 1 : -1], true, 0.9);
      const fold = cross(d, [0, 0, 1]), l = Math.hypot(...fold);
      hinge(l < 0.2 || (under && seg) ? [0, 1, 0] : [fold[0] / l, fold[1] / l, fold[2] / l], false, 1.1);
    }
    const off = i ? d.map((x) => x * (P[p.parent].size + p.size) * 0.45) : [0, 0, 0];
    return `<body name="b${i}" pos="${say(off)}">${i ? '' : '<freejoint/>'}${joints}${flesh(p, b.mass[i])}${i && p.role === 'leg' ? `<site name="s${i}" type="sphere" size="${(p.size * 0.8).toFixed(4)}"/>` : ''}${kids[i].map(grow).join('')}</body>`;
  };
  const tree = grow(0);
  // the last segment of each leg feels what presses on it
  const feet = Array.from({ length: P.length }, (_, i) => i).filter((i) => legOf[i] >= 0 && !kids[i].some((k) => legOf[k] === legOf[i]));
  if (!legs) return undefined;
  // parts touch the ground and not one another: genomes place parts inside each other
  const xml = `<mujoco><compiler angle="radian"/><option timestep="${step}" integrator="implicitfast" iterations="8" ls_iterations="6"/>`
    + '<default><geom friction="0.9 0.02 0.001" contype="1" conaffinity="2"/></default>'
    + `<asset><hfield name="ground" nrow="${GRID}" ncol="${GRID}" size="${HALF} ${HALF} ${TALL} 1"/></asset>`
    + `<worldbody><geom type="hfield" hfield="ground" contype="2" conaffinity="1"/>${tree}</worldbody><actuator>${motors.join('')}</actuator><sensor>${feet.map((i) => `<touch site="s${i}"/>`).join('')}</sensor></mujoco>`;
  return { xml, hinges, legOf, legs, feet: feet.map((i) => legOf[i]) };
}

/** Kinds of ground. How hard one is, is a height in metres; `usual` is what it is bred on unless asked otherwise. */
export type Land = 'bumps' | 'hills' | 'steps' | 'stones';
export const LANDS: { id: Land; name: string; asks: string; most: number; usual: number }[] = [
  { id: 'bumps', name: 'Bumps', asks: 'Bumps up to', most: 1.6, usual: 0.4 },
  { id: 'hills', name: 'Hills', asks: 'Hills as high as', most: 5, usual: 2.5 },
  { id: 'steps', name: 'Steps', asks: 'Each step rises', most: 0.8, usual: 0.3 },
  { id: 'stones', name: 'Stones', asks: 'Stones up to', most: 1.2, usual: 0.5 },
];
/** From the foot of a hill to its top, and from one step to the next, in metres along the ground. */
const RISE = 7, TREAD = 1.25;

/** Heights in metres, row by row, level in the middle where a walk begins. Hills and steps are laid in rings, so that every way out climbs. */
export function heights(rough: number, seed: number, land: Land = 'bumps'): Float32Array {
  const rng = mulberry32(seed * 7919 + 1), out = new Float32Array(GRID * GRID), cell = (2 * HALF) / (GRID - 1);
  /** Random heights at the corners of squares `wide` metres across, and smooth between. */
  const cloth = (wide: number) => {
    const n = Math.ceil((2 * HALF) / wide) + 2, v = Array.from({ length: n * n }, () => rng());
    return (x: number, y: number) => {
      const i = Math.floor(x / wide), k = Math.floor(y / wide), s = x / wide - i, t = y / wide - k;
      return (v[k * n + i] * (1 - s) + v[k * n + i + 1] * s) * (1 - t) + (v[(k + 1) * n + i] * (1 - s) + v[(k + 1) * n + i + 1] * s) * t;
    };
  };
  const wide = cloth(3), fine = cloth(0.5);
  /** Up for `RISE` metres and down again, from 0 to 1. */
  const ring = (d: number) => { const u = Math.max(0, d) / RISE % 2; return u < 1 ? u : 2 - u; };
  const each = (f: (x: number, y: number, far: number) => number) => {
    for (let k = 0; k < GRID; k++) for (let i = 0; i < GRID; i++) {
      const x = i * cell, y = k * cell, far = Math.hypot(x - HALF, y - HALF);
      out[k * GRID + i] = Math.max(0, Math.min(TALL, f(x, y, far)));
    }
  };
  if (land === 'bumps') each((x, y, far) => rough * (0.4 + (wide(x, y) * 0.75 + fine(x, y) * 0.25 - 0.4) * Math.min(1, far / 2)));
  else if (land === 'hills') each((x, y, far) => rough * 0.94 * ring(far - 1.5 + (wide(x, y) - 0.5) * Math.min(3, far)) + 0.06 * fine(x, y) * Math.min(1, rough));
  else if (land === 'steps') {
    const flight = Math.floor(RISE / TREAD), shift = rng() * 0.6;
    each((_x, _y, far) => { const n = Math.max(0, Math.floor((far - 1.5 - shift) / TREAD) + 1) % (2 * flight); return rough * (n <= flight ? n : 2 * flight - n); });
  } else {
    // square stones thrown on level ground, about four in ten of it covered
    const stones = Math.round((0.5 * (2 * HALF) ** 2) / 1);
    for (let j = 0; j < stones; j++) {
      const x = rng() * 2 * HALF, y = rng() * 2 * HALF, half = 0.25 + rng() * 0.5, h = Math.min(TALL, rough * (0.25 + 0.75 * rng()));
      if (Math.hypot(x - HALF, y - HALF) < 2) continue;
      const lo = (v: number) => Math.max(0, Math.ceil((v - half) / cell)), hi = (v: number) => Math.min(GRID - 1, Math.floor((v + half) / cell));
      for (let k = lo(y); k <= hi(y); k++) for (let i = lo(x); i <= hi(x); i++) out[k * GRID + i] = Math.max(out[k * GRID + i], h);
    }
  }
  return out;
}

/** A way of walking: the beat, how the legs take turns (across, and front to back), then reach, timing and held bend for the swing, the hip's lift and the knees, then how hard it steers. */
export const WALK_GENES = 14;
export const FIRST_STEPS: readonly number[] = [0, 1, 0, 0.5, 0, 0, 0.4, 0.5, 0, 0.3, 0.5, 0, 0.3, 0];

/**
 * What a body does about what it feels: nine more numbers after the walk's own, all nought for a body that feels nothing.
 * How the hip and the knee answer a leg's corner of the body sinking (by how far, and how fast), how it steps out when
 * pushed sideways and when it outruns itself, how the load on a foot holds back or hurries that leg's turn, and what a
 * leg does that strikes something while it swings, or finds no ground when it should stand.
 */
export const REFLEXES = 9;
export const UNFELT: readonly number[] = new Array(REFLEXES).fill(0);
/** What a body is born with, before it has felt anything: its corners push back a little when they sink. */
export const BORN: readonly number[] = [0.2, 0.3, 0, 0.2, 0, 0, 0, 0, 0];
/** Practice at reflexes begins from a walk that works: learning both at once does worse than the walk alone. The walk's own numbers are then varied less. */
export function refine(gait: readonly number[], spread: number, rng: Rng): Learner {
  const l = new Learner(WALK_GENES + REFLEXES, [...gait.slice(0, WALK_GENES), ...(gait.length > WALK_GENES ? gait.slice(WALK_GENES) : BORN)], spread, rng);
  for (let i = 0; i < WALK_GENES; i++) l.c[i] = 0.2;
  return l;
}
/** A knock while walking: when, and how hard, in metres a second to its left. */
export interface Knock { at: number; across: number }

export interface Walked { score: number; speed: number; fell: boolean; seconds: number }

/** One body on its ground. Step it live with `tick`, or judge a way of walking with `walk`. */
export class Walker {
  readonly body: Body;
  readonly hinges: Hinge[];
  readonly legOf: number[];
  readonly legs: number;
  /** Legs whose motors are off. */
  readonly dead = new Set<number>();
  /** Seconds since it was set down. */
  t = 0;
  /** How far each leg's turn has run ahead of the beat, by what its foot felt; and the load on each foot, 1 being its fair share of the weight. */
  private lead: number[];
  readonly load: number[];
  private feet: number[];
  /** Work its motors have done. */
  work = 0;
  ground: Float32Array = new Float32Array(GRID * GRID);
  private model: MjModel;
  private data: MjData;
  private lowest: number;

  /** Undefined for a body with no legs, or one the engine will not take. */
  static of(mj: Mj, g: Genome, step = 0.005): Walker | undefined {
    const b = bodyFrom(layout(g)), d = describe(b, step);
    if (!d || b.parts.length > 64) return undefined;
    try { return new Walker(mj, b, d, step); } catch { return undefined; }
  }

  private constructor(private mj: Mj, body: Body, d: NonNullable<ReturnType<typeof describe>>, private step: number) {
    this.body = body; this.hinges = d.hinges; this.legOf = d.legOf; this.legs = d.legs; this.feet = d.feet;
    this.lead = new Array(d.legs).fill(0); this.load = new Array(d.legs).fill(0);
    this.model = mj.MjModel.from_xml_string(d.xml);
    this.data = new mj.MjData(this.model);
    this.lowest = Math.min(...body.parts.map((p) => p.pos[1] - p.size * 0.62));
  }

  /** Put it on this ground (see `heights`). */
  lay(ground: Float32Array) {
    this.ground = ground;
    const into = this.model.hfield_data;
    for (let i = 0; i < this.ground.length; i++) into[i] = this.ground[i] / TALL;
  }

  /** Height of the ground at a spot, in metres. */
  heightAt(x: number, y: number): number {
    const at = (v: number) => Math.max(0, Math.min(GRID - 1.001, ((v + HALF) / (2 * HALF)) * (GRID - 1)));
    const u = at(x), v = at(y), i = Math.floor(u), k = Math.floor(v), s = u - i, t = v - k, h = this.ground;
    return (h[k * GRID + i] * (1 - s) + h[k * GRID + i + 1] * s) * (1 - t) + (h[(k + 1) * GRID + i] * (1 - s) + h[(k + 1) * GRID + i + 1] * s) * t;
  }

  /** Set it down on its feet, facing `yaw`, and let it settle. */
  place(x = 0, y = 0, yaw = 0) {
    const { mj, model, data } = this;
    mj.mj_resetData(model, data);
    const q = data.qpos, c = data.ctrl;
    // (clear of the highest ground under any part of it, or it would start inside a hump)
    let top = 0;
    for (const p of this.body.parts) top = Math.max(top, this.heightAt(x + p.pos[2] * Math.cos(yaw) - p.pos[0] * Math.sin(yaw), y + p.pos[2] * Math.sin(yaw) + p.pos[0] * Math.cos(yaw)));
    q[0] = x; q[1] = y; q[2] = top - this.lowest + 0.05;
    q[3] = Math.cos(yaw / 2); q[4] = q[5] = 0; q[6] = Math.sin(yaw / 2);
    c.fill(0);
    for (let i = 0; i < 0.8 / this.step; i++) mj.mj_step(model, data);
    this.t = this.work = 0;
    this.lead.fill(0); this.load.fill(0);
  }

  /** Where the core is, how fast it goes, which way it faces, and how upright it is (1 upright, -1 on its back). */
  state() {
    const q = this.data.qpos, v = this.data.qvel, [, , , w, x, y, z] = q;
    return { x: q[0], y: q[1], z: q[2], vx: v[0], vy: v[1], yaw: Math.atan2(2 * (x * y + w * z), 1 - 2 * (y * y + z * z)), up: 1 - 2 * (x * x + y * y) };
  }

  /** Each part's place (3) and turn (4: w x y z), in the engine's axes. */
  pose(out: Float32Array) {
    const { xpos, xquat } = this.data;
    for (let i = 0; i < this.body.parts.length; i++) {
      for (let k = 0; k < 3; k++) out[i * 7 + k] = xpos[(i + 1) * 3 + k];
      for (let k = 0; k < 4; k++) out[i * 7 + 3 + k] = xquat[(i + 1) * 4 + k];
    }
  }

  /** Knock it: a change of speed in metres a second, sideways to where it faces. */
  shove(across: number) {
    const v = this.data.qvel, { yaw } = this.state();
    v[0] -= Math.sin(yaw) * across; v[1] += Math.cos(yaw) * across;
  }

  /** One beat of the motors: BEAT seconds of walking by `w`, toward `aim` (the way to go, in the engine's flat axes). `still` asks it to stand. */
  tick(w: readonly number[], aim: number, still = false) {
    const { mj, model, data, hinges } = this, q = data.qpos, v = data.qvel, c = data.ctrl, th = Math.tanh;
    let off = aim - this.state().yaw;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    const beat = 2 * Math.PI * (1.3 + 0.9 * th(w[0])), turn = th(off * 1.5), ease = still ? 0 : Math.min(1, this.t / 0.4);
    const feels = w.length > WALK_GENES, r = WALK_GENES, share = (this.body.total * GRAVITY) / this.legs;
    this.load.fill(0);
    this.feet.forEach((l, i) => { this.load[l] += Math.min(3, data.sensordata[i] / share); });
    let pitch = 0, roll = 0, dPitch = 0, dRoll = 0, across = 0, ahead = 0;
    if (feels) {
      const [, , , qw, qx, qy, qz] = q, up = [2 * (qx * qz - qw * qy), 2 * (qy * qz + qw * qx)], yaw = this.state().yaw;
      // how far, and how fast, a corner of the body one step ahead or to the left is rising
      pitch = up[0]; roll = up[1]; dPitch = -v[4]; dRoll = v[3];
      across = v[1] * Math.cos(yaw) - v[0] * Math.sin(yaw); ahead = v[0] * Math.cos(yaw) + v[1] * Math.sin(yaw);
    }
    const moved = new Set<number>();
    hinges.forEach((h, i) => {
      const k = h.swings ? 3 : h.seg ? 9 : 6;
      const phase = Math.PI * ((h.side < 0 ? w[1] : 0) + w[2] * Math.sign(Math.round(h.along * 4)) + w[13] * h.along);
      const steer = h.swings ? 1 - 0.9 * th(w[12]) * turn * h.side : 1;
      let feel = 0;
      if (feels) {
        const turnAt = beat * this.t + phase + Math.PI * w[4] + this.lead[h.leg], load = this.load[h.leg];
        const fore = Math.cos(turnAt) * Math.sign(w[3] || 1); // above nought while the leg swings forward
        if (!moved.has(h.leg)) { moved.add(h.leg); this.lead[h.leg] += BEAT * 8 * th(w[r + 6]) * load * Math.cos(turnAt); }
        if (h.swings) feel = 0.5 * th(w[r + 5]) * (ahead / 3);
        else {
          const g = h.seg ? 2 : 0, rise = pitch * Math.sign(Math.round(h.along * 4)) + roll * h.side, rate = dPitch * Math.sign(Math.round(h.along * 4)) + dRoll * h.side;
          feel = 2 * th(w[r + g]) * rise + 0.4 * th(w[r + g + 1]) * rate + (h.seg ? 0 : 0.6 * th(w[r + 4]) * across * h.side);
          feel += fore > 0 ? th(w[r + 7]) * Math.min(1, load) * fore : th(w[r + 8]) * Math.max(0, 1 - load) * -fore * 0.5;
        }
        feel = Math.max(-1, Math.min(1, feel));
      }
      c[i] = this.dead.has(h.leg) ? q[7 + i] : ease * (0.8 * th(w[k]) * steer * Math.sin(beat * this.t + phase + this.lead[h.leg] + Math.PI * w[k + 1]) + 0.7 * th(w[k + 2]) + feel);
    });
    for (let k = Math.round(BEAT / this.step); k > 0; k--) mj.mj_step(model, data);
    const f = data.actuator_force;
    for (let i = 0; i < hinges.length; i++) this.work += Math.abs(f[i] * v[6 + i]) * BEAT;
    this.t += BEAT;
  }

  /** Walk for `secs` from the middle of the ground, toward `aim`. Speed is what it made good that way, in metres a second. */
  walk(w: readonly number[], secs = 5, aim = 0, knocks: readonly Knock[] = []): Walked {
    this.place();
    let next = 0;
    const from = this.state(), ax = Math.cos(aim), ay = Math.sin(aim);
    let now = from, fell = false;
    while (this.t < secs - 1e-6) {
      if (next < knocks.length && this.t >= knocks[next].at) this.shove(knocks[next++].across);
      this.tick(w, aim);
      now = this.state();
      if (!(now.up > 0.25 && Math.abs(now.z) < 50)) { fell = true; break; }
      if (Math.max(Math.abs(now.x), Math.abs(now.y)) > HALF - 1) break; // the end of the ground is not a fall
    }
    const seconds = this.t, dx = now.x - from.x, dy = now.y - from.y, sane = Number.isFinite(dx + dy + this.work);
    if (!sane) return { score: -2, speed: 0, fell: true, seconds };
    const over = fell ? secs : seconds, speed = (dx * ax + dy * ay) / over, astray = Math.abs(dy * ax - dx * ay) / over;
    // the cost of its effort is the work for its weight, a second
    const effort = this.work / (this.body.total * GRAVITY) / over;
    return { score: Math.min(5, speed) - 0.3 * astray - 0.04 * effort - (fell ? 1 - seconds / secs : 0), speed, fell, seconds };
  }

  dispose() { this.data.delete(); this.model.delete(); }
}

/** How many walks a way of walking is judged on. */
const EXAM = 4;
/** Rounds a body practises its walk alone, before it practises its reflexes as well and is knocked about; and how hard, in metres a second. */
export const WALK_FIRST = 50;
const KNOCK = 2;

/** Practice: tries variations of a way of walking on ground that is new each round, a little rougher each time until it is as rough as asked. */
export class Practice {
  learner: Learner;
  round = 0;
  private before = 0;
  /** Whether it practises its reflexes now. */
  feels = false;
  /** The best way of walking so far, and what it did on the exam: mean score and speed, and falls out of EXAM walks. */
  gait: number[];
  best = { score: -Infinity, speed: 0, falls: 0 };
  private rng: Rng;
  private exam: Float32Array[];
  constructor(readonly walker: Walker, readonly rough: number, private seed = 1, from: readonly number[] = FIRST_STEPS, spread = 0.3, private land: Land = 'bumps') {
    this.rng = mulberry32(seed);
    this.feels = from.length > WALK_GENES;
    this.learner = this.feels ? refine(from, spread, this.rng) : new Learner(WALK_GENES, [...from], spread, this.rng);
    this.gait = [...from];
    this.exam = Array.from({ length: EXAM }, (_, i) => heights(rough, 1_000_003 + i, land));
    this.judge(from);
  }
  get tries() { return this.before + this.learner.tries; }
  /** One round of tries. True if it found a better way of walking. */
  step(): boolean {
    if (!this.feels && this.round >= WALK_FIRST) {
      this.feels = true;
      this.before = this.learner.tries;
      this.learner = refine(this.gait, 0.2, this.rng);
      // it is knocked about from now on, so what it could do before has to be judged again
      this.best.score = -Infinity;
      this.judge(this.gait);
    }
    // two courses, the same for everyone in the round: one near enough straight on, one a turn away
    const courses = [0.4, 2].map((wide, i) => ({ seed: this.seed * 1009 + this.round * 2 + i, aim: (this.rng() - 0.5) * wide, knocks: this.knocks(this.rng) }));
    const hard = Math.min(1, 0.2 + this.round / 40), laid = courses.map((c) => heights(this.rough * hard, c.seed, this.land));
    this.learner.step((w) => courses.reduce((s, c, i) => { this.walker.lay(laid[i]); return s + this.walker.walk(w, 5, c.aim, c.knocks).score; }, 0) / courses.length);
    this.round++;
    return this.judge(this.learner.mean);
  }
  private knocks(rng: Rng): Knock[] {
    return this.feels ? [1.2, 3].map((at) => ({ at: at + rng() * 0.6, across: (rng() < 0.5 ? -1 : 1) * KNOCK * (0.6 + 0.4 * rng()) })) : [];
  }
  /** Where its tries are heading is judged on ground it never practises on, and kept only if it is better than what it has. */
  private judge(w: readonly number[]): boolean {
    const rng = mulberry32(99); // the same knocks each time
    const walks = this.exam.map((g, i) => { this.walker.lay(g); return this.walker.walk(w, 5, (i - (EXAM - 1) / 2) * 0.5, this.knocks(rng)); });
    const mean = (f: (x: Walked) => number) => walks.reduce((s, x) => s + f(x), 0) / EXAM, score = mean((x) => x.score);
    if (score <= this.best.score) return false;
    this.best = { score, speed: mean((x) => x.speed), falls: walks.filter((x) => x.fell).length };
    this.gait = [...w];
    return true;
  }
}
