/**
 * Self-shaping: a lineage begins to take a hand in its own bodies. Three powers,
 * each paid for in energy, none of them scripted. The body grammar they use is
 * in morph.ts; this file is the rules that decide when they are used.
 *
 *  - Castes: one genome, several bodies. A genome may carry up to three other
 *    bodies besides its main one, each a small change to it (bigger or smaller,
 *    some organs grown as others, chains longer or shorter, a part added: see
 *    `Caste`), all sharing its hue, song and display. Which body a young grows
 *    is decided at its birth by heritable cues: how well fed its parent is,
 *    whether it is born on land or in the water, whether it stays bonded in a
 *    raft, and (with the `mix` gene) which bodies its kin nearby lack. Castes
 *    arise by mutation (rarely) and by design, and are kept only if the rules
 *    of the world make several bodies pay better than one.
 *  - Breed by design. Now and then a parent with a lobe designs its young
 *    instead of copying itself: its mind picks a change toward what its own
 *    life lacked (hunted: armour; hungry on land: legs; its kin building:
 *    grips, for a mason caste; nothing lacking: more mind). A parent with a
 *    lobe big enough for language may put the question to a language model
 *    outside the tick (the `brood` table and the `breed` reducer), which
 *    proposes edits of the same kinds. Either way the young passes `sanitize()`
 *    like any genome and pays the same costs, and it is marked: `birth.designed`
 *    says who designed it, with which mind, and why. How often minds steer is a
 *    dial (`design`): the share of all births that are designed, about one in a
 *    hundred by default.
 *  - Grafts. A grown being may change its own body in its life: grow a part for
 *    a purpose, drop one that does it no good, or take an organ from a fresh
 *    carcass. Each costs energy, a grafted part costs a little more to keep than
 *    its flesh (`graftUpkeep`), a life holds at most `grafts` of them, and the
 *    young inherit the genome, not the grafts. How readily a being grafts is a
 *    gene (`graft`): a lineage at 0 never does (purists).
 *
 * What is stored: castes, the body a being grew, its grafts and how it was
 * designed are all in the genome's JSON (no new column); a grafted being's
 * genome row is written again. Designs put to a language model wait in the
 * `brood` table (new, added, never changed). Carcasses, the lives designers
 * remember and the counts live in memory (`World.shape`) and start empty after
 * a restart.
 */
import {
  ADULT, CognitionTier, express, GROW_COST, hueDistance, KIN_DISTANCE, layout, sanitize, stripNotes,
  type Designed, type Genome, type Phenotype, type Role, type Shape,
} from './genome';
import { lobeOf, mindDials, mindOf } from './mind';
import {
  chooseCaste, cleanWhy, describeCaste, describeEdit, editBody, editRole, hasOrgan, MAX_CASTES, morphDials, organWord, sanitizeEdits,
  type Caste, type Castes, type CasteCues, type Edit, type Graft, type GraftKind,
} from './morph';
import { describeBody, partsOf, MAX_BODY_NODES, MAX_PARTS } from './grow';
import type { Rng } from './rng';
import type { Being, ChronicleEntry, Lineage, World } from './world';

/** The dials. With `on` 0: every young grows its main body, nobody designs, nobody grafts, and no caste arises. */
export const shapeRules = {
  on: 1,
  /** 1: castes are grown and can arise by mutation. 0: every young grows the main body. */
  castes: 1,
  /** How often a genome gains (or loses) a caste by mutation, per unit of its mutation rate. */
  gain: 0.02,
  /** How far a parent looks for its kin's bodies when its young is steered toward the bodies they lack. */
  mixRange: 12,
  /** The share of all births that are designed rather than copied, when there are parents able to design. */
  design: 0.01,
  /** The lobe a parent needs to design its young (0.05 is the first rung of the ladder). */
  designLobe: 0.05,
  /** What designing costs the parent, in energy, on top of the young. */
  designCost: 4,
  /** 1: a parent with a lobe big enough for language may put its design to a language model. */
  ask: 1,
  /** Ticks a parent that asked waits for the answer before its own rules' design goes in. */
  wait: 150,
  /** The most grafts one life may make (0: nobody grafts). */
  grafts: 3,
  /** Ticks between one being's looks at its own body. */
  graftEvery: 100,
  /** What any graft costs, in energy... */
  graftFee: 2,
  /** ...and per unit of flesh grown, as a share of what growing it from a larva costs (`GROW_COST`). An organ taken from the dead costs only the fee. */
  graftCost: 1,
  /** A being grafts only while it would keep this share of what it can hold after paying. */
  graftAt: 0.4,
  /** Ticks a carcass's organs can be taken. */
  carcass: 300,
};
export type ShapeRules = typeof shapeRules;
const defaults: ShapeRules = { ...shapeRules };
export function setShapeRules(patch: Partial<ShapeRules>): void {
  Object.assign(shapeRules, patch);
  morphDials.castes = shapeRules.on && shapeRules.castes ? 1 : 0;
  morphDials.gain = shapeRules.gain;
}
export function resetShapeRules(): void {
  setShapeRules(defaults);
}

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;
type Once = (key: string) => boolean;

