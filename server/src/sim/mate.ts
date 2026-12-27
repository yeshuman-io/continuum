/**
 * Mates and taste: the second way to have young.
 *
 * Division stays. A being that is ready to divide (grown, and over its split
 * threshold) looks for a partner instead with the chance its `mate` gene gives.
 * A partner is another ready being within a short reach of it that it finds
 * acceptable and that finds it acceptable in turn. If none turns up in time
 * (`mateRules.wait`, longer for a choosy being) it divides alone as before, so
 * sex never makes a lineage sterile; its only price is the time spent waiting.
 *
 *  - The young is built from both parents (`crossover()`): each behaviour gene
 *    from one or the other, the body program recombined part by part where the
 *    two bodies match, the colour blended the short way round the hue circle,
 *    the rest taken whole from one parent. Then it mutates as any young does.
 *    That is how two lines' inventions can meet in one body, and how a bad
 *    mutation can be left behind in the other half.
 *  - Each parent pays half of what dividing would have cost, and the young is
 *    born between them. Two beings that mate make one young where dividing
 *    would have made two, for the same energy: there is no cost in energy to
 *    sex, only the wait.
 *  - Kin (by colour) are the usual partners. Another colour appeals 60% as
 *    much and must still clear a floor, so a cross happens only when a
 *    stranger's display really suits; the hybrid larva starts with less.
 *  - Display and taste (`Display` in genome.ts): a pattern drawn on the body
 *    and how bold it is, a taste for a pattern and for boldness, and how
 *    choosy a being is. Ornament costs upkeep (genome.ts) and draws hunters
 *    (decide.ts); it pays only in mates. This is the seed of runaway taste.
 *
 * What is stored: nothing new in the tables. A being born of two notes its
 * second parent in its genome (`Birth`, not genes); who is waiting for a mate
 * lives in memory (`World.mates`) and starts empty after a restart.
 */
import { grantDials } from './kinds';
import {
  FAINT_ORNAMENT, hueDistance, KIN_DISTANCE, MAX_BODY_NODES, MAX_PARTS, nodesOf, partsOf, sanitize, sanitizeDisplay, sanitizeSong,
  type Behaviour, type BodyNode, type Display, type Genome, type PartNode,
} from './genome';
import type { Rng } from './rng';
import type { Being, ChronicleEntry, Lineage, World } from './world';

/** The dials. */
export const mateRules = {
  /** 1: beings may mate. 0: every young is a division, as before mates. */
  on: 1,
  /** How far apart two bodies may be, beyond touching, and still mate. */
  reach: 1.5,
  /** Ticks a being that is not choosy at all waits for a partner before it divides alone... */
  wait: 150,
  /** ...and a fully choosy one waits this many times as long again. */
  choosyWait: 2,
  /** The appeal a partner must have for the choosiest being (scaled by its `choosy`)... */
  bar: 0.85,
  /** ...and for anyone, however unchoosy. */
  floor: 0.4,
  /** A partner of another colour appeals this share as much. */
  stranger: 0.6,
  /** A hybrid larva starts with this share of the energy its parents paid for it. */
  hybridStart: 0.7,
  /** A hunter is drawn this much harder (at full boldness) toward prey whose display catches its eye. */
  lure: 1,
  /**
   * A being looking for a mate is drawn to its kin this much more (on top of its `flock` gene), and swims
   * to the one in sight it likes best. Off: in the runs, worlds whose lookers went after partners mated less,
   * and kept fewer rafts, than worlds whose lookers took whoever came within reach (see MATES.md).
   */
  court: 0,
};
export type MateRules = typeof mateRules;
const defaults: MateRules = { ...mateRules };
export function setMateRules(patch: Partial<MateRules>): void {
  Object.assign(mateRules, patch);
}
export function resetMateRules(): void {
  Object.assign(mateRules, defaults);
}

// ---------------------------------------------------------------- taste

