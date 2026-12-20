/**
 * The genome: a compact, editable, JSON-serialisable description of a being.
 *
 *  - body:      a tree (graph) of primitive parts. Each part hangs off a parent
 *               part in a direction. Organs are parts: a part's `role` decides
 *               what it does (swim, walk, eat, see, photosynthesise, protect, store).
 *  - behaviour: weights for the Tier 0 reflex rules (see decide.ts).
 *  - style:     how this lineage builds (piece shape, proportions, turn, alignment).
 *  - recipe:    an optional heritable plan for a whole structure (see recipe.ts).
 *  - cognition: which rung of the cognition ladder this being may use.
 *  - hue:       heritable colour. It drifts slowly, so similar colours mean
 *               close relatives; beings use it to recognise kin.
 *
 * Everything else (speed, sight range, bite, upkeep...) is *derived* from the
 * genome by `express()`, so evolution only ever edits the genome.
 */
import { STYLE_SHAPES, type PieceShape } from './build';
import { mutateRecipe, randomRecipe, sanitizeRecipe, type Recipe } from './recipe';
import { chance, gauss, pick, type Rng, uniform } from './rng';

export const GENOME_VERSION = 2;
/** The urge to roam of a genome written before the gene existed: a little, so an old world stirs at once. */
export const ROAM_DEFAULT = 0.3;
export const MAX_PARTS = 12; // hard cap on genome size (complexity limit)

export const SHAPES = ['sphere', 'cube', 'cone', 'cylinder'] as const;
export type Shape = (typeof SHAPES)[number];

export const ROLES = ['core', 'flagellum', 'mouth', 'eye', 'photo', 'armor', 'store', 'leg'] as const;
export type Role = (typeof ROLES)[number];
/** Roles a mutation may produce (the core is unique and always part 0). */
export const ORGAN_ROLES: readonly Role[] = ['flagellum', 'mouth', 'eye', 'photo', 'armor', 'store', 'leg'];

export type Vec3 = [number, number, number];

export interface Part {
  shape: Shape;
  role: Role;
  /** Edge length / diameter in world units. */
  size: number;
  /** Index of the part this one is attached to; -1 for the core. */
  parent: number;
  /** Unit direction from the parent's centre to this part's centre (body space, +z is forward). */
  dir: Vec3;
}

export interface Behaviour {
  seek: number; // attraction to food particles
  flee: number; // avoidance of beings that could eat me
  hunt: number; // attraction to beings I could eat
  flock: number; // attraction to kin
  wander: number; // random drive
  climb: number; // preference for the light near the surface (+) or the nutrient floor (-)
  splitAt: number; // fraction of energy capacity at which I divide
  build: number; // urge to lay building pieces and to stay near structures
  ashore: number; // pull uphill, toward and across the land (+), or downhill, back to the water (-)
  heed: number; // what a wayfarer (a player's body) is to me: something to follow (+) or to keep away from (-)
  recall: number; // how far I trust what I remember over what I sense: 0 lives in the moment, 1 sets out for remembered places
  roam: number; // the urge to leave: to set out when fed, to go from my kin when young, to follow a far scent (+); or to stay by my own (-)
  adhesion: number; // 0..1: the chance my newborn stays bonded to me instead of drifting free (see raft.ts)
}

/** A cell holds at most this many bonds, whatever its genes say. */
export const MAX_BONDS = 4;

/**
 * How a lineage's rafts grow (see raft.ts). A raft is offspring that stayed
 * bonded to their parents; these few numbers decide the shape of the whole group.
 */
export interface RaftGenes {
  /** The turn (radians) a bud makes from the line of the bond its parent hangs from. 0 = a straight chain; a steady turn curls round into a ring. */
  bend: number;
  /** Bonds a cell may hold, 1..MAX_BONDS. 2 = a chain or a ring; 3 or more = it branches, and spreads into a sheet. */
  slots: number;
  /** 0..1: how much a cell differs by where it sits in the raft. Armour counts for more at the rim, stores and light organs at the heart. */
  tissue: number;
}