// ---------------------------------------------------------------- memory

/** Counters for measuring what shaping does. Not saved. */
export interface ShapeTally {
  /** Young of genomes with castes, by the body they grew (0 the main one). */
  bodies: number[];
  /** Designed young, by which mind, as castes, and by why. */
  designed: number; byRules: number; byModel: number; castes: number;
  why: Record<string, number>;
  /** Designs put to a language model. */
  asked: number;
  /** Grafts by kind, and by kind and organ ("grow armor"). */
  grafts: Record<GraftKind, number>;
  graftOrgans: Record<string, number>;
  /** Organs taken from the dead of another colour. */
  foreign: number;
  /** Looks that found a reason to graft, but the being would not (its `graft` gene said no). */
  refused: number;
}
/** What a dead body still has that the living could take, while it is fresh. */
export interface Carcass { id: number; x: number; y: number; z: number; tick: number; hue: number; parts: { role: Role; shape: Shape; size: number }[] }
/** What a being that could design has lived through, counted at its looks (see `noteLife`). */
export interface LifeLog { looks: number; hungry: number; hunted: number; dry: number; ashore: number; dark: number; site: number }
export interface ShapeMemory {
  carcasses: Carcass[];
  /** Births lately, and births to parents able to design: the dial is a share of all births. */
  births: number;
  able: number;
  /** When a design was last put to a language model. */
  lastAsked: number;
  lives: Map<number, LifeLog>;
  tally: ShapeTally;
}
export const shapeOf = (world: World): ShapeMemory => (world.shape ??= {
  carcasses: [], births: 0, able: 0, lastAsked: -Infinity, lives: new Map(),
  tally: { bodies: [0, 0, 0, 0], designed: 0, byRules: 0, byModel: 0, castes: 0, why: {}, asked: 0, grafts: { grow: 0, take: 0, drop: 0 }, graftOrgans: {}, foreign: 0, refused: 0 },
});

/** A moment of a being's life, as the world sees it at a look: what it lacks right now. */
export interface Moment {
  hungry: boolean;
  /** Something that could eat it is in sight. */
  hunted: boolean;
  /** It is drying out on land (or in the air) faster than a quarter of its upkeep. */
  dry: boolean;
  ashore: boolean;
  /** Its light is under a sixth of the open sea's at noon. */
  dark: boolean;
  /** It is near work on a structure its kin are raising, and it builds. */
  site: boolean;
}

/** Ticks between a designer's looks at its own life. */
export const LIFE_EVERY = 50;

/** Can this being design its young? A lobe, and the dial on. */
export const canDesign = (g: Genome) => !!shapeRules.on && shapeRules.design > 0 && !!mindDials.lobe && lobeOf(g) >= shapeRules.designLobe;

/** A being that could design takes stock of its life, now and then. */
export function noteLife(world: World, id: number, m: Moment) {
  const lives = shapeOf(world).lives;
  let l = lives.get(id);
  if (!l) lives.set(id, (l = { looks: 0, hungry: 0, hunted: 0, dry: 0, ashore: 0, dark: 0, site: 0 }));
  l.looks++;
  if (m.hungry) l.hungry++;
  if (m.hunted) l.hunted++;
  if (m.dry) l.dry++;
  if (m.ashore) l.ashore++;
  if (m.dark) l.dark++;
  if (m.site) l.site++;
}

