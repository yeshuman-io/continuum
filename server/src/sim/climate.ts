/**
 * The world's weather, in the widest sense: the sun, the seasons, the vents on
 * the seabed and how rich the water is. Everything here is a pure function of
 * the tick (and of a place), so nothing is stored: the server, the offline
 * client and the renderer all ask the same questions and get the same answers.
 *
 * Why it exists: under an endless noon with three undying vents there was one
 * best way to live, and the whole sea converged on it. A world that differs
 * from place to place and from hour to hour has more than one answer.
 *
 *  - Day and night: light organs earn nothing in the dark, so a body needs
 *    reserves, or another way to eat.
 *  - Seasons: the north and south take turns at long days and long nights, and
 *    the cold comes down the hills in winter.
 *  - Vents live and die: each one wells up for a while, goes quiet, and opens
 *    again somewhere else. A few are seeps in the lakes. Life began at a vent,
 *    and it can begin again: a vent that opens far from anything living may
 *    spark new cells, unrelated to everything else alive.
 *  - Rich and poor water: light organs work best in the mineral plume above a
 *    living vent and in the shallows; the open sea is thin.
 *  - Light is finite: neighbours share it (those of one colour most of all),
 *    and all the light-eaters together can take no more than the vents'
 *    minerals (in the water) or the rain (on land) allow. So the light can
 *    never fill the world with one kind of body: there is always room for
 *    something that lives another way.
 */
import { groundAt, SEA_LEVEL, WORLD_RADIUS } from './terrain';

