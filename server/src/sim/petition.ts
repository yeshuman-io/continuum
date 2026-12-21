/**
 * Petitions: a people asks the higher system for what its genome cannot say.
 *
 * "A new kind of organ, a new material, a sense for something nobody senses. A grant arrives as a
 * real change to the world's rules. Its first bearer looks like nothing before it, and the chronicle
 * records the day." Two rules hold it: every power is paid for in energy, and the higher system
 * grants kinds, not outcomes.
 *
 *  - Petition places. A being with a mind (a lobe) or a voice, at a finished structure of its own
 *    people, may petition when its life keeps running into something its body has no answer to:
 *    hunger in the dark, cold on the heights, drying out ashore, hunters it cannot escape, hunger
 *    among stone it cannot use... It pays an offering in energy. Petitions are rare (one at a time
 *    across the world, at most one a minute) and recorded: what was asked, by whom, of which people,
 *    where, and the facts of its life that made it ask. How readily a lineage petitions is a gene
 *    (`petition`): a people with it near 0 never asks (the Silence).
 *  - The higher system answers by rules no Emergent can see. It is neutral. It grants, or it does
 *    not, or it finds the ask beyond what the world's grammar can say (it would take new code).
 *    A language model (the thinker) may sit in judgement, under its own daily cap; if none answers,
 *    the hidden rules do. Either way grants are slow and rare (`grantEvery`, a dial).
 *  - A grant is a kind, as data, from a bounded grammar (kinds.ts): a name, a look, and one effect
 *    from a menu of nine primitives that each hook into a rule the world already has, with a
 *    strength and an upkeep. It becomes a role parts can take: every lineage's mutation may grow it
 *    (selection decides), and the petitioner's people's next young is its first bearer, with one
 *    small part of it. At most `grants` live at once; a kind nothing bears for `fade` ticks fades
 *    and its slot is free again.
 *  - Asks beyond the grammar are kept, with the judge's words for what new code would be needed,
 *    in a queue (`status = 'beyond'`) that a person or a coding session can read and act on
 *    (server/scripts/petitions.ts prints it as a brief). Nothing in the world writes code.
 *
 * What is stored: the `petition` and `grant` tables (new, added, never changed). The grants are
 * loaded into the rules on start (`syncGrants`), so they outlive restarts. A being's troubles, the
 * counts and the pending first bearer live in memory (`World.petition`) and start empty after a restart.
 */
import { ADULT, describeBody, hueDistance, KIN_DISTANCE, MAX_BODY_NODES, MAX_PARTS, nodesOf, partsOf, sanitize, type Genome, type PartNode, type Phenotype, type Role, type Shape } from './genome';
import {
  GRANT_FORMS, grantDials, GRANT_ROLES, grantKinds, MAX_GRANTS, PRIMITIVE_INFO, PRIMITIVES, setGrantKinds, slotOf,
  type GrantForm, type GrantKind, type Look, type Primitive,
} from './kinds';
import { lobeOf, mindDials } from './mind';
import { describeRecipe } from './recipe';
import type { Rng } from './rng';
import type { Being, ChronicleEntry, Lineage, Site, World } from './world';

/** The dials. With `on` 0 nobody petitions, nothing is granted, and no mutation turns a part into a granted kind. */
export const petitionRules = {
  on: 1,
  /** The lobe a petitioner needs (the first rung of the ladder), unless it has a voice. */
  lobe: 0.05,
  /** Ticks between a petitioner's looks at its troubles. */
  look: 50,
  /** A trouble must have come up at about this many recent looks (they fade) before it petitions. */
  persist: 4,
  /** The offering: energy a petition costs. */
  offering: 4,
  /** It petitions only while it keeps this share of what it can hold after the offering (a hungry being, under 40%, can still ask). */
  keep: 0.1,
  /** How far from a finished structure of its people counts as being at the place (beyond the structure's reach). */
  reach: 3,
  /** Ticks between petitions, across the world (rationed: one a minute). */
  gap: 600,
  /** The most petitions waiting for an answer at once. */
  open: 2,
  /** A petition waits at least this long before the hidden rules answer it. */
  slow: 300,
  /** 1: petitions are put to a language model (worker/thinker.mjs); it has `wait` ticks to judge. */
  ask: 1,
  wait: 1200,
  /** The hidden rules: the base chance that an ask the grammar can say is granted... */
  odds: 0.3,
  /** ...and the fewest ticks between two grants (216,000: six hours, four a day). Turn it down to see grants in a short run. */
  grantEvery: 216000,
  /** The most kinds live at once (at most 12). */
  grants: MAX_GRANTS,
  /** How often a mutation turns a part into each granted kind, against 1 for each of the first organs. */
  spread: 0.15,
  /** A kind nothing has borne for this many ticks fades, and its slot is free for another. */
  fade: 36000,
};
export type PetitionRules = typeof petitionRules;
const defaults: PetitionRules = { ...petitionRules };
export function setPetitionRules(patch: Partial<PetitionRules>): void {
  Object.assign(petitionRules, patch);
  grantDials.on = petitionRules.on ? 1 : 0;
  grantDials.spread = petitionRules.spread;
}
export function resetPetitionRules(): void {
  setPetitionRules(defaults);
}

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;
type Once = (key: string) => boolean;

