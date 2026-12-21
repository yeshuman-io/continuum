/**
 * Morphs: the other bodies one genome can grow (castes), and what a life or a
 * designing parent changes in a body (edits: a part grown, dropped, turned into
 * another organ, or made bigger or smaller). Pure body grammar, like grow.ts:
 * nothing here knows about the world. The rules that use them (which caste a
 * young becomes, when a being grafts, how a parent designs its young) are in
 * shape.ts.
 *
 *  - A caste is a small change to the main body, not a body of its own: every
 *    part grown bigger or smaller (`size`), up to three organs grown as other
 *    organs (`swap`: its tails as legs, its stores as lobes), every chain and
 *    ring one or more longer or shorter (`more`), and at most one small
 *    sub-body added to the core (`add`). So the castes of a lineage stay one
 *    people: the same plan, the same hue, song and display, in a few builds.
 *  - Each body, the main one included, carries the genes that decide how often
 *    a young grows it (`Cue`): its odds, and how those odds move when its parent
 *    is well fed or hungry, when it is born on land or in the water, and when it
 *    stays bonded to its parent in a raft. `mix` steers a young toward the
 *    bodies its kin around it lack.
 *  - An edit changes a body program, through the same guard (`sanitizeBody`)
 *    as everything else, so the limits on parts and nodes always hold.
 */
import {
  leadOf, mutateBody, nodesOf, ORGAN_ROLES, partsOf, sanitizeBody, SHAPES,
  roleWord, type BaseRole, type BodyNode, type PartNode, type Role, type Shape, type Vec3,
} from './grow';
import { chance, gauss, pick, type Rng, uniform } from './rng';
import { isGrantRole } from './kinds';

/** Bodies a genome can grow besides its main one: 2 to 4 in all. */
export const MAX_CASTES = 3;
/** Organs a caste may grow as others. */
export const MAX_SWAPS = 3;
/** Nodes in the sub-body a caste adds to the core. */
export const MAX_ADD_NODES = 6;
/** How much bigger or smaller than the main body a caste grows. */
export const CASTE_SIZE: [number, number] = [0.6, 1.6];
/** How many segments (or spokes) longer or shorter a caste's chains and rings are. */
export const MAX_MORE = 3;
/** Edits a design may make at once. */
export const MAX_EDITS = 3;
/** Grafts remembered in one genome (the dial `shapeRules.grafts` says how many a life may make). */
export const MAX_GRAFTS = 8;

/**
 * The dials the genome's own code needs (set by `setShapeRules` in shape.ts):
 * whether castes can arise by mutation at all, and how often.
 */
export const morphDials = { castes: 1, gain: 0.02 };

/** How often a young grows a body, and what moves that. */
export interface Cue {
  /** 0..1: its odds against the others. */
  odds: number;
  /** -1..1: more (+) when the parent is well fed, more (-) when it is hungry. */
  fed: number;
  /** -1..1: more (+) when the young is born on land, more (-) in the water. */
  land: number;
  /** -1..1: more (+) when the young stays bonded to its parent in a raft, more (-) when it drifts free. */
  held: number;
}

/** One of the other bodies a genome can grow. */
export interface Caste extends Cue {
  /** Every part this much bigger or smaller. */
  size: number;
  /** Organs grown as other organs: every part of the first role grows as the second. */
  swap: [Role, Role][];
  /** Added to the count of every chain and ring. */
  more: number;
  /** A small sub-body grown on the core. */
  add?: BodyNode;
}

/** A genome's castes: its main body's odds, the other bodies, and how far it balances them among kin. */
export interface Castes {
  /** 0..1: how hard a young is steered toward the bodies its kin nearby lack. */
  mix: number;
  base: Cue;
  of: Caste[];
}

/**
 * A change to a body program:
 *  - grow: a part (or a mirrored pair of parts) on the core, of this organ, shape and size, grown this way;
 *  - drop: the largest sub-body that is all of this organ (a tail, a pair of legs) goes;
 *  - swap: the first part of one organ grows as another;
 *  - scale: every part of this organ grows this much bigger or smaller.
 */
export type Edit =
  | { op: 'grow'; role: Role; shape: Shape; size: number; pair: boolean; dir: Vec3 }
  | { op: 'drop'; role: Role }
  | { op: 'swap'; from: Role; to: Role }
  | { op: 'scale'; role: Role; by: number };

