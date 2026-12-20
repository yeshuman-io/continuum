/**
 * The wayfarer: a player's body in the world.
 *
 * A wayfarer is not one of the beings. It is not born, does not eat and cannot
 * die; it walks, swims and glides through the world under the same physics as
 * everything else, and what it can do to the world it pays for in light, which
 * it gathers by being out in the sun. Beings sense it and respond through a
 * heritable gene (`heed`), so each lineage comes to its own view of it.
 *
 * This file is the shared, pure part: the body's physics (run by the player's
 * client, which reports where the body is), the light it gathers, and the list
 * of acts. What the acts do to the world is in world.ts (`applyActs`).
 */
import { boxDistance, covers, topOf, type Piece, type PieceShape } from './build';
// the same physics the beings live under
import { AIR_DRAG, FALL_SAFE_SPEED, GRAVITY, GROUND_FRICTION, MAX_WALK_SLOPE, SLIDE, submergedFraction, WATER_DRAG, weightAccel } from './physics';
import { groundAt, SEA_LEVEL, slopeAt, WORLD_RADIUS } from './terrain';

// ------------------------------------------------------------------ presence and acts

/** A wayfarer as the world knows it: where it is and whether it is shining. */
export interface Wayfarer {
  id: string;
  x: number; y: number; z: number;
  hue: number;
  shine: boolean;
}

export const ACT_KINDS = ['sow', 'call', 'hush', 'gift', 'raise', 'lay'] as const;
export type ActKind = (typeof ACT_KINDS)[number];
export const asActKind = (s: unknown): ActKind | undefined => (ACT_KINDS.includes(s as ActKind) ? (s as ActKind) : undefined);

/** Something a wayfarer does to the world. Queued by the player, carried out by the next tick. */
export interface Act {
  wayfarer: string;
  kind: ActKind;
  x: number; y: number; z: number;
  /** gift: the being; lay: which of STONE_SHAPES; otherwise unused. */
  target: number;
  hue: number;
}

/** A call or a hush that is still ringing. */
export interface Call {
  x: number; y: number; z: number;
  /** +1 a call (come), -1 a hush (away). */
  sign: number;
  until: number; // tick
}

/** The most light a wayfarer holds. */
export const LIGHT_MAX = 100;
/** What each act costs in light. */
export const ACT_COST: Record<ActKind, number> = { sow: 10, call: 5, hush: 5, gift: 12, raise: 15, lay: 14 };
/** Light a beat of the vanes costs in the air. */
export const FLAP_COST = 4;
/** Light per second spent while shining. */
export const SHINE_COST = 3;
/** The fastest light can ever be gathered, per second: the server allows no more than this. */
export const LIGHT_GAIN_MAX = 9;

/** Sow: this many nutrients, scattered this far around. */
export const SOW_MOTES = 6;
export const SOW_SPREAD = 2.2;
/** A call or hush is felt this far away, by eyes or without, and rings this long (ticks). */
export const CALL_RANGE = 30;
export const CALL_TICKS = 80;
/** Gift: energy given to one being within reach. */
export const GIFT_ENERGY = 15;
export const GIFT_REACH = 6;
/** Raise: energy put toward the next piece of a rising structure within reach. */
export const RAISE_ENERGY = 12;
export const RAISE_REACH = 10;
/** Shine: light-eaters this close gain this much more from the light. */
export const SHINE_RADIUS = 7;
export const SHINE_GAIN = 0.9;
/** The stones a wayfarer can lay: shape and size (width, height, depth). */
export const STONE_SHAPES: { shape: PieceShape; sx: number; sy: number; sz: number }[] = [
  { shape: 'block', sx: 1.4, sy: 0.7, sz: 1.4 },
  { shape: 'column', sx: 0.9, sy: 1.6, sz: 0.9 },
  { shape: 'pyramid', sx: 1.4, sy: 1.1, sz: 1.4 },
  { shape: 'dome', sx: 1.4, sy: 0.8, sz: 1.4 },
];
/** An act may be this far from where the world last heard the wayfarer was. */
export const ACT_REACH = 14;

/**
 * Light gathered per second at a place: nothing in the deep, most in the open
 * air and more the higher you stand. `glow` is 0..1 for how close a finished
 * structure is: they gather light for whoever is near.
 */
