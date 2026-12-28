/**
 * The world: a sea (the old petri dish) and the land around it. Pure TypeScript with no SpacetimeDB or browser imports, so
 * the exact same rules run in the SpacetimeDB module (authoritative) and in the
 * browser's offline mode.
 *
 * Pressures that drive evolution:
 *  - energy: every part costs upkeep; moving costs more.
 *  - two food sources: nutrients welling up from vents on the floor, and light
 *    that is strongest at the surface (only beings with `photo` organs use it).
 *  - predation: a big enough mouth can eat a smaller, unarmoured non-relative.
 *  - limits: lifespan, a population cap and a genome size cap.
 *  - building: laying a piece costs energy; touching a structure (shelter)
 *    makes a being much harder to eat.
 *  - land: where the ground rises out of the water a being is ashore. Tails
 *    barely work there (legs do), the light is strongest, bodies dry out
 *    unless armoured, and the heights are cold. See terrain.ts.
 *  - a world that changes: day and night, seasons, vents that die and reopen
 *    elsewhere, water that is rich in some places and thin in others, and light
 *    that neighbours of one colour must share. See climate.ts.
 *  - rafts: a newborn may stay bonded to its parent. Bonded cells move as one,
 *    share energy, and are sheltered by each other. See raft.ts.
 *  - growing up: a being is born a larva and grows into the body its genome
 *    describes. What it can do and what it costs follow the body it has so far,
 *    and only the grown divide. See grow.ts.
 *  - self-shaping: one genome may grow several bodies (castes); a parent with a
 *    lobe may design its young; a grown being may graft a part on or off. See shape.ts.
 */
import {
  angleDiff, boxDistance, boxGap, covers, overlaps, PIECE_REACH, restingPlace, topOf, yawOf, yawQuat, type Piece, type PieceShape,
} from './build';
import { BUILD_FED, DeciderRouter, type Intent, type Percept, type Pulls, type SeenBeing, type SeenFood, type SeenPiece, type SeenSite } from './decide';
import { stepDesigns, titleOf, type Design } from './design';
import { attend, feel, inherit, stepThoughts, type Mind, type MindEvents, type MindTally, type Thought } from './mind';
import { describeRecipe, expandRecipe, type Plan, type Planned, type Recipe } from './recipe';
import {
  ADULT, bodyFirsts, describeBody, express, hueDistance, KIN_DISTANCE, mutate, ORGAN_ROLES, overshadow, primordialGenome, crawlerGenome, swimmerGenome, stageAt,
  type BaseRole, type Genome, type Phenotype, type Role,
} from './genome';
import { aloft, buildCost, buildReach, OrganTick, organRules, type OrganMemory } from './organs';
import { FlightTick, flightRules, type FlightMemory } from './flight';
import { windAt, type Warm } from './wind';
import { birthOf, boldOf, courting, courtTarget, crossover, forgetSeeking, matesOf, noticeBirth, noticeDisplays, pairUp, shareOf, wed, type MateMemory } from './mate';
import { raftRules, Rafts, type Bond } from './raft';
import { isKin } from './song';
import { stepSpeeches, VoiceTick, type Speech, type VoiceMemory } from './voices';
import {
  bornDesigned, canDesign, casteYoung, designFor, designYoung, died, graftLook, kinShares, LIFE_EVERY, noteLife, noticeCastes, shapeRules, stepBroods, stepShape,
  type Brood, type Moment, type ShapeMemory,
} from './shape';
import { canPetition, firstBearer, forgetPetitioner, petitionLook, petitionOf, petitionRules, placesOf, stepPetitions, syncGrants, type Grant, type Petition, type PetitionMemory, type PetitionPlace, type Troubles } from './petition';
import { PERK } from './kinds';
import { madeRules, noteDeath, stepMade, type Made, type MadeMemory } from './made';
import { BLIGHT_EVERY, blightOn, takeBlight, type Blight } from './blight';
import { chance, gauss, type Rng, uniform } from './rng';
import { skinChills, skinDrags, skinDries } from './skin';
import { groundAt, SEA_LEVEL, WORLD_RADIUS } from './terrain';
import {
  bandOf, BANDS, bloomAt, bloomsAt, climate, compass, dryness, landSupply, skySupply, moisture, pace, richness, seaSupply, shareOut, snowLine, sunAt, ventsAt, yearTicks, type Bloom, type Vent,
} from './climate';
import {
  AIR_DRAG, BODY_PUSH, FALL_HARM, FALL_SAFE_SPEED, GRAVITY, GROUND_FRICTION, MAX_WALK_SLOPE, SLIDE, submergedFraction, WATER_DRAG,
  weightAccel, WET_GRIP_LOSS,
} from './physics';
import {
  CALL_RANGE, CALL_TICKS, GIFT_ENERGY, GIFT_REACH, RAISE_ENERGY, RAISE_REACH, SHINE_GAIN, SHINE_RADIUS, SOW_MOTES, SOW_SPREAD, STONE_SHAPES,
  WAYFARER_RADIUS, type Act, type Call, type Wayfarer,
} from './wayfarer';

/** Where the dish's wall used to be. Life starts inside it; nothing stops at it any more. */
export const DISH_RADIUS = 36;
/** Depth of the sea: the seabed in the middle is y = 0, the water surface y = DISH_HEIGHT. */
export const DISH_HEIGHT = SEA_LEVEL;
export const TICK_SECONDS = 0.1;
/** Beings the water can hold, as shipped. The rules read the dial `climate.seaBeings`. */
export const MAX_BEINGS = climate.seaBeings;
/** Beings the land can hold, on top of those in the water, as shipped (`climate.landBeings`). */
export const MAX_LAND_BEINGS = climate.landBeings;
/** Light on land, compared with 1 at the water's surface. */
export const LAND_LIGHT = 1.15;
/** Light-eaters on land shade each other: each one within SHADE_RANGE takes this share again. */
export const SHADE = 0.6;
export const SHADE_RANGE = 2;
/** Energy per second lost to drying out on land by an unarmoured body (scaled by its size). */
export const LAND_DRYING = 0.16;
/** Upkeep grows by this share for every unit of height above the lowlands. */
export const COLD_PER_UNIT = 0.08;
/** On land the young are carried this far from their parent (in water: 0.6). */
export const LAND_SCATTER = 3.5;
/** A carried young goes at least this far. */
export const CARRY_LEAST = 6;
/** At most this many young are tried for room in one tick (the rest wait a tick): it bounds what the rule costs. */
export const ROOM_TRIES = 48;
/** New life arising at a vent nobody lives by may overfill the sea by this many. */
export const GENESIS_OVER = 40;
/** A piece this far above the ground it should rest on is hanging in the air, and falls apart. */
export const HANGING = 0.75;
/** A walker steps up onto anything this much higher than its feet. */
export const STEP_UP = 1.2;
/** Share of its swimming power a tail gives flopping on dry ground. */
export const TAIL_ON_LAND = 0.1;
/** Nothing is built higher than this above the ground it stands on. */
export const MAX_BUILD_HEIGHT = 40;
export const MIN_BEINGS = 6;
/** As shipped; the rules read the dials `climate.foodMax` and `climate.foodRate`. */
export const MAX_FOOD = climate.foodMax;
export const FOOD_PER_SECOND = climate.foodRate;
export const FOOD_ENERGY = 5;
/** A vent stops welling up while `climate.ventFood` uneaten nutrients lie within `VENT_FOOD_RANGE` of it (this is the shipped number). */
export const VENT_FOOD = climate.ventFood;
export const VENT_FOOD_RANGE = 14;
export const MAX_PIECES = 1500;
/** Pieces with nothing resting on them crumble after this many ticks (5 minutes). */
export const PIECE_WEATHERING = 3000;
/** Energy to lay a piece: a fixed cost plus its volume. */
export const PIECE_COST = 1.2;
export const PIECE_COST_PER_VOLUME = 2.5;
/** Defence multiplier for a being touching a structure. */
export const SHELTER = 3;
/** Planned structures (sites) being raised at once. */
export const MAX_SITES = 24;
/** No one people (kin by colour) may hold more than this many unfinished structures at once, so one that stalls cannot take every place. */
export const SITES_PER_KIN = 6;
/** An unfinished site nobody has worked on for this long is abandoned (about 7 minutes). */
export const SITE_ABANDON = 4000;
/** A finished structure is kept from weathering for this long (an hour), then left to the elements. */
export const MONUMENT_TICKS = 36000;
/** Finished structures protected at once; beyond this the oldest is left to the elements. */
export const MAX_MONUMENTS = 16;
/** How far away a builder notices the next piece wanted at a kin site. */
export const SITE_SENSE = 20; // far enough that beings living near the surface sense sites on the floor
/** Plans stop this far below the surface. */
export const PLAN_HEIGHT = DISH_HEIGHT - 1;

export interface Being {
  id: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  energy: number;
  age: number;
}

/** Immutable per being: who it is and where it came from. */
export interface Lineage {
  beingId: number;
  parentId: number; // 0 = spontaneously generated
  generation: number;
  born: number; // tick
  genome: Genome;
}

/**
 * A planned structure: a recipe, a place and how far along it is. The plan
 * lives at the site, not in any one being, so it outlives its founder and any
 * relative can add the next piece.
 */
export interface Site {
  id: number;
  x: number; z: number; // centre, on the floor
  yaw: number;
  hue: number; // the founding lineage's colour: its kin build here
  founderId: number;
  founded: number; // tick
  recipe: Recipe;
  progress: number; // pieces of the plan laid so far
  funded: number; // energy already put toward the next piece
  lastWorked: number; // tick
  done: number; // tick it was finished, 0 while under construction
  pieceIds: number[]; // the piece laid for each step of the plan
}

/** How far from the centre a design may look for a site on land: the lowlands, short of the mountains. */
export const LAND_SITE_RADIUS = 95;

/**
 * The widest footprint (as a radius) that still finds a free place, judged
 * from a sample of spots: on the seabed of the Cradle, or on dry land around
 * it. Sites keep clear of each other and need ground that is close to level.
 */
export function roomOnFloor(world: World, rng: Rng, land = false, samples = 120): number {
  const taken = [...world.sites.values()].map((s) => ({ x: s.x, z: s.z, r: planOf(s).radius + 1 }));
  let best = 0;
  for (let i = 0; i < samples; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (land ? LAND_SITE_RADIUS : DISH_RADIUS);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (land && groundAt(x, z) < SEA_LEVEL + 0.3) continue;
    let room = land ? 12 : DISH_RADIUS - 0.5 - r;
    for (const t of taken) room = Math.min(room, Math.hypot(t.x - x, t.z - z) - t.r);
    if (room <= best) continue;
    while (room > best && !levelEnough(x, z, room)) room *= 0.75;
    best = Math.max(best, room);
  }
  return best;
}

const planCache = new WeakMap<Recipe, Plan>();
/** A site's recipe expanded into pieces. A recipe never changes once written, so the plan is kept. */
export function planOf(site: Pick<Site, 'recipe'>): Plan {
  let plan = planCache.get(site.recipe);
  if (!plan) planCache.set(site.recipe, (plan = expandRecipe(site.recipe, PLAN_HEIGHT)));
  return plan;
}

/** The level a planned structure stands on: the ground at its centre. */
/**
 * Which way is uphill, for a being's senses: the ground's slope worked out from heights kept on a half-metre
 * grid, so the terrain's noise is sampled once for each grid point instead of four times for each being
 * each tick (it was about a tenth of the tick). The grid is filled as beings go, and never changes: the land
 * does not move. The answer is the slope of the cell the point is in, which is close enough to say uphill.
 */
const SLOPE_CELL = 0.5;
const SLOPE_SIDE = Math.ceil((2 * (WORLD_RADIUS + 64)) / SLOPE_CELL);
let heightsKept: Float32Array | undefined;
function keptHeight(i: number, j: number): number {
  const kept = (heightsKept ??= new Float32Array(SLOPE_SIDE * SLOPE_SIDE).fill(Number.NaN));
  const ci = Math.min(SLOPE_SIDE - 1, Math.max(0, i)), cj = Math.min(SLOPE_SIDE - 1, Math.max(0, j));
  const k = ci * SLOPE_SIDE + cj;
  let h = kept[k];
  if (h !== h) { kept[k] = groundAt(ci * SLOPE_CELL - (WORLD_RADIUS + 64), cj * SLOPE_CELL - (WORLD_RADIUS + 64)); h = kept[k]; } // (always the stored, rounded value: the same answer every time)
  return h;
}
export function slopeNear(x: number, z: number): [number, number] {
  const i = Math.floor((x + WORLD_RADIUS + 64) / SLOPE_CELL), j = Math.floor((z + WORLD_RADIUS + 64) / SLOPE_CELL);
  const h00 = keptHeight(i, j), h10 = keptHeight(i + 1, j), h01 = keptHeight(i, j + 1), h11 = keptHeight(i + 1, j + 1);
  return [(h10 - h00 + h11 - h01) / (2 * SLOPE_CELL), (h01 - h00 + h11 - h10) / (2 * SLOPE_CELL)];
}

/** The ground under a site (kept: a site never moves, and the browser asks for every planned piece of every site each frame). */
const baseKept = new Map<string, number>();
export function siteBase(site: Pick<Site, 'x' | 'z'>): number {
  const key = `${site.x},${site.z}`;
  let h = baseKept.get(key);
  if (h === undefined) {
    if (baseKept.size > 4096) baseKept.clear();
    baseKept.set(key, (h = groundAt(site.x, site.z)));
  }
  return h;
}

/** A planned piece in world space (centre, like a Piece). */
export function plannedInWorld(site: Pick<Site, 'x' | 'z' | 'yaw'>, p: Planned) {
  const c = Math.cos(site.yaw), s = Math.sin(site.yaw);
  return { x: site.x + c * p.x + s * p.z, y: siteBase(site) + p.y + p.sy / 2, z: site.z - s * p.x + c * p.z, yaw: p.yaw + site.yaw };
}

/** Is there too little water over this ground for a body of this radius to swim? Then it is ashore. */
export const ashore = (ground: number, radius: number) => SEA_LEVEL - ground <= 2 * radius;

/** Is this being on land (as opposed to swimming)? Given its age, by the body it has grown so far. */
export function onLand(b: Pick<Being, 'x' | 'z'> & { age?: number }, g: Genome): boolean {
  return ashore(groundAt(b.x, b.z), (b.age === undefined ? phenotype(g) : phenotypeAt(g, b.age)).radius);
}

/** How much of its bounding box each shape fills. */
const SHAPE_FILL: Record<PieceShape, number> = { block: 1, column: 0.79, pyramid: 0.33, dome: 0.52 };
export const pieceCost = (sx: number, sy: number, sz: number, shape: PieceShape = 'block') =>
  PIECE_COST + PIECE_COST_PER_VOLUME * sx * sy * sz * SHAPE_FILL[shape];
/** Finished structures may hold this share of all pieces; beyond it the oldest is left to the elements. */
export const MONUMENT_SHARE = 0.6;

export interface Food {
  id: number;
  x: number; y: number; z: number;
  energy: number;
}

export interface Meta {
  tick: number;
  nextId: number;
  ventPhase: number;
  milestones: string[]; // keys of chronicle milestones already reported
  maxGeneration: number;
  maxParts: number;
}

export interface World {
  meta: Meta;
  beings: Map<number, Being>;
  lineage: Map<number, Lineage>;
  food: Map<number, Food>;
  pieces: Map<number, Piece>;
  sites: Map<number, Site>;
  /** Plans beings worked out on purpose, by designer (see design.ts). */
  designs: Map<number, Design>;
  /** Bonds between beings: offspring that stayed joined to their parents (see raft.ts). */
  bonds: Map<number, Bond>;
  /** Players' bodies in the world right now (see wayfarer.ts). Not part of the saved world: set before each step. */
  wayfarers?: Wayfarer[];
  /** What wayfarers have asked to do, carried out by the next step. */
  acts?: Act[];
  /** Calls and hushes still ringing. */
  calls?: Call[];
  /**
   * How much light the light-eaters tried to take last tick, in the water and on land
   * (energy a second), by how good a place each was in (see `shareOut`). Not saved:
   * measured every tick, used the next to share out what there is.
   */
  thirst?: { sea: number[]; land: number[]; sky?: number[] };
  /** How common each kind is, taken again every few ticks (see blight.ts). Not saved. */
  blight?: Blight;
  /** What each being remembers and has set out to do (see mind.ts). Made as needed. */
  minds?: Map<number, Mind>;
  /** Questions beings have put to minds outside the tick, by being (see mind.ts). */
  thoughts?: Map<number, Thought>;
  /** Thoughts begun since the last step reported them. */
  thoughtsChanged?: number[];
  /** Counters for measuring what memory does. Not saved. */
  mindTally?: MindTally;
  /** What the later organs keep between ticks: calls ringing, what grips hold, roots gone hungry (see organs.ts). Not saved. */
  organs?: OrganMemory;
  /** Flights under way and what flight has done, in memory only (see flight.ts). */
  flight?: FlightMemory;
  /** Who is waiting for a mate, and counters of how young are born (see mate.ts). Not saved. */
  mates?: MateMemory;
  /** Who knows whom, which speakers spoke when, and counters of what voices do (see voices.ts). Not saved. */
  voices?: VoiceMemory;
  /** Speakers' words waiting for a language model, and lately said (see voices.ts), by speaker. */
  speeches?: Map<number, Speech>;
  /** Speeches begun since the last step reported them. */
  speechesChanged?: number[];
  /** Carcasses whose organs can be taken, what designers have lived through, and counters of what shaping does (see shape.ts). Not saved. */
  shape?: ShapeMemory;
  /** Designs parents put to a language model, by parent (see shape.ts). */
  broods?: Map<number, Brood>;
  /** Broods begun since the last step reported them. */
  broodsChanged?: number[];
  /** Petitions: open, lately answered, and the asks beyond the grammar (see petition.ts), by id. */
  petitions?: Map<number, Petition>;
  /** The kinds the world was granted, live and faded (see petition.ts). Loaded into the rules by `syncGrants`. */
  grants?: Grant[];
  /** Petitions and grants changed, and petitions cleared away, since the last step reported them. */
  petitionsChanged?: number[];
  petitionsGone?: number[];
  grantsChanged?: number[];
  /** Petitioners' troubles, the first bearer awaited and the counts (see petition.ts). Not saved. */
  petition?: PetitionMemory;
  /** The Made: structures that walk (see made.ts), by id. */
  made?: Map<number, Made>;
  /** The dead lately fallen by a rising frame, and the counts of what the Made do (see made.ts). Not saved. */
  madeMem?: MadeMemory;
  /** One being watched closely (the bench's behaviour lab): each step leaves its tick in `trace`. Not saved. */
  watch?: Watch;
}