/** How well a partner's display suits a chooser's taste, 0..1. */
export function appeal(chooser: Display, partner: Display): number {
  let off = 0;
  for (let i = 0; i < 4; i++) off += Math.abs(partner.pattern[i] - chooser.taste[i]);
  const fit = 1 - off / 4;
  // a pattern is seen only as well as it is shown: a dull one reads as neither here nor there
  const shown = 0.5 + (fit - 0.5) * (0.35 + 0.65 * partner.ornament);
  return 0.6 * shown + 0.4 * (1 - Math.abs(partner.ornament - chooser.bold));
}

/** The appeal a partner must have for this chooser to take it. */
export const barOf = (d: Display) => Math.max(mateRules.floor, d.choosy * mateRules.bar);

/** How long a being ready to divide waits for a partner, by how choosy it is. */
export const waitOf = (d: Display) => Math.round(mateRules.wait * (1 + mateRules.choosyWait * d.choosy));

const displayOf = (g: Genome): Display => g.display ?? sanitizeDisplay(undefined, g.hue);
/** How hard a being's display catches the eye, for a hunter (see decide.ts): 0 for a faint one (`FAINT_ORNAMENT`), `lure` for the boldest. */
export function boldOf(g: Genome): number {
  const ornament = g.display ? g.display.ornament : 0;
  return ornament > FAINT_ORNAMENT ? ((ornament - FAINT_ORNAMENT) / (1 - FAINT_ORNAMENT)) * mateRules.lure : 0;
}

// ---------------------------------------------------------------- crossover

