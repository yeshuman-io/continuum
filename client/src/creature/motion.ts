/** How the parts of a body move: which wave, which step, which beat, and what is carried by what. The shader does the moving (material.ts). */
import * as THREE from 'three';
import { wingOf, type PlacedPart } from '@sim';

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
export const WAVE_TURNS = 3.6;

export const vec = (v: readonly number[]) => new THREE.Vector3(v[0], v[1], v[2]);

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
