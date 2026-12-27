/**
 * The genome: a compact, editable, JSON-serialisable description of a being.
 *
 *  - body:      a small program that grows a tree of primitive parts (see grow.ts):
 *               parts, and operators that repeat, mirror and ring them. Organs are
 *               parts: a part's `role` decides what it does (swim, walk, eat, see,
 *               photosynthesise, protect, store).
 *  - growth:    how fast the body grows up from a larva.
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
import {
  ADULT, grow, GROWTH_DEFAULT, mutateBody, ROLES, sanitizeBody, type BaseRole, type GrantRole, type PartNode, type PlacedPart, type Role, type Shape,
} from './grow';
import { chance, gauss, pick, type Rng, uniform } from './rng';
import { grantDials, kindOf, PERK, type Perks } from './kinds';
import {
  castBody, cleanWhy, editBody, mutateCastes, sanitizeCasteIndex, sanitizeCastes, sanitizeGrafts, type Castes, type Graft,
} from './morph';
import { mutateSkin, sanitizeSkin, type SkinGenes } from './skin';

export const GENOME_VERSION = 3;
/** The urge to roam of a genome written before the gene existed: a little, so an old world stirs at once. */
export const ROAM_DEFAULT = 0.3;
/** How often a genome written before the gene existed casts a young one off to be carried far: now and then. */
export const CAST_DEFAULT = 0.15;

// The body's grammar, its budgets (MAX_PARTS and the rest) and the kinds of part live in grow.ts.
export * from './grow';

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
  cast: number; // how often my young are cast off to be carried far, on the wind or the current, instead of settling beside me (0..1)
  roam: number; // the urge to leave: to set out when fed, to go from my kin when young, to follow a far scent (+); or to stay by my own (-)
  adhesion: number; // 0..1: the chance my newborn stays bonded to me instead of drifting free (see raft.ts)
  mate: number; // 0..1: the chance that, ready to divide, I look for a partner instead (see mate.ts)
  graft: number; // 0..1: how readily I change my own body in my life, growing or dropping a part, or taking one from the dead (see shape.ts). 0: a purist
  petition: number; // 0..1: how readily I ask the higher system for what my genome cannot say, at a petition place (see petition.ts). 0: a people of silence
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

/**
 * How a being looks to a mate, and what it looks for in one (see mate.ts). Every
 * number is 0..1. The pattern is drawn on its soft tissue in its lineage's hue;
 * the hue still says who its kin are, the pattern says which kind and which one.
 */
export interface Display {
  /** Bands round the body, spots, a fade from back to belly, and how far the marks stand from the ground colour. */
  pattern: [number, number, number, number];
  /** How bold the display is. Bold marks cost upkeep (`ORNAMENT_UPKEEP`) and catch a hunter's eye. */
  ornament: number;
  /** The pattern it looks for in a mate... */
  taste: [number, number, number, number];
  /** ...how bold a mate it likes... */
  bold: number;
  /** ...and how much the match matters: a choosy being waits longer for a partner it likes. */
  choosy: number;
}

/**
 * A lineage's song (see voices.ts): the signature every call it makes carries, and how it uses songs.
 * Every number is 0..1. The colour says who looks like kin; the song is a password, harder to fake.
 */
export interface Song {
  /** Four notes: the phrase its calls and its chorus carry. Kin share one, near enough; a stranger's is seldom close. */
  phrase: [number, number, number, number];
  /** How quick its rhythm is: its dusk chorus beats every 4 seconds at 0, every 1.5 at 1. */
  tempo: number;
  /** How far it trusts a song over a colour in telling kin from strangers. 0: colour alone, as before songs. */
  trust: number;
  /** How keenly it joins the dusk chorus: the share of its rhythm's beats it sings (each song costs energy). */
  chorus: number;
}

/** What a genome from before songs trusts and sings: colour alone, and the chorus seldom. */
export const TRUST_DEFAULT = 0;
export const CHORUS_DEFAULT = 0.1;

/** Not genes: a note of how a being was born, kept with its genome so the inspector and the chronicle can read it (see mate.ts). */
export interface Birth {
  /** The second parent of a being born of two (the first is its lineage's `parentId`). */
  of?: number;
  /** How many generations back its line was crossed between two colours: 0 for a hybrid itself. */
  cross?: number;
  /** A young its parent designed rather than copied (see shape.ts): who designed it, which mind, and why. */
  designed?: Designed;
  /** The first bearer of a granted kind (see petition.ts): the grant's id. */
  granted?: number;
}

/** Who designed a young, which mind did the designing ('rules' or a model's name), and why, in a few words. */
export interface Designed { by: number; mind: string; why: string }

/** The urge to graft of a genome from before grafts: slight, so it has to spread on its merits. */
export const GRAFT_DEFAULT = 0.1;

/** The urge to petition of a genome from before petitions: slight, so it has to spread on its merits (and may fall to nothing). */
export const PETITION_DEFAULT = 0.05;