/** The being to watch, and what its last tick was like. */
export interface Watch { id: number; trace?: TickTrace }

/**
 * One tick of one being, as the behaviour lab shows it: what it sensed and remembered (the percept
 * its mind decided on), the pulls that made its heading, what it meant to do, and where its energy
 * went, term by term (energy per tick: positive gained, negative spent).
 */
export interface TickTrace {
  tick: number;
  sight: number;
  percept: Percept;
  intent: Intent;
  pulls: Pulls;
  /** Energy before the tick, and each change in the order the tick makes them. `other` (building, dividing) is what is left. */
  energy: number;
  ledger: { fall: number; upkeep: number; drying: number; moving: number; bonds: number; organs: number; light: number; raft: number; roots: number; food: number; prey: number; given: number; full: number };
}

export interface ChronicleEntry {
  tick: number;
  /** ('voice': words a being said, in its own first person; see voices.ts) */
  kind: 'genesis' | 'organ' | 'complexity' | 'generation' | 'predation' | 'extinction' | 'boom' | 'building' | 'design' | 'land' | 'wayfarer' | 'world' | 'raft' | 'mind' | 'mate' | 'voice' | 'flight' | 'shape' | 'petition' | 'made';
  text: string;
  beingId: number;
}

export interface ExternalIntent extends Intent {
  expiresTick: number;
}

export interface StepDelta {
  born: number[];
  died: number[];
  foodAdded: number[];
  foodRemoved: number[];
  piecesAdded: number[];
  piecesRemoved: number[];
  sitesChanged: number[]; // founded or advanced
  sitesRemoved: number[];
  designsChanged: number[]; // begun, answered or marked out (by designer)
  designsRemoved: number[];
  bondsAdded: number[];
  bondsRemoved: number[];
  mindsChanged: number[]; // beings whose memory or goal changed in a way worth saving
  thoughtsChanged: number[]; // asked or answered (by being)
  thoughtsRemoved: number[];
  speechesChanged: number[]; // begun or closed (by speaker)
  speechesRemoved: number[];
  broodsChanged: number[]; // asked, answered or born (by parent)
  broodsRemoved: number[];
  petitionsChanged: number[]; // asked, answered or merged (by petition id)
  petitionsRemoved: number[];
  grantsChanged: number[]; // made, spread or faded (by grant id)
  /** Beings whose genome changed in their life (a graft): the genome row is written again. */
  regrown: number[];
  chronicle: ChronicleEntry[];
}

// ------------------------------------------------------------ phenotype cache

const phenoCache = new WeakMap<Genome, Phenotype>();
/** The grown body a genome describes: what it can do and what it costs. */
export function phenotype(g: Genome): Phenotype {
  let p = phenoCache.get(g);
  if (!p) {
    p = express(g);
    phenoCache.set(g, p);
  }
  return p;
}

const youngCache = new WeakMap<Genome, (Phenotype | undefined)[]>();
/** The body a being of this age has: the larva's, a part-grown one's, or (for most of a life) the grown one. */
export function phenotypeAt(g: Genome, age: number): Phenotype {
  const grown = phenotype(g);
  if (age >= grown.grownAt) return grown;
  let young = youngCache.get(g);
  if (!young) youngCache.set(g, (young = []));
  const stage = stageAt(age, grown.grownAt);
  return (young[stage] ??= express(g, stage));
}

// ------------------------------------------------------------ environment

/** The world's vents right now (see climate.ts). `ventPhase` is the world's own seed for them. */
export const ventsOf = (world: Pick<World, 'meta'>): Vent[] => ventsAt(world.meta.tick, world.meta.ventPhase);
/** The world's blooms and showers right now (see climate.ts). */
export const bloomsOf = (world: Pick<World, 'meta'>): Bloom[] => bloomsAt(world.meta.tick, world.meta.ventPhase);

/** Light at noon: near zero on the deep seabed, 1 at the water's surface, a little more in the open air. */
export const lightAt = (y: number) => (y >= SEA_LEVEL ? LAND_LIGHT : Math.pow(Math.max(0, y) / SEA_LEVEL, 1.5));

// ------------------------------------------------------------ creation

export function createWorld(rng: Rng, seedBeings = 24, seedFood = 220): World {
  const world: World = {
    meta: { tick: 0, nextId: 1, ventPhase: rng() * Math.PI * 2, milestones: [], maxGeneration: 0, maxParts: 2 },
    beings: new Map(),
    lineage: new Map(),
    food: new Map(),
    pieces: new Map(),
    sites: new Map(),
    designs: new Map(),
    bonds: new Map(),
  };
  for (let i = 0; i < seedFood; i++) spawnFood(world, rng);
  for (let i = 0; i < seedBeings; i++) spawnPrimordial(world, rng);
  syncGrants(world); // a new world has been granted nothing
  return world;
}

function spawnPrimordial(world: World, rng: Rng, at?: Vent): number {
  const id = world.meta.nextId++;
  const a = rng() * Math.PI * 2;
  let x: number, z: number;
  // Life begins where there is something to eat: in the water over a living vent on the sea floor.
  const vents = at ? [at] : climate.ventCycle ? ventsOf(world).filter((v) => v.vigour > 0.3 && !v.lake) : [];
  if (vents.length) {
    const v = vents[Math.floor(rng() * vents.length)];
    const r = Math.sqrt(rng()) * (at ? 5 : 9);
    x = v.x + Math.cos(a) * r; z = v.z + Math.sin(a) * r;
  } else {
    const r = Math.sqrt(rng()) * DISH_RADIUS * 0.8;
    x = Math.cos(a) * r; z = Math.sin(a) * r;
  }
  const floor = groundAt(x, z);
  world.beings.set(id, {
    id, x, y: Math.min(Math.max(uniform(rng, 1, DISH_HEIGHT - 1), floor + 1), Math.max(floor + 1, SEA_LEVEL - 1)), z,
    vx: 0, vy: 0, vz: 0, energy: 18, age: 0,
  });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: world.meta.tick, genome: primordialGenome(rng) });
  return id;
}

/** How often, in ticks, a shower nobody visits may bring up life. */
const LANDFALL_EVERY = 300;
/** One small crawler, grown, on the ground a shower has fed (see `climate.landfall`). */
function spawnCrawler(world: World, rng: Rng, at: Bloom): number {
  const id = world.meta.nextId++, genome = crawlerGenome(rng), ph = phenotype(genome);
  const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * climate.bloomRadius * 0.6, x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
  world.beings.set(id, { id, x, y: groundAt(x, z) + ph.radius, z, vx: 0, vy: 0, vz: 0, energy: ph.capacity * 0.6, age: ph.grownAt });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: world.meta.tick - ph.grownAt, genome });
  return id;
}

/** How often, in ticks, one plant is looked at. */
const GRAZERS_EVERY = 100;
/** A stand of plants: this many of them within this reach of one. Animals this far off could not find it. */
const STAND = 6, STAND_REACH = 12, STAND_ALONE = 40;
/** How far past its cap the land or the water may be filled by grazers: a plant they bite down soon makes the room. */
const GRAZERS_OVER = 20;
/**
 * Where plants stand thick and nothing that gets about lives near, small grazers arise (see `climate.grazers`): what is
 * there to be eaten is found by something, as rain-fed ground is. Looks at one plant, picked at random.
 */
function raiseGrazers(world: World, rng: Rng): { ids: number[]; ashore: boolean; at: { x: number; z: number } } | undefined {
  const all = [...world.beings.values()];
  if (!all.length) return;
  const about = (g: Genome) => { const p = phenotype(g); return { plant: isPlant(p), moves: p.walk + p.thrust > 0.3 && p.bite > 0 }; };
  const at = all[Math.floor(rng() * all.length)]!, atGenome = world.lineage.get(at.id)!.genome;
  if (!about(atGenome).plant) return;
  const ashore = onLand(at, atGenome);
  let same = 0, stand = 0;
  for (const b of all) {
    const g = world.lineage.get(b.id)!.genome;
    if (onLand(b, g) !== ashore) continue;
    same++;
    const d = Math.hypot(b.x - at.x, b.z - at.z);
    if (d > STAND_ALONE) continue;
    const { plant, moves } = about(g);
    if (moves) return;
    if (plant && d < STAND_REACH) stand++;
  }
  if (stand < STAND || same + climate.grazers > (ashore ? climate.landBeings : climate.seaBeings) + GRAZERS_OVER) return;
  const ids: number[] = [];
  for (let k = 0; k < climate.grazers; k++) {
    const id = world.meta.nextId++, genome = ashore ? crawlerGenome(rng) : swimmerGenome(rng), ph = phenotype(genome);
    const a = rng() * Math.PI * 2, r = 1 + rng() * STAND_REACH * 0.5, x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r, g = groundAt(x, z);
    if (!ashore && g + ph.radius * 2 > SEA_LEVEL) continue; // (no room to swim there)
    const y = ashore ? g + ph.radius : Math.min(SEA_LEVEL - ph.radius, Math.max(g + ph.radius, at.y));
    world.beings.set(id, { id, x, y, z, vx: 0, vy: 0, vz: 0, energy: ph.capacity * 0.6, age: ph.grownAt });
    world.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: world.meta.tick - ph.grownAt, genome });
    ids.push(id);
  }
  return { ids, ashore, at };
}

/** Finished structures catch drifting nutrients: at most this share of new ones settles around them. */
export const MONUMENT_CATCH = 0.5;
/** The catch grows with what stands: this many finished pieces reach the full share. */
export const MONUMENT_CATCH_PIECES = 120;

/**
 * The finished structures that can catch a nutrient now. A structure with its fill of
 * uneaten food around it (`climate.monumentFood` for each of its pieces) catches no
 * more until some is eaten, as a vent silts up: food is not piled up where nobody
 * eats it while others go hungry at the vents.
 */
function catchingSites(world: World): Site[] {
  const done = [...world.sites.values()].filter((s) => s.done);
  if (!done.length || !climate.monumentFood) return done;
  const reach = done.map((s) => planOf(s).radius + 2);
  const held = done.map(() => 0);
  for (const f of world.food.values()) {
    for (let i = 0; i < done.length; i++) {
      if (Math.abs(f.x - done[i].x) < reach[i] && Math.abs(f.z - done[i].z) < reach[i]) held[i]++;
    }
  }
  return done.filter((s, i) => held[i] < s.pieceIds.length * climate.monumentFood);
}

/**
 * Where a new nutrient settles if a finished structure catches it: around the
 * structure, bigger structures catching more. Undefined most of the time, when
 * it rises from a vent as usual. This is what building is for: a lineage that
 * finishes something large feeds better beside it.
 */
function settleByMonument(catching: Site[], rng: Rng): [number, number, number] | undefined {
  let total = 0;
  for (const s of catching) total += s.pieceIds.length;
  if (!total || rng() > MONUMENT_CATCH * Math.min(1, total / MONUMENT_CATCH_PIECES)) return undefined;
  let pick = rng() * total;
  for (const s of catching) {
    if ((pick -= s.pieceIds.length) > 0) continue;
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (planOf(s).radius + 1.5);
    const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
    return [x, groundAt(x, z) + uniform(rng, 0.3, 2), z];
  }
  return undefined;
}

/** Light is brighter above a finished structure: by this much per piece, up to the cap. */
export const MONUMENT_LIGHT_PER_PIECE = 0.08;
export const MONUMENT_LIGHT_MAX = 0.8;
/** How far beyond a structure's footprint its brighter light reaches. */
export const MONUMENT_LIGHT_REACH = 2;
/**
 * When a structure is finished, those who laid its pieces are repaid this many
 * times what the whole structure cost, shared by pieces laid, plus a bonus that
 * grows with its size. Building something large is the best meal in the dish.
 */
export const BOUNTY_RETURN = 1.5;
export const BOUNTY_PER_PIECE = 0.6;

/** How much brighter the light is at (x, z): 0 in open water, more over finished structures. */
function monumentLight(wells: { x: number; z: number; r: number; gain: number }[], x: number, z: number) {
  let gain = 0;
  for (const w of wells) if (Math.hypot(w.x - x, w.z - z) < w.r) gain = Math.max(gain, w.gain);
  return gain;
}

/** The world holds only so much food: what has lain longest uneaten dissolves to make room. */
function dissolveOldest(world: World, delta: StepDelta) {
  let oldest = Infinity;
  for (const fid of world.food.keys()) if (fid < oldest) oldest = fid;
  if (oldest === Infinity) return;
  world.food.delete(oldest);
  delta.foodRemoved.push(oldest);
}

function spawnFood(world: World, rng: Rng, at?: [number, number, number], energy = FOOD_ENERGY, vents?: Vent[]): number | undefined {
  if (world.food.size >= climate.foodMax) return undefined;
  let x: number, y: number, z: number;
  if (at) {
    [x, y, z] = at;
  } else {
    // a living vent wells up in proportion to its vigour; dormant ones give nothing
    vents ??= ventsOf(world);
    let total = 0;
    for (const v of vents) total += v.vigour;
    if (total <= 0) return undefined;
    let pickAt = rng() * total, vent = vents[0];
    for (const v of vents) {
      vent = v;
      pickAt -= v.vigour;
      if (pickAt < 0) break;
    }
    x = vent.x + gauss(rng) * 5;
    z = vent.z + gauss(rng) * 5;
    y = groundAt(x, z) + uniform(rng, 0.3, 3);
  }
  const r = Math.hypot(x, z);
  if (r > WORLD_RADIUS - 0.5) {
    x *= (WORLD_RADIUS - 0.5) / r;
    z *= (WORLD_RADIUS - 0.5) / r;
  }
  y = settleFood(x, y, z);
  if (world.pieces.size) {
    const want = y;
    for (let tries = 0; ; tries++) {
      const near: Piece[] = [];
      for (const p of world.pieces.values()) if (Math.abs(p.x - x) < PIECE_REACH + 1 && Math.abs(p.z - z) < PIECE_REACH + 1) near.push(p);
      if (!near.length) break;
      const lifted = clearOfStructures(near, x, y, z);
      // Out on top of the structure is fine where something can get to it: under water, or
      // low enough to step up to. Up a tower on dry land nothing can, so there it comes to
      // rest beside what it struck instead (after a few tries, on top after all).
      if (lifted === y || tries >= 5 || lifted <= Math.max(SEA_LEVEL - 0.2, groundAt(x, z) + FOOD_STEP)) { y = lifted; break; }
      const struck = near.filter((p) => roughlyWithin(p, x, y, z, 0.9) && boxDistance(p, x, y, z).dist < 0.9);
      const cx = struck.reduce((n, p) => n + p.x, 0) / struck.length, cz = struck.reduce((n, p) => n + p.z, 0) / struck.length;
      let far = 0;
      for (const p of struck) far = Math.max(far, Math.hypot(p.x - cx, p.z - cz) + Math.hypot(p.sx, p.sz) / 2);
      const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
      const a = d > 1e-6 ? Math.atan2(dz, dx) : rng() * Math.PI * 2;
      x = cx + Math.cos(a) * (far + 1.2);
      z = cz + Math.sin(a) * (far + 1.2);
      y = settleFood(x, want, z);
    }
  }
  const id = world.meta.nextId++;
  world.food.set(id, { id, x, y, z, energy });
  return id;
}

/** A nutrient lying this far above dry ground can still be reached; higher up a structure it cannot. */
const FOOD_STEP = 1.5;

/** Nutrients drift between the seabed and the surface; on land they lie on the ground. */
function settleFood(x: number, y: number, z: number): number {
  const g = groundAt(x, z);
  return g < SEA_LEVEL - 0.6 ? Math.min(Math.max(y, g + 0.2), SEA_LEVEL - 0.2) : g + 0.3;
}

// ------------------------------------------------------------ spatial grid

const CELL = 6;
/** Cell of the pieces' grid: finer, because a being asks for the pieces around it three times a tick. */
const PIECE_CELL = 3;
/** Cell of the beings' grid (see step()). */
const BEING_CELL = 3;
class Grid<T extends { x: number; z: number }> {
  private cells = new Map<number, T[]>();
  constructor(private readonly cell = CELL) {}
  private key(cx: number, cz: number) { return (cx + 2048) * 4096 + (cz + 2048); }
  add(item: T) {
    const k = this.key(Math.floor(item.x / this.cell), Math.floor(item.z / this.cell));
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = []));
    c.push(item);
  }
  near(x: number, z: number, r: number, out: T[] = []): T[] {
    const x0 = Math.floor((x - r) / this.cell), x1 = Math.floor((x + r) / this.cell);
    const z0 = Math.floor((z - r) / this.cell), z1 = Math.floor((z + r) / this.cell);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const c = this.cells.get(this.key(cx, cz));
      if (c) for (const it of c) out.push(it);
    }
    return out;
  }
}