/**
 * A lineage's architecture. Pieces are free-form (any position, rotation and
 * size), so these are continuous genes, not grid settings.
 */
export interface Style {
  shape: PieceShape;
  w: number; // piece width (local x)
  h: number; // piece height (local y)
  d: number; // piece depth (local z)
  turn: number; // radians added to each piece's yaw
  align: number; // 0 = face where I'm swimming, 1 = line up with the piece below
}

/** What a genome from before memory makes of what it remembers. */
export const RECALL_DEFAULT = 0.5;

/**
 * The cognition ladder. Tier 0 runs inside the tick for every being. The rungs
 * above it are minds outside the tick that answer a being's question when its
 * own rules are unsure (see mind.ts).
 */
export enum CognitionTier {
  Reflex = 0, // hand-written rules, weighted by genes
  DecisionModel = 1, // small learned policy (e.g. a Jev-style decision model)
  Language = 2, // LLM
  Reasoning = 3, // reasoning LLM
}

export interface Genome {
  v: number;
  hue: number; // 0..1
  body: Part[];
  behaviour: Behaviour;
  style: Style;
  /** A plan for a whole structure that this lineage founds and its kin build together. */
  recipe?: Recipe;
  /** How its rafts grow. Genomes from before the rafts have none: `sanitize()` fills it in. */
  raft?: RaftGenes;
  cognition: { tier: CognitionTier };
  mutationRate: number; // 0.02..0.6, itself heritable
  lifespan: number; // ticks
}

// ---------------------------------------------------------------- helpers

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const wrap01 = (x: number) => x - Math.floor(x);
const angleWrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The sharpest turn a bud can make: past this it would sit on top of its grandparent. */
const MAX_BEND = (Math.PI * 2) / 3;

function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function randomDir(rng: Rng): Vec3 {
  return normalize([gauss(rng), gauss(rng), gauss(rng)]);
}

// ---------------------------------------------------------------- creation

/** The primordial cell: a core with a single tail. */
export function primordialGenome(rng: Rng): Genome {
  const g = sanitize({
    v: GENOME_VERSION,
    hue: rng(),
    body: [
      { shape: rng() < 0.5 ? 'sphere' : 'cube', role: 'core', size: uniform(rng, 0.8, 1.1), parent: -1, dir: [0, 0, 0] },
      { shape: 'cone', role: 'flagellum', size: uniform(rng, 0.4, 0.6), parent: 0, dir: [0, 0, -1] },
    ],
    behaviour: {
      seek: uniform(rng, 0.6, 1),
      flee: uniform(rng, 0, 0.5),
      hunt: uniform(rng, 0, 0.3),
      flock: uniform(rng, 0, 0.3),
      wander: uniform(rng, 0.2, 0.5),
      climb: uniform(rng, -0.3, 0.3),
      splitAt: uniform(rng, 0.6, 0.85),
      build: uniform(rng, 0, 0.25),
      ashore: uniform(rng, -0.2, 0.2),
      heed: 0, // nothing has met a wayfarer yet: lineages drift into a view of them
      adhesion: uniform(rng, 0, 0.2), // most buds let go: rafts have to be earned
      recall: uniform(rng, 0.2, 0.8),
      roam: uniform(rng, -0.2, 0.6),
    },
    raft: { bend: gauss(rng) * 0.6, slots: rng() < 0.7 ? 2 : 3, tissue: uniform(rng, 0, 0.3) },
    style: {
      shape: rng() < 0.75 ? 'block' : 'column',
      w: uniform(rng, 0.6, 1.4), h: uniform(rng, 0.4, 1), d: uniform(rng, 0.6, 1.4),
      turn: uniform(rng, -0.4, 0.4),
      align: rng(),
    },
    cognition: { tier: CognitionTier.Reflex },
    mutationRate: 0.2,
    lifespan: Math.round(uniform(rng, 1500, 2500)),
  });
  // Some lineages start out with a simple plan; the rest may stumble on one.
  if (rng() < 0.3) g.recipe = randomRecipe(rng, g.style);
  return g;
}

// ---------------------------------------------------------------- mutation

