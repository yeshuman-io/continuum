/**
 * Grown bodies: the body in a genome is a small program that says how to grow,
 * not a list of parts. It is the sibling of the building recipes (recipe.ts):
 * a tiny tree of operators that expands into placed parts, so a handful of
 * numbers changes a whole body plan.
 *
 *   part     one organ: a shape, a role, a size and the direction it grows in
 *            from what it hangs off. Its `kids` hang off it in turn (a branch).
 *   repeat   n copies of a part in a chain, each hanging off the one before:
 *            a segmented tail, a leg with a knee, a neck. Each step can be
 *            smaller or larger (`taper`), turn (`bend`: the chain curls) and
 *            roll about its own length (`twist`: with a bend, a spiral). The
 *            part's kids grow on every segment.
 *   mirror   the sub-body and its mirror image, left and right.
 *   ring     n copies of the sub-body spaced evenly around an axis.
 *
 * `grow()` expands the program into the flat list of placed parts that
 * everything else works on (the phenotype, the renderer, the inspector), the
 * same way `expandRecipe()` does for structures. `sanitizeBody()` clamps a body
 * from any source into the valid space; a body from before version 3 (a flat
 * list of parts with parent indices) is read forward by it into a program that
 * grows the same parts.
 *
 * A body is not born whole. `grow(body, maturity)` gives the body at a point in
 * its growing up: a larva is the core and what hangs nearest it, at a fraction
 * of full size, and segments and what hangs off them arrive with age.
 */
import { chance, gauss, pick, type Rng, uniform } from './rng';
import { grantDials, GRANT_ROLES, isGrantRole, kindOf, liveGrantRoles, type GrantRole } from './kinds';

export const SHAPES = ['sphere', 'cube', 'cone', 'cylinder', 'capsule', 'disc', 'blade'] as const;
export type Shape = (typeof SHAPES)[number];

export const ROLES = ['core', 'flagellum', 'mouth', 'eye', 'photo', 'armor', 'store', 'leg', 'lantern', 'ear', 'voice', 'grip', 'float', 'root', 'lobe'] as const;
/** The world's own organs. */
export type BaseRole = (typeof ROLES)[number];
/** A part's role: one of the world's own organs, or a kind the world was granted (see kinds.ts and petition.ts). */
export type Role = BaseRole | GrantRole;
export { GRANT_ROLES, type GrantRole };
/** Roles a mutation may produce (the core is unique and always part 0). Granted kinds are added to these by `pickRole` while they live. */
export const ORGAN_ROLES: readonly BaseRole[] = ['flagellum', 'mouth', 'eye', 'photo', 'armor', 'store', 'leg', 'lantern', 'ear', 'voice', 'grip', 'float', 'root', 'lobe'];
/** The organs that came later (see organs.ts). */
export const NEW_ORGANS: readonly BaseRole[] = ['lantern', 'ear', 'voice', 'grip', 'float', 'root', 'lobe'];
/**
 * How often a mutation picks one of the later organs, against 1 for each of the first seven.
 * At a half each they come up a third of the time between them: often enough to be tried in
 * every world, not so often that the first seven (mouths, pads, tails) stop being tried as before.
 */
export const NEW_ORGAN_WEIGHT = 0.5;
const ROLE_WEIGHTS = ORGAN_ROLES.map((r) => (NEW_ORGANS.includes(r) ? NEW_ORGAN_WEIGHT : 1));
const ROLE_TOTAL = ROLE_WEIGHTS.reduce((a, c) => a + c, 0);
/**
 * An organ for a mutation to grow or turn a part into, the later ones rarer (one draw, as `pick` takes).
 * Each kind the world was granted comes up `grantDials.spread` as often as one of the first seven, in
 * every lineage alike: a grant is a kind, not a body (see petition.ts). With no kind granted the draw
 * is exactly what it was before grants.
 */
export function pickRole(rng: Rng): Role {
  const granted = grantDials.on && liveGrantRoles.length ? grantDials.spread : 0;
  let x = rng() * (ROLE_TOTAL + granted * liveGrantRoles.length);
  for (let i = 0; i < ORGAN_ROLES.length; i++) if ((x -= ROLE_WEIGHTS[i]) < 0) return ORGAN_ROLES[i];
  if (granted) {
    for (const r of liveGrantRoles) if ((x -= granted) < 0) return r;
    return liveGrantRoles[liveGrantRoles.length - 1];
  }
  return ORGAN_ROLES[ORGAN_ROLES.length - 1];
}

export type Vec3 = [number, number, number];

/** A part as a genome listed it before version 3, and the fields every placed part still has. */
export interface Part {
  shape: Shape;
  role: Role;
  /** Edge length / diameter in world units. */
  size: number;
  /** Index of the part this one is attached to; -1 for the core. */
  parent: number;
  /** Unit direction from the parent's centre to this part's centre (body space, +z is forward, +y is up). */
  dir: Vec3;
}

export const AXES = ['x', 'y', 'z'] as const;
export type Axis = (typeof AXES)[number];

