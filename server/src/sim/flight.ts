/**
 * Flight. A float bladder lifts a light body into the air, but then the wind
 * has it (organs.ts). Flight is the other way up: lift from the air flowing
 * over flat parts held out from the body, the same wing the wayfarer flies on
 * (`fly` in wayfarer.ts), in the same air (`airAt` in wind.ts).
 *
 *  - A wing is not a new organ. Any flat plate a body holds with its face to
 *    the sky is one: light pads (a disc the flattest) and armour plates turned
 *    up, and leaf-shaped light organs held level, a pair or a ring counting
 *    double a lone part (`wingOf` in genome.ts, summed as `wing` in the
 *    phenotype). So a wing comes from body plans the world already has, as
 *    they are drawn: a pair of pads turned to the light is a pair of wings.
 *  - Lift is the wing's area for the body's mass, times the square of its speed
 *    through the air, times how hard the wing works; drag comes with it, more
 *    the harder it works (the wayfarer's numbers, scaled by `lift`), and the
 *    body's own drag on top. A flyer holds its wing at its best glide, nose
 *    down to dive at something below and up to climb. Lift is never more than
 *    a few times its weight.
 *  - Weight: a part-filled float bladder takes weight off a winged body in the
 *    air (a body a third gas or more floats outright and drifts, organs.ts), so
 *    a drifter that grows wings learns to glide, and a light glider flies slow.
 *  - Too slow to be held up (a stall), the wing keeps little of its lift and
 *    the body falls nose-first until it has the speed again.
 *  - Wing beats: a flyer slower than its best glide, stalled, or wanting to
 *    climb beats its wings (and its tails push a little), at a price in energy.
 *    Gliding costs only the holding out of the wings. A floater with wings
 *    beats them to go where the wind is not taking it.
 *  - Rising air lifts a glider as it lifts the wayfarer: ridge lift, thermals
 *    over land, warm columns over finished structures. A glider feels rising
 *    air from some way off and turns into it.
 *  - Taking off: a winged body on the ground lifts off when the air over its
 *    wings (its run, and the wind) holds it up; one that walks off a cliff, or
 *    is lifted on a ridge, glides. Coming down on the ground or into the water
 *    is a landing; a hard one hurts as any fall does (physics.ts).
 *
 * Why fly: the air's light (organs.ts gives the open air the strongest light,
 * unshaded), out of reach of anything that cannot fly, the far food and blooms
 * a flyer reaches quickly, the crossing between sea and land, and prey taken
 * from above. What it costs: drying in the open air, the cold above the snow
 * line, wing beats, and holding the wings out (`wingUpkeep`).
 *
 * What is stored: nothing in the tables. Each flyer's current flight (for the
 * chronicle and the counts) lives in memory (`World.flight`) and starts empty
 * after a restart. Whether a body is flying is worked out every tick.
 */
import { AIR_DENSITY, FLOAT_LIFT, type Phenotype, type Vec3 } from './genome';
import { floats } from './organs';
import { AIR_DRAG, GRAVITY } from './physics';
import { groundAt, SEA_LEVEL } from './terrain';
import { MAX_BANK, MAX_LOAD, WING_ALPHA_MAX, WING_CL0, WING_CL_SLOPE, WING_DRAG, WING_INDUCED, WING_LIFT, wingPush } from './wayfarer';
import { airAt, thermalsNear, thermalStrength, type Warm } from './wind';
import { TICK_SECONDS, type Being, type ChronicleEntry, type World } from './world';

/** The dials. `on` 0: nothing flies (the world as before flight: floaters still drift). */
export const flightRules = {
  on: 1,
  /** How much a wing lifts for its area, compared with the wayfarer's wing for its size. */
  lift: 2,
  /** A wing smaller than this for its body's mass (wing / mass) does nothing. */
  least: 0.25,
  /** A body's own drag in flight, through the air, as a share of the air's drag on a falling body (`AIR_DRAG`). */
  body: 0.5,
  /** How hard a wing beat pushes, per unit of wing (the push is 4 × this × wing / mass, as a tail's in water)... */
  beat: 0.25,
  /** ...and a tail in the air, per unit of its thrust. */
  tail: 0.15,
  /** Energy a second a beating wing (and tail) costs at full effort, per unit of push: flying is dear. */
  beatCost: 0.6,
  /** Energy a second to hold out each unit of wing while in the air (charged by `wingUpkeep`). */
  wingCost: 0.02,
  /** 1: a part-filled float bladder takes weight off a winged body in the air. 0: only a body light enough to float is held up by gas. */
  gas: 1,
  /** How hard a glider is drawn to rising air it feels. */
  seek: 1,
  /** How far off a glider feels rising air. */
  feel: 40,
  /** A wing flown too slowly to hold its body up keeps this share of its lift. */
  stall: 0.5,
};
export type FlightRules = typeof flightRules;
const defaults: FlightRules = { ...flightRules };
export function setFlightRules(patch: Partial<FlightRules>): void {
  Object.assign(flightRules, patch);
}
export function resetFlightRules(): void {
  setFlightRules(defaults);
}