// ---------------------------------------------------------------- needs

/** What a life keeps running into. Each but the last can be answered by a kind from the grammar. */
export const NEEDS = ['dark', 'shaded', 'cold', 'dry', 'hunted', 'unfed', 'stone', 'sunk', 'crowded'] as const;
export type Need = (typeof NEEDS)[number];
export type Troubles = Record<Need, boolean>;

/** The kinds that could answer each need, in the grammar of grants. A need with none is beyond it. */
export const NEED_GRANTS: Record<Need, Primitive[]> = {
  dark: ['vent', 'dark'], shaded: ['shade'], cold: ['warm'], dry: ['moist'], hunted: ['sting'], unfed: ['scent'], stone: ['stone'], sunk: ['buoy'], crowded: [],
};
export const NEED_WORDS: Record<Need, string> = {
  dark: 'hunger in the dark', shaded: 'hunger in a neighbour\'s shade', cold: 'the cold of the heights', dry: 'drying out ashore',
  hunted: 'hunters it could not escape', unfed: 'hunger with nothing to eat in sight', stone: 'hunger among stone it could not use',
  sunk: 'a body too heavy for the water', crowded: 'no room left in the sea or on the land',
};
/** What new code an ask beyond the grammar would need, in the rules' words. */
const BEYOND_SPEC: Partial<Record<Need, string>> = {
  crowded: 'A new kind of place to live: room past the full sea and the full land (new ground, a second sea, or life in a new medium), asked by beings crowded out of both. This is new world code (terrain, or a new medium with its own rules), not a new organ.',
};

// ---------------------------------------------------------------- records

export type PetitionStatus = 'open' | 'granted' | 'denied' | 'beyond';

/** What a mind outside the tick is told (and what the queue of asks keeps): the petitioner, its body, its life, the place, the menu, and what the world already holds. */
export interface PetitionBrief {
  v: 1;
  being: number;
  generation: number;
  need: Need;
  asks: string;
  /** How much each trouble has weighed on its recent looks (fading counts; `persist` is the threshold). */
  life: Partial<Record<Need, number>>;
  body: string;
  organs: Partial<Record<string, number>>;
  place: { site: number; pieces: number; structure: string };
  /** What the grammar of grants can do (the menu), and the kinds already in the world. */
  menu: { primitive: Primitive; does: string }[];
  granted: { name: string; primitive: Primitive }[];
  free: number;
}

export interface Petition {
  id: number;
  tick: number;
  beingId: number;
  hue: number;
  generation: number;
  siteId: number;
  x: number; z: number;
  need: Need;
  brief: PetitionBrief;
  status: PetitionStatus;
  /** The judge's words: why not, the grant's name and what it does, or (beyond) what new code would be needed. */
  answer: string;
  /** 'rules', or the model's name, once answered. */
  mind: string;
  answered: number;
  grantId: number;
  /** 1 if put to a language model. */
  asked: number;
  /** How many times an ask beyond the grammar was made (asks of one need are kept as one). */
  times: number;
}

/** A kind the world was granted, with where it came from and how far it has spread. */
export interface Grant extends GrantKind {
  tick: number;
  petitionId: number;
  petitioner: number;
  /** The petitioner's people's hue. */
  hue: number;
  x: number; z: number;
  need: Need;
  mind: string;
  why: string;
  status: 'live' | 'faded';
  /** Living beings whose genome carries it, the most there have been, and of how many peoples. */
  bearers: number;
  peak: number;
  lineages: number;
  /** Its first bearer (0 until born), and the last tick anything bore it. */
  firstBearer: number;
  lastBorne: number;
}

