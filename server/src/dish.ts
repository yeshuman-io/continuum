/** Load the world from the database, step it, save it back. */
import {
  acceptBrood, acceptDesign, acceptVerdict, syncGrants, acceptSpeech, acceptThought, asPieceShape, census, createWorld, decodeGenome, decodeMind, encodeGenome, encodeMind, DesignTier, mindOf, sanitizeRecipe, step, TICK_SECONDS,
  asActKind, MADE_KINDS, type Act, type Being, type Made, type MadeData, type MadeKind, type Blueprint, type Brief, type Brood, type BroodBrief, type ChronicleEntry, type Design, type ExternalIntent, type Genome, type Grant, type Look, type Need, type Petition, type PetitionBrief, type PetitionStatus, type Primitive, type Question, type Site, type Speech, type SpeechEvent, type Thought, type World,
} from './sim/index';
import type { Ctx } from './schema';

export const TICK_MICROS = BigInt(Math.round(TICK_SECONDS * 1_000_000));
const STAT_EVERY = 50;
const CHRONICLE_KEEP = 200;
const STAT_KEEP = 720;
/** A wayfarer that hasn't reported for this many ticks (2 minutes) is gone. */
const WAYFARER_STALE = 1200;
/**
 * Minds written at one save. Memories and goals change slowly and nothing
 * depends on the rows being fresh, so they trickle out (at most about 13 rows
 * a second) instead of adding to every save.
 */
const MIND_FLUSH = 4;

// ------------------------------------------------------------------ genome cache
// A being's genome changes only when it grafts (and then its text changes), so parsed genomes are cached by their text.

const genomeCache = new Map<string, Genome>();
// (kept small: every genome held here also holds its grown body and its body at each age, so an unbounded
// cache of every being ever born filled the server's memory, and the time spent clearing memory slowed the ticks)
const GENOME_CACHE_MAX = 4000;
function keepGenome(dna: string, g: Genome) {
  if (genomeCache.size >= GENOME_CACHE_MAX) genomeCache.clear();
  genomeCache.set(dna, g);
}
function parseGenome(dna: string): Genome {
  let g = genomeCache.get(dna);
  if (!g) {
    g = decodeGenome(dna);
    keepGenome(dna, g);
  }
  return g;
}

// ------------------------------------------------------------------ load / save