/** What a body in the air is doing: drifting on its gas, gliding, climbing on rising air without a beat, flying on its wing beats, or stalled and falling. */
export type FlightState = 'drift' | 'glide' | 'climb' | 'fly' | 'stall';
export const FLIGHT_WORDS: Record<FlightState, string> = { drift: 'drifting', glide: 'gliding', climb: 'climbing on rising air', fly: 'flying', stall: 'stalled, falling' };

/** The most a wing works (lift coefficient), as the wayfarer's at its steepest nose-up; and where its lift costs least drag. */
export const CL_MAX = WING_CL0 + WING_CL_SLOPE * WING_ALPHA_MAX;
export const CL_BEST = Math.sqrt(WING_DRAG / WING_INDUCED);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Wings = Pick<Phenotype, 'wing' | 'mass'>;
/** Wing for each unit of mass: what decides how slowly it can fly. */
export const loading = (ph: Wings) => ph.wing / Math.max(ph.mass, 0.1);
/** Does this body have wing enough to fly at all? */
export const winged = (ph: Wings) => flightRules.on > 0 && ph.wing > 0 && loading(ph) >= flightRules.least;
/** The share of its weight a winged body has in the air: all of it, less what a part-filled bladder holds up (none at all once it floats). */
export function heft(ph: Pick<Phenotype, 'density' | 'float'>): number {
  if (!flightRules.gas || !(ph.float > 0)) return 1;
  // (the body as dense as it would be without its gas, and how far the gas takes it toward floating)
  const solid = ph.density + FLOAT_LIFT * ph.float;
  if (solid <= AIR_DENSITY) return 0;
  return clamp((ph.density - AIR_DENSITY) / (solid - AIR_DENSITY), 0, 1);
}
/** Lift, as an acceleration, for each unit of speed squared and of how hard the wing works. */
export const liftOf = (ph: Wings) => WING_LIFT * flightRules.lift * loading(ph);
type Flyer = Pick<Phenotype, 'wing' | 'mass' | 'density' | 'float'>;
/** Below this speed through the air its wing cannot hold it up, however hard it works. */
export const stallSpeed = (ph: Flyer) => Math.sqrt((GRAVITY * heft(ph)) / Math.max(1e-6, liftOf(ph) * CL_MAX));
/** The speed it glides at, its wing at its best. */
export const glideSpeed = (ph: Flyer) => Math.sqrt((GRAVITY * heft(ph)) / Math.max(1e-6, liftOf(ph) * CL_BEST));
/** The push its wing beats (and tails) give in the air, before effort: as a tail's push in water, per unit of mass. */
export const beatPush = (ph: Pick<Phenotype, 'wing' | 'thrust' | 'mass'>) => (4 * (flightRules.beat * ph.wing + flightRules.tail * ph.thrust)) / ph.mass;
/** Energy a second it costs to hold its wings out while it is in the air (the bench shows it next to the upkeep bill). */
export const wingUpkeep = (ph: Wings) => (winged(ph) ? flightRules.wingCost * ph.wing : 0);
/** Energy a second its wing beats cost at this effort (0..1). */
export const beatCost = (ph: Pick<Phenotype, 'wing' | 'thrust'>, effort: number) =>
  flightRules.beatCost * effort * (flightRules.beat * ph.wing + flightRules.tail * ph.thrust);