/** The hue part of the way from `a` to `b` (half by default), the short way round the circle. */
export function blendHue(a: number, b: number, k = 0.5): number {
  const d = ((((b - a) % 1) + 1.5) % 1) - 0.5;
  const h = a + d * k;
  return h - Math.floor(h);
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** What a sub-body is, for matching it with one in the other parent: its operator and the organ it starts with. */
const kindOf = (n: BodyNode): string => {
  let lead = n;
  while (lead.op !== 'part') lead = lead.of;
  return `${n.op}:${lead.role}`;
};

/**
 * Two bodies recombined where they match. Two parts of the same organ give a part
 * with one parent's shape and size and the kids of both, matched up by kind (a tail
 * with a tail, a pair of legs with a pair of legs) and recombined in turn; a sub-body
 * one parent has and the other has not comes along half the time. Where they do not
 * match, one parent's whole sub-body is taken.
 */
function crossNode(x: BodyNode, y: BodyNode, rng: Rng): BodyNode {
  if (x.op !== y.op || kindOf(x) !== kindOf(y)) return clone(rng() < 0.5 ? x : y);
  switch (x.op) {
    case 'part': {
      const o = y as PartNode;
      const top = rng() < 0.5 ? x : o;
      const kids = crossKids(x.kids ?? [], o.kids ?? [], rng);
      const out: PartNode = { op: 'part', shape: top.shape, role: top.role, size: top.size, dir: [...top.dir] };
      if (kids.length) out.kids = kids;
      if (top.sides) out.sides = top.sides;
      return out;
    }
    case 'repeat': {
      const o = y as typeof x, top = rng() < 0.5 ? x : o;
      return { op: 'repeat', n: top.n, taper: top.taper, bend: top.bend, twist: top.twist, of: crossNode(x.of, o.of, rng) as PartNode };
    }
    case 'mirror': return { op: 'mirror', of: crossNode(x.of, (y as typeof x).of, rng) };
    case 'ring': {
      const o = y as typeof x, top = rng() < 0.5 ? x : o;
      return { op: 'ring', n: top.n, axis: top.axis, of: crossNode(x.of, o.of, rng) };
    }
  }
}

function crossKids(xs: BodyNode[], ys: BodyNode[], rng: Rng): BodyNode[] {
  const out: BodyNode[] = [];
  const used = new Set<number>();
  for (const x of xs) {
    const k = kindOf(x);
    const j = ys.findIndex((y, i) => !used.has(i) && kindOf(y) === k);
    if (j >= 0) { used.add(j); out.push(crossNode(x, ys[j], rng)); }
    else if (rng() < 0.5) out.push(clone(x));
  }
  ys.forEach((y, i) => { if (!used.has(i) && rng() < 0.5) out.push(clone(y)); });
  return out;
}

/** The body of a young of two: recombined, and never over the budget (if three tries come out too big, one parent's body whole). */
export function crossBody(a: PartNode, b: PartNode, rng: Rng): PartNode {
  for (let tries = 0; tries < 3; tries++) {
    const body = crossNode(a, b, rng) as PartNode;
    if (nodesOf(body) <= MAX_BODY_NODES && partsOf(body) <= MAX_PARTS) return body;
  }
  return clone(rng() < 0.5 ? a : b);
}

/**
 * The genome of a young of two, before it mutates. Each behaviour gene comes from
 * one parent or the other, whole (a blend would pull every gene to the middle and
 * wash out the very differences selection works on). The body is recombined (see
 * `crossBody`), the hue blended half way the short way round. Things that only work
 * together come whole from one parent: the way it builds, its raft, its plan, how
 * fast it grows; the pattern; the taste (pattern liked, boldness liked, choosiness).
 */
export function crossover(a: Genome, b: Genome, rng: Rng): Genome {
  const from = () => (rng() < 0.5 ? a : b);
  const g: Genome = clone(from());
  for (const k of Object.keys(g.behaviour) as (keyof Behaviour)[]) {
    if (k === 'petition' && !grantDials.on) continue; // (with petitions off the cross draws as it always did)
    g.behaviour[k] = from().behaviour[k];
  }
  g.hue = blendHue(a.hue, b.hue);
  g.body = crossBody(a.body, b.body, rng);
  g.mutationRate = from().mutationRate;
  g.lifespan = from().lifespan;
  g.growth = from().growth;
  g.style = clone(from().style);
  g.raft = clone(from().raft);
  const planned = from().recipe;
  if (planned) g.recipe = clone(planned);
  else delete g.recipe;
  const shows = displayOf(from()), ornate = displayOf(from()), likes = displayOf(from());
  g.display = { pattern: [...shows.pattern], ornament: ornate.ornament, taste: [...likes.taste], bold: likes.bold, choosy: likes.choosy };
  // a song is one thing, sung and trusted as a whole: from one parent (see voices.ts)
  const sings = from();
  g.song = clone(sings.song ?? sanitizeSong(undefined, sings.hue));
  // its other bodies and the rule between them work together: from one parent (see shape.ts)
  const casts = from().castes;
  if (casts) g.castes = clone(casts);
  else delete g.castes;
  // the hide from one parent, its colouring from one or the other
  const wears = from().skin, coloured = from().skin;
  if (wears && coloured) g.skin = { ...wears, tone: coloured.tone, warm: coloured.warm, rich: coloured.rich, figure: coloured.figure };
  delete g.birth;
  delete g.caste;
  delete g.grafts;
  return sanitize(g);
}

// ---------------------------------------------------------------- courtship

/** A being ready to divide, and whether it is looking for a mate (rolled once, when it became ready). */
export interface Seek { until: number; seen: number; seek: boolean }
/** Counters for measuring what mating does. Not saved. */
export interface MateTally {
  /** Young born of two, born by dividing, and born of two colours. */
  mated: number;
  divided: number;
  hybrids: number;
  /** Choosers that took a better-matching partner over a nearer acceptable one. */
  passedOver: number;
  /** Beings that looked for a mate, found none in time, and divided alone. */
  waitedOut: number;
}
export interface MateMemory { seeking: Map<number, Seek>; tally: MateTally }
export const matesOf = (world: World): MateMemory =>
  (world.mates ??= { seeking: new Map(), tally: { mated: 0, divided: 0, hybrids: 0, passedOver: 0, waitedOut: 0 } });

/** How much harder its kin draw a being right now: `mateRules.court` while it is looking for a mate, otherwise 0. */
export function courting(world: World, id: number): number {
  if (!mateRules.court) return 0;
  const s = world.mates?.seeking.get(id);
  return s?.seek ? mateRules.court : 0;
}

/**
 * For a being looking for a mate: of its kin in sight that are looking too, the one whose
 * display it likes best, if any clears its bar. It swims to it (see decide.ts), so a choosy
 * being can pass over the nearest for a better match further off.
 */
export function courtTarget<S extends { id: number; kin: boolean }>(world: World, me: Genome, seen: S[]): S | undefined {
  const mem = world.mates;
  if (!mem) return undefined;
  const mine = displayOf(me);
  let best: S | undefined, bestScore = barOf(mine);
  for (const o of seen) {
    if (!o.kin || !mem.seeking.get(o.id)?.seek) continue;
    const score = appeal(mine, displayOf(world.lineage.get(o.id)!.genome));
    if (score >= bestScore) { best = o; bestScore = score; }
  }
  return best;
}

/** Done with waiting: it has had its young (or died). */
export function forgetSeeking(world: World, id: number) {
  world.mates?.seeking.delete(id);
}

/** What becomes of a ready being this tick: it divides alone, or it has a young with a partner. Waiting beings get neither. */
export type Birthing<T> = { alone: T } | { pair: [T, T]; hybrid: boolean; passed?: number };

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;
type Once = (key: string) => boolean;

const CELL = 8;
/** The largest a body's sphere gets (see physics in genome.ts): how far around a chooser to look for one that could be touching it. */
const MAX_RADIUS = 3.1;

/**
 * Who pairs with whom this tick, among the beings ready to divide (in the order the
 * birth lottery shuffled them). Each one looking for a mate takes, of the acceptable
 * ready beings in reach that also accept it, the one that suits its taste best.
 * The rest divide alone, except those still waiting for a partner.
 */
export function pairUp<T extends { parent: Being; lin: Lineage }>(
  world: World, ready: T[], radius: (id: number) => number, rng: Rng,
  kinOf: (a: number, b: number) => boolean = (a, b) => hueDistance(world.lineage.get(a)!.genome.hue, world.lineage.get(b)!.genome.hue) < KIN_DISTANCE,
): Birthing<T>[] {
  const mem = matesOf(world);
  const tick = world.meta.tick;
  for (const [id, s] of mem.seeking) if (s.seen < tick - 1) mem.seeking.delete(id); // it stopped being ready, or died
  if (!mateRules.on) {
    mem.seeking.clear();
    return ready.map((r) => ({ alone: r }));
  }
  const seekers: T[] = [];
  for (const r of ready) {
    const id = r.parent.id;
    let s = mem.seeking.get(id);
    if (!s) {
      const g = r.lin.genome, want = g.behaviour.mate;
      s = { until: tick + waitOf(displayOf(g)), seen: tick, seek: want > 0 && rng() < want };
      mem.seeking.set(id, s);
    }
    s.seen = tick;
    // one that has waited long enough gives up and divides alone (and, if the world is too full for its young, stops looking)
    if (s.seek && tick >= s.until) {
      s.seek = false;
      mem.tally.waitedOut++;
    }
    if (s.seek) seekers.push(r);
  }
  if (!seekers.length) return ready.map((r) => ({ alone: r }));

  // the ready, by where they are (there are few of them: a coarse grid is plenty)
  const cells = new Map<number, T[]>();
  const key = (cx: number, cz: number) => (cx + 512) * 1024 + (cz + 512);
  for (const r of ready) {
    const k = key(Math.floor(r.parent.x / CELL), Math.floor(r.parent.z / CELL));
    let c = cells.get(k);
    if (!c) cells.set(k, (c = []));
    c.push(r);
  }
  const taken = new Map<number, { a: T; b: T; hybrid: boolean; passed?: number }>();
  for (const s of seekers) {
    const me = s.parent;
    if (taken.has(me.id)) continue;
    const g = s.lin.genome, mine = displayOf(g), bar = barOf(mine), rs = radius(me.id);
    const far = rs + mateRules.reach + MAX_RADIUS;
    let best: T | undefined, bestScore = -1, nearest: T | undefined, nearestD = Infinity;
    for (let cx = Math.floor((me.x - far) / CELL); cx <= Math.floor((me.x + far) / CELL); cx++) {
      for (let cz = Math.floor((me.z - far) / CELL); cz <= Math.floor((me.z + far) / CELL); cz++) {
        for (const c of cells.get(key(cx, cz)) ?? []) {
          const o = c.parent;
          if (o.id === me.id || taken.has(o.id)) continue;
          const d = Math.hypot(o.x - me.x, o.y - me.y, o.z - me.z);
          if (d > rs + radius(o.id) + mateRules.reach) continue;
          const og = c.lin.genome, theirs = displayOf(og);
          // (kin by colour, or by song for one that trusts songs: each judges for itself, see song.ts)
          const kin = kinOf(me.id, o.id), theyKin = kinOf(o.id, me.id);
          const score = appeal(mine, theirs) * (kin ? 1 : mateRules.stranger);
          // I must like it, and it must like me
          if (score < bar || appeal(theirs, mine) * (theyKin ? 1 : mateRules.stranger) < barOf(theirs)) continue;
          if (score > bestScore) { best = c; bestScore = score; }
          if (d < nearestD) { nearest = c; nearestD = d; }
        }
      }
    }
    if (!best) continue;
    // (`passed`: the nearer partner it passed over for a better match)
    const pair = { a: s, b: best, hybrid: hueDistance(g.hue, best.lin.genome.hue) >= KIN_DISTANCE, passed: best !== nearest ? nearest!.parent.id : undefined };
    taken.set(me.id, pair);
    taken.set(best.parent.id, pair);
  }

  const out: Birthing<T>[] = [];
  const done = new Set<number>();
  for (const r of ready) {
    const id = r.parent.id;
    if (done.has(id)) continue;
    const pair = taken.get(id);
    if (pair) {
      out.push({ pair: [pair.a, pair.b], hybrid: pair.hybrid, passed: pair.passed });
      done.add(pair.a.parent.id);
      done.add(pair.b.parent.id);
      continue;
    }
    if (mem.seeking.get(id)!.seek) continue; // still waiting for a partner
    out.push({ alone: r });
  }
  return out;
}

/** Two have had their young: count it, and they are done waiting. */
export function wed<T extends { parent: Being; lin: Lineage }>(world: World, what: { pair: [T, T]; hybrid: boolean; passed?: number }, say: Say, once: Once) {
  const mem = matesOf(world), [a, b] = what.pair;
  mem.seeking.delete(a.parent.id);
  mem.seeking.delete(b.parent.id);
  mem.tally.mated++;
  if (what.hybrid) mem.tally.hybrids++;
  if (what.passed === undefined) return;
  mem.tally.passedOver++;
  if (displayOf(a.lin.genome).choosy >= 0.5 && once('first-choosy')) {
    say('mate', `#${a.parent.id} (generation ${a.lin.generation}) passed over #${what.passed}, the nearer, for #${b.parent.id}, whose marks it liked better. Taste has begun to choose.`, a.parent.id);
  }
}

/** The young of two: half of what each would have given dividing alone, born between them; a hybrid starts weaker. */
export function shareOf(a: Being, b: Being, larvaCapacity: number, hybrid: boolean): { energy: number; each: number } {
  // a newborn takes what a larva can hold, no more (as in division): 45% of what an average parent holds,
  // a ninth as much again lost in the making, the cost split between the two
  const energy = Math.min(((a.energy + b.energy) / 2) * 0.45, larvaCapacity);
  return { energy: energy * (hybrid ? mateRules.hybridStart : 1), each: energy / 0.9 / 2 };
}

/** The note a young of two carries: who its second parent was, and how long ago its line was crossed between colours. */
export function birthOf(a: Genome, b: Genome, other: number, hybrid: boolean): Genome['birth'] {
  if (hybrid) return { of: other, cross: 0 };
  const ca = a.birth?.cross, cb = b.birth?.cross;
  const cross = ca === undefined ? cb : cb === undefined ? ca : Math.min(ca, cb);
  return cross === undefined ? { of: other } : { of: other, cross: cross + 1 };
}

// ---------------------------------------------------------------- chronicle

const LINE_MARKS = [5, 10, 25, 50, 100];

/** A young was born: the first of two parents, the first cross between colours, and how long hybrid lines last. */
export function noticeBirth(lin: Lineage, other: number | undefined, hybrid: boolean, say: Say, once: Once) {
  const who = `#${lin.beingId} (generation ${lin.generation})`;
  if (other !== undefined) {
    if (once('first-mating')) say('mate', `${who} was born of two parents, #${lin.parentId} and #${other}: the first young that is not a copy of one parent, but something of each.`, lin.beingId);
    if (hybrid && once('first-cross')) {
      say('mate', `A cross between two colours: #${lin.parentId} and #${other}, of lineages that do not count each other as kin, had ${who}. Its colour is neither parent's.`, lin.beingId);
    }
  }
  const cross = lin.genome.birth?.cross;
  if (cross !== undefined && LINE_MARKS.includes(cross) && once(`hybrid-line-${cross}`)) {
    say('mate', `A hybrid line has lasted ${cross} generations: ${who} descends from a cross between two colours ${cross} generations back.`, lin.beingId);
  }
}

/** Lineages (by colour) at least this big are looked at for how bold they have grown. */
const BOLD_KIN = 8;
const BOLD_MARKS = [0.5, 0.75];

/** Now and then: has a lineage's ornament grown bold, though it costs and draws hunters? */
export function noticeDisplays(world: World, say: Say, once: Once) {
  if (world.meta.tick % 600 !== 0 || !mateRules.on) return;
  const kin = new Map<number, { n: number; bold: number; id: number }>();
  for (const lin of world.lineage.values()) {
    const k = Math.floor(lin.genome.hue / KIN_DISTANCE);
    const c = kin.get(k) ?? { n: 0, bold: 0, id: lin.beingId };
    c.n++;
    c.bold += lin.genome.display?.ornament ?? 0;
    kin.set(k, c);
  }
  for (const c of kin.values()) {
    if (c.n < BOLD_KIN) continue;
    const mean = c.bold / c.n;
    for (const mark of BOLD_MARKS) {
      if (mean >= mark && once(`bold-${mark}`)) {
        say('mate', mark === BOLD_MARKS[0]
          ? `A lineage has grown bold: its ${c.n} members wear their marks at ${Math.round(mean * 100)}% of full strength, though it costs them and draws hunters. Their mates like it.`
          : `A lineage's marks are bolder still: ${c.n} beings at ${Math.round(mean * 100)}% of full strength. Beauty that survival never paid for.`, c.id);
      }
    }
  }
}

// ---------------------------------------------------------------- in words

/** The marks a pattern has, strongest first: the ones that stand out (each number over a half). */
function marks(p: Display['pattern']): string[] {
  const out: [number, string][] = [];
  if (p[0] > 0.5) out.push([p[0], 'banded']);
  if (p[1] > 0.5) out.push([p[1], 'spotted']);
  if (p[2] > 0.5) out.push([p[2], 'dark-backed']);
  return out.sort((a, b) => b[0] - a[0]).map(([, w]) => w);
}
const boldWord = (x: number) => (x < 0.2 ? 'faint' : x < 0.4 ? 'quiet' : x < 0.6 ? 'clear' : x < 0.8 ? 'bold' : 'blazing');
const and = (ws: string[]) => (ws.length < 2 ? ws.join('') : `${ws.slice(0, -1).join(', ')} and ${ws[ws.length - 1]}`);

/** A display in plain words: "banded and spotted, pale marks, worn boldly". */
export function describeDisplay(d: Display): string {
  const m = marks(d.pattern);
  const tone = d.pattern[3] > 0.5 ? 'pale marks' : 'dark marks';
  return `${m.length ? and(m) : 'plain'}, ${tone}, ${boldWord(d.ornament)}`;
}

/** A taste in plain words: "likes bold banded partners; choosy". */
export function describeTaste(d: Display): string {
  const m = marks(d.taste);
  const choosy = d.choosy < 0.2 ? 'takes almost anyone' : d.choosy < 0.5 ? 'a little choosy' : d.choosy < 0.8 ? 'choosy' : 'very choosy';
  return `likes ${boldWord(d.bold)} ${m.length ? and(m) : 'plain'} partners; ${choosy}`;
}

/** How far back (ticks) the census looks when it counts young born of two against young that divided: five minutes. */
export const MATE_WINDOW = 3000;