export function loadWorld(ctx: Ctx): World | undefined {
  const row = ctx.db.world.id.find(0);
  if (!row) return undefined;
  const w: World = {
    meta: {
      tick: row.tick, nextId: row.nextId, ventPhase: row.ventPhase,
      milestones: JSON.parse(row.milestones), maxGeneration: row.maxGeneration, maxParts: row.maxParts,
    },
    beings: new Map(),
    lineage: new Map(),
    food: new Map(),
    pieces: new Map(),
    sites: new Map(),
    designs: new Map(),
    bonds: new Map(),
    minds: new Map(),
    thoughts: new Map(),
    speeches: new Map(),
    broods: new Map(),
    petitions: new Map(),
    grants: [],
    made: new Map(),
  };
  // The granted kinds first: they are the world's rules, and every genome is read under them (see sim/petition.ts).
  for (const r of ctx.db.grant.iter()) {
    try {
      const spec = JSON.parse(r.spec) as { power: number; upkeep: number; look: Look; need: Need; why: string };
      w.grants!.push({
        id: r.id, slot: r.slot, primitive: r.primitive as Primitive, power: spec.power, upkeep: spec.upkeep, name: r.name, look: spec.look,
        tick: r.tick, petitionId: r.petitionId, petitioner: r.petitioner, hue: r.hue, x: r.x, z: r.z, need: spec.need, mind: r.mind, why: spec.why,
        status: r.status === 'live' ? 'live' : 'faded', bearers: r.bearers, peak: r.peak, lineages: r.lineages, firstBearer: r.firstBearer, lastBorne: r.lastBorne,
      });
    } catch { /* a row that can't be read stays as it is, and grants nothing */ }
  }
  w.grants!.sort((a, b) => a.id - b.id);
  syncGrants(w);
  for (const r of ctx.db.petition.iter()) {
    try {
      w.petitions!.set(r.id, {
        id: r.id, tick: r.tick, beingId: r.beingId, hue: r.hue, generation: r.generation, siteId: r.siteId, x: r.x, z: r.z, need: r.need as Need,
        brief: JSON.parse(r.brief) as PetitionBrief, status: r.status as PetitionStatus, answer: r.answer, mind: r.mind, answered: r.answered,
        grantId: r.grantId, asked: r.status === 'open' ? 1 : 0, times: r.times,
      });
    } catch { /* a row that can't be read is dropped at the next save */ }
  }
  for (const r of ctx.db.brood.iter()) {
    try {
      w.broods!.set(r.beingId, {
        beingId: r.beingId, hue: r.hue, asked: r.asked, generation: r.generation, brief: JSON.parse(r.brief) as BroodBrief,
        design: r.design ? (JSON.parse(r.design) as Blueprint) : undefined, mind: r.mind, answered: r.answered, young: r.young,
      });
    } catch { /* a row that can't be read is dropped at the next save */ }
  }
  for (const r of ctx.db.speech.iter()) {
    try {
      w.speeches!.set(r.beingId, {
        beingId: r.beingId, hue: r.hue, asked: r.asked, generation: r.generation, event: JSON.parse(r.event) as SpeechEvent,
        said: r.said, mind: r.mind, answered: r.answered,
      });
    } catch { /* a row that can't be read is dropped at the next save */ }
  }
  for (const t of ctx.db.thought.iter()) {
    try {
      w.thoughts!.set(t.beingId, {
        beingId: t.beingId, hue: t.hue, asked: t.asked, question: JSON.parse(t.question) as Question, local: t.local, localSure: t.localSure,
        choice: t.choice, rung: t.rung, mind: t.mind, sure: t.sure, note: t.note, answered: t.answered,
      });
    } catch { /* a row that can't be read is dropped at the next save */ }
  }
  for (const d of ctx.db.design.iter()) {
    w.designs.set(d.beingId, {
      beingId: d.beingId, hue: d.hue, asked: d.asked, brief: JSON.parse(d.brief) as Brief,
      recipe: d.recipe ? sanitizeRecipe(JSON.parse(d.recipe)) : undefined,
      tier: d.tier, mind: d.mind, note: d.note, answered: d.answered, site: d.site,
    });
  }
  for (const g of ctx.db.genome.iter()) {
    w.lineage.set(g.beingId, { beingId: g.beingId, parentId: g.parentId, generation: g.generation, born: g.born, genome: parseGenome(g.dna) });
  }
  // Velocity isn't stored: after a reload beings start from rest.
  for (const b of ctx.db.being.iter()) {
    const born = w.lineage.get(b.id)?.born ?? row.tick;
    w.beings.set(b.id, { ...b, vx: 0, vy: 0, vz: 0, age: Math.max(0, row.tick - born) });
  }
  // Bonds in the order they were made; one to a being that is gone holds nothing.
  for (const bond of [...ctx.db.bond.iter()].sort((x, y) => x.id - y.id)) {
    if (w.beings.has(bond.a) && w.beings.has(bond.b)) w.bonds.set(bond.id, { ...bond });
  }
  for (const m of ctx.db.memory.iter()) {
    const b = w.beings.get(m.beingId), lin = w.lineage.get(m.beingId);
    // (a mind holds what its lobe has room for: see mindOf)
    if (b && lin) w.minds!.set(m.beingId, decodeMind(m.mind, b, row.tick, mindOf(lin.genome).slots));
  }
  for (const f of ctx.db.food.iter()) w.food.set(f.id, { ...f });
  for (const p of ctx.db.piece.iter()) w.pieces.set(p.id, { ...p, shape: asPieceShape(p.shape) });
  for (const s of ctx.db.site.iter()) {
    const recipe = sanitizeRecipe(JSON.parse(s.recipe));
    if (recipe) w.sites.set(s.id, { ...s, recipe, pieceIds: JSON.parse(s.pieceIds) });
  }
  for (const r of ctx.db.made.iter()) {
    const m = madeFromRow(r);
    if (m) w.made!.set(m.id, m);
  }
  return w;
}