/** Is a winged body in the air now (by where it is: clear of the ground and the water, not floating)? For drawing and counting. */
export function inFlight(b: Pick<Being, 'x' | 'y' | 'z'>, ph: Flyer & Pick<Phenotype, 'radius'>): boolean {
  return winged(ph) && !floats(ph) && b.y - ph.radius > Math.max(SEA_LEVEL, groundAt(b.x, b.z)) + 0.3;
}

/** Flying faster than it needs, a flyer lets its wing lift at most this many times its weight (more to climb or turn). */
const TRIM = 1.25;
/** Steps a tick of flight is cut into: lift turns a body quickly, and a tenth of a second is too coarse for it. */
const SUBSTEPS = 3;

/**
 * One tick of a winged body on its wings, in moving air: its weight, the gas that holds up some of
 * it, lift, drag and wing beats. `want` is the way it wants to go, its length the effort. On the
 * ground it lifts off only if the air over its wings would hold it up; if it stays on the ground
 * nothing is done (and the world puts its weight on it as usual). `wet` is how much of it is still
 * under water. Adds to its velocity; returns what it is doing, and puts the energy a second its
 * beats cost in `out.cost`.
 */
export function wingStep(
  b: { vx: number; vy: number; vz: number }, ph: Flyer & Pick<Phenotype, 'thrust'>, want: Vec3, air: readonly [number, number, number],
  standing: boolean, dt: number, out: { cost: number; roll: number }, wet = 0,
): FlightState | undefined {
  out.cost = 0;
  out.roll = 0;
  // (the share of it still in the water is held up by the water, as `weightAccel` has it)
  const weight = GRAVITY * heft(ph) * Math.max(0, 1 - wet / ph.density), k = liftOf(ph);
  // on the ground it goes nowhere unless the air over its wings would lift it, nose up
  if (standing && k * ((b.vx - air[0]) ** 2 + (b.vy - air[1]) ** 2 + (b.vz - air[2]) ** 2) * CL_MAX < weight) return undefined;
  const effort = Math.min(1, Math.hypot(want[0], want[1], want[2]));
  const wantFlat = Math.hypot(want[0], want[2]);
  const ty = effort > 1e-3 ? want[1] / effort : 0;
  const push = beatPush(ph), vStall = stallSpeed(ph), vGlide = glideSpeed(ph);
  const h = dt / SUBSTEPS;
  let state: FlightState = 'glide', beats = 0;
  for (let i = 0; i < SUBSTEPS; i++) {
    const rx = b.vx - air[0], ry = b.vy - air[1], rz = b.vz - air[2];
    const s = Math.max(Math.hypot(rx, ry, rz), 1e-3), q = s * s;
    const flat = Math.hypot(rx, rz);
    const fx = flat > 0.3 ? rx / flat : 0, fz = flat > 0.3 ? rz / flat : 1;
    const hx = wantFlat > 0.05 ? want[0] / wantFlat : fx, hz = wantFlat > 0.05 ? want[2] / wantFlat : fz;
    let cl: number;
    // (a running take-off holds the nose up; too slow to be held up, the wing stalls; otherwise it flies at its best glide, nose down to dive and up to climb)
    if (standing && i === 0) { cl = CL_MAX; state = 'fly'; }
    else if (s < vStall) { cl = CL_MAX * flightRules.stall; state = 'stall'; }
    else { cl = clamp(CL_BEST * (1 + 0.6 * ty), 0.05, CL_MAX); state = 'glide'; }
    // it banks toward where it wants to go (to its right is positive), as the wayfarer does
    const roll = wantFlat > 0.05 && flat > 0.3 ? clamp(Math.atan2(fx * hz - fz * hx, fx * hx + fz * hz) * 1.6, -MAX_BANK, MAX_BANK) : 0;
    // faster than it needs, it eases its wing so as not to loop: a little more lift than its weight to climb gently, more to
    // pull up or round a turn, and never more than a few times its weight
    cl = Math.min(cl, (Math.max(weight, GRAVITY * 0.1) * Math.min(MAX_LOAD, (TRIM + 1.5 * Math.max(0, ty)) / Math.cos(roll))) / (k * q));
    const lift = k * q * cl;
    const drag = ((k * (WING_DRAG + WING_INDUCED * cl * cl)) / WING_LIFT) * q + AIR_DRAG * flightRules.body * s;
    wingPush(b, rx, ry, rz, s, hx, hz, roll, lift, drag, weight, h);
    out.roll = roll;
    // wing beats: to get up to speed, out of a stall, off the ground, or to climb
    if (push > 0 && effort > 0.05 && ((standing && i === 0) || state === 'stall' || s < vGlide * 0.9 || ty > 0.25)) {
      const up = Math.max(0, ty), l = Math.hypot(hx, up, hz);
      const a = push * effort * h;
      b.vx += (hx / l) * a; b.vy += (up / l) * a; b.vz += (hz / l) * a;
      beats++;
    }
  }
  if (beats) {
    out.cost = (beatCost(ph, effort) * beats) / SUBSTEPS;
    return state === 'stall' ? 'stall' : 'fly';
  }
  return state === 'glide' && air[1] > 0.5 && b.vy > 0.2 ? 'climb' : state;
}

