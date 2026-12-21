/**
 * Recipes: small programs that expand into planned structures.
 *
 * Free-form building (build.ts) lets a being drop one piece where it is. A
 * recipe is the next step: a heritable plan, written as a tiny tree of
 * operators, that expands into an ordered list of pieces. Complexity lives in
 * the recipe, not in the data: a ring of twelve columns under a slab is three
 * nodes, however many pieces it becomes.
 *
 *   piece   one building piece: a block, column, pyramid or dome, optionally
 *           sized to cover what is below it (a lintel, a roof, a cap)
 *   stack   children on top of each other
 *   row     n copies side by side
 *   grid    n by m copies in a rectangle (a hall of columns, a platform)
 *   ring    n copies around a circle, each facing along it
 *   tower   n levels of the same thing, each smaller and turned a little
 *
 * `expandRecipe()` is shared by the simulation (where to build next) and the
 * renderer (ghosts of what is still to come), the same way `layout()` is
 * shared for bodies. `sanitizeRecipe()` clamps a recipe from any source, so a
 * recipe proposed by a higher cognition tier goes through the same guard as
 * one produced by mutation.
 */
import { isRound, PIECE_SHAPES, type PieceShape } from './build';
import { chance, gauss, pick, type Rng, uniform } from './rng';

export const RECIPE_VERSION = 1;
/** Hard budgets, enforced on expansion whatever the recipe says. */
export const MAX_PLAN_PIECES = 140;
export const MAX_PLAN_RADIUS = 10;
export const MAX_RECIPE_DEPTH = 6;
export const MAX_RECIPE_NODES = 24;

export type RecipeNode =
  | { op: 'piece'; shape: PieceShape; w: number; h: number; d: number; fit?: boolean; joint?: number }
  | { op: 'stack'; of: RecipeNode[] }
  | { op: 'row'; n: number; gap: number; of: RecipeNode }
  | { op: 'grid'; n: number; m: number; gap: number; of: RecipeNode }
  | { op: 'ring'; n: number; r: number; of: RecipeNode }
  | { op: 'tower'; n: number; shrink: number; turn: number; of: RecipeNode };

export interface Recipe {
  v: number;
  root: RecipeNode;
  /** A designed plan keeps the name its designer gave it, who that was and which tier of mind (see design.ts). */
  name?: string;
  by?: number;
  tier?: number;
  /** A Made's plan: what powers it, what it is for, and the reflex weights it was given (see made.ts). A building has none. */
  made?: MadeSpec;
}

// ---------------------------------------------------------------- the Made

/**
 * Joints: a piece with `joint` swings about its top as the structure walks, by up to that many
 * radians. A ring of stacked jointed pieces is a set of legs: everything above them is carried.
 * A building ignores joints. A plan with joints and a `made` spec is a Made's plan (see made.ts):
 * it is marked out and raised at a site exactly as a monument is, and wakes when it is complete.
 */
export const MADE_KINDS = ['hauler', 'warden', 'ark'] as const;
export type MadeKind = (typeof MADE_KINDS)[number];
export const MADE_POWERS = ['panel', 'furnace'] as const;
export type MadePower = (typeof MADE_POWERS)[number];
/** The reflex weights a Made carries, copied from a living genome's behaviour when its plan was made. */
export const MADE_TABLE = ['seek', 'flee', 'hunt', 'flock', 'wander', 'build', 'roam'] as const;
export type MadeTable = Record<(typeof MADE_TABLE)[number], number>;
export interface MadeSpec {
  kind: MadeKind;
  power: MadePower;
  table: MadeTable;
  /** 0 for a wright's plan, one more for each foundry copy. */
  gen: number;
}

function sanitizeMade(m: unknown): MadeSpec | undefined {
  if (!m || typeof m !== 'object') return undefined;
  const o = m as Record<string, unknown>;
  const kind = MADE_KINDS.includes(o.kind as MadeKind) ? (o.kind as MadeKind) : undefined;
  if (!kind) return undefined;
  const t = (o.table && typeof o.table === 'object' ? o.table : {}) as Record<string, unknown>;
  const table = Object.fromEntries(MADE_TABLE.map((k) => [k, clamp(num(t[k], 0), -1, 1.5)])) as MadeTable;
  return {
    kind, table,
    power: MADE_POWERS.includes(o.power as MadePower) ? (o.power as MadePower) : 'panel',
    gen: clamp(Math.round(num(o.gen, 0)), 0, 100000),
  };
}

