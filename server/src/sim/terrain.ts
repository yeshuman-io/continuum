/**
 * The land. The old dish is now a sea (the Cradle) in the middle of a continent:
 * a shelf rising to beaches and bays, rolling lowlands with lakes, and then the
 * wilds, where winding mountain ranges, inland seas, a desert of mesas and
 * canyons and a volcano fill the land out to a ragged coast. Beyond the coast
 * is the open ocean, with islands.
 *
 * The ground is a continuous surface given by a formula: any (x, z) has an
 * exact height, with no grid, no voxels and nothing stored. The simulation and
 * the renderer both call `groundAt`, so what you see is what beings walk on.
 * Later, terrain that beings reshape can be layered on as a list of edits
 * applied on top of this function.
 *
 * Heights use the dish's old frame: the deep seabed is y = 0 and the water
 * surface is y = SEA_LEVEL, so everything that lived in the dish is still
 * where it was.
 */

/** Height of the water surface. Ground below this is under water. */
export const SEA_LEVEL = 14;
/** Beings can't go further than this from the centre. The ocean and its islands carry on beyond it. */
export const WORLD_RADIUS = 520;
/** Inside this the ground is the heartland alone, exactly as it was before the wilds were added. */
export const HEARTLAND_RADIUS = 150;
/** Beyond this the ground is the wilds alone. Between the two they blend. */
const WILDS_RADIUS = 215;
/** Where the volcano stands. */
export const VOLCANO: readonly [number, number] = [-262, 268];

function hash(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in -1..1. */
function noise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed), c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

const smoothstep = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** The Cradle and the land around it: the middle of the world. */
function heartland(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // the coast wanders in and out, so there are bays, headlands and islands
  const rr = r + 20 * noise(x / 100 + 3.1, z / 100 - 7.7, 1) + 6 * noise(x / 30, z / 30, 2) + 2 * noise(x / 11, z / 11, 10);
  // the Cradle: flat in the middle (the old dish floor), then a long shelf rising to the beach
  let h = smoothstep(70, 104, rr) * (SEA_LEVEL + 1.2);
  // dunes and ripples on the seabed away from the middle
  h += smoothstep(66, 80, rr) * (1 - smoothstep(92, 104, rr)) * (1.2 + 1.2 * noise(x / 16, z / 16, 3) + 0.5 * noise(x / 6, z / 6, 11));
  // lowlands: wide rolling ground, dipping below the waterline here and there (lakes)
  const land = smoothstep(98, 125, rr);
  h += land * (0.8 + 7 * noise(x / 60, z / 60, 4) + 3 * noise(x / 24, z / 24, 12) + 1.2 * noise(x / 9, z / 9, 5));
  // foothills between the lowlands and the mountains
  h += smoothstep(150, 205, rr) * (6 + 6 * noise(x / 40, z / 40, 13));
  // mountains: great ridges that grow toward the edge, with passes between them
  const range = smoothstep(185, 292, rr) * (0.55 + 0.45 * noise(x / 110 - 2.3, z / 110 + 5.9, 6));
  const ridge = 1 - Math.abs(noise(x / 72, z / 72, 7));
  h += range * (24 + 72 * ridge * ridge + 9 * noise(x / 26, z / 26, 8) + 2 * noise(x / 8, z / 8, 9));
  return h;
}

/** What kind of country a place is, each 0..1. The renderer colours the land by it. */
export interface Region {
  /** Desert: bare, banded rock and sand. */
  dry: number;
  /** The volcano's dark slopes. */
  fire: number;
}

interface Wilds extends Region { h: number }
const wild: Wilds = { h: 0, dry: 0, fire: 0 };