/**
 * Classic, undirected evolution: returns a mutated copy. A future "directed"
 * mutation (an LLM proposing a change) just has to return a valid Genome too;
 * `sanitize()` is the guard both paths go through.
 */
export function mutate(parent: Genome, rng: Rng): Genome {
  const g: Genome = JSON.parse(JSON.stringify(parent));
  const m = g.mutationRate;
  const jitter = (x: number, s: number) => x + gauss(rng) * s * m * 2;

  g.hue = wrap01(g.hue + gauss(rng) * 0.006);
  g.mutationRate = clamp(g.mutationRate * Math.exp(gauss(rng) * 0.1), 0.02, 0.6);
  g.lifespan = Math.round(clamp(jitter(g.lifespan, 150), 400, 6000));

  const b = g.behaviour;
  b.seek = clamp(jitter(b.seek, 0.15), 0, 1.5);
  b.flee = clamp(jitter(b.flee, 0.15), 0, 1.5);
  b.hunt = clamp(jitter(b.hunt, 0.15), 0, 1.5);
  b.flock = clamp(jitter(b.flock, 0.15), 0, 1.5);
  b.wander = clamp(jitter(b.wander, 0.1), 0, 1);
  b.climb = clamp(jitter(b.climb, 0.15), -1, 1);
  b.splitAt = clamp(jitter(b.splitAt, 0.05), 0.35, 0.95);
  b.build = clamp(jitter(b.build, 0.12), 0, 1.5);
  b.ashore = clamp(jitter(b.ashore, 0.15), -1, 1);
  b.heed = clamp(jitter(b.heed, 0.12), -1, 1);
  b.recall = clamp(jitter(b.recall, 0.12), 0, 1);
  b.roam = clamp(jitter(b.roam, 0.15), -1, 1);
  b.adhesion = clamp(jitter(b.adhesion, 0.2), 0, 1);

  // The shape of the raft: the turn drifts, and now and then a cell can hold one bond more or fewer.
  const rf = (g.raft ??= { bend: 0, slots: 2, tissue: 0 });
  rf.bend = jitter(rf.bend, 0.3);
  if (chance(rng, m * 0.25)) rf.slots += rng() < 0.5 ? -1 : 1;
  rf.tissue = jitter(rf.tissue, 0.15);

  const st = g.style;
  if (chance(rng, m)) st.w *= Math.exp(gauss(rng) * 0.15);
  if (chance(rng, m)) st.h *= Math.exp(gauss(rng) * 0.15);
  if (chance(rng, m)) st.d *= Math.exp(gauss(rng) * 0.15);
  if (chance(rng, m * 0.5)) st.turn += gauss(rng) * 0.25;
  st.align = clamp(jitter(st.align, 0.1), 0, 1);
  if (chance(rng, m * 0.05)) st.shape = pick(rng, STYLE_SHAPES);

  // Plans vary like bodies do; a lineage can also gain its first plan or lose it.
  if (g.recipe) g.recipe = chance(rng, m * 0.03) ? undefined : mutateRecipe(g.recipe, rng, m);
  else if (chance(rng, m * 0.08)) g.recipe = randomRecipe(rng, st);

  for (const p of g.body) {
    if (chance(rng, m)) p.size = clamp(p.size * Math.exp(gauss(rng) * 0.15), 0.15, 2.2);
    if (p.parent >= 0 && chance(rng, m * 0.5)) {
      p.dir = normalize([p.dir[0] + gauss(rng) * 0.3, p.dir[1] + gauss(rng) * 0.3, p.dir[2] + gauss(rng) * 0.3]);
    }
    if (chance(rng, m * 0.05)) p.shape = pick(rng, SHAPES);
    if (p.role !== 'core' && chance(rng, m * 0.08)) p.role = pick(rng, ORGAN_ROLES);
  }

  // Structural mutations: grow, lose, or mirror an organ.
  if (g.body.length < MAX_PARTS && chance(rng, m * 0.3)) {
    g.body.push({
      shape: pick(rng, SHAPES),
      role: pick(rng, ORGAN_ROLES),
      size: uniform(rng, 0.25, 0.7),
      parent: Math.floor(rng() * g.body.length),
      dir: randomDir(rng),
    });
  }
  if (g.body.length > 1 && chance(rng, m * 0.2)) removeLeaf(g, rng);
  if (g.body.length < MAX_PARTS && chance(rng, m * 0.1)) mirrorPart(g, rng);

  return sanitize(g);
}