/** The urge to mate of a genome from before mates: low, so sex has to spread on its merits. */
export const MATE_DEFAULT = 0.05;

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
  /** The program that grows the body: the core, and what hangs off it (see grow.ts). */
  body: PartNode;
  /** Ticks it takes to grow each part: a body of ten parts with growth 20 is adult at 200 ticks. Genomes from before bodies grew up have none: `sanitize()` fills it in. */
  growth?: number;
  behaviour: Behaviour;
  style: Style;
  /** A plan for a whole structure that this lineage founds and its kin build together. */
  recipe?: Recipe;
  /** How its rafts grow. Genomes from before the rafts have none: `sanitize()` fills it in. */
  raft?: RaftGenes;
  /** Its display and its taste in mates. Genomes from before mates have none: `sanitize()` fills it in from the hue. */
  display?: Display;
  /** Its song: the signature its calls carry, and how far it trusts songs. Genomes from before songs have none: `sanitize()` fills it in from the hue. */
  song?: Song;
  /** What it is covered in and coloured with (see skin.ts). Genomes from before skins had genes have none: `sanitize()` makes one up from the body plan. */
  skin?: SkinGenes;
  /** How it was born, when that was not by dividing (see `Birth`). `mutate()` carries a crossed line's count on and drops the rest. */
  birth?: Birth;
  /** The other bodies it can grow (castes, see morph.ts and shape.ts). A genome from before castes, or of one body, has none. */
  castes?: Castes;
  /** Not a gene: which of its bodies this being grew (0 or none: the main one). Chosen at birth, not inherited. */
  caste?: number;
  /** Not genes: what this being added to or took from its body in its life (see shape.ts). Not inherited. */
  grafts?: Graft[];
  cognition: { tier: CognitionTier };
  mutationRate: number; // 0.02..0.6, itself heritable
  lifespan: number; // ticks
}

// ---------------------------------------------------------------- helpers

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** Kept in 0..1 by bouncing off the ends, so a note that drifts to an end does not stick there. */
const reflect01 = (x: number) => { const y = Math.abs(x) % 2; return y > 1 ? 2 - y : y; };
const wrap01 = (x: number) => x - Math.floor(x);
const angleWrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Ticks to grow each part: the quickest and the slowest a lineage can grow up. */
const GROWTH: [number, number] = [6, 40];
/** The sharpest turn a bud can make: past this it would sit on top of its grandparent. */
const MAX_BEND = (Math.PI * 2) / 3;

// ---------------------------------------------------------------- creation

/** How often a lineage gains its two sides, and how much more seldom it loses them: this times its mutation rate at each birth. */
const SIDES_GAINED = 0.03;
const SIDES_LOST = 0.004;

/** The primordial cell: a core with a single tail. */
/**
 * A first cell of the land: a small two-sided crawler with one to three pairs of legs, an eye to each side and a mouth in front,
 * under a skin that holds its water. Everything else about it is a first cell's, and no two are alike.
 */
export function crawlerGenome(rng: Rng): Genome {
  const g = primordialGenome(rng), pairs = 1 + Math.floor(rng() * 3), any = <T,>(of: readonly T[]) => of[Math.floor(rng() * of.length)]!;
  const part = (role: Role, shape: Shape, size: number, dir: [number, number, number]) => ({ op: 'part' as const, role, shape, size, dir });
  g.body = {
    ...part('core', any(['sphere', 'cube', 'capsule'] as const), uniform(rng, 0.7, 1), [0, 0, 0]), sides: 2,
    kids: [
      ...Array.from({ length: pairs }, (_, i) => part('leg', any(['capsule', 'cylinder'] as const), uniform(rng, 0.4, 0.6), [0.8, -0.5, pairs === 1 ? 0 : 0.7 - (1.4 * i) / (pairs - 1)])),
      part('eye', 'sphere', uniform(rng, 0.25, 0.4), [0.6, 0.5, 0.6]),
      part('mouth', any(['cone', 'cube', 'disc', 'blade', 'sphere'] as const), uniform(rng, 0.4, 0.6), [0, uniform(rng, -0.2, 0.5), 1]),
    ],
  };
  g.behaviour.ashore = uniform(rng, 0.5, 1);
  g.behaviour.roam = uniform(rng, 0.2, 0.8);
  g.skin = { ...sanitizeSkin(undefined, () => String(rng())), cover: uniform(rng, 0.4, 1) };
  return sanitize(g);
}

/** The same for the water: a small two-sided swimmer with a tail, a pair of fins, an eye to each side and a mouth in front. */
export function swimmerGenome(rng: Rng): Genome {
  const g = primordialGenome(rng), any = <T,>(of: readonly T[]) => of[Math.floor(rng() * of.length)]!;
  const part = (role: Role, shape: Shape, size: number, dir: [number, number, number]) => ({ op: 'part' as const, role, shape, size, dir });
  g.body = {
    ...part('core', any(['sphere', 'capsule'] as const), uniform(rng, 0.7, 1), [0, 0, 0]), sides: 2,
    kids: [
      part('flagellum', any(['cone', 'blade', 'capsule'] as const), uniform(rng, 0.5, 0.7), [0, 0, -1]),
      part('flagellum', 'blade', uniform(rng, 0.25, 0.4), [0.9, 0, 0.1]),
      part('eye', 'sphere', uniform(rng, 0.25, 0.4), [0.6, 0.4, 0.6]),
      part('mouth', any(['cone', 'cube', 'disc', 'blade', 'sphere'] as const), uniform(rng, 0.4, 0.6), [0, uniform(rng, -0.3, 0.3), 1]),
    ],
  };
  g.behaviour.roam = uniform(rng, 0.2, 0.8);
  return sanitize(g);
}