// ------------------------------------------------------------ what is kept, in memory only

/** One flight while it lasts: where it took off, how far it has gone and how, and how high rising air has taken it. */
export interface FlightLog {
  t0: number; x0: number; z0: number;
  /** It took off over the water. */
  sea: boolean;
  /** Where it was last tick (x, y, z). */
  x: number; y: number; z: number;
  /** Units flown over the ground; of them, gliding (or climbing) without a beat. */
  path: number; glided: number;
  /** Height gained on rising air, without a beat. */
  climbed: number;
}

/** Counts for measuring what flight does (not saved). */
export interface FlightTally {
  /** Flights of a second or more, and of them glides (15 units or more without a beat) and climbs (5 units of height or more on rising air). */
  flights: number; glides: number; climbs: number;
  /** Flights that took off over the water and came down on land, and back. */
  seaToLand: number; landToSea: number;
  /** Beings eaten by a hunter that was in the air. */
  airKills: number;
  /** The longest flight (units over the ground, and ticks) and the most height gained on rising air in one flight. */
  longest: number; longestTicks: number; highest: number;
}

export interface FlightMemory {
  /** What each being in the air did last tick (winged flyers and drifters). */
  state: Map<number, FlightState>;
  /** How each being in the air is banked (radians, to its right), for drawing. */
  roll: Map<number, number>;
  logs: Map<number, FlightLog>;
  tally: FlightTally;
}

export const flightOf = (world: World): FlightMemory => (world.flight ??= {
  state: new Map(), roll: new Map(), logs: new Map(),
  tally: { flights: 0, glides: 0, climbs: 0, seaToLand: 0, landToSea: 0, airKills: 0, longest: 0, longestTicks: 0, highest: 0 },
});

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;
type Once = (key: string) => boolean;

/** This many winged flyers (not drifters) in one patch are a flock that flies. */
const FLOCK = 6;
const PATCH = 16;
/** A flight shorter than this (ticks) is a hop, not counted. */
const HOP = 10;
const GLIDE = 15;
const CLIMB = 5;

/**
 * Flight's part of one tick: each being on its wings, and what its flights come to. Made once a
 * tick; costs nothing for a being with no wing.
 */
export class FlightTick {
  readonly mem: FlightMemory;
  /** What each being was doing in the air last tick. */
  private prev: Map<number, FlightState>;
  private warm?: Warm[];
  private flock: { x: number; z: number; id: number }[] = [];
  private t: number;
  /** Whether the last being to fly is up in the air (clear of the ground), and the energy a second its beats cost. */
  high = false;
  cost = 0;
  private out = { cost: 0, roll: 0 };

  constructor(private world: World, private tick: number, private say: Say, private once: Once, private warmPlaces: () => Warm[]) {
    this.mem = flightOf(world);
    this.prev = this.mem.state;
    this.mem.state = new Map();
    this.mem.roll = new Map();
    this.t = tick * TICK_SECONDS;
  }

  /** Was this being in the air last tick, on its wings (not drifting)? */
  flew(id: number): boolean {
    const s = this.prev.get(id);
    return s !== undefined && s !== 'drift';
  }