/** The dials. All tunable; `calm()` sets them to the old unchanging world. */
export const climate = {
  /** Length of a day in ticks. 0 = endless noon. */
  dayTicks: 1200,
  /** Days in a year. */
  yearDays: 16,
  /** How far the seasons swing at the far north and south (0 = no seasons). */
  tilt: 0.45,
  /** Vents on the sea floor. The first stays near the middle of the sea. */
  seaVents: 5,
  /** Seeps in lakes (if the land has any). */
  lakeSeeps: 3,
  /** How long a vent lives and rests, in ticks, give or take a quarter. 0 = the three old vents that never die. */
  ventCycle: 9000,
  /** The share of each cycle a vent lies dormant. */
  ventRest: 0.25,
  /** How far a living vent's mineral plume reaches. */
  plumeRadius: 18,
  /** What a light organ earns in open water, away from any plume (1 = as in a plume). */
  openSea: 0.25,
  /** What the shallows add. */
  shelf: 0.25,
  /** Light-eaters in water share light with each neighbour within `shareRange`: each takes this share again. 0 = no sharing. */
  shareWater: 0.3,
  shareRange: 3.5,
  /** A neighbour of another colour drinks different light: it counts for this much of a kin neighbour (1 = colour makes no difference). */
  otherColour: 0.4,
  /** How much the dry land's drying grows with height above the sea (0 = the same everywhere). */
  dryWithHeight: 1,
  /**
   * Light alone grows nothing: light organs also need the minerals the vents give out.
   * Each living vent supplies enough for this much light-eating (energy a second) across
   * all the water. The richest water is served first, so the open sea gets what the
   * plumes leave. 0 = no limit.
   */
  seaMinerals: 214,
  /**
   * The same for the land, where the rain brings it: energy a second for all the land's
   * light-eaters together. The wet lowlands by the water are served first. 0 = no limit.
   * (Kept below what would fill the land with plants: every place a plant holds is one no animal is born into. See
   * docs/world/BALANCE.md, "Grazing".)
   */
  rain: 450,
  /**
   * The same for the air: how much light-eating the open sky supports, in energy a second. Whoever hangs highest
   * is served first. 0: the sky is without limit, as it was until December 27, 2026, when half of all life hung in it.
   */
  sky: 250,
  /** What a kind pays for being common (see blight.ts): this many times its upkeep more, for each whole share of life it is... */
  blight: 2.5,
  /** ...past this share, which costs nothing. */
  blightFree: 0.08,
  /**
   * How much of a mouthful a body with no mouth takes in through its skin; the rest is lost. A mouth of any size worth the
   * name gets all of it and half as much again, so a grazer grows a face. 0: as before, when food was the same to all.
   */
  soak: 0.65,
  /**
   * Grazing: energy a second that a whole mouth bites off a rooted or drifting light-eater it is too small to kill. The leaf
   * loses it and lives if it can grow it back; armour keeps most of it. 0 = never: a plant is eaten whole or not at all.
   */
  graze: 6,
  /** 1: what a body is covered in bears on drying, cold and drag (see skin.ts). 0: skin is only looks. */
  hides: 1,
  /**
   * How much life the world holds: beings in the water, and on land on top of that. Together
   * they are what one tick of the server can carry (docs/world/CLIMATE.md, "How many").
   * What feeds them (`foodRate`, `foodMax`, `ventFood`, `seaMinerals`, `rain`) is scaled to match.
   */
  seaBeings: 860,
  landBeings: 640,
  /** Nutrients welling up from all the living vents together, a second. */
  foodRate: 65,
  /** The most nutrients that lie uneaten at once; past it the oldest dissolve. */
  foodMax: 1200,
  /** A vent stops welling up while this many uneaten nutrients lie around it. */
  ventFood: 188,
  /** A finished structure stops catching nutrients while this many lie uneaten around it, for each of its pieces. 0 = no limit. */
  monumentFood: 2,
  /** How much slower a body burns in the dark (upkeep at midnight, compared with noon). 1 = no rest. */
  nightRest: 0.5,
  /** Even the last-served place gets this share of what it could take: thin light, but never quite none. */
  leastShare: 0.04,
  /** How far off a body can smell a living vent, in plume radii (0 = it can't). */
  ventSmell: 4,
  /** When a vent opens with nothing living near it, this many simple cells arise there, unrelated to anything alive. 0 = never. */
  genesis: 8,
  /** The same on land: where a shower has fed the ground and nothing that walks comes to it, this many small crawlers arise there. 0 = never. */
  landfall: 4,
  /** And where plants stand thick, on land or in the water, with no animal among them, this many small grazers arise there. 0 = never. */
  grazers: 4,
  /** Blooms: patches of open water that turn rich for a while, then fade and appear somewhere else. How many there are. 0 = none. */
  blooms: 8,
  /** Showers: patches of low ground where rain has fallen and the ground fruits for a while. How many there are. 0 = none. */
  showers: 12,
  /** How long a bloom or a shower lasts and rests, in ticks, give or take a quarter. */
  bloomCycle: 4200,
  /** How wide one is. */
  bloomRadius: 9,
  /** Nutrients that appear in each one at full strength, a second. */
  bloomFood: 6,
  /** Each holds only so much uneaten food: one that nobody finds stops filling. */
  bloomHold: 40,
  /** How far off a body can smell one (a body in the water smells blooms, one ashore smells rain). 0 = it can't. */
  bloomSmell: 48,
  /** How far from the middle of the world they appear. Showers fall on the lowlands around the sea, out to this far. */
  bloomReach: 190,
  /** A dead body leaves this share of the energy it still held, on top of what its flesh is worth. */
  carcass: 0.5,
  /**
   * Room: a young one that comes to rest among this many others (within `roomRange` of it, of its own
   * realm, its parent's raft not counted) has an even chance of taking; in a thicker crowd it is shaded
   * out or eaten before it takes, in open ground it nearly always takes. 0 = a crowd makes no difference.
   */
  room: 6,
  /** How far around where a young one comes to rest its neighbours are counted. */
  roomRange: 8,
  /**
   * Carried young: how far, on average, a young one cast off by its parent (the `cast` gene) travels,
   * downwind on land and with the current in the water. Most go less far, a few much further. 0 = none are carried.
   */
  carry: 30,
  /** What the journey costs: a carried young arrives with this share of its energy gone, and one that comes down where it cannot live is lost at this cost to its parent. */
  carryCost: 0.25,
  /** When the sea is nearly empty, new cells arise anywhere in it (1), or the sea is left empty (0: the bench's trial tanks, which must hold only their cast). */
  respawn: 1,
};

export type Climate = typeof climate;
const defaults: Climate = { ...climate };

