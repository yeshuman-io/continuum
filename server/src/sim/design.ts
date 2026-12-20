/**
 * Design: a being works out a new plan on purpose.
 *
 * Until now a plan (recipe.ts) only ever changed by mutation. Here a few
 * beings, one at a time, stop to think: the world hands such a being a
 * **brief** (what it wishes for, what it inherited, what stands around it,
 * how many kin could help) and waits for a recipe in return.
 *
 * Who answers is the cognition ladder:
 *
 *   Tier 2  a language model outside the tick (worker/) reads the brief and
 *           answers through the `propose` reducer;
 *   Tier 1  if no such answer arrives within DESIGN_PATIENCE ticks, the being
 *           works it out with rules: it imagines a few dozen candidates built
 *           from parts of the plans it knows, and keeps the one that best
 *           suits its wish. So a slow or missing model never stalls the world.
 *
 * Either way the recipe goes through `sanitizeRecipe()` like any other. The
 * designer then marks out a site for its design, and its offspring inherit
 * the design in place of the plan it was born with: an idea becomes a gene.
 */
import { hueDistance, KIN_DISTANCE, type Style } from './genome';
import {
  describeRecipe, expandRecipe, MAX_PLAN_PIECES, MAX_PLAN_RADIUS, MAX_RECIPE_DEPTH, MAX_RECIPE_NODES, sanitizeRecipe,
  type Plan, type Recipe, type RecipeNode,
} from './recipe';
import { pick, type Rng, uniform } from './rng';
import { DISH_HEIGHT, onLand, phenotype, PLAN_HEIGHT, roomOnFloor, type Being, type ChronicleEntry, type Lineage, type World } from './world';

/** A new designer is chosen this often (3 minutes), and only while nobody else is thinking. */
export const DESIGN_EVERY = 1800;
/** How long a designer waits for a language model before working it out by rules (45 s). */
export const DESIGN_PATIENCE = 450;
/** Designs remembered after their designers are gone. */
export const DESIGNS_KEPT = 8;
/** A design smaller than this is not worth the thought. */
export const DESIGN_MIN_PIECES = 6;

export enum DesignTier { Thinking = 0, Rules = 1, Language = 2 }

/** What a designer wants, drawn from how it lives. */
export type Wish = 'light' | 'shelter' | 'gathering' | 'wonder' | 'land';

const WISH_WORDS: Record<Wish, { life: string; want: string }> = {
  light: { life: 'lives on light near the surface', want: 'a tall place that reaches up toward the light' },
  shelter: { life: 'lives among beings that could eat it', want: 'a place that encloses and shelters its kin' },
  gathering: { life: 'lives on the floor by the vents', want: 'a wide place where nutrients settle and kin gather' },
  wonder: { life: 'has energy to spare', want: 'something unlike anything standing' },
  land: { life: 'has left the sea and lives on dry land', want: 'a landmark on the land that can be seen from the sea' },
};

export interface KnownStructure {
  words: string;
  name?: string;
  recipe: Recipe;
  pieces: number;
  height: number;
  kin: boolean; // raised by the designer's own lineage
  progress?: number; // pieces laid so far, for a structure still rising
}

/** Everything a designer knows when it sits down to think. Plain JSON: the same for every tier. */
export interface Brief {
  v: 1;
  being: number;
  generation: number;
  wish: Wish;
  land: boolean; // it lives ashore, so its design will stand on dry land
  life: string; // "lives on light near the surface"
  want: string; // "a tall place that reaches up toward the light"
  style: Pick<Style, 'shape' | 'w' | 'h' | 'd'>; // the pieces its lineage lays
  inherited?: { words: string; recipe: Recipe; pieces: number }; // the plan it was born with
  kinBuilders: number; // relatives alive who build
  pieces: [number, number]; // a size its kin can hope to finish
  standing: KnownStructure[]; // finished structures, largest first
  rising: KnownStructure[];
  limits: { pieces: number; radius: number; height: number; nodes: number; depth: number };
}

export interface Design {
  beingId: number;
  hue: number;
  asked: number; // tick the being began to think
  brief: Brief;
  recipe?: Recipe; // undefined while thinking
  tier: DesignTier;
  mind: string; // who answered: 'rules', or the name of a model
  note: string; // the designer's own words about it
  answered: number; // tick, 0 while thinking
  site: number; // the site marked out for it, 0 until then
}