/** One piece of an expanded plan, in the site's own frame (y is the underside). */
export interface Planned {
  shape: PieceShape;
  x: number; y: number; z: number;
  yaw: number;
  sx: number; sy: number; sz: number;
  /** Index (in the plan) of the piece this one rests on, -1 for the floor. */
  on: number;
  /** A jointed piece (a Made's leg): how far it swings, in radians. */
  joint?: number;
}

export interface Plan {
  pieces: Planned[];
  radius: number; // of the footprint, from the site's centre
  height: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const num = (x: unknown, fallback: number) => (Number.isFinite(Number(x)) ? Number(x) : fallback);

// ---------------------------------------------------------------- sanitize

function sanitizeNode(n: unknown, depth: number, budget: { nodes: number }): RecipeNode | undefined {
  if (!n || typeof n !== 'object' || budget.nodes <= 0) return undefined;
  const o = n as Record<string, unknown>;
  budget.nodes -= 1;
  if (o.op === 'piece' || depth >= MAX_RECIPE_DEPTH) {
    if (o.op !== 'piece') return { op: 'piece', shape: 'block', w: 1, h: 0.7, d: 1 };
    const shape = PIECE_SHAPES.includes(o.shape as PieceShape) ? (o.shape as PieceShape) : 'block';
    const w = clamp(num(o.w, 1), 0.3, 3);
    const out: RecipeNode = { op: 'piece', shape, w, h: clamp(num(o.h, 0.7), 0.2, 3), d: isRound(shape) ? w : clamp(num(o.d, 1), 0.3, 3) };
    if (o.fit) out.fit = true;
    if (o.joint) out.joint = clamp(num(o.joint, 0.4), 0.05, 0.9);
    return out;
  }
  if (o.op === 'stack') {
    const kids = (Array.isArray(o.of) ? o.of : []).slice(0, 4).map((k) => sanitizeNode(k, depth + 1, budget)).filter((k): k is RecipeNode => !!k);
    if (!kids.length) return undefined;
    return kids.length === 1 ? kids[0] : { op: 'stack', of: kids };
  }
  const of = sanitizeNode(o.of, depth + 1, budget);
  if (!of) return undefined;
  if (o.op === 'row') return { op: 'row', n: clamp(Math.round(num(o.n, 2)), 1, 8), gap: clamp(num(o.gap, 0.5), 0, 3), of };
  if (o.op === 'grid') return { op: 'grid', n: clamp(Math.round(num(o.n, 2)), 1, 6), m: clamp(Math.round(num(o.m, 2)), 1, 6), gap: clamp(num(o.gap, 0.5), 0, 3), of };
  if (o.op === 'ring') return { op: 'ring', n: clamp(Math.round(num(o.n, 5)), 3, 12), r: clamp(num(o.r, 2), 0.5, MAX_PLAN_RADIUS), of };
  if (o.op === 'tower') return { op: 'tower', n: clamp(Math.round(num(o.n, 3)), 1, 6), shrink: clamp(num(o.shrink, 0.8), 0.5, 1), turn: clamp(num(o.turn, 0), -Math.PI, Math.PI), of };
  return undefined;
}

/** Clamp a recipe into the valid space; undefined if nothing usable is left. */
export function sanitizeRecipe(r: unknown): Recipe | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const src = r as Recipe;
  const root = sanitizeNode(src.root, 0, { nodes: MAX_RECIPE_NODES });
  if (!root) return undefined;
  const out: Recipe = { v: RECIPE_VERSION, root };
  const name = typeof src.name === 'string' ? src.name.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  if (name) out.name = name;
  if (Number.isInteger(src.by) && src.by! > 0) out.by = src.by;
  if (src.tier === 1 || src.tier === 2) out.tier = src.tier;
  if (src.made) {
    const made = sanitizeMade(src.made);
    if (made) out.made = made;
  }
  return out;
}

// ---------------------------------------------------------------- expansion

interface Sub {
  pieces: Planned[];
  ex: number; ez: number; // half extents of the footprint, in the node's frame
  tx: number; tz: number; // half extents of its top, which is what a fitted piece above covers
  h: number;
}

/** Turn a sub-plan about the vertical axis (same convention as build.ts) and move it. */
function place(sub: Sub, yaw: number, dx: number, dy: number, dz: number, out: Planned[]) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const p of sub.pieces) {
    out.push({ ...p, x: dx + c * p.x + s * p.z, y: dy + p.y, z: dz - s * p.x + c * p.z, yaw: p.yaw + yaw });
  }
}