/**
 * The beings' grid: a fixed square of small cells over the whole world, filled once a tick by counting
 * (no maps, no per-cell arrays). Anything beyond the edge is kept in the edge cell.
 */
class BeingGrid<T extends { x: number; z: number }> {
  private readonly side: number;
  private readonly start: Int32Array;
  private readonly order: T[];
  private readonly half: number;
  constructor(items: Iterable<T>, private readonly cell = BEING_CELL, half = WORLD_RADIUS + 64) {
    this.half = half;
    const side = (this.side = Math.ceil((2 * half) / cell));
    const list = [...items];
    const at = new Int32Array(list.length);
    const start = (this.start = new Int32Array(side * side + 1));
    for (let i = 0; i < list.length; i++) start[(at[i] = this.index(list[i].x, list[i].z)) + 1]++;
    for (let c = 0; c < side * side; c++) start[c + 1] += start[c];
    const fill = start.slice(0, side * side);
    const order = (this.order = new Array<T>(list.length));
    for (let i = 0; i < list.length; i++) order[fill[at[i]]++] = list[i];
  }
  private col(v: number) { return Math.min(this.side - 1, Math.max(0, Math.floor((v + this.half) / this.cell))); }
  private index(x: number, z: number) { return this.col(x) * this.side + this.col(z); }
  /** Everything in the cells that the square of side 2r around (x, z) touches. */
  near(x: number, z: number, r: number, out: T[] = []): T[] {
    const x0 = this.col(x - r), x1 = this.col(x + r), z0 = this.col(z - r), z1 = this.col(z + r);
    for (let cx = x0; cx <= x1; cx++) {
      const row = cx * this.side;
      for (let i = this.start[row + z0], end = this.start[row + z1 + 1]; i < end; i++) out.push(this.order[i]);
    }
    return out;
  }
  /** Only what lies within r across the ground (x and z), into `out`, which is emptied first. */
  within(x: number, z: number, r: number, out: T[]): T[] {
    out.length = 0;
    const r2 = r * r;
    const x0 = this.col(x - r), x1 = this.col(x + r), z0 = this.col(z - r), z1 = this.col(z + r);
    for (let cx = x0; cx <= x1; cx++) {
      const row = cx * this.side;
      for (let i = this.start[row + z0], end = this.start[row + z1 + 1]; i < end; i++) {
        const it = this.order[i], dx = it.x - x, dz = it.z - z;
        if (dx * dx + dz * dz <= r2) out.push(it);
      }
    }
    return out;
  }
}

// ------------------------------------------------------------ predation rules

/** What a mouth gets out of a mouthful, against what food was always worth, and how much bite makes a whole mouth. */
const MOUTHFUL = 1.5, GOOD_MOUTH = 0.15;

const attackPower = (p: Phenotype) => p.bite * 4;
// (a granted sting makes a body harder to take: see petition.ts)
const defence = (p: Phenotype) => p.mass * (1 + 3 * p.armor) * (p.perks?.sting ? 1 + PERK.stingGuard * p.perks.sting : 1);
/** `bGuard`: how many times harder its place in a raft makes `b` to take (1 for a lone cell, see raft.ts). */
export const canEat = (a: Phenotype, b: Phenotype, bSheltered = false, bGuard = 1) =>
  a.bite > 0 && attackPower(a) >= defence(b) * (bSheltered ? SHELTER : 1) * bGuard && a.mass >= b.mass * 0.5;

/** What of a mouthful of leaves a grazer gets the good of. */
const LEAF_WORTH = 0.7;
/** Lives on light and does not get about. */
const isPlant = (p: Phenotype) => p.photo > 0.15 && p.walk + p.thrust < 0.3;
/** Can `a` graze on `b`: a mouth that gets about, on a light-eater that does not? */
export const canGraze = (a: Phenotype, b: Phenotype) =>
  climate.graze > 0 && a.bite > 0 && a.walk + a.thrust > 0.3 && isPlant(b);

/** Is a being of this radius touching any of these pieces? */
function touching(pieces: Piece[], b: Being, radius: number) {
  for (const p of pieces) if (roughlyWithin(p, b.x, b.y, b.z, radius + 0.25) && boxGap(p, b.x, b.y, b.z) < radius + 0.25) return true;
  return false;
}

/** Cheap test before the exact one: is the point within `r` of the piece's bounding sphere? */
function roughlyWithin(p: Piece, x: number, y: number, z: number, r: number) {
  const reach = r + 0.5 * Math.sqrt(p.sx * p.sx + p.sy * p.sy + p.sz * p.sz);
  const dx = p.x - x, dy = p.y - y, dz = p.z - z;
  return dx * dx + dy * dy + dz * dz <= reach * reach;
}

/**
 * Nutrients can't sit inside a structure or in a crack too narrow to reach:
 * they come out on top of it instead. Returns the adjusted height.
 */
function clearOfStructures(list: Piece[], x: number, y: number, z: number, gap = 0.9): number {
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (const p of list) {
      if (!roughlyWithin(p, x, y, z, gap) || boxDistance(p, x, y, z).dist >= gap) continue;
      y = topOf(p) + 0.3;
      moved = true;
    }
    if (!moved) break;
  }
  return y;
}

/** Beings notice structures within this range at most (sight can be ~20). */
const PIECE_SIGHT = 4;

// ------------------------------------------------------------ the tick

const router = new DeciderRouter();
const STILL: [number, number, number] = [0, 0, 0];