/** A being died: what was kept of it goes; its body is a carcass whose organs can be taken a while. */
export function died(world: World, b: Being, g: Genome) {
  const mem = shapeOf(world);
  mem.lives.delete(b.id);
  if (!shapeRules.on || !shapeRules.grafts) return;
  const parts = layout(g);
  // (one of each organ: the largest)
  const best = new Map<Role, { role: Role; shape: Shape; size: number }>();
  for (const p of parts) if (p.role !== 'core' && (best.get(p.role)?.size ?? 0) < p.size) best.set(p.role, { role: p.role, shape: p.shape, size: p.size });
  if (!best.size) return;
  mem.carcasses.push({ id: b.id, x: b.x, y: b.y, z: b.z, tick: world.meta.tick, hue: g.hue, parts: [...best.values()] });
  if (mem.carcasses.length > 64) mem.carcasses.shift();
}

/** Forget what is past: carcasses gone stale. Once a step. */
export function stepShape(world: World) {
  const mem = world.shape;
  if (!mem?.carcasses.length) return;
  const old = world.meta.tick - shapeRules.carcass;
  while (mem.carcasses.length && mem.carcasses[0].tick < old) mem.carcasses.shift();
}

// ---------------------------------------------------------------- castes

/** Kin within reach of a parent, by which body each grew: shares of all of them, for a young steered toward what they lack. */
export function kinShares<T extends { id: number; x: number; z: number }>(world: World, parent: T, castes: Castes, near: (x: number, z: number, r: number) => T[]): number[] | undefined {
  if (!(castes.mix > 0)) return undefined;
  const hue = world.lineage.get(parent.id)!.genome.hue, r = shapeRules.mixRange;
  const counts = new Array<number>(castes.of.length + 1).fill(0);
  let n = 0;
  for (const o of near(parent.x, parent.z, r)) {
    if (Math.hypot(o.x - parent.x, o.z - parent.z) > r) continue;
    const og = world.lineage.get(o.id)?.genome;
    if (!og || hueDistance(og.hue, hue) >= KIN_DISTANCE) continue;
    const i = og.caste ?? 0;
    if (i < counts.length) { counts[i]++; n++; }
  }
  return n ? counts.map((c) => c / n) : undefined;
}

/**
 * The body a young grows, if its genome has castes: chosen by the cues its parent gives
 * (see morph.ts). Returns the genome to use: a copy marked with its caste, or the same one.
 */
export function casteYoung(world: World, g: Genome, cues: CasteCues, rng: Rng, say: Say, once: Once, who: () => string, id: number): Genome {
  if (!shapeRules.on || !shapeRules.castes || !g.castes || g.caste) return g;
  const i = chooseCaste(g.castes, cues, rng);
  const t = shapeOf(world).tally;
  t.bodies[i] = (t.bodies[i] ?? 0) + 1;
  if (!i) return g;
  if (once('first-caste-young')) {
    say('shape', `${who()} was born with a body unlike its parent's: one genome, two bodies, of one hue. It grew ${describeCaste(g.castes.of[i - 1])}.`, id);
  }
  return { ...g, caste: i };
}

const LINE_KIN = 8;
/** Now and then: does a people of one hue now live in three bodies or more? */
export function noticeCastes(world: World, say: Say, once: Once) {
  if (world.meta.tick % 600 !== 0 || !shapeRules.on) return;
  const by = new Map<number, { n: number; bodies: Set<number>; id: number; castes?: Castes; caste: Map<number, number> }>();
  for (const lin of world.lineage.values()) {
    const g = lin.genome;
    if (!g.castes) continue;
    const k = Math.floor(g.hue / KIN_DISTANCE);
    const c = by.get(k) ?? { n: 0, bodies: new Set<number>(), id: lin.beingId, castes: g.castes, caste: new Map() };
    c.n++;
    c.bodies.add(g.caste ?? 0);
    c.caste.set(g.caste ?? 0, (c.caste.get(g.caste ?? 0) ?? 0) + 1);
    by.set(k, c);
  }
  // (the castes are the first genome's of the hue: a kin of that hue may carry a different list, so a body it grew may not be in it)
  for (const c of by.values()) {
    if (c.n < LINE_KIN) continue;
    if (c.bodies.size >= 2 && once('castes-2')) say('shape', `A people of one hue lives in two bodies at once: ${c.n} of them, ${[...c.caste].map(([i, n]) => `${n} ${!i ? 'of the main body' : c.castes?.of[i - 1] ? `grown ${describeCaste(c.castes.of[i - 1])}` : `of a body ${i + 1}`}`).join(', ')}.`, c.id);
    if (c.bodies.size >= 3 && once('castes-3')) say('shape', `Castes: a people of one hue now lives in ${c.bodies.size} bodies, one genome between them (${c.n} beings).`, c.id);
  }
}

