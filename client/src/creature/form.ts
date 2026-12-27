/**
 * The building blocks of a detailed body: points that carry everything the
 * shader needs (where they rest, what they are made of, how they move), and
 * the thin or hard things that are drawn as pieces of their own: swept tubes,
 * leaves, claws, eyes.
 */
import * as THREE from 'three';
import type { Motion } from './motion';

/** What a surface is made of, as the shader knows it (aRest.w). */
export const STUFF = { skin: 0, eye: 1, horn: 2, leaf: 3, wet: 4, gel: 5 } as const;

/** Every attribute a body's points carry, and how many numbers each is. */
export const FORM = { position: 3, normal: 3, color: 3, aTissue: 3, aSoft: 1, aAnim: 4, aAxis: 3, aSwing: 3, aWave: 4, aWaveDir: 3, aRest: 4, aCover: 4 } as const;
export type FormName = keyof typeof FORM;
export const FORM_NAMES = Object.keys(FORM) as FormName[];

/** How a surface looks: its colour, its glow (and what that follows, see Tissue in bodies.ts), its roughness, how much of the lineage's marks it wears. */
export interface Paint { color: THREE.Color; glow?: number; roughness: number; follows?: number; soft?: number; stuff?: number; leather?: number }

/** Points and triangles being gathered into one body. */
export class Form {
  readonly data = Object.fromEntries(FORM_NAMES.map((n) => [n, [] as number[]])) as Record<FormName, number[]>;
  readonly index: number[] = [];
  /** `detail` is 1 close to, about 0.4 further off, and under 0.2 for bodies seen from afar, which keep only what shows in their outline. */
  constructor(readonly detail = 1) {}
  get count() { return this.data.position.length / 3; }

  /** One point. `t` is how far along its part it is (0 root, 1 tip), for its motion. */
  point(at: THREE.Vector3, normal: THREE.Vector3, color: THREE.Color, paint: Paint, m: Motion, t: number, rest: THREE.Vector3, open = 1): number {
    const d = this.data;
    d.position.push(at.x, at.y, at.z);
    d.normal.push(normal.x, normal.y, normal.z);
    d.color.push(color.r, color.g, color.b);
    d.aTissue.push(paint.glow ?? 0, paint.roughness, paint.follows ?? 0);
    d.aSoft.push(paint.soft ?? 0);
    d.aRest.push(rest.x, rest.y, rest.z, paint.stuff ?? STUFF.skin);
    d.aCover.push(0, paint.leather ?? ((paint.stuff ?? 0) === STUFF.skin ? 0.6 : 0), 0, open);
    d.aAnim.push(m.kind, m.phase, m.t0 + m.dt * t, m.amp);
    d.aAxis.push(m.axis.x, m.axis.y, m.axis.z);
    d.aSwing.push(m.swing.x, m.swing.y, m.swing.z);
    d.aWave.push(m.u0 + m.du * t, m.waveAmp, m.wavePhase, 3.6);
    d.aWaveDir.push(m.wave.x, m.wave.y, m.wave.z);
    return this.count - 1;
  }

  /** A grid of points already added, `across` wide, joined up. `closed` joins the last column to the first. */
  weave(first: number, across: number, down: number, closed = false) {
    const cols = closed ? across : across - 1;
    for (let j = 0; j < down - 1; j++) for (let i = 0; i < cols; i++) {
      const a = first + j * across + i, b = first + j * across + ((i + 1) % across), c = a + across, e = b + across;
      this.index.push(a, b, c, b, e, c);
    }
  }

  /** Normals of the points from `first` on, from the triangles that use them. */
  smooth(first: number, fromIndex: number) {
    const p = this.data.position, n = this.data.normal, ix = this.index;
    for (let i = first * 3; i < n.length; i++) n[i] = 0;
    for (let k = fromIndex; k < ix.length; k += 3) {
      const a = ix[k]! * 3, b = ix[k + 1]! * 3, c = ix[k + 2]! * 3;
      const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const q of [a, b, c]) { n[q]! += x; n[q + 1]! += y; n[q + 2]! += z; }
    }
    for (let i = first * 3; i < n.length; i += 3) { const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1; n[i]! /= l; n[i + 1]! /= l; n[i + 2]! /= l; }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const n of FORM_NAMES) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(this.data[n]), FORM[n]));
    g.setIndex(this.index);
    return g;
  }
}

/** A frame that is carried along a curve without twisting. */
export function* along(path: readonly THREE.Vector3[], hint: THREE.Vector3): Generator<{ at: THREE.Vector3; dir: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; t: number }> {
  let side = hint.clone();
  for (let i = 0; i < path.length; i++) {
    const dir = path[Math.min(path.length - 1, i + 1)]!.clone().sub(path[Math.max(0, i - 1)]!).normalize();
    side = side.addScaledVector(dir, -side.dot(dir));
    if (side.lengthSq() < 1e-6) side.set(dir.y, dir.z, dir.x).addScaledVector(dir, -(dir.y * dir.x + dir.z * dir.y + dir.x * dir.z));
    side.normalize();
    yield { at: path[i]!, dir, side: side.clone(), up: new THREE.Vector3().crossVectors(side, dir), t: i / (path.length - 1) };
  }
}