export function step(
  world: World,
  rng: Rng,
  externalIntents?: Map<number, ExternalIntent>,
  dt = TICK_SECONDS,
): StepDelta {
  const m = world.meta;
  m.tick += 1;
  const vents = ventsOf(world);
  const blooms = bloomsOf(world);
  const delta: StepDelta = { born: [], died: [], foodAdded: [], foodRemoved: [], piecesAdded: [], piecesRemoved: [], sitesChanged: [], sitesRemoved: [], designsChanged: [], designsRemoved: [], bondsAdded: [], bondsRemoved: [], mindsChanged: [], thoughtsChanged: [], thoughtsRemoved: [], speechesChanged: [], speechesRemoved: [], broodsChanged: [], broodsRemoved: [], petitionsChanged: [], petitionsRemoved: [], grantsChanged: [], regrown: [], chronicle: [] };
  const say = (kind: ChronicleEntry['kind'], text: string, beingId = 0) =>
    delta.chronicle.push({ tick: m.tick, kind, text, beingId });
  const once = (key: string) => {
    if (m.milestones.includes(key)) return false;
    m.milestones.push(key);
    return true;
  };

  // 0. The world itself changes: say so when it does.
  if (climate.ventCycle) {
    const before = ventsAt(m.tick - 1, m.ventPhase);
    vents.forEach((v, i) => {
      const was = before[i];
      if (!was || was.vigour > 0 === v.vigour > 0) return;
      if (v.vigour > 0) {
        say('world', v.lake
          ? `Warm, rich water has begun to seep into a lake in ${compass(v.x, v.z)}.`
          : `A vent has opened on the sea floor in ${compass(v.x, v.z)} of the sea. Nutrients well up from it and the water above grows rich.`);
        // Life began at a vent, and can again: if nothing lives near this one, new cells arise.
        if (climate.genesis) {
          let near = 0, swimmers = 0;
          for (const b of world.beings.values()) {
            if (b.y < SEA_LEVEL + 0.5) swimmers++;
            if (Math.hypot(b.x - v.x, b.z - v.z) < climate.plumeRadius && b.y < SEA_LEVEL - 4) near++;
          }
          // (new life does not wait for room in a full sea: a far seep would never be seeded)
          if (near < 4 && swimmers + climate.genesis <= climate.seaBeings + GENESIS_OVER && SEA_LEVEL - groundAt(v.x, v.z) > 1.2) {
            for (let k = 0; k < climate.genesis; k++) delta.born.push(spawnPrimordial(world, rng, v));
            say('genesis', `New life has arisen at the ${v.lake ? 'seep' : 'vent'} in ${compass(v.x, v.z)}: ${climate.genesis} simple cells, unrelated to anything else alive.`);
          }
        }
      } else if (once('first-vent-death')) {
        say('world', `A vent in ${compass(v.x, v.z)} has gone quiet. Whatever lived on it must find another, or another way to live.`);
      }
    });
  }
  if (climate.dayTicks) {
    if (sunAt(m.tick).light <= 0 && once('first-night')) {
      say('world', 'The light has gone out of the sky for the first time: night. Light organs earn nothing until dawn.');
    }
    const year = yearTicks(), into = m.tick % year;
    if (climate.tilt && into === Math.floor(year / 4)) say('world', 'Midsummer in the north: long days there, and the cold has drawn back up the hills. In the south the nights are long.');
    if (climate.tilt && into === Math.floor((3 * year) / 4)) say('world', 'Midwinter in the north: long nights there, and the cold reaches down to the lowlands. The south has its summer.');
  }

  // 1. Nutrients well up from the vents that are alive. A vent nobody feeds at
  // silts up and stops giving until something eats there.
  const around = vents.map(() => 0);
  for (const f of world.food.values()) {
    for (let i = 0; i < vents.length; i++) {
      if (Math.abs(f.x - vents[i].x) < VENT_FOOD_RANGE && Math.abs(f.z - vents[i].z) < VENT_FOOD_RANGE) around[i]++;
    }
  }
  const flowing = climate.ventCycle ? vents.map((v, i) => (around[i] >= climate.ventFood ? { ...v, vigour: 0 } : v)) : vents;
  let toSpawn = climate.foodRate * dt;
  const catching = catchingSites(world);
  while (toSpawn > 0) {
    if (toSpawn >= 1 || chance(rng, toSpawn)) {
      const at = settleByMonument(catching, rng);
      // The sea holds only so much: what has drifted longest uneaten dissolves to make room.
      if (climate.ventCycle && world.food.size >= climate.foodMax && flowing.some((v) => v.vigour > 0)) dissolveOldest(world, delta);
      const id = spawnFood(world, rng, at, FOOD_ENERGY, flowing);
      if (id !== undefined) delta.foodAdded.push(id);
    }
    toSpawn -= 1;
  }

  // Blooms and showers: food for a while, in places that have to be found. Each holds only
  // so much, so one that nobody finds stops filling and the world's food is not spent on it.
  const live = blooms.filter((bl) => bl.vigour > 0);
  if (live.length) {
    if (live.some((bl) => !bl.land) && once('first-bloom')) say('world', 'A patch of open water has turned rich and green: a bloom. It will fade in a few minutes and another will spread somewhere else. Nothing leads to it but its scent.');
    if (live.some((bl) => bl.land) && once('first-shower')) say('world', 'Rain is falling on a stretch of low ground, and the ground is fruiting: for a while there is something to eat on dry land.');
    const spawnInBloom = (bl: Bloom) => {
      if (world.food.size >= climate.foodMax) dissolveOldest(world, delta);
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * climate.bloomRadius;
      const x = bl.x + Math.cos(a) * r, z = bl.z + Math.sin(a) * r, g = groundAt(x, z);
      // in the water it drifts anywhere between the floor and the surface; on land it lies on the ground
      const id = spawnFood(world, rng, [x, bl.land ? g + 0.3 : uniform(rng, g + 0.3, Math.max(g + 0.4, SEA_LEVEL - 0.5)), z]);
      if (id !== undefined) delta.foodAdded.push(id);
    };
    const reach = climate.bloomRadius + 1;
    const held = live.map(() => 0);
    for (const f of world.food.values()) {
      for (let i = 0; i < live.length; i++) {
        if (Math.abs(f.x - live[i].x) < reach && Math.abs(f.z - live[i].z) < reach) held[i]++;
      }
    }
    live.forEach((bl, i) => {
      // ground that has fruited to the full with nobody to eat it: life of its own arises there, once in a while
      if (climate.landfall && bl.land && held[i] >= climate.bloomHold * 0.9 && (world.meta.tick + i * 7) % LANDFALL_EVERY === 0) {
        let ashoreNow = 0, walkers = 0;
        for (const b of world.beings.values()) {
          const g = world.lineage.get(b.id)!.genome;
          if (!onLand(b, g)) continue;
          ashoreNow++;
          if (phenotype(g).walk > 0.3 && Math.hypot(b.x - bl.x, b.z - bl.z) < climate.bloomRadius * 2) walkers++;
        }
        if (!walkers && ashoreNow + climate.landfall <= climate.landBeings) {
          for (let k = 0; k < climate.landfall; k++) delta.born.push(spawnCrawler(world, rng, bl));
          if (once('first-landfall')) say('genesis', `Where rain had fed the ground in ${compass(bl.x, bl.z)} and nothing came to eat, ${climate.landfall} small crawlers have arisen, unrelated to anything alive.`);
        }
      }
      if (held[i] >= climate.bloomHold) return;
      // (more than one a tick when the dial is turned up)
      let n = Math.floor(climate.bloomFood * bl.vigour * dt);
      if (chance(rng, climate.bloomFood * bl.vigour * dt - n)) n++;
      for (; n > 0; n--) spawnInBloom(bl);
    });
  }

  if (climate.grazers && climate.graze && world.meta.tick % GRAZERS_EVERY === 0) {
    const risen = raiseGrazers(world, rng);
    if (risen) {
      delta.born.push(...risen.ids);
      if (risen.ids.length && once('first-grazers')) say('genesis', `Among the plants in ${compass(risen.at.x, risen.at.z)}, where no animal lived, ${risen.ids.length} small grazers have arisen, unrelated to anything alive.`);
    }
  }

  // 2. Index the world.
  const foodGrid = new Grid<Food>();
  for (const f of world.food.values()) foodGrid.add(f);
  // (finer than the other grids: beings crowd, and most look only a few metres around them)
  const beingGrid = new BeingGrid<Being>(world.beings.values());
  const nearBeings: Being[] = [];
  const pieceGrid = new Grid<Piece>(PIECE_CELL);
  for (const p of world.pieces.values()) pieceGrid.add(p);
  // Finished structures gather light for whoever lives above them.
  const wells: { x: number; z: number; r: number; gain: number }[] = [];
  for (const s of world.sites.values()) {
    if (s.done) wells.push({ x: s.x, z: s.z, r: planOf(s).radius + MONUMENT_LIGHT_REACH, gain: Math.min(MONUMENT_LIGHT_MAX, s.pieceIds.length * MONUMENT_LIGHT_PER_PIECE) });
  }
  // Wayfarers: what they asked to do happens now; one that shines is a patch of brighter light.
  const wayfarers = world.wayfarers ?? [];
  if (world.acts?.length) applyActs(world, rng, world.acts.splice(0), foodGrid, pieceGrid, delta, say, once);
  const calls: Call[] = [];
  for (const c of world.calls ?? []) {
    if (c.until >= m.tick) { calls.push(c); continue; }
    if (c.sign < 0) continue;
    // a call has rung out: how many came?
    let came = 0;
    for (const o of beingGrid.near(c.x, c.z, GATHER_RANGE)) if (Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z) <= GATHER_RANGE) came++;
    for (const mark of GATHER_MARKS) {
      if (came >= mark && once(`gathering-${mark}`)) say('wayfarer', `${came} beings gathered where a wayfarer called.`);
    }
  }
  world.calls = calls;
  for (const wf of wayfarers) if (wf.shine) wells.push({ x: wf.x, z: wf.z, r: SHINE_RADIUS, gain: SHINE_GAIN });
  if (wayfarers.length && once('first-wayfarer')) say('wayfarer', 'Something that was not born here moves through the world: a wayfarer, made of light.');
  // Who is ashore: the water and the land each hold only so many.
  // (and what each one's body is, looked up once here instead of once for every pair of neighbours)
  const landed = new Set<number>();
  const bodies = new Map<number, { genome: Genome; pheno: Phenotype }>();
  // (the ground under each being, worked out once here: the terrain is dear to sample, and asked again at its turn)
  const groundUnder = new Map<number, { x: number; z: number; h: number }>();
  for (const b of world.beings.values()) {
    const genome = world.lineage.get(b.id)!.genome, pheno = phenotypeAt(genome, b.age);
    bodies.set(b.id, { genome, pheno });
    const h = groundAt(b.x, b.z);
    groundUnder.set(b.id, { x: b.x, z: b.z, h });
    // (counted by the body it will grow into: a larva in the shallows does not change sides as it grows, which would let more be born than the dials allow)
    if (ashore(h, phenotype(genome).radius)) landed.add(b.id);
  }
  let landCount = landed.size, seaCount = world.beings.size - landed.size;
  const sheltered = new Set<number>();
  if (world.pieces.size) {
    for (const b of world.beings.values()) {
      const r = bodies.get(b.id)!.pheno.radius;
      if (touching(pieceGrid.near(b.x, b.z, r + PIECE_REACH + 0.3), b, r)) sheltered.add(b.id);
    }
  }

  // The later organs: who shines, who is making a noise, which calls still ring (see organs.ts).
  const organ = new OrganTick(world, bodies, m.tick, say, once);
  // Voices: songs, the newer calls, who knows whom, and what speakers say (see voices.ts).
  const voice = new VoiceTick(world, bodies, m.tick, organ, say, once, (id) => delta.mindsChanged.push(id));
  // Flight: who is on their wings, and the warm air over finished structures (see flight.ts).
  const flight = flightRules.on ? new FlightTick(world, m.tick, say, once, () => {
    const warm: Warm[] = [];
    for (const s of world.sites.values()) if (s.done) { const plan = planOf(s); warm.push({ x: s.x, z: s.z, top: siteBase(s) + plan.height, radius: plan.radius }); }
    return warm;
  }) : undefined;
  const near = (x: number, z: number, r: number) => beingGrid.near(x, z, r);
  // Petition places: the finished structures, each its own people's (see petition.ts).
  const places: PetitionPlace[] | undefined = petitionRules.on ? placesOf(world, (s) => planOf(s).radius) : undefined;

  // Who is bonded to whom (see raft.ts).
  const rafts = new Rafts(world, delta);

  // Where the next piece of each unfinished site goes.
  const targets: SiteTarget[] = [];
  for (const site of world.sites.values()) {
    if (site.done) continue;
    const next = planOf(site).pieces[site.progress];
    if (next) targets.push({ site, next, at: plannedInWorld(site, next) });
  }

  // Designs whose designer died before marking them out: its kin may take them up.
  const orphans = [...world.designs.values()].filter((d) => d.recipe && !d.site && !world.beings.has(d.beingId));

  const dead = new Set<number>();
  const eaten = new Set<number>();
  /** Beings ready to divide this tick. Who gets the room there is, is decided once all have had their turn. */
  const ready: { parent: Being; ashore: boolean; lin: Lineage; design?: Design; ph: Phenotype }[] = [];
  // Light is shared out: if all the light-eaters together want more than the minerals
  // (in the water) or the rain (on land) allow, those in the richest places are served first.
  const share = { sea: shareOut(seaSupply(vents), world.thirst?.sea), land: shareOut(landSupply(), world.thirst?.land), sky: shareOut(skySupply(), world.thirst?.sky) };
  const thirst = { sea: new Array<number>(BANDS).fill(0), land: new Array<number>(BANDS).fill(0), sky: new Array<number>(BANDS).fill(0) };
  // What a kind pays for being common (see blight.ts).
  if (climate.blight && (!world.blight || m.tick - world.blight.tick >= BLIGHT_EVERY || m.tick < world.blight.tick)) {
    world.blight = takeBlight(m.tick, [...world.lineage.values()].map((l) => l.genome));
  }

  const kill = (b: Being, pheno: Phenotype) => {
    if (dead.has(b.id)) return;
    dead.add(b.id);
    // A carcass: what the flesh is worth, and a share of whatever the body still held. A big
    // old body that dies with its stores full is a feast for whoever finds it.
    const worth = pheno.mass * 4 + climate.carcass * Math.max(0, b.energy) + organ.release(b.id); // (and whatever its grip held)
    flight?.release(b.id);
    // (its organs can be taken from it for a while: see shape.ts)
    if (shapeRules.on && shapeRules.grafts) died(world, b, world.lineage.get(b.id)!.genome);
    const pieces = Math.min(climate.carcass ? 6 : 3, Math.max(1, Math.round(climate.carcass ? worth / 6 : pheno.mass)));
    for (let i = 0; i < pieces; i++) {
      const id = spawnFood(world, rng, [b.x + gauss(rng) * 0.5, b.y, b.z + gauss(rng) * 0.5], Math.max(2, worth / pieces));
      if (id !== undefined) delta.foodAdded.push(id);
    }
  };

  const mindEvents: MindEvents = { changed: (id) => delta.mindsChanged.push(id), say, once };

  // 3. Every being senses, decides, moves, eats.
  for (const b of world.beings.values()) {
    if (dead.has(b.id)) continue;
    const lin = world.lineage.get(b.id)!;
    const g = lin.genome;
    const ph = bodies.get(b.id)!.pheno; // the body it has grown so far
    // its place in a raft, if it is bonded: what that does to it is applied below, rule by rule
    const cell = rafts.cell(b.id, g);
    // whom it knows, and whether it tells kin by song (see voices.ts)
    voice.begin(b, lin, ph);

    // --- perceive
    // (eyes see less in the dark, unless a lantern lights the water: see organs.ts)
    const light0 = lightAt(b.y) * sunAt(m.tick, b.z).light;
    let sight = organ.sight(b, ph, light0, aloft(b, ph) || !!flight?.flew(b.id));
    // (a granted dark sight sees in the dark as eyes see in the light: see petition.ts)
    if (ph.perks?.dark && sight < ph.sight) sight = Math.max(sight, ph.sight * Math.min(1, organRules.darkSight + (1 - organRules.darkSight) * ph.perks.dark / PERK.full));
    const foods: SeenFood[] = [];
    for (const f of foodGrid.near(b.x, b.z, sight)) {
      if (eaten.has(f.id)) continue;
      const fx = f.x - b.x, fy = f.y - b.y, fz = f.z - b.z;
      const d = Math.sqrt(fx * fx + fy * fy + fz * fz);
      if (d <= sight) foods.push({ id: f.id, offset: [fx, fy, fz], dist: d, energy: f.energy });
    }
    foods.sort((a, c) => a.dist - c.dist);
    // a granted scent smells food far beyond sight, when none is in sight (see petition.ts)
    let scent: { offset: [number, number, number]; dist: number } | undefined;
    if (!foods.length && ph.perks?.scent) {
      const range = sight + PERK.scentRange * Math.min(1, ph.perks.scent / PERK.full);
      let best = range;
      for (const f of foodGrid.near(b.x, b.z, range)) {
        if (eaten.has(f.id)) continue;
        const d = Math.hypot(f.x - b.x, f.y - b.y, f.z - b.z);
        if (d < best) { best = d; scent = { offset: [f.x - b.x, f.y - b.y, f.z - b.z], dist: d }; }
      }
    }
    const others: SeenBeing[] = [];
    const was = groundUnder.get(b.id);
    const g0 = was && was.x === b.x && was.z === b.z ? was.h : groundAt(b.x, b.z);
    const wasAshore = ashore(g0, ph.radius);
    // Light is finite: light-eaters close together share it, in the water as on land.
    // Those of my own colour drink the same light as I do, so they take the most from me.
    let shade = 0;
    const shadeRange = wasAshore ? SHADE_RANGE : climate.shareWater > 0 ? climate.shareRange : 0;
    // (a body with roots counts the roots around it, which share its ground)
    const rootRange = ph.root > 0 ? organRules.rootRange : 0;
    let roots = 0;
    const lookReach = Math.max(sight, shadeRange, rootRange);
    for (const o of beingGrid.within(b.x, b.z, lookReach, nearBeings)) {
      if (o.id === b.id || dead.has(o.id)) continue;
      const ox = o.x - b.x, oy = o.y - b.y, oz = o.z - b.z;
      const d2 = ox * ox + oy * oy + oz * oz;
      if (d2 > lookReach * lookReach) continue;
      const d = Math.sqrt(d2);
      if (d > sight && d >= shadeRange && d >= rootRange) continue;
      const body = bodies.get(o.id)!;
      const og = body.genome, op = body.pheno;
      const hueGap = hueDistance(g.hue, og.hue);
      if (d < shadeRange && op.photo > 0) shade += (hueGap < KIN_DISTANCE ? 1 : climate.otherColour) * overshadow(op, ph); // (the taller takes the light)
      if (d < rootRange && op.root > 0 && op.stage === ADULT) roots++;
      if (d > sight) continue;
      // kin or stranger: by colour, by song for one that trusts songs, and by what it knows of this one (see voices.ts)
      const kin = voice.judge(o.id, og, op, hueGap), known = voice.lastKnown;
      // a cell in a raft is harder to take, the more of it the raft covers
      const canEatIt = canEat(ph, op, sheltered.has(o.id), rafts.guard(o.id, og, op));
      others.push({
        id: o.id, offset: [ox, oy, oz], dist: d, radius: op.radius,
        kin,
        canEatIt, canEatMe: canEat(op, ph, sheltered.has(b.id), rafts.guard(b.id, g, ph)),
        bold: canEatIt && !kin ? boldOf(og) : 0, // a bold display catches a hunter's eye (see mate.ts; only prey is looked at so)
        ...(known ? { known } : {}),
        ...(!canEatIt && !kin && canGraze(ph, op) ? { leaf: true } : {}),
      });
    }
    others.sort((a, c) => a.dist - c.dist);
    const pieceSight = Math.min(sight, PIECE_SIGHT);
    const nearPieces = world.pieces.size ? pieceGrid.near(b.x, b.z, pieceSight + PIECE_REACH) : [];
    const slope = slopeNear(b.x, b.z);
    let ground = Math.max(0, b.y - ph.radius - g0);
    // (first only how far each is; which way, and whether it is kin's, only for the nearest few that it heeds)
    const inSight: { p: Piece; dist: number }[] = [];
    for (const p of nearPieces) {
      if (!roughlyWithin(p, b.x, b.y, b.z, pieceSight)) continue;
      const dist = boxGap(p, b.x, b.y, b.z);
      if (dist > pieceSight) continue;
      inSight.push({ p, dist });
      const top = topOf(p);
      if (top <= b.y && dist < ph.radius + 1.5 && b.y - ph.radius - top < ground) ground = Math.max(0, b.y - ph.radius - top);
    }
    inSight.sort((a, c) => a.dist - c.dist);
    const seenPieces: SeenPiece[] = [];
    for (let i = 0; i < inSight.length && i < 4; i++) {
      const { p } = inSight[i];
      const { dist, normal } = boxDistance(p, b.x, b.y, b.z);
      seenPieces.push({
        id: p.id, offset: [-normal[0] * dist, -normal[1] * dist, -normal[2] * dist], dist,
        kin: hueDistance(g.hue, p.hue) < KIN_DISTANCE,
      });
    }

    const percept: Percept = {
      tick: m.tick,
      self: {
        id: b.id, energy: b.energy, capacity: ph.capacity, age: b.age, lifespan: g.lifespan,
        depth: b.y / DISH_HEIGHT, light: light0, ground, sheltered: sheltered.has(b.id),
        land: wasAshore, uphill: uphillOf(slope), going: [b.vx, b.vy, b.vz],
      },
      food: foods.slice(0, 5),
      beings: others.slice(0, 6),
      pieces: seenPieces,
      ...(scent ? { scent } : {}),
    };
    // the nearest living vent can be smelt from far off, by anything in the water
    if (climate.ventSmell && !wasAshore) {
      let best = climate.plumeRadius * climate.ventSmell;
      for (const v of vents) {
        if (v.vigour < 0.2) continue;
        const o: [number, number, number] = [v.x - b.x, 0, v.z - b.z];
        const d = Math.hypot(o[0], o[2]);
        if (d < best) { best = d; percept.vent = { offset: o, dist: d }; }
      }
    }
    // a bloom is smelt by anything in the water, and rain by anything ashore, from less far than a vent
    if (climate.bloomSmell) {
      let best = climate.bloomSmell;
      for (const bl of live) {
        if (bl.land !== wasAshore || bl.vigour < 0.2) continue;
        const o: [number, number, number] = [bl.x - b.x, 0, bl.z - b.z];
        const d = Math.hypot(o[0], o[2]);
        if (d < best) { best = d; percept.bloom = { offset: o, dist: d, within: climate.bloomRadius * 0.6 }; }
      }
    }
    // a call or a hush is felt from far off, eyes or none; otherwise the nearest wayfarer in sight
    for (const c of calls) {
      const o: [number, number, number] = [c.x - b.x, c.y - b.y, c.z - b.z];
      const d = Math.hypot(o[0], o[1], o[2]);
      if (d > CALL_RANGE || (percept.wayfarer && percept.wayfarer.call && percept.wayfarer.dist <= d)) continue;
      percept.wayfarer = { offset: o, dist: d, call: c.sign };
    }
    if (!percept.wayfarer) {
      for (const wf of wayfarers) {
        const o: [number, number, number] = [wf.x - b.x, wf.y - b.y, wf.z - b.z];
        const d = Math.hypot(o[0], o[1], o[2]);
        if (d <= sight && (!percept.wayfarer || d < percept.wayfarer.dist)) percept.wayfarer = { offset: o, dist: d, call: 0 };
      }
    }
    // a bonded cell roams the way its whole raft does, or their wanderings would cancel out
    if (cell) percept.self.raft = rafts.head(b.id);
    // one looking for a mate seeks its kin out (see mate.ts)
    const court = courting(world, b.id);
    if (court) {
      percept.self.courting = court;
      const mate = courtTarget(world, g, others);
      if (mate) percept.mate = { offset: mate.offset, dist: mate.dist };
    }
    let work: SiteTarget | undefined;
    if (g.behaviour.build > 0 && targets.length) {
      let best = SITE_SENSE;
      for (const t of targets) {
        // (the distance across the ground is never more than the whole distance: most sites are too far to weigh)
        const tx = t.at.x - b.x, tz = t.at.z - b.z;
        if (tx * tx + tz * tz >= best * best) continue;
        if (t.site.done || hueDistance(g.hue, t.site.hue) >= KIN_DISTANCE) continue;
        const o = offsetToWork(b, ph.radius, t, wasAshore);
        const d = Math.hypot(o[0], o[1], o[2]);
        if (d >= best) continue;
        best = d;
        work = t;
        percept.site = { id: t.site.id, offset: o, dist: d } satisfies SeenSite;
      }
    }

    // A designer with a finished design sets everything else aside until it has marked it out.
    const design = world.designs.get(b.id);
    const unfounded = design?.recipe && !design.site ? design : undefined;
    if (unfounded) { work = undefined; percept.site = undefined; }

    // what its ears hear, the calls that reach it, the lanterns it sees, what it holds (see organs.ts)
    organ.sense(b, g, ph, percept, sight);
    // rising air, felt by a glider (see flight.ts)
    flight?.sense(b, percept);
    // whether it is looking for a mate, and a place its kin named (see voices.ts)
    voice.sense(b, percept);
    voice.listen(b, g);

    // --- remember, and take stock: what it knows and wants joins what it senses (see mind.ts)
    attend(world, b, lin, ph.radius, percept, mindEvents);

    // --- decide (external intent from a higher tier wins while fresh)
    const ext = externalIntents?.get(b.id);
    const tr: TickTrace | undefined = world.watch?.id === b.id ? {
      tick: m.tick, sight, percept, intent: undefined as unknown as Intent, pulls: {}, energy: b.energy,
      ledger: { fall: 0, upkeep: 0, drying: 0, moving: 0, bonds: 0, organs: 0, light: 0, raft: 0, roots: 0, food: 0, prey: 0, given: 0, full: 0 },
    } : undefined;
    if (tr) world.watch!.trace = tr;
    const intent: Intent = ext && ext.expiresTick >= m.tick ? ext : router.forTier(g.cognition.tier).decide(percept, g, rng, tr?.pulls);
    if (tr) tr.intent = intent;

    // --- move: thrust, weight, drag, then the ground (see physics.ts)
    const standing = ground < 0.08; // feet on the ground or on a structure
    // a rooted body goes nowhere; one that grips the ground or a structure is not pushed about (see organs.ts)
    const hold = organ.hold(b, ph, standing, sheltered.has(b.id));
    const thrust = hold === 'root' ? STILL : intent.thrust;
    const x0 = b.x, y0 = b.y, z0 = b.z;
    const effort = Math.min(1, Math.hypot(thrust[0], thrust[1], thrust[2]));
    const wet = submergedFraction(b.y, ph.radius);
    // tails push against water (and only flop on dry ground); legs push against whatever they stand on
    const swim = ph.thrust * wet;
    const grip = standing ? ph.walk * (1 - WET_GRIP_LOSS * wet) + TAIL_ON_LAND * ph.thrust * (1 - wet) : 0;
    const power = swim + grip;
    const push = ((swim + grip) / ph.mass) * 4;
    // a winged body flies: its weight, lift, drag and wing beats in the moving air (see flight.ts)
    const onWings = flight && !hold ? flight.fly(b, ph, thrust, wet, standing, dt) : false;
    let flying = onWings ? flight!.cost : 0;
    b.vx += thrust[0] * push * dt;
    b.vz += thrust[2] * push * dt;
    b.vy += (thrust[1] * (swim / ph.mass) * 4 + (onWings ? 0 : weightAccel(wet, ph.density))) * dt;
    const steep = Math.hypot(slope[0], slope[1]);
    if (standing && steep > MAX_WALK_SLOPE && !hold) {
      // too steep to stand on: it slides downhill
      const slide = GRAVITY * SLIDE * (1 - WET_GRIP_LOSS * wet) * Math.min(1, steep - MAX_WALK_SLOPE + 0.3) * dt;
      b.vx -= (slope[0] / steep) * slide;
      b.vz -= (slope[1] / steep) * slide;
    }
    // a body light enough to fly rises out of the water and goes with the wind
    const drifting = organ.drift(b, ph, wet, dt);
    // (a floater with wings beats them to go where the wind is not taking it)
    if (drifting && flight) { flight.drift(b, ph, thrust, dt); flying = flight.cost; }
    const high = drifting || (onWings && flight!.high);
    // (the wing has its own drag, through the air)
    const thin = WATER_DRAG * wet + (onWings ? 0 : AIR_DRAG) * (1 - wet);
    const along = Math.exp(-(thin + (standing ? GROUND_FRICTION * (1 - wet) : 0)) * dt);
    b.vx *= along; b.vz *= along;
    b.vy *= Math.exp(-thin * dt);
    let dx = b.vx * dt, dz = b.vz * dt;
    if (standing) {
      // walking uphill is slow going, and past the steepest walkable slope there is no going up at all
      const run = Math.hypot(dx, dz);
      const rise = run > 1e-6 ? groundAt(b.x + dx, b.z + dz) - g0 : 0;
      if (rise > 0) {
        const k = rise / run > MAX_WALK_SLOPE * 1.3 ? 0 : 1 / (1 + (3 * rise) / run);
        dx *= k; dz *= k;
      }
    }
    b.x += dx; b.y += b.vy * dt; b.z += dz;
    const rr = Math.hypot(b.x, b.z), lim = WORLD_RADIUS - ph.radius;
    if (rr > lim) {
      const nx = b.x / rr, nz = b.z / rr;
      b.x = nx * lim; b.z = nz * lim;
      const vn = b.vx * nx + b.vz * nz;
      if (vn > 0) { b.vx -= 1.5 * vn * nx; b.vz -= 1.5 * vn * nz; }
    }
    const x1 = b.x, z1 = b.z, g1 = groundAt(x1, z1);
    const isAshore = ashore(g1, ph.radius);
    // what is underfoot: the ground, or a structure (a walker steps up onto low ones)
    let floor = g1;
    const reach = standing && wet < 0.5 ? STEP_UP : 0.05;
    for (const p of nearPieces) {
      const top = topOf(p);
      if (top > floor && top <= b.y - ph.radius + reach && covers(p, b.x, b.z)) floor = top;
    }
    if (b.y - ph.radius <= floor) {
      // it lands: hard landings out of the water hurt
      const impact = -b.vy;
      if (impact > FALL_SAFE_SPEED && wet < 0.5) {
        b.energy -= (impact - FALL_SAFE_SPEED) * ph.mass * FALL_HARM;
        if (tr) tr.ledger.fall = -(impact - FALL_SAFE_SPEED) * ph.mass * FALL_HARM;
      }
      b.y = floor + ph.radius;
      b.vy = wet > 0.5 ? Math.abs(b.vy) * 0.3 : 0;
    }
    // structures are solid: push the being out of any piece it swam into
    for (const p of nearPieces) {
      if (!roughlyWithin(p, b.x, b.y, b.z, ph.radius) || boxGap(p, b.x, b.y, b.z) >= ph.radius) continue;
      const { dist, normal } = boxDistance(p, b.x, b.y, b.z);
      if (dist >= ph.radius) continue;
      const push = ph.radius - dist;
      b.x += normal[0] * push; b.y += normal[1] * push; b.z += normal[2] * push;
      const vn = b.vx * normal[0] + b.vy * normal[1] + b.vz * normal[2];
      if (vn < 0) { b.vx -= vn * normal[0]; b.vy -= vn * normal[1]; b.vz -= vn * normal[2]; }
    }
    // bodies are solid too: two that overlap ease each other apart (one that holds on stays put)
    if (!hold) for (const o of others) {
      const gap = ph.radius + o.radius - o.dist;
      if (gap <= 0 || o.dist < 1e-6 || dead.has(o.id)) continue;
      const k = (Math.min(gap, 0.5) * BODY_PUSH) / o.dist;
      b.x -= o.offset[0] * k; b.y -= o.offset[1] * k; b.z -= o.offset[2] * k;
    }
    // and so is a wayfarer (a player's body): beings are eased out of its way
    if (!hold) for (const wf of wayfarers) {
      const ox = b.x - wf.x, oy = b.y - wf.y, oz = b.z - wf.z;
      const d = Math.hypot(ox, oy, oz), gap = ph.radius + WAYFARER_RADIUS - d;
      if (gap <= 0 || d < 1e-6) continue;
      const k = (Math.min(gap, 0.5) * BODY_PUSH * 2) / d;
      b.x += ox * k; b.y += oy * k; b.z += oz * k;
    }
    if (hold === 'root') { b.x = x0; b.y = y0; b.z = z0; b.vx = 0; b.vy = 0; b.vz = 0; }
    // nothing is ever pushed into the ground (nor left in it: a body that takes root on the tick it grows up is lifted to its new size)
    const under = (b.x === x1 && b.z === z1 ? g1 : groundAt(b.x, b.z)) + ph.radius;
    if (b.y < under) b.y = under;
    // a flight goes on, or has come down (see flight.ts)
    flight?.after(b, ph);

    // --- metabolism
    // on land a body dries out unless armoured, and the heights are cold
    // (the land is gentler by the water and at night, harsher up high; the cold comes down in winter)
    const sun = sunAt(m.tick, b.z);
    // (in a raft only the open side of a cell dries: a crust lives where a lone cell dies. Each bond costs a little to keep.)
    const open = cell ? raftRules.crust + (1 - raftRules.crust) * cell.exposure : 1;
    // (the open air dries a body faster than the ground does; a rooted body drinks, and dries slower)
    let dry = isAshore || high
      ? LAND_DRYING * dryness(b.y - ph.radius - SEA_LEVEL, sun) * (0.4 + ph.mass) * (1 - Math.min(1, ph.armor * (cell?.armour ?? 1) * 1.5)) * open * (high ? organRules.airDrying : hold === 'root' ? organRules.rootDrink : 1)
      : 0;
    let cold = isAshore || high ? 1 + Math.max(0, b.y - snowLine(sun)) * COLD_PER_UNIT : 1;
    // (granted kinds that keep out the cold and the drying: see petition.ts)
    if (ph.perks?.warm && cold > 1) cold = 1 + (cold - 1) * (1 - PERK.most * Math.min(1, ph.perks.warm / PERK.full));
    if (ph.perks?.moist && dry > 0) dry *= 1 - PERK.most * Math.min(1, ph.perks.moist / PERK.full);
    // a cell with neighbours on its sides leaks less to the water or the air around it
    // what it is covered in (see skin.ts)
    const coat = g.skin && climate.hides ? g.skin : undefined;
    if (coat && dry > 0) dry *= skinDries(coat);
    if (coat && cold > 1) cold = 1 + (cold - 1) * skinChills(coat);
    const drag = coat && !isAshore && !high ? skinDrags(coat) : 1;
    const leak = cell ? 1 - raftRules.thrift * (1 - cell.exposure) : 1;
    const worn = climate.blight && world.blight ? blightOn(world.blight, g) : 1;
    const living = ph.upkeep * cold * pace(sun) * leak * worn * drag, moving = effort * power * 0.12 + flying, bonds = cell ? cell.bonds * raftRules.bondCost : 0, running = organ.running(b, ph, light0);
    const spent = (living + dry + moving + bonds + running) * dt;
    b.energy -= spent;
    const unlit = b.energy;
    if (tr) Object.assign(tr.ledger, { upkeep: -living * dt, drying: -dry * dt, moving: -moving * dt, bonds: -bonds * dt, organs: -running * dt });
    // light: none at night; shared with neighbours; in the water, best in a vent's plume and in the shallows;
    // on land, best on the wet low ground
    if (ph.photo > 0 && sun.light > 0) {
      const rich = isAshore ? moisture(b.y - ph.radius - SEA_LEVEL, bloomAt(b.x, b.z, live, true)) : richness(b.x, b.z, vents, live);
      // (up in the air the light is strongest, and nobody shades it)
      // (a granted shade-leaf lets light organs work in dim water and in a neighbour's shade: see petition.ts)
      const dim = ph.perks?.shade ? Math.min(1, ph.perks.shade / PERK.full) : 0;
      const shaded = dim ? shade * (1 - 0.7 * dim) : shade, depth = dim ? Math.pow(lightAt(b.y), 1 - 0.5 * dim) : lightAt(b.y);
      const light = high ? organRules.airLight * Math.max(organRules.airFloor, rich) : isAshore ? LAND_LIGHT / (1 + SHADE * shaded) : (depth * rich) / (1 + climate.shareWater * shaded);
      const could = ph.photo * sun.light * light * (1 + monumentLight(wells, b.x, b.z)) * 1.6;
      const band = bandOf(rich / 1.1);
      if (high) {
        // the sky holds only so much too, and whoever hangs highest catches it first
        const up = bandOf((b.y - Math.max(SEA_LEVEL, g1)) / (2 * organRules.airRise));
        thirst.sky[up] += could * organRules.airShare;
        b.energy += could * organRules.airShare * share.sky[up] * dt;
      }
      else {
        (isAshore ? thirst.land : thirst.sea)[band] += could;
        b.energy += could * (isAshore ? share.land : share.sea)[band] * dt;
      }
    }
    // light organs count for more at the heart of a raft and for less at its rim, for a lineage whose cells differ by place
    if (tr) tr.ledger.light = b.energy - unlit;
    if (cell) b.energy += (b.energy - unlit) * (cell.heart - 1);
    if (tr) tr.ledger.raft = b.energy - unlit - tr.ledger.light;
    // a rooted body draws from the ground it stands in, day and night
    if (hold === 'root') b.energy += organ.drink(b, ph, isAshore, roots, vents, live, thirst, share, dt);
    if (tr) tr.ledger.roots = b.energy - unlit - tr.ledger.light - tr.ledger.raft;
    // granted kinds that draw energy: from a living vent's plume in the dark water, from the stone of a structure (see petition.ts)
    if (ph.perks && (ph.perks.vent || ph.perks.stone)) {
      let gain = 0;
      if (ph.perks.vent && !isAshore && !high) {
        let plume = 0;
        for (const v of vents) {
          if (v.vigour <= 0) continue;
          const d2 = ((b.x - v.x) * (b.x - v.x) + (b.z - v.z) * (b.z - v.z)) / (climate.plumeRadius * climate.plumeRadius);
          if (d2 < 1) plume = Math.max(plume, v.vigour * (1 - d2) * (1 - d2));
        }
        gain += ph.perks.vent * PERK.ventGain * plume * (1 - Math.min(1, lightAt(b.y)));
      }
      if (ph.perks.stone && sheltered.has(b.id)) gain += ph.perks.stone * PERK.stoneGain;
      if (gain > 0) {
        b.energy += gain * dt;
        const drawn = petitionOf(world).tally.drawn;
        if (ph.perks.vent) drawn.vent = (drawn.vent ?? 0) + gain * dt;
        else drawn.stone = (drawn.stone ?? 0) + gain * dt;
      }
    }
    organ.lit(b, ph, light0);
    if (isAshore) noticeLand(b, lin, ph, b.y - SEA_LEVEL, say, once);
    // a speaker that has crossed from the water to the land, back, or into the air, says so (see voices.ts)
    voice.crossed(b, lin, ph, isAshore, high);
    const unfed = b.energy;

    // --- eat nutrients
    // (a mouth takes a mouthful whole; a body without one only soaks up what it touches)
    const taken = climate.soak ? climate.soak + (MOUTHFUL - climate.soak) * Math.min(1, ph.bite / GOOD_MOUTH) : 1;
    for (const f of foods) {
      // (from the air, only what its trailing parts reach down to)
      if (f.dist > ph.radius + 0.4 + (high ? ph.hang : 0) || eaten.has(f.id)) continue;
      eaten.add(f.id);
      if (organ.carry(b, ph, f.energy)) continue; // kept in its grip, for later or for kin
      b.energy += f.energy * taken;
      if (isAshore && !m.milestones.includes('first-land-meal') && bloomAt(b.x, b.z, live, true) > 0 && once('first-land-meal')) {
        say('land', `#${b.id} (generation ${lin.generation}) ate what the rain brought up out of dry ground. The land can feed a mouth now, not only a light organ.`, b.id);
      } else if (!isAshore && !m.milestones.includes('first-bloom-meal') && bloomAt(b.x, b.z, live, false) > 0 && once('first-bloom-meal')) {
        say('world', `#${b.id} (generation ${lin.generation}) found a bloom and fed there, far from any vent.`, b.id);
      }
    }

    if (tr) tr.ledger.food = b.energy - unfed;
    // a speaker that fed in a bloom tells of the find (see voices.ts)
    if (b.energy > unfed) voice.found(b, lin, ph, isAshore, live);
    // --- eat each other
    const grazed = b.energy;
    // (a grazer bites leaves off the nearest plant it touches, as long as it has room for them)
    const leaf = b.energy < ph.capacity ? others.find((o) => o.leaf) : undefined;
    if (leaf && leaf.dist <= ph.radius + leaf.radius + 0.35 && !dead.has(leaf.id)) {
      const plant = world.beings.get(leaf.id)!;
      const { armor, capacity } = bodies.get(leaf.id)!.pheno, leaves = Math.min(1, Math.max(0, plant.energy) / capacity);
      // (the thinner its leaves, the less in a mouthful: a plant bitten down is not worth the time, and grows back)
      const bitten = Math.min(Math.max(0, plant.energy), (climate.graze * leaves * Math.min(1, ph.bite / GOOD_MOUTH) * dt) / (1 + 3 * armor));
      plant.energy -= bitten;
      b.energy += bitten * LEAF_WORTH;
      if (bitten > 0 && once('first-grazing')) say('predation', `#${b.id} (generation ${lin.generation}) bit leaves off #${leaf.id} and left it standing. What roots in the light can feed what walks.`, b.id);
    }
    for (const o of others) {
      // a bite needs contact: the two bodies touching
      if (!o.canEatIt || o.kin || o.dist > ph.radius + o.radius + 0.35 || dead.has(o.id)) continue;
      const prey = world.beings.get(o.id)!;
      const preyPh = bodies.get(o.id)!.pheno;
      dead.add(prey.id);
      b.energy += prey.energy * 0.8 + preyPh.mass * 3;
      // a granted sting hurts what bites it (see petition.ts)
      if (preyPh.perks?.sting) { b.energy -= PERK.stingHurt * preyPh.perks.sting; petitionOf(world).tally.stung++; }
      if (flight) { flight.release(prey.id); flight.struck(b); }
      // whoever of the prey's colour saw it will know the hunter again (see voices.ts)
      voice.bitten(b, prey, bodies.get(o.id)!.genome.hue, near);
      if (once('first-predation')) say('predation', `For the first time, one being ate another: #${b.id} (generation ${lin.generation}) consumed #${prey.id}.`, b.id);
    }
    const ate = b.energy;
    if (tr) tr.ledger.prey = ate - grazed;
    // what it holds goes to hungry kin; it calls out over plenty or at a hunter; it may have come to a call (see organs.ts)
    organ.tend(b, ph, others);
    organ.call(b, g, ph, percept, b.energy > unfed);
    // the newer calls (to work, for a mate, the name of a place) and, at dusk, its song (see voices.ts)
    voice.call(b, g, ph, percept, percept.site !== undefined && percept.site.dist < ph.radius + 1.5 + buildReach(ph) && b.energy > BUILD_FED * ph.capacity);
    voice.sing(b, g, ph);
    organ.arrive(b);
    if (tr) tr.ledger.given = b.energy - ate;
    // how this tick went is what a place comes to mean (see mind.ts)
    feel(world.minds!.get(b.id)!, spent, unfed - unlit, b.energy - unfed, sun.light, dt);
    const fed = b.energy;
    b.energy = Math.min(b.energy, ph.capacity * (cell?.heart ?? 1)); // so do stores
    if (tr) tr.ledger.full = b.energy - fed;

    // --- age and death
    b.age += 1;
    if (b.energy <= 0 || b.age > g.lifespan) {
      kill(b, ph);
      continue;
    }
    if (b.age === ph.grownAt) noticeGrown(lin, say, once);

    // --- shape: a being that could design takes stock of its life; a grown one may change its own body (see shape.ts)
    if (shapeRules.on) {
      const lifeLook = (m.tick + b.id) % LIFE_EVERY === 0 && canDesign(g);
      const graftNow = shapeRules.grafts > 0 && g.behaviour.graft > 0 && ph.stage === ADULT && (m.tick + b.id) % Math.max(1, Math.round(shapeRules.graftEvery)) === 0;
      if (lifeLook || graftNow) {
        const mo: Moment = {
          hungry: b.energy < 0.4 * ph.capacity, hunted: others.some((o) => o.canEatMe && !o.kin), dry: dry > 0.25 * living, ashore: isAshore,
          dark: lightAt(b.y) < 0.15, site: percept.site !== undefined && g.behaviour.build > 0.2,
        };
        if (lifeLook) noteLife(world, b.id, mo);
        const done = graftNow ? graftLook(world, b, lin, ph, mo, rng, say, once) : undefined;
        if (done) {
          lin.genome = done.genome;
          b.energy -= done.cost;
          bodies.set(b.id, { genome: done.genome, pheno: phenotypeAt(done.genome, b.age) });
          delta.regrown.push(b.id);
        }
      }
    }

    // --- petition: a being with a mind or a voice takes stock of its troubles, and may ask at a petition place (see petition.ts)
    if (places && (m.tick + b.id) % Math.max(1, Math.round(petitionRules.look)) === 0) {
      const now = bodies.get(b.id)!;
      if (canPetition(now.genome, now.pheno)) {
        const hungry = b.energy < 0.4 * now.pheno.capacity, deep = lightAt(b.y);
        const tb: Troubles = {
          dark: hungry && !isAshore && deep < 0.15,
          shaded: hungry && now.pheno.photo > 0 && shade >= 1,
          cold: cold > 1.15,
          dry: dry > 0.25 * living,
          hunted: others.some((o) => o.canEatMe && !o.kin),
          unfed: hungry && !foods.length,
          stone: hungry && sheltered.has(b.id),
          sunk: hungry && !isAshore && now.pheno.density > 1 && b.y - now.pheno.radius - g1 < 0.3 && deep < 0.3,
          crowded: hungry && (isAshore ? landCount >= climate.landBeings : seaCount >= climate.seaBeings),
        };
        b.energy -= petitionLook(world, b, lin, now.pheno, tb, places, rng, say, once);
      }
    }

    // --- build
    if (intent.build || (unfounded && b.energy > 0.4 * ph.capacity)) {
      if (work && percept.site!.dist < ph.radius + 1.5 + buildReach(ph)) {
        // Put energy toward the next piece of the plan; it appears once it is paid for.
        const placed = workOnSite(world, work, b, g, ph, delta.piecesRemoved);
        if (placed !== undefined) {
          if (!delta.sitesChanged.includes(work.site.id)) delta.sitesChanged.push(work.site.id);
          if (placed) {
            pieceGrid.add(placed);
            delta.piecesAdded.push(placed.id);
            noticeSite(world, work.site, placed, lin, say, once);
            if (work.site.done) voice.built(work.site, near); // its people's speakers tell of it (see voices.ts)
            // the same site now wants its next piece
            const next = planOf(work.site).pieces[work.site.progress];
            if (next) { work.next = next; work.at = plannedInWorld(work.site, next); }
          }
        }
      } else {
        const taken = unfounded ?? (work ? undefined : orphans.find((d) => !d.site && hueDistance(g.hue, d.hue) < KIN_DISTANCE));
        const site = work ? undefined : foundSite(world, b, g, ph, rng, taken?.recipe);
        if (site) {
          delta.sitesChanged.push(site.id);
          if (taken) { taken.site = site.id; delta.designsChanged.push(taken.beingId); }
          const next = planOf(site).pieces[0];
          targets.push({ site, next, at: plannedInWorld(site, next) });
          if (once('first-site')) say('building', `#${b.id} (generation ${lin.generation}) marked out the first planned structure: ${describeRecipe(site.recipe)}, ${planOf(site).pieces.length} pieces in all. Its kin can build it together.`, b.id);
        } else if (percept.self.ground < 1.5) {
          const placed = layPiece(world, pieceGrid, b, g, ph, rng);
          if (placed) {
            delta.piecesAdded.push(placed.id);
            noticeBuilding(world, placed, lin, say, once);
          }
        }
      }
    }

    // --- divide
    // (only a grown body divides)
    if (intent.reproduce && b.age > 40 && ph.stage === ADULT && b.energy >= 0.3 * ph.capacity) ready.push({ parent: b, ashore: isAshore, lin, design, ph: bodies.get(b.id)!.pheno });
  }
  world.thirst = thirst;
  organ.finish();
  flight?.finish();

  // Bonds: the dead let go, energy evens out across each bond, and the bonds hold their cells together.
  rafts.settle(dead, dt, say, once);

  // The water and the land each hold only so many. When more are ready to divide than
  // there is room for, chance decides among them (not who happened to be born first).
  const births: { parent: Being; ashore: boolean; lineage: Lineage; energy: number; other?: Being; hybrid?: boolean; fed: number; to?: { x: number; z: number } }[] = [];
  /**
   * A young one cast off to be carried (the `cast` gene): where it comes down, 'lost' if that is nowhere it
   * can live, or undefined if it is not cast off and settles by its parent as usual. On land it goes downwind
   * like a seed; in the water it goes with the current, any way, but never across dry land.
   */
  const carriedFrom = (parent: Being, g: Genome, isAshore: boolean): { x: number; z: number } | 'lost' | undefined => {
    if (!climate.carry || rng() >= g.behaviour.cast) return undefined;
    const radius = phenotypeAt(g, 0).radius;
    const wind = isAshore ? windAt(m.tick * TICK_SECONDS) : undefined;
    for (let tries = 0; tries < 3; tries++) {
      const a = wind ? Math.atan2(wind[1], wind[0]) + gauss(rng) * 0.6 : rng() * Math.PI * 2;
      const d = CARRY_LEAST + -Math.log(1 - rng()) * climate.carry;
      const x = parent.x + Math.cos(a) * d, z = parent.z + Math.sin(a) * d;
      if (Math.hypot(x, z) > WORLD_RADIUS - 1 || ashore(groundAt(x, z), radius) !== isAshore) continue;
      let blocked = false;
      if (!isAshore) for (let k = 1; k < 4 && !blocked; k++) blocked = ashore(groundAt(parent.x + (x - parent.x) * k / 4, parent.z + (z - parent.z) * k / 4), radius);
      if (!blocked) return { x, z };
    }
    return 'lost';
  };
  /**
   * Is there room for a young one here? The more others of its realm already live within `roomRange`,
   * the less likely it takes (its parent's own raft is one body, and does not crowd it). Chance decides.
   */
  let roomTries = 0;
  const roomScratch: Being[] = [];
  const roomAt = (at: { x: number; z: number }, isAshore: boolean, parentId: number, mateId: number): boolean => {
    if (!climate.room) return true;
    roomTries++;
    const raft = rafts.head(parentId);
    let crowd = 0;
    for (const o of beingGrid.within(at.x, at.z, climate.roomRange, roomScratch)) {
      if (o.id === parentId || o.id === mateId || landed.has(o.id) !== isAshore || rafts.head(o.id) === raft) continue;
      crowd++;
    }
    const k = crowd / climate.room;
    return rng() < 1 / (1 + k * k);
  };
  for (let i = ready.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [ready[i], ready[j]] = [ready[j], ready[i]];
  }
  // Some look for a mate instead of dividing alone: who pairs with whom, and who is still waiting (see mate.ts).
  const mating = matesOf(world);
  // (whether two count each other as kin: by colour, and by song for those that trust songs; see song.ts)
  const kinOf = (a: number, c: number) => { const x = bodies.get(a)!, y = bodies.get(c)!; return isKin(x.genome, x.pheno, y.genome, y.pheno); };
  // (a parent waiting to hear how its young should be designed waits, as one waiting for a mate does: see shape.ts)
  const waiting = (id: number) => { const x = world.broods?.get(id); return !!x && !x.answered; };
  for (const what of pairUp(world, ready.filter((r) => !dead.has(r.parent.id) && !waiting(r.parent.id)), (id) => bodies.get(id)!.pheno.radius, rng, kinOf)) {
    const { parent, ashore: isAshore, lin, design, ph: parentPh } = 'alone' in what ? what.alone : what.pair[0];
    if (isAshore ? landCount >= climate.landBeings : seaCount >= climate.seaBeings) continue;
    // Some young are cast off to be carried far; and wherever a young one comes to rest it needs room to take.
    if (roomTries >= ROOM_TRIES) continue;
    const to = carriedFrom(parent, lin.genome, isAshore);
    if (to === 'lost') {
      // it came down where it cannot live: the parent is out what the journey costs
      parent.energy -= Math.min(parent.energy * 0.45, phenotypeAt(lin.genome, 0).capacity) * climate.carryCost;
      continue;
    }
    if (!roomAt(to ?? parent, isAshore, parent.id, 'pair' in what ? what.pair[1].parent.id : 0)) continue;
    // a parent with a lobe may design its young instead of copying itself (see shape.ts)
    const shaped = 'alone' in what ? designFor(world, parent, lin, parentPh, rng) : undefined;
    if (shaped === 'wait') continue;
    if (isAshore) landCount++;
    else seaCount++;
    const fed = Math.min(1, Math.max(0, parent.energy / parentPh.capacity));
    // a designer's offspring inherit its design in place of the plan it was born with
    const g = lin.genome;
    const mine = design?.recipe ? { ...g, recipe: design.recipe } : g;
    if ('pair' in what) {
      // the young of two: built from both, paid for by both, born between them
      // (a plan comes whole from one parent, but a designer's own design is always handed on, whoever it mates with)
      const mate = what.pair[1], mg = mate.lin.genome;
      const crossed = crossover(g, mg, rng), designed = design?.recipe ?? mate.design?.recipe;
      const childGenome = mutate(designed ? { ...crossed, recipe: designed } : crossed, rng);
      childGenome.birth = birthOf(g, mg, mate.parent.id, what.hybrid);
      const { energy, each } = shareOf(parent, mate.parent, phenotypeAt(childGenome, 0).capacity, what.hybrid);
      parent.energy -= each;
      mate.parent.energy -= each;
      wed(world, what, say, once);
      births.push({ parent, other: mate.parent, hybrid: what.hybrid, ashore: isAshore, energy: to ? energy * (1 - climate.carryCost) : energy, fed, to, lineage: { beingId: 0, parentId: parent.id, generation: Math.max(lin.generation, mate.lin.generation) + 1, born: m.tick, genome: childGenome } });
      continue;
    }
    const childGenome = shaped ? designYoung(mine, shaped, parent.id) : mutate(mine, rng);
    // The child gets 45% and a ninth as much again is lost to the division: for a small body that leaves the parent 45%.
    // A newborn is a larva and takes no more than a larva can hold, so a big body keeps the rest and can bud again soon.
    const energy = Math.min(parent.energy * 0.45, phenotypeAt(childGenome, 0).capacity);
    parent.energy -= energy / 0.9;
    forgetSeeking(world, parent.id);
    mating.tally.divided++;
    births.push({ parent, ashore: isAshore, energy: to ? energy * (1 - climate.carryCost) : energy, fed, to, lineage: { beingId: 0, parentId: parent.id, generation: lin.generation + 1, born: m.tick, genome: childGenome } });
  }

  // 4. Apply deaths, eaten food and births.
  for (const id of eaten) {
    world.food.delete(id);
    delta.foodRemoved.push(id);
  }
  for (const id of dead) {
    if (world.madeMem?.frames) noteDeath(world, id); // a fresh core by a rising frame (see made.ts)
    world.beings.delete(id);
    world.lineage.delete(id);
    world.minds?.delete(id);
    world.shape?.lives.delete(id);
    forgetPetitioner(world, id);
    organ.release(id);
    voice.release(id);
    delta.died.push(id);
  }
  for (const { parent, other, hybrid, ashore: bornAshore, lineage, energy: given, fed, to } of births) {
    const id = m.nextId++;
    lineage.beingId = id;
    let energy = given;
    // in water the young bud off beside the parent; on land they are carried further, like seeds
    // (a young of two is born between them, in the water close by)
    const scatter = (bornAshore ? LAND_SCATTER : other ? 0.3 : 0.6) * organ.scatter(parent); // (a rooted parent casts its young further)
    // ...unless the bud does not let go: then it stays bonded beside its parent, where the raft's genes put it (see raft.ts)
    // (one that was cast off has let go already)
    const held = to ? undefined : rafts.hold(parent, world.lineage.get(parent.id)!.genome, lineage.genome, rng);
    // which of its bodies it grows, if its genome has more than one: by its parent's cues (see shape.ts)
    if (lineage.genome.castes && !lineage.genome.caste) {
      const g0 = lineage.genome;
      lineage.genome = casteYoung(world, g0, { fed, land: bornAshore, held: !!held, share: kinShares(world, parent, g0.castes!, near) }, rng, say, once, () => `#${id} (generation ${lineage.generation})`, id);
      // (a larva takes what it can hold, no more: a smaller caste starts with less)
      if (lineage.genome !== g0) energy = Math.min(energy, phenotypeAt(lineage.genome, 0).capacity);
    }
    // a new kind waiting for its first bearer: the petitioner's people's next young is it (see petition.ts)
    if (world.petition?.first) {
      const g1 = lineage.genome;
      lineage.genome = firstBearer(world, world.lineage.get(parent.id)!.genome.hue, g1, id, say);
      if (lineage.genome !== g1) energy = Math.min(energy, phenotypeAt(lineage.genome, 0).capacity);
    }
    const cx = other ? (parent.x + other.x) / 2 : parent.x, cz = other ? (parent.z + other.z) / 2 : parent.z;
    let x = to ? to.x : held ? held.x : cx + gauss(rng) * scatter, z = to ? to.z : held ? held.z : cz + gauss(rng) * scatter;
    const far = Math.hypot(x, z);
    if (far > WORLD_RADIUS - 1) { x *= (WORLD_RADIUS - 1) / far; z *= (WORLD_RADIUS - 1) / far; }
    const g = groundAt(x, z), radius = phenotypeAt(lineage.genome, 0).radius;
    const py = other && !held ? (parent.y + other.y) / 2 : parent.y;
    const y = ashore(g, radius) ? g + radius : Math.min(Math.max(py + (held ? 0 : gauss(rng) * 0.3), g + radius), SEA_LEVEL - radius);
    if (to && once(bornAshore ? 'first-seed-carried' : 'first-bud-carried')) {
      const far = Math.round(Math.hypot(to.x - parent.x, to.z - parent.z));
      say(bornAshore ? 'land' : 'world', bornAshore
        ? `A young one was carried off on the wind: #${id} (generation ${lineage.generation}) came down ${far} units from its parent, in ${compass(x, z)}. Where there is room, such a one takes.`
        : `A bud went with the current: #${id} (generation ${lineage.generation}) came to rest ${far} units from its parent, in ${compass(x, z)}.`, id);
    }
    if (bornAshore && ashore(g, radius) && once('first-land-birth')) {
      say('land', `Life is reproducing out of the water: #${id} (generation ${lineage.generation}) was born on dry land.`, id);
    }
    world.beings.set(id, {
      id,
      x, y, z,
      // a free bud is pushed off the other way; a bonded one goes along with its parent
      vx: held ? parent.vx : -parent.vx, vy: held ? parent.vy : -parent.vy, vz: held ? parent.vz : -parent.vz,
      energy, age: 0,
    });
    world.lineage.set(id, lineage);
    inherit(world, parent.id, { id, x, y, z }, lineage.genome, other?.id);
    delta.mindsChanged.push(id);
    delta.born.push(id);
    if (held) rafts.noticeBond(rafts.attach(parent.id, id, held), say, once);
    noticeMilestones(world, lineage, say, once);
    noticeBirth(lineage, other?.id, !!hybrid, say, once);
    if (lineage.genome.birth?.designed) bornDesigned(world, parent, lineage, say, once);
  }
  // Nor did a bond made and broken within it.
  if (delta.bondsAdded.length && delta.bondsRemoved.length) {
    const added = new Set(delta.bondsAdded);
    const transient = new Set(delta.bondsRemoved.filter((id) => added.has(id)));
    delta.bondsAdded = delta.bondsAdded.filter((id) => !transient.has(id));
    delta.bondsRemoved = delta.bondsRemoved.filter((id) => !transient.has(id));
  }
  // Food that appeared and was eaten within this same tick never existed outside it.
  if (delta.foodRemoved.length && delta.foodAdded.length) {
    const added = new Set(delta.foodAdded);
    const transient = new Set(delta.foodRemoved.filter((id) => added.has(id)));
    delta.foodAdded = delta.foodAdded.filter((id) => !transient.has(id));
    delta.foodRemoved = delta.foodRemoved.filter((id) => !transient.has(id));
  }

  // 5. Weathering: pieces with nothing resting on them crumble with age, and the
  // oldest go first when there are too many. Structures last while they keep growing.
  // Planned structures are kept while they are being worked on, and for a long
  // while once finished. An abandoned plan is forgotten and its pieces weather.
  if (m.tick % 10 === 0) {
    for (const site of world.sites.values()) {
      let gone = site.done ? m.tick - site.done > MONUMENT_TICKS : m.tick - site.lastWorked > SITE_ABANDON;
      // if the ground is no longer where the structure was founded (the land was remade), it is lost
      const first = world.pieces.get(site.pieceIds[0] ?? 0), planned = planOf(site).pieces[0];
      if (first && planned && Math.abs(first.y - plannedInWorld(site, planned).y) > HANGING) gone = true;
      if (!gone) continue;
      world.sites.delete(site.id);
      delta.sitesRemoved.push(site.id);
    }
    // Room for only so many monuments: the slightest give way first, then the oldest.
    const standing = [...world.sites.values()].filter((s) => s.done && !s.recipe.made);
    const drop = (site: Site) => {
      standing.splice(standing.indexOf(site), 1);
      world.sites.delete(site.id);
      delta.sitesRemoved.push(site.id);
    };
    while (standing.length > MAX_MONUMENTS) {
      drop(standing.reduce((a, c) => (c.pieceIds.length - a.pieceIds.length || c.done - a.done) < 0 ? c : a));
    }
    while (standing.length > 1 && standing.reduce((n, s) => n + s.pieceIds.length, 0) > MAX_PIECES * MONUMENT_SHARE) {
      drop(standing.reduce((a, c) => (c.done < a.done ? c : a)));
    }
  }
  if (world.pieces.size && m.tick % 10 === 0) {
    // a piece that rests on the ground falls apart if the ground is no longer under it
    const founded = new Set<number>();
    for (const site of world.sites.values()) for (const id of site.pieceIds) founded.add(id);
    for (const p of world.pieces.values()) {
      if (p.restsOn || founded.has(p.id) || p.y - p.sy / 2 - groundAt(p.x, p.z) <= HANGING) continue;
      world.pieces.delete(p.id);
      delta.piecesRemoved.push(p.id);
    }
  }
  if (world.pieces.size && (m.tick % 10 === 0 || world.pieces.size > MAX_PIECES)) {
    const loadBearing = new Set<number>();
    for (const p of world.pieces.values()) if (p.restsOn) loadBearing.add(p.restsOn);
    for (const site of world.sites.values()) for (const id of site.pieceIds) loadBearing.add(id);
    const loose = [...world.pieces.values()].filter((p) => !loadBearing.has(p.id)).sort((a, c) => a.placed - c.placed || a.id - c.id);
    let excess = world.pieces.size - MAX_PIECES;
    for (const p of loose) {
      if (excess <= 0 && m.tick - p.placed < PIECE_WEATHERING) break;
      world.pieces.delete(p.id);
      delta.piecesRemoved.push(p.id);
      excess--;
    }
  }

  // 6. Thought: now and then one being designs a plan of its own.
  const thought = stepDesigns(world, rng, say);
  for (const id of thought.changed) if (!delta.designsChanged.includes(id)) delta.designsChanged.push(id);
  delta.designsRemoved.push(...thought.removed);
  // Questions beings put to minds outside the tick: begun, closed unanswered, cleared away.
  const asked = stepThoughts(world);
  delta.thoughtsChanged.push(...asked.changed);
  delta.thoughtsRemoved.push(...asked.removed);
  // Speakers' words: those no language model put better in time go in as the speakers' own (see voices.ts).
  const spoken = stepSpeeches(world, say);
  delta.speechesChanged.push(...spoken.changed);
  delta.speechesRemoved.push(...spoken.removed);
  // Designs put to a language model: closed unanswered (the parent's own design stands), cleared away (see shape.ts).
  const brooded = stepBroods(world);
  delta.broodsChanged.push(...brooded.changed);
  delta.broodsRemoved.push(...brooded.removed);
  stepShape(world);
  noticeCastes(world, say, once);
  // Petitions: answered by the hidden rules if no mind outside the tick did in time; grants counted, and forgotten kinds fade (see petition.ts).
  if (world.petitions?.size || world.grants?.length || world.petitionsChanged?.length) {
    const asked = stepPetitions(world, rng, say, once);
    delta.petitionsChanged.push(...asked.changed);
    delta.petitionsRemoved.push(...asked.removed);
    delta.grantsChanged.push(...asked.grants);
  }

  // The Made: frames that are complete wake, the Made walk, bask or feed, work, copy themselves and wear (see made.ts).
  if (madeRules.on) stepMade(world, delta, say, once);

  // Now and then: has a lineage's display grown bold? (see mate.ts)
  noticeDisplays(world, say, once);

  // 7. Life finds a way: if the sea is nearly empty, new cells arise spontaneously.
  let swimmers = 0;
  for (const b of world.beings.values()) if (!landed.has(b.id)) swimmers++;
  if (climate.respawn && swimmers < MIN_BEINGS) {
    const fresh = MIN_BEINGS * 2 - swimmers;
    for (let i = 0; i < fresh; i++) delta.born.push(spawnPrimordial(world, rng));
    say('extinction', `Life nearly vanished from the sea. ${fresh} new cells arose spontaneously from the water.`);
  }
  if (seaCount >= climate.seaBeings && once(`boom-${Math.floor(m.tick / 6000)}`)) {
    say('boom', `The sea is full: ${seaCount} beings are competing for space.`);
  }
  if (landCount >= climate.landBeings && once(`land-boom-${Math.floor(m.tick / 6000)}`)) {
    say('boom', `The land is full: ${landCount} beings are competing for light and room.`);
  }
  return delta;
}

