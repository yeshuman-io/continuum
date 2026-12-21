/**
 * The Made: structures that walk.
 *
 * "A Made is a structure with joints, a power source and a reflex. It is assembled at a site from
 * a plan, exactly as a monument is. Its plan is a recipe in the same language as buildings, plus
 * joints and a behaviour table copied from the reflex weights a living genome already carries."
 *
 *  - The plan. A recipe (recipe.ts) whose legs are a ring of jointed pieces (`joint` on a piece:
 *    it swings about its top as the structure walks) under a body in its makers' own shapes, and a
 *    `made` spec: its kind (hauler, warden or ark), its power (leaf-glass panels that bask, or a
 *    furnace fed at the vents) and its table (seven reflex weights copied from a living genome).
 *    `madeGuard()` says whether a plan can walk: legs, a body, and within the Made's budgets.
 *  - The wright. Now and then (`planEvery` ticks) one being stops to plan a Made: a builder with a
 *    plan of its own, grown and fed, whose people stand a finished structure. It pays `planCost`
 *    and marks the frame out beside that structure. Its people's architecture becomes the Made's:
 *    a column people build stilt-legged striders of stacked drums, a block people low haulers with
 *    a cantilevered back, a people whose plans hold domes walking domes. A people that once walked
 *    on legs give it as many as they had.
 *  - Assembly. The frame is a site like any other: kin bring their energy and the pieces appear in
 *    order, lowest first. When the last is laid the frame wakes. Its lamp, where a living being's
 *    core would be, is blank, unless one of its people died by the frame while it rose: then the
 *    lamp holds that fresh core, and the Made carries that being's reflex weights instead of the
 *    wright's. The world says nothing about what that means. Its pieces leave the `piece` table:
 *    they are the Made's body now.
 *  - Life. A Made walks the ground and the seabed, slowly, and will not take a slope steeper than
 *    `slope`. It pays upkeep for every piece. Panels earn in the light; a furnace at a living vent.
 *    So it has habits like an animal: it basks, or keeps to the vents. Its table steers it, pull
 *    by pull, as a genome's behaviour steers a being (each pull is labelled, and its strongest is
 *    its state). Without energy it wears out, and in any case after `life` ticks; then it falls,
 *    and its pieces lie where it fell as loose rubble.
 *  - Work, by kind. A hauler carries loose pieces to its people's unfinished site (a carried piece
 *    pays toward the next planned one). A warden keeps by its people's site and drives off hunters
 *    of other peoples. An ark carries its people's young to new ground. (The vision's crane, cutter
 *    and chronicle-beast are not built: see docs/world/MADE.md.)
 *  - Foundries. A Made with energy to spare and some age may mark out a copy of its own plan, with
 *    errors (`error`), and feed it from its own store (`copyRate`); kin, and haulers, may help.
 *    So the Made can outlive their makers, and the Made left alone are a second kingdom whose
 *    genes are recipes. At most `cap` Made and `frames` frames at once.
 *
 * Every power is paid in energy, nothing is scripted, and with `on` 0 none of this runs and no
 * randomness is drawn: the world is exactly the world before the Made. The Made draw their own
 * randomness (from the tick), so a world with the Made on runs as before until one is planned.
 *
 * What is stored: the `made` table (new, added, never changed): one row per Made. A frame is a
 * site row whose recipe carries the `made` spec. The recently dead by a frame and the counts live
 * in memory (`World.madeMem`) and start empty after a restart.
 */
import type { Piece, PieceShape } from './build';
import { yawQuat } from './build';
import { climate, sunAt } from './climate';
import { ADULT, hueDistance, KIN_DISTANCE, type Genome, type Phenotype } from './genome';
import { expandRecipe, MADE_TABLE, RECIPE_VERSION, sanitizeRecipe, type MadeKind, type MadePower, type MadeTable, type Plan, type Recipe, type RecipeNode } from './recipe';
import { gauss, mulberry32, type Rng, uniform } from './rng';
import { groundAt, SEA_LEVEL, slopeAt, WORLD_RADIUS } from './terrain';
import {
  canEat, lendToSite, levelEnough, lightAt, phenotypeAt, pieceCost, PLAN_HEIGHT, planOf, roomForSite, siteBase, TICK_SECONDS, ventsOf,
  type ChronicleEntry, type Site, type StepDelta, type World,
} from './world';

/** The dials. With `on` 0 no Made is planned, none wakes, and none that stands moves or works. */
export const madeRules = {
  on: 1,
  /** Speeds the Made up for short runs: plans come this many times as often, and Made may copy themselves this many times sooner and faster. */
  fast: 1,
  /** Ticks between wrights: one being plans a Made at most this often (9,000: fifteen minutes). */
  planEvery: 9000,
  /** What planning a Made costs the wright, in energy. */
  planCost: 6,
  /** The most Made in the world at once. */
  cap: 24,
  /** The most frames rising at once (a wright's or a foundry's). */
  frames: 3,
  /** How fast a Made walks, units a second. */
  speed: 0.5,
  /** The steepest ground it will walk: rise (or fall) per unit of ground covered. */
  slope: 0.9,
  /** Upkeep, energy a second for each piece. */
  upkeep: 0.01,
  /** Panels: energy a second for each unit of panel in full light. */
  panel: 0.1,
  /** A furnace: energy a second at the heart of a vent in full flow. */
  furnace: 1.2,
  /** Ticks of wear before a Made falls whatever it eats (60,000: a hundred minutes). */
  life: 60000,
  /** Ticks without energy before it falls. */
  starve: 1200,
  /** The share of a hauled piece's cost that goes toward the site's next planned piece. */
  haul: 1,
  /** How far from its site a warden goes after a hunter. */
  guard: 9,
  /** Energy a warden's shove costs the hunter (the warden pays a third as much). */
  shove: 6,
  /** Young an ark carries at once. */
  seats: 3,
  /** How young a being must be for an ark to take it aboard, in ticks of age (young grow up in seconds, so an ark takes the newly grown too). */
  youth: 600,
  /** A Made may begin a copy of itself once it holds this share of what it can hold... */
  copyAt: 0.8,
  /** ...and is this many ticks old. */
  copyAge: 6000,
  /** Energy a second it puts into its copy's frame while it stands at it. */
  copyRate: 0.5,
  /** How much a copied plan differs: the chance each number is jittered, and a tenth of that for a leg more or less. */
  error: 0.35,
};
export type MadeRules = typeof madeRules;
const defaults: MadeRules = { ...madeRules };
export function setMadeRules(patch: Partial<MadeRules>): void {
  Object.assign(madeRules, patch);
}
export function resetMadeRules(): void {
  setMadeRules(defaults);
}

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;
type Once = (key: string) => boolean;

/** Hard budgets for a Made's plan, whatever it says. */
export const MADE_MAX_PIECES = 24;
export const MADE_MAX_HEIGHT = 7;
export const MADE_MAX_RADIUS = 3.5;
/** A core is fresh for this many ticks after death (a minute and a half). */
export const LAMP_FRESH = 900;
/** How close a Made must stand to a piece, a being or a site's edge to act on it. */
const REACH = 1.6;