// ---------------------------------------------------------------- design

/** A design: edits to the young's body, or a new caste made of them, which mind made it, and why. */
export interface Blueprint { edits: Edit[]; caste: boolean; why: string; mind: string }

const share = (l: LifeLog | undefined, k: keyof Omit<LifeLog, 'looks'>) => (l && l.looks ? l[k] / l.looks : 0);
const sized = (ph: Phenotype, k: number) => Math.min(1, Math.max(0.25, k * Math.cbrt(Math.max(0.2, ph.mass))));

/**
 * What a parent's own rules design for its young: one change, toward what its life lacked most.
 * Hunted or drying on land: armour. Hungry on land and slow on its feet: legs. Hungry in the water:
 * more light pads for a light-eater, stronger tails for the rest. Its kin building and it a builder
 * without hands: a new caste with grips (masons). Living on land with tails, or in the dark with
 * pads: the useless organ dropped. Nothing lacking: more mind.
 */
export function rulesDesign(g: Genome, ph: Phenotype, life: LifeLog | undefined): Blueprint {
  const hunted = share(life, 'hunted'), dry = share(life, 'dry'), hungry = share(life, 'hungry'), ashore = share(life, 'ashore');
  const site = share(life, 'site'), dark = share(life, 'dark');
  const lightEater = ph.photo * 1.6 >= ph.upkeep * 0.5;
  const options: { score: number; d: Omit<Blueprint, 'mind'> }[] = [];
  if (ph.armor < 0.5) {
    const s = Math.max(hunted, dry);
    if (s > 0) options.push({ score: s, d: { edits: [{ op: 'grow', role: 'armor', shape: 'disc', size: sized(ph, 0.55), pair: false, dir: [0, 1, 0] }], caste: false, why: hunted >= dry ? 'it was hunted: armour for its young' : 'it dried out on land: armour for its young' } });
  }
  if (ph.walk / ph.mass < 0.4) options.push({ score: hungry * ashore, d: { edits: [{ op: 'grow', role: 'leg', shape: 'capsule', size: sized(ph, 0.5), pair: true, dir: [0.6, -0.8, 0] }], caste: false, why: 'it went hungry on land: legs for its young' } });
  const water = hungry * (1 - ashore);
  if (lightEater) options.push({ score: water, d: { edits: [{ op: 'grow', role: 'photo', shape: 'disc', size: sized(ph, 0.55), pair: true, dir: [0.7, 0.7, 0] }], caste: false, why: 'it went hungry in the water: more light for its young' } });
  else options.push({ score: water, d: { edits: [hasOrgan(g.body, 'flagellum') ? { op: 'scale', role: 'flagellum', by: 1.25 } : { op: 'grow', role: 'flagellum', shape: 'blade', size: sized(ph, 0.5), pair: true, dir: [0.6, 0, -0.8] }], caste: false, why: 'it went hungry in the water: stronger tails for its young' } });
  if (g.behaviour.build > 0.2 && ph.grip <= 0) options.push({ score: site, d: { edits: [{ op: 'grow', role: 'grip', shape: 'capsule', size: sized(ph, 0.4), pair: true, dir: [0.6, 0, 0.8] }], caste: true, why: 'its kin were building: a caste with grips, to build' } });
  if (ph.thrust > 0 && ph.walk > 0.2 * ph.mass && hasOrgan(g.body, 'flagellum')) options.push({ score: ashore > 0.8 ? 0.5 * ashore : 0, d: { edits: [{ op: 'drop', role: 'flagellum' }], caste: false, why: 'it lived on land, where tails are no use' } });
  if (ph.photo > 0 && hasOrgan(g.body, 'photo')) options.push({ score: dark > 0.7 ? 0.5 * dark : 0, d: { edits: [{ op: 'drop', role: 'photo' }], caste: false, why: 'it lived where no light reaches' } });
  // nothing much lacking: a mind for its young
  options.push({ score: 0.15, d: { edits: [hasOrgan(g.body, 'lobe') ? { op: 'scale', role: 'lobe', by: 1.3 } : { op: 'grow', role: 'lobe', shape: 'sphere', size: sized(ph, 0.45), pair: false, dir: [0, 0.5, 0.85] }], caste: false, why: 'it lacked nothing much: more mind for its young' } });
  const best = options.reduce((a, c) => (c.score > a.score ? c : a));
  return { ...best.d, mind: 'rules' };
}