export interface PartNode {
  op: 'part';
  shape: Shape;
  role: Role;
  size: number;
  /** Which way it grows from what it hangs off, in the frame it grows in (operators turn that frame). */
  dir: Vec3;
  /** Sub-bodies that hang off this part. */
  kids?: BodyNode[];
  /** On the core only. 2: the body grows two-sided (see `twoSided`). Absent: every part grows just where its program says. */
  sides?: 2;
}
export interface RepeatNode {
  op: 'repeat';
  n: number;
  /** Each segment is this many times the size of the one before. */
  taper: number;
  /** Radians each segment turns from the one before: the chain curls, in the plane of its direction and "up". */
  bend: number;
  /** Radians each segment rolls about its own length. With a bend the chain winds into a spiral. */
  twist: number;
  of: PartNode;
}
export interface MirrorNode { op: 'mirror'; of: BodyNode }
export interface RingNode { op: 'ring'; n: number; axis: Axis; of: BodyNode }
export type BodyNode = PartNode | RepeatNode | MirrorNode | RingNode;

/** Hard budgets. `sanitizeBody()` holds every program to them, and `grow()` again whatever it is given. */
export const MAX_PARTS = 64; // parts in a grown body
export const MAX_BODY_NODES = 24; // nodes in the program
export const MAX_REPEAT = 8;
export const MAX_RING = 8;
/** No part reaches further than this from the core: a body is at most 12 units across. */
export const MAX_SPAN = 6;
export const MIN_SIZE = 0.15;
export const MAX_SIZE = 2.2;
const TAPER: [number, number] = [0.6, 1.15];
const MAX_BEND = 1.2;
const MAX_TWIST = Math.PI / 2;
/** A mirrored sub-body leans at least this far to its side, and a ring's stands this far off its axis, or the copies would sit on top of each other. */
const APART = 0.3;

/**
 * Growing up comes in a handful of stages, so that a body's numbers and its mesh
 * can be worked out once for each. Stage 0 is the larva, the last is the adult.
 */
export const STAGES = 4;
export const ADULT = STAGES - 1;
/** A larva's parts are this share of their full size. */
export const LARVA_SIZE = 0.6;
/** Ticks to grow each part, for a genome from before bodies grew up. */
export const GROWTH_DEFAULT = 20;
export const stageName = (stage: number) => (stage <= 0 ? 'larva' : stage >= ADULT ? 'adult' : 'juvenile');
/** The stage of a body that is adult at `grownAt` ticks old. */
export const stageAt = (age: number, grownAt: number) => (age >= grownAt ? ADULT : Math.max(0, Math.floor((age / grownAt) * ADULT)));

export interface PlacedPart extends Part {
  pos: Vec3; // centre in body space
  /** The way a wave runs across it: at right angles to `dir`, turned and mirrored with the part. */
  lat: Vec3;
  /** Which chain (repeat) this part is a segment of, counted from 0 over the body; -1 if none. */
  chain: number;
  /** Which segment of its chain (0 at the root), and how many the chain has when grown. */
  seg: number;
  len: number;
  /** 0 on the midline; +1 or -1 for the two images of a mirror. */
  side: number;
  /** Which copy in its ring, and of how many; -1 and 0 if it is in none. */
  ring: number;
  spokes: number;
  /** How late it arrives in growing up: 0 is the core, 1 what a larva is born with. */
  rank: number;
}

// ---------------------------------------------------------------- helpers

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const num = (x: unknown, fallback: number) => (Number.isFinite(Number(x)) ? Number(x) : fallback);
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object';

function unit(v: Vec3, fallback: Vec3 = [0, 0, -1]): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  if (!(l > 1e-9)) return [...fallback];
  // (a vector that is already of length one is left alone, so cleaning a body twice changes nothing)
  return Math.abs(l - 1) < 1e-9 ? [v[0], v[1], v[2]] : [v[0] / l, v[1] / l, v[2] / l];
}

/** A direction across `d`: level where it can be, so a chain bends up and down and waves from side to side. */
function across(d: Vec3): Vec3 {
  // d x up
  const x = -d[2], z = d[0];
  const l = Math.hypot(x, z);
  return l > 0.2 ? [x / l, 0, z / l] : [1, 0, 0];
}

type Mat3 = number[]; // row-major
const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mul = (a: Mat3, b: Mat3): Mat3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const apply = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
/** A turn of `a` radians about the unit vector `u`. */
function turn(u: Vec3, a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c, [x, y, z] = u;
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
}
const AXIS: Record<Axis, Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
/** The frame `m`, seen in a mirror standing on the body's midline (x -> -x within the frame). */
const mirrored = (m: Mat3): Mat3 => [-m[0], m[1], m[2], -m[3], m[4], m[5], -m[6], m[7], m[8]];

const isPart = (n: unknown): n is PartNode => isObject(n) && n.op === 'part' && Array.isArray(n.dir);
/** The part a sub-body starts with: the one an operator's copies are told apart by. */
export function leadOf(n: BodyNode): PartNode {
  while (n.op !== 'part') n = n.of;
  return n;
}