function removeLeaf(g: Genome, rng: Rng) {
  const hasChild = new Set(g.body.map((p) => p.parent));
  const leaves = g.body.map((_, i) => i).filter((i) => i > 0 && !hasChild.has(i));
  if (!leaves.length) return;
  const victim = pick(rng, leaves);
  g.body.splice(victim, 1);
  for (const p of g.body) if (p.parent > victim) p.parent -= 1;
}

/** Bilateral symmetry can emerge: copy an organ to the other side (x -> -x). */
function mirrorPart(g: Genome, rng: Rng) {
  const candidates = g.body.map((_, i) => i).filter((i) => i > 0 && Math.abs(g.body[i].dir[0]) > 0.2);
  if (!candidates.length) return;
  const src = g.body[pick(rng, candidates)];
  g.body.push({ ...src, dir: [-src.dir[0], src.dir[1], src.dir[2]] });
}

/** Clamp a genome into the valid space. Any genome from any source goes through this. */
export function sanitize(g: Genome): Genome {
  g.v = GENOME_VERSION;
  g.body = g.body.slice(0, MAX_PARTS);
  if (!g.body.length || g.body[0].role !== 'core') {
    g.body.unshift({ shape: 'sphere', role: 'core', size: 1, parent: -1, dir: [0, 0, 0] });
    g.body = g.body.slice(0, MAX_PARTS);
  }
  g.body.forEach((p, i) => {
    if (!SHAPES.includes(p.shape)) p.shape = 'sphere';
    if (!ROLES.includes(p.role) || (i > 0 && p.role === 'core')) p.role = 'store';
    p.size = clamp(Number(p.size) || 0.5, 0.15, 2.2);
    if (i === 0) {
      p.role = 'core';
      p.parent = -1;
      p.dir = [0, 0, 0];
    } else {
      p.parent = clamp(Math.floor(p.parent), 0, i - 1); // parents always precede children: it stays a tree
      p.dir = normalize(p.dir);
    }
  });
  g.behaviour.build = clamp(Number(g.behaviour.build ?? 0.1) || 0, 0, 1.5);
  g.behaviour.ashore = clamp(Number(g.behaviour.ashore ?? 0) || 0, -1, 1); // genomes from the dish have none
  g.behaviour.heed = clamp(Number(g.behaviour.heed ?? 0) || 0, -1, 1); // nor do genomes from before the wayfarers
  g.behaviour.adhesion = clamp(Number(g.behaviour.adhesion ?? 0) || 0, 0, 1); // nor from before the rafts: their buds let go
  const rf: Partial<RaftGenes> = g.raft ?? {};
  g.raft = {
    bend: clamp(Number(rf.bend) || 0, -MAX_BEND, MAX_BEND),
    slots: clamp(Math.round(Number(rf.slots ?? 2)) || 2, 1, MAX_BONDS),
    tissue: clamp(Number(rf.tissue) || 0, 0, 1),
  };
  g.behaviour.recall = clamp(Number(g.behaviour.recall ?? RECALL_DEFAULT) || 0, 0, 1); // nor do genomes from before memory
  g.behaviour.roam = clamp(Number(g.behaviour.roam ?? ROAM_DEFAULT) || 0, -1, 1); // nor from before there was anywhere to go
  const st: Partial<Style> = g.style ?? {};
  g.style = {
    shape: (STYLE_SHAPES as readonly string[]).includes(st.shape as string) ? (st.shape as PieceShape) : 'block',
    w: clamp(Number(st.w) || 1, 0.3, 3),
    h: clamp(Number(st.h) || 0.7, 0.2, 3),
    d: clamp(Number(st.d) || 1, 0.3, 3),
    turn: Number.isFinite(st.turn) ? (Math.abs(st.turn as number) <= Math.PI ? (st.turn as number) : angleWrap(st.turn as number)) : 0, // wrapping twice must not change it
    align: clamp(Number(st.align ?? 0.5) || 0, 0, 1),
  };
  if (g.style.shape === 'column') g.style.d = g.style.w; // round footprint
  const recipe = sanitizeRecipe(g.recipe);
  if (recipe) g.recipe = recipe;
  else delete g.recipe;
  g.cognition = { tier: CognitionTier.Reflex }; // higher tiers are not unlocked in the prototype
  g.hue = wrap01(g.hue);
  return g;
}