/** A caste made of a design's edits: organs swapped, and the first part grown added to the core. */
function casteOf(edits: readonly Edit[]): Caste {
  const c: Caste = { odds: 0.25, fed: 0, land: 0, held: 0, size: 1, swap: [], more: 0 };
  for (const e of edits) {
    if (e.op === 'swap' && c.swap.length < 3) c.swap.push([e.from, e.to]);
    else if (e.op === 'scale') c.size = Math.min(1.6, Math.max(0.6, c.size * e.by));
    else if (e.op === 'grow' && !c.add) {
      const part = { op: 'part' as const, shape: e.shape, role: e.role, size: e.size, dir: e.dir };
      c.add = e.pair ? { op: 'mirror', of: part } : part;
    }
  }
  return c;
}

/**
 * The genome of a designed young: the parent's, copied without mutation, with the design made
 * (to the body, or as a new caste the young is born as), marked, and through the one guard.
 */
export function designYoung(parent: Genome, d: Blueprint, by: number): Genome {
  const g = stripNotes(JSON.parse(JSON.stringify(parent)) as Genome);
  if (d.caste) {
    const c: Castes = g.castes ?? { mix: 0, base: { odds: 1, fed: 0, land: 0, held: 0 }, of: [] };
    // (a genome with all its castes replaces the one its young least often grow)
    if (c.of.length >= MAX_CASTES) c.of.splice(c.of.reduce((lo, k, i) => (k.odds < c.of[lo].odds ? i : lo), 0), 1);
    c.of.push(casteOf(d.edits));
    g.castes = c;
    g.caste = c.of.length;
  } else {
    g.body = editBody(g.body, d.edits);
  }
  const designed: Designed = { by, mind: d.mind, why: d.why };
  g.birth = { ...(g.birth ?? {}), designed };
  return sanitize(g);
}

/** The design of the young a parent is about to have: its own rules', or a language model's it waited for; 'wait' while it waits. */
export type DesignChoice = Blueprint | 'wait' | undefined;

/**
 * A parent is about to divide. Does it design its young? Only a parent with a lobe can; how many
 * do is the dial `design`, a share of all births (so with few able parents each designs more often,
 * up to every time). A parent whose lobe is big enough for language may put the design to a
 * language model (the `brood` table): it waits for the answer, up to `wait` ticks.
 */
export function designFor(world: World, parent: Being, lin: Lineage, ph: Phenotype, rng: Rng): DesignChoice {
  if (!shapeRules.on || !(shapeRules.design > 0)) return undefined;
  const mem = shapeOf(world), g = lin.genome;
  // a design it asked for: the answer (or its own rules', if none came) is its young's
  const asked = world.broods?.get(parent.id);
  if (asked && !asked.young) return asked.design ? asked.design : 'wait';
  // the dial is a share of all births: count them, and those of parents able to design (fading, so it follows the world)
  if (mem.births > 500) { mem.births /= 2; mem.able /= 2; }
  mem.births++;
  if (!canDesign(g) || parent.energy < shapeRules.designCost + 0.3 * ph.capacity) return undefined;
  mem.able++;
  if (rng() >= Math.min(1, (shapeRules.design * mem.births) / Math.max(1, mem.able))) return undefined;
  const d = rulesDesign(g, ph, mem.lives.get(parent.id));
  const tick = world.meta.tick;
  const broods = (world.broods ??= new Map());
  let open = 0;
  for (const x of broods.values()) if (!x.answered) open++;
  if (shapeRules.ask && mindOf(g).rung >= CognitionTier.Language && !open && tick - mem.lastAsked >= BROOD_ASK_EVERY) {
    mem.lastAsked = tick;
    mem.tally.asked++;
    broods.set(parent.id, { beingId: parent.id, hue: g.hue, asked: tick, generation: lin.generation, brief: briefOf(world, parent, lin, ph, d), mind: '', answered: 0, young: 0 });
    (world.broodsChanged ??= []).push(parent.id);
    return 'wait';
  }
  return d;
}