/** What a mind outside the tick sends back. */
export interface Proposal {
  recipe?: unknown;
  name?: unknown;
  note?: unknown;
  mind?: unknown;
}

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const cleanText = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** A recipe's name in quotes, or what it is in plain words. */
export const titleOf = (r: Recipe) => (r.name ? `“${r.name}”` : describeRecipe(r));

// ---------------------------------------------------------------- the brief

function known(recipe: Recipe, kin: boolean, progress?: number): KnownStructure {
  const plan = expandRecipe(recipe, PLAN_HEIGHT);
  const k: KnownStructure = { words: describeRecipe(recipe), recipe: { v: recipe.v, root: recipe.root }, pieces: plan.pieces.length, height: Math.round(plan.height * 10) / 10, kin };
  if (recipe.name) k.name = recipe.name;
  if (progress !== undefined) k.progress = progress;
  return k;
}

export function makeBrief(world: World, b: Being, lin: Lineage, rng: Rng): Brief {
  const g = lin.genome;
  const ph = phenotype(g);
  let kinBuilders = 0, predators = 0;
  for (const o of world.lineage.values()) {
    if (o.beingId === b.id) continue;
    if (o.genome.behaviour.build > 0 && hueDistance(g.hue, o.genome.hue) < KIN_DISTANCE) kinBuilders++;
    if (phenotype(o.genome).bite > ph.armor) predators++;
  }
  const depth = b.y / DISH_HEIGHT;
  const land = onLand(b, g);
  let wish: Wish = 'wonder';
  if (rng() > 0.25) {
    if (land) wish = 'land';
    else if (ph.photo > 0 && depth > 0.5) wish = 'light';
    else if (predators > world.lineage.size * 0.1 && ph.bite === 0) wish = 'shelter';
    else if (depth < 0.4) wish = 'gathering';
  }
  const sites = [...world.sites.values()];
  const isKin = (hue: number) => hueDistance(g.hue, hue) < KIN_DISTANCE;
  const brief: Brief = {
    v: 1, being: b.id, generation: lin.generation, wish, land, ...WISH_WORDS[wish],
    style: { shape: g.style.shape, w: g.style.w, h: g.style.h, d: g.style.d },
    kinBuilders,
    pieces: [DESIGN_MIN_PIECES + 2, clamp(10 + kinBuilders * 2, 14, 60)],
    standing: sites.filter((s) => s.done).map((s) => known(s.recipe, isKin(s.hue))).sort((a, c) => c.pieces - a.pieces).slice(0, 5),
    rising: sites.filter((s) => !s.done).map((s) => known(s.recipe, isKin(s.hue), s.progress)).slice(0, 3),
    // the radius limit is the room actually left, on the seabed or on the land, between the structures standing there
    limits: { pieces: MAX_PLAN_PIECES, radius: Math.round(clamp(roomOnFloor(world, rng, land) * 0.9, 2.5, MAX_PLAN_RADIUS) * 10) / 10, height: PLAN_HEIGHT, nodes: MAX_RECIPE_NODES, depth: MAX_RECIPE_DEPTH },
  };
  if (g.recipe) brief.inherited = { words: describeRecipe(g.recipe), recipe: { v: g.recipe.v, root: g.recipe.root }, pieces: expandRecipe(g.recipe, PLAN_HEIGHT).pieces.length };
  return brief;
}

// ---------------------------------------------------------------- Tier 1: rules

const NAMES: Record<Wish, [string[], string[]]> = {
  light: [['Sunward', 'Bright', 'High', 'Dawn', 'Upward'], ['Spire', 'Stair', 'Needle', 'Crown', 'Beacon']],
  shelter: [['Quiet', 'Kept', 'Hollow', 'Still', 'Inner'], ['Ring', 'Fold', 'Haven', 'Court', 'Keep']],
  gathering: [['Wide', 'Long', 'Common', 'Deep', 'Open'], ['Hall', 'Floor', 'Terrace', 'Forum', 'Table']],
  wonder: [['Strange', 'First', 'Odd', 'New', 'Unasked'], ['Shape', 'Riddle', 'Folly', 'Thing', 'Answer']],
  land: [['Shore', 'Dry', 'Windward', 'Landfall', 'Far'], ['Mark', 'Cairn', 'Watch', 'Gate', 'Landing']],
};