function expandNode(n: RecipeNode, scale: number, below: Sub | undefined, budget: { left: number }): Sub {
  switch (n.op) {
    case 'piece': {
      if (budget.left <= 0) return { pieces: [], ex: 0, ez: 0, tx: 0, tz: 0, h: 0 };
      budget.left -= 1;
      let sx = n.w * scale, sz = (isRound(n.shape) ? n.w : n.d) * scale;
      if (n.fit && below && below.tx > 0) {
        sx = 2 * below.tx;
        sz = 2 * below.tz;
        if (isRound(n.shape)) sx = sz = Math.max(sx, sz);
      }
      const sy = n.h * scale;
      const p: Planned = { shape: n.shape, x: 0, y: 0, z: 0, yaw: 0, sx, sy, sz, on: -1 };
      if (n.joint) p.joint = n.joint;
      return { pieces: [p], ex: sx / 2, ez: sz / 2, tx: sx / 2, tz: sz / 2, h: sy };
    }
    case 'stack': {
      const out: Sub = { pieces: [], ex: 0, ez: 0, tx: 0, tz: 0, h: 0 };
      let prev = below;
      for (const kid of n.of) {
        const sub = expandNode(kid, scale, prev, budget);
        if (!sub.pieces.length) continue;
        place(sub, 0, 0, out.h, 0, out.pieces);
        out.h += sub.h;
        out.ex = Math.max(out.ex, sub.ex);
        out.ez = Math.max(out.ez, sub.ez);
        out.tx = sub.tx;
        out.tz = sub.tz;
        prev = sub;
      }
      return out;
    }
    case 'row': {
      const out: Sub = { pieces: [], ex: 0, ez: 0, tx: 0, tz: 0, h: 0 };
      let pitch = 0;
      for (let i = 0; i < n.n; i++) {
        const sub = expandNode(n.of, scale, undefined, budget);
        if (!sub.pieces.length) break;
        if (i === 0) pitch = 2 * sub.ex + n.gap * scale;
        place(sub, 0, (i - (n.n - 1) / 2) * pitch, 0, 0, out.pieces);
        out.ex = out.tx = ((n.n - 1) * pitch) / 2 + sub.ex;
        out.ez = out.tz = Math.max(out.ez, sub.ez);
        out.h = Math.max(out.h, sub.h);
      }
      return out;
    }
    case 'grid': {
      const out: Sub = { pieces: [], ex: 0, ez: 0, tx: 0, tz: 0, h: 0 };
      let px = 0, pz = 0;
      for (let i = 0; i < n.n; i++) for (let j = 0; j < n.m; j++) {
        const sub = expandNode(n.of, scale, undefined, budget);
        if (!sub.pieces.length) return out;
        if (i === 0 && j === 0) { px = 2 * sub.ex + n.gap * scale; pz = 2 * sub.ez + n.gap * scale; }
        place(sub, 0, (i - (n.n - 1) / 2) * px, 0, (j - (n.m - 1) / 2) * pz, out.pieces);
        out.ex = out.tx = ((n.n - 1) * px) / 2 + sub.ex;
        out.ez = out.tz = ((n.m - 1) * pz) / 2 + sub.ez;
        out.h = Math.max(out.h, sub.h);
      }
      return out;
    }
    case 'ring': {
      const out: Sub = { pieces: [], ex: 0, ez: 0, tx: 0, tz: 0, h: 0 };
      for (let i = 0; i < n.n; i++) {
        const sub = expandNode(n.of, scale, undefined, budget);
        if (!sub.pieces.length) break;
        // wide enough that neighbours don't overlap
        const r = Math.max(n.r * scale, ((2 * sub.ex + 0.1) * n.n) / (2 * Math.PI));
        const a = (i * 2 * Math.PI) / n.n;
        place(sub, a, Math.sin(a) * r, 0, Math.cos(a) * r, out.pieces);
        out.ex = out.ez = out.tx = out.tz = r + Math.hypot(sub.ex, sub.ez);
        out.h = Math.max(out.h, sub.h);
      }
      return out;
    }
    case 'tower': {
      const out: Sub = { pieces: [], ex: 0, ez: 0, tx: 0, tz: 0, h: 0 };
      for (let i = 0; i < n.n; i++) {
        const sub = expandNode(n.of, scale * Math.pow(n.shrink, i), undefined, budget);
        if (!sub.pieces.length) break;
        const a = n.turn * i;
        place(sub, a, 0, out.h, 0, out.pieces);
        out.h += sub.h;
        const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
        out.ex = Math.max(out.ex, c * sub.ex + s * sub.ez);
        out.ez = Math.max(out.ez, s * sub.ex + c * sub.ez);
        // a cap on a tower covers its top tier, not its base
        out.tx = Math.min(c * sub.tx + s * sub.tz, sub.tx + sub.tz);
        out.tz = Math.min(s * sub.tx + c * sub.tz, sub.tx + sub.tz);
      }
      return out;
    }
  }
}