  /** Rising air a glider feels (thermals and warm columns), as a scent: the nearest strong one's core. */
  sense(b: Being, p: { rising?: { offset: Vec3; dist: number; pull: number } }) {
    if (!flightRules.seek || !this.flew(b.id)) return;
    const reach = flightRules.feel;
    let best = reach, at: Vec3 | undefined;
    for (const th of thermalsNear(b.x, b.z, reach)) {
      if (thermalStrength(th, this.t) < 0.35) continue;
      const d = Math.hypot(th.x - b.x, th.z - b.z);
      if (d < best) { best = d; at = [th.x - b.x, 0, th.z - b.z]; }
    }
    for (const w of this.warm ?? (this.warm = this.warmPlaces())) {
      const d = Math.hypot(w.x - b.x, w.z - b.z);
      if (d < best && b.y > w.top - 2) { best = d; at = [w.x - b.x, 0, w.z - b.z]; }
    }
    if (at) p.rising = { offset: at, dist: best, pull: flightRules.seek };
  }

  /**
   * A floater's turn, after it has drifted: held up by its gas and going with the wind, but with wings
   * it can beat its way where the wind is not going. Puts the energy a second it spends in `cost`.
   */
  drift(b: Being, ph: Phenotype, want: Vec3, dt: number) {
    this.cost = 0;
    if (!winged(ph)) { this.mem.state.set(b.id, 'drift'); return; }
    const flat = Math.hypot(want[0], want[2]), push = beatPush(ph);
    if (flat > 0.3 && push > 0) {
      const a = push * flat * dt;
      b.vx += (want[0] / flat) * a; b.vz += (want[2] / flat) * a;
      this.cost = beatCost(ph, flat) + wingUpkeep(ph);
      this.mem.state.set(b.id, 'fly');
      this.flock.push({ x: b.x, z: b.z, id: b.id });
    } else this.mem.state.set(b.id, 'drift');
  }

  /**
   * A winged being's turn on its wings, before its weight is put on it. Returns true if its wings
   * carry it: they have put its weight on it themselves, and the world leaves the air's own drag off it
   * (the wing has its own). Puts the energy a second it spends in `cost`.
   */
  fly(b: Being, ph: Phenotype, want: Vec3, wet: number, standing: boolean, dt: number): boolean {
    this.high = false;
    this.cost = 0;
    if (wet >= 0.5 || !winged(ph) || floats(ph)) return false;
    const sp = Math.hypot(b.vx, b.vy, b.vz);
    // (on the ground, the fastest air there could be over its wings is worth asking about only if it could lift it)
    if (standing && liftOf(ph) * (sp + 8) * (sp + 8) * CL_MAX < GRAVITY * heft(ph)) return false;
    const air = airAt(b.x, Math.max(b.y, SEA_LEVEL), b.z, this.t, this.warm ?? (this.warm = this.warmPlaces()));
    const state = wingStep(b, ph, want, air, standing, dt, this.out, wet);
    if (!state) return false;
    this.cost = this.out.cost + wingUpkeep(ph);
    // (only a body clear of the ground and the water counts as in the air: one leaving the water or the ground is on its wings, not yet up)
    this.high = !standing && b.y - ph.radius > Math.max(SEA_LEVEL, groundAt(b.x, b.z)) + 0.3;
    if (this.high) {
      this.mem.state.set(b.id, state);
      if (this.out.roll) this.mem.roll.set(b.id, this.out.roll);
      this.flock.push({ x: b.x, z: b.z, id: b.id });
    }
    return true;
  }