function subtrees(n: RecipeNode, out: RecipeNode[] = []): RecipeNode[] {
  out.push(n);
  if (n.op === 'stack') for (const k of n.of) subtrees(k, out);
  else if (n.op !== 'piece') subtrees(n.of, out);
  return out;
}
const opsOf = (n: RecipeNode) => new Set(subtrees(n).map((s) => (s.op === 'piece' ? s.shape : s.op)));
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * Work a design out without language: imagine candidates, expand each one in
 * the mind (the same `expandRecipe()` the world uses) and keep the one that
 * best suits the wish, is a size kin can finish and isn't what already stands.
 */
export function designByRules(brief: Brief, rng: Rng): { recipe: Recipe; note: string } {
  const st = brief.style;
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  const post = (): RecipeNode => ({ op: 'piece', shape: 'column', w: clamp(st.w * 0.6, 0.35, 1), h: clamp(st.h * 2.5, 1.2, 3), d: 1 });
  const block = (): RecipeNode => ({ op: 'piece', shape: st.shape === 'column' ? 'column' : 'block', w: st.w, h: st.h, d: st.d });
  const flag = (): RecipeNode => ({ op: 'piece', shape: 'block', w: uniform(rng, 1.6, 2.6), h: uniform(rng, 0.4, 0.7), d: uniform(rng, 1.6, 2.6) });
  const slab = (): RecipeNode => ({ op: 'piece', shape: 'block', w: 1, h: 0.35, d: 1, fit: true });
  const cap = (shape: 'pyramid' | 'dome' = rng() < 0.5 ? 'pyramid' : 'dome'): RecipeNode => ({ op: 'piece', shape, w: 1, h: uniform(rng, 0.8, 2), d: 1, fit: true });
  /** Put a cap on something, unless it already ends in one. */
  const capped = (n: RecipeNode): RecipeNode => {
    const top = n.op === 'stack' ? n.of[n.of.length - 1] : n;
    return top.op === 'piece' && top.fit && top.shape !== 'block' ? n : { op: 'stack', of: [n, cap()] };
  };
  const gate = (): RecipeNode => ({ op: 'stack', of: [{ op: 'row', n: 2, gap: uniform(rng, 0.6, 1.6), of: post() }, slab()] });

  // Motifs: its own lineage's pieces, and parts of the plans it knows.
  const borrowed: { node: RecipeNode; from: string }[] = [];
  const study = (recipe: Recipe, from: string) => {
    for (const n of subtrees(recipe.root)) {
      if (n.op === 'piece') continue;
      const size = expandRecipe({ v: 1, root: n }, PLAN_HEIGHT).pieces.length;
      if (size >= 2 && size <= 14) borrowed.push({ node: n, from });
    }
  };
  if (brief.inherited) study(brief.inherited.recipe, `the ${brief.inherited.words.replace(/^an? /, '')} it was born with`);
  for (const s of brief.standing) study(s.recipe, `${s.name ? `“${s.name}”` : `the ${s.words.replace(/^an? /, '')}`} ${s.kin ? 'its kin raised' : 'raised by others'}`);
  let used: string | undefined;
  const motif = (): RecipeNode => {
    if (borrowed.length && rng() < 0.6) {
      const m = pick(rng, borrowed);
      used = m.from;
      return copy(m.node);
    }
    return pick(rng, [post, block, gate])();
  };

  const templates: Record<Wish, (() => RecipeNode)[]> = {
    light: [
      () => ({ op: 'stack', of: [{ op: 'tower', n: int(3, 6), shrink: uniform(rng, 0.8, 0.93), turn: uniform(rng, -0.5, 0.5), of: motif() }, cap('pyramid')] }),
      () => ({ op: 'stack', of: [{ op: 'tower', n: int(2, 3), shrink: 0.8, turn: 0, of: flag() }, { op: 'tower', n: int(3, 5), shrink: uniform(rng, 0.82, 0.92), turn: uniform(rng, -0.4, 0.4), of: motif() }, cap()] }),
      () => ({ op: 'stack', of: [{ op: 'ring', n: int(4, 7), r: uniform(rng, 1.5, 2.5), of: post() }, slab(), { op: 'tower', n: int(3, 5), shrink: uniform(rng, 0.75, 0.9), turn: uniform(rng, 0, 0.5), of: motif() }, cap('pyramid')] }),
      () => ({ op: 'tower', n: int(3, 5), shrink: uniform(rng, 0.75, 0.88), turn: uniform(rng, 0, 0.4), of: { op: 'stack', of: [{ op: 'ring', n: int(3, 5), r: uniform(rng, 1.2, 2.2), of: post() }, slab()] } }),
    ],
    shelter: [
      () => ({ op: 'stack', of: [{ op: 'ring', n: int(5, 10), r: uniform(rng, 3, 5.5), of: motif() }, slab(), cap('dome')] }),
      () => ({ op: 'ring', n: int(4, 8), r: uniform(rng, 3, 6), of: capped(motif()) }),
      () => ({ op: 'stack', of: [{ op: 'grid', n: int(2, 4), m: int(2, 4), gap: uniform(rng, 0.8, 1.6), of: post() }, slab(), cap('dome')] }),
      () => ({ op: 'ring', n: int(3, 5), r: uniform(rng, 4, 6), of: { op: 'stack', of: [{ op: 'ring', n: int(3, 5), r: uniform(rng, 1, 1.8), of: post() }, slab(), cap('dome')] } }),
    ],
    gathering: [
      () => ({ op: 'stack', of: [{ op: 'grid', n: int(2, 4), m: int(2, 4), gap: 0, of: flag() }, { op: 'grid', n: int(2, 4), m: int(2, 3), gap: uniform(rng, 1, 1.8), of: post() }, slab()] }),
      () => ({ op: 'ring', n: int(6, 10), r: uniform(rng, 5, 8), of: motif() }),
      () => ({ op: 'row', n: int(2, 4), gap: uniform(rng, 0.6, 1.5), of: { op: 'stack', of: [{ op: 'grid', n: 2, m: int(2, 3), gap: uniform(rng, 0.8, 1.4), of: post() }, slab()] } }),
      () => ({ op: 'grid', n: int(2, 3), m: int(2, 3), gap: uniform(rng, 1.5, 3), of: capped(motif()) }),
    ],
    land: [
      // a watchtower on a plinth
      () => ({ op: 'stack', of: [{ op: 'tower', n: int(2, 3), shrink: 0.8, turn: 0, of: flag() }, { op: 'tower', n: int(3, 6), shrink: uniform(rng, 0.85, 0.94), turn: uniform(rng, -0.3, 0.3), of: motif() }, cap('pyramid')] }),
      // an avenue of gates leading inland
      () => ({ op: 'row', n: int(3, 5), gap: uniform(rng, 1, 2.5), of: { op: 'stack', of: [gate(), cap()] } }),
      // a cairn ringed by standing stones
      () => ({ op: 'stack', of: [{ op: 'ring', n: int(5, 9), r: uniform(rng, 2.5, 4.5), of: post() }, slab(), { op: 'tower', n: int(3, 5), shrink: uniform(rng, 0.7, 0.85), turn: uniform(rng, 0, 0.5), of: block() }, cap()] }),
      // a stepped terrace with a shrine
      () => ({ op: 'stack', of: [{ op: 'tower', n: int(3, 5), shrink: uniform(rng, 0.72, 0.85), turn: 0, of: { op: 'piece', shape: 'block', w: uniform(rng, 2.4, 3), h: uniform(rng, 0.5, 0.9), d: uniform(rng, 2.4, 3) } }, capped(motif())] }),
    ],
    wonder: [
      () => ({ op: 'ring', n: int(3, 6), r: uniform(rng, 3, 6), of: { op: 'tower', n: int(2, 4), shrink: uniform(rng, 0.7, 0.9), turn: uniform(rng, -0.6, 0.6), of: motif() } }),
      () => ({ op: 'tower', n: int(2, 4), shrink: uniform(rng, 0.6, 0.8), turn: uniform(rng, 0.2, 0.8), of: { op: 'ring', n: int(3, 6), r: uniform(rng, 2, 4), of: motif() } }),
      () => ({ op: 'stack', of: [{ op: 'row', n: int(2, 4), gap: uniform(rng, 0.5, 2), of: { op: 'tower', n: int(2, 4), shrink: 0.85, turn: 0.3, of: block() } }, slab(), { op: 'ring', n: int(3, 6), r: 1.5, of: post() }, cap()] }),
      () => ({ op: 'grid', n: 2, m: 2, gap: uniform(rng, 2, 4), of: capped({ op: 'tower', n: int(2, 4), shrink: 0.8, turn: uniform(rng, 0, 0.6), of: motif() }) }),
    ],
  };

  const standingWords = new Set(brief.standing.map((s) => s.words));
  const standingOps = new Set<string>();
  for (const s of brief.standing) for (const o of opsOf(s.recipe.root)) standingOps.add(o);
  const [lo, hi] = brief.pieces;
  const wishScore = (plan: Plan, root: RecipeNode): number => {
    switch (brief.wish) {
      case 'light': return (plan.height / PLAN_HEIGHT) * 4;
      case 'shelter': return Math.min(1, plan.radius / 6) * 2 + (plan.pieces.some((p) => p.shape === 'dome' || (p.shape === 'block' && p.y > 0.5 && p.sx > 3)) ? 1.5 : 0);
      case 'gathering': return (Math.min(plan.radius, brief.limits.radius) / brief.limits.radius) * 4;
      case 'wonder': return opsOf(root).size * 0.6;
      case 'land': return (plan.height / PLAN_HEIGHT) * 3 + Math.min(1, plan.radius / brief.limits.radius);
    }
  };

  let best: { recipe: Recipe; score: number; used?: string } | undefined;
  for (let i = 0; i < 36; i++) {
    used = undefined;
    const make = rng() < 0.85 ? pick(rng, templates[brief.wish]) : pick(rng, templates.wonder);
    const recipe = sanitizeRecipe({ v: 1, root: make() });
    if (!recipe) continue;
    const plan = expandRecipe(recipe, PLAN_HEIGHT);
    const n = plan.pieces.length;
    if (n < DESIGN_MIN_PIECES) continue;
    let score = wishScore(plan, recipe.root) + rng() * 0.5;
    score -= n < lo ? (lo - n) * 0.4 : n > hi ? (n - hi) * 0.25 : 0; // a size kin can finish
    if (n >= MAX_PLAN_PIECES) score -= 5; // cut short by the piece limit
    if (plan.radius > brief.limits.radius) score -= 3 + (plan.radius - brief.limits.radius); // no room on the floor for it
    if (!standingWords.has(describeRecipe(recipe)) && describeRecipe(recipe) !== brief.inherited?.words) score += 1;
    for (const o of opsOf(recipe.root)) if (!standingOps.has(o)) score += 0.3; // something not seen standing
    if (used) score += 0.8; // builds on what it knows
    if (!best || score > best.score) best = { recipe, score, used };
  }
  // The templates always produce something; this is a guard, not a path taken.
  const recipe = best?.recipe ?? sanitizeRecipe({ v: 1, root: { op: 'stack', of: [{ op: 'ring', n: 6, r: 2.5, of: post() }, slab(), cap()] } })!;
  const [first, second] = NAMES[brief.wish];
  recipe.name = `${pick(rng, first)} ${pick(rng, second)}`;
  const note = best?.used ? `It studied ${best.used} and wanted ${brief.want}.` : `It wanted ${brief.want}.`;
  return { recipe, note };
}