/** A designed young was born: pay for it, count it, mark its brood, and tell of the first. */
export function bornDesigned(world: World, parent: Being, young: Lineage, say: Say, once: Once) {
  const d = young.genome.birth?.designed;
  if (!d) return;
  parent.energy -= shapeRules.designCost;
  const t = shapeOf(world).tally;
  t.designed++;
  if (d.mind === 'rules') t.byRules++;
  else t.byModel++;
  if (young.genome.caste && young.genome.castes) t.castes++;
  const why = d.why.replace(/:.*/, '');
  t.why[why] = (t.why[why] ?? 0) + 1;
  const brood = world.broods?.get(parent.id);
  if (brood && !brood.young) { brood.young = young.beingId; (world.broodsChanged ??= []).push(parent.id); }
  const who = `#${young.beingId} (generation ${young.generation})`;
  if (once('first-designed')) say('shape', `#${parent.id} designed its young rather than copying itself: ${who}. Why: ${d.why}. Its own rules did the designing${d.mind === 'rules' ? '' : ` with ${d.mind}`}.`, young.beingId);
  if (d.mind !== 'rules' && once('first-designed-model')) say('shape', `#${parent.id} asked a mind outside the world how its young should be, and ${who} was born as it said (${d.mind}): ${d.why}.`, young.beingId);
  if (young.genome.caste && young.genome.castes && once('first-designed-caste')) {
    say('shape', `A caste made on purpose: #${parent.id} designed ${who} as a new body for its people, ${describeCaste(young.genome.castes.of[young.genome.caste - 1])}. Why: ${d.why}.`, young.beingId);
  }
}

// ---------------------------------------------------------------- the language rung

/** At most one design waits for a language model at a time, and a new one at most once a minute. */
export const BROOD_ASK_EVERY = 600;
/** Answered broods are kept this long after the young is born (or the parent is gone), and only so many. */
export const BROOD_KEEP = 600;
export const MAX_BROODS = 8;

/** What a mind outside the tick is told: the parent, its body, its life, what its own rules would do, and the kinds of change it may make. */
export interface BroodBrief {
  v: 1;
  being: number;
  generation: number;
  body: string;
  parts: number;
  organs: Partial<Record<Role, number>>;
  /** Shares of its looks at its life: how often it was hungry, hunted, drying, ashore, in the dark, near its kin's building. */
  life: Record<keyof Omit<LifeLog, 'looks'>, number>;
  builds: boolean;
  rules: { edits: Edit[]; caste: boolean; why: string };
  /** What may be sent back. */
  ops: string;
  limits: { edits: number; parts: number; nodes: number };
}

export interface Brood {
  beingId: number;
  hue: number;
  asked: number;
  generation: number;
  brief: BroodBrief;
  /** The design that stands: undefined while it waits. */
  design?: Blueprint;
  /** 'rules', or the model's name, once answered. */
  mind: string;
  answered: number;
  /** The young it became, once born. */
  young: number;
}

const OPS = '{"edits":[ up to 3 of {"op":"grow","role":R,"shape":S,"size":0.15-1.2,"pair":bool,"dir":[x,y,z]} | {"op":"drop","role":R} | {"op":"swap","from":R,"to":R} | {"op":"scale","role":R,"by":0.6-1.5} ], "caste": bool (true: a new body for its people, the young born as it; false: change the young itself), "why": "a few words"}';

function briefOf(world: World, parent: Being, lin: Lineage, ph: Phenotype, rules: Blueprint): BroodBrief {
  const g = lin.genome, life = shapeOf(world).lives.get(parent.id);
  const organs: Partial<Record<Role, number>> = {};
  for (const [r, n] of Object.entries(ph.roles) as [Role, number][]) if (n && r !== 'core') organs[r] = n;
  return {
    v: 1, being: parent.id, generation: lin.generation, body: describeBody(g.body), parts: partsOf(g.body), organs,
    life: { hungry: share(life, 'hungry'), hunted: share(life, 'hunted'), dry: share(life, 'dry'), ashore: share(life, 'ashore'), dark: share(life, 'dark'), site: share(life, 'site') },
    builds: g.behaviour.build > 0.2,
    rules: { edits: rules.edits, caste: rules.caste, why: rules.why },
    ops: OPS,
    limits: { edits: 3, parts: MAX_PARTS, nodes: MAX_BODY_NODES },
  };
}

/** What a mind outside the tick may send back for a brood. Anything else in it is ignored. */
export interface BroodReply { edits?: unknown; caste?: unknown; why?: unknown; mind?: unknown }

