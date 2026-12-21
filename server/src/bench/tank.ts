/**
 * Trial tanks for the Emergent bench (docs/world/BENCH.md): a small fenced piece of the real terrain,
 * a cast of copies of one genome, food on a fixed plan, nothing else alive, and the world's own `step()`.
 * The same tank runs in the bench page (in a Web Worker), from the command line (`npm run bench`) and in
 * the tests, so a scenario is also a test.
 *
 * The world's dials (climate, organ rules) are module-wide, so one tank runs at a time per thread: the
 * page gives each tank its own worker, and the command line runs them one after another. A tank sets the
 * dials when it is made and `Tank.release()` puts them back.
 */
import {
  aloft, climate, FOOD_ENERGY, groundAt, phenotype, phenotypeAt, resetClimate, resetOrganRules, resumable, sanitize, SEA_LEVEL, setClimate, setOrganRules, step,
  TICK_SECONDS, type Climate, type Genome, type OrganRules, type ResumableRng, type World,
} from '../sim/index';

/** A place in the world to put a tank: its middle and how far the fence stands from it. Found by scanning the terrain. */
export interface Arena { name: string; about: string; x: number; z: number; half: number }

export const ARENAS = {
  'open-sea': { name: 'Open sea', about: 'Water 14 deep over a flat floor, like the middle of the sea.', x: 0, z: 0, half: 16 },
  deep: { name: 'The deep', about: 'Water about 43 deep over a flat floor, far from the light.', x: -352, z: -240, half: 16 },
  shallows: { name: 'Sunlit shallows', about: 'Water 2 to 10 deep over a gentle floor.', x: -352, z: 0, half: 16 },
  shore: { name: 'Shore', about: 'Half shallow water, half low wet land, gently sloping.', x: -112, z: -16, half: 16 },
  lowland: { name: 'Lowland', about: 'Flat dry land just above the sea.', x: 192, z: -128, half: 16 },
  slope: { name: 'Hillside', about: 'Dry land rising about 15 across the tank.', x: -160, z: -80, half: 16 },
  cliff: { name: 'Cliff', about: 'Dry land that falls about 25 in a few steps.', x: 416, z: 32, half: 16 },
  ridge: { name: 'High ridge', about: 'Upland about 60 above the sea, cold and windy.', x: -240, z: 272, half: 16 },
} satisfies Record<string, Arena>;
export type ArenaId = keyof typeof ARENAS;

/** Where in the tank something starts: on the sea floor, in mid-water, just under the surface, on dry ground (anywhere, or on its lowest or highest third), or up in the air. */
export type Where = 'floor' | 'mid' | 'surface' | 'ground' | 'low' | 'high' | 'above';

export interface Scenario {
  id: string;
  name: string;
  /** What it asks of a body, in a sentence. */
  about: string;
  arena: ArenaId;
  cast: { n: number; at: Where; /** Start them grown (default) or as newborns. */ newborn?: boolean };
  food: { start: number; perSecond: number; at: Where };
  /** Endless noon, a day that begins at dawn, or the dead of night. */
  clock: 'noon' | 'day' | 'night';
  /** How long a run lasts, in world seconds (ten ticks a second). */
  seconds: number;
  dials?: Partial<Climate>;
  organ?: Partial<OrganRules>;
  checks: Check[];
}

export interface Check { text: string; pass: (r: TankReport) => boolean }

/** One reading, taken every second of world time. */
export interface Sample {
  t: number; // seconds since the start
  alive: number;
  /** Of the cast it started with, how many are still alive. */
  cast: number;
  born: number; // so far
  died: number; // so far
  /** Mean energy as a share of what each body can hold. */
  energy: number;
  /** Mean height above the ground (or the sea floor) under it. */
  height: number;
  /** Share of the living that are up in the air. */
  aloft: number;
  /** Share of the living that stand on dry land. */
  ashore: number;
  /** Mean distance a body moved in the last second. */
  speed: number;
  food: number;
}

export interface TankReport {
  scenario: string;
  seed: number;
  seconds: number;
  samples: Sample[];
  final: Sample;
  peak: number;
  born: number;
  died: number;
  /** Share of all readings in which bodies were aloft / ashore, averaged over the run. */
  aloftShare: number;
  ashoreShare: number;
  meanSpeed: number;
  checks: { text: string; pass: boolean }[];
}

