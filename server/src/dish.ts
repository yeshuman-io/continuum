/** Load the world from the database, step it, save it back. */
import {
  census, createWorld, decodeGenome, encodeGenome, step, TICK_SECONDS,
  type Being, type ChronicleEntry, type ExternalIntent, type Genome, type World,
} from './sim/index';
import type { Ctx } from './schema';

export const TICK_MICROS = BigInt(Math.round(TICK_SECONDS * 1_000_000));
const STAT_EVERY = 50;
const CHRONICLE_KEEP = 200;
const STAT_KEEP = 720;

// ------------------------------------------------------------------ genome cache
// A being's genome never changes, so parsed genomes are cached by their text.

const genomeCache = new Map<string, Genome>();
function parseGenome(dna: string): Genome {
  let g = genomeCache.get(dna);
  if (!g) {
    if (genomeCache.size > 4000) genomeCache.clear();
    g = decodeGenome(dna);
    genomeCache.set(dna, g);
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
  };
  for (const b of ctx.db.being.iter()) w.beings.set(b.id, { ...b });
  for (const g of ctx.db.genome.iter()) {
    w.lineage.set(g.beingId, { beingId: g.beingId, parentId: g.parentId, generation: g.generation, born: g.born, genome: parseGenome(g.dna) });
  }
  for (const f of ctx.db.food.iter()) w.food.set(f.id, { ...f });
  return w;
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
  return { id: b.id, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, energy: b.energy, age: b.age };
}

function insertBeing(ctx: Ctx, w: World, id: number) {
  const b = w.beings.get(id)!;
  const l = w.lineage.get(id)!;
  ctx.db.being.insert(beingRow(b));
  const dna = encodeGenome(l.genome);
  genomeCache.set(dna, l.genome);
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
  ctx.db.being.clear();
  ctx.db.genome.clear();
  ctx.db.food.clear();
  ctx.db.chronicle.clear();
  ctx.db.stat.clear();
  ctx.db.intent.clear();
  const w = createWorld(() => ctx.random());
  for (const id of w.beings.keys()) insertBeing(ctx, w, id);
  for (const f of w.food.values()) ctx.db.food.insert({ ...f });
  saveMeta(ctx, w, false);
  record(ctx, [{ tick: 0, kind: 'genesis', text: `A new dish was poured. ${w.beings.size} simple cells drift in the medium.`, beingId: 0 }]);
}


/** One simulation step, loaded from and saved to the database. Exported for tests. */
export function advance(ctx: Ctx) {
  const w = loadWorld(ctx)!;
  const paused = ctx.db.world.id.find(0)!.paused;

  const intents = new Map<number, ExternalIntent>();
  for (const i of ctx.db.intent.iter()) {
    if (i.expiresTick < w.meta.tick + 1) {
      ctx.db.intent.beingId.delete(i.beingId);
      continue;
    }
    intents.set(i.beingId, {
      thrust: [i.thrustX, i.thrustY, i.thrustZ], reproduce: i.reproduce, tier: i.tier,
      note: i.note || undefined, expiresTick: i.expiresTick,
    });
  }

  const d = step(w, () => ctx.random(), intents);

  const born = new Set(d.born);
  for (const id of d.died) {
    ctx.db.being.id.delete(id);
    ctx.db.genome.beingId.delete(id);
    ctx.db.intent.beingId.delete(id);
  }
  for (const id of d.born) insertBeing(ctx, w, id);
  for (const b of w.beings.values()) if (!born.has(b.id)) ctx.db.being.id.update(beingRow(b));
  for (const id of d.foodRemoved) ctx.db.food.id.delete(id);
  for (const id of d.foodAdded) {
    const f = w.food.get(id);
    if (f) ctx.db.food.insert({ ...f });
  }
  saveMeta(ctx, w, paused);
  record(ctx, d.chronicle);

  if (w.meta.tick % STAT_EVERY === 0) {
    const c = census(w);
    ctx.db.stat.insert({ tick: w.meta.tick, ...c });
    const oldest = w.meta.tick - STAT_EVERY * STAT_KEEP;
    if (oldest > 0) ctx.db.stat.tick.delete(oldest);
  }
}