/** A Made as its row keeps it (see sim/made.ts); undefined if the row can't be read as one. */
export function madeFromRow(r: { id: number; kind: string; plan: string; x: number; y: number; z: number; heading: number; energy: number; wear: number; hue: number; lamp: string; born: number; state: string; gen: number; parent: number; data: string }): Made | undefined {
  try {
    const recipe = sanitizeRecipe(JSON.parse(r.plan));
    if (!recipe?.made || !MADE_KINDS.includes(r.kind as MadeKind)) return undefined;
    const data = JSON.parse(r.data) as MadeData;
    return { id: r.id, kind: r.kind as MadeKind, recipe, x: r.x, y: r.y, z: r.z, heading: r.heading, energy: r.energy, wear: r.wear, hue: r.hue, lamp: r.lamp, born: r.born, state: r.state, gen: r.gen, parent: r.parent, data };
  } catch {
    return undefined; // a row that can't be read is dropped at the next save
  }
}

export function madeRow(m: Made) {
  return {
    id: m.id, kind: m.kind, plan: JSON.stringify(m.recipe), x: m.x, y: m.y, z: m.z, heading: m.heading, energy: m.energy, wear: m.wear,
    hue: m.hue, lamp: m.lamp, born: m.born, state: m.state, gen: m.gen, parent: m.parent, data: JSON.stringify(m.data),
  };
}

function siteRow(s: Site) {
  return { ...s, recipe: JSON.stringify(s.recipe), pieceIds: JSON.stringify(s.pieceIds) };
}

function designRow(d: Design) {
  return {
    beingId: d.beingId, hue: d.hue, asked: d.asked, brief: JSON.stringify(d.brief), proposal: '',
    recipe: d.recipe ? JSON.stringify(d.recipe) : '', tier: d.tier, mind: d.mind, note: d.note, answered: d.answered, site: d.site,
  };
}

function thoughtRow(t: Thought) {
  return {
    beingId: t.beingId, hue: t.hue, asked: t.asked, question: JSON.stringify(t.question), local: t.local, localSure: t.localSure,
    reply: '', choice: t.choice, rung: t.rung, mind: t.mind, sure: t.sure, note: t.note, answered: t.answered,
  };
}

function speechRow(s: Speech) {
  return {
    beingId: s.beingId, hue: s.hue, asked: s.asked, generation: s.generation, event: JSON.stringify(s.event),
    words: '', said: s.said, mind: s.mind, answered: s.answered,
  };
}

function broodRow(b: Brood) {
  return {
    beingId: b.beingId, hue: b.hue, asked: b.asked, generation: b.generation, brief: JSON.stringify(b.brief),
    reply: '', design: b.design ? JSON.stringify(b.design) : '', mind: b.mind, answered: b.answered, young: b.young,
  };
}

function petitionRow(p: Petition) {
  return {
    id: p.id, tick: p.tick, beingId: p.beingId, hue: p.hue, generation: p.generation, siteId: p.siteId, x: p.x, z: p.z, need: p.need,
    brief: JSON.stringify(p.brief), status: p.status, reply: '', answer: p.answer, mind: p.mind, answered: p.answered, grantId: p.grantId, times: p.times,
  };
}

function grantRow(g: Grant) {
  return {
    id: g.id, slot: g.slot, tick: g.tick, primitive: g.primitive, name: g.name,
    spec: JSON.stringify({ power: g.power, upkeep: g.upkeep, look: g.look, need: g.need, why: g.why }),
    petitionId: g.petitionId, petitioner: g.petitioner, hue: g.hue, x: g.x, z: g.z, mind: g.mind, status: g.status,
    bearers: g.bearers, peak: g.peak, lineages: g.lineages, firstBearer: g.firstBearer, lastBorne: g.lastBorne,
  };
}

function saveMeta(ctx: Ctx, w: World, paused: boolean) {
  const row = {
    id: 0, tick: w.meta.tick, nextId: w.meta.nextId, ventPhase: w.meta.ventPhase, paused,
    maxGeneration: w.meta.maxGeneration, maxParts: w.meta.maxParts, milestones: JSON.stringify(w.meta.milestones),
  };
  if (ctx.db.world.id.find(0)) ctx.db.world.id.update(row);
  else ctx.db.world.insert(row);
}