/** How many parts a sub-body grows into (before the limit on reach). */
export function partsOf(n: BodyNode): number {
  switch (n.op) {
    case 'part': {
      let c = 1;
      if (n.kids) for (const k of n.kids) c += partsOf(k);
      return c;
    }
    case 'repeat': return n.n * partsOf(n.of);
    case 'mirror': return 2 * partsOf(n.of);
    case 'ring': return n.n * partsOf(n.of);
  }
}

/** How many nodes a program has. */
export function nodesOf(n: BodyNode): number {
  if (n.op !== 'part') return 1 + nodesOf(n.of);
  let c = 1;
  if (n.kids) for (const k of n.kids) c += nodesOf(k);
  return c;
}

/** The latest rank anything in this sub-body arrives at, if it starts at `rank`. */
function lastRank(n: BodyNode, rank: number): number {
  switch (n.op) {
    case 'part': {
      let r = rank;
      if (n.kids) for (const k of n.kids) r = Math.max(r, lastRank(k, rank + 1));
      return r;
    }
    case 'repeat': return lastRank(n.of, rank + n.n - 1);
    default: return lastRank(n.of, rank);
  }
}

// ---------------------------------------------------------------- two sides

/** A part that leans less than this to one side belongs on the midline of a two-sided body. */
const MIDLINE = 0.42;
/**
 * A two-sided body knows its front from its back, as every animal with a head does: mouths and eyes are drawn
 * toward the front, tails toward the back, legs toward the ground. It is a lean, not a place: what the genome says
 * is still most of where an organ ends up, so faces and gaits differ. Only what hangs off the core itself leans.
 */
const LEAN: Partial<Record<Role, Vec3>> = { mouth: [0, 0, 1.5], eye: [0, 0.35, 0.8], ear: [0, 0.5, 0.2], flagellum: [0, 0, -1.3], leg: [0, -1.2, 0] };
const leaning = (role: Role, d: Vec3): Vec3 => {
  const to = LEAN[role];
  return to ? unit([d[0] + to[0], d[1] * (role === 'leg' ? 1 : 0.8) + to[1], d[2] + to[2]]) : d;
};
/**
 * The program a two-sided body really grows by. Animals that go somewhere are alike left and right:
 * what lies near the midline (a tail, a jaw, a spine) lies on it, and what stands off to one side has its
 * twin on the other. One gene (`sides`, on the core) does it for the whole body, so a lineage gains or loses
 * it in one step, and every new organ it grows after that arrives in balance. Plants and drifters need not.
 */
export function twoSided(root: PartNode): PartNode {
  if (root.sides !== 2) return root;
  const lean = (n: BodyNode): BodyNode => {
    if (n.op === 'ring') return n;
    if (n.op !== 'part') return { ...n, of: lean(n.of) } as BodyNode;
    return { ...n, dir: leaning(n.role, unit(n.dir)) };
  };
  const settle = (n: BodyNode, top = false): BodyNode => {
    // (a pair is one already, and a ring goes all the way round)
    if (n.op === 'mirror' || n.op === 'ring') return top ? lean(n) : n;
    const lead = leadOf(n), d = unit(lead.dir);
    if (Math.abs(d[0]) >= MIDLINE) return { op: 'mirror', of: top ? lean(n) : n };
    const on: PartNode = { ...(lead as PartNode), dir: unit([0, d[1], d[2]]) };
    if (top) on.dir = leaning(on.role, on.dir);
    if (lead.kids) on.kids = lead.kids.map((k) => settle(k));
    // (a chain down the midline curls up and down but does not wind)
    return n.op === 'repeat' ? { ...n, twist: 0, of: on } : on;
  };
  const out: PartNode = { ...root };
  if (root.kids) out.kids = root.kids.map((k) => settle(k, true));
  return out;
}

// ---------------------------------------------------------------- expansion

interface Tag { chain: number; seg: number; len: number; side: number; ring: number; spokes: number }
interface Growing { out: PlacedPart[]; scale: number; limit: number; chains: number }

/** Place one part and what hangs off it. Returns its index, or -1 if it has not grown (yet). */
function placePart(n: PartNode, parent: number, frame: Mat3, scale: number, rank: number, tag: Tag, g: Growing): number {
  if (rank > g.limit || g.out.length >= MAX_PARTS) return -1;
  const size = clamp(n.size * scale, MIN_SIZE / 2, MAX_SIZE) * g.scale;
  let dir: Vec3 = [0, 0, 0], pos: Vec3 = [0, 0, 0], lat: Vec3 = [1, 0, 0];
  if (parent >= 0) {
    const local = unit(n.dir);
    dir = apply(frame, local);
    lat = apply(frame, across(local));
    const on = g.out[parent], d = (on.size + size) * 0.45;
    pos = [on.pos[0] + dir[0] * d, on.pos[1] + dir[1] * d, on.pos[2] + dir[2] * d];
    if (Math.hypot(pos[0], pos[1], pos[2]) + size / 2 > MAX_SPAN) return -1;
  }
  const at = g.out.length;
  g.out.push({ shape: n.shape, role: n.role, size, parent, dir, pos, lat, rank, ...tag });
  if (n.kids) {
    const under: Tag = { chain: -1, seg: 0, len: 0, side: tag.side, ring: tag.ring, spokes: tag.spokes };
    for (const k of n.kids) expand(k, at, frame, scale, rank + 1, under, g);
  }
  return at;
}