/** The outer land and the ocean around it. Writes into `wild` (one shared record, so nothing is allocated). */
function wilds(x: number, z: number): Wilds {
  const r = Math.hypot(x, z);
  // everything large is laid out on bent coordinates, so nothing runs in straight lines or rings
  const wx = x + 46 * noise(x / 170 + 11.3, z / 170 - 4.2, 20), wz = z + 46 * noise(x / 170 - 8.6, z / 170 + 2.9, 21);

  // the volcano's country
  const vd = Math.hypot(x - VOLCANO[0], z - VOLCANO[1]);
  const fire = 1 - smoothstep(70, 125, vd + 14 * noise(x / 30, z / 30, 37));
  // the desert: a few broad dry regions
  const dry = smoothstep(0.2, 0.44, noise(wx / 260 + 5.1, wz / 260 - 3.3, 32)) * (1 - fire);

  // green lowlands, the same rolling ground as the heartland's; dunes instead where it is dry
  const green = SEA_LEVEL + 2 + 7 * noise(x / 60, z / 60, 4) + 3 * noise(x / 24, z / 24, 12) + 1.2 * noise(x / 9, z / 9, 5);
  const dune = 1 - Math.abs(noise(wx / 17, wz / 9, 38));
  const sand = SEA_LEVEL + 4.5 + 3 * noise(x / 90, z / 90, 39) + 2.6 * dune * dune;
  let h = green + (sand - green) * dry;

  // inland seas: wide basins that fill with water
  const basin = smoothstep(0.34, 0.62, noise(wx / 210 - 9.4, wz / 210 + 4.7, 35)) * (1 - dry) * (1 - fire);
  h -= basin * (20 + 5 * noise(x / 40, z / 40, 40));

  // mesas: flat-topped tables in two steps with cliffs between, cut by canyons
  if (dry > 0) {
    const m = noise(wx / 58, wz / 58, 33) + 0.12 * noise(x / 13, z / 13, 41);
    const table = smoothstep(-0.05, 0.09, m) * 15 + smoothstep(0.26, 0.4, m) * 13;
    const canyon = 1 - smoothstep(0.015, 0.11, Math.abs(noise(wx / 125 + 2.2, wz / 125 - 6.1, 34)));
    h += dry * table * (1 - canyon);
    h -= dry * canyon * (h - SEA_LEVEL - 0.8) * 0.9;
  }

  // mountains: ranges that wind across the land, with foothills at their feet and passes through them
  const line = Math.abs(noise(wx / 200 + 1.7, wz / 200 - 5.3, 30));
  const range = (1 - smoothstep(0.04, 0.34, line)) * (0.5 + 0.5 * smoothstep(-0.5, 0.2, noise(x / 95, z / 95, 6))) * (1 - 0.8 * dry) * (1 - fire);
  h += (1 - smoothstep(0.12, 0.5, line)) * (1 - dry) * (1 - fire) * (5 + 5 * noise(x / 40, z / 40, 13));
  if (range > 0) {
    const ridge = 1 - Math.abs(noise(wx / 76, wz / 76, 7));
    h += range * (22 + 112 * ridge * ridge * ridge + 11 * noise(x / 26, z / 26, 8) + 2.5 * noise(x / 8, z / 8, 9));
  }

  // the volcano: a cone with a crater, standing on its own dark plain
  if (fire > 0) {
    h += (SEA_LEVEL + 3 + 1.5 * noise(x / 12, z / 12, 42) - h) * fire * 0.85;
    const cone = Math.max(0, 1 - vd / 105);
    const capped = Math.min(cone, 0.74); // the top is blown off
    h += 118 * capped * capped * (1 + 0.1 * noise(x / 14, z / 14, 43)) - 24 * (1 - smoothstep(8, 26, vd));
  }

  // the coast wanders in and out; past it the ground drops to the ocean floor
  const edge = 446 + 50 * noise(x / 150 - 3.7, z / 150 + 9.1, 22) + 17 * noise(x / 46, z / 46, 23) + 4 * noise(x / 14, z / 14, 24);
  const land = 1 - smoothstep(edge - 44, edge + 16, r);
  let floor = -26 + 6 * noise(x / 70, z / 70, 25);
  // islands stand in the ocean
  const isle = smoothstep(0.12, 0.85, noise(x / 52 + 4.4, z / 52 - 1.8, 36) + 0.12 * noise(x / 17, z / 17, 27)) * smoothstep(edge - 10, edge + 40, r);
  floor += isle * isle * (58 + 12 * noise(x / 15, z / 15, 26));
  wild.h = floor + (Math.max(h, floor) - floor) * land;
  wild.dry = dry * land;
  wild.fire = fire;
  return wild;
}

/** Height of the ground at (x, z). */
export function groundAt(x: number, z: number): number {
  const r2 = x * x + z * z;
  if (r2 <= HEARTLAND_RADIUS * HEARTLAND_RADIUS) return heartland(x, z);
  if (r2 >= WILDS_RADIUS * WILDS_RADIUS) return wilds(x, z).h;
  const t = smoothstep(HEARTLAND_RADIUS, WILDS_RADIUS, Math.sqrt(r2));
  return heartland(x, z) * (1 - t) + wilds(x, z).h * t;
}

/** The ground's height and its kind of country in one go (for drawing the land). */
export function surveyAt(x: number, z: number, out: Region & { h: number }): Region & { h: number } {
  const t = smoothstep(HEARTLAND_RADIUS, WILDS_RADIUS, Math.hypot(x, z));
  if (t <= 0) { out.h = heartland(x, z); out.dry = out.fire = 0; return out; }
  const w = wilds(x, z);
  out.h = t >= 1 ? w.h : heartland(x, z) * (1 - t) + w.h * t;
  out.dry = w.dry * t;
  out.fire = w.fire * t;
  return out;
}

/** What kind of country (x, z) is. */
export function regionAt(x: number, z: number, out: Region = { dry: 0, fire: 0 }): Region {
  const t = smoothstep(HEARTLAND_RADIUS, WILDS_RADIUS, Math.hypot(x, z));
  if (t <= 0) { out.dry = out.fire = 0; return out; }
  const w = wilds(x, z);
  out.dry = w.dry * t;
  out.fire = w.fire * t;
  return out;
}

/** Depth of water over the ground at (x, z); 0 or less on land. */
export const waterDepth = (x: number, z: number) => SEA_LEVEL - groundAt(x, z);

/**
 * Which way is uphill at (x, z), and how steep: the ground's slope along x and
 * z (rise over run). On the seabed this points toward the shore.
 */
export function slopeAt(x: number, z: number): [number, number] {
  const e = 0.6;
  return [(groundAt(x + e, z) - groundAt(x - e, z)) / (2 * e), (groundAt(x, z + e) - groundAt(x, z - e)) / (2 * e)];
}