/** Counters for measuring what petitions do. Not saved. */
export interface PetitionTally {
  petitions: number;
  byNeed: Partial<Record<Need, number>>;
  granted: number; denied: number; beyond: number;
  byModel: number;
  grants: Partial<Record<Primitive, number>>;
  firstBearers: number;
  /** Energy the vent and stone kinds drew, hunters stung, and how many beings each grant's first bearer's line had. */
  drawn: Partial<Record<Primitive, number>>;
  stung: number;
}

export interface PetitionMemory {
  /** Each petitioner's troubles: a fading count of the looks at which each came up. */
  troubles: Map<number, Partial<Record<Need, number>>>;
  lastPetition: number;
  lastGrant: number;
  nextId: number;
  /** A grant waiting for its first bearer: the next young of the petitioner's people, within `until`. */
  first?: { grantId: number; hue: number; until: number };
  /** Recent petitions (need, place), for the hidden rules. */
  recent: { need: Need; tick: number; site: number }[];
  tally: PetitionTally;
}
export const petitionOf = (world: World): PetitionMemory => {
  if (world.petition) return world.petition;
  let nextId = 1, lastGrant = -Infinity;
  for (const p of world.petitions?.values() ?? []) nextId = Math.max(nextId, p.id + 1);
  for (const g of world.grants ?? []) { nextId = Math.max(nextId, g.petitionId + 1); lastGrant = Math.max(lastGrant, g.tick); }
  return (world.petition = {
    troubles: new Map(), lastPetition: -Infinity, lastGrant, nextId, recent: [],
    tally: { petitions: 0, byNeed: {}, granted: 0, denied: 0, beyond: 0, byModel: 0, grants: {}, firstBearers: 0, drawn: {}, stung: 0 },
  });
};

/** Put the world's live grants into the rules (kinds.ts). Done on load and whenever a grant is made or fades. */
export function syncGrants(world: World): void {
  setGrantKinds((world.grants ?? []).filter((g) => g.status === 'live'));
}

const changed = (world: World, id: number) => (world.petitionsChanged ??= []).push(id);
const grantChanged = (world: World, id: number) => (world.grantsChanged ??= []).push(id);

// ---------------------------------------------------------------- petitioning

/** Can this being petition at all? Petitions on, the urge in its genes, grown, and a mind (a lobe) or a voice. */
export const canPetition = (g: Genome, ph: Phenotype) =>
  !!petitionRules.on && g.behaviour.petition > 0 && ph.stage === ADULT && (petitionRules.lobe <= 0 || (!!mindDials.lobe && lobeOf(g) >= petitionRules.lobe) || ph.voice > 0);

/** A finished structure: where a people may petition. */
export interface PetitionPlace { site: Site; r: number; pieces: number }
/** The world's petition places this tick: its finished structures (each kin's own). */
export function placesOf(world: World, radius: (s: Site) => number): PetitionPlace[] {
  const out: PetitionPlace[] = [];
  for (const s of world.sites.values()) if (s.done) out.push({ site: s, r: radius(s) + petitionRules.reach, pieces: s.pieceIds.length });
  return out;
}

/**
 * A being that could petition looks at its troubles (every `look` ticks): each that came up adds to
 * a fading count. If it stands at a finished structure of its people, one trouble has weighed on it
 * long enough, the world is not already waiting on other petitions, it can pay the offering and its
 * `petition` gene says yes, it petitions. Returns the energy it paid (0 if it did not).
 */