/** A design from any source, made safe; undefined if it has no edit that makes sense. */
export function cleanDesign(reply: BroodReply, mind: string): Blueprint | undefined {
  const edits = sanitizeEdits(reply.edits);
  if (!edits.length) return undefined;
  return { edits, caste: reply.caste === true, why: cleanWhy(reply.why, 160) || edits.map(describeEdit).join(', '), mind: cleanWhy(mind, 40) || 'a language model' };
}

/** A language model answered a brood: taken while it waits. Returns true if it was. */
export function acceptBrood(world: World, b: Brood, reply: BroodReply): boolean {
  if (b.answered) return false;
  const d = cleanDesign(reply, String(reply.mind ?? 'a language model'));
  if (!d) return false;
  b.design = d;
  b.mind = d.mind;
  b.answered = Math.max(1, world.meta.tick);
  return true;
}

/** Close the broods no model answered in time (the parent's own rules' design stands), and clear away old ones. Returns the parents whose row changed or went. */
export function stepBroods(world: World): { changed: number[]; removed: number[] } {
  const changed = world.broodsChanged ?? [], removed: number[] = [];
  world.broodsChanged = [];
  const broods = world.broods;
  if (!broods?.size) return { changed, removed };
  const tick = world.meta.tick;
  for (const b of broods.values()) {
    const alive = world.beings.has(b.beingId);
    if (!b.answered && (tick - b.asked > shapeRules.wait || !alive)) {
      b.design = { ...b.brief.rules, mind: 'rules' };
      b.mind = 'rules';
      b.answered = tick;
      changed.push(b.beingId);
    } else if (b.answered && (b.young || !alive) && tick - b.answered > BROOD_KEEP) {
      broods.delete(b.beingId);
      removed.push(b.beingId);
    }
  }
  if (broods.size > MAX_BROODS) {
    const done = [...broods.values()].filter((b) => b.answered).sort((a, c) => a.answered - c.answered);
    for (const b of done.slice(0, broods.size - MAX_BROODS)) { broods.delete(b.beingId); removed.push(b.beingId); }
  }
  return { changed, removed: removed.filter((id) => !broods.has(id)) };
}

// ---------------------------------------------------------------- grafts

/** A reason to change its own body, and the change. */
interface Need { edit: Edit; why: string }

/** What a grown being would change about its body right now, if anything: the same lacks a designer weighs, met at once. */
export function graftNeed(g: Genome, ph: Phenotype, m: Moment): Need | undefined {
  const body = g.body;
  if ((m.hunted || (m.dry && m.ashore)) && ph.armor < 0.35) {
    return { edit: { op: 'grow', role: 'armor', shape: 'disc', size: sized(ph, 0.5), pair: false, dir: [0, 1, 0] }, why: m.hunted ? 'it was hunted' : 'it was drying out on land' };
  }
  if (m.ashore && m.hungry && ph.walk / ph.mass < 0.3) return { edit: { op: 'grow', role: 'leg', shape: 'capsule', size: sized(ph, 0.45), pair: true, dir: [0.6, -0.8, 0] }, why: 'it was hungry on land and slow on its feet' };
  if (m.site && ph.grip <= 0) return { edit: { op: 'grow', role: 'grip', shape: 'capsule', size: sized(ph, 0.35), pair: false, dir: [0, 0, 1] }, why: 'its kin were building' };
  if (m.ashore && ph.thrust > 0 && ph.walk > 0.2 * ph.mass && hasOrgan(body, 'flagellum')) return { edit: { op: 'drop', role: 'flagellum' }, why: 'tails are no use on land' };
  if (m.dark && m.hungry && ph.photo > 0 && hasOrgan(body, 'photo')) return { edit: { op: 'drop', role: 'photo' }, why: 'no light reaches it' };
  return undefined;
}

/** The fresh carcass in reach with an organ of this kind, if any. */
function carcassWith(world: World, b: Being, reach: number, role: Role): { c: Carcass; part: Carcass['parts'][number] } | undefined {
  for (const c of world.shape?.carcasses ?? []) {
    if (Math.abs(c.x - b.x) > reach || Math.abs(c.z - b.z) > reach || Math.hypot(c.x - b.x, c.y - b.y, c.z - b.z) > reach) continue;
    const part = c.parts.find((p) => p.role === role);
    if (part) return { c, part };
  }
  return undefined;
}