const planCache = new WeakMap<Recipe, Map<number, Plan>>();

/**
 * Expand a recipe into an ordered plan: lowest pieces first, so every piece
 * comes after whatever it rests on. A plan that is too wide or too tall is
 * scaled down as a whole, and expansion stops at MAX_PLAN_PIECES.
 */
export function expandRecipe(recipe: Recipe, maxHeight: number): Plan {
  let byHeight = planCache.get(recipe);
  if (!byHeight) planCache.set(recipe, (byHeight = new Map()));
  let plan = byHeight.get(maxHeight);
  if (plan) return plan;

  let sub = expandNode(recipe.root, 1, undefined, { left: MAX_PLAN_PIECES });
  const fit = Math.min(1, MAX_PLAN_RADIUS / Math.max(Math.hypot(sub.ex, sub.ez), 1e-6), maxHeight / Math.max(sub.h, 1e-6));
  if (fit < 1) sub = expandNode(recipe.root, fit * 0.999, undefined, { left: MAX_PLAN_PIECES });

  const pieces = sub.pieces
    .map((p, i) => ({ p, i }))
    .sort((a, b) => a.p.y - b.p.y || a.i - b.i)
    .map(({ p }) => p);
  let radius = 0;
  pieces.forEach((p, i) => {
    radius = Math.max(radius, Math.hypot(p.x, p.z) + Math.hypot(p.sx, p.sz) / 2);
    if (p.y < 1e-4) return;
    // rests on the nearest earlier piece whose top is at this piece's underside
    let best = -1, bestDist = Infinity;
    for (let j = 0; j < i; j++) {
      const q = pieces[j];
      if (Math.abs(q.y + q.sy - p.y) > 1e-3) continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d <= (Math.hypot(p.sx, p.sz) + Math.hypot(q.sx, q.sz)) / 2 && d < bestDist) {
        best = j;
        bestDist = d;
      }
    }
    p.on = best;
  });
  plan = { pieces, radius, height: sub.h };
  byHeight.set(maxHeight, plan);
  return plan;
}

// ---------------------------------------------------------------- variation

