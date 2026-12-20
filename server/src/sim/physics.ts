/**
 * The physics every body in the world abides by: Emergents in the simulation,
 * and the player's character in the client, use these same numbers.
 *
 *  - gravity pulls everything down; water pushes back up on whatever part of a
 *    body is under the surface (buoyancy), so a body of density 1 hangs in the
 *    water, a denser one sinks and a lighter one floats with its top in the air.
 *  - water, air and the ground each slow a moving body by their own amount.
 *  - ground steeper than MAX_WALK_SLOPE can't be climbed, and bodies slide down it.
 *  - landing faster than FALL_SAFE_SPEED hurts.
 *
 * Bodies are spheres for all of this (centre and radius).
 */
import { SEA_LEVEL } from './terrain';

/** Downward acceleration, units per second squared. */
export const GRAVITY = 12;
/** Drag: velocity is multiplied by exp(-k * dt). In water, in air, and (horizontally) when standing on the ground. */
export const WATER_DRAG = 1.6;
export const AIR_DRAG = 0.3;
export const GROUND_FRICTION = 3.5;
/** Steepest ground (rise over run) a body can walk up. On anything steeper it slides down. */
export const MAX_WALK_SLOPE = 1;
/** Share of gravity that drags a body down a slope too steep to stand on. */
export const SLIDE = 0.6;
/** Landing slower than this is harmless (units per second). */
export const FALL_SAFE_SPEED = 6;
/** Energy lost per unit of landing speed over the safe speed, per unit of mass. */
export const FALL_HARM = 0.8;
/** Legs grip less under water, where a body weighs less: this share is lost when fully under. */
export const WET_GRIP_LOSS = 0.6;
/** Overlapping bodies are pushed apart by this share of the overlap each tick. */
export const BODY_PUSH = 0.35;

/** How much of a sphere is under the water's surface: 0 (dry) to 1 (fully under). */
export function submergedFraction(y: number, radius: number): number {
  return Math.min(1, Math.max(0, (SEA_LEVEL - (y - radius)) / (2 * radius)));
}

/** Vertical acceleration from gravity and buoyancy for a body of this density (water = 1). */
export function weightAccel(submerged: number, density: number): number {
  return -GRAVITY * (1 - submerged / density);
}