// ------------------------------------------------------------ building

/**
 * Lay a piece in this being's style beneath it. The piece settles on the
 * highest surface under its footprint. Returns undefined if the being can't
 * afford it, isn't close enough to the surface, or it would poke out of the dish.
 */
function layPiece(world: World, grid: Grid<Piece>, b: Being, g: Genome, ph: Phenotype, rng: Rng): Piece | undefined {
  const st = g.style;
  const sx = st.w, sy = st.h, sz = st.shape === 'column' ? st.w : st.d;
  const cost = (PIECE_COST + PIECE_COST_PER_VOLUME * sx * sy * sz) * buildCost(ph); // (hands make it cheaper)
  if (b.energy < cost * 2) return undefined;
  const reach = Math.hypot(sx, sz) / 2;
  let x = b.x, z = b.z;
  const r = Math.hypot(x, z);
  if (r > WORLD_RADIUS - reach - 0.2) {
    x *= (WORLD_RADIUS - reach - 0.2) / r;
    z *= (WORLD_RADIUS - reach - 0.2) / r;
  }
  const floor = groundAt(x, z);
  // A marked-out site is kept clear: nothing is dropped on it or on the structure standing there.
  for (const s of world.sites.values()) {
    if (Math.hypot(s.x - x, s.z - z) < planOf(s).radius + reach) return undefined;
  }
  const near = grid.near(x, z, reach + PIECE_REACH);
  // Facing: blend the swimming direction with the piece below, then turn.
  const heading = Math.hypot(b.vx, b.vz) > 0.05 ? Math.atan2(b.vx, b.vz) : rng() * Math.PI * 2;
  let yaw = heading;
  const probe = restingPlace(near, x, z, heading, sx, sz, floor);
  if (probe.on) yaw = heading + angleDiff(yawOf(probe.on), heading) * st.align;
  yaw += st.turn;
  const { base, on } = restingPlace(near, x, z, yaw, sx, sz, floor);
  if (b.y - ph.radius - base > 1.6) return undefined; // too far above the surface to place it
  // under water structures can't break the surface (yet); on land they stop well short of the sky
  if (base + sy > (floor < SEA_LEVEL ? SEA_LEVEL : floor + MAX_BUILD_HEIGHT)) return undefined;
  b.energy -= cost;
  const piece: Piece = {
    id: world.meta.nextId++, shape: st.shape,
    x, y: base + sy / 2, z, ...yawQuat(yaw), sx, sy, sz,
    hue: g.hue, builderId: b.id, placed: world.meta.tick, restsOn: on?.id ?? 0,
  };
  world.pieces.set(piece.id, piece);
  grid.add(piece);
  // Nutrients the piece landed on or boxed in are pushed up onto the structure.
  const around = grid.near(x, z, reach + PIECE_REACH + 1);
  for (const f of world.food.values()) {
    if (Math.abs(f.x - x) > reach + 1 || Math.abs(f.z - z) > reach + 1) continue;
    f.y = clearOfStructures(around, f.x, f.y, f.z);
  }
  // The builder ends up on top of what it just laid, not inside it.
  if (b.y - ph.radius < base + sy) b.y = base + sy + ph.radius;
  return piece;
}