/** A smooth curve through the points given, as `n` + 1 points. */
export function curve(through: THREE.Vector3[], n: number): THREE.Vector3[] {
  return new THREE.CatmullRomCurve3(through).getPoints(n);
}

const fewer = (path: THREE.Vector3[], n: number) => (path.length <= n ? path : Array.from({ length: n }, (_, k) => path[Math.round((k / (n - 1)) * (path.length - 1))]!));

/** A tube along a path: a horn, a claw, a tendril, a rootlet. `shade` gives the colour along it. `flat` squashes it. */
export function sweep(f: Form, path: THREE.Vector3[], radius: (t: number) => number, sides: number, hint: THREE.Vector3, shade: (t: number, a: number) => THREE.Color, paint: Paint, m: Motion, flat = 1, run = true) {
  if (f.detail < 0.2) {
    let widest = 0;
    for (let k = 0; k <= 4; k++) widest = Math.max(widest, radius(k / 4));
    const least = f.detail < 0.07;
    if (widest < (least ? 0.11 : 0.045)) return;
    path = fewer(path, least ? 4 : widest > 0.2 ? 6 : 4);
    sides = least ? 4 : widest > 0.2 ? 7 : 4;
  }
  const first = f.count, from = f.index.length, p = new THREE.Vector3(), n = new THREE.Vector3(), rest = new THREE.Vector3();
  for (const { at, side, up, t } of along(path, hint)) {
    const r = Math.max(1e-4, radius(t));
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a) * flat);
      p.copy(at).addScaledVector(n, r);
      // horn is drawn along itself; everything else by where it is on the body
      f.point(p, n, shade(t, a), paint, m, run ? t : 0.5, paint.stuff === STUFF.horn ? rest.set(a, t, r) : p, 1);
    }
  }
  f.weave(first, sides, path.length, true);
  f.smooth(first, from);
}

/** A web of skin held between spines: from `feet` up to `tops`, its edge sagging between one spine and the next. */
export function web(f: Form, feet: THREE.Vector3[], tops: THREE.Vector3[], rows: number, per: number, sag: number, tint: (u: number, t: number) => THREE.Color, paint: Paint, m: Motion) {
  const low = new THREE.CatmullRomCurve3(feet), high = new THREE.CatmullRomCurve3(tops), cols = (feet.length - 1) * per + 1, first = f.count, from = f.index.length;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), rest = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const u = i / (cols - 1), between = (i % per) / per, t = j / (rows - 1);
    low.getPoint(u, a); high.getPoint(u, b);
    a.lerp(b, t * (1 - sag * 4 * between * (1 - between)));
    f.point(a, up, tint(u, t), { ...paint, stuff: STUFF.leaf }, m, 0.5, rest.set((u * (feet.length - 1)) / 3.5 + 0.143, t * 0.95 + 4, 0.3), 1);
  }
  f.weave(first, cols, rows);
  f.smooth(first, from);
}

/** The outline of a leaf: how wide it is, 0..1, a part `t` of the way along. */
export type Outline = (t: number) => number;
export const OUTLINES: readonly Outline[] = [
  (t) => Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.03)) ** 0.8 * (1.12 - 0.3 * t), // a plain leaf
  (t) => Math.sin(Math.PI * Math.min(1, t ** 0.7 * 0.97 + 0.02)) ** 0.9, // broad at the foot
  (t) => 0.55 * Math.sin(Math.PI * Math.min(1, t * 0.96 + 0.03)) ** 0.5, // a strap
  (t) => Math.sin(Math.PI * Math.min(1, t ** 1.6 * 0.97 + 0.02)) ** 0.7, // a paddle
];

/**
 * A leaf, a fin or a membrane: one thin sheet along a path. It cups across, curls along,
 * and its edge ripples. Its points rest at (across -1..1, along 0..1, a number of its own), which is where its veins are drawn from.
 */
export function leaf(f: Form, path: THREE.Vector3[], width: number, across: THREE.Vector3, outline: Outline, o: { cols?: number; cup?: number; ripple?: number; own?: number; ribs?: number }, tint: (x: number, t: number) => THREE.Color, paint: Paint, m: Motion, run = true) {
  if (f.detail < 0.2) path = fewer(path, f.detail < 0.07 ? 3 : 4);
  const cols = f.detail < 0.07 ? 2 : f.detail < 0.2 ? 3 : o.cols ?? 7, first = f.count, from = f.index.length, p = new THREE.Vector3(), rest = new THREE.Vector3(), own = o.own ?? 0;
  for (const { at, side, up, t } of along(path, across)) {
    const w = outline(t) * width * 0.5;
    for (let i = 0; i < cols; i++) {
      const x = (i / (cols - 1)) * 2 - 1, edge = Math.abs(x);
      const lift = (o.cup ?? 0.25) * edge * edge * w + (o.ripple ?? 0) * edge ** 3 * w * Math.sin(t * 21 + own * 40 + (x > 0 ? 1.7 : 0));
      p.copy(at).addScaledVector(side, x * w).addScaledVector(up, lift);
      f.point(p, up, tint(x, t), { ...paint, stuff: STUFF.leaf }, m, run ? t : 0.5, rest.set(x * (0.15 + 0.85 * outline(t)), t + (o.ribs ?? 0) * 4, own), 1);
    }
  }
  f.weave(first, cols, path.length);
  f.smooth(first, from);
}