/** A starting recipe in a lineage's own piece style: most are simple, some are already ambitious. */
export function randomRecipe(rng: Rng, style: { shape: PieceShape; w: number; h: number; d: number }): Recipe {
  const shape: PieceShape = style.shape === 'column' ? 'column' : 'block';
  const post = (): RecipeNode => ({ op: 'piece', shape: 'column', w: clamp(style.w * 0.6, 0.35, 1), h: clamp(style.h * 2.5, 1.2, 3), d: 1 });
  const block = (): RecipeNode => ({ op: 'piece', shape, w: style.w, h: style.h, d: style.d });
  const slab = (): RecipeNode => ({ op: 'piece', shape: 'block', w: 1, h: 0.35, d: 1, fit: true });
  const cap = (): RecipeNode => ({ op: 'piece', shape: rng() < 0.6 ? 'pyramid' : 'dome', w: 1, h: uniform(rng, 0.8, 1.8), d: 1, fit: true });
  const gate = (): RecipeNode => ({ op: 'stack', of: [{ op: 'row', n: 2, gap: uniform(rng, 0.6, 1.8), of: post() }, slab()] });
  const int = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
  const simple: (() => RecipeNode)[] = [
    gate, // two posts and a lintel
    () => ({ op: 'ring', n: int(3, 6), r: uniform(rng, 1.5, 3), of: post() }), // a circle of standing columns
    () => ({ op: 'tower', n: int(2, 4), shrink: uniform(rng, 0.7, 0.9), turn: gauss(rng) * 0.3, of: block() }), // a stepped pile
    () => ({ op: 'row', n: int(2, 4), gap: uniform(rng, 0, 0.6), of: block() }), // a wall
    () => ({ op: 'stack', of: [post(), cap()] }), // an obelisk
  ];
  const grand: (() => RecipeNode)[] = [
    // a temple: a hall of columns on a plinth, under a roof and a cap
    () => ({ op: 'stack', of: [{ op: 'grid', n: int(2, 4), m: int(2, 3), gap: uniform(rng, 0.8, 1.6), of: post() }, slab(), cap()] }),
    // a henge: a ring of gates
    () => ({ op: 'ring', n: int(4, 7), r: uniform(rng, 3, 5), of: gate() }),
    // a ziggurat: shrinking platforms with a shrine on top
    () => ({ op: 'stack', of: [{ op: 'tower', n: int(3, 5), shrink: uniform(rng, 0.72, 0.85), turn: 0, of: { op: 'piece', shape: 'block', w: uniform(rng, 2.4, 3), h: uniform(rng, 0.5, 0.9), d: uniform(rng, 2.4, 3) } }, gate()] }),
    // a spire: a twisting tower under a pyramid
    () => ({ op: 'stack', of: [{ op: 'tower', n: int(4, 6), shrink: uniform(rng, 0.85, 0.95), turn: gauss(rng) * 0.5, of: block() }, cap()] }),
    // a cloister: a ring of columns under one roof, around a central pile
    () => ({ op: 'stack', of: [{ op: 'ring', n: int(5, 9), r: uniform(rng, 2.5, 4), of: post() }, slab(), cap()] }),
  ];
  return sanitizeRecipe({ v: RECIPE_VERSION, root: pick(rng, rng() < 0.3 ? grand : simple)() })!;
}

function nodes(n: RecipeNode, out: RecipeNode[] = []): RecipeNode[] {
  out.push(n);
  if (n.op === 'stack') for (const k of n.of) nodes(k, out);
  else if (n.op !== 'piece') nodes(n.of, out);
  return out;
}

/** Replace `target` inside the tree with `by` (which may be the tree itself). */
function swap(root: RecipeNode, target: RecipeNode, by: RecipeNode): RecipeNode {
  if (root === target) return by;
  if (root.op === 'stack') root.of = root.of.map((k) => swap(k, target, by));
  else if (root.op !== 'piece') root.of = swap(root.of, target, by);
  return root;
}

/** A plan whose structure changed is no longer the design it was named as. */
function forget(r: Recipe) {
  delete r.name;
  delete r.by;
  delete r.tier;
}

/**
 * Vary a recipe the way `mutate()` varies a body: jitter its numbers, and
 * sometimes change its structure by wrapping a part of it in a new operator
 * (a wall becomes a ring of walls) or unwrapping one. Returns a new recipe.
 */