// ------------------------------------------------------------------ the scenarios

// a parent that divides gives most of itself away, so what counts is the line: the cast and its young
const half = (r: TankReport) => r.final.alive >= Math.ceil(r.samples[0].alive / 2);
const any = (r: TankReport) => r.final.alive > 0;

export const SCENARIOS: Scenario[] = [
  {
    id: 'open-water', name: 'Open water', about: 'Can it find food drifting near the surface of open water and keep its line going?',
    arena: 'open-sea', cast: { n: 12, at: 'mid' }, food: { start: 40, perSecond: 3, at: 'surface' }, clock: 'noon', seconds: 120,
    checks: [{ text: 'its line holds: half as many alive at the end as at the start', pass: half }, { text: 'it has young', pass: (r) => r.born > 0 }],
  },
  {
    id: 'deep-night', name: 'The deep at night', about: 'In the dark on the sea floor, with a little food: can it still find it?',
    arena: 'deep', cast: { n: 12, at: 'floor' }, food: { start: 30, perSecond: 2, at: 'floor' }, clock: 'night', seconds: 45,
    checks: [{ text: 'its line holds: half as many alive at the end as at the start', pass: half }],
  },
  {
    id: 'sunlit', name: 'Sunlit shallows, no food', about: 'Nothing to eat but light: can it live on the sun?',
    arena: 'shallows', cast: { n: 12, at: 'surface' }, food: { start: 0, perSecond: 0, at: 'mid' }, clock: 'noon', seconds: 120,
    checks: [{ text: 'its line holds: half as many alive at the end as at the start', pass: half }],
  },
  {
    id: 'shore', name: 'Up the shore', about: 'Starting in shallow water by a beach: does it make it onto dry land?',
    arena: 'shore', cast: { n: 12, at: 'floor' }, food: { start: 30, perSecond: 1.5, at: 'ground' }, clock: 'noon', seconds: 90,
    checks: [{ text: 'some stand on dry land', pass: (r) => r.ashoreShare > 0.05 }, { text: 'any are alive at the end', pass: any }],
  },
  {
    id: 'walk', name: 'Walk the lowland', about: 'On flat dry land with food scattered about: can it walk to it and live?',
    arena: 'lowland', cast: { n: 12, at: 'ground' }, food: { start: 40, perSecond: 1.5, at: 'ground' }, clock: 'noon', seconds: 120,
    checks: [{ text: 'its line holds: half as many alive at the end as at the start', pass: half }, { text: 'it moves (over 0.2 a second)', pass: (r) => r.meanSpeed > 0.2 }],
  },
  {
    id: 'hill', name: 'Climb the hill', about: 'Starting at the foot of a hill, with food only near the top: can it climb to it?',
    arena: 'slope', cast: { n: 12, at: 'low' }, food: { start: 30, perSecond: 2, at: 'high' }, clock: 'noon', seconds: 120,
    checks: [{ text: 'its line holds: half as many alive at the end as at the start', pass: half }],
  },
  {
    id: 'sky', name: 'Into the sky', about: 'Released above open land: does it stay up, and for how long?',
    arena: 'lowland', cast: { n: 12, at: 'above' }, food: { start: 20, perSecond: 1, at: 'ground' }, clock: 'noon', seconds: 60,
    checks: [{ text: 'most of the time, most are aloft', pass: (r) => r.aloftShare > 0.5 }],
  },
  {
    id: 'cliff', name: 'Over the cliff', about: 'On top of a drop, with food only at the bottom: does it get down, and live?',
    arena: 'cliff', cast: { n: 12, at: 'high' }, food: { start: 30, perSecond: 2, at: 'low' }, clock: 'noon', seconds: 60,
    checks: [{ text: 'its line holds: half as many alive at the end as at the start', pass: half }],
  },
];

export const scenarioById = (id: string) => SCENARIOS.find((s) => s.id === id);

// ------------------------------------------------------------------ the tank

/** What a tank changes in the world's dials: nothing else is alive or arrives, and no food appears but its own. */
// (and a tank holds at most so many, so a body that thrives does not slow the bench to a crawl)
const TANK_DIALS: Partial<Climate> = { genesis: 0, respawn: 0, foodRate: 0, blooms: 0, showers: 0, seaBeings: 80, landBeings: 80 };