/** The old world: endless noon, three undying vents, water that is equally rich everywhere, light that is never shared in the sea. */
export const CALM: Partial<Climate> = { dayTicks: 0, tilt: 0, ventCycle: 0, openSea: 1, shelf: 0, shareWater: 0, otherColour: 1, dryWithHeight: 0, seaMinerals: 0, rain: 0, nightRest: 1, leastShare: 1, ventSmell: 0, genesis: 0, blooms: 0, showers: 0, carcass: 0, monumentFood: 0, room: 0, carry: 0, sky: 0, blight: 0, hides: 0, soak: 0, landfall: 0, graze: 0, grazers: 0 };

export function setClimate(patch: Partial<Climate>): void {
  Object.assign(climate, patch);
  siteCache.clear();
  bloomCache.clear();
}
export function resetClimate(): void {
  setClimate(defaults);
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const smoothstep = (lo: number, hi: number, x: number) => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------ the sun

export interface Sun {
  /** How much light reaches the world here and now: 0 at night, about 1 through the day, a little more at a summer noon. */
  light: number;
  /** -1 at midnight, 1 at noon (shifted by the season): where the sun stands. */
  height: number;
  /** 0..1 through the day: 0 midnight, 0.25 dawn, 0.5 noon, 0.75 dusk. */
  day: number;
  /** 0..1 through the year. */
  year: number;
  /** Positive in summer, negative in winter, at this latitude. */
  season: number;
}

export const NOON: Sun = { light: 1, height: 1, day: 0.5, year: 0, season: 0 };

/**
 * North is -z (the far side of the sea as the world first appears on screen) and east is +x.
 * Latitude runs -1 (far south) to 1 (far north) and reaches its ends half way to the world's
 * edge, so the seasons are felt where life is.
 */
export const latitude = (z: number) => clamp(-z / (WORLD_RADIUS * 0.5), -1, 1);

/** Where a place is, in words: "the north-east", or "the middle" near the centre. */
export function compass(x: number, z: number): string {
  if (Math.hypot(x, z) < 14) return 'the middle';
  const names = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  return `the ${names[((Math.round(Math.atan2(z, x) / (Math.PI / 4)) % 8) + 8) % 8]}`;
}

export function sunAt(tick: number, z = 0): Sun {
  const { dayTicks, yearDays, tilt } = climate;
  if (!dayTicks) return NOON;
  const day = (tick % dayTicks) / dayTicks;
  const year = (tick / (dayTicks * yearDays)) % 1;
  const season = Math.sin(2 * Math.PI * year) * latitude(z) * tilt;
  const height = -Math.cos(2 * Math.PI * day) + season;
  // dusk and dawn are gradual; noon is a little brighter than the long afternoon either side
  const light = smoothstep(-0.2, 0.3, height) * (0.9 + 0.25 * clamp(height, 0, 1));
  return { light, height, day, year, season };
}

/** A quarter of the way through the year it is midsummer in the north; at three quarters, midwinter. */
export const yearTicks = () => climate.dayTicks * climate.yearDays;

/** The name of the season at this latitude, for people. */
export function seasonName(tick: number, z: number): 'spring' | 'summer' | 'autumn' | 'winter' {
  const { dayTicks, yearDays } = climate;
  if (!dayTicks) return 'summer';
  const year = (tick / (dayTicks * yearDays)) % 1;
  const q = Math.floor(((year + 0.125) % 1) * 4); // 0 spring, 1 summer, 2 autumn, 3 winter in the north
  const north = (['spring', 'summer', 'autumn', 'winter'] as const)[q];
  if (z <= 0) return north;
  return ({ spring: 'autumn', summer: 'winter', autumn: 'spring', winter: 'summer' } as const)[north];
}

/**
 * The cold starts this far above the sea. It comes down the hills in winter
 * and a little at night, and retreats up them in summer.
 */
export function snowLine(sun: Sun): number {
  return SEA_LEVEL + 6 + 14 * sun.season - 3 * (1 - Math.min(1, sun.light));
}

/** How fast the land dries a body at this height, compared with the old flat rate: gentle by the water, harsh up high, and eased at night. */
export function dryness(heightAboveSea: number, sun: Sun): number {
  const { dryWithHeight, dayTicks } = climate;
  const high = dryWithHeight ? 0.7 + dryWithHeight * clamp(heightAboveSea / 15, 0, 1.3) : 1;
  return high * (dayTicks ? 0.5 + 0.6 * Math.min(1, sun.light) : 1);
}

// ------------------------------------------------------------ the vents

export interface Vent {
  slot: number;
  x: number;
  z: number;
  /** 0 = dormant, 1 = in full flow. It swells when it opens and fades before it dies. */
  vigour: number;
  /** A seep in a lake, not on the sea floor. */
  lake: boolean;
  /** Which life of this vent this is (it moves each time it reopens). */
  cycle: number;
}

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

let reach = 0;
let reachFor = -1;
/** How far the deep sea runs from the middle of the world (measured once from the ground itself). */
export function seaReach(): number {
  if (reachFor === WORLD_RADIUS && reach) return reach;
  let r = 16;
  for (; r < WORLD_RADIUS * 0.9; r += 4) {
    let deep = 0;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      if (SEA_LEVEL - groundAt(Math.cos(a) * (r + 4), Math.sin(a) * (r + 4)) >= 7) deep++;
    }
    if (deep < 11) break;
  }
  reach = r;
  reachFor = WORLD_RADIUS;
  return reach;
}