export const KIND_NAMES: Record<MadeKind, string> = { hauler: 'lintel-bearer', warden: 'lamp-warden', ark: 'seed-ark' };
export const KIND_JOBS: Record<MadeKind, string> = { hauler: 'hauls loose pieces to its people\'s rising structures', warden: 'keeps by its people\'s site and drives off hunters', ark: 'carries its people\'s young to new ground' };

// ---------------------------------------------------------------- records

/** What a Made keeps from tick to tick: what it carries, what it is after, where home is, and what it has done. Stored as JSON in its row. */
export interface MadeData {
  /** The piece it carries (a hauler). */
  carry?: { shape: PieceShape; sx: number; sy: number; sz: number; hue: number };
  /** The loose piece it is going for, the hunter it is driving off, the young it is going for. */
  aim?: number;
  /** Young it carries (an ark), where it is taking them, and since when. */
  riders?: number[];
  dest?: [number, number];
  /** Where its first rider boarded. */
  from?: [number, number];
  since?: number;
  /** Home: where it woke, or its people's nearest structure. */
  hx: number; hz: number;
  /** Its copy's frame (a site id), while it rises. */
  frame?: number;
  /** Ticks it has gone without energy. */
  starving: number;
  /** Units walked, and what it has done. */
  walked: number;
  hauls: number; drove: number; carried: number; trips: number; copies: number;
  /** The tick it outlived its makers (no being of its people is left alive). */
  wild?: number;
  /** The wright whose plan it is (its first ancestor's), and the being whose core is in its lamp. */
  wright: number;
}

export interface Made {
  id: number;
  kind: MadeKind;
  /** Its plan: a recipe with joints and a `made` spec. */
  recipe: Recipe;
  /** Where it stands: x, z, and the ground under it. */
  x: number; y: number; z: number;
  heading: number;
  energy: number;
  /** 0 when new; at 1 it falls. */
  wear: number;
  /** Its makers' colour. */
  hue: number;
  /** '' for a blank lamp, or 'core:<id>': the core of a being of its people that died by its frame. */
  lamp: string;
  born: number;
  /** Its strongest pull this tick, in words. */
  state: string;
  /** 0 for a wright's, one more for each foundry copy. */
  gen: number;
  /** The Made whose foundry copied it, 0 for a wright's. */
  parent: number;
  data: MadeData;
}

/** In memory only: the dead lately fallen by a rising frame, and counts of what the Made do. */
export interface MadeMemory {
  /** Frames rising now (kept up to date each step), so a death need look for them only when there are some. */
  frames: number;
  dead: { id: number; hue: number; x: number; z: number; tick: number; table: MadeTable }[];
  tally: {
    plans: number; woken: number; copied: number; cores: number; hauls: number; drove: number; carried: number; trips: number;
    fallen: number; wild: number; byKind: Record<MadeKind, number>; lives: number[];
  };
}

export function madeOf(world: World): MadeMemory {
  return (world.madeMem ??= {
    frames: 0, dead: [],
    tally: { plans: 0, woken: 0, copied: 0, cores: 0, hauls: 0, drove: 0, carried: 0, trips: 0, fallen: 0, wild: 0, byKind: { hauler: 0, warden: 0, ark: 0 }, lives: [] },
  });
}

// ---------------------------------------------------------------- the body a plan makes

export interface MadeLeg {
  /** Plan pieces of the leg, lowest first. */
  pieces: number[];
  /** Where it hangs from (the top of its highest piece), in the plan's frame. */
  x: number; z: number; hip: number;
  /** Its turn in the gait, radians. */
  phase: number;
  swing: number;
}

export interface MadeBody {
  plan: Plan;
  legs: MadeLeg[];
  /** For each plan piece, its leg, or -1 for the body. */
  legOf: number[];
  /** The legs' height: the body is carried this high. */
  hip: number;
  height: number;
  radius: number;
  /** Area that basks (panels): the broadest piece of the body. */
  panel: number;
  capacity: number;
  pieces: number;
}

/** What a Made costs to keep, energy a second, standing (walking costs half as much again). The bench and the inspector read it here. */
export const madeUpkeep = (recipe: Recipe) => madeRules.upkeep * madeBody(recipe).pieces;

const bodyCache = new WeakMap<Recipe, MadeBody>();

/** What a Made's plan makes: its legs (ring-placed stacks of jointed pieces), its body above them, and what it costs. */
export function madeBody(recipe: Recipe): MadeBody {
  let body = bodyCache.get(recipe);
  if (body) return body;
  const plan = expandRecipe(recipe, PLAN_HEIGHT);
  const legOf = plan.pieces.map(() => -1);
  const legs: MadeLeg[] = [];
  plan.pieces.forEach((p, i) => {
    if (!p.joint) return;
    let leg = legs.findIndex((l) => Math.hypot(l.x - p.x, l.z - p.z) < 0.3);
    if (leg < 0) {
      legs.push({ pieces: [], x: p.x, z: p.z, hip: 0, phase: 0, swing: 0 });
      leg = legs.length - 1;
    }
    const l = legs[leg];
    l.pieces.push(i);
    l.hip = Math.max(l.hip, p.y + p.sy);
    l.swing = Math.max(l.swing, p.joint);
    legOf[i] = leg;
  });
  // the gait: legs in turn around the ring, neighbours opposite (an even number walks in two sets, an odd one in a wave)
  const order = legs.map((l, i) => ({ i, a: Math.atan2(l.x, l.z) })).sort((a, b) => a.a - b.a);
  order.forEach(({ i }, k) => { legs[i].phase = legs.length % 2 === 0 ? (k % 2) * Math.PI : (k * 2 * Math.PI) / legs.length; });
  const hip = legs.reduce((h, l) => Math.max(h, l.hip), 0);
  let panel = 0;
  plan.pieces.forEach((p, i) => { if (legOf[i] < 0) panel = Math.max(panel, p.sx * p.sz); });
  const n = plan.pieces.length;
  body = { plan, legs, legOf, hip, height: plan.height, radius: plan.radius, panel, capacity: 20 + 5 * n, pieces: n };
  bodyCache.set(recipe, body);
  return body;
}

/** Why a plan cannot walk, or undefined if it can: a Made spec, two legs or more, a body to carry, and the budgets. */
export function madeGuard(recipe: Recipe | undefined): string | undefined {
  if (!recipe?.made) return 'no Made spec: a building, not a Made';
  const b = madeBody(recipe);
  if (b.legs.length < 2) return `${b.legs.length} legs: it needs two or more jointed legs`;
  if (b.legOf.every((l) => l >= 0)) return 'all legs: nothing for them to carry';
  if (b.plan.pieces.some((p, i) => b.legOf[i] < 0 && p.y < b.hip - 1e-3)) return 'its body hangs below its hips';
  if (b.plan.pieces.length > MADE_MAX_PIECES) return `${b.plan.pieces.length} pieces: at most ${MADE_MAX_PIECES}`;
  if (b.height > MADE_MAX_HEIGHT) return `${b.height.toFixed(1)} tall: at most ${MADE_MAX_HEIGHT}`;
  if (b.radius > MADE_MAX_RADIUS) return `${b.radius.toFixed(1)} wide: at most ${MADE_MAX_RADIUS}`;
  return undefined;
}