export interface TankOptions {
  /** Extra dials for this run (the bench's A/B), on top of the scenario's own. */
  dials?: Partial<Climate>;
  organ?: Partial<OrganRules>;
  /** How many to put in, instead of the scenario's cast (the behaviour lab often wants a few). */
  cast?: number;
  /** Run a piece of the live world instead of a scenario's cast and food (see `Fork`). */
  fork?: Fork;
}

/**
 * A piece of the live world, copied into a tank: the beings around one being (their genomes and what they
 * remember), the food, building pieces and sites there, at the live world's own tick (so the same time of day
 * and season), inside a fence. Nothing spawns elsewhere. The live world's food is full and every meal there is
 * replaced somewhere, so here the food is kept at the level the live world had in this piece, each new mote laid
 * where one of the live ones lay (a little jittered): the same plenty, in the same places.
 */
export interface Fork {
  world: World;
  arena: Arena;
  /** Where the live food lay, to lay new food like it. */
  foodAt: [number, number, number][];
  /** How much food the piece held. */
  foodLevel: number;
}

/** The scenario a fork runs under: an hour, no checks, the world's own dials but for what would spawn outside. */
export const FORK_SCENARIO: Scenario = {
  id: 'fork', name: 'A piece of the live world', about: 'The beings around one live being, as they were, run on here.',
  arena: 'open-sea', cast: { n: 0, at: 'mid' }, food: { start: 0, perSecond: 0, at: 'mid' }, clock: 'day', seconds: 3600, checks: [],
};
const FORK_DIALS: Partial<Climate> = { genesis: 0, respawn: 0, foodRate: 0, ventFood: 0, blooms: 0, showers: 0 };

/** A moment of a tank, to go back to. */
export interface TankSave {
  world: World; rng: number; born: number; died: number; foodDue: number;
  last: Map<number, [number, number, number]>; moved: number; samples: number;
}

export class Tank {
  readonly world: World;
  readonly arena: Arena;
  readonly samples: Sample[] = [];
  private rng: ResumableRng;
  private castIds = new Set<number>();
  private born = 0;
  private died = 0;
  private foodDue = 0;
  private last = new Map<number, [number, number, number]>();
  private moved = 0;
  private start: number;
  private lo = Infinity;
  private hi = -Infinity;

  private fork?: Fork;