const siteCache = new Map<string, [number, number, boolean]>();

/** Where a vent sits during one of its lives. The same every time it is asked. */
function ventSite(slot: number, cycle: number, seed: number, lake: boolean): [number, number, boolean] {
  const key = `${seed}:${slot}:${cycle}:${lake ? 1 : 0}`;
  const hit = siteCache.get(key);
  if (hit === undefined && siteCache.size > 4096) siteCache.clear(); // (the cycles count up for ever: keep only the recent ones)
  if (hit) return hit;
  const sea = seaReach();
  let out: [number, number, boolean] | undefined;
  if (lake) {
    for (let i = 0; i < 120 && !out; i++) {
      const a = hash(slot * 131 + i, cycle, seed + 11) * Math.PI * 2;
      const r = sea + 8 + hash(slot * 131 + i, cycle, seed + 12) * (WORLD_RADIUS * 0.8 - sea - 8);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (SEA_LEVEL - groundAt(x, z) < 1.5) continue;
      // a lake, not an arm of the sea: there is dry land between it and the middle
      let cut = false;
      for (let k = 1; k < 10 && !cut; k++) if (groundAt((x * k) / 10, (z * k) / 10) > SEA_LEVEL + 0.4) cut = true;
      if (cut) out = [x, z, true];
    }
  }
  // the first sea vent keeps to the old heart of the sea; the others open anywhere on the deep floor
  const within = slot === 0 ? Math.min(26, sea) : sea;
  for (let i = 0; i < 60 && !out; i++) {
    const a = hash(slot * 131 + i, cycle, seed + 1) * Math.PI * 2;
    const r = Math.sqrt(hash(slot * 131 + i, cycle, seed + 2)) * within;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (SEA_LEVEL - groundAt(x, z) >= 7) out = [x, z, false];
  }
  out ??= [0, 0, false];
  if (siteCache.size > 256) siteCache.clear();
  siteCache.set(key, out);
  return out;
}

/** The three vents of the old world, circling slowly and never tiring. */
export function oldVents(phase: number): Vent[] {
  const out: Vent[] = [];
  for (let i = 0; i < 3; i++) {
    const a = phase * (i % 2 ? -1 : 1) + (i * 2 * Math.PI) / 3;
    const r = 36 * (0.35 + (0.2 * i) / 3);
    out.push({ slot: i, x: Math.cos(a) * r, z: Math.sin(a) * r, vigour: 1, lake: false, cycle: 0 });
  }
  return out;
}

/**
 * Every vent in the world at this tick: where it is and how strongly it flows.
 * `seed` tells one world's vents from another's (the world's `ventPhase`, which
 * no longer changes once the world exists).
 */
