/**
 * The land. The old dish is now a sea (the Cradle) in the middle of a far wider
 * world: a shelf rising to beaches and bays, rolling lowlands with lakes, and a
 * ring of ridged mountains at the edge.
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
/** Beings can't go further than this from the centre. The mountains carry on beyond it. */
export const WORLD_RADIUS = 300;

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

/** Height of the ground at (x, z). */
export function groundAt(x: number, z: number): number {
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