function expand(n: BodyNode, parent: number, frame: Mat3, scale: number, rank: number, tag: Tag, g: Growing): void {
  switch (n.op) {
    case 'part':
      placePart(n, parent, frame, scale, rank, tag, g);
      return;
    case 'repeat': {
      const d = unit(n.of.dir);
      // each step: bend across the chain, then roll about its length
      const step = n.bend || n.twist ? mul(turn(d, n.twist), turn(across(d), n.bend)) : undefined;
      const chain = g.chains++;
      let on = parent, f = frame, k = scale;
      for (let i = 0; i < n.n; i++) {
        on = placePart(n.of, on, f, k, rank + i, { ...tag, chain, seg: i, len: n.n }, g);
        if (on < 0) return; // the rest of the chain hangs off this one
        if (step) f = mul(f, step);
        k *= n.taper;
      }
      return;
    }
    case 'mirror': {
      const side = tag.side || 1;
      expand(n.of, parent, frame, scale, rank, { ...tag, side }, g);
      expand(n.of, parent, mirrored(frame), scale, rank, { ...tag, side: -side }, g);
      return;
    }
    case 'ring':
      for (let i = 0; i < n.n; i++) {
        expand(n.of, parent, i ? mul(frame, turn(AXIS[n.axis], (i * 2 * Math.PI) / n.n)) : frame, scale, rank, { ...tag, ring: i, spokes: n.n }, g);
      }
      return;
  }
}

/**
 * Grow a body: the program expanded into placed parts, the core first and every
 * part after the one it hangs off. `maturity` runs from 0 (the newborn larva)
 * to 1 (the adult, the default). The same program and maturity always give the
 * same parts.
 */
export function grow(body: BodyNode | unknown, maturity = 1): PlacedPart[] {
  // (a body that has not been through `sanitizeBody()`, such as one written by hand, is cleaned on the way in)
  const root = twoSided(isPart(body) && body.role === 'core' ? body : sanitizeBody(body));
  const m = clamp(Number(maturity) || 0, 0, 1);
  const g: Growing = {
    out: [],
    scale: LARVA_SIZE + (1 - LARVA_SIZE) * m,
    // a larva has the core and what hangs nearest it; the later ranks arrive evenly as it grows up
    limit: m >= 1 ? Infinity : Math.round(1 + Math.max(0, lastRank(root, 0) - 1) * m),
    chains: 0,
  };
  placePart(root, -1, IDENTITY, 1, 0, { chain: -1, seg: 0, len: 0, side: 0, ring: -1, spokes: 0 }, g);
  return g.out;
}

// ---------------------------------------------------------------- sanitize

const defaultCore = (): PartNode => ({ op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0] });

/** Lean `d` so that its share along `axis` is at least (`least` true) or at most `limit`, keeping its length one. */
function lean(d: Vec3, axis: 0 | 1 | 2, limit: number, least: boolean): Vec3 {
  const a = d[axis];
  if (least ? Math.abs(a) >= limit - 1e-9 : Math.abs(a) <= limit + 1e-9) return d;
  const out: Vec3 = [d[0], d[1], d[2]];
  out[axis] = 0;
  const rest = Math.hypot(out[0], out[1], out[2]), want = Math.sqrt(1 - limit * limit);
  if (rest > 1e-6) for (let i = 0; i < 3; i++) out[i] *= want / rest;
  else out[axis === 2 ? 1 : 2] = axis === 2 ? want : -want; // nothing to keep: backward, or up for a ring about the long axis
  out[axis] = a < 0 ? -limit : limit;
  return out;
}

function sanitizePart(o: Record<string, unknown>, budget: { nodes: number }): PartNode {
  const out: PartNode = {
    op: 'part',
    shape: SHAPES.includes(o.shape as Shape) ? (o.shape as Shape) : 'sphere',
    // (a granted role is kept whether or not its kind lives: an empty slot's part is inert flesh; any other unknown role is a store, as always)
    role: ORGAN_ROLES.includes(o.role as BaseRole) || isGrantRole(o.role) ? (o.role as Role) : 'store',
    size: clamp(num(o.size, 0.5) || 0.5, MIN_SIZE, MAX_SIZE),
    dir: unit(Array.isArray(o.dir) ? [num(o.dir[0], 0), num(o.dir[1], 0), num(o.dir[2], 0)] : [0, 0, 0]),
  };
  if (Array.isArray(o.kids)) {
    const kids: BodyNode[] = [];
    for (const k of o.kids) {
      const kid = sanitizeNode(k, budget);
      if (kid) kids.push(kid);
    }
    if (kids.length) out.kids = kids;
  }
  return out;
}