export function lightGain(y: number, glow = 0): number {
  const sun = y >= SEA_LEVEL ? 2.5 + Math.min(3, (y - SEA_LEVEL) / 12) : 2.5 * Math.pow(Math.max(0, y) / SEA_LEVEL, 1.5);
  return Math.min(LIGHT_GAIN_MAX, sun + 3 * Math.min(1, Math.max(0, glow)));
}

// ------------------------------------------------------------------ the body

export const WAYFARER_RADIUS = 0.6;
/** Lighter than water: it floats with most of itself under the surface. */
export const WAYFARER_DENSITY = 0.88;
export const WALK_SPEED = 7;
export const SPRINT_SPEED = 12;
export const SWIM_SPEED = 7.5;
export const SWIM_SPRINT_SPEED = 11;
export const JUMP_SPEED = 7.5;
/** Leaving the water with a kick. */
export const BREACH_SPEED = 6.5;
export const FLAP_SPEED = 6.5;
/** Gliding: it sinks this fast and flies forward this fast (about 1 down for 8 along). */
export const GLIDE_SINK = 1.6;
export const GLIDE_SPEED = 13;
/** How quickly a glide picks up speed (per second). */
export const GLIDE_PULL = 1.2;
export const AIR_CONTROL = 7;
/** It steps up onto anything this much higher than its feet. */
export const WAYFARER_STEP = 0.6;
/** Light lost per unit of speed above a safe landing. */
export const HARD_LANDING_LIGHT = 3;

export type Form = 'stride' | 'swim' | 'glide' | 'fall';
export const FORMS: readonly Form[] = ['stride', 'swim', 'glide', 'fall'];

export interface WayfarerBody {
  /** Centre of the body, a sphere of WAYFARER_RADIUS. */
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Which way it faces, about the vertical axis (0 = +z). */
  yaw: number;
  grounded: boolean;
  /** 0..1 of the body under water. */
  submerged: number;
  form: Form;
}

export interface WayfarerInput {
  /** Where the player wants to go in the world's x and z; length 0..1. */
  moveX: number; moveZ: number;
  /** Swim up (+1) or down (-1). */
  rise: number;
  sprint: boolean;
  /** Pressed just now: jump from the ground, kick out of the water, or beat the vanes in the air. */
  jump: boolean;
  /** Held in the air: spread the vanes and glide. */
  glide: boolean;
  /** Whether there is light for a beat of the vanes. */
  canFlap: boolean;
}

export interface WayfarerEvents {
  jumped: boolean;
  flapped: boolean;
  /** Speed it came down at, if it landed this step. */
  landed: number;
  /** Speed it hit the water at, if it did. */
  splashed: number;
  /** It left the water. */
  surfaced: boolean;
}

export function newWayfarerBody(x: number, z: number): WayfarerBody {
  const floor = Math.max(groundAt(x, z), SEA_LEVEL - WAYFARER_RADIUS);
  return { x, y: floor + WAYFARER_RADIUS, z, vx: 0, vy: 0, vz: 0, yaw: Math.atan2(-x, -z), grounded: false, submerged: 0, form: 'fall' };
}

/** A place on a beach to arrive at: the first dry ground out from the middle of the sea, looking along `angle`. */
export function arrivalPoint(angle: number): [number, number] {
  const c = Math.sin(angle), s = Math.cos(angle);
  for (let r = 30; r < WORLD_RADIUS; r += 0.5) {
    if (groundAt(c * r, s * r) > SEA_LEVEL + 0.6) return [c * (r + 1), s * (r + 1)];
  }
  return [c * 110, s * 110];
}

/** The surface under the body: the ground, or the top of a piece it stands over and could step onto. */
function floorUnder(pieces: Iterable<Piece>, x: number, z: number, feet: number): number {
  let floor = groundAt(x, z);
  for (const p of pieces) {
    const top = topOf(p);
    if (top > floor && top <= feet + WAYFARER_STEP && covers(p, x, z, 0.1)) floor = top;
  }
  return floor;
}

const STEP = 1 / 60;

/**
 * Advance the body by `dt` seconds. `pieces` are the building pieces near
 * enough to touch (they are solid). Returns what happened, for sound, light
 * and effects.
 */