export function petitionLook(world: World, b: Being, lin: Lineage, ph: Phenotype, now: Troubles, places: PetitionPlace[], rng: Rng, say: Say, once: Once): number {
  const mem = petitionOf(world);
  let t = mem.troubles.get(b.id);
  if (!t) mem.troubles.set(b.id, (t = {}));
  let top: Need | undefined, best = 0;
  for (const n of NEEDS) {
    const v = (t[n] ?? 0) * 0.85 + (now[n] ? 1 : 0);
    if (v < 0.05) { delete t[n]; continue; }
    t[n] = v;
    if (v > best) { best = v; top = n; }
  }
  if (!top || best < petitionRules.persist) return 0;
  const tick = world.meta.tick;
  if (tick - mem.lastPetition < petitionRules.gap) return 0;
  let open = 0;
  for (const p of world.petitions?.values() ?? []) if (p.status === 'open') open++;
  if (open >= petitionRules.open) return 0;
  if (b.energy - petitionRules.offering < petitionRules.keep * ph.capacity) return 0;
  const g = lin.genome;
  let place: PetitionPlace | undefined;
  for (const p of places) {
    if (hueDistance(p.site.hue, g.hue) >= KIN_DISTANCE) continue;
    const dx = p.site.x - b.x, dz = p.site.z - b.z;
    if (dx * dx + dz * dz <= p.r * p.r) { place = p; break; }
  }
  if (!place) return 0;
  if (rng() >= g.behaviour.petition) return 0;
  // it asks
  mem.lastPetition = tick;
  const need = top;
  const id = mem.nextId++;
  const life: Partial<Record<Need, number>> = {};
  for (const n of NEEDS) if (t[n]) life[n] = Math.round(t[n]! * 10) / 10;
  t[need] = 0;
  const organs: Record<string, number> = {};
  for (const [r, n] of Object.entries(ph.roles)) if (n && r !== 'core') organs[r] = n;
  const live = (world.grants ?? []).filter((x) => x.status === 'live');
  const s = place.site;
  const brief: PetitionBrief = {
    v: 1, being: b.id, generation: lin.generation, need, asks: NEED_WORDS[need], life, body: describeBody(g.body), organs,
    place: { site: s.id, pieces: place.pieces, structure: s.recipe.name ? `“${s.recipe.name}”` : describeRecipe(s.recipe) },
    menu: PRIMITIVES.map((p) => ({ primitive: p, does: PRIMITIVE_INFO[p].does })),
    granted: live.map((x) => ({ name: x.name, primitive: x.primitive })),
    free: Math.max(0, Math.min(MAX_GRANTS, petitionRules.grants) - live.length),
  };
  const p: Petition = {
    id, tick, beingId: b.id, hue: g.hue, generation: lin.generation, siteId: s.id, x: s.x, z: s.z, need, brief,
    status: 'open', answer: '', mind: '', answered: 0, grantId: 0, asked: petitionRules.ask ? 1 : 0, times: 1,
  };
  (world.petitions ??= new Map()).set(id, p);
  changed(world, id);
  mem.recent.push({ need, tick, site: s.id });
  if (mem.recent.length > 64) mem.recent.shift();
  const tl = mem.tally;
  tl.petitions++;
  tl.byNeed[need] = (tl.byNeed[need] ?? 0) + 1;
  const who = `#${b.id} (generation ${lin.generation})`;
  if (once('first-petition')) {
    say('petition', `${who} stood at ${brief.place.structure}, which its people raised, and asked the higher system for what its body cannot do: an answer to ${NEED_WORDS[need]}. It gave ${petitionRules.offering} of its energy as an offering. The first petition.`, b.id);
  } else if (once(`petition-${need}`)) {
    say('petition', `${who} petitioned at ${brief.place.structure}: ${NEED_WORDS[need]}.`, b.id);
  }
  return petitionRules.offering;
}

// ---------------------------------------------------------------- the higher system

/** A judgement: what the rules decided, or a mind outside the tick, cleaned. */
export interface Verdict {
  verdict: 'grant' | 'deny' | 'beyond';
  primitive?: Primitive;
  name?: string;
  look?: Partial<Look>;
  power?: number;
  why: string;
  /** Beyond: what new code would be needed. */
  spec?: string;
  mind: string;
}

const NAMES: Record<Primitive, string[]> = {
  vent: ['brine-heart', 'vent-gill', 'smoke-lung', 'ember-whorl'],
  dark: ['night-eye', 'deep-lens', 'dusk-pearl', 'gloam-bead'],
  shade: ['shade-frond', 'dim-leaf', 'underleaf', 'gloam-fan'],
  warm: ['frost-coat', 'ember-ridge', 'hearth-scale', 'thaw-crest'],
  moist: ['dew-veil', 'mist-skin', 'rain-cowl', 'damp-mantle'],
  stone: ['stone-tooth', 'grit-gizzard', 'quarry-ridge', 'slab-tongue'],
  scent: ['far-nose', 'wind-feather', 'scent-plume', 'drift-fern'],
  sting: ['nettle-spine', 'barb-crown', 'thorn-whip', 'sting-spur'],
  buoy: ['bob-bladder', 'still-pearl', 'swell-bulb', 'pith-float'],
};