function beingRow(b: Being) {
  return { id: b.id, x: b.x, y: b.y, z: b.z, energy: b.energy };
}

function insertBeing(ctx: Ctx, w: World, id: number) {
  const b = w.beings.get(id)!;
  const l = w.lineage.get(id)!;
  ctx.db.being.insert(beingRow(b));
  const dna = encodeGenome(l.genome);
  keepGenome(dna, l.genome);
  ctx.db.genome.insert({ beingId: id, parentId: l.parentId, generation: l.generation, born: l.born, hue: l.genome.hue, dna });
}

function record(ctx: Ctx, entries: ChronicleEntry[]) {
  for (const e of entries) ctx.db.chronicle.insert({ id: 0n, tick: e.tick, kind: e.kind, text: e.text, beingId: e.beingId });
  if (entries.length && ctx.db.chronicle.count() > BigInt(CHRONICLE_KEEP)) {
    const rows = [...ctx.db.chronicle.iter()].sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const r of rows.slice(0, rows.length - CHRONICLE_KEEP)) ctx.db.chronicle.id.delete(r.id);
  }
}

export function seedWorld(ctx: Ctx) {
  dropHotWorld();
  ctx.db.being.clear();
  ctx.db.genome.clear();
  ctx.db.food.clear();
  ctx.db.piece.clear();
  ctx.db.site.clear();
  ctx.db.design.clear();
  ctx.db.bond.clear();
  ctx.db.memory.clear();
  ctx.db.thought.clear();
  ctx.db.speech.clear();
  ctx.db.brood.clear();
  ctx.db.petition.clear();
  ctx.db.grant.clear();
  ctx.db.made.clear();
  ctx.db.chronicle.clear();
  ctx.db.stat.clear();
  ctx.db.intent.clear();
  ctx.db.deed.clear();
  const w = createWorld(() => ctx.random());
  for (const id of w.beings.keys()) insertBeing(ctx, w, id);
  for (const f of w.food.values()) ctx.db.food.insert({ ...f });
  saveMeta(ctx, w, false);
  record(ctx, [{ tick: 0, kind: 'genesis', text: `A new world formed. ${w.beings.size} simple cells drift in its sea.`, beingId: 0 }]);
}


// ------------------------------------------------------------------ hot world
// The simulation runs at 10 Hz, but writing every being every tick made the
// commitlog grow ~15 GB a day (each row update is logged as a full delete plus
// insert). So the world stays in module memory between ticks and is written
// back every SAVE_EVERY ticks. Clients carry each being along its velocity between
// updates, so 2 Hz looks the same. (It was 3 until Dec 21, 2026: writing 1,500 rows
// a save was a good part of the live tick.) If the cache is missing or stale (new isolate, failed save, reset) the
// world is loaded from the database again and loses at most SAVE_EVERY - 1
// ticks of motion.

export const SAVE_EVERY = 5;

interface Hot {
  world: World;
  savedTick: number; // world.tick as last written to the database
  savedBeings: Set<number>;
  savedFood: Set<number>;
  savedPieces: Set<number>;
  savedSites: Set<number>;
  dirtySites: Set<number>; // founded or advanced since the last save
  savedDesigns: Set<number>;
  dirtyDesigns: Set<number>;
  savedBonds: Set<number>;
  savedMinds: Set<number>; // beings with a memory row
  dirtyMinds: Set<number>; // changed since their row was written, oldest change first
  savedThoughts: Set<number>;
  dirtyThoughts: Set<number>;
  savedSpeeches: Set<number>;
  dirtySpeeches: Set<number>;
  savedBroods: Set<number>;
  dirtyBroods: Set<number>;
  /** Beings whose genome changed in their life (a graft), to write again. */
  dirtyGenomes: Set<number>;
  savedPetitions: Set<number>;
  dirtyPetitions: Set<number>;
  dirtyGrants: Set<number>;
  savedMade: Set<number>;
  chronicle: ChronicleEntry[]; // not yet written
  stats: { tick: number; c: ReturnType<typeof census> }[]; // not yet written
}
let hot: Hot | undefined;