export function stepWayfarer(b: WayfarerBody, input: WayfarerInput, pieces: readonly Piece[], dt: number): WayfarerEvents {
  const ev: WayfarerEvents = { jumped: false, flapped: false, landed: 0, splashed: 0, surfaced: false };
  let jump = input.jump;
  for (let left = Math.min(dt, 0.25); left > 1e-6; left -= STEP) {
    substep(b, { ...input, jump }, pieces, Math.min(STEP, left), ev);
    jump = false; // a press counts once
  }
  return ev;
}

function substep(b: WayfarerBody, input: WayfarerInput, pieces: readonly Piece[], dt: number, ev: WayfarerEvents) {
  const R = WAYFARER_RADIUS;
  const want = Math.min(1, Math.hypot(input.moveX, input.moveZ));
  const mx = want > 1e-6 ? input.moveX / Math.hypot(input.moveX, input.moveZ) : 0;
  const mz = want > 1e-6 ? input.moveZ / Math.hypot(input.moveX, input.moveZ) : 0;
  const wasSubmerged = b.submerged;
  const swimming = b.submerged > 0.55;
  let gliding = false;

  // --- what the player asks of it
  if (swimming) {
    b.grounded = false;
    const top = input.sprint ? SWIM_SPRINT_SPEED : SWIM_SPEED;
    const push = top * WATER_DRAG; // so that drag settles it at `top`
    b.vx += mx * want * push * dt;
    b.vz += mz * want * push * dt;
    // swimming up eases off under the surface, so it arrives there instead of bursting through
    // (sprint up from the deep to breach on purpose)
    const rise = Math.max(-1, Math.min(1, input.rise));
    const ease = rise > 0 && !input.sprint ? Math.min(1, Math.max(0, (SEA_LEVEL - R - b.y) / 2.5)) : 1;
    b.vy += rise * ease * push * 0.8 * dt;
    if (input.jump && b.submerged < 0.98) {
      // a kick at the surface throws it clear of the water
      b.vy = Math.max(b.vy, 0) + BREACH_SPEED;
      ev.jumped = true;
    }
  } else if (b.grounded) {
    const top = input.sprint ? SPRINT_SPEED : WALK_SPEED;
    const push = top * GROUND_FRICTION;
    b.vx += mx * want * push * dt;
    b.vz += mz * want * push * dt;
    if (input.jump) {
      b.vy = JUMP_SPEED;
      b.grounded = false;
      ev.jumped = true;
    }
  } else {
    if (input.jump && input.canFlap) {
      b.vy = Math.max(b.vy, 0) + FLAP_SPEED;
      ev.flapped = true;
    }
    if (input.glide && b.vy < 0 && b.submerged === 0) {
      // spread vanes: the air holds it up, the fall becomes a slow sink and speed along the heading
      gliding = true;
      const hx = want > 1e-6 ? mx : Math.sin(b.yaw), hz = want > 1e-6 ? mz : Math.cos(b.yaw);
      const along = b.vx * hx + b.vz * hz;
      // pulls toward a little over GLIDE_SPEED, so that against the air's drag it settles at GLIDE_SPEED
      const gain = (GLIDE_SPEED * (1 + AIR_DRAG / GLIDE_PULL) - along) * (1 - Math.exp(-GLIDE_PULL * dt));
      // the part of its speed that is not along the heading bleeds away, so it banks round
      const sideX = b.vx - along * hx, sideZ = b.vz - along * hz, bleed = Math.exp(-2.5 * dt);
      b.vx = (along + gain) * hx + sideX * bleed;
      b.vz = (along + gain) * hz + sideZ * bleed;
      // the slower it flies the less the vanes carry: it sinks faster until it has speed again
      const sink = GLIDE_SINK * Math.min(4, GLIDE_SPEED / Math.max(along + gain, 1));
      b.vy += (-sink - b.vy) * (1 - Math.exp(-5 * dt));
    } else {
      b.vx += mx * want * AIR_CONTROL * dt;
      b.vz += mz * want * AIR_CONTROL * dt;
    }
  }

  // --- gravity, buoyancy and drag
  if (!b.grounded && !gliding) b.vy += weightAccel(b.submerged, WAYFARER_DENSITY) * dt;
  // breaking the surface takes the bounce out of it, so it settles instead of bobbing for ever
  if (b.submerged > 0 && b.submerged < 1 && Math.abs(b.vy) < 3) b.vy *= Math.exp(-4 * dt);
  const wet = Math.exp(-WATER_DRAG * b.submerged * dt), dry = Math.exp(-AIR_DRAG * (1 - b.submerged) * dt);
  b.vx *= wet * dry; b.vy *= wet * dry; b.vz *= wet * dry;
  if (b.grounded) {
    const grip = Math.exp(-GROUND_FRICTION * dt);
    b.vx *= grip; b.vz *= grip;
  }

  // --- slopes: ground too steep to walk can't be climbed, and it slides down it
  if (b.grounded) {
    const [sx, sz] = slopeAt(b.x, b.z);
    const steep = Math.hypot(sx, sz);
    if (steep > 1e-6) {
      const ux = sx / steep, uz = sz / steep; // uphill
      const up = b.vx * ux + b.vz * uz;
      if (steep > MAX_WALK_SLOPE) {
        if (up > 0) { b.vx -= up * ux; b.vz -= up * uz; }
        const slide = GRAVITY * SLIDE * Math.min(1, steep - MAX_WALK_SLOPE + 0.3);
        b.vx -= ux * slide * dt; b.vz -= uz * slide * dt;
      } else if (up > 0) {
        // walking uphill is slower, the steeper the slower
        const k = 1 - 1 / (1 + 0.6 * steep);
        b.vx -= up * ux * k * GROUND_FRICTION * dt; b.vz -= up * uz * k * GROUND_FRICTION * dt;
      }
    }
  }

  // --- move
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  const far = Math.hypot(b.x, b.z), lim = WORLD_RADIUS - R;
  if (far > lim) {
    const nx = b.x / far, nz = b.z / far;
    b.x = nx * lim; b.z = nz * lim;
    const out = b.vx * nx + b.vz * nz;
    if (out > 0) { b.vx -= out * nx; b.vz -= out * nz; }
  }

  // --- the ground, and structures it can stand on
  const floor = floorUnder(pieces, b.x, b.z, b.y - R);
  const feet = b.y - R;
  if (b.grounded) {
    // stay on the ground down a slope or a step; walk off anything bigger and it falls
    const follow = 0.3 + Math.hypot(b.vx, b.vz) * dt * 1.5;
    if (feet - floor <= follow) { b.y = floor + R; b.vy = 0; } else b.grounded = false;
  } else if (feet <= floor) {
    b.y = floor + R;
    const under = submergedFraction(b.y, R) > 0.55;
    if (b.vy < 0) {
      if (!under) {
        ev.landed = Math.max(ev.landed, -b.vy);
        b.grounded = true;
      }
      b.vy = 0;
    }
  }

  // --- structures are solid
  for (const p of pieces) {
    const { dist, normal } = boxDistance(p, b.x, b.y, b.z);
    if (dist >= R) continue;
    // standing on it is handled above; this is for walls and overhangs
    if (normal[1] > 0.7 && b.grounded) continue;
    const push = R - dist;
    b.x += normal[0] * push; b.y += normal[1] * push; b.z += normal[2] * push;
    const vn = b.vx * normal[0] + b.vy * normal[1] + b.vz * normal[2];
    if (vn < 0) { b.vx -= vn * normal[0]; b.vy -= vn * normal[1]; b.vz -= vn * normal[2]; }
  }

  // --- where that leaves it
  b.submerged = submergedFraction(b.y, R);
  if (wasSubmerged < 0.3 && b.submerged >= 0.3) ev.splashed = Math.max(ev.splashed, Math.hypot(b.vx, b.vy, b.vz));
  if (wasSubmerged >= 0.3 && b.submerged < 0.3 && b.vy > 0) ev.surfaced = true;
  if (b.submerged > 0.55) b.grounded = false;
  b.form = b.submerged > 0.55 ? 'swim' : b.grounded ? 'stride' : gliding ? 'glide' : 'fall';

  // --- face the way it is going (or wants to go)
  const speed = Math.hypot(b.vx, b.vz);
  const tx = want > 0.05 ? mx : speed > 1.5 ? b.vx / speed : 0, tz = want > 0.05 ? mz : speed > 1.5 ? b.vz / speed : 0;
  if (tx || tz) {
    let d = Math.atan2(tx, tz) - b.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    b.yaw += d * (1 - Math.exp(-(b.form === 'glide' ? 4 : 12) * dt));
  }
}

/** Light a landing at this speed knocks out of a wayfarer: none if it was gentle. */
export const landingCost = (speed: number) => Math.max(0, speed - FALL_SAFE_SPEED) * HARD_LANDING_LIGHT;