// ---------------------------------------------------------------- expression

export interface PlacedPart extends Part {
  pos: Vec3; // centre in body space
}

/** Lay the part tree out in body space. Shared by the simulation and the renderer. */
export function layout(g: Genome): PlacedPart[] {
  const out: PlacedPart[] = [];
  g.body.forEach((p, i) => {
    if (i === 0 || p.parent < 0) {
      out.push({ ...p, pos: [0, 0, 0] });
      return;
    }
    const parent = out[p.parent];
    const d = (parent.size + p.size) * 0.45;
    out.push({ ...p, pos: [parent.pos[0] + p.dir[0] * d, parent.pos[1] + p.dir[1] * d, parent.pos[2] + p.dir[2] * d] });
  });
  return out;
}

export interface Phenotype {
  mass: number;
  radius: number;
  thrust: number; // swimming power, from tails
  walk: number; // walking power, from legs
  sight: number;
  bite: number;
  armor: number;
  photo: number;
  capacity: number;
  /** Compared with water (1): armour is heavy, stores and light organs are light. Denser bodies sink, lighter ones float. */
  density: number;
  upkeep: number; // energy per second just to stay alive
  parts: number;
  roles: Record<Role, number>;
}

const SHAPE_VOLUME: Record<Shape, number> = { cube: 1, sphere: 0.52, cylinder: 0.79, cone: 0.26 };

export function express(g: Genome): Phenotype {
  const placed = layout(g);
  const roles = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
  let heavy = 0, light = 0;
  let mass = 0, radius = 0, thrust = 0, walk = 0, sightSum = 0, bite = 0, armor = 0, photo = 0, store = 0;
  for (const p of placed) {
    const s = p.size;
    const volume = SHAPE_VOLUME[p.shape] * s * s * s;
    mass += volume;
    if (p.role === 'armor') heavy += volume;
    else if (p.role === 'store' || p.role === 'photo') light += volume;
    radius = Math.max(radius, Math.hypot(p.pos[0], p.pos[1], p.pos[2]) + s / 2);
    roles[p.role] += 1;
    switch (p.role) {
      case 'flagellum': thrust += s * s * 3; break;
      case 'leg': walk += s * s * 3; break;
      case 'mouth': bite += s * s; break;
      case 'eye': sightSum += s; break;
      case 'photo': photo += s * s; break;
      case 'armor': armor += s * s; break;
      case 'store': store += s * s * s; break;
    }
  }
  const sight = 2.5 + 9 * Math.sqrt(sightSum);
  const capacity = 25 + mass * 15 + store * 60;
  const upkeep = 0.12 + 0.18 * mass + 0.03 * placed.length + 0.012 * sight + 0.04 * thrust + 0.04 * walk + 0.1 * bite;
  return {
    density: Math.min(1.3, Math.max(0.8, 1 + (0.6 * heavy - 0.4 * light) / Math.max(mass, 0.1))),
    mass, radius, thrust, walk, sight, bite, armor: armor / Math.max(mass, 0.1), photo, capacity, upkeep,
    parts: placed.length, roles,
  };
}

/** Colour distance on the hue circle. Small = close relatives. */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
}
export const KIN_DISTANCE = 0.05;

export const encodeGenome = (g: Genome) => JSON.stringify(g);
export const decodeGenome = (s: string): Genome => sanitize(JSON.parse(s) as Genome);