function warm(ctx: Ctx): Hot {
  const row = ctx.db.world.id.find(0)!;
  if (hot && hot.savedTick === row.tick && BigInt(hot.savedBeings.size) === ctx.db.being.count()) return hot;
  const world = loadWorld(ctx)!;
  hot = {
    world, savedTick: row.tick,
    savedBeings: new Set(world.beings.keys()), savedFood: new Set(world.food.keys()),
    savedPieces: new Set(world.pieces.keys()),
    savedSites: new Set(world.sites.keys()), dirtySites: new Set(),
    savedDesigns: new Set(world.designs.keys()), dirtyDesigns: new Set(),
    // every bond row, including any the load dropped (its being is gone): the next save deletes those
    savedBonds: new Set([...ctx.db.bond.iter()].map((bond) => bond.id)),
    savedMinds: new Set(world.minds!.keys()), dirtyMinds: new Set(),
    savedThoughts: new Set([...ctx.db.thought.iter()].map((t) => t.beingId)), dirtyThoughts: new Set(),
    savedSpeeches: new Set([...ctx.db.speech.iter()].map((r) => r.beingId)), dirtySpeeches: new Set(),
    savedBroods: new Set([...ctx.db.brood.iter()].map((r) => r.beingId)), dirtyBroods: new Set(), dirtyGenomes: new Set(),
    savedPetitions: new Set([...ctx.db.petition.iter()].map((r) => r.id)), dirtyPetitions: new Set(), dirtyGrants: new Set(),
    // every made row, including any the load dropped: the next save deletes those
    savedMade: new Set([...ctx.db.made.iter()].map((r) => r.id)),
    chronicle: [], stats: [],
  };
  return hot;
}

/** Forget the in-memory world (after a reset). */
export function dropHotWorld() {
  hot = undefined;
}