// ---------------------------------------------------------------- plans

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const piece = (shape: PieceShape, w: number, h: number, d: number, extra: Partial<Extract<RecipeNode, { op: 'piece' }>> = {}): RecipeNode => ({ op: 'piece', shape, w, h, d, ...extra });

/** The reflex weights a Made carries: seven of a genome's behaviour weights, copied. */
export function tableOf(g: Genome): MadeTable {
  const b = g.behaviour as unknown as Record<string, number>;
  return Object.fromEntries(MADE_TABLE.map((k) => [k, clamp(b[k] ?? 0, -1, 1.5)])) as MadeTable;
}

/**
 * A wright's plan for a Made of a kind, in its people's architecture: their piece shape and
 * proportions (`style`), the shapes their plans use, and the legs their own bodies walk on.
 */
export function designMade(rng: Rng, g: Genome, ph: Pick<Phenotype, 'roles'>, kind: MadeKind, power: MadePower, by: number): Recipe | undefined {
  const st = g.style;
  const known = g.recipe ? JSON.stringify(g.recipe.root) : '';
  const columns = st.shape === 'column';
  const domes = known.includes('"dome"');
  const gates = /"op":"row","n":2,/.test(known);
  // a people who were once tripods build tripods; without legs of their own, the kind decides
  const walked = ph.roles.leg ?? 0;
  const n = walked >= 2 ? clamp(walked, 2, 6) : kind === 'hauler' ? (columns ? 4 : 6) : columns && kind === 'warden' ? 3 : 4;
  const legShape: PieceShape = columns ? 'column' : 'block';
  const legW = clamp(st.w * 0.45, 0.3, 0.55);
  const swing = uniform(rng, 0.3, 0.6);
  const seg = (h: number) => piece(legShape, legW, h, legW, { joint: swing });
  // striders stand tall on stacked drums; block peoples' legs are short and squat
  const leg: RecipeNode = columns
    ? { op: 'stack', of: Array.from({ length: kind === 'ark' ? 2 : 3 }, () => seg(uniform(rng, 0.5, 0.8))) }
    : kind === 'ark' ? seg(uniform(rng, 0.5, 0.7)) : { op: 'stack', of: [seg(uniform(rng, 0.45, 0.6)), seg(uniform(rng, 0.4, 0.55))] };
  const r = kind === 'hauler' ? uniform(rng, 0.8, 1.1) : uniform(rng, 0.6, 0.9);
  const legs: RecipeNode = { op: 'ring', n, r, of: leg };
  const span = 2 * (r + legW);
  let body: RecipeNode[];
  if (kind === 'hauler') {
    // a broad slab back, wider than its legs stand: cantilevered
    body = [piece('block', span + uniform(rng, 0.8, 1.6), uniform(rng, 0.3, 0.4), span + uniform(rng, 0.1, 0.5))];
    if (columns) body.unshift(piece('column', span * 0.7, uniform(rng, 0.3, 0.5), span * 0.7));
  } else if (kind === 'warden') {
    const cap = piece(domes ? 'dome' : 'pyramid', 1, uniform(rng, 0.7, 1.1), 1, { fit: true });
    if (gates) body = [piece('block', span, 0.3, span * 0.7), { op: 'row', n: 2, gap: uniform(rng, 0.5, 0.8), of: piece('column', 0.35, uniform(rng, 0.8, 1.1), 0.35) }, piece('block', 1, 0.3, 1, { fit: true })];
    else if (columns) body = [{ op: 'tower', n: 2, shrink: 0.8, turn: 0, of: piece('column', span * 0.8, uniform(rng, 0.45, 0.6), span * 0.8) }, cap];
    else body = [piece('block', span * 0.9, uniform(rng, 0.6, 0.8), span * 0.9), cap];
  } else {
    // a walking dome
    body = [piece('block', 1, 0.25, 1, { fit: true }), piece('dome', 1, uniform(rng, 1, 1.4), 1, { fit: true })];
  }
  const recipe = sanitizeRecipe({
    v: RECIPE_VERSION, root: { op: 'stack', of: [legs, ...body] },
    name: KIND_NAMES[kind].replace(/^./, (c) => c.toUpperCase()), by, tier: 1,
    made: { kind, power, table: tableOf(g), gen: 0 },
  });
  return recipe && !madeGuard(recipe) ? recipe : undefined;
}

function nodesOf(n: RecipeNode, out: RecipeNode[] = []): RecipeNode[] {
  out.push(n);
  if (n.op === 'stack') for (const k of n.of) nodesOf(k, out);
  else if (n.op !== 'piece') nodesOf(n.of, out);
  return out;
}

/**
 * A foundry's copy of a plan, with errors: sizes, swings, the number of legs and the table drift,
 * and once in a long while the power changes. Returns the plan unchanged if the copy could not walk.
 */
export function copyPlan(recipe: Recipe, rng: Rng, m = madeRules.error): Recipe {
  const r = JSON.parse(JSON.stringify(recipe)) as Recipe;
  const j = (x: number, s = 0.12) => (rng() < m ? x * Math.exp(gauss(rng) * s) : x);
  for (const n of nodesOf(r.root)) {
    if (n.op === 'piece') { n.w = j(n.w); n.h = j(n.h); n.d = j(n.d); if (n.joint) n.joint = j(n.joint, 0.2); }
    else if (n.op === 'ring') { n.r = j(n.r); if (rng() < m * 0.1) n.n += rng() < 0.5 ? 1 : -1; }
    else if (n.op === 'row' || n.op === 'grid') n.gap = Math.max(0, n.gap + (rng() < m ? gauss(rng) * 0.1 : 0));
  }
  const spec = r.made!;
  for (const k of MADE_TABLE) if (rng() < m) spec.table[k] += gauss(rng) * 0.1;
  if (rng() < m * 0.03) spec.power = spec.power === 'panel' ? 'furnace' : 'panel';
  spec.gen += 1;
  const out = sanitizeRecipe(r);
  return out && !madeGuard(out) ? out : { ...recipe, made: { ...recipe.made!, gen: recipe.made!.gen + 1 } };
}

/** A Made's plan in plain words: "a lintel-bearer: a slab back on 6 block legs, panels". */
export function describeMade(recipe: Recipe): string {
  const spec = recipe.made;
  if (!spec) return 'not a Made';
  const b = madeBody(recipe);
  const legs = b.legs.length, segs = b.legs[0]?.pieces.length ?? 0;
  const legShape = b.plan.pieces[b.legs[0]?.pieces[0] ?? 0]?.shape ?? 'block';
  const top = b.plan.pieces.filter((_, i) => b.legOf[i] < 0);
  const back = top.some((p) => p.shape === 'dome') ? (spec.kind === 'ark' ? 'a walking dome' : 'a domed body') : top.some((p) => p.shape === 'pyramid') ? 'a peaked body' : top.length === 1 ? 'a slab back' : `a body of ${top.length} pieces`;
  return `${KIND_NAMES[spec.kind]}: ${back} on ${legs} ${legShape === 'column' ? (segs > 1 ? 'legs of stacked drums' : 'column legs') : 'block legs'}, ${b.plan.pieces.length} pieces, ${b.height.toFixed(1)} tall, ${spec.power === 'panel' ? 'leaf-glass panels' : 'a furnace'}`;
}

// ---------------------------------------------------------------- pose (shared with the renderer)

