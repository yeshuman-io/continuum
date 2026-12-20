/**
 * The air. The world has a wind, and the wind meeting the land makes air rise
 * and fall. Like the ground, the air is a formula: any place at any time has
 * an exact velocity, with nothing stored, so every client (and the simulation,
 * when it wants it) agrees on where the air is going.
 *
 *  - A prevailing wind blows across the whole world, slowly swinging round and
 *    gusting. It is slower near the ground and still under water.
 *  - Ridge lift: where the wind blows up a slope the air rises with it, and in
 *    the lee of a ridge it sinks.
 *  - Thermals: columns of warm air stand over dry land, each swelling and dying
 *    away on its own slow cycle, with a ring of sinking air around it. The air
 *    in a column has come up from the ground, so the wind is weak inside one.
 *    Over water the air sinks a little.
 *  - Warm places: anything that gathers light (the beings' finished structures)
 *    heats the air above it into a steady column.
 *  - Above the ceiling the air is thin and sinks.
 *
 * Anything with wings can climb on rising air: that is how a wayfarer flies
 * (see wayfarer.ts).
 */
import { groundAt, SEA_LEVEL, WORLD_RADIUS } from './terrain';

/** Seconds for the wind to swing all the way round. */
export const WIND_TURN_SECONDS = 1500;
export const WIND_SPEED = 4.5;
/** Rising air fades out toward this height, and sinks above it. */
export const AIR_CEILING = SEA_LEVEL + 150;
/** Thermals are laid out one to a square of this size. */
export const THERMAL_CELL = 46;
export const THERMAL_SPEED = 8;
/** How fast the air rises in the middle of the column over a warm place. */
export const WARM_SPEED = 6;

/** A place that heats the air above it: a column rising from `top`, wider than the place by some way. */
export interface Warm { x: number; z: number; top: number; radius: number }

/** A thermal: where it stands, how wide, how fast its core rises at its strongest, and its cycle. */
export interface Thermal { x: number; z: number; ground: number; radius: number; speed: number; period: number; phase: number }

/** The prevailing wind at time `t` (seconds), high above the ground: [x, z]. */
export function windAt(t: number): [number, number] {
  const angle = 0.9 + (t / WIND_TURN_SECONDS) * Math.PI * 2 + 0.5 * Math.sin(t / 170);
  const speed = WIND_SPEED + 1.5 * Math.sin(t / 97) + 0.6 * Math.sin(t / 23 + 1.3);
  return [Math.sin(angle) * speed, Math.cos(angle) * speed];
}

function hash(ix: number, iz: number, salt: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const cells = new Map<number, Thermal | null>();

/** The thermal of one square of the world, if it has one (they only stand over dry land). */
export function thermalOf(ix: number, iz: number): Thermal | null {
  const key = (ix + 512) * 1024 + (iz + 512);
  const known = cells.get(key);
  if (known !== undefined) return known;
  const x = (ix + 0.15 + 0.7 * hash(ix, iz, 1)) * THERMAL_CELL, z = (iz + 0.15 + 0.7 * hash(ix, iz, 2)) * THERMAL_CELL;
  const ground = groundAt(x, z);
  const made = ground > SEA_LEVEL + 1.5 && Math.hypot(x, z) < WORLD_RADIUS + 10
    ? { x, z, ground, radius: 17 + 8 * hash(ix, iz, 3), speed: THERMAL_SPEED * (0.7 + 0.5 * hash(ix, iz, 4)), period: 150 + 90 * hash(ix, iz, 5), phase: hash(ix, iz, 6) }
    : null;
  cells.set(key, made);
  return made;
}

/** How strong a thermal is at time `t`: 0 (gone) to 1. Each is up for a little over half of its cycle. */
export function thermalStrength(th: Thermal, t: number): number {
  const s = Math.sin((t / th.period + th.phase) * Math.PI * 2) + 0.25;
  return s <= 0 ? 0 : Math.min(1, s * 1.6);
}

/** Thermals within `reach` of a place (for drawing them, and for anything that wants to find one). */
export function thermalsNear(x: number, z: number, reach: number): Thermal[] {
  const out: Thermal[] = [];
  const lo = Math.floor((x - reach) / THERMAL_CELL), hi = Math.floor((x + reach) / THERMAL_CELL);
  const lz = Math.floor((z - reach) / THERMAL_CELL), hz = Math.floor((z + reach) / THERMAL_CELL);
  for (let ix = lo; ix <= hi; ix++) for (let iz = lz; iz <= hz; iz++) {
    const th = thermalOf(ix, iz);
    if (th && Math.hypot(th.x - x, th.z - z) <= reach + th.radius) out.push(th);
  }
  return out;
}

const sat = (v: number) => Math.min(1, Math.max(0, v));

/**
 * How the air is moving at a place and time: [x, y, z] in units per second.
 * `warm` are the places heating the air (finished structures), if the caller knows them.
 */
export function airAt(x: number, y: number, z: number, t: number, warm: readonly Warm[] = []): [number, number, number] {
  if (y < SEA_LEVEL) return [0, 0, 0]; // under water
  const ground = groundAt(x, z);
  const surface = Math.max(ground, SEA_LEVEL);
  const above = Math.max(0, y - surface);
  const [wx, wz] = windAt(t);
  // the wind is slowed by the ground
  const shear = 0.35 + 0.65 * sat(above / 12);

  let up = 0;
  // how far inside a rising column this place is (0..1): the air in one comes up from the still ground, and the wind is weak in it
  let column = 0;
  // ridge lift: air following the land rises on the windward side and sinks in the lee
  const e = 4;
  const sx = (Math.max(groundAt(x + e, z), SEA_LEVEL) - Math.max(groundAt(x - e, z), SEA_LEVEL)) / (2 * e);
  const sz = (Math.max(groundAt(x, z + e), SEA_LEVEL) - Math.max(groundAt(x, z - e), SEA_LEVEL)) / (2 * e);
  const climb = wx * sx + wz * sz;
  up += Math.max(-3, Math.min(7, climb > 0 ? climb * 1.25 : climb * 0.6)) * Math.exp(-above / 20);

  // thermals over the land
  const cx = Math.floor(x / THERMAL_CELL), cz = Math.floor(z / THERMAL_CELL);
  for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
    const th = thermalOf(ix, iz);
    if (!th) continue;
    const d = Math.hypot(x - th.x, z - th.z) / th.radius;
    if (d > 2.2) continue;
    const strength = thermalStrength(th, t);
    if (strength <= 0) continue;
    // a broad rising core, and a ring of sinking air around it
    const core = Math.exp(-d * d * d);
    up += th.speed * strength * (core - 0.18 * Math.exp(-((d - 1.6) ** 2) * 4)) * sat((y - th.ground) / 4);
    column = Math.max(column, strength * core);
  }
  // the air over open water is cool and settles
  if (ground < SEA_LEVEL - 0.5) up -= 0.35 * sat(above / 6);

  // warm places
  for (const w of warm) {
    const d = Math.hypot(x - w.x, z - w.z) / (w.radius + 10);
    if (d > 2 || y < w.top - 2) continue;
    const rise = Math.exp(-d * d) * sat((y - w.top + 2) / 4) * sat(1 - (y - w.top) / 60);
    up += WARM_SPEED * rise;
    column = Math.max(column, rise);
  }

  // rising air gives out toward the ceiling, and above it the air sinks
  if (up > 0) up *= sat((AIR_CEILING - y) / 20);
  if (y > AIR_CEILING) up -= Math.min(4, (y - AIR_CEILING) * 0.25);
  const blow = shear * (1 - 0.85 * column);
  return [wx * blow, up, wz * blow];
}