/** Write the in-memory world to the tables: only what changed since the last save. */
function save(ctx: Ctx, h: Hot, paused: boolean) {
  const w = h.world;
  for (const id of h.savedBeings) {
    if (w.beings.has(id)) continue;
    ctx.db.being.id.delete(id);
    ctx.db.genome.beingId.delete(id);
    ctx.db.intent.beingId.delete(id);
    if (h.savedMinds.delete(id)) ctx.db.memory.beingId.delete(id);
    h.dirtyMinds.delete(id);
  }
  // minds: a few at a save, those that changed longest ago first
  let flushed = 0;
  for (const id of h.dirtyMinds) {
    if (flushed >= MIND_FLUSH) break;
    h.dirtyMinds.delete(id);
    const mind = w.minds?.get(id);
    if (!mind || !w.beings.has(id)) continue;
    const row = { beingId: id, mind: encodeMind(mind) };
    if (h.savedMinds.has(id)) ctx.db.memory.beingId.update(row);
    else { ctx.db.memory.insert(row); h.savedMinds.add(id); }
    flushed++;
  }
  for (const id of h.savedThoughts) {
    if (w.thoughts?.has(id)) continue;
    ctx.db.thought.beingId.delete(id);
    h.savedThoughts.delete(id);
  }
  for (const id of h.dirtyThoughts) {
    const t = w.thoughts?.get(id);
    if (!t) continue;
    if (h.savedThoughts.has(id)) ctx.db.thought.beingId.update(thoughtRow(t));
    else { ctx.db.thought.insert(thoughtRow(t)); h.savedThoughts.add(id); }
  }
  h.dirtyThoughts.clear();
  for (const id of h.savedSpeeches) {
    if (w.speeches?.has(id)) continue;
    ctx.db.speech.beingId.delete(id);
    h.savedSpeeches.delete(id);
  }
  for (const id of h.dirtySpeeches) {
    const sp = w.speeches?.get(id);
    if (!sp) continue;
    if (h.savedSpeeches.has(id)) ctx.db.speech.beingId.update(speechRow(sp));
    else { ctx.db.speech.insert(speechRow(sp)); h.savedSpeeches.add(id); }
  }
  h.dirtySpeeches.clear();
  for (const id of h.savedBroods) {
    if (w.broods?.has(id)) continue;
    ctx.db.brood.beingId.delete(id);
    h.savedBroods.delete(id);
  }
  for (const id of h.dirtyBroods) {
    const br = w.broods?.get(id);
    if (!br) continue;
    if (h.savedBroods.has(id)) ctx.db.brood.beingId.update(broodRow(br));
    else { ctx.db.brood.insert(broodRow(br)); h.savedBroods.add(id); }
  }
  h.dirtyBroods.clear();
  for (const id of h.savedPetitions) {
    if (w.petitions?.has(id)) continue;
    ctx.db.petition.id.delete(id);
    h.savedPetitions.delete(id);
  }
  for (const id of h.dirtyPetitions) {
    const p = w.petitions?.get(id);
    if (!p) continue;
    if (h.savedPetitions.has(id)) ctx.db.petition.id.update(petitionRow(p));
    else { ctx.db.petition.insert(petitionRow(p)); h.savedPetitions.add(id); }
  }
  h.dirtyPetitions.clear();
  // grants are never deleted: a faded one is kept, as history
  for (const id of h.dirtyGrants) {
    const g = w.grants?.find((x) => x.id === id);
    if (!g) continue;
    if (ctx.db.grant.id.find(id)) ctx.db.grant.id.update(grantRow(g));
    else ctx.db.grant.insert(grantRow(g));
  }
  h.dirtyGrants.clear();
  // the Made move, so each is written at every save, like the beings (there are a few dozen at most)
  for (const id of h.savedMade) if (!w.made?.has(id)) ctx.db.made.id.delete(id);
  for (const m of w.made?.values() ?? []) {
    if (h.savedMade.has(m.id)) ctx.db.made.id.update(madeRow(m));
    else ctx.db.made.insert(madeRow(m));
  }
  h.savedMade = new Set(w.made?.keys() ?? []);
  // a being that grafted: its genome row is written again (one not yet saved is written whole below)
  for (const id of h.dirtyGenomes) {
    const l = w.lineage.get(id);
    if (!l || !h.savedBeings.has(id) || !w.beings.has(id)) continue;
    const dna = encodeGenome(l.genome);
    keepGenome(dna, l.genome);
    ctx.db.genome.beingId.update({ beingId: id, parentId: l.parentId, generation: l.generation, born: l.born, hue: l.genome.hue, dna });
  }
  h.dirtyGenomes.clear();
  for (const b of w.beings.values()) {
    if (h.savedBeings.has(b.id)) ctx.db.being.id.update(beingRow(b));
    else insertBeing(ctx, w, b.id);
  }
  for (const id of h.savedFood) if (!w.food.has(id)) ctx.db.food.id.delete(id);
  for (const f of w.food.values()) if (!h.savedFood.has(f.id)) ctx.db.food.insert({ ...f });
  for (const id of h.savedPieces) if (!w.pieces.has(id)) ctx.db.piece.id.delete(id);
  for (const p of w.pieces.values()) if (!h.savedPieces.has(p.id)) ctx.db.piece.insert({ ...p });
  for (const id of h.savedSites) if (!w.sites.has(id)) ctx.db.site.id.delete(id);
  for (const s of w.sites.values()) {
    if (!h.savedSites.has(s.id)) ctx.db.site.insert(siteRow(s));
    else if (h.dirtySites.has(s.id)) ctx.db.site.id.update(siteRow(s));
  }
  for (const id of h.savedDesigns) if (!w.designs.has(id)) ctx.db.design.beingId.delete(id);
  for (const d of w.designs.values()) {
    if (!h.savedDesigns.has(d.beingId)) ctx.db.design.insert(designRow(d));
    else if (h.dirtyDesigns.has(d.beingId)) ctx.db.design.beingId.update(designRow(d));
  }
  // bonds are written once and never change
  for (const id of h.savedBonds) if (!w.bonds.has(id)) ctx.db.bond.id.delete(id);
  for (const bond of w.bonds.values()) if (!h.savedBonds.has(bond.id)) ctx.db.bond.insert({ ...bond });
  saveMeta(ctx, w, paused);
  record(ctx, h.chronicle);
  for (const { tick, c } of h.stats) {
    ctx.db.stat.insert({ tick, ...c });
    const oldest = tick - STAT_EVERY * STAT_KEEP;
    if (oldest > 0) ctx.db.stat.tick.delete(oldest);
  }
  h.savedTick = w.meta.tick;
  h.savedBeings = new Set(w.beings.keys());
  h.savedFood = new Set(w.food.keys());
  h.savedPieces = new Set(w.pieces.keys());
  h.savedSites = new Set(w.sites.keys());
  h.dirtySites.clear();
  h.savedDesigns = new Set(w.designs.keys());
  h.dirtyDesigns.clear();
  h.savedBonds = new Set(w.bonds.keys());
  h.chronicle = [];
  h.stats = [];
}