// ------------------------------------------------------------ planned structures

interface SiteTarget {
  site: Site;
  next: Planned;
  at: { x: number; y: number; z: number; yaw: number };
}

/**
 * A being with a recipe may mark out a site for it on the floor beneath it,
 * from whatever height it lives at: the plan is expanded there, facing the way
 * it swims. (Lineages that live up in the light never visit the floor on their
 * own, so a site that could only be founded down there was never founded.)
 * Returns undefined
 * if it has no recipe, there is no room, or enough is being built already.
 */
function foundSite(world: World, b: Being, g: Genome, ph: Phenotype, rng: Rng, designed?: Recipe): Site | undefined {
  const recipe = designed ?? g.recipe;
  if (!recipe || (!designed && rng() > 0.25)) return undefined;
  if (!roomForSite(world.sites.values(), g.hue)) return undefined;
  const plan = expandRecipe(recipe, PLAN_HEIGHT);
  if (plan.pieces.length < 3) return undefined; // one or two pieces is not a structure
  // The floor beneath it if that is free, otherwise the nearest of a few spots around that is.
  const free = (x: number, z: number) => {
    if (Math.hypot(x, z) + plan.radius > WORLD_RADIUS - 0.5) return false;
    if (!levelEnough(x, z, plan.radius)) return false;
    for (const s of world.sites.values()) {
      if (Math.hypot(s.x - x, s.z - z) < plan.radius + planOf(s).radius + 1) return false;
    }
    return true;
  };
  let x = b.x, z = b.z;
  for (let tries = 0; !free(x, z); tries++) {
    // a design is worth a longer search: after the spots nearby, anywhere there is room
    if (tries >= (designed ? 60 : 8)) return undefined;
    if (tries < 8) {
      const a = rng() * Math.PI * 2, r = (plan.radius + 2) * (1 + tries * 0.5);
      x = b.x + Math.cos(a) * r;
      z = b.z + Math.sin(a) * r;
    } else {
      // a design thought up ashore is built ashore, one from the sea on the seabed
      const land = groundAt(b.x, b.z) >= SEA_LEVEL - 1;
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ((land ? LAND_SITE_RADIUS : DISH_RADIUS) - plan.radius - 0.5);
      const tx = Math.cos(a) * r, tz = Math.sin(a) * r;
      if (land && groundAt(tx, tz) < SEA_LEVEL + 0.3) continue; // a lake or the sea: look again
      x = tx;
      z = tz;
    }
  }
  const site: Site = {
    id: world.meta.nextId++, x, z,
    yaw: Math.hypot(b.vx, b.vz) > 0.05 ? Math.atan2(b.vx, b.vz) : rng() * Math.PI * 2,
    hue: g.hue, founderId: b.id, founded: world.meta.tick, recipe,
    progress: 0, funded: 0, lastWorked: world.meta.tick, done: 0, pieceIds: [],
  };
  world.sites.set(site.id, site);
  return site;
}