export interface MadePose { shape: PieceShape; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number; sx: number; sy: number; sz: number; leg: number }

/** Where each piece of a Made stands as it walks, at a point `phase` (radians) in its stride: legs swing about their hips, the body rides them. */
export function poseMade(m: Pick<Made, 'x' | 'y' | 'z' | 'heading' | 'recipe'>, phase: number, out: MadePose[] = []): MadePose[] {
  const b = madeBody(m.recipe);
  const c = Math.cos(m.heading), s = Math.sin(m.heading);
  const bob = 0.05 * Math.abs(Math.sin(phase));
  out.length = 0;
  b.plan.pieces.forEach((p, i) => {
    let lx = p.x, ly = p.y + p.sy / 2, lz = p.z, pitch = 0;
    const leg = b.legOf[i];
    if (leg >= 0) {
      const l = b.legs[leg], a = phase + l.phase;
      pitch = l.swing * 0.6 * Math.sin(a);
      // swung about the hip (the plan's x axis: it walks along z), and lifted as it comes forward
      const dy = ly - l.hip, dz = lz - l.z, cp = Math.cos(pitch), sp = Math.sin(pitch);
      ly = l.hip + dy * cp - dz * sp + 0.12 * Math.max(0, Math.cos(a)) + bob;
      lz = l.z + dy * sp + dz * cp;
    } else ly += bob;
    // turn: yaw of the Made, then the leg's pitch, then the piece's own yaw
    const hy = (m.heading + 0) / 2, qy0 = Math.sin(hy), qw0 = Math.cos(hy);
    const hp = pitch / 2, qx1 = Math.sin(hp), qw1 = Math.cos(hp);
    const hz = p.yaw / 2, qy2 = Math.sin(hz), qw2 = Math.cos(hz);
    // (yaw0 * pitch) then * yaw2
    const ax = qw0 * qx1, ay = qy0 * qw1, az = -qy0 * qx1, aw = qw0 * qw1;
    const qx = ax * qw2 - az * qy2, qy = ay * qw2 + aw * qy2, qz = az * qw2 + ax * qy2, qw = aw * qw2 - ay * qy2;
    out.push({ shape: p.shape, x: m.x + c * lx + s * lz, y: m.y + ly, z: m.z - s * lx + c * lz, qx, qy, qz, qw, sx: p.sx, sy: p.sy, sz: p.sz, leg });
  });
  return out;
}

/** Where a Made's lamp burns: housed under its body, between its legs, where a living being's core would be. */
export function lampOf(m: Pick<Made, 'x' | 'y' | 'z' | 'recipe'>): [number, number, number] {
  const b = madeBody(m.recipe);
  return [m.x, m.y + b.hip - Math.min(0.3, b.hip * 0.25), m.z];
}

// ---------------------------------------------------------------- helpers

const kinOf = (a: number, b: number) => hueDistance(a, b) < KIN_DISTANCE;
const isFrame = (s: Site) => !!s.recipe.made;

/** A spot beside a structure for a frame of this radius: level, clear of other sites, on the same ground (dry or sea) as the structure. */
function frameSpot(world: World, rng: Rng, cx: number, cz: number, near: number, radius: number): [number, number] | undefined {
  const dry = groundAt(cx, cz) >= SEA_LEVEL;
  for (let k = 0; k < 16; k++) {
    const a = rng() * Math.PI * 2, d = near + radius + 1 + rng() * 6;
    const x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
    if (Math.hypot(x, z) + radius > WORLD_RADIUS - 2) continue;
    if ((groundAt(x, z) >= SEA_LEVEL) !== dry || !levelEnough(x, z, radius)) continue;
    let clear = true;
    for (const s of world.sites.values()) if (Math.hypot(s.x - x, s.z - z) < radius + planOf(s).radius + 1) { clear = false; break; }
    if (clear) return [x, z];
  }
  return undefined;
}

function markFrame(world: World, recipe: Recipe, x: number, z: number, yaw: number, hue: number, founderId: number): Site {
  const site: Site = {
    id: world.meta.nextId++, x, z, yaw, hue, founderId, founded: world.meta.tick, recipe,
    progress: 0, funded: 0, lastWorked: world.meta.tick, done: 0, pieceIds: [],
  };
  world.sites.set(site.id, site);
  return site;
}

/** Note a death by a rising frame: the core of one of its people may go into its lamp. Called only while frames are rising. */
export function noteDeath(world: World, id: number): void {
  const b = world.beings.get(id), lin = world.lineage.get(id);
  if (!b || !lin) return;
  for (const s of world.sites.values()) {
    if (s.done || !s.recipe.made || !kinOf(s.hue, lin.genome.hue)) continue;
    if (Math.hypot(s.x - b.x, s.z - b.z) > planOf(s).radius + 4) continue;
    const mem = madeOf(world);
    mem.dead.push({ id, hue: lin.genome.hue, x: b.x, z: b.z, tick: world.meta.tick, table: tableOf(lin.genome) });
    if (mem.dead.length > 16) mem.dead.shift();
    return;
  }
}

// ---------------------------------------------------------------- the wright

/** One being plans a Made: a builder with a plan of its own, grown and fed, by a finished structure of its people. */
function wright(world: World, rng: Rng, delta: StepDelta, say: Say, once: Once): void {
  const standing = [...world.sites.values()].filter((s) => s.done && !isFrame(s));
  if (!standing.length) return;
  let best: { id: number; g: Genome; ph: Phenotype; home: Site } | undefined, bestScore = 0;
  for (const b of world.beings.values()) {
    const g = world.lineage.get(b.id)?.genome;
    if (!g?.recipe || g.behaviour.build <= 0) continue;
    const ph = phenotypeAt(g, b.age);
    if (ph.stage !== ADULT || b.energy < madeRules.planCost + 0.4 * ph.capacity) continue;
    const home = standing.find((s) => kinOf(s.hue, g.hue) && Math.hypot(s.x - b.x, s.z - b.z) < planOf(s).radius + 20);
    if (!home || !roomForSite(world.sites.values(), g.hue)) continue;
    const score = g.behaviour.build * (b.energy / ph.capacity) * (0.5 + rng());
    if (score > bestScore) { bestScore = score; best = { id: b.id, g, ph, home }; }
  }
  if (!best) return;
  const b = world.beings.get(best.id)!, { g, ph, home } = best;
  // what its people need: hands for their unfinished work, a guard against the hunters about, or room for their young
  let rising = 0, hunters = 0, crowd = 0;
  for (const s of world.sites.values()) if (!s.done && kinOf(s.hue, g.hue) && Math.hypot(s.x - home.x, s.z - home.z) < 30) rising++;
  for (const o of world.beings.values()) {
    if (Math.abs(o.x - b.x) > 15 || Math.abs(o.z - b.z) > 15) continue;
    const og = world.lineage.get(o.id)!.genome;
    if (kinOf(og.hue, g.hue)) crowd++;
    else if (og.behaviour.hunt > 0.2 && canEat(phenotypeAt(og, o.age), ph)) hunters++;
  }
  const want = { hauler: 0.4 + rising, warden: 0.3 + hunters, ark: 0.3 + Math.min(1.5, Math.max(0, crowd - 10) / 10) };
  let roll = rng() * (want.hauler + want.warden + want.ark);
  const kind: MadeKind = (roll -= want.hauler) < 0 ? 'hauler' : roll - want.warden < 0 ? 'warden' : 'ark';
  // light-eaters and land peoples build panels; the peoples of the dark water, a furnace
  const base = siteBase(home);
  const power: MadePower = base >= SEA_LEVEL - 2 || (ph.photo > 0 && SEA_LEVEL - base < 5) ? 'panel' : 'furnace';
  const recipe = designMade(rng, g, ph, kind, power, b.id);
  if (!recipe) return;
  const body = madeBody(recipe);
  const at = frameSpot(world, rng, home.x, home.z, planOf(home).radius, body.radius);
  if (!at) return;
  b.energy -= madeRules.planCost;
  const site = markFrame(world, recipe, at[0], at[1], rng() * Math.PI * 2, g.hue, b.id);
  delta.sitesChanged.push(site.id);
  madeOf(world).tally.plans++;
  const lin = world.lineage.get(b.id)!;
  if (once('first-made-plan')) say('made', `#${b.id} (generation ${lin.generation}) has planned a structure that walks: ${describeMade(recipe)}. Its frame is marked out beside its people's ${home.recipe.name ? `“${home.recipe.name}”` : 'structure'}, for its kin to raise.`, b.id);
}