/** One simulation step; the tables are written every SAVE_EVERY ticks. Exported for tests. */
export function advance(ctx: Ctx) {
  const h = warm(ctx);
  const w = h.world;
  const paused = ctx.db.world.id.find(0)!.paused;

  const intents = new Map<number, ExternalIntent>();
  for (const i of ctx.db.intent.iter()) {
    if (i.expiresTick < w.meta.tick + 1) {
      ctx.db.intent.beingId.delete(i.beingId);
      continue;
    }
    if (!w.beings.has(i.beingId)) continue;
    intents.set(i.beingId, {
      thrust: [i.thrustX, i.thrustY, i.thrustZ], reproduce: i.reproduce, tier: i.tier,
      note: i.note || undefined, expiresTick: i.expiresTick,
    });
  }

  // Wayfarers (players' bodies) and what they asked to do since the last tick.
  w.wayfarers = [];
  for (const v of ctx.db.wayfarer.iter()) {
    if (v.seen > w.meta.tick) {
      // the world was begun again under it: count from now
      ctx.db.wayfarer.identity.update({ ...v, seen: w.meta.tick, lightTick: w.meta.tick });
    } else if (w.meta.tick - v.seen > WAYFARER_STALE) {
      ctx.db.wayfarer.identity.delete(v.identity); // its client went without saying goodbye
      continue;
    }
    w.wayfarers.push({ id: v.identity.toHexString(), x: v.x, y: v.y, z: v.z, hue: v.hue, shine: v.shine });
  }
  const asked = [...ctx.db.deed.iter()].sort((a, b) => (a.id < b.id ? -1 : 1));
  w.acts = [];
  for (const a of asked) {
    const kind = asActKind(a.kind);
    if (kind) w.acts.push({ wayfarer: a.wayfarer.toHexString(), kind, x: a.x, y: a.y, z: a.z, target: a.target, hue: a.hue } satisfies Act);
    ctx.db.deed.id.delete(a.id);
  }

  // A being that is thinking may have been answered by a mind outside the tick (the `propose` reducer).
  let answered = false;
  for (const design of w.designs.values()) {
    if (design.answered) continue;
    const row = ctx.db.design.beingId.find(design.beingId);
    if (!row?.proposal) continue;
    let proposal: unknown;
    try { proposal = JSON.parse(row.proposal); } catch { /* not JSON: ignored */ }
    if (proposal && typeof proposal === 'object') {
      acceptDesign(w, design, proposal, DesignTier.Language, (kind, text, beingId = 0) => h.chronicle.push({ tick: w.meta.tick, kind, text, beingId }));
    }
    h.dirtyDesigns.add(design.beingId); // accepted or not, the proposal is cleared
    answered = true;
  }

  // A being's question may have been answered by a mind outside the tick (the `resolve` reducer).
  let resolved = false;
  for (const thought of w.thoughts?.values() ?? []) {
    if (thought.answered) continue;
    const row = ctx.db.thought.beingId.find(thought.beingId);
    if (!row?.reply) continue;
    let reply: unknown;
    try { reply = JSON.parse(row.reply); } catch { /* not JSON: ignored */ }
    if (reply && typeof reply === 'object' && row.asked === thought.asked) {
      acceptThought(w, thought, reply, {
        say: (kind, text, beingId = 0) => h.chronicle.push({ tick: w.meta.tick, kind, text, beingId }),
        once: (key) => (w.meta.milestones.includes(key) ? false : (w.meta.milestones.push(key), true)),
        changed: (id) => h.dirtyMinds.add(id),
      });
    }
    h.dirtyThoughts.add(thought.beingId); // taken or not, the reply is cleared
    resolved = true;
  }

  // A speaker's words may have been put better by a language model (the `utter` reducer).
  let uttered = false;
  for (const sp of w.speeches?.values() ?? []) {
    if (sp.answered) continue;
    const row = ctx.db.speech.beingId.find(sp.beingId);
    if (!row?.words) continue;
    let reply: unknown;
    try { reply = JSON.parse(row.words); } catch { /* not JSON: ignored */ }
    if (reply && typeof reply === 'object' && row.asked === sp.asked) {
      acceptSpeech(w, sp, reply, (kind, text, beingId = 0) => h.chronicle.push({ tick: w.meta.tick, kind, text, beingId }));
    }
    h.dirtySpeeches.add(sp.beingId); // taken or not, the reply is cleared
    uttered = true;
  }

  // A parent's design may have been proposed by a language model (the `breed` reducer).
  let bred = false;
  for (const br of w.broods?.values() ?? []) {
    if (br.answered) continue;
    const row = ctx.db.brood.beingId.find(br.beingId);
    if (!row?.reply) continue;
    let reply: unknown;
    try { reply = JSON.parse(row.reply); } catch { /* not JSON: ignored */ }
    if (reply && typeof reply === 'object' && row.asked === br.asked) acceptBrood(w, br, reply);
    h.dirtyBroods.add(br.beingId); // taken or not, the reply is cleared
    bred = true;
  }

  // A petition may have been judged by a mind outside the tick (the `judge` reducer).
  let judged = false;
  for (const p of w.petitions?.values() ?? []) {
    if (p.status !== 'open') continue;
    const row = ctx.db.petition.id.find(p.id);
    if (!row?.reply) continue;
    let reply: unknown;
    try { reply = JSON.parse(row.reply); } catch { /* not JSON: ignored */ }
    if (reply && typeof reply === 'object') {
      acceptVerdict(w, p, reply, () => ctx.random(), (kind, text, beingId = 0) => h.chronicle.push({ tick: w.meta.tick, kind, text, beingId }),
        (key) => (w.meta.milestones.includes(key) ? false : (w.meta.milestones.push(key), true)));
    }
    h.dirtyPetitions.add(p.id); // taken or not, the reply is cleared
    judged = true;
  }

  const d = step(w, () => ctx.random(), intents);
  for (const id of d.petitionsChanged) h.dirtyPetitions.add(id);
  for (const id of d.grantsChanged) h.dirtyGrants.add(id);
  // (a verdict taken above may have changed petitions or made a grant outside the step)
  for (const id of w.petitionsChanged ?? []) h.dirtyPetitions.add(id);
  for (const id of w.grantsChanged ?? []) h.dirtyGrants.add(id);
  for (const id of d.speechesChanged) h.dirtySpeeches.add(id);
  for (const id of d.broodsChanged) h.dirtyBroods.add(id);
  for (const id of d.regrown) h.dirtyGenomes.add(id);
  for (const id of d.mindsChanged) h.dirtyMinds.add(id);
  for (const id of d.thoughtsChanged) h.dirtyThoughts.add(id);
  h.chronicle.push(...d.chronicle);
  for (const id of d.sitesChanged) h.dirtySites.add(id);
  for (const id of d.designsChanged) h.dirtyDesigns.add(id);
  if (w.meta.tick % STAT_EVERY === 0) h.stats.push({ tick: w.meta.tick, c: census(w) });

  if (w.meta.tick % SAVE_EVERY === 0 || h.chronicle.length || answered || resolved || uttered || bred || judged || d.petitionsChanged.length || d.grantsChanged.length || d.broodsChanged.length || d.speechesChanged.length || d.designsChanged.length || d.thoughtsChanged.length || asked.length) save(ctx, h, paused);
}