export function mutateRecipe(recipe: Recipe, rng: Rng, m: number): Recipe | undefined {
  const r = JSON.parse(JSON.stringify(recipe)) as Recipe;
  const all = nodes(r.root);
  for (const n of all) {
    switch (n.op) {
      case 'piece':
        if (chance(rng, m)) n.w *= Math.exp(gauss(rng) * 0.15);
        if (chance(rng, m)) n.h *= Math.exp(gauss(rng) * 0.15);
        if (chance(rng, m)) n.d *= Math.exp(gauss(rng) * 0.15);
        if (chance(rng, m * 0.05)) n.shape = pick(rng, PIECE_SHAPES);
        break;
      case 'row':
        if (chance(rng, m * 0.3)) n.n += chance(rng, 0.5) ? 1 : -1;
        if (chance(rng, m)) n.gap += gauss(rng) * 0.2;
        break;
      case 'grid':
        if (chance(rng, m * 0.3)) n.n += chance(rng, 0.5) ? 1 : -1;
        if (chance(rng, m * 0.3)) n.m += chance(rng, 0.5) ? 1 : -1;
        if (chance(rng, m)) n.gap += gauss(rng) * 0.2;
        break;
      case 'ring':
        if (chance(rng, m * 0.3)) n.n += chance(rng, 0.5) ? 1 : -1;
        if (chance(rng, m)) n.r *= Math.exp(gauss(rng) * 0.15);
        break;
      case 'tower':
        if (chance(rng, m * 0.3)) n.n += chance(rng, 0.5) ? 1 : -1;
        if (chance(rng, m)) n.shrink += gauss(rng) * 0.05;
        if (chance(rng, m * 0.5)) n.turn += gauss(rng) * 0.2;
        break;
    }
  }
  // Structural change: wrap a node in a new operator...
  if (all.length < MAX_RECIPE_NODES - 2 && chance(rng, m * 0.4)) {
    const target = pick(rng, all);
    const copy = JSON.parse(JSON.stringify(target)) as RecipeNode;
    const wraps: (() => RecipeNode)[] = [
      () => ({ op: 'row', n: 2, gap: uniform(rng, 0.2, 1.5), of: copy }),
      () => ({ op: 'ring', n: 3 + Math.floor(rng() * 4), r: uniform(rng, 1.5, 4), of: copy }),
      () => ({ op: 'grid', n: 2, m: 2, gap: uniform(rng, 0.4, 1.5), of: copy }),
      () => ({ op: 'stack', of: [copy, { op: 'piece', shape: chance(rng, 0.6) ? 'pyramid' : 'dome', w: 1, h: uniform(rng, 0.8, 1.8), d: 1, fit: true }] }), // cap it
      () => ({ op: 'tower', n: 2, shrink: uniform(rng, 0.7, 0.95), turn: gauss(rng) * 0.3, of: copy }),
      () => ({ op: 'stack', of: [copy, { op: 'piece', shape: 'block', w: 1, h: 0.35, d: 1, fit: true }] }), // roof it over
      () => ({ op: 'stack', of: [{ op: 'piece', shape: 'block', w: 1, h: 0.35, d: 1, fit: true }, copy] }), // stand it on a small footing
    ];
    r.root = swap(r.root, target, pick(rng, wraps)());
    forget(r);
  }
  // ...or unwrap one, keeping what was inside.
  if (chance(rng, m * 0.12)) {
    const wrappers = nodes(r.root).filter((n) => n.op !== 'piece');
    if (wrappers.length) {
      const target = pick(rng, wrappers);
      r.root = swap(r.root, target, target.op === 'stack' ? pick(rng, target.of) : (target as Exclude<RecipeNode, { op: 'piece' | 'stack' }>).of);
      forget(r);
    }
  }
  return sanitizeRecipe(r);
}

// ---------------------------------------------------------------- words

const plural = (n: number, one: string, many = one + 's') => (n === 1 ? one : many);

const PIECE_WORD: Record<PieceShape, string> = { block: 'block', column: 'column', pyramid: 'pyramid', dome: 'dome' };
const coverWord = (n: RecipeNode) => (n.op === 'piece' && n.fit ? (n.shape === 'pyramid' || n.shape === 'dome' ? PIECE_WORD[n.shape] : 'slab') : undefined);

function words(n: RecipeNode, count: number): string {
  switch (n.op) {
    case 'piece':
      if (n.fit) return plural(count, coverWord(n)!);
      if (n.shape === 'block' && n.h > Math.max(n.w, n.d)) return plural(count, 'pillar');
      return plural(count, PIECE_WORD[n.shape]);
    case 'stack': {
      // name what stands at the bottom, then what covers it, going up
      const kids = [...n.of];
      const covers: string[] = [];
      while (kids.length > 1 && coverWord(kids[kids.length - 1])) covers.unshift(coverWord(kids.pop()!)!);
      const body = kids.length > 1 ? `${words(kids[kids.length - 1], count)} on ${kids.slice(0, -1).reverse().map((k) => words(k, count)).join(' on ')}` : words(kids[0], count);
      return covers.length ? `${body}${count > 1 ? ', each' : ''} under a ${covers.join(' and a ')}` : body;
    }
    case 'row': return n.n === 1 ? words(n.of, count) : `${plural(count, 'row')} of ${n.n} ${words(n.of, n.n)}`;
    case 'grid': return n.n * n.m === 1 ? words(n.of, count) : `${plural(count, 'hall')} of ${n.n} by ${n.m} ${words(n.of, 2)}`;
    case 'ring': return `${plural(count, 'ring')} of ${n.n} ${words(n.of, n.n)}`;
    case 'tower': return n.n === 1 ? words(n.of, count) : `${plural(count, 'tower')} of ${n.n} ${plural(n.n, 'tier')} of ${words(n.of, 2)}`;
  }
}

/** A recipe in plain words, for the chronicle: "a ring of 6 columns under a slab". */
export function describeRecipe(recipe: Recipe): string {
  const w = words(recipe.root, 1);
  return `${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w}`;
}