// ---------------------------------------------------------------- thinking

/** The being best placed to design: a builder with energy and time to spare, a body to think with and work to its name. */
export function electDesigner(world: World, rng: Rng): Being | undefined {
  const laid = new Map<number, number>(); // pieces each being has put into planned structures
  for (const s of world.sites.values()) {
    for (const id of s.pieceIds) {
      const p = world.pieces.get(id);
      if (p) laid.set(p.builderId, (laid.get(p.builderId) ?? 0) + 1);
    }
  }
  let best: Being | undefined, bestScore = -Infinity;
  for (const b of world.beings.values()) {
    const g = world.lineage.get(b.id)!.genome;
    if (g.behaviour.build <= 0 || world.designs.has(b.id)) continue;
    const ph = phenotype(g);
    if (b.energy < 0.5 * ph.capacity || g.lifespan - b.age < DESIGN_PATIENCE + 400) continue;
    // those who have come ashore are favoured a little, so the land gets its designers
    // (a body counts up to the dozen parts bodies once had: past that a giant is no better a designer)
    const score = Math.min(12, ph.parts) * 0.5 + Math.min(6, laid.get(b.id) ?? 0) + (g.recipe ? 1.5 : 0) + g.behaviour.build * 2 + (onLand(b, g) ? 3 : 0) + rng() * 2;
    if (score > bestScore) { best = b; bestScore = score; }
  }
  return best;
}