export function ventsAt(tick: number, seed = 0): Vent[] {
  const { seaVents, lakeSeeps, ventCycle, ventRest } = climate;
  if (!ventCycle) return oldVents(seed + tick * 0.0015);
  const s = Math.floor(seed * 100);
  const out: Vent[] = [];
  for (let slot = 0; slot < seaVents + lakeSeeps; slot++) {
    const period = Math.round(ventCycle * (0.75 + 0.5 * hash(slot, 7, s)));
    const t = tick + Math.floor(hash(slot, 8, s) * period);
    const cycle = Math.floor(t / period);
    const phase = (t % period) / period;
    const alive = 1 - ventRest;
    const vigour = clamp(Math.min(phase / 0.08, (alive - phase) / 0.08), 0, 1);
    const [x, z, lake] = ventSite(slot, cycle, s, slot >= seaVents);
    out.push({ slot, x, z, vigour, lake, cycle });
  }
  return out;
}

// ------------------------------------------------------------ blooms and showers

/**
 * A find: a patch that is rich for a while and then is somewhere else. In the
 * water it is a bloom (nutrients, and richer water for light organs); on land
 * it is a shower (the ground fruits, and is wet for light organs). Like the
 * vents they are worked out from the tick alone, so nothing is stored. Unlike
 * the vents they open anywhere, so most of them are far from where anything
 * lives: whoever is out roaming finds them, and whoever stayed home never knows.
 */
export interface Bloom {
  slot: number;
  x: number;
  z: number;
  /** 0 = gone, 1 = at its height. */
  vigour: number;
  /** A shower on the land, not a bloom in the water. */
  land: boolean;
  /** Which appearance of this one this is (it moves each time). */
  cycle: number;
}

/** What a bloom adds to the water, beside a vent's plume (1): at its heart it is as rich, and nobody is sharing it yet. */
export const BLOOM_RICH = 1;
/** The share of each cycle a bloom or shower is away. */
export const BLOOM_REST = 0.3;

const bloomCache = new Map<string, [number, number] | null>();

/** Where a bloom or a shower falls during one of its appearances, or null if it found no place that time. */
function bloomSite(slot: number, cycle: number, seed: number, land: boolean): [number, number] | null {
  const key = `${seed}:${slot}:${cycle}:${land ? 1 : 0}:${climate.bloomReach}`;
  const hit = bloomCache.get(key);
  if (hit === undefined && bloomCache.size > 4096) bloomCache.clear(); // (the cycles count up for ever: keep only the recent ones)
  if (hit !== undefined) return hit;
  let out: [number, number] | null = null;
  const reach = Math.min(climate.bloomReach, WORLD_RADIUS - 4);
  for (let i = 0; i < 40 && !out; i++) {
    const a = hash(slot * 197 + i, cycle, seed + 21) * Math.PI * 2;
    const u = hash(slot * 197 + i, cycle, seed + 22);
    // blooms open anywhere in the water; the rain comes in off the sea and falls on the land around it
    const coast = Math.min(seaReach(), reach * 0.6);
    const r = land ? coast + u * (reach - coast) : Math.sqrt(u) * reach;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const above = groundAt(x, z) - SEA_LEVEL;
    // a bloom wants water a body can swim in; a shower counts where it falls on low, fairly level ground
    if (land ? above > 0.5 && above < 14 && Math.abs(groundAt(x + 3, z) - groundAt(x - 3, z)) < 3 && Math.abs(groundAt(x, z + 3) - groundAt(x, z - 3)) < 3 : above < -3) out = [x, z];
  }
  if (bloomCache.size > 512) bloomCache.clear();
  bloomCache.set(key, out);
  return out;
}

/** Every bloom and shower in the world at this tick. `seed` is the world's own, as for the vents. */
export function bloomsAt(tick: number, seed = 0): Bloom[] {
  const { blooms, showers, bloomCycle } = climate;
  const out: Bloom[] = [];
  if (!bloomCycle) return out;
  const s = Math.floor(seed * 100);
  for (let slot = 0; slot < blooms + showers; slot++) {
    const land = slot >= blooms;
    const period = Math.round(bloomCycle * (0.75 + 0.5 * hash(slot, 17, s)));
    const t = tick + Math.floor(hash(slot, 18, s) * period);
    const cycle = Math.floor(t / period);
    const phase = (t % period) / period;
    const alive = 1 - BLOOM_REST;
    const site = bloomSite(slot, cycle, s, land);
    const vigour = site ? clamp(Math.min(phase / 0.1, (alive - phase) / 0.1), 0, 1) : 0;
    out.push({ slot, x: site ? site[0] : 0, z: site ? site[1] : 0, vigour, land, cycle });
  }
  return out;
}