/** What a life added to or took from its body: an edit, why, when, and for an organ taken from the dead, whose it was. */
export type GraftKind = 'grow' | 'take' | 'drop';
export type Graft = Edit & { kind: GraftKind; why: string; tick: number; donor?: number; hue?: number };

// ---------------------------------------------------------------- helpers

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const num = (x: unknown, fallback: number) => (Number.isFinite(Number(x)) ? Number(x) : fallback);
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object';
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const isOrgan = (r: unknown): r is Role => ORGAN_ROLES.includes(r as BaseRole);
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0];
};
export const cleanWhy = (s: unknown, max = 120) => String(s ?? '').replace(/[\u0000-\u001f<>“”"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// ---------------------------------------------------------------- growing a caste

/** Every part node of a program, the core first. */
function partsIn(n: BodyNode, out: PartNode[] = []): PartNode[] {
  if (n.op === 'part') {
    out.push(n);
    n.kids?.forEach((k) => partsIn(k, out));
  } else partsIn(n.of, out);
  return out;
}

/** The body a caste grows: the main body, changed as the caste says, and cleaned. */
export function castBody(body: PartNode, c: Caste): PartNode {
  const out = clone(body);
  const walk = (n: BodyNode) => {
    if (n.op === 'part') {
      n.size *= c.size;
      if (n.role !== 'core') { const s = c.swap.find(([from]) => from === n.role); if (s) n.role = s[1]; }
      n.kids?.forEach(walk);
      return;
    }
    if (n.op === 'repeat' || n.op === 'ring') n.n += c.more;
    walk(n.of);
  };
  walk(out);
  if (c.add) (out.kids ??= []).push(clone(c.add));
  return sanitizeBody(out);
}

// ---------------------------------------------------------------- edits

/** The largest sub-body hanging anywhere that is all of one organ, and the list it hangs in. */
function largestOf(root: PartNode, role: Role): { at: BodyNode[]; i: number } | undefined {
  let best: { at: BodyNode[]; i: number; n: number } | undefined;
  for (const p of partsIn(root)) {
    p.kids?.forEach((k, i) => {
      if (!partsIn(k).every((q) => q.role === role)) return;
      const n = partsOf(k);
      if (!best || n > best.n) best = { at: p.kids!, i, n };
    });
  }
  return best;
}

/** A body with these edits made, in order, and cleaned. An edit that finds nothing to change is passed over. */
export function editBody(body: PartNode, edits: readonly Edit[]): PartNode {
  const out = clone(body);
  for (const e of edits) {
    switch (e.op) {
      case 'grow': {
        const part: PartNode = { op: 'part', shape: e.shape, role: e.role, size: e.size, dir: [...e.dir] };
        (out.kids ??= []).push(e.pair ? { op: 'mirror', of: part } : part);
        break;
      }
      case 'drop': {
        const at = largestOf(out, e.role);
        if (at) at.at.splice(at.i, 1);
        break;
      }
      case 'swap': {
        const p = partsIn(out).find((q) => q.role === e.from && q.role !== 'core');
        if (p) p.role = e.to;
        break;
      }
      case 'scale':
        for (const p of partsIn(out)) if (p.role === e.role) p.size *= e.by;
        break;
    }
  }
  return sanitizeBody(out);
}

/** The organ an edit is about (for a swap, the one it grows). */
export const editRole = (e: Edit): Role => (e.op === 'swap' ? e.to : e.role);

/** Does this body have something an edit of this kind could act on? */
export const hasOrgan = (body: PartNode, role: Role) => partsIn(body).some((p) => p.role === role);

// ---------------------------------------------------------------- the guard

/** An edit from any source, clamped; undefined if it makes no sense. */
export function sanitizeEdit(x: unknown): Edit | undefined {
  if (!isObject(x)) return undefined;
  switch (x.op) {
    case 'grow': {
      if (!isOrgan(x.role)) return undefined;
      const d = Array.isArray(x.dir) ? x.dir : [0, 1, 0];
      return {
        op: 'grow', role: x.role, shape: SHAPES.includes(x.shape as Shape) ? (x.shape as Shape) : 'sphere',
        size: clamp(num(x.size, 0.4), 0.15, 1.2), pair: x.pair === true, dir: unit([num(d[0], 0), num(d[1], 1), num(d[2], 0)]),
      };
    }
    case 'drop': return isOrgan(x.role) ? { op: 'drop', role: x.role } : undefined;
    case 'swap': return isOrgan(x.from) && isOrgan(x.to) && x.from !== x.to ? { op: 'swap', from: x.from, to: x.to } : undefined;
    case 'scale': return isOrgan(x.role) ? { op: 'scale', role: x.role, by: clamp(num(x.by, 1), 0.6, 1.5) } : undefined;
    default: return undefined;
  }
}

/** Up to `MAX_EDITS` edits from any source, the senseless left out. */
export function sanitizeEdits(xs: unknown): Edit[] {
  if (!Array.isArray(xs)) return [];
  const out: Edit[] = [];
  for (const x of xs) {
    const e = sanitizeEdit(x);
    if (e) out.push(e);
    if (out.length >= MAX_EDITS) break;
  }
  return out;
}

const cue = (x: unknown, odds: number): Cue => {
  const o = isObject(x) ? x : {};
  return { odds: clamp(num(o.odds, odds), 0, 1), fed: clamp(num(o.fed, 0), -1, 1), land: clamp(num(o.land, 0), -1, 1), held: clamp(num(o.held, 0), -1, 1) };
};

/** A small sub-body for a caste to add, cleaned; undefined if it is too big or not a body at all. */
function sanitizeAdd(x: unknown): BodyNode | undefined {
  if (!isObject(x)) return undefined;
  const kid = sanitizeBody({ op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0], kids: [x] }).kids?.[0];
  return kid && nodesOf(kid) <= MAX_ADD_NODES ? kid : undefined;
}

/** A caste from any source, clamped. */
export function sanitizeCaste(x: unknown): Caste {
  const o = isObject(x) ? x : {};
  const swap: [Role, Role][] = [];
  if (Array.isArray(o.swap)) {
    for (const s of o.swap) {
      if (!Array.isArray(s) || !isOrgan(s[0]) || !isOrgan(s[1]) || s[0] === s[1] || swap.some(([f]) => f === s[0])) continue;
      swap.push([s[0], s[1]]);
      if (swap.length >= MAX_SWAPS) break;
    }
  }
  const c: Caste = { ...cue(o, 0.2), size: clamp(num(o.size, 1), CASTE_SIZE[0], CASTE_SIZE[1]), swap, more: clamp(Math.round(num(o.more, 0)), -MAX_MORE, MAX_MORE) };
  const add = sanitizeAdd(o.add);
  if (add) c.add = add;
  return c;
}

/** A genome's castes from any source, clamped; undefined for a genome of one body. */
export function sanitizeCastes(x: unknown): Castes | undefined {
  if (!isObject(x) || !Array.isArray(x.of) || !x.of.length) return undefined;
  return { mix: clamp(num(x.mix, 0), 0, 1), base: cue(x.base, 1), of: x.of.slice(0, MAX_CASTES).map(sanitizeCaste) };
}

/** Which body a being grew, from any source: 0 (its main body) unless it names one of its castes. */
export const sanitizeCasteIndex = (i: unknown, castes: Castes | undefined) =>
  Number.isInteger(i) && (i as number) > 0 && castes && (i as number) <= castes.of.length ? (i as number) : 0;

/** A life's grafts from any source, clamped. */
export function sanitizeGrafts(xs: unknown): Graft[] | undefined {
  if (!Array.isArray(xs)) return undefined;
  const out: Graft[] = [];
  for (const x of xs.slice(0, MAX_GRAFTS)) {
    const e = sanitizeEdit(x);
    if (!e || !isObject(x)) continue;
    const kind: GraftKind = x.kind === 'take' || x.kind === 'drop' ? x.kind : e.op === 'drop' ? 'drop' : 'grow';
    const g: Graft = { ...e, kind, why: cleanWhy(x.why, 80), tick: Math.max(0, Math.round(num(x.tick, 0))) };
    if (Number.isInteger(x.donor) && (x.donor as number) > 0) g.donor = x.donor as number;
    if (Number.isFinite(x.hue)) g.hue = clamp(x.hue as number, 0, 1);
    out.push(g);
  }
  return out.length ? out : undefined;
}

// ---------------------------------------------------------------- choosing a body

/** What a parent knows when its young is born: how full it is (0..1), whether the young is born on land, whether it stays bonded, and its kin's bodies nearby (shares by body, if it looked). */
export interface CasteCues { fed: number; land: boolean; held: boolean; share?: number[] }

/** How much each body's odds weigh for a young born under these cues (index 0 is the main body). */
export function casteWeights(c: Castes, cues: CasteCues): number[] {
  const all: Cue[] = [c.base, ...c.of];
  const n = all.length;
  return all.map((k, i) => {
    let w = k.odds * Math.exp(2 * (k.fed * (2 * cues.fed - 1) + k.land * (cues.land ? 1 : -1) + k.held * (cues.held ? 1 : -1)));
    if (cues.share && c.mix > 0) w *= Math.exp(-3 * c.mix * (cues.share[i] - 1 / n));
    return w;
  });
}

/** Which body a young grows: one draw against the weights. */
export function chooseCaste(c: Castes, cues: CasteCues, rng: Rng): number {
  const w = casteWeights(c, cues);
  const total = w.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return 0;
  let x = rng() * total;
  for (let i = 0; i < w.length; i++) if ((x -= w[i]) < 0) return i;
  return w.length - 1;
}

// ---------------------------------------------------------------- mutation

/** A new caste, as a mutation makes one: a little bigger or smaller, now and then an organ grown as another, a chain longer or shorter, a part added. */
function randomCaste(rng: Rng, body: PartNode): Caste {
  const organs = [...new Set(partsIn(body).map((p) => p.role).filter((r) => r !== 'core'))];
  const c: Caste = { odds: uniform(rng, 0.05, 0.25), fed: gauss(rng) * 0.2, land: gauss(rng) * 0.2, held: gauss(rng) * 0.2, size: Math.exp(gauss(rng) * 0.15), swap: [], more: 0 };
  if (organs.length && rng() < 0.5) c.swap.push([pick(rng, organs), pick(rng, ORGAN_ROLES)]);
  if (rng() < 0.3) c.more = rng() < 0.5 ? -1 : 1;
  if (rng() < 0.3) c.add = { op: 'part', shape: pick(rng, SHAPES), role: pick(rng, ORGAN_ROLES), size: uniform(rng, 0.25, 0.6), dir: unit([gauss(rng), gauss(rng), gauss(rng)]) };
  return sanitizeCaste(c);
}

const jitterCue = (k: Cue, rng: Rng, m: number) => {
  const j = (x: number, s: number) => x + gauss(rng) * s * m * 2;
  k.odds = clamp(j(k.odds, 0.1), 0, 1);
  k.fed = clamp(j(k.fed, 0.12), -1, 1);
  k.land = clamp(j(k.land, 0.12), -1, 1);
  k.held = clamp(j(k.held, 0.12), -1, 1);
};

/**
 * Castes change as any gene does, in a copy: odds and cues drift, a caste grows a little
 * bigger or smaller, gains or loses an organ swap, a longer or shorter chain, a part. Now
 * and then a genome of one body gains a second (`morphDials.gain`, by the mutation rate),
 * a genome with castes gains another or loses one. With castes switched off nothing changes
 * and nothing arises (and no randomness is drawn).
 */
export function mutateCastes(castes: Castes | undefined, body: PartNode, rng: Rng, m: number): Castes | undefined {
  if (!morphDials.castes) return castes;
  if (!castes) {
    if (!chance(rng, m * morphDials.gain)) return undefined;
    return { mix: uniform(rng, 0, 0.3), base: { odds: 1, fed: 0, land: 0, held: 0 }, of: [randomCaste(rng, body)] };
  }
  const c = clone(castes);
  c.mix = clamp(c.mix + gauss(rng) * 0.1 * m * 2, 0, 1);
  jitterCue(c.base, rng, m);
  const organs = [...new Set(partsIn(body).map((p) => p.role).filter((r) => r !== 'core'))];
  for (const k of c.of) {
    jitterCue(k, rng, m);
    if (chance(rng, m)) k.size = clamp(k.size * Math.exp(gauss(rng) * 0.08), CASTE_SIZE[0], CASTE_SIZE[1]);
    if (chance(rng, m * 0.1)) {
      if (k.swap.length && rng() < 0.4) k.swap.splice(Math.floor(rng() * k.swap.length), 1);
      else if (organs.length) k.swap.push([pick(rng, organs), pick(rng, ORGAN_ROLES)]);
    }
    if (chance(rng, m * 0.15)) k.more = clamp(k.more + (rng() < 0.5 ? -1 : 1), -MAX_MORE, MAX_MORE);
    if (chance(rng, m * 0.1)) {
      if (k.add && rng() < 0.4) delete k.add;
      else if (!k.add) k.add = { op: 'part', shape: pick(rng, SHAPES), role: pick(rng, ORGAN_ROLES), size: uniform(rng, 0.25, 0.6), dir: unit([gauss(rng), gauss(rng), gauss(rng)]) };
    }
    if (k.add && chance(rng, m)) {
      const kids = mutateBody(sanitizeBody({ op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0], kids: [k.add] }), rng, m).kids ?? [];
      if (kids[0] && nodesOf(kids[0]) <= MAX_ADD_NODES) k.add = kids[0];
    }
  }
  if (c.of.length < MAX_CASTES && chance(rng, m * morphDials.gain)) c.of.push(randomCaste(rng, body));
  if (chance(rng, m * morphDials.gain * 0.5)) {
    if (c.of.length === 1) return undefined;
    c.of.splice(Math.floor(rng() * c.of.length), 1);
  }
  return sanitizeCastes(c);
}