export function primordialGenome(rng: Rng): Genome {
  const g = sanitize({
    v: GENOME_VERSION,
    hue: rng(),
    body: {
      op: 'part', shape: rng() < 0.5 ? 'sphere' : 'cube', role: 'core', size: uniform(rng, 0.8, 1.1), dir: [0, 0, 0], sides: 2,
      kids: [{ op: 'part', shape: 'cone', role: 'flagellum', size: uniform(rng, 0.4, 0.6), dir: [0, 0, -1] }],
    },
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
      mate: uniform(rng, 0, 0.1), // most divide alone: sex has to be earned too
      recall: uniform(rng, 0.2, 0.8),
      roam: uniform(rng, -0.2, 0.6),
      cast: uniform(rng, 0, 0.3),
      graft: uniform(rng, 0, 0.2), // a little: changing one's own body has to be earned
      // a little, and only in a world where there is anyone to ask (with petitions off the first cells draw as they always did)
      petition: grantDials.on ? uniform(rng, 0, 0.2) : PETITION_DEFAULT,
    },
    raft: { bend: gauss(rng) * 0.6, slots: rng() < 0.7 ? 2 : 3, tissue: uniform(rng, 0, 0.3) },
    // a faint pattern of its own and a taste that has nothing to do with it yet
    display: {
      pattern: [rng(), rng(), rng(), rng()], ornament: uniform(rng, 0, 0.2),
      taste: [rng(), rng(), rng(), rng()], bold: uniform(rng, 0, 0.5), choosy: uniform(rng, 0, 0.3),
    },
    // a phrase of its own, a little trust in it, and now and then a song at dusk
    song: { phrase: [rng(), rng(), rng(), rng()], tempo: rng(), trust: uniform(rng, 0, 0.2), chorus: uniform(rng, 0, 0.3) },
    style: {
      shape: rng() < 0.75 ? 'block' : 'column',
      w: uniform(rng, 0.6, 1.4), h: uniform(rng, 0.4, 1), d: uniform(rng, 0.6, 1.4),
      turn: uniform(rng, -0.4, 0.4),
      align: rng(),
    },
    cognition: { tier: CognitionTier.Reflex },
    mutationRate: 0.2,
    lifespan: Math.round(uniform(rng, 1500, 2500)),
    growth: uniform(rng, 14, 26),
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
  b.cast = clamp(jitter(b.cast, 0.08), 0, 1);
  b.adhesion = clamp(jitter(b.adhesion, 0.2), 0, 1);
  b.mate = clamp(jitter(b.mate, 0.15), 0, 1);
  b.graft = clamp(jitter(b.graft ?? GRAFT_DEFAULT, 0.12), 0, 1);
  // (the urge to petition drifts only in a world with petitions: with them off, mutation draws exactly as before)
  if (grantDials.on) b.petition = clamp(jitter(b.petition ?? PETITION_DEFAULT, 0.12), 0, 1);

  // The display and the taste drift like any gene (see mate.ts for what they are for).
  const dp = (g.display = sanitizeDisplay(g.display, g.hue));
  dp.pattern = dp.pattern.map((x) => clamp(jitter(x, 0.12), 0, 1)) as Display['pattern'];
  dp.taste = dp.taste.map((x) => clamp(jitter(x, 0.12), 0, 1)) as Display['taste'];
  dp.ornament = clamp(jitter(dp.ornament, 0.1), 0, 1);
  dp.bold = clamp(jitter(dp.bold, 0.1), 0, 1);
  dp.choosy = clamp(jitter(dp.choosy, 0.1), 0, 1);
  // Skin drifts too, from a stream of its own (the hue has just been jittered, so it is different at every birth).
  g.skin = mutateSkin(sanitizeSkin(g.skin, () => skinWord(g)), m, g.hue * 7919 % 1);
  // The song drifts slowly, so kin keep sharing one for many generations (see voices.ts).
  const sg = (g.song = sanitizeSong(g.song, g.hue));
  sg.phrase = sg.phrase.map((x) => reflect01(jitter(x, 0.03))) as Song['phrase'];
  sg.tempo = clamp(jitter(sg.tempo, 0.05), 0, 1);
  sg.trust = clamp(jitter(sg.trust, 0.08), 0, 1);
  sg.chorus = clamp(jitter(sg.chorus, 0.08), 0, 1);
  // a birth note is not inherited, except how long ago the line was crossed; nor is the body it grew, nor what it did to it
  stripNotes(g);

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

  // The body: every part drifts, and now and then the program that grows it changes (see grow.ts).
  g.body = mutateBody(sanitizeBody(g.body), rng, m);
  // whether it grows two-sided changes once in a long while (drawn from the hue, which has just been jittered, so the world's stream does not shift)
  const turn = (g.hue * 104729) % 1;
  if (g.body.sides) { if (turn < m * SIDES_LOST) delete g.body.sides; } else if (turn < m * SIDES_GAINED) g.body.sides = 2;
  g.growth = (g.growth ?? GROWTH_DEFAULT) * Math.exp(gauss(rng) * 0.25 * m * 2);
  // its other bodies, if it has any, drift; now and then a genome of one body gains a second (see morph.ts)
  const castes = mutateCastes(g.castes, g.body, rng, m);
  if (castes) g.castes = castes;
  else delete g.castes;

  return sanitize(g);
}

/**
 * What a young does not take from its parent: which of its bodies the parent grew, what the
 * parent grafted in its life, and how the parent was born (except how long ago the line was
 * crossed, which counts on). Done in place, on a copy.
 */
export function stripNotes(g: Genome): Genome {
  if (g.birth?.cross !== undefined) g.birth = { cross: g.birth.cross + 1 };
  else delete g.birth;
  delete g.caste;
  delete g.grafts;
  return g;
}

/** What a genome from before skins had genes has its skin made up from: its organs and its people, so one kind of animal wears one skin. */
function skinWord(g: Genome): string {
  const counts: Record<string, number> = {};
  for (const p of grow(g.body)) counts[p.role] = (counts[p.role] ?? 0) + 1;
  return Object.keys(counts).sort().map((k) => k + counts[k]).join() + Math.round(wrap01(Number(g.hue) || 0) * 12) + Math.round(sanitizeSong(g.song, wrap01(Number(g.hue) || 0)).phrase[2] * 3);
}

/** Clamp a genome into the valid space. Any genome from any source goes through this. */
export function sanitize(g: Genome): Genome {
  g.v = GENOME_VERSION;
  // a body from before version 3 (a flat list of parts) is read forward into the program that grows the same parts
  g.body = sanitizeBody(g.body);
  g.growth = clamp(Number(g.growth ?? GROWTH_DEFAULT) || GROWTH_DEFAULT, GROWTH[0], GROWTH[1]);
  g.behaviour.build = clamp(Number(g.behaviour.build ?? 0.1) || 0, 0, 1.5);
  g.behaviour.ashore = clamp(Number(g.behaviour.ashore ?? 0) || 0, -1, 1); // genomes from the dish have none
  g.behaviour.heed = clamp(Number(g.behaviour.heed ?? 0) || 0, -1, 1); // nor do genomes from before the wayfarers
  g.behaviour.adhesion = clamp(Number(g.behaviour.adhesion ?? 0) || 0, 0, 1); // nor from before the rafts: their buds let go
  g.behaviour.mate = clamp(Number(g.behaviour.mate ?? MATE_DEFAULT) || 0, 0, 1); // nor from before mates: few look for one
  g.behaviour.graft = clamp(Number(g.behaviour.graft ?? GRAFT_DEFAULT) || 0, 0, 1); // nor from before grafts: few change their own bodies
  g.behaviour.petition = clamp(Number(g.behaviour.petition ?? PETITION_DEFAULT) || 0, 0, 1); // nor from before petitions: few ask
  g.display = sanitizeDisplay(g.display, wrap01(Number(g.hue) || 0));
  g.song = sanitizeSong(g.song, wrap01(Number(g.hue) || 0)); // nor from before songs: a phrase made up from the hue, trusted not at all
  g.skin = sanitizeSkin(g.skin, () => skinWord(g));
  const birth: Birth = {};
  if (g.birth && Number.isInteger(g.birth.of) && (g.birth.of as number) > 0) birth.of = g.birth.of;
  if (g.birth && Number.isInteger(g.birth.cross) && (g.birth.cross as number) >= 0) birth.cross = g.birth.cross;
  const designed = g.birth?.designed;
  if (designed && typeof designed === 'object' && Number.isInteger(designed.by) && designed.by > 0) {
    birth.designed = { by: designed.by, mind: cleanWhy(designed.mind, 40) || 'rules', why: cleanWhy(designed.why, 160) };
  }
  if (g.birth && Number.isInteger(g.birth.granted) && (g.birth.granted as number) > 0) birth.granted = g.birth.granted;
  if (birth.of !== undefined || birth.cross !== undefined || birth.designed || birth.granted) g.birth = birth;
  else delete g.birth;
  // castes, the body it grew, and what it grafted: all from the same guard (see morph.ts)
  const castes = sanitizeCastes(g.castes);
  if (castes) g.castes = castes;
  else delete g.castes;
  const caste = sanitizeCasteIndex(g.caste, castes);
  if (caste) g.caste = caste;
  else delete g.caste;
  const grafts = sanitizeGrafts(g.grafts);
  if (grafts) g.grafts = grafts;
  else delete g.grafts;
  const rf: Partial<RaftGenes> = g.raft ?? {};
  g.raft = {
    bend: clamp(Number(rf.bend) || 0, -MAX_BEND, MAX_BEND),
    slots: clamp(Math.round(Number(rf.slots ?? 2)) || 2, 1, MAX_BONDS),
    tissue: clamp(Number(rf.tissue) || 0, 0, 1),
  };
  g.behaviour.recall = clamp(Number(g.behaviour.recall ?? RECALL_DEFAULT) || 0, 0, 1); // nor do genomes from before memory
  g.behaviour.roam = clamp(Number(g.behaviour.roam ?? ROAM_DEFAULT) || 0, -1, 1); // nor from before there was anywhere to go
  g.behaviour.cast = clamp(Number(g.behaviour.cast ?? CAST_DEFAULT) || 0, 0, 1); // nor from before young could be carried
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

/** A number 0..1 that depends only on `x` and `k`: an old genome's display is made up from its hue, so kin share one. */
const hash01 = (x: number, k: number) => wrap01(Math.sin(x * 127.1 * k + k * 311.7) * 43758.5453);
const unit = (x: unknown, fallback: number) => clamp(Number.isFinite(x) ? (x as number) : fallback, 0, 1);
const four = (xs: unknown, hue: number, salt: number) =>
  [0, 1, 2, 3].map((i) => unit(Array.isArray(xs) ? xs[i] : undefined, hash01(hue + 0.001, salt + i))) as [number, number, number, number];

/** A display from any source, clamped. One from before mates is made up from the hue: a faint pattern and an unrelated taste, both its lineage's. */
export function sanitizeDisplay(d: Partial<Display> | undefined, hue: number): Display {
  const src: Partial<Display> = d && typeof d === 'object' ? d : {};
  return {
    pattern: four(src.pattern, hue, 1),
    ornament: unit(src.ornament, 0.1),
    taste: four(src.taste, hue, 5),
    bold: unit(src.bold, 0.2),
    choosy: unit(src.choosy, 0.15),
  };
}

/** A song from any source, clamped. One from before songs is made up from the hue (kin share it), trusted not at all, sung seldom. */
export function sanitizeSong(d: Partial<Song> | undefined, hue: number): Song {
  const src: Partial<Song> = d && typeof d === 'object' ? d : {};
  return {
    phrase: four(src.phrase, hue, 11),
    tempo: unit(src.tempo, hash01(hue + 0.001, 17)),
    trust: unit(src.trust, TRUST_DEFAULT),
    chorus: unit(src.chorus, CHORUS_DEFAULT),
  };
}

// ---------------------------------------------------------------- expression

/**
 * Lay the body out in body space: the grown body, or the body at a stage of its
 * growing up (0 is the larva). Shared by the simulation and the renderer.
 */
export function layout(g: Genome, stage = ADULT): PlacedPart[] {
  return grow(bodyOf(g), stage / ADULT);
}

const grownBodies = new WeakMap<Genome, { body: PartNode; castes?: Castes; caste?: number; grafts?: Graft[]; out: PartNode }>();
/**
 * The program this being actually grows: its main body, or the caste it was born as, with what
 * it grafted in its life (see morph.ts). For most beings that is simply `g.body`.
 */
export function bodyOf(g: Genome): PartNode {
  const c = g.caste && g.castes?.of[g.caste - 1];
  if (!c && !g.grafts?.length) return g.body;
  const known = grownBodies.get(g);
  if (known && known.body === g.body && known.castes === g.castes && known.caste === g.caste && known.grafts === g.grafts) return known.out;
  let out = c ? castBody(g.body, c) : g.body;
  if (g.grafts?.length) out = editBody(out, g.grafts);
  grownBodies.set(g, { body: g.body, castes: g.castes, caste: g.caste, grafts: g.grafts, out });
  return out;
}

export interface Phenotype {
  mass: number;
  /** The sphere the world treats the body as (see physics.ts). A compact body's is the sphere that holds it; a long or spread one's is smaller than its reach. */
  radius: number;
  /** How far the body reaches from its core. */
  span: number;
  thrust: number; // swimming power, from tails
  walk: number; // walking power, from legs
  sight: number;
  bite: number;
  armor: number;
  photo: number;
  /** How high its light organs stand above its lowest point. Among neighbours the taller takes the light (see `overshadow`). */
  canopy: number;
  capacity: number;
  /** Compared with water (1): armour is heavy, stores and light organs are light. Denser bodies sink, lighter ones float. */
  density: number;
  upkeep: number; // energy per second just to stay alive (and, while it is growing, to grow)
  parts: number;
  /** How many parts of each organ (a granted kind only when it bears one). */
  roles: Record<BaseRole, number> & Partial<Record<GrantRole, number>>;
  // ---- the later organs (see organs.ts): each one's strength, summed over the parts that carry it
  /** Light it makes of its own. */
  lantern: number;
  /** How far it hears moving bodies and calls (units; 0 = deaf). */
  hearing: number;
  /** How loud its calls are. */
  voice: number;
  /** How strong a hold it has. */
  grip: number;
  /** The share of its body that is gas: past `AIR_DENSITY` in density it rises into the air. */
  float: number;
  /** How much it can draw from the ground once it has taken root. */
  root: number;
  /** How much mind it carries (see `mindOf` in mind.ts). */
  lobe: number;
  /** How far its parts hang below its core: what it can reach down to from the air. */
  hang: number;
  /** How much wing it has: flat plates (light pads, armour plates) with their face to the sky, a pair or a ring counting double a lone one (see `wingOf` and flight.ts). */
  wing: number;
  /** Which stage of growing up this is the body of (`ADULT` for the grown body), and the age in ticks at which it is grown. */
  stage: number;
  grownAt: number;
  /** Its strength in each primitive of the kinds the world was granted (see kinds.ts), if it bears any that live. */
  perks?: Perks;
  /** What its granted organs cost to keep, a second (part of `upkeep`; the bench's bill shows it). */
  granted: number;
}

/** How much of its bounding box each shape fills. A capsule is a solid segment; a disc and a blade are thin. */
export const SHAPE_VOLUME: Record<Shape, number> = { cube: 1, sphere: 0.52, cylinder: 0.79, cone: 0.26, capsule: 0.65, disc: 0.3, blade: 0.15 };
/**
 * What a shape is good at. The four ancestral shapes do every job equally. The
 * newer ones are built for something: a capsule is a limb segment, a disc is a
 * plate or a pad, a blade is a fin, a leaf or a cutting edge. Each is poor at
 * what it is not built for, so no one shape is the cheap answer to everything.
 */
const FIT: Partial<Record<Shape, Partial<Record<Role, number>>>> = {
  // (a capsule is also a cord for a root and a finger for a grip; a disc an eardrum; a sphere holds gas best)
  capsule: { flagellum: 1.15, leg: 1.2, store: 1.1, photo: 0.8, armor: 0.9, root: 1.2, grip: 1.15, float: 0.8, ear: 0.8 },
  disc: { photo: 1.25, armor: 1.25, eye: 0.8, flagellum: 0.7, leg: 0.6, store: 0.4, ear: 1.25, float: 0.5, lobe: 0.8 },
  blade: { flagellum: 1.25, photo: 1.1, mouth: 1.1, armor: 0.6, leg: 0.7, eye: 0.6, store: 0.2, grip: 1.2, float: 0.3, root: 0.9, lobe: 0.6 },
  sphere: { float: 1.15, lobe: 1.1 },
};
/** Each segment further down a jointed tail or leg does this much more than the first (up to `LEVER_SEGMENTS` down): the wave grows as it runs, the stride lengthens. */
export const LEVER = 0.2;
export const LEVER_SEGMENTS = 5;
/** A lopsided body turns as it pushes: it loses up to this share of its swimming and walking. */
export const LOPSIDED = 0.5;
/** Past this the world's sphere grows only `SPREAD` as fast as the body's reach: a long body is mostly water between its parts. */
export const COMPACT = 2;
export const SPREAD = 0.25;
/** Nothing sees further than this, however many eyes it has (what a being senses costs the world time by the square of this). */
export const MAX_SIGHT = 22;
/** Past this many parts each further part costs half as much to keep, and flesh past a mass of 1 costs less the more there is: a giant is dear, but not out of reach. */
export const PARTS_AT_FULL_COST = 12;
export const FLESH_SCALING = 0.75;
/** A light organ under another of the same body is in its shade: it loses up to this share of its light. */
export const SELF_SHADE = 0.8;
/** A neighbour this much shorter than a light-eater takes almost none of its light; `SHORT_SHADE` is the share it still takes. */
export const SHADE_HEIGHT = 2;
export const SHORT_SHADE = 0.2;
/** Energy it takes to grow one unit of mass, paid as upkeep while the body grows up. */
export const GROW_COST = 3;
/** Nothing is grown before this age (ticks), however small and quick. */
export const MIN_GROWN = 40;

// ---- the later organs (see organs.ts for what each one does). What each costs to keep, a second, per unit of it:
/** A lantern's flesh. Its light costs more again while it shines (`organRules.burn`). */
export const LANTERN_UPKEEP = 0.1;
/** An ear, per unit of hearing range: half what an eye costs for its sight. */
export const EAR_UPKEEP = 0.003;
/** Nobody hears further than this, however many ears. */
export const MAX_HEARING = 30;
/** A voice's chamber. Every call costs more again (`organRules.callCost`). */
export const VOICE_UPKEEP = 0.16;
export const GRIP_UPKEEP = 0.12;
export const ROOT_UPKEEP = 0.1;
/** A mind is dear: "intelligence is an ecological choice, not a reward". */
export const LOBE_UPKEEP = 0.1;
/** A display, per unit of ornament past faint and of flesh (a mote's at full boldness costs about a sixth of its upkeep). */
export const ORNAMENT_UPKEEP = 0.1;
/** Ornament up to this is faint: it costs nothing and catches no hunter's eye, so the first cells and the old world's beings pay nothing new. */
export const FAINT_ORNAMENT = 0.2;
/**
 * A wing is not an organ of its own: it is any flat plate a body holds with its face to the sky (see flight.ts),
 * as the body is drawn (client/src/bodies.ts). A light pad of any shape is a plate whose face looks the way it grows
 * (a disc the flattest), and so is an armour plate; a blade light organ is a leaf, its face up when it grows level.
 * A part counts by its area (size²), by how flat it is and by how squarely its face is turned up; a lone part off
 * the midline counts half what one of a pair (or of a ring) does: a pair balances. Fins, tails and legs are not wings.
 */
export function wingOf(p: Pick<PlacedPart, 'shape' | 'role' | 'size' | 'dir' | 'parent' | 'side' | 'ring'>): number {
  if (p.parent < 0) return 0;
  let flat: number, up: number;
  if (p.role === 'photo') {
    if (p.shape === 'blade') { flat = 1; up = Math.sqrt(Math.max(0, 1 - p.dir[1] * p.dir[1])); }
    else { flat = p.shape === 'disc' ? 1 : PAD_WING; up = Math.abs(p.dir[1]); }
  } else if (p.role === 'armor' && p.shape !== 'blade') {
    flat = p.shape === 'disc' ? 1 : PAD_WING; up = Math.abs(p.dir[1]);
  } else return 0;
  return p.size * p.size * flat * up * (p.side !== 0 || p.ring >= 0 ? 1 : 0.5);
}
/** A plate that is not a disc is thicker: it is this much of a wing. */
export const PAD_WING = 0.6;
/** Gas weighs nothing: each share of the body that is float takes this much off its density. */
export const FLOAT_LIFT = 1.5;
/** A body lighter than this rises out of the water into the air. A third of a body or more has to be gas. */
export const AIR_DENSITY = 0.45;
export const MIN_DENSITY = 0.1;

/** The age in ticks at which a body of this many parts is grown. */
export const grownAt = (g: Genome, parts: number) => Math.max(MIN_GROWN, Math.round((g.growth ?? GROWTH_DEFAULT) * parts));

/** What each thing a grown body has costs it to keep, in energy a second. `measure()` adds these up as its upkeep; the bench shows them one by one. */
export interface UpkeepBill {
  living: number; flesh: number; parts: number; sight: number; tails: number; legs: number; mouths: number;
  lantern: number; hearing: number; voice: number; grip: number; root: number; lobe: number;
  /** Organs of the kinds the world was granted (see petition.ts). */
  granted: number;
}
export function upkeepBill(ph: Pick<Phenotype, 'mass' | 'parts' | 'sight' | 'thrust' | 'walk' | 'bite' | 'lantern' | 'hearing' | 'voice' | 'grip' | 'root' | 'lobe'> & { granted?: number }): UpkeepBill {
  // flesh costs less per unit the more there is of it, and parts past a dozen cost half as much each
  const flesh = ph.mass <= 1 ? ph.mass : Math.pow(ph.mass, FLESH_SCALING);
  const counted = ph.parts <= PARTS_AT_FULL_COST ? ph.parts : PARTS_AT_FULL_COST + (ph.parts - PARTS_AT_FULL_COST) / 2;
  return {
    living: 0.12, flesh: 0.18 * flesh, parts: 0.03 * counted, sight: 0.012 * ph.sight, tails: 0.04 * ph.thrust, legs: 0.04 * ph.walk, mouths: 0.1 * ph.bite,
    lantern: LANTERN_UPKEEP * ph.lantern, hearing: EAR_UPKEEP * ph.hearing, voice: VOICE_UPKEEP * ph.voice, grip: GRIP_UPKEEP * ph.grip, root: ROOT_UPKEEP * ph.root, lobe: LOBE_UPKEEP * ph.lobe,
    granted: ph.granted ?? 0,
  };
}
// (added in the same order as the sum this replaced, so the live world's numbers do not move by a rounding)
const sumBill = (b: UpkeepBill) => b.living + b.flesh + b.parts + b.sight + b.tails + b.legs + b.mouths + b.lantern + b.hearing + b.voice + b.grip + b.root + b.lobe + b.granted;

/** What a body of these placed parts can do and costs to keep. */
function measure(placed: PlacedPart[]): Phenotype {
  const roles = Object.fromEntries(ROLES.map((r) => [r, 0])) as Phenotype['roles'];
  let heavy = 0, light = 0, offside = 0;
  let mass = 0, span = 0, thrust = 0, walk = 0, sightSum = 0, bite = 0, armor = 0, photo = 0, store = 0;
  let low = 0, lit = 0;
  let lantern = 0, earSum = 0, voice = 0, grip = 0, gas = 0, root = 0, lobe = 0, hang = 0, wing = 0;
  let perks: Perks | undefined, granted = 0;
  const pads: PlacedPart[] = [];
  for (const p of placed) {
    const s = p.size;
    const volume = SHAPE_VOLUME[p.shape] * s * s * s;
    const fit = FIT[p.shape]?.[p.role] ?? 1;
    mass += volume;
    offside += volume * p.pos[0];
    if (p.role === 'armor') heavy += volume;
    else if (p.role === 'store' || p.role === 'photo') light += volume;
    span = Math.max(span, Math.hypot(p.pos[0], p.pos[1], p.pos[2]) + s / 2);
    low = Math.min(low, p.pos[1] - s / 2);
    hang = Math.max(hang, -p.pos[1] + s / 2);
    roles[p.role] = (roles[p.role] ?? 0) + 1;
    // a flat plate with its face to the sky is a wing, whatever else it does
    wing += wingOf(p);
    // a segment further down a chain is on a longer lever
    const lever = 1 + LEVER * Math.min(p.seg, LEVER_SEGMENTS);
    switch (p.role) {
      // a tail pushes water the way it points, so one that trails behind drives best (+z is forward)
      case 'flagellum': thrust += s * s * 3 * fit * lever * (0.3 + 0.35 * (1 - p.dir[2])); break;
      // a leg pushes on what the body stands on, so one that reaches down carries best
      case 'leg': walk += s * s * 3 * fit * lever * (0.4 + 0.6 * Math.min(1, 0.7 * (1 - p.dir[1]))); break;
      // a mouth meets what the body swims at, so one that opens forward bites best; an eye sees most looking ahead or up
      case 'mouth': bite += s * s * fit * (0.75 + 0.25 * p.dir[2]); break;
      case 'eye': sightSum += s * fit * (0.8 + 0.2 * Math.max(p.dir[1], p.dir[2])); break;
      case 'photo': pads.push(p); break;
      case 'armor': armor += s * s * fit; break;
      case 'store': store += s * s * s * fit; break;
      case 'lantern': lantern += s * s * fit; break;
      case 'ear': earSum += s * fit; break;
      case 'voice': voice += s * s * fit; break;
      case 'grip': grip += s * s * fit; break;
      case 'float': gas += volume * fit; break;
      case 'root': root += s * s * fit; break;
      case 'lobe': lobe += s * s * fit; break;
      default: {
        // a kind the world was granted: its strength in its primitive, and what that costs (an empty slot's part is only flesh)
        const k = kindOf(p.role);
        if (!k) break;
        const strength = s * s * k.power;
        (perks ??= {})[k.primitive] = (perks[k.primitive] ?? 0) + strength;
        granted += strength * k.upkeep;
      }
    }
  }
  // Light comes from above. A pad that faces up catches a little more, one that faces down a little less;
  // and a pad that lies under another pad of the same body is in its shade. Pads spread out, or held up
  // on a stalk above the rest, each catch their full share.
  for (const p of pads) {
    const s = p.size;
    let open = 1;
    for (const q of pads) {
      if (q === p) continue;
      const footprints = (s + q.size) * 0.6;
      const apart = Math.hypot(q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]);
      if (apart >= footprints) continue;
      // how much of `q` lies over `p`: none if it is below, half each if they are level
      const over = Math.min(1, Math.max(0, 0.5 + (q.pos[1] - p.pos[1]) / (s + q.size)));
      open *= 1 - SELF_SHADE * (1 - apart / footprints) * over * Math.min(1, (q.size * q.size) / (s * s));
    }
    const caught = s * s * (FIT[p.shape]?.photo ?? 1) * (0.95 + 0.15 * p.dir[1]) * open;
    photo += caught;
    lit += caught * (p.pos[1] - low);
  }
  // a body heavier on one side than the other turns as it pushes
  const trim = 1 - LOPSIDED * Math.min(1, (2 * Math.abs(offside)) / Math.max(mass, 0.1) / Math.max(span, 0.5));
  thrust *= trim;
  walk *= trim;
  wing *= trim;
  const radius = span <= COMPACT ? span : COMPACT + SPREAD * (span - COMPACT);
  // eyes see far; without them a body still feels what is about to touch it
  const sight = Math.max(Math.min(MAX_SIGHT, 2.5 + 9 * Math.sqrt(sightSum)), radius + 1);
  const capacity = 25 + mass * 15 + store * 60;
  const n = placed.length;
  // ears hear further than eyes see, more coarsely
  const hearing = earSum > 0 ? Math.min(MAX_HEARING, 10 + 18 * Math.sqrt(earSum)) : 0;
  const upkeep = sumBill(upkeepBill({ mass, parts: n, sight, thrust, walk, bite, lantern, hearing, voice, grip, root, lobe, granted }));
  const float = Math.min(1, gas / Math.max(mass, 0.1));
  // (a body with no gas in it is as dense as it always was; gas takes off from there)
  let density = Math.max(MIN_DENSITY, Math.min(1.3, Math.max(0.8, 1 + (0.6 * heavy - 0.4 * light) / Math.max(mass, 0.1))) - FLOAT_LIFT * float);
  // a granted buoyancy holds a body up in the water without gas: lighter, but never light enough to fly
  if (perks?.buoy && density > PERK.buoyFloor) density = Math.max(PERK.buoyFloor, density - (PERK.buoyLift * perks.buoy) / Math.max(mass, 0.1));
  return {
    density,
    mass, radius, span, thrust, walk, sight, bite, armor: armor / Math.max(mass, 0.1), photo, canopy: photo > 0 ? lit / photo : 0, capacity, upkeep,
    parts: n, roles, stage: ADULT, grownAt: 0,
    lantern, hearing, voice, grip, float, root, lobe, hang, wing,
    ...(perks ? { perks } : {}), granted,
  };
}

/** A grafted part costs this much a second to keep, on top of its flesh: the body fights what it did not grow from its own plan. */
export const GRAFT_UPKEEP = 0.02;
/** What the parts it grafted on cost a second to keep, beyond their flesh (charged by `express()` on top of `upkeepBill`). */
export const graftUpkeep = (g: Pick<Genome, 'grafts'>) => {
  let n = 0;
  for (const k of g.grafts ?? []) if (k.op === 'grow') n += k.pair ? 2 : 1;
  return GRAFT_UPKEEP * n;
};

/** What a display bolder than faint costs a second, on a body of this much flesh (charged by `express()` on top of `upkeepBill`). */
export const displayUpkeep = (g: Pick<Genome, 'display'>, mass: number) =>
  ORNAMENT_UPKEEP * Math.max(0, (g.display?.ornament ?? 0) - FAINT_ORNAMENT) * (0.5 + Math.pow(mass, FLESH_SCALING));

/**
 * The phenotype: everything measurable about the body a genome grows. With a
 * `stage` short of `ADULT` it is the body part-grown: fewer and smaller parts,
 * so cheaper and weaker, but paying to grow toward the next stage.
 */
export function express(g: Genome, stage = ADULT): Phenotype {
  const at = Math.min(ADULT, Math.max(0, Math.floor(stage)));
  const ph = measure(layout(g, at));
  ph.stage = at;
  // a display bolder than faint is paid for over the whole body, whatever its stage (see mate.ts)
  ph.upkeep += displayUpkeep(g, ph.mass);
  // (and grafted parts, which the body keeps at a price: see shape.ts)
  if (g.grafts) ph.upkeep += graftUpkeep(g);
  if (at === ADULT) {
    ph.grownAt = grownAt(g, ph.parts);
    return ph;
  }
  ph.grownAt = grownAt(g, layout(g).length);
  // growing costs: the flesh the next stage adds, paid for over the time this stage lasts (upkeep is per second, ten ticks)
  const next = layout(g, at + 1);
  let more = -ph.mass;
  for (const p of next) more += SHAPE_VOLUME[p.shape] * p.size * p.size * p.size;
  ph.upkeep += (GROW_COST * Math.max(0, more)) / (ph.grownAt / ADULT / 10);
  return ph;
}

/**
 * How much of a light-eater's light a neighbouring light-eater takes, by their heights: all of
 * its share if it stands as tall or taller, less the shorter it is. Height wins the light.
 */
export const overshadow = (theirs: Pick<Phenotype, 'canopy'>, mine: Pick<Phenotype, 'canopy'>) =>
  Math.min(1, Math.max(SHORT_SHADE, 1 + ((theirs.canopy - mine.canopy) * (1 - SHORT_SHADE)) / SHADE_HEIGHT));

/** Colour distance on the hue circle. Small = close relatives. */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
}
export const KIN_DISTANCE = 0.05;

export const encodeGenome = (g: Genome) => JSON.stringify(g);
export function decodeGenome(s: string): Genome {
  const raw = JSON.parse(s) as Genome, old = !raw.skin; // (cleaning fills a skin in)
  const g = sanitize(raw);
  // a genome from before skins had genes is also from before bodies had sides: what goes somewhere, or bites, grows two-sided from here on
  if (old && grow(g.body).some((p) => p.role === 'flagellum' || p.role === 'leg' || p.role === 'mouth')) {
    g.body = sanitizeBody({ ...g.body, sides: 2 });
  }
  return g;
}