  constructor(readonly scenario: Scenario, readonly genome: Genome, readonly seed = 1, opts: TankOptions = {}) {
    resetClimate();
    resetOrganRules();
    if (opts.fork) setClimate({ ...FORK_DIALS, ...opts.dials });
    else setClimate({ ...TANK_DIALS, ...(scenario.clock === 'noon' ? { dayTicks: 0 } : {}), ...scenario.dials, ...opts.dials });
    setOrganRules({ ...scenario.organ, ...opts.organ });
    this.arena = opts.fork?.arena ?? ARENAS[scenario.arena];
    this.rng = resumable(seed);
    // the lowest and highest ground in the tank, for 'low' and 'high'
    for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) {
      const g = groundAt(this.arena.x + (i / 8) * this.arena.half, this.arena.z + (j / 8) * this.arena.half);
      this.lo = Math.min(this.lo, g);
      this.hi = Math.max(this.hi, g);
    }
    if (opts.fork) {
      this.fork = opts.fork;
      this.world = opts.fork.world;
      this.start = this.world.meta.tick;
      for (const id of this.world.beings.keys()) this.castIds.add(id);
      this.sample();
      return;
    }
    // start at dawn, or at midnight; the vents and blooms keep their own phase (and give nothing here)
    const day = climate.dayTicks;
    this.start = !day ? 0 : scenario.clock === 'night' ? day * 10 : day * 10 + Math.round(day * 0.27);
    this.world = {
      meta: { tick: this.start, nextId: 1, ventPhase: 0, milestones: [], maxGeneration: 0, maxParts: 2 },
      beings: new Map(), lineage: new Map(), food: new Map(), pieces: new Map(), sites: new Map(), designs: new Map(), bonds: new Map(),
    };
    const g = sanitize(JSON.parse(JSON.stringify(genome)) as Genome);
    const grown = phenotype(g);
    for (let i = 0; i < (opts.cast ?? scenario.cast.n); i++) {
      const [x, y, z] = this.place(scenario.cast.at, grown.radius);
      const id = this.world.meta.nextId++;
      const age = scenario.cast.newborn ? 0 : grown.grownAt;
      this.world.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: this.start - age, genome: g });
      this.world.beings.set(id, { id, x, y, z, vx: 0, vy: 0, vz: 0, energy: phenotypeAt(g, age).capacity * 0.6, age });
      this.castIds.add(id);
    }
    for (let i = 0; i < scenario.food.start; i++) this.addFood();
    this.sample();
  }

  /** Put the world's dials back as they were made. */
  static release() {
    resetClimate();
    resetOrganRules();
  }

  /** A random spot in the tank at the given kind of place (falling back to the nearest kind there is). */
  place(at: Where, radius = 0.5): [number, number, number] {
    const a = this.arena;
    for (let tries = 0; ; tries++) {
      const x = a.x + (this.rng() * 2 - 1) * (a.half - 1.5);
      const z = a.z + (this.rng() * 2 - 1) * (a.half - 1.5);
      const g = groundAt(x, z);
      const wet = g < SEA_LEVEL - radius * 2;
      const third = (g - this.lo) / Math.max(1e-6, this.hi - this.lo);
      const fits = tries > 60 || (at === 'above' ? true
        : at === 'ground' ? !wet : at === 'low' ? !wet && third < 0.34 : at === 'high' ? !wet && third > 0.66 : wet);
      if (!fits) continue;
      switch (at) {
        case 'floor': return [x, g + radius + 0.2, z];
        case 'mid': return [x, g + (Math.max(g + radius, SEA_LEVEL - radius) - g) * (0.3 + 0.5 * this.rng()), z];
        case 'surface': return [x, Math.max(g + radius, SEA_LEVEL - radius - 0.3 - this.rng() * 3), z];
        case 'ground': case 'low': case 'high': return [x, Math.max(g, SEA_LEVEL) + radius + 0.2, z];
        case 'above': return [x, Math.max(g, SEA_LEVEL) + 8 + this.rng() * 4, z];
      }
    }
  }

  private addFood() {
    const id = this.world.meta.nextId++;
    const [x, y, z] = this.place(this.scenario.food.at, 0.2);
    this.world.food.set(id, { id, x, y, z, energy: FOOD_ENERGY });
  }

  /** One tick. */
  step() {
    const s = this.scenario;
    this.foodDue += s.food.perSecond * TICK_SECONDS;
    while (this.foodDue >= 1) { this.addFood(); this.foodDue -= 1; }
    // a fork keeps the food at the live level, a mote or two a tick, laid where live food lay
    const f = this.fork;
    if (f && f.foodAt.length) {
      for (let k = 0; k < 2 && this.world.food.size < f.foodLevel; k++) {
        const [x, y, z] = f.foodAt[Math.floor(this.rng() * f.foodAt.length)];
        const id = this.world.meta.nextId++;
        const a = this.arena, j = () => (this.rng() - 0.5) * 3;
        const fx = Math.min(a.x + a.half, Math.max(a.x - a.half, x + j())), fz = Math.min(a.z + a.half, Math.max(a.z - a.half, z + j()));
        this.world.food.set(id, { id, x: fx, y: Math.max(groundAt(fx, fz) + 0.2, y + j() * 0.3), z: fz, energy: FOOD_ENERGY });
      }
    }
    const d = step(this.world, this.rng);
    this.born += d.born.length;
    this.died += d.died.length;
    // the fence: glass walls a body cannot pass (a newborn too)
    const a = this.arena;
    for (const b of this.world.beings.values()) {
      if (b.x < a.x - a.half) { b.x = a.x - a.half; b.vx = Math.max(0, b.vx); }
      if (b.x > a.x + a.half) { b.x = a.x + a.half; b.vx = Math.min(0, b.vx); }
      if (b.z < a.z - a.half) { b.z = a.z - a.half; b.vz = Math.max(0, b.vz); }
      if (b.z > a.z + a.half) { b.z = a.z + a.half; b.vz = Math.min(0, b.vz); }
      const was = this.last.get(b.id);
      if (was) this.moved += Math.hypot(b.x - was[0], b.y - was[1], b.z - was[2]);
      this.last.set(b.id, [b.x, b.y, b.z]);
    }
    for (const id of d.died) this.last.delete(id);
    // food is held by the glass too (what drifts, or what the dead leave against the wall)
    for (const f of this.world.food.values()) {
      f.x = Math.min(a.x + a.half, Math.max(a.x - a.half, f.x));
      f.z = Math.min(a.z + a.half, Math.max(a.z - a.half, f.z));
    }
    if ((this.world.meta.tick - this.start) % Math.round(1 / TICK_SECONDS) === 0) this.sample();
  }

  /** Everything needed to come back to this moment (the behaviour lab's rewind). */
  save(): TankSave {
    const watch = this.world.watch;
    this.world.watch = undefined;
    const world = structuredClone(this.world);
    this.world.watch = watch;
    return {
      world, rng: this.rng.state(), born: this.born, died: this.died, foodDue: this.foodDue,
      last: new Map(this.last), moved: this.moved, samples: this.samples.length,
    };
  }

  /** Go back to a saved moment. The world is replaced in place, so whoever holds `tank.world` sees it. */
  load(save: TankSave) {
    const w = structuredClone(save.world);
    const watch = this.world.watch;
    for (const k of Object.keys(this.world) as (keyof World)[]) delete this.world[k];
    Object.assign(this.world, w, { watch: watch ? { id: watch.id } : undefined });
    this.rng.restore(save.rng);
    this.born = save.born; this.died = save.died; this.foodDue = save.foodDue;
    this.last = new Map(save.last); this.moved = save.moved;
    this.samples.length = save.samples;
  }

  /** The seconds of world time run so far. */
  get seconds() { return (this.world.meta.tick - this.start) * TICK_SECONDS; }
  get done() { return this.seconds >= this.scenario.seconds; }

  /** Run to the end (or `ticks` more ticks). */
  run(ticks = Infinity) {
    for (let i = 0; i < ticks && !this.done; i++) this.step();
    return this;
  }

  private sample() {
    let alive = 0, cast = 0, energy = 0, height = 0, up = 0, ashore = 0;
    for (const b of this.world.beings.values()) {
      const g = this.world.lineage.get(b.id)?.genome;
      if (!g) continue;
      const ph = phenotypeAt(g, b.age);
      alive++;
      if (this.castIds.has(b.id)) cast++;
      energy += Math.min(1, b.energy / ph.capacity);
      const ground = groundAt(b.x, b.z);
      height += b.y - ph.radius - ground;
      if (aloft(b, ph)) up++;
      else if (ground >= SEA_LEVEL && b.y >= SEA_LEVEL) ashore++;
    }
    const n = Math.max(1, alive);
    const prevT = this.samples.length ? this.samples[this.samples.length - 1].t : 0;
    const t = this.seconds;
    this.samples.push({
      t, alive, cast, born: this.born, died: this.died,
      energy: energy / n, height: height / n, aloft: up / n, ashore: ashore / n,
      speed: this.samples.length ? this.moved / n / Math.max(1e-6, t - prevT) : 0, food: this.world.food.size,
    });
    this.moved = 0;
  }

  report(): TankReport {
    const ss = this.samples, final = ss[ss.length - 1];
    const living = ss.slice(1).filter((s) => s.alive > 0);
    const mean = (f: (s: Sample) => number) => (living.length ? living.reduce((t, s) => t + f(s), 0) / living.length : 0);
    const r: TankReport = {
      scenario: this.scenario.id, seed: this.seed, seconds: this.seconds, samples: ss, final,
      peak: Math.max(...ss.map((s) => s.alive)), born: this.born, died: this.died,
      aloftShare: mean((s) => s.aloft), ashoreShare: mean((s) => s.ashore), meanSpeed: mean((s) => s.speed), checks: [],
    };
    r.checks = this.scenario.checks.map((c) => ({ text: c.text, pass: c.pass(r) }));
    return r;
  }
}

/** Run one scenario for one genome over several seeds: the share of runs that pass each check. */
export function trial(scenario: Scenario, genome: Genome, seeds: number[], opts: TankOptions = {}) {
  const reports = seeds.map((seed) => new Tank(scenario, genome, seed, opts).run().report());
  Tank.release();
  const checks = scenario.checks.map((c, i) => ({ text: c.text, passed: reports.filter((r) => r.checks[i].pass).length / reports.length }));
  return { reports, checks };
}