// ---------------------------------------------------------------- in words

const MANY: Record<BaseRole, string> = {
  core: 'core', flagellum: 'tails', mouth: 'mouths', eye: 'eyes', photo: 'pads', armor: 'plates', store: 'stores', leg: 'legs',
  lantern: 'lanterns', ear: 'ears', voice: 'voices', grip: 'grips', float: 'floats', root: 'roots', lobe: 'lobes',
};
const ONE: Record<BaseRole, string> = {
  core: 'core', flagellum: 'tail', mouth: 'mouth', eye: 'eye', photo: 'pad', armor: 'plate', store: 'store', leg: 'leg',
  lantern: 'lantern', ear: 'ear', voice: 'voice', grip: 'grip', float: 'float', root: 'root', lobe: 'lobe',
};
// (a granted kind goes by its name: see kinds.ts)
const manyWord = (r: Role) => (isGrantRole(r) ? `${roleWord(r)}s` : MANY[r]);
const oneWord = (r: Role) => (isGrantRole(r) ? roleWord(r) : ONE[r]);
export const organWord = (r: Role, many = false) => (many ? manyWord(r) : oneWord(r));

/** A caste in plain words: "1.3 times the size, legs for tails, chains one longer, adds a pair of grips". */
export function describeCaste(c: Caste): string {
  const out: string[] = [];
  if (Math.abs(c.size - 1) > 0.05) out.push(c.size > 1 ? `${c.size.toFixed(1)} times the size` : `${c.size.toFixed(2)} of the size`);
  for (const [from, to] of c.swap) out.push(`${manyWord(to)} for ${manyWord(from)}`);
  if (c.more) out.push(`chains ${Math.abs(c.more)} ${c.more > 0 ? 'longer' : 'shorter'}`);
  if (c.add) {
    const lead = leadOf(c.add);
    out.push(`adds ${c.add.op === 'mirror' ? `a pair of ${manyWord(lead.role)}` : c.add.op === 'part' ? `a ${oneWord(lead.role)}` : `${c.add.op === 'ring' ? 'a ring of' : 'a chain of'} ${manyWord(lead.role)}`}`);
  }
  return out.join(', ') || 'the main body, near enough';
}

/** An edit in plain words: "grow a pair of legs", "drop a tail". */
export function describeEdit(e: Edit): string {
  switch (e.op) {
    case 'grow': return `grow ${e.pair ? `a pair of ${manyWord(e.role)}` : `a ${oneWord(e.role)}`}`;
    case 'drop': return `drop its ${manyWord(e.role)}`;
    case 'swap': return `grow a ${oneWord(e.to)} in place of a ${oneWord(e.from)}`;
    case 'scale': return `${e.by >= 1 ? 'bigger' : 'smaller'} ${manyWord(e.role)}`;
  }
}