// ---------------------------------------------------------------- waking

function wake(world: World, site: Site, delta: StepDelta, say: Say, once: Once): void {
  const mem = madeOf(world), t = world.meta.tick;
  let recipe = site.recipe;
  // a fresh core of its people, fallen by the frame while it rose, goes into the lamp, and its reflexes with it
  const r = planOf(site).radius + 4;
  const core = mem.dead.find((d) => t - d.tick < LAMP_FRESH && kinOf(d.hue, site.hue) && Math.hypot(d.x - site.x, d.z - site.z) < r);
  if (core) {
    mem.dead.splice(mem.dead.indexOf(core), 1);
    recipe = sanitizeRecipe({ ...recipe, made: { ...recipe.made!, table: core.table } }) ?? recipe;
  }
  for (const id of site.pieceIds) if (world.pieces.delete(id)) delta.piecesRemoved.push(id);
  world.sites.delete(site.id);
  delta.sitesRemoved.push(site.id);
  const body = madeBody(recipe), spec = recipe.made!;
  // the frame's founder is the wright, or the Made whose foundry it is
  const parent = world.made?.get(site.founderId);
  const made: Made = {
    id: world.meta.nextId++, kind: spec.kind, recipe, x: site.x, y: siteBase(site), z: site.z, heading: site.yaw,
    energy: body.capacity * 0.5, wear: 0, hue: site.hue, lamp: core ? `core:${core.id}` : '', born: t, state: 'waking', gen: spec.gen, parent: parent?.id ?? 0,
    data: { hx: site.x, hz: site.z, starving: 0, walked: 0, hauls: 0, drove: 0, carried: 0, trips: 0, copies: 0, wright: parent ? parent.data.wright : site.founderId },
  };
  (world.made ??= new Map()).set(made.id, made);
  mem.tally.woken++;
  mem.tally.byKind[spec.kind]++;
  if (parent) {
    parent.data.copies++;
    if (parent.data.frame === site.id) delete parent.data.frame;
    mem.tally.copied++;
  }
  if (core) mem.tally.cores++;
  const what = describeMade(recipe);
  if (once('first-made-wake')) {
    once(`first-made-${spec.kind}`);
    say('made', `A structure walks. The frame planned by #${site.founderId} and raised by its people has woken: ${what}. It ${KIND_JOBS[spec.kind]}. Its lamp is ${core ? `the core of #${core.id}, who died by the frame` : 'blank'}.`, site.founderId);
  } else if (once(`first-made-${spec.kind}`)) say('made', `The first ${KIND_NAMES[spec.kind]} has woken: ${what}. It ${KIND_JOBS[spec.kind]}.`, site.founderId);
  if (parent && once('first-made-copy')) say('made', `A Made has copied itself: ${KIND_NAMES[parent.kind]} #${parent.id} fed a frame of its own plan, and the copy has woken, generation ${made.gen}${JSON.stringify(parent.recipe.root) === JSON.stringify(recipe.root) ? '' : ', not quite as it was: the plan was copied with errors'}.`);
  if (core && once('first-made-core')) say('made', `For the first time a Made woke with a core in its lamp: #${core.id} died by the frame as it rose, and the ${KIND_NAMES[spec.kind]} carries its core, and its reflexes, where a living being's core would be. Its people must make of that what they will.`);
}

/**
 * Set a Made into the world as if its frame had just woken (for seeded worlds, tests and the
 * client's showcase): standing at (x, z), its makers' colour `hue`, half full.
 */
export function placeMade(world: World, recipe: Recipe, x: number, z: number, hue: number, heading = 0): Made {
  const spec = recipe.made!, body = madeBody(recipe);
  const m: Made = {
    id: world.meta.nextId++, kind: spec.kind, recipe, x, y: groundAt(x, z), z, heading, energy: body.capacity * 0.5, wear: 0, hue, lamp: '',
    born: world.meta.tick, state: 'waking', gen: spec.gen, parent: 0,
    data: { hx: x, hz: z, starving: 0, walked: 0, hauls: 0, drove: 0, carried: 0, trips: 0, copies: 0, wright: recipe.by ?? 0 },
  };
  (world.made ??= new Map()).set(m.id, m);
  return m;
}

// ---------------------------------------------------------------- falling

function fall(world: World, m: Made, delta: StepDelta, say: Say, once: Once, why: string): void {
  const t = world.meta.tick;
  for (const p of poseMade(m, 0)) {
    // its pieces lie where it fell, on the ground, as loose rubble
    const g = groundAt(p.x, p.z);
    const yaw = m.heading + Math.atan2(p.x - m.x, p.z - m.z) * 0.3;
    const piece: Piece = { id: world.meta.nextId++, shape: p.shape, x: p.x, y: g + p.sy / 2, z: p.z, ...yawQuat(yaw), sx: p.sx, sy: p.sy, sz: p.sz, hue: m.hue, builderId: m.id, placed: t, restsOn: 0 };
    world.pieces.set(piece.id, piece);
    delta.piecesAdded.push(piece.id);
  }
  if (m.data.carry) {
    const c = m.data.carry;
    const piece: Piece = { id: world.meta.nextId++, shape: c.shape, x: m.x, y: groundAt(m.x, m.z) + c.sy / 2, z: m.z, ...yawQuat(m.heading), sx: c.sx, sy: c.sy, sz: c.sz, hue: c.hue, builderId: m.id, placed: t, restsOn: 0 };
    world.pieces.set(piece.id, piece);
    delta.piecesAdded.push(piece.id);
  }
  world.made!.delete(m.id);
  const mem = madeOf(world);
  mem.tally.fallen++;
  mem.tally.lives.push(t - m.born);
  if (mem.tally.lives.length > 200) mem.tally.lives.shift();
  if (once('first-made-fall')) say('made', `A Made has fallen: the ${KIND_NAMES[m.kind]} #${m.id} ${why} after ${Math.round(((t - m.born) * TICK_SECONDS) / 60)} min, and its pieces lie where it stood.`);
}

// ---------------------------------------------------------------- one tick

interface Pull { x: number; z: number; w: number; label: string }

/**
 * The Made, one tick: frames that are complete wake; each Made steers by the pulls of its table,
 * walks, earns and pays its energy, works at its kind's job, may copy itself, and wears; now and
 * then a wright plans a new one. Called from `step()` while `madeRules.on`.
 */
export function stepMade(world: World, delta: StepDelta, say: Say, once: Once): void {
  const t = world.meta.tick;
  const mem = madeOf(world);
  // the Made draw their own randomness, so the world's stream is untouched until one acts
  const rng = mulberry32((Math.imul(t, 2654435761) ^ 0x5bd1e995) >>> 0);
  const fast = Math.max(1e-3, madeRules.fast);
  let frames = 0;
  for (const s of world.sites.values()) {
    if (!isFrame(s)) continue;
    if (s.done) wake(world, s, delta, say, once);
    else frames++;
  }
  mem.frames = frames;
  const made = world.made;
  const alive = made?.size ?? 0;
  if (t % Math.max(1, Math.round(madeRules.planEvery / fast)) === 0 && alive + frames < madeRules.cap && frames < madeRules.frames) {
    wright(world, rng, delta, say, once);
  }
  if (!made?.size) return;

  const dt = TICK_SECONDS;
  const vents = ventsOf(world).filter((v) => v.vigour > 0);
  let loose: Piece[] | undefined; // loose pieces, worked out once if a hauler looks for one
  const looseNow = () => {
    if (loose) return loose;
    const held = new Set<number>();
    for (const s of world.sites.values()) for (const id of s.pieceIds) held.add(id);
    for (const p of world.pieces.values()) if (p.restsOn) held.add(p.restsOn);
    return (loose = [...world.pieces.values()].filter((p) => !held.has(p.id)));
  };
  for (const m of [...made.values()]) {
    const body = madeBody(m.recipe), spec = m.recipe.made!, tb = spec.table, d = m.data;
    const cap = body.capacity, fed = m.energy / cap;
    const pulls: Pull[] = [];
    const toward = (x: number, z: number, w: number, label: string) => {
      const dx = x - m.x, dz = z - m.z, len = Math.hypot(dx, dz);
      if (len > 1e-3 && w > 0) pulls.push({ x: dx / len, z: dz / len, w, label });
    };
    const staggered = (every: number) => (t + m.id) % every === 0;

    // --- home and its makers: now and then, its people's nearest structure is home; and are any of them left?
    if (staggered(600)) {
      let bestD = 30;
      for (const s of world.sites.values()) {
        if (isFrame(s) || !kinOf(s.hue, m.hue)) continue;
        const dd = Math.hypot(s.x - m.x, s.z - m.z);
        if (dd < bestD) { bestD = dd; d.hx = s.x; d.hz = s.z; }
      }
      if (!d.wild) {
        let makers = false;
        for (const b of world.beings.values()) if (kinOf(world.lineage.get(b.id)!.genome.hue, m.hue)) { makers = true; break; }
        if (!makers) {
          d.wild = t;
          mem.tally.wild++;
          if (once('first-made-wild')) say('made', `A Made has outlived its makers: no one of the people that raised the ${KIND_NAMES[m.kind]} #${m.id} is left alive. It walks on, and what it does now it does for no one${m.gen ? `; it is generation ${m.gen} of its line` : ''}.`);
        }
      }
    }

    // --- power: panels bask in the light; a furnace is fed at a living vent
    const top = m.y + body.height;
    const light = spec.power === 'panel' ? sunAt(t, m.z).light * lightAt(Math.min(top, SEA_LEVEL + 1)) : 0;
    let gain = 0;
    let vent: { x: number; z: number; d: number } | undefined;
    if (spec.power === 'panel') gain = body.panel * madeRules.panel * light;
    else {
      for (const v of vents) {
        const dd = Math.hypot(v.x - m.x, v.z - m.z);
        if (!vent || dd < vent.d) vent = { x: v.x, z: v.z, d: dd };
        if (m.y < SEA_LEVEL && dd < climate.plumeRadius) gain += madeRules.furnace * v.vigour * (1 - dd / climate.plumeRadius);
      }
    }
    const hungry = clamp((0.55 - fed) / 0.55, 0, 1);
    if (hungry > 0) {
      const w = (0.6 + Math.max(0, tb.seek)) * hungry * 2;
      if (spec.power === 'furnace') {
        if (vent && vent.d > climate.plumeRadius * 0.35) toward(vent.x, vent.z, w, 'to the vent');
        else if (vent) pulls.push({ x: 0, z: 0, w, label: 'feeding at the vent' });
      } else if (m.y < SEA_LEVEL - 0.5) {
        // under water the light is up the slope, toward the shallows
        const [gx, gz] = slopeAt(m.x, m.z);
        toward(m.x + gx, m.z + gz, w, 'climbing to the light');
      } else pulls.push({ x: 0, z: 0, w, label: light > 0.2 ? 'basking' : 'waiting for the light' });
    }

    // --- its kind's work (when it has energy for it; an ark with riders aboard always sees to them)
    if (m.kind === 'ark') { if (fed > 0.25 || d.riders?.length) ferry(world, m, body, tb, rng, say, once, toward, staggered); }
    else if (fed > 0.25) {
      if (m.kind === 'hauler') haul(world, m, tb, delta, say, once, looseNow, toward, () => { loose = undefined; }, staggered);
      else guard(world, m, body, tb, say, once, toward, staggered);
    }
    if (m.kind === 'ark' && d.riders?.length) carryRiders(world, m, body);

    // --- foundry: a copy of its own plan, with errors, fed from its own store
    let frame = d.frame !== undefined ? world.sites.get(d.frame) : undefined;
    if (d.frame !== undefined && (!frame || frame.done)) { if (!frame) delete d.frame; frame = undefined; }
    if (!frame && staggered(100) && fed >= madeRules.copyAt && t - m.born >= madeRules.copyAge / fast) {
      let rising = 0;
      for (const s of world.sites.values()) if (isFrame(s) && !s.done) rising++;
      if (made.size + rising < madeRules.cap && rising < madeRules.frames && roomForSite(world.sites.values(), m.hue)) {
        const copy = copyPlan(m.recipe, rng);
        const at = frameSpot(world, rng, m.x, m.z, body.radius, madeBody(copy).radius);
        if (at) {
          frame = markFrame(world, copy, at[0], at[1], rng() * Math.PI * 2, m.hue, m.id);
          d.frame = frame.id;
          delta.sitesChanged.push(frame.id);
          if (once('first-made-foundry')) say('made', `A Made has begun to copy itself: the ${KIND_NAMES[m.kind]} #${m.id} has marked out a frame of its own plan${d.wild ? ', though its makers are gone' : ''}, and feeds it from its own store.`);
        }
      }
    }
    if (frame && fed > 0.45) {
      const dd = Math.hypot(frame.x - m.x, frame.z - m.z);
      if (dd > planOf(frame).radius + body.radius + REACH) toward(frame.x, frame.z, 0.5 + Math.max(0, tb.build) * 0.5, 'to its foundry');
      else {
        const used = lendToSite(world, frame, Math.min(madeRules.copyRate * fast * dt, m.energy - 0.3 * cap), m.id, delta);
        m.energy -= used;
        pulls.push({ x: 0, z: 0, w: 0.4, label: 'feeding its foundry' });
      }
    }

    // --- home, and a wander
    const away = Math.hypot(d.hx - m.x, d.hz - m.z);
    if (away > 6) toward(d.hx, d.hz, (0.15 + Math.max(0, tb.flock) * 0.4) * Math.min(1, (away - 6) / 10), 'home');
    if (tb.wander > 0 && rng() < 0.05) {
      const a = m.heading + gauss(rng);
      pulls.push({ x: Math.sin(a), z: Math.cos(a), w: tb.wander * 0.3, label: 'wandering' });
    }

    // --- steer, then walk
    let sx = 0, sz = 0, top1: Pull | undefined;
    for (const p of pulls) { sx += p.x * p.w; sz += p.z * p.w; if (!top1 || p.w > top1.w) top1 = p; }
    const push = Math.hypot(sx, sz);
    m.state = top1?.label ?? 'standing';
    let moving = false;
    if (push > 0.15 && m.energy > 0) {
      const want = Math.atan2(sx, sz);
      let turn = ((want - m.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      turn = clamp(turn, -0.8 * dt, 0.8 * dt);
      m.heading += turn;
      if (Math.abs(((want - m.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 1.2) {
        const stepLen = madeRules.speed * dt * Math.min(1, push) * (m.wear > 0.85 ? 0.6 : 1);
        const nx = m.x + Math.sin(m.heading) * stepLen, nz = m.z + Math.cos(m.heading) * stepLen;
        const g1 = groundAt(nx, nz);
        if (Math.abs(g1 - m.y) > madeRules.slope * stepLen + 0.02 || Math.hypot(nx, nz) > WORLD_RADIUS - 4) {
          m.heading += (m.id % 2 ? 0.5 : -0.5); // too steep: try another way
        } else {
          m.x = nx; m.z = nz; m.y = g1;
          d.walked += stepLen;
          moving = true;
        }
      }
    }

    // --- energy and wear
    m.energy = clamp(m.energy + (gain - madeUpkeep(m.recipe) * (moving ? 1.5 : 1)) * dt, 0, cap);
    m.wear += 1 / Math.max(1, madeRules.life);
    if (m.energy <= 0) { d.starving++; m.wear += 1 / Math.max(1, madeRules.starve); }
    else d.starving = 0;
    if (m.wear >= 1) fall(world, m, delta, say, once, d.starving ? 'ran out of energy and wore out' : 'wore out');
  }
}

type Toward = (x: number, z: number, w: number, label: string) => void;

/** A hauler: a loose piece to its people's nearest unfinished site (or its own foundry's frame), where it pays toward the next planned piece. */
function haul(world: World, m: Made, tb: MadeTable, delta: StepDelta, say: Say, once: Once, looseNow: () => Piece[], toward: Toward, changed: () => void, staggered: (n: number) => boolean) {
  const d = m.data, range = 12 + 20 * Math.max(0, tb.build);
  // where to: its people's nearest rising structure, or its own frame
  let dest: Site | undefined, bestD = range * 1.5;
  for (const s of world.sites.values()) {
    if (s.done || !(kinOf(s.hue, m.hue) || s.id === d.frame)) continue;
    const dd = Math.hypot(s.x - m.x, s.z - m.z);
    if (dd < bestD) { bestD = dd; dest = s; }
  }
  if (!dest) { delete d.aim; return; }
  const w = 0.6 + Math.max(0, tb.build);
  if (d.carry) {
    if (bestD > planOf(dest).radius + REACH + 1) return toward(dest.x, dest.z, w, 'hauling a piece');
    const c = d.carry;
    lendToSite(world, dest, pieceCost(c.sx, c.sy, c.sz, c.shape) * madeRules.haul, m.id, delta);
    delete d.carry;
    d.hauls++;
    madeOf(world).tally.hauls++;
    if (once('first-made-haul')) say('made', `A Made has hauled a piece to its people's work: the ${KIND_NAMES[m.kind]} #${m.id} carried a fallen ${c.shape} to a rising structure, and it went toward the next piece of the plan.`);
    return;
  }
  // a loose piece: the one it is after, or (now and then) the nearest
  let p = d.aim !== undefined ? world.pieces.get(d.aim) : undefined;
  if (!p && staggered(20)) {
    let near = range;
    for (const q of looseNow()) {
      const dd = Math.hypot(q.x - m.x, q.z - m.z);
      if (dd < near && Math.abs(q.y - m.y) < 6) { near = dd; p = q; }
    }
    if (p) d.aim = p.id;
  }
  if (!p) { delete d.aim; return; }
  if (Math.hypot(p.x - m.x, p.z - m.z) > madeBody(m.recipe).radius + REACH) return toward(p.x, p.z, w * 0.8, 'fetching a piece');
  // pick it up, unless something rests on it now
  for (const q of world.pieces.values()) if (q.restsOn === p.id) { delete d.aim; return; }
  world.pieces.delete(p.id);
  delta.piecesRemoved.push(p.id);
  changed();
  d.carry = { shape: p.shape, sx: p.sx, sy: p.sy, sz: p.sz, hue: p.hue };
  delete d.aim;
}

/** A warden: keeps by home, and goes after hunters of other peoples within `guard` of it, and shoves them off. */
function guard(world: World, m: Made, body: MadeBody, tb: MadeTable, say: Say, once: Once, toward: Toward, staggered: (n: number) => boolean) {
  const d = m.data, will = 0.6 + tb.hunt - 0.5 * Math.max(0, tb.flee);
  let h = d.aim !== undefined ? world.beings.get(d.aim) : undefined;
  if (h && Math.hypot(h.x - d.hx, h.z - d.hz) > madeRules.guard + 4) h = undefined;
  if (!h && will > 0.1 && staggered(10)) {
    let near = madeRules.guard;
    for (const b of world.beings.values()) {
      if (Math.abs(b.x - d.hx) > near || Math.abs(b.z - d.hz) > near) continue;
      const g = world.lineage.get(b.id)!.genome;
      if (kinOf(g.hue, m.hue) || g.behaviour.hunt <= 0.2 || b.y > m.y + body.height + 3) continue;
      if (!(phenotypeAt(g, b.age).bite > 0)) continue;
      const dd = Math.hypot(b.x - d.hx, b.z - d.hz);
      if (dd < near) { near = dd; h = b; }
    }
  }
  if (!h || will <= 0.1) {
    delete d.aim;
    const away = Math.hypot(d.hx - m.x, d.hz - m.z);
    if (away > 3) toward(d.hx, d.hz, 0.3 + Math.max(0, tb.flock) * 0.5, 'keeping watch');
    return;
  }
  d.aim = h.id;
  const dd = Math.hypot(h.x - m.x, h.z - m.z);
  if (dd > body.radius + REACH || world.meta.tick - (d.since ?? -1e9) < 50) return toward(h.x, h.z, will, 'driving off a hunter');
  d.since = world.meta.tick; // a shove, then a breath before the next
  // a shove: the hunter is thrown back and hurt, and the warden pays for it too
  const ax = (h.x - m.x) / Math.max(dd, 0.1), az = (h.z - m.z) / Math.max(dd, 0.1);
  h.vx += ax * 2; h.vz += az * 2; h.vy += 0.5;
  h.energy -= madeRules.shove;
  m.energy = Math.max(0, m.energy - madeRules.shove / 3);
  d.drove++;
  madeOf(world).tally.drove++;
  delete d.aim;
  if (once('first-made-drove')) say('made', `A Made has driven off a hunter: the ${KIND_NAMES[m.kind]} #${m.id} shoved #${h.id}, of another people, away from its makers' site.`, h.id);
}

/** An ark: gathers its people's young, carries them to new ground where few live, and sets them down there. */
function ferry(world: World, m: Made, body: MadeBody, tb: MadeTable, rng: Rng, say: Say, once: Once, toward: Toward, staggered: (n: number) => boolean) {
  const d = m.data, t = world.meta.tick;
  // once aboard, a rider rides until it is set down (or dies)
  d.riders = (d.riders ?? []).filter((id) => world.beings.has(id));
  if (d.dest) {
    const dd = Math.hypot(d.dest[0] - m.x, d.dest[1] - m.z);
    // a rider going hungry is set down where the ark stands
    const faint = d.riders.some((id) => {
      const b = world.beings.get(id)!, g = world.lineage.get(id)!.genome;
      return b.energy < 0.2 * phenotypeAt(g, b.age).capacity;
    });
    const poor = m.energy < 0.2 * body.capacity;
    if (dd > 2 && t - (d.since ?? t) < 1200 && d.riders.length && !faint && !poor) return toward(d.dest[0], d.dest[1], 0.6 + Math.max(0, tb.roam), 'carrying young to new ground');
    // there, or long enough, or a rider faint, or it can no longer feed them: set them down (a trip, if it took them anywhere)
    const n = d.riders.length;
    if (n && d.from && Math.hypot(m.x - d.from[0], m.z - d.from[1]) >= 10) {
      d.carried += n;
      d.trips++;
      const mem = madeOf(world);
      mem.tally.carried += n;
      mem.tally.trips++;
      if (once('first-made-ark')) say('made', `A Made has carried young to new ground: the ${KIND_NAMES[m.kind]} #${m.id} set down ${n} of its people's young ${Math.round(Math.hypot(m.x - d.from[0], m.z - d.from[1]))} units from where they boarded.`);
    }
    d.riders = [];
    delete d.dest;
    delete d.since;
    delete d.from;
    return;
  }
  // full, or waited long enough with some aboard: find new ground
  if (d.riders.length >= madeRules.seats || (d.riders.length && t - (d.since ?? t) > 300)) {
    const dry = m.y >= SEA_LEVEL;
    let best: [number, number] | undefined, fewest = Infinity;
    for (let k = 0; k < 8; k++) {
      const a = rng() * Math.PI * 2, r = 15 + 25 * Math.max(0, Math.min(1, tb.roam + 0.3));
      const x = m.x + Math.sin(a) * r, z = m.z + Math.cos(a) * r;
      if (Math.hypot(x, z) > WORLD_RADIUS - 6 || (groundAt(x, z) >= SEA_LEVEL) !== dry) continue;
      let n = 0;
      for (const b of world.beings.values()) if (Math.abs(b.x - x) < 8 && Math.abs(b.z - z) < 8 && ++n >= fewest) break;
      if (n < fewest) { fewest = n; best = [x, z]; }
    }
    if (best) { d.dest = best; d.since = t; }
    return;
  }
  // gather (only with energy enough to feed them on the way): the nearest young of its people, not yet aboard
  if (!d.riders.length && m.energy < 0.6 * body.capacity) { delete d.aim; return; }
  let y = d.aim !== undefined ? world.beings.get(d.aim) : undefined;
  if (!y && staggered(20)) {
    let near = 12;
    for (const b of world.beings.values()) {
      if (Math.abs(b.x - m.x) > near || Math.abs(b.z - m.z) > near || d.riders.includes(b.id)) continue;
      const g = world.lineage.get(b.id)!.genome;
      if (b.age > madeRules.youth || !kinOf(g.hue, m.hue)) continue;
      if (b.energy < 0.4 * phenotypeAt(g, b.age).capacity || isRiding(world, b.id)) continue; // it takes only young fed enough for the trip
      const dd = Math.hypot(b.x - m.x, b.z - m.z);
      if (dd < near) { near = dd; y = b; }
    }
    if (y) d.aim = y.id;
  }
  if (y && y.age > madeRules.youth) y = undefined;
  if (!y) { delete d.aim; return; }
  // a young climbs aboard when the ark comes within a few strides of it
  const dd = Math.hypot(y.x - m.x, y.z - m.z);
  if (dd > body.radius + REACH + 2) return toward(y.x, y.z, 0.4 + Math.max(0, tb.flock) * 0.4, 'gathering young');
  d.riders.push(y.id);
  if (d.riders.length === 1) { d.since = t; d.from = [m.x, m.z]; }
  delete d.aim;
}

function isRiding(world: World, id: number): boolean {
  for (const m of world.made?.values() ?? []) if (m.data.riders?.includes(id)) return true;
  return false;
}

/** Young aboard an ark ride on its back, and cannot feed there: the ark feeds them from its own store (at most 0.5 a second each, up to half of what each can hold, while it keeps 15% for itself). */
function carryRiders(world: World, m: Made, body: MadeBody) {
  m.data.riders!.forEach((id, k) => {
    const b = world.beings.get(id), g = world.lineage.get(id)?.genome;
    if (!b || !g) return;
    const want = 0.5 * phenotypeAt(g, b.age).capacity - b.energy;
    if (want > 0 && m.energy > 0.15 * body.capacity) {
      const give = Math.min(0.5 * TICK_SECONDS, want);
      b.energy += give;
      m.energy -= give;
    }
    const a = m.heading + (k * 2 * Math.PI) / Math.max(1, m.data.riders!.length);
    b.x = m.x + Math.sin(a) * 0.4;
    b.z = m.z + Math.cos(a) * 0.4;
    b.y = m.y + body.height + 0.3;
    b.vx = b.vy = b.vz = 0;
  });
}

// ---------------------------------------------------------------- counting

/** What the variety tool reports of the Made. */
export function madeVariety(world: World) {
  const mem = madeOf(world);
  const byKind: Record<MadeKind, number> = { hauler: 0, warden: 0, ark: 0 };
  let wild = 0, cores = 0, gens = 0, panel = 0;
  for (const m of world.made?.values() ?? []) {
    byKind[m.kind]++;
    if (m.data.wild) wild++;
    if (m.lamp) cores++;
    gens = Math.max(gens, m.gen);
    if (m.recipe.made?.power === 'panel') panel++;
  }
  const t = world.meta.tick;
  const ages = [...(world.made?.values() ?? [])].map((m) => t - m.born);
  const lives = mem.tally.lives;
  return {
    alive: world.made?.size ?? 0, byKind, wild, cores, panel, maxGen: gens,
    frames: [...world.sites.values()].filter((s) => s.recipe.made && !s.done).length,
    meanLife: lives.length ? Math.round(lives.reduce((a, b) => a + b, 0) / lives.length) : 0,
    meanAge: ages.length ? Math.round(ages.reduce((a, b) => a + b, 0) / ages.length) : 0,
    tally: mem.tally,
  };
}