/**
 * A grown being looks at its own body (every `graftEvery` ticks): if something it lacks could be met
 * by a part, and its `graft` gene says yes, and it can pay, it changes. An organ of the kind it needs
 * on a fresh carcass in reach is taken (it pays only the fee); otherwise it grows one (the fee and the
 * flesh), or drops one (the fee, less a little of the flesh back). Returns its new genome and the price.
 */
export function graftLook(world: World, b: Being, lin: Lineage, ph: Phenotype, m: Moment, rng: Rng, say: Say, once: Once): { genome: Genome; cost: number } | undefined {
  const g = lin.genome;
  if (!shapeRules.on || ph.stage !== ADULT || (g.grafts?.length ?? 0) >= shapeRules.grafts) return undefined;
  const need = graftNeed(g, ph, m);
  if (!need) return undefined;
  const mem = shapeOf(world);
  if (rng() >= g.behaviour.graft) { mem.tally.refused++; return undefined; }
  const tick = world.meta.tick;
  let graft: Graft, cost: number;
  const taken = need.edit.op === 'grow' ? carcassWith(world, b, ph.radius + 3, need.edit.role) : undefined;
  if (taken && need.edit.op === 'grow') {
    graft = { ...need.edit, shape: taken.part.shape, size: Math.min(1.2, Math.max(0.15, taken.part.size)), kind: 'take', why: need.why, tick, donor: taken.c.id, hue: taken.c.hue };
    cost = shapeRules.graftFee;
  } else {
    graft = { ...need.edit, kind: need.edit.op === 'drop' ? 'drop' : 'grow', why: need.why, tick };
    cost = shapeRules.graftFee;
  }
  const next: Genome = { ...g, grafts: [...(g.grafts ?? []), graft] };
  const after = express(next);
  // growing costs the flesh it adds, as growing up does; dropping gives a little of it back
  const flesh = after.mass - ph.mass;
  if (graft.kind === 'grow') cost += GROW_COST * shapeRules.graftCost * Math.max(0, flesh);
  else if (graft.kind === 'drop') cost -= Math.max(0, -flesh);
  if (after.parts === ph.parts && Math.abs(flesh) < 1e-6) return undefined; // nothing changed (no room, or nothing to drop)
  if (b.energy - cost < shapeRules.graftAt * Math.min(ph.capacity, after.capacity)) return undefined;
  if (taken) taken.c.parts.splice(taken.c.parts.indexOf(taken.part), 1);
  const t = mem.tally, role = editRole(graft);
  t.grafts[graft.kind]++;
  const key = `${graft.kind} ${role}`;
  t.graftOrgans[key] = (t.graftOrgans[key] ?? 0) + 1;
  const foreign = taken && hueDistance(taken.c.hue, g.hue) >= KIN_DISTANCE;
  if (foreign) t.foreign++;
  const who = `#${b.id} (generation ${lin.generation})`;
  if (graft.kind === 'grow' && once('first-graft')) say('shape', `${who} grew itself ${graft.op === 'grow' && graft.pair ? `a pair of ${organWord(role, true)}` : `a ${organWord(role)}`} because ${need.why}: the first body changed in its own life. Its young will not have it.`, b.id);
  if (graft.kind === 'drop' && once('first-drop')) say('shape', `${who} shed its ${organWord(role, true)}: ${need.why}.`, b.id);
  if (graft.kind === 'take' && once('first-take')) say('shape', `${who} took a ${organWord(role)} from the body of #${taken!.c.id}, dead a moment before, and made it its own: the first organ taken from the dead.`, b.id);
  if (foreign && once('first-take-foreign')) say('shape', `${who} wears a ${organWord(role)} taken from #${taken!.c.id}, a being of another colour.`, b.id);
  return { genome: next, cost: Math.max(0, cost) };
}

/** In words, what a being did to its own body: "grew a plate (it was hunted)". */
export function describeGraft(k: Graft): string {
  const what = k.op === 'grow' ? (k.pair ? `a pair of ${organWord(editRole(k), true)}` : `a ${organWord(editRole(k))}`) : organWord(editRole(k), true);
  const verb = k.kind === 'take' ? `took ${what} from #${k.donor ?? '?'}` : k.kind === 'drop' ? `shed its ${what}` : `grew ${what}`;
  return `${verb} (${k.why})`;
}