  /** After it has moved: a flight goes on, or it has come down (on land or in the water). */
  after(b: Being, ph: Phenotype) {
    const st = this.mem.state.get(b.id);
    let log = this.mem.logs.get(b.id);
    if (st === undefined && !log) return;
    const ground = groundAt(b.x, b.z);
    const up = st !== undefined && st !== 'drift' && b.y - ph.radius > Math.max(SEA_LEVEL, ground) + 0.3;
    const who = () => `#${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0})`;
    if (up) {
      if (!log) {
        log = { t0: this.tick, x0: b.x, z0: b.z, sea: ground < SEA_LEVEL - 0.5, x: b.x, y: b.y, z: b.z, path: 0, glided: 0, climbed: 0 };
        this.mem.logs.set(b.id, log);
        return;
      }
      const run = Math.hypot(b.x - log.x, b.z - log.z);
      log.path += run;
      if (st === 'glide' || st === 'climb') log.glided += run;
      if (st === 'climb') log.climbed += Math.max(0, b.y - log.y);
      log.x = b.x; log.y = b.y; log.z = b.z;
      if (log.glided >= GLIDE && this.once('first-glide')) {
        this.say('flight', `For the first time a being glided: ${who()} held its flat parts out to the air and was carried ${Math.round(log.glided)} units without a beat.`, b.id);
      }
      if (log.climbed >= CLIMB && this.once('first-climb')) {
        this.say('flight', `${who()} found rising air and climbed on it without a beat: ${Math.round(log.climbed)} units up, ${Math.round(b.y - Math.max(SEA_LEVEL, ground))} above the ${ground >= SEA_LEVEL ? 'ground' : 'water'}.`, b.id);
      }
      return;
    }
    if (!log) return;
    // it has come down
    this.mem.logs.delete(b.id);
    const ticks = this.tick - log.t0;
    if (ticks < HOP) return;
    const tally = this.mem.tally;
    tally.flights++;
    if (log.glided >= GLIDE) tally.glides++;
    if (log.climbed >= CLIMB) tally.climbs++;
    if (log.path > tally.longest) { tally.longest = log.path; tally.longestTicks = ticks; }
    tally.highest = Math.max(tally.highest, log.climbed);
    const land = ground >= SEA_LEVEL;
    if (log.sea && land) {
      tally.seaToLand++;
      if (this.once('first-air-crossing')) {
        this.say('flight', `${who()} took off over the sea and came down on land ${Math.round(Math.hypot(b.x - log.x0, b.z - log.z0))} units away: the first crossing from sea to land by air.`, b.id);
      }
    } else if (!log.sea && !land && groundAt(log.x0, log.z0) >= SEA_LEVEL) tally.landToSea++;
  }

  /** A hunter in the air has eaten. */
  struck(hunter: Being) {
    if (!this.flew(hunter.id) && !this.isUp(hunter.id)) return;
    this.mem.tally.airKills++;
    if (this.once('first-air-hunter')) {
      this.say('flight', `A hunter from the air: #${hunter.id} (generation ${this.world.lineage.get(hunter.id)?.generation ?? 0}) came down out of the sky on its prey and took it.`, hunter.id);
    }
  }

  private isUp(id: number) {
    const s = this.mem.state.get(id);
    return s !== undefined && s !== 'drift';
  }

  /** A being has died: its flight ends with it. */
  release(id: number) {
    this.mem.logs.delete(id);
  }

  /** Once a tick, after everyone's turn: a flock that flies, for the chronicle. */
  finish() {
    if (this.tick % 100 !== 0) return;
    // (a being that left the world some other way leaves its flight behind: forget it)
    for (const id of this.mem.logs.keys()) if (!this.world.beings.has(id)) this.mem.logs.delete(id);
    if (this.flock.length < FLOCK) return;
    const n = new Map<number, number>();
    let most = 0;
    for (const f of this.flock) {
      const k = (Math.floor(f.x / PATCH) + 512) * 1024 + (Math.floor(f.z / PATCH) + 512);
      const c = (n.get(k) ?? 0) + 1;
      n.set(k, c);
      most = Math.max(most, c);
    }
    if (most >= FLOCK && this.once('first-flying-flock')) {
      this.say('flight', `A flock that flies: ${most} beings on their own wings together, going where they choose and not where the wind takes them.`, this.flock[0].id);
    }
  }
}

/** For the census: how many are in the air, by what they are doing. */
export function flightCounts(world: World): Record<FlightState, number> {
  const out: Record<FlightState, number> = { drift: 0, glide: 0, climb: 0, fly: 0, stall: 0 };
  for (const s of world.flight?.state.values() ?? []) out[s]++;
  return out;
}

/** The share of a body's weight its wings lift at a speed: for the inspector and the bench. */
export function wingWords(ph: Flyer & Pick<Phenotype, 'thrust'>): string {
  if (!(ph.wing > 0)) return 'none';
  const l = loading(ph);
  if (l < flightRules.least) return `${ph.wing.toFixed(2)} (too little for its weight: ${l.toFixed(2)} a unit of mass, ${flightRules.least} flies)`;
  const h = heft(ph);
  if (h <= 0) return `${ph.wing.toFixed(2)}: it floats, and beats its wings to steer`;
  return `${ph.wing.toFixed(2)} (${l.toFixed(2)} a unit of mass${h < 1 ? `, ${Math.round(h * 100)}% of its weight in the air` : ''}): stalls below ${stallSpeed(ph).toFixed(1)}, glides at ${glideSpeed(ph).toFixed(1)}`;
}