/** Take an answer to a brief. Returns false if nothing usable was in it. */
export function acceptDesign(world: World, d: Design, p: Proposal, tier: DesignTier, say: Say): boolean {
  if (d.answered || d.recipe) return false;
  const recipe = sanitizeRecipe(p.recipe);
  if (!recipe) return false;
  const plan = expandRecipe(recipe, PLAN_HEIGHT);
  if (plan.pieces.length < 3) return false;
  const name = cleanText(p.name ?? recipe.name, 40);
  if (name) recipe.name = name;
  else delete recipe.name;
  recipe.by = d.beingId;
  recipe.tier = tier;
  d.recipe = recipe;
  d.tier = tier;
  d.mind = tier === DesignTier.Rules ? 'rules' : cleanText(p.mind, 40) || 'a language model';
  d.note = cleanText(p.note, 280);
  d.answered = world.meta.tick;
  const gen = world.lineage.get(d.beingId)?.generation;
  const how = tier === DesignTier.Rules ? 'worked out' : 'thought through in words';
  say('design', `#${d.beingId}${gen === undefined ? '' : ` (generation ${gen})`}, who ${d.brief.life}, ${how} a plan of its own${recipe.name ? `, “${recipe.name}”` : ''}: ${describeRecipe(recipe)}, ${plan.pieces.length} pieces. ${d.note}`.trim(), d.beingId);
  return true;
}