/** How strongly a bloom (or, with `land`, a shower) is felt at (x, z): 0 outside all of them, up to 1 at the heart of one. */
export function bloomAt(x: number, z: number, blooms: Bloom[], land: boolean): number {
  const r2 = climate.bloomRadius * climate.bloomRadius;
  let most = 0;
  for (const b of blooms) {
    if (b.land !== land || b.vigour <= 0) continue;
    const d2 = ((x - b.x) * (x - b.x) + (z - b.z) * (z - b.z)) / r2;
    if (d2 < 1) most = Math.max(most, b.vigour * (1 - d2 * d2));
  }
  return most;
}

/**
 * How well a light organ works in the water at (x, z): best in the plume over a
 * living vent, good in the shallows, thin in the open sea.
 */
export function richness(x: number, z: number, vents: Vent[], blooms?: Bloom[]): number {
  const { openSea, shelf, plumeRadius } = climate;
  if (openSea >= 1) return 1;
  let rich = openSea;
  for (const v of vents) {
    if (v.vigour <= 0) continue;
    const d2 = ((x - v.x) * (x - v.x) + (z - v.z) * (z - v.z)) / (plumeRadius * plumeRadius);
    if (d2 < 1) rich += (1 - openSea) * v.vigour * (1 - d2) * (1 - d2);
  }
  // a bloom is rich water too
  if (blooms) rich += (1 - openSea) * BLOOM_RICH * bloomAt(x, z, blooms, false);
  if (shelf) rich += shelf * (1 - smoothstep(3, 8, SEA_LEVEL - groundAt(x, z)));
  return Math.min(1.1, rich);
}

/**
 * How wet the land is for a light organ, 0..1: the low ground by the water drinks first, the heights last.
 * `rain` is how hard a shower is falling here (0..1): rained-on ground is as wet as the shore.
 */
export function moisture(heightAboveSea: number, rain = 0): number {
  const dry = 0.8 * smoothstep(2, 24, heightAboveSea);
  return 1 - dry * (1 - rain);
}

/**
 * Sharing out a supply that can't cover everyone: those in the best places are served
 * first. `wanted` is how much was asked for in each of `BANDS` bands of place (0 = the
 * poorest, the last = the richest). Returns, for each band, the fraction it gets.
 */
export const BANDS = 10;
export const bandOf = (quality: number) => Math.min(BANDS - 1, Math.max(0, Math.floor(quality * BANDS)));
export function shareOut(supply: number, wanted: number[] | undefined): number[] {
  const out = new Array<number>(BANDS).fill(1);
  if (!wanted || !isFinite(supply)) return out;
  let left = supply;
  for (let b = BANDS - 1; b >= 0; b--) {
    const want = wanted[b] ?? 0;
    if (want <= left) { left -= want; continue; }
    out[b] = want > 0 ? Math.max(climate.leastShare, Math.max(0, left) / want) : 1;
    left = 0;
  }
  return out;
}

/** How fast a body burns here and now, compared with noon: everything slows in the dark. */
export const pace = (sun: Sun) => (climate.dayTicks ? climate.nightRest + (1 - climate.nightRest) * Math.min(1, sun.light) : 1);

/** How much light-eating the water can support right now, in energy a second (Infinity = no limit). */
export function seaSupply(vents: Vent[]): number {
  if (!climate.seaMinerals) return Infinity;
  let flow = 0;
  for (const v of vents) flow += v.vigour;
  // even with every vent quiet the water holds a little
  return climate.seaMinerals * Math.max(0.5, flow);
}

/** The same for the land. */
export const landSupply = () => climate.rain || Infinity;

/** And for the open air. */
export const skySupply = () => climate.sky || Infinity;
