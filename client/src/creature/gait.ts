/**
 * When a body steps and beats. Legs step by the distance the body has gone, not by the clock: feet that push along the
 * ground at the speed the body moves do not slide, and a body that stands still stands on still legs. Tails and fins keep
 * a clock of their own that runs faster the harder it swims, so a change of speed never makes them jump.
 */
import * as THREE from 'three';

/** How far a leg opens at this speed (metres a second): 0 standing, small steps at a creep, whole ones at a walk. The shader has the same (material.ts). */
export const opening = (speed: number) => Math.min(1, speed / 0.15) * (0.3 + 0.7 * Math.min(1, speed));
/** Further than this in one go is not walking: the body was put there. */
const JUMP = 3;
/** Slower than this is drift between two updates from the world, not a step. */
const CREEP = 0.04;
/** The clock starts over here, where every beat it drives is at the end of a round. */
const ROUND = Math.PI * 10;
const STEP = new THREE.Vector3();

export class Gait {
  /** Smoothed speed over the ground, water or air, in metres a second. */
  speed = 0;
  /** Where in its step it is, 0..2 pi. */
  step = 0;
  /** The clock of its tails and fins. */
  beat = 0;
  private at: THREE.Vector3 | undefined;
  /** The way it goes, smoothed: one jostled back and forth in a crowd goes nowhere, and does not step. */
  private way = new THREE.Vector3();
  private last = 0;

  /**
   * It is here now. `stride`: how far a foot swings each way at full stretch, in metres (0: no legs).
   * `tread`: a body shown in one place as if it moved at this speed (the bench).
   */
  move(at: THREE.Vector3, seconds: number, stride: number, tread?: number) {
    const dt = Math.min(0.25, Math.max(0, seconds - this.last));
    this.last = seconds;
    if (!this.at) { this.at = at.clone(); return; }
    const way = STEP.subVectors(at, this.at);
    this.at.copy(at);
    if (dt <= 0) return;
    if (way.length() > JUMP) way.set(0, 0, 0);
    if (tread !== undefined) way.set(0, 0, tread * dt);
    this.way.lerp(way.divideScalar(dt), 1 - Math.exp(-dt * 5));
    const now = this.way.length();
    this.speed = now < CREEP ? 0 : now;
    const over = Math.hypot(this.way.x, this.way.z) * dt;
    this.beat = (this.beat + dt * (1 + 1.5 * Math.min(1, this.speed))) % ROUND;
    // a foot on the ground goes back through its whole swing, there and back, twice in a round
    if (stride > 0 && this.speed > 0) this.step = (this.step + (over / (4 * stride * Math.max(0.2, opening(this.speed)))) * Math.PI * 2) % (Math.PI * 2);
  }
}