function sanitizeNode(n: unknown, budget: { nodes: number }): BodyNode | undefined {
  if (!isObject(n) || budget.nodes <= 0) return undefined;
  budget.nodes -= 1;
  if (n.op === 'repeat' || n.op === 'mirror' || n.op === 'ring') {
    const of = sanitizeNode(n.of, budget);
    if (!of) { budget.nodes += 1; return undefined; }
    if (n.op === 'repeat') {
      // only a part repeats: a chain needs something for the next segment to hang off
      if (of.op !== 'part') { budget.nodes += 1; return of; }
      return {
        op: 'repeat', n: clamp(Math.round(num(n.n, 2)), 2, MAX_REPEAT), taper: clamp(num(n.taper, 1), TAPER[0], TAPER[1]),
        bend: clamp(num(n.bend, 0), -MAX_BEND, MAX_BEND), twist: clamp(num(n.twist, 0), -MAX_TWIST, MAX_TWIST), of,
      };
    }
    if (n.op === 'mirror') {
      if (of.op === 'mirror') { budget.nodes += 1; return of; } // a mirror of a mirror is the same pair twice
      return { op: 'mirror', of };
    }
    return { op: 'ring', n: clamp(Math.round(num(n.n, 3)), 2, MAX_RING), axis: AXES.includes(n.axis as Axis) ? (n.axis as Axis) : 'y', of };
  }
  // anything else is read as a part
  return sanitizePart(n, budget);
}

/** Keep the copies an operator makes from landing on each other. */
function spread(n: BodyNode, rules: { axis: 0 | 1 | 2; least: boolean }[]): void {
  if (n.op === 'part') {
    for (let pass = 0; pass < 2; pass++) for (const r of rules) n.dir = lean(n.dir, r.axis, r.least ? APART : Math.sqrt(1 - APART * APART), r.least);
    if (n.kids) for (const k of n.kids) spread(k, []);
    return;
  }
  if (n.op === 'mirror') spread(n.of, [...rules, { axis: 0, least: true }]);
  else if (n.op === 'ring') spread(n.of, [...rules, { axis: AXES.indexOf(n.axis) as 0 | 1 | 2, least: false }]);
  else spread(n.of, rules);
}

/** Take one step toward a smaller body: the longest chain or fullest ring loses one; failing that an operator or a leaf goes. */
function shrink(root: PartNode): void {
  const counted: (RepeatNode | RingNode)[] = [], wrapped: { at: BodyNode[]; i: number }[] = [], leaves: { at: BodyNode[]; i: number }[] = [];
  const walk = (n: BodyNode) => {
    if ((n.op === 'repeat' || n.op === 'ring') && n.n > 2) counted.push(n);
    if (n.op !== 'part') { walk(n.of); return; }
    n.kids?.forEach((k, i) => {
      if (k.op !== 'part') wrapped.push({ at: n.kids!, i });
      else if (!k.kids?.length) leaves.push({ at: n.kids!, i });
      walk(k);
    });
  };
  walk(root);
  if (counted.length) counted.reduce((a, c) => (c.n > a.n ? c : a)).n -= 1;
  else if (wrapped.length) wrapped[0].at[wrapped[0].i] = (wrapped[0].at[wrapped[0].i] as RepeatNode | MirrorNode | RingNode).of;
  else if (leaves.length) { const l = leaves[leaves.length - 1]; l.at.splice(l.i, 1); }
}

/**
 * A body as genomes wrote it before version 3 (a flat list, each part naming
 * the index of the one it hangs off), as the program that grows the same parts.
 */
export function fromParts(parts: readonly unknown[]): PartNode {
  const nodes: (PartNode | undefined)[] = [];
  const list = parts.slice(0, MAX_BODY_NODES);
  // (a list that does not start with a core is given one, and everything hangs off that)
  const first = list[0];
  const hasCore = isObject(first) && first.role === 'core';
  const root: PartNode = hasCore ? { ...defaultCore(), shape: first.shape as Shape, size: num(first.size, 1) } : defaultCore();
  nodes.push(root);
  list.forEach((p, i) => {
    if (i === 0 && hasCore) return;
    if (!isObject(p)) { nodes.push(undefined); return; }
    const at = nodes.length;
    let on: PartNode | undefined;
    for (let j = clamp(Math.floor(num(p.parent, 0)), 0, at - 1); !on; j--) on = nodes[j];
    // (an entry that is already an operator hangs off the part it names, as it is)
    const node = p.op && p.op !== 'part' ? (p as unknown as BodyNode) : ({ op: 'part', shape: p.shape, role: p.role, size: p.size, dir: p.dir, kids: Array.isArray(p.kids) ? [...p.kids] : undefined } as PartNode);
    nodes.push(node.op === 'part' ? node : undefined);
    (on.kids ??= []).push(node);
  });
  return root;
}

/**
 * Clamp a body from any source into the valid space: the core at the root, every
 * number in range, at most `MAX_BODY_NODES` nodes and `MAX_PARTS` grown parts.
 * It never throws, whatever it is given, and cleaning a body twice changes nothing.
 */