/**
 * Once a tick: choose a new designer when it is time, let a waiting one fall
 * back to rules, and forget old designs. Returns the ids of designs that
 * changed and of those removed.
 */
export function stepDesigns(world: World, rng: Rng, say: Say): { changed: number[]; removed: number[] } {
  const tick = world.meta.tick;
  const changed: number[] = [], removed: number[] = [];
  let latest = 0, thinking = false;
  for (const d of [...world.designs.values()]) {
    if (!d.answered && !world.beings.has(d.beingId)) {
      // it died with the thought unfinished: nothing to remember, and another may try soon
      world.designs.delete(d.beingId);
      removed.push(d.beingId);
      continue;
    }
    latest = Math.max(latest, d.asked);
    if (d.answered) continue;
    if (tick - d.asked >= DESIGN_PATIENCE) {
      const { recipe, note } = designByRules(d.brief, rng);
      if (acceptDesign(world, d, { recipe, note }, DesignTier.Rules, say)) changed.push(d.beingId);
    } else thinking = true;
  }
  if (!thinking && tick % 20 === 0 && tick - latest >= DESIGN_EVERY) {
    const b = electDesigner(world, rng);
    if (b) {
      const lin = world.lineage.get(b.id)!;
      world.designs.set(b.id, {
        beingId: b.id, hue: lin.genome.hue, asked: tick, brief: makeBrief(world, b, lin, rng),
        tier: DesignTier.Thinking, mind: '', note: '', answered: 0, site: 0,
      });
      changed.push(b.id);
    }
  }
  if (world.designs.size > DESIGNS_KEPT) {
    // the oldest go first, but never one whose designer is alive
    const old = [...world.designs.values()].filter((d) => !world.beings.has(d.beingId)).sort((a, c) => a.asked - c.asked);
    for (const d of old.slice(0, world.designs.size - DESIGNS_KEPT)) {
      world.designs.delete(d.beingId);
      removed.push(d.beingId);
    }
  }
  return { changed, removed };
}