/** From a being to where it must be to work on a site's next piece: just above where the piece will go. */
function offsetToWork(b: Pick<Being, 'x' | 'y' | 'z'>, radius: number, t: Pick<SiteTarget, 'next' | 'at'>, isAshore: boolean): [number, number, number] {
  const o: [number, number, number] = [t.at.x - b.x, t.at.y + t.next.sy / 2 + radius - b.y, t.at.z - b.z];
  // a walker can't rise to its work: on land it raises the piece from the foot of the structure
  if (isAshore && t.at.y > SEA_LEVEL - 1) o[1] = 0;
  return o;
}

/** What a being is doing about the plan it carries, or what stops it. */
export type PlanState =
  | { state: 'none' | 'no-urge' | 'looking' | 'no-room' }
  | { state: 'hungry'; fed: number }
  | { state: 'working' | 'heading' | 'stranded'; site: Site; dist: number };

/** A body with less push than this for its mass barely moves: it gets nowhere in a lifetime. */
export const CAN_MOVE = 0.15;

/**
 * Why a being with a plan is or is not building, read from the rules the world goes by:
 * it needs an urge to build, to be well fed, a structure of its kin in reach (or room in
 * the world to mark out its own), and a body that can get there.
 */
export function planStateOf(b: Pick<Being, 'x' | 'y' | 'z' | 'energy'>, g: Genome, sites: Iterable<Site>): PlanState {
  if (!g.recipe) return { state: 'none' };
  if (g.behaviour.build <= 0) return { state: 'no-urge' };
  const ph = phenotype(g);
  const fed = b.energy / ph.capacity;
  if (fed <= BUILD_FED) return { state: 'hungry', fed };
  const isAshore = onLand(b, g);
  const all = [...sites];
  let best = SITE_SENSE, found: Site | undefined;
  for (const site of all) {
    if (site.done || hueDistance(g.hue, site.hue) >= KIN_DISTANCE) continue;
    const next = planOf(site).pieces[site.progress];
    if (!next) continue;
    const o = offsetToWork(b, ph.radius, { next, at: plannedInWorld(site, next) }, isAshore);
    const d = Math.hypot(o[0], o[1], o[2]);
    if (d < best) { best = d; found = site; }
  }
  if (found) {
    if (best < ph.radius + 1.5) return { state: 'working', site: found, dist: best };
    const push = (isAshore ? ph.walk : ph.thrust) / ph.mass;
    return { state: push > CAN_MOVE ? 'heading' : 'stranded', site: found, dist: best };
  }
  return { state: roomForSite(all, g.hue) ? 'looking' : 'no-room' };
}

/** Whether one more structure may be begun by a being of this colour: the world holds only so many unfinished, and each people only its share. */
export function roomForSite(sites: Iterable<Site>, hue: number): boolean {
  let active = 0, kin = 0;
  for (const s of sites) {
    if (s.done) continue;
    active++;
    if (hueDistance(hue, s.hue) < KIN_DISTANCE) kin++;
  }
  return active < MAX_SITES && kin < SITES_PER_KIN;
}

/** Builders mark out sites on ground that is close to level across the footprint. */
export const SITE_MAX_SLOPE = 1.5;
export function levelEnough(x: number, z: number, radius: number): boolean {
  const c = groundAt(x, z);
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    if (Math.abs(groundAt(x + Math.cos(a) * radius, z + Math.sin(a) * radius) - c) > SITE_MAX_SLOPE) return false;
  }
  return true;
}

/**
 * Put spare energy toward the next piece of a site. Big pieces take several
 * visits, or several builders. Returns the piece if this finished paying for
 * it, null if energy went in but more is needed, undefined if the being had
 * none to spare.
 */
function workOnSite(world: World, t: SiteTarget, b: Being, g: Genome, ph: Phenotype, cleared: number[]): Piece | null | undefined {
  const { site, next, at } = t;
  const cost = pieceCost(next.sx, next.sy, next.sz, next.shape);
  // a builder with a grip pays less for the same piece (see organs.ts)
  const pays = buildCost(ph);
  const give = Math.min((cost - site.funded) * pays, b.energy - 0.3 * ph.capacity);
  if (give <= 0.05) return undefined;
  b.energy -= give;
  site.funded += give / pays;
  site.lastWorked = world.meta.tick;
  // The site takes on the colour of those who work on it, so it stays their kin's as the lineage drifts.
  site.hue = (site.hue + (((g.hue - site.hue + 1.5) % 1) - 0.5) * 0.15 + 1) % 1;
  if (site.funded < cost - 1e-6) return null;
  const piece: Piece = {
    id: world.meta.nextId++, shape: next.shape,
    x: at.x, y: at.y, z: at.z, ...yawQuat(at.yaw), sx: next.sx, sy: next.sy, sz: next.sz,
    hue: site.hue, builderId: b.id, placed: world.meta.tick, restsOn: next.on >= 0 ? site.pieceIds[next.on] ?? 0 : 0,
  };
  clearFor(world, piece, cleared);
  world.pieces.set(piece.id, piece);
  site.pieceIds.push(piece.id);
  site.progress += 1;
  site.funded = 0;
  if (site.progress >= planOf(site).pieces.length) {
    site.done = world.meta.tick;
    repayBuilders(world, site);
  }
  // Nutrients the piece boxed in come out on top of it.
  const reach = Math.hypot(next.sx, next.sz) / 2 + 1;
  for (const f of world.food.values()) {
    if (Math.abs(f.x - at.x) > reach || Math.abs(f.z - at.z) > reach) continue;
    f.y = clearOfStructures([piece], f.x, f.y, f.z);
  }
  return piece;
}

/**
 * Energy put toward a site's next pieces by something that is not a living builder (a Made, at
 * its people's site or its own foundry frame: see made.ts). It works like any builder, with energy
 * of its own and no lineage, so the site keeps its colour. Returns the energy used.
 */
export function lendToSite(world: World, site: Site, energy: number, builderId: number, delta: StepDelta): number {
  let left = energy;
  while (left > 0.05 && !site.done) {
    const next = planOf(site).pieces[site.progress];
    if (!next) break;
    const at = plannedInWorld(site, next);
    // a builder never gives 0.05 or less (workOnSite), so never leave a sliver that small behind, and
    // take one already left by paying a little over it
    const need = pieceCost(next.sx, next.sy, next.sz, next.shape) - site.funded;
    if (need <= 0.05) site.funded -= 0.06 - need;
    let offer = left;
    if (offer < need && need - offer <= 0.05) offer = need - 0.06;
    if (offer <= 0.05) break;
    const hands = { id: builderId, x: at.x, y: at.y, z: at.z, vx: 0, vy: 0, vz: 0, energy: offer, age: 0 };
    const placed = workOnSite(world, { site, next, at }, hands, { hue: site.hue } as Genome, { capacity: 0 } as Phenotype, delta.piecesRemoved);
    if (placed === undefined) break;
    left -= offer - hands.energy;
    if (!delta.sitesChanged.includes(site.id)) delta.sitesChanged.push(site.id);
    if (!placed) break;
    delta.piecesAdded.push(placed.id);
  }
  return energy - left;
}

/** Share out the bounty for a finished structure among the living beings that laid its pieces. */
function repayBuilders(world: World, site: Site) {
  const plan = planOf(site).pieces;
  const n = plan.length;
  const cost = plan.reduce((sum, p) => sum + pieceCost(p.sx, p.sy, p.sz, p.shape), 0);
  const perPiece = (cost * BOUNTY_RETURN) / n + BOUNTY_PER_PIECE * n;
  for (const id of site.pieceIds) {
    const builder = world.beings.get(world.pieces.get(id)?.builderId ?? 0);
    if (builder) builder.energy += perPiece;
  }
}

/**
 * Two pieces can't occupy the same space. Before a planned piece goes in,
 * loose pieces in its way are cleared, along with anything that was resting
 * on them. Pieces of planned structures are never cleared.
 */
function clearFor(world: World, piece: Piece, cleared: number[]) {
  const kept = new Set<number>();
  for (const s of world.sites.values()) for (const id of s.pieceIds) kept.add(id);
  const gone = new Set<number>();
  const reach = Math.hypot(piece.sx, piece.sy, piece.sz) / 2 + PIECE_REACH + 1;
  for (const q of world.pieces.values()) {
    if (kept.has(q.id) || Math.abs(q.x - piece.x) > reach || Math.abs(q.z - piece.z) > reach) continue;
    if (overlaps(piece, q)) gone.add(q.id);
  }
  if (!gone.size) return;
  for (let grew = true; grew; ) {
    grew = false;
    for (const q of world.pieces.values()) {
      if (q.restsOn && gone.has(q.restsOn) && !gone.has(q.id) && !kept.has(q.id)) {
        gone.add(q.id);
        grew = true;
      }
    }
  }
  for (const id of gone) {
    world.pieces.delete(id);
    cleared.push(id);
  }
}