export function sanitizeBody(body: unknown): PartNode {
  const src = Array.isArray(body) ? fromParts(body) : body;
  const budget = { nodes: MAX_BODY_NODES - 1 };
  let root: PartNode;
  if (isObject(src) && (src.op === 'part' || src.op === undefined) && (src.role === 'core' || src.kids)) {
    root = sanitizePart(src, budget);
  } else {
    // not a body with a core at its root: whatever it is hangs off a new one
    root = defaultCore();
    const kid = sanitizeNode(src, budget);
    if (kid) root.kids = [kid];
  }
  root.role = 'core';
  root.dir = [0, 0, 0];
  if (isObject(src) && src.sides === 2) root.sides = 2;
  spread(root, []);
  for (let guard = 0; partsOf(twoSided(root)) > MAX_PARTS && guard < 400; guard++) shrink(root);
  return root;
}

// ---------------------------------------------------------------- in words

const WORDS: Record<BaseRole, string> = {
  core: 'core', flagellum: 'tail', mouth: 'mouth', eye: 'eye', photo: 'pad', armor: 'plate', store: 'store', leg: 'leg',
  lantern: 'lantern', ear: 'ear', voice: 'voice', grip: 'grip', float: 'float', root: 'root', lobe: 'lobe',
};
/** A role in a word: a granted kind by its name (one with no kind left is a husk). */
export const roleWord = (r: Role): string => (isGrantRole(r) ? kindOf(r)?.name ?? 'husk' : WORDS[r]);
const deg = (a: number) => Math.round((a * 180) / Math.PI);

function listed(kids: BodyNode[]): string {
  // plain parts of one kind are counted together: "3 pads"
  const out: string[] = [];
  const plain = new Map<string, number>();
  for (const k of kids) {
    if (k.op === 'part' && !k.kids?.length) plain.set(roleWord(k.role), (plain.get(roleWord(k.role)) ?? 0) + 1);
    else out.push(words(k));
  }
  return [...out, ...[...plain].map(([w, c]) => (c > 1 ? `${c} ${w}s` : w))].join(', ');
}

function words(n: BodyNode): string {
  switch (n.op) {
    case 'part': return n.kids?.length ? `${roleWord(n.role)}{${listed(n.kids)}}` : roleWord(n.role);
    case 'repeat': {
      const notes = [n.taper < 0.95 ? ' taper' : n.taper > 1.05 ? ' swell' : '', Math.abs(n.bend) > 0.12 ? ' curl' : '', Math.abs(n.twist) > 0.12 ? ' twist' : ''];
      return `${words(n.of)} x${n.n}${notes.join('')}`;
    }
    case 'mirror': return `pair(${words(n.of)})`;
    case 'ring': return `ring ${n.n}(${words(n.of)})`;
  }
}

/** A body's program in a short readable form: "core, tail x6 taper, pair(leg x3 curl), ring 5(pad)". */
export function describeBody(body: BodyNode): string {
  const lead = leadOf(body), root = twoSided(lead);
  return root.kids?.length ? `${lead.sides ? 'two-sided: ' : ''}core, ${listed(root.kids)}` : 'core';
}

export interface BodyPlan {
  /** How many of each operator the program has. */
  repeat: number;
  mirror: number;
  ring: number;
  /** A chain that both bends and twists: it winds. */
  spiral: boolean;
  /** The longest chain, in segments. */
  longest: number;
  /** Parts that carry parts that carry parts: how deep the branching goes. */
  depth: number;
  /**
   * The shape of the program with the numbers and the plain organs left out:
   * which operators grow which kinds of organ. Two bodies with the same
   * signature are one body plan, however their sizes and counts differ.
   */
  signature: string;
}

const planCache = new WeakMap<object, BodyPlan>();
/** What kind of body this is: the operators it uses and a signature of its plan. */
export function bodyPlan(body: BodyNode): BodyPlan {
  const known = planCache.get(body);
  if (known) return known;
  const plan: BodyPlan = { repeat: 0, mirror: 0, ring: 0, spiral: false, longest: 0, depth: 0, signature: '' };
  // an operator and the kind of organ it grows; of what hangs off that organ only further operators count
  const sig = (n: BodyNode): string => {
    if (n.op === 'part') {
      const inner = [...new Set(operators(n.kids ?? []))].sort();
      return inner.length ? `${roleWord(n.role)}{${inner.join(',')}}` : roleWord(n.role);
    }
    return `${n.op === 'repeat' ? 'chain' : n.op === 'mirror' ? 'pair' : 'ring'}(${sig(n.of)})`;
  };
  // the outermost operators among these sub-bodies, however deep in plain parts they sit
  const operators = (kids: BodyNode[]): string[] => kids.flatMap((k) => (k.op === 'part' ? operators(k.kids ?? []) : [sig(k)]));
  const count = (n: BodyNode, depth: number) => {
    if (n.op === 'part') {
      plan.depth = Math.max(plan.depth, depth);
      n.kids?.forEach((k) => count(k, depth + 1));
      return;
    }
    plan[n.op] += 1;
    if (n.op === 'repeat') {
      plan.longest = Math.max(plan.longest, n.n);
      if (Math.abs(n.bend) > 0.12 && Math.abs(n.twist) > 0.12) plan.spiral = true;
    }
    count(n.of, depth);
  };
  const grown = body.op === 'part' ? twoSided(body) : body;
  count(grown, 0);
  // the plan is the operators the body is grown with; a body with none is a plain one, as all bodies once were
  const kids = leadOf(grown).kids ?? [];
  plan.signature = [...new Set(operators(kids))].sort().join(' + ') || (kids.length ? 'flat' : 'bare');
  planCache.set(body, plan);
  return plan;
}