const liveGrants = (world: World) => (world.grants ?? []).filter((g) => g.status === 'live');

/** Why the higher system cannot grant now, whatever the judge thinks, or undefined if it can. The judge never sees these rules. */
function cannotGrant(world: World, primitive: Primitive | undefined): string | undefined {
  const live = liveGrants(world);
  if (!primitive) return 'nothing in the grammar answers it';
  if (live.some((g) => g.primitive === primitive)) return 'the world already holds a kind for it';
  if (live.length >= Math.min(MAX_GRANTS, petitionRules.grants)) return 'no answer came: the world holds all the kinds it can';
  if (world.meta.tick - petitionOf(world).lastGrant < petitionRules.grantEvery) return 'no answer came';
  return undefined;
}

/**
 * The hidden rules. An ask the grammar cannot say is beyond. One whose every answer the world
 * already holds is not answered. Otherwise, when a grant may be made at all (a free slot, and long
 * enough since the last), it is granted by chance: `odds`, more for a need others have lately asked
 * about too, and more at a larger structure.
 */
export function rulesVerdict(world: World, p: Petition, rng: Rng): Verdict {
  const options = NEED_GRANTS[p.need];
  if (!options.length) return { verdict: 'beyond', why: `nothing in the grammar answers ${NEED_WORDS[p.need]}`, spec: BEYOND_SPEC[p.need] ?? `Something for ${NEED_WORDS[p.need]} that no kind of organ can be.`, mind: 'rules' };
  const live = new Set(liveGrants(world).map((g) => g.primitive));
  const open = options.filter((o) => !live.has(o));
  const primitive = open.length ? open[Math.floor(rng() * open.length)] : undefined;
  const no = primitive ? cannotGrant(world, primitive) : 'the world already holds a kind for it';
  if (no) return { verdict: 'deny', why: no, mind: 'rules' };
  const mem = petitionOf(world);
  const chorus = mem.recent.filter((r) => r.need === p.need && world.meta.tick - r.tick < Math.max(6000, petitionRules.grantEvery)).length;
  const place = Math.min(1.5, 0.5 + p.brief.place.pieces / 20);
  const chance = Math.min(0.9, petitionRules.odds * (1 + 0.5 * Math.max(0, chorus - 1)) * place);
  if (rng() >= chance) return { verdict: 'deny', why: 'no answer came', mind: 'rules' };
  return { verdict: 'grant', primitive, why: `an answer to ${NEED_WORDS[p.need]}`, mind: 'rules' };
}