function noticeSite(
  world: World,
  site: Site,
  piece: Piece,
  lin: Lineage,
  say: (k: ChronicleEntry['kind'], t: string, id?: number) => void,
  once: (k: string) => boolean,
) {
  if (piece.builderId !== site.founderId && once('first-site-shared')) {
    say('building', `A plan is being carried out by more than its author: #${lin.beingId} added a piece to the structure marked out by #${site.founderId}.`, lin.beingId);
  }
  if (!site.done || site.recipe.made) return; // a Made's frame wakes instead (see made.ts)
  const plan = planOf(site);
  const builders = new Set<number>();
  for (const id of site.pieceIds) {
    const p = world.pieces.get(id);
    if (p) builders.add(p.builderId);
  }
  const dry = siteBase(site) >= SEA_LEVEL;
  const what = `${site.recipe.name ? `${titleOf(site.recipe)}, ` : ''}${describeRecipe(site.recipe)} of ${plan.pieces.length} pieces, ${plan.height.toFixed(1)} units tall`;
  if (dry && once('first-land-site-done')) {
    say('land', `The first planned structure on dry land stands complete: ${what}, ${(siteBase(site) - SEA_LEVEL).toFixed(0)} units above the sea.`, lin.beingId);
    return;
  }
  const who = builders.size > 1 ? `${builders.size} relatives` : `#${lin.beingId} alone`;
  const took = Math.round(((world.meta.tick - site.founded) * TICK_SECONDS) / 60);
  if (once('first-site-done')) say('building', `The first planned structure stands complete: ${what}, raised by ${who} in ${took || 'under 1'} min.`, lin.beingId);
  else if (plan.pieces.length >= 8) say('building', `A structure was completed: ${what}, raised by ${who}.`, lin.beingId);
}

const HEIGHT_MARKS = [2, 4, 7, 10, 13];

function noticeBuilding(
  world: World,
  piece: Piece,
  lin: Lineage,
  say: (k: ChronicleEntry['kind'], t: string, id?: number) => void,
  once: (k: string) => boolean,
) {
  const floor = groundAt(piece.x, piece.z);
  if (once('first-piece')) say('building', `#${lin.beingId} (generation ${lin.generation}) laid the first building piece on the ${floor < SEA_LEVEL ? 'seabed' : 'land'}.`, lin.beingId);
  if (floor >= SEA_LEVEL && once('first-land-piece')) say('land', `Building has left the water: #${lin.beingId} (generation ${lin.generation}) laid the first piece on dry land.`, lin.beingId);
  if (piece.restsOn) {
    const below = world.pieces.get(piece.restsOn);
    if (once('first-stack')) say('building', `For the first time, a piece was stacked on another: #${lin.beingId} built on top of ${below && below.builderId === lin.beingId ? 'its own work' : 'work by another being'}.`, lin.beingId);
    if (below && below.builderId !== lin.beingId && hueDistance(below.hue, piece.hue) < KIN_DISTANCE && once('first-shared')) {
      say('building', `Relatives are building together: #${lin.beingId} stacked a piece on one laid by its kin #${below.builderId}.`, lin.beingId);
    }
  }
  const top = topOf(piece) - floor;
  for (const mark of HEIGHT_MARKS) {
    if (top >= mark && once(`height-${mark}`)) say('building', `A structure reached ${mark} units tall, raised by #${lin.beingId} (generation ${lin.generation}).`, lin.beingId);
  }
}

const ALTITUDE_MARKS = [5, 12, 20, 30, 40];

/** Landfall, the first walker and how high life has climbed. */
function noticeLand(
  b: Being,
  lin: Lineage,
  ph: Phenotype,
  altitude: number,
  say: (k: ChronicleEntry['kind'], t: string, id?: number) => void,
  once: (k: string) => boolean,
) {
  if (b.age < 100) return; // washed up is not the same as living there
  if (once('first-ashore')) say('land', `Life has left the water: #${b.id} (generation ${lin.generation}) is living on the shore.`, b.id);
  if (ph.walk > 0 && altitude > 0.5 && once('first-walker')) say('land', `The first walker: #${b.id} (generation ${lin.generation}) crosses dry land on legs.`, b.id);
  if (ph.photo > 0 && altitude > 0.5 && once('first-land-plant')) say('land', `#${b.id} (generation ${lin.generation}) lives on light alone in the open air, the first of the land's green.`, b.id);
  for (const mark of ALTITUDE_MARKS) {
    if (altitude >= mark && once(`altitude-${mark}`)) say('land', `Life has climbed ${mark} units above the sea (#${b.id}, generation ${lin.generation}).`, b.id);
  }
}

/** The uphill direction as a percept: horizontal, length = steepness (capped at 1). */
function uphillOf([sx, sz]: [number, number]): [number, number, number] {
  const steep = Math.hypot(sx, sz);
  const k = steep > 1 ? 1 / steep : 1;
  return [sx * k, 0, sz * k];
}

const GENERATION_MARKS = [5, 10, 25, 50, 100, 200, 400, 800, 1600];
const ROLE_NAMES: Record<BaseRole, string> = {
  core: 'core', flagellum: 'tail', mouth: 'mouth', eye: 'eye', photo: 'light-harvesting organ', armor: 'armour plate', store: 'energy store', leg: 'leg',
  lantern: 'lantern, a light of its own', ear: 'ear, to hear what moves', voice: 'voice, to call out', grip: 'grip, to hold one thing', float: 'float, a bladder of gas',
  root: 'root, to hold to the ground', lobe: 'lobe: a mind of its own, to remember and to wonder',
};

const article = (w: string) => (/^[aeiou]/.test(w) ? `an ${w}` : `a ${w}`);

function noticeMilestones(
  world: World,
  lin: Lineage,
  say: (k: ChronicleEntry['kind'], t: string, id?: number) => void,
  once: (k: string) => boolean,
) {
  const m = world.meta;
  const ph = phenotype(lin.genome);
  if (lin.generation > m.maxGeneration) {
    m.maxGeneration = lin.generation;
    if (GENERATION_MARKS.includes(lin.generation) && once(`gen-${lin.generation}`)) {
      say('generation', `Generation ${lin.generation} was born (#${lin.beingId}).`, lin.beingId);
    }
  }
  for (const role of ORGAN_ROLES) {
    if (role === 'flagellum' || ph.roles[role] === 0) continue;
    if (once(`organ-${role}`)) say('organ', `A new organ appeared: #${lin.beingId} (generation ${lin.generation}) is the first with ${article(ROLE_NAMES[role])}.`, lin.beingId);
  }
  const heed = lin.genome.behaviour.heed;
  if (heed > 0.5 && once('heed-follow')) say('wayfarer', `A lineage has come to follow the wayfarers: #${lin.beingId} (generation ${lin.generation}) was born drawn to them.`, lin.beingId);
  if (heed < -0.5 && once('heed-shun')) say('wayfarer', `A lineage has come to shun the wayfarers: #${lin.beingId} (generation ${lin.generation}) was born wary of them.`, lin.beingId);
  if (ph.parts > m.maxParts) {
    m.maxParts = ph.parts;
    if (ph.parts >= 4) say('complexity', `New record for body complexity: #${lin.beingId} has ${ph.parts} parts.`, lin.beingId);
  }
  // new ways of growing a body (see grow.ts)
  for (const first of bodyFirsts(lin.genome.body, ph.parts, `#${lin.beingId} (generation ${lin.generation})`)) {
    if (once(first.key)) say('complexity', first.text, lin.beingId);
  }
}

/** A body of this many parts that reaches this far from its core is a giant. */
export const GIANT_PARTS = 24;
export const GIANT_SPAN = 3;
const GROWN_MARKS = [16, 32, 48];

/** A being has just grown up: the first to do so from a larva unlike it, the first giant, and bigger bodies that lived to be whole. */
function noticeGrown(lin: Lineage, say: (k: ChronicleEntry['kind'], t: string, id?: number) => void, once: (k: string) => boolean) {
  const ph = phenotype(lin.genome), who = `#${lin.beingId} (generation ${lin.generation})`;
  const larva = phenotypeAt(lin.genome, 0);
  if (larva.parts < ph.parts && once('first-grown')) say('complexity', `${who} grew up: born a larva of ${larva.parts} parts, it is now an adult of ${ph.parts}.`, lin.beingId);
  if (ph.parts >= GIANT_PARTS && ph.span >= GIANT_SPAN && once('first-giant')) {
    say('complexity', `The first giant: ${who} has grown to ${ph.parts} parts and reaches ${ph.span.toFixed(1)} units from its core (${describeBody(lin.genome.body)}).`, lin.beingId);
  }
  for (const mark of GROWN_MARKS) {
    if (ph.parts >= mark && once(`grown-${mark}`)) say('complexity', `A body of ${ph.parts} parts lived to grow up (${who}).`, lin.beingId);
  }
}

// ------------------------------------------------------------ wayfarers' acts

/** When a call has rung out, beings this close to where it was made count as having come. */
const GATHER_RANGE = 7;
const GATHER_MARKS = [5, 12, 25];

/**
 * Carry out what wayfarers asked to do since the last step (see wayfarer.ts
 * for what each act is and costs; the cost in light was paid when it was asked).
 */
function applyActs(
  world: World,
  rng: Rng,
  acts: Act[],
  foodGrid: Grid<Food>,
  pieceGrid: Grid<Piece>,
  delta: StepDelta,
  say: (k: ChronicleEntry['kind'], t: string, id?: number) => void,
  once: (k: string) => boolean,
) {
  const m = world.meta;
  const where = (y: number, x: number, z: number) => (groundAt(x, z) >= SEA_LEVEL ? 'on the land' : y > SEA_LEVEL - 2 ? 'at the surface of the sea' : 'in the deep');
  for (const a of acts) {
    if (![a.x, a.y, a.z].every(Number.isFinite)) continue;
    switch (a.kind) {
      case 'sow': {
        // a handful of nutrients, scattered around it
        for (let i = 0; i < SOW_MOTES; i++) {
          // a full world makes room for what a wayfarer brings
          if (world.food.size >= climate.foodMax) dissolveOldest(world, delta);
          const id = spawnFood(world, rng, [a.x + gauss(rng) * SOW_SPREAD, a.y + gauss(rng) * 0.6, a.z + gauss(rng) * SOW_SPREAD]);
          if (id === undefined) break;
          delta.foodAdded.push(id);
          foodGrid.add(world.food.get(id)!);
        }
        if (once('wayfarer-sow')) say('wayfarer', `A wayfarer scattered nutrients ${where(a.y, a.x, a.z)}, where none had risen from the vents.`);
        break;
      }
      case 'call':
      case 'hush': {
        (world.calls ??= []).push({ x: a.x, y: a.y, z: a.z, sign: a.kind === 'call' ? 1 : -1, until: m.tick + CALL_TICKS });
        if (a.kind === 'call' && once('wayfarer-call')) say('wayfarer', `A wayfarer called out ${where(a.y, a.x, a.z)}. Whether to come is each being's own to decide.`);
        if (a.kind === 'hush' && once('wayfarer-hush')) say('wayfarer', `A wayfarer hushed the water ${where(a.y, a.x, a.z)}, and everything near it scattered.`);
        break;
      }
      case 'gift': {
        // the being asked for if it is in reach, otherwise the nearest one that is
        let best = world.beings.get(a.target), bestD = best ? Math.hypot(best.x - a.x, best.y - a.y, best.z - a.z) : Infinity;
        if (bestD > GIFT_REACH) {
          best = undefined;
          bestD = GIFT_REACH;
          for (const b of world.beings.values()) {
            const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
            if (d < bestD) { best = b; bestD = d; }
          }
        }
        if (!best) break;
        const lin = world.lineage.get(best.id)!;
        best.energy = Math.min(phenotype(lin.genome).capacity, best.energy + GIFT_ENERGY);
        if (once('wayfarer-gift')) say('wayfarer', `A wayfarer gave some of its light to #${best.id} (generation ${lin.generation}).`, best.id);
        break;
      }
      case 'raise': {
        // light toward the next piece of the nearest rising structure
        let target: SiteTarget | undefined, bestD = RAISE_REACH;
        for (const site of world.sites.values()) {
          if (site.done) continue;
          const next = planOf(site).pieces[site.progress];
          if (!next) continue;
          const at = plannedInWorld(site, next);
          const d = Math.min(Math.hypot(at.x - a.x, at.y - a.y, at.z - a.z), Math.hypot(site.x - a.x, site.z - a.z));
          if (d < bestD) { target = { site, next, at }; bestD = d; }
        }
        if (!target) break;
        const { site } = target;
        // the wayfarer works like any builder, with energy of its own and no lineage: the site keeps its colour
        const hands = { id: 0, x: a.x, y: a.y, z: a.z, vx: 0, vy: 0, vz: 0, energy: RAISE_ENERGY, age: 0 };
        const placed = workOnSite(world, target, hands, { hue: site.hue } as Genome, { capacity: 0 } as Phenotype, delta.piecesRemoved);
        if (placed === undefined) break;
        if (!delta.sitesChanged.includes(site.id)) delta.sitesChanged.push(site.id);
        if (placed) {
          pieceGrid.add(placed);
          delta.piecesAdded.push(placed.id);
        }
        const name = site.recipe.name ? titleOf(site.recipe) : describeRecipe(site.recipe);
        if (once('wayfarer-raise')) say('wayfarer', `A wayfarer lent its light to a structure the beings are raising: ${name}.`, site.founderId);
        if (site.done) say('building', `A structure was completed with a wayfarer's help: ${name}, ${planOf(site).pieces.length} pieces, ${planOf(site).height.toFixed(1)} units tall.`, site.founderId);
        break;
      }
      case 'lay': {
        const placed = layStone(world, pieceGrid, a);
        if (!placed) break;
        delta.piecesAdded.push(placed.id);
        if (once('wayfarer-lay')) say('wayfarer', `A wayfarer set a stone ${where(placed.y, placed.x, placed.z)}. Builders are drawn to whatever stands.`);
        break;
      }
    }
  }
}

/**
 * Where a stone set by a wayfarer at (x, y, z) would come to rest: on the
 * ground, or on whatever stands there. Returns the reason in words if it
 * can't be set there. The client asks the same question before it spends the light.
 */
export function stonePlace(
  pieces: Iterable<Piece>,
  sites: Iterable<Pick<Site, 'x' | 'z' | 'recipe'>>,
  x: number, y: number, z: number,
  shape: number, hue: number,
): { x: number; z: number; yaw: number; base: number; on: Piece | undefined; stone: (typeof STONE_SHAPES)[number] } | string {
  const stone = STONE_SHAPES[Math.abs(Math.floor(shape)) % STONE_SHAPES.length];
  const reach = Math.hypot(stone.sx, stone.sz) / 2;
  const r = Math.hypot(x, z);
  if (r > WORLD_RADIUS - reach - 0.2) {
    x *= (WORLD_RADIUS - reach - 0.2) / r;
    z *= (WORLD_RADIUS - reach - 0.2) / r;
  }
  // a marked-out site is the beings' own: nothing is dropped on it
  for (const s of sites) {
    if (Math.hypot(s.x - x, s.z - z) < planOf(s).radius + reach) return 'this ground is marked out by the beings for a structure of their own';
  }
  const floor = groundAt(x, z);
  const yaw = (hue * 97) % (Math.PI * 2);
  const near: Piece[] = [];
  for (const p of pieces) if (Math.abs(p.x - x) < reach + PIECE_REACH && Math.abs(p.z - z) < reach + PIECE_REACH) near.push(p);
  const { base, on } = restingPlace(near, x, z, yaw, stone.sx, stone.sz, floor);
  const feet = y - WAYFARER_RADIUS;
  if (base - feet > 1 || feet - base > 3) return 'there is nothing within reach beneath you to set it on';
  // under water structures stop at the surface; on land they stop well short of the sky
  if (base + stone.sy > (floor < SEA_LEVEL ? SEA_LEVEL : floor + MAX_BUILD_HEIGHT)) return floor < SEA_LEVEL ? 'the water here is too shallow to hold it' : 'nothing stands taller than this';
  return { x, z, yaw, base, on, stone };
}

/** A wayfarer sets a stone. Like any loose piece it weathers away unless something is built on it. */
function layStone(world: World, grid: Grid<Piece>, a: Act): Piece | undefined {
  const at = stonePlace(grid.near(a.x, a.z, 2 * PIECE_REACH), world.sites.values(), a.x, a.y, a.z, a.target, a.hue);
  if (typeof at === 'string') return undefined;
  const { x, z, base, stone: st } = at;
  const piece: Piece = {
    id: world.meta.nextId++, shape: st.shape,
    x, y: base + st.sy / 2, z, ...yawQuat(at.yaw), sx: st.sx, sy: st.sy, sz: st.sz,
    hue: a.hue, builderId: 0, placed: world.meta.tick, restsOn: at.on?.id ?? 0,
  };
  world.pieces.set(piece.id, piece);
  grid.add(piece);
  const reach = Math.hypot(st.sx, st.sz) / 2;
  const around = grid.near(x, z, reach + PIECE_REACH + 1);
  for (const f of world.food.values()) {
    if (Math.abs(f.x - x) > reach + 1 || Math.abs(f.z - z) > reach + 1) continue;
    f.y = clearOfStructures(around, f.x, f.y, f.z);
  }
  return piece;
}

// ------------------------------------------------------------ stats

export interface Census {
  population: number;
  food: number;
  meanParts: number;
  maxGeneration: number;
  species: number;
  predators: number;
  producers: number;
}

export function census(world: World): Census {
  let parts = 0, predators = 0, producers = 0, maxGen = 0;
  const buckets = new Map<number, number>();
  for (const lin of world.lineage.values()) {
    const ph = phenotype(lin.genome);
    parts += ph.parts;
    if (ph.bite > 0) predators++;
    if (ph.photo > 0) producers++;
    maxGen = Math.max(maxGen, lin.generation);
    const k = Math.floor(lin.genome.hue / KIN_DISTANCE);
    buckets.set(k, (buckets.get(k) ?? 0) + 1);
  }
  const n = world.lineage.size;
  return {
    population: n,
    food: world.food.size,
    meanParts: n ? parts / n : 0,
    maxGeneration: maxGen,
    species: [...buckets.values()].filter((c) => c >= 3).length,
    predators,
    producers,
  };
}