/** What is new about a newborn's body, for the chronicle: a key to say it once by, and the sentence. */
export function bodyFirsts(body: BodyNode, parts: number, who: string): { key: string; text: string }[] {
  const plan = bodyPlan(body), out: { key: string; text: string }[] = [];
  if (plan.repeat) out.push({ key: 'body-segmented', text: `The first segmented body: ${who} grows the same part ${plan.longest} times over, each from the one before.` });
  if (plan.mirror) out.push({ key: 'body-mirrored', text: `The first two-sided body: ${who} grows a part and its mirror image, left and right.` });
  if (plan.ring) out.push({ key: 'body-ring', text: `The first radial body: ${who} grows a ring of the same part around itself.` });
  if (plan.spiral) out.push({ key: 'body-spiral', text: `The first spiral: a chain in the body of ${who} turns and rolls as it grows, and winds round on itself.` });
  if (plan.repeat && plan.mirror && plan.ring) out.push({ key: 'body-all', text: `${who} is segmented, two-sided and ringed at once: every way of growing in one body.` });
  for (const mark of PART_MARKS) if (parts >= mark) out.push({ key: `body-parts-${mark}`, text: `A body of ${parts} parts was born (${who}): ${describeBody(body)}.` });
  return out;
}
const PART_MARKS = [16, 24, 32, 48];

// ---------------------------------------------------------------- mutation

interface Slot { node: BodyNode; depth: number; put(n: BodyNode | undefined): void; holder: PartNode | undefined }

/** Every sub-body below the core, with a way to replace or remove it. `holder` is the part whose kids it is among. */
function slots(root: PartNode): Slot[] {
  const out: Slot[] = [];
  const visit = (n: BodyNode, depth: number, put: Slot['put'], holder: PartNode | undefined) => {
    if (n !== root) out.push({ node: n, depth, put, holder });
    if (n.op === 'part') {
      // (kids are visited over a copy of the list, so removing one does not disturb the walk)
      [...(n.kids ?? [])].forEach((k) => visit(k, depth + 1, (to) => {
        const i = n.kids!.indexOf(k);
        if (i < 0) return;
        if (to) n.kids![i] = to;
        else n.kids!.splice(i, 1);
      }, n));
    } else {
      // an operator with nothing under it goes too
      visit(n.of, depth, (to) => { if (to) n.of = to as PartNode; else put(undefined); }, holder);
    }
  };
  visit(root, 0, () => {}, undefined);
  return out;
}

const randomDir = (rng: Rng): Vec3 => unit([gauss(rng), gauss(rng), gauss(rng)]);
const within = (inner: BodyNode, outer: BodyNode): boolean =>
  inner === outer || (outer.op === 'part' ? !!outer.kids?.some((k) => within(inner, k)) : within(inner, outer.of));

/**
 * Mutate a body in place (the caller hands over a copy). First the small
 * changes, part by part, as bodies have always varied; then the changes to the
 * program itself, where one mutation can turn a tail into a chain of six, a fin
 * into a ring of five or a leg into a pair. `m` is the genome's own mutation rate.
 */