const wrap01 = (x: number) => x - Math.floor(x);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** A judge's words made safe: one line, no quotes or markup, at most `max` characters. */
export const cleanText = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f<>“”"`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** A kind's name made safe: letters, spaces, hyphens and apostrophes, at most 24 characters. */
export const cleanName = (s: unknown) => String(s ?? '').replace(/[^\p{L}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 24).trim().toLowerCase();

/** What a mind outside the tick may send back for a petition. Anything else in it is ignored. */
export interface VerdictReply { verdict?: unknown; primitive?: unknown; name?: unknown; form?: unknown; hue?: unknown; glow?: unknown; power?: unknown; why?: unknown; spec?: unknown; mind?: unknown }

/** A judgement from any source made safe; undefined if it is not one. */
export function cleanVerdict(reply: VerdictReply, mind: string): Verdict | undefined {
  const v = reply.verdict;
  if (v !== 'grant' && v !== 'deny' && v !== 'beyond') return undefined;
  const why = cleanText(reply.why, 160);
  const m = cleanText(mind, 40) || 'a language model';
  if (v === 'deny') return { verdict: 'deny', why: why || 'no answer came', mind: m };
  if (v === 'beyond') {
    const spec = cleanText(reply.spec, 400);
    if (spec.length < 8) return undefined;
    return { verdict: 'beyond', why: why || 'beyond what the world can say', spec, mind: m };
  }
  if (!(PRIMITIVES as readonly unknown[]).includes(reply.primitive)) return undefined;
  const look: Partial<Look> = {};
  if ((GRANT_FORMS as readonly unknown[]).includes(reply.form)) look.form = reply.form as GrantForm;
  if (Number.isFinite(reply.hue)) look.hue = wrap01(reply.hue as number);
  if (Number.isFinite(reply.glow)) look.glow = clamp(reply.glow as number, 0, 1);
  return {
    verdict: 'grant', primitive: reply.primitive as Primitive, name: cleanName(reply.name) || undefined, look,
    power: Number.isFinite(reply.power) ? clamp(reply.power as number, 0.5, 1.5) : undefined, why, mind: m,
  };
}

/** A grant is made: a new kind in the world's rules, in a free slot. */
function makeGrant(world: World, p: Petition, v: Verdict, rng: Rng, say: Say, once: Once): Grant | undefined {
  const used = new Set(liveGrants(world).map((g) => g.slot));
  const slot = GRANT_ROLES.findIndex((_, i) => !used.has(i) && !grantKinds[i]);
  if (slot < 0 || !v.primitive) return undefined;
  const info = PRIMITIVE_INFO[v.primitive];
  const taken = new Set((world.grants ?? []).map((g) => g.name));
  let name = v.name && v.name.length >= 3 ? v.name : NAMES[v.primitive][Math.floor(rng() * NAMES[v.primitive].length)];
  for (let n = 2; taken.has(name) && n < 20; n++) name = `${name.replace(/ [ivx]+$/, '')} ${['', '', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'][n] ?? n}`;
  const look: Look = { hue: v.look?.hue ?? wrap01(info.hue + (rng() - 0.5) * 0.08), form: v.look?.form ?? info.form, glow: v.look?.glow ?? 0.35 + rng() * 0.4 };
  const tick = world.meta.tick;
  const mem = petitionOf(world);
  const g: Grant = {
    id: p.id, slot, primitive: v.primitive, power: v.power ?? Math.round((0.8 + rng() * 0.4) * 100) / 100, upkeep: info.upkeep, name, look,
    tick, petitionId: p.id, petitioner: p.beingId, hue: p.hue, x: p.x, z: p.z, need: p.need, mind: v.mind, why: v.why || `an answer to ${NEED_WORDS[p.need]}`,
    status: 'live', bearers: 0, peak: 0, lineages: 0, firstBearer: 0, lastBorne: tick,
  };
  (world.grants ??= []).push(g);
  syncGrants(world);
  grantChanged(world, g.id);
  mem.lastGrant = tick;
  mem.first = { grantId: g.id, hue: p.hue, until: tick + FIRST_WINDOW };
  mem.tally.grants[v.primitive] = (mem.tally.grants[v.primitive] ?? 0) + 1;
  const first = once('first-grant');
  say('petition', `${first ? 'For the first time the higher system answered a petition' : 'The higher system answered a petition'}: #${p.beingId}'s, made at ${p.brief.place.structure} for ${NEED_WORDS[p.need]}. A new kind of organ is in the world, the ${name}, which ${info.does}. Any lineage may come to grow one; #${p.beingId}'s people will have the first.`, p.beingId);
  return g;
}

/** Ticks the petitioner's people have to bear the first of a new kind before it is left to mutation alone. */
export const FIRST_WINDOW = 6000;
/** Answered petitions kept for the record (granted and denied), and asks beyond the grammar kept in the queue. */
export const PETITION_KEEP = 24;
export const BEYOND_KEEP = 40;

/** A judgement is made on a petition: by the hidden rules, or by a mind outside the tick (cleaned, and held to the same hidden limits). */
export function rule(world: World, p: Petition, v: Verdict, rng: Rng, say: Say, once: Once): void {
  if (p.status !== 'open') return;
  const mem = petitionOf(world), t = mem.tally;
  p.mind = v.mind;
  p.answered = Math.max(1, world.meta.tick);
  if (v.mind !== 'rules') t.byModel++;
  if (v.verdict === 'grant') {
    const no = cannotGrant(world, v.primitive);
    const g = no ? undefined : makeGrant(world, p, v, rng, say, once);
    if (g) {
      p.status = 'granted'; p.grantId = g.id; p.answer = `granted: the ${g.name}, which ${PRIMITIVE_INFO[g.primitive].does}`;
      t.granted++;
    } else {
      p.status = 'denied'; p.answer = no ?? 'no answer came';
      t.denied++;
    }
  } else if (v.verdict === 'beyond') {
    p.status = 'beyond';
    p.answer = v.spec ?? v.why;
    t.beyond++;
    // asks of one need beyond the grammar are kept as one, counted
    const same = [...(world.petitions?.values() ?? [])].find((o) => o !== p && o.status === 'beyond' && o.need === p.need);
    if (same) {
      same.times++;
      if (v.mind !== 'rules' && same.mind === 'rules') { same.answer = p.answer; same.mind = v.mind; }
      changed(world, same.id);
      world.petitions!.delete(p.id);
      (world.petitionsGone ??= []).push(p.id);
      return;
    }
    if (once(`beyond-${p.need}`)) say('petition', `#${p.beingId} asked for what the world cannot yet say: ${NEED_WORDS[p.need]}. The ask is kept, and waits for the world itself to change.`, p.beingId);
  } else {
    p.status = 'denied';
    p.answer = v.why;
    t.denied++;
    if (once('first-denied')) say('petition', `No answer came to #${p.beingId}'s petition at ${p.brief.place.structure}. The higher system answers some, and not others, and gives no reasons.`, p.beingId);
  }
  changed(world, p.id);
}

/** A mind outside the tick judged a petition: taken while it is open. Returns true if it was. */
export function acceptVerdict(world: World, p: Petition, reply: VerdictReply, rng: Rng, say: Say, once: Once): boolean {
  if (p.status !== 'open') return false;
  const v = cleanVerdict(reply, String(reply.mind ?? 'a language model'));
  if (!v) return false;
  rule(world, p, v, rng, say, once);
  return true;
}

/** How often the grants are counted (bearers, peoples) and a forgotten kind may fade. */
export const SCAN_EVERY = 600;

/** The granted slots a body program carries (its own parts, and its castes' added and swapped organs). */
function slotsIn(g: Genome, into: Set<number>) {
  const walk = (n: PartNode | { op: string; of?: unknown; kids?: unknown }) => {
    const node = n as { op: string; role?: Role; of?: unknown; kids?: unknown[] };
    if (node.op === 'part') {
      const s = slotOf(node.role as string);
      if (s >= 0) into.add(s);
      for (const k of node.kids ?? []) walk(k as PartNode);
    } else if (node.of) walk(node.of as PartNode);
  };
  walk(g.body);
  for (const c of g.castes?.of ?? []) {
    if (c.add) walk(c.add as PartNode);
    for (const [, to] of c.swap) { const s = slotOf(to); if (s >= 0) into.add(s); }
  }
}

/**
 * Once a step: answer the petitions that have waited long enough (the hidden rules, if no mind
 * outside the tick answered in time), count how far each grant has spread, let a kind nothing bears
 * fade, and clear away old records. Returns the petitions and grants whose rows changed or went.
 */
export function stepPetitions(world: World, rng: Rng, say: Say, once: Once): { changed: number[]; removed: number[]; grants: number[] } {
  const out = { changed: [] as number[], removed: [] as number[], grants: [] as number[] };
  const tick = world.meta.tick;
  if (world.petitions?.size) {
    for (const p of world.petitions.values()) {
      if (p.status !== 'open') continue;
      const age = tick - p.tick;
      if (age < petitionRules.slow || (p.asked && age < petitionRules.wait)) continue;
      rule(world, p, rulesVerdict(world, p, rng), rng, say, once);
    }
    // the record: open petitions, the latest answered, and the queue of asks beyond the grammar
    const answered = [...world.petitions.values()].filter((p) => p.status === 'granted' || p.status === 'denied').sort((a, c) => c.answered - a.answered);
    const beyond = [...world.petitions.values()].filter((p) => p.status === 'beyond').sort((a, c) => c.answered - a.answered);
    for (const p of [...answered.slice(PETITION_KEEP), ...beyond.slice(BEYOND_KEEP)]) {
      world.petitions.delete(p.id);
      (world.petitionsGone ??= []).push(p.id);
    }
  }
  if (world.grants?.length && tick % SCAN_EVERY === 0) scanGrants(world, say, once);
  // the pending first bearer waits only so long
  const mem = world.petition;
  if (mem?.first && tick > mem.first.until) mem.first = undefined;
  out.changed = [...new Set(world.petitionsChanged ?? [])].filter((id) => world.petitions?.has(id));
  out.removed = world.petitionsGone ?? [];
  out.grants = [...new Set(world.grantsChanged ?? [])];
  world.petitionsChanged = [];
  world.petitionsGone = [];
  world.grantsChanged = [];
  return out;
}

/** Count the bearers and peoples of each live grant; a kind nothing has borne for `fade` ticks fades and frees its slot. */
export function scanGrants(world: World, say: Say, once: Once) {
  const live = liveGrants(world);
  if (!live.length) return;
  const { bearers, peoples } = grantBearers(world);
  const tick = world.meta.tick;
  let faded = false;
  for (const g of live) {
    const n = bearers[g.slot], l = peoples[g.slot].size;
    if (n !== g.bearers || l !== g.lineages) {
      g.bearers = n; g.lineages = l; g.peak = Math.max(g.peak, n);
      grantChanged(world, g.id);
    }
    if (n > 0) g.lastBorne = tick;
    if (l >= 3 && once(`grant-spread-${g.id}`)) say('petition', `The ${g.name} has spread beyond the people that asked for it: ${n} beings of ${l} peoples bear it now.`);
    if (n === 0 && tick - g.lastBorne >= petitionRules.fade && tick - g.tick >= petitionRules.fade) {
      g.status = 'faded';
      grantChanged(world, g.id);
      faded = true;
      say('petition', `The ${g.name} has faded from the world: nothing has borne it for a long while, and its place among the kinds is open again.`);
    }
  }
  if (faded) syncGrants(world);
}

/** How many living beings carry each granted slot in their genome, and of how many peoples (colours). */
export function grantBearers(world: World): { bearers: number[]; peoples: Set<number>[] } {
  const bearers = new Array<number>(MAX_GRANTS).fill(0);
  const peoples: Set<number>[] = Array.from({ length: MAX_GRANTS }, () => new Set());
  const slots = new Set<number>();
  for (const lin of world.lineage.values()) {
    slots.clear();
    slotsIn(lin.genome, slots);
    for (const s of slots) { bearers[s]++; peoples[s].add(Math.floor(lin.genome.hue / KIN_DISTANCE)); }
  }
  return { bearers, peoples };
}

/** The shape the rules give a first bearer's part, by the kind's form. */
const FORM_SHAPE: Record<GrantForm, Shape> = { spike: 'cone', frond: 'blade', bulb: 'sphere', ridge: 'capsule', whorl: 'disc', veil: 'disc' };

/**
 * A young of the petitioner's people is born while a new kind waits for its first bearer: it is the
 * first, with one small part of the kind on its core (not a body: one part). Returns the genome to
 * use: the young's with the part, or the same one.
 */
export function firstBearer(world: World, parentHue: number, g: Genome, id: number, say: Say): Genome {
  const mem = world.petition;
  const f = mem?.first;
  if (!f || hueDistance(f.hue, parentHue) >= KIN_DISTANCE) return g;
  const grant = world.grants?.find((x) => x.id === f.grantId && x.status === 'live');
  mem!.first = undefined;
  if (!grant) return g;
  const out: Genome = JSON.parse(JSON.stringify(g));
  const part: PartNode = { op: 'part', shape: FORM_SHAPE[grant.look.form], role: GRANT_ROLES[grant.slot], size: 0.5, dir: [0, 0.7, -0.7] };
  if (nodesOf(out.body) < MAX_BODY_NODES && partsOf(out.body) < MAX_PARTS) (out.body.kids ??= []).push(part);
  else {
    // no room: it grows in place of the last plain organ on the core
    const kids = out.body.kids ?? [];
    const i = kids.map((k, j) => (k.op === 'part' && !k.kids?.length ? j : -1)).filter((j) => j >= 0).pop();
    if (i === undefined) return g;
    kids[i] = part;
  }
  out.birth = { ...(out.birth ?? {}), granted: grant.id };
  const young = sanitize(out);
  grant.firstBearer = id;
  grantChanged(world, grant.id);
  mem!.tally.firstBearers++;
  say('petition', `#${id} was born with a ${grant.name}: the first bearer of a kind that was not in the world until its people asked for it. It looks like nothing before it.`, id);
  return young;
}

/** A being died: its troubles go with it. */
export const forgetPetitioner = (world: World, id: number) => world.petition?.troubles.delete(id);