export function mutateBody(root: PartNode, rng: Rng, m: number): PartNode {
  // --- every part and operator drifts a little
  for (const s of [{ node: root as BodyNode }, ...slots(root)]) {
    const n = s.node;
    if (n.op === 'part') {
      if (chance(rng, m)) n.size = clamp(n.size * Math.exp(gauss(rng) * 0.15), MIN_SIZE, MAX_SIZE);
      if (n !== root && chance(rng, m * 0.5)) n.dir = unit([n.dir[0] + gauss(rng) * 0.3, n.dir[1] + gauss(rng) * 0.3, n.dir[2] + gauss(rng) * 0.3]);
      if (chance(rng, m * 0.05)) n.shape = pick(rng, SHAPES);
      if (n !== root && chance(rng, m * 0.08)) n.role = pickRole(rng);
    } else if (n.op === 'repeat') {
      if (chance(rng, m * 0.3)) n.n += rng() < 0.5 ? -1 : 1; // below two the chain is one part again (see below)
      if (chance(rng, m * 0.5)) n.taper = clamp(n.taper * Math.exp(gauss(rng) * 0.06), TAPER[0], TAPER[1]);
      if (chance(rng, m * 0.5)) n.bend = clamp(n.bend + gauss(rng) * 0.15, -MAX_BEND, MAX_BEND);
      if (chance(rng, m * 0.2)) n.twist = clamp(n.twist + gauss(rng) * 0.25, -MAX_TWIST, MAX_TWIST);
    } else if (n.op === 'ring') {
      if (chance(rng, m * 0.3)) n.n += rng() < 0.5 ? -1 : 1;
      if (chance(rng, m * 0.03)) n.axis = pick(rng, AXES);
    }
  }
  // a chain or ring counted down to one copy is that one copy
  for (const s of slots(root)) {
    if ((s.node.op === 'repeat' || s.node.op === 'ring') && s.node.n < 2) s.put(s.node.of);
  }

  // --- the program itself changes
  const any = () => slots(root);
  const partsIn = (list: Slot[]) => list.filter((s) => s.node.op === 'part').map((s) => s.node as PartNode);
  // grow a new organ somewhere
  if (chance(rng, m * 0.3) && nodesOf(root) < MAX_BODY_NODES && partsOf(root) < MAX_PARTS) {
    const on = pick(rng, [root, ...partsIn(any())]);
    (on.kids ??= []).push({ op: 'part', shape: pick(rng, SHAPES), role: pickRole(rng), size: uniform(rng, 0.25, 0.7), dir: randomDir(rng) });
  }
  // lose one that nothing hangs off
  if (chance(rng, m * 0.2)) {
    const leaves = any().filter((s) => s.node.op === 'part' && !s.node.kids?.length);
    if (leaves.length) pick(rng, leaves).put(undefined);
  }
  // one part becomes a chain of them
  if (chance(rng, m * 0.1)) {
    const taken = new Set(any().filter((s) => s.node.op === 'repeat').map((s) => (s.node as RepeatNode).of));
    const free = any().filter((s) => s.node.op === 'part' && !taken.has(s.node as PartNode));
    if (free.length && nodesOf(root) < MAX_BODY_NODES) {
      const s = pick(rng, free);
      s.put({
        op: 'repeat', n: 2 + Math.floor(rng() * 3), taper: uniform(rng, 0.75, 1), bend: gauss(rng) * 0.2,
        twist: rng() < 0.25 ? gauss(rng) * 0.5 : 0, of: s.node as PartNode,
      });
    }
  }
  // a sub-body gains its mirror image
  if (chance(rng, m * 0.12)) {
    const taken = new Set(any().filter((s) => s.node.op === 'mirror').map((s) => (s.node as MirrorNode).of));
    const free = any().filter((s) => s.node.op !== 'mirror' && !taken.has(s.node));
    if (free.length && nodesOf(root) < MAX_BODY_NODES) {
      const s = pick(rng, free);
      s.put({ op: 'mirror', of: s.node });
    }
  }
  // a sub-body becomes a ring of itself
  if (chance(rng, m * 0.06)) {
    const taken = new Set(any().filter((s) => s.node.op === 'ring').map((s) => (s.node as RingNode).of));
    const free = any().filter((s) => s.node.op !== 'ring' && !taken.has(s.node));
    if (free.length && nodesOf(root) < MAX_BODY_NODES) {
      const s = pick(rng, free);
      s.put({ op: 'ring', n: 3 + Math.floor(rng() * 4), axis: pick(rng, ['y', 'y', 'z', 'z', 'x'] as const), of: s.node });
    }
  }
  // an operator is lost: what it held is left, once
  if (chance(rng, m * 0.08)) {
    const ops = any().filter((s) => s.node.op !== 'part');
    if (ops.length) {
      const s = pick(rng, ops);
      s.put((s.node as RepeatNode | MirrorNode | RingNode).of);
    }
  }
  // a sub-body is copied: the copy grows beside it, leaning another way
  if (chance(rng, m * 0.06)) {
    const all = any().filter((s) => s.holder);
    if (all.length) {
      const s = pick(rng, all);
      if (nodesOf(root) + nodesOf(s.node) <= MAX_BODY_NODES) {
        const copy: BodyNode = JSON.parse(JSON.stringify(s.node));
        const lead = leadOf(copy);
        lead.dir = unit([lead.dir[0] + gauss(rng) * 0.7, lead.dir[1] + gauss(rng) * 0.7, lead.dir[2] + gauss(rng) * 0.7]);
        s.holder!.kids!.push(copy);
      }
    }
  }
  // a sub-body moves: it lets go where it was and grows from another part
  if (chance(rng, m * 0.05)) {
    const all = any();
    if (all.length) {
      const s = pick(rng, all);
      const homes = [root, ...partsIn(all)].filter((p) => !within(p, s.node) && p !== s.holder);
      if (homes.length) {
        const home = pick(rng, homes); // (chosen before it lets go, so the draw does not depend on what the letting go leaves)
        s.put(undefined);
        (home.kids ??= []).push(s.node);
      }
    }
  }
  // a whole sub-body is lost
  if (chance(rng, m * 0.03)) {
    const all = any();
    if (all.length > 1) pick(rng, all).put(undefined);
  }
  return root;
}
