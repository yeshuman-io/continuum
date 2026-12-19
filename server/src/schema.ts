/** Tables of the Continuum module. */
import { schema, t, table, type InferSchema, type ReducerCtx } from 'spacetimedb/server';

// ------------------------------------------------------------------ tables

/** Singleton row (id = 0): clock and bookkeeping for the whole dish. */
export const world = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    tick: t.u32(),
    nextId: t.u32(),
    ventPhase: t.f32(),
    paused: t.bool(),
    maxGeneration: t.u32(),
    maxParts: t.u32(),
    milestones: t.string(), // JSON string[]
  },
);

/**
 * Fast-changing state of each living being, written every few ticks. Kept as
 * small as possible because every update is logged in full: velocity lives
 * only in the module's memory (clients derive it from movement) and age is
 * world tick minus `genome.born`.
 */
export const being = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    x: t.f32(), y: t.f32(), z: t.f32(),
    energy: t.f32(),
  },
);

/** What a being *is*: written once at birth, never updated. */
export const genome = table(
  { public: true },
  {
    beingId: t.u32().primaryKey(),
    parentId: t.u32(),
    generation: t.u32(),
    born: t.u32(),
    hue: t.f32(),
    dna: t.string(), // JSON Genome, see sim/genome.ts
  },
);

export const food = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    x: t.f32(), y: t.f32(), z: t.f32(),
    energy: t.f32(),
  },
);

/**
 * Building pieces laid by beings. Free-form, not a grid: any position, a
 * rotation quaternion and a size per axis. Written once when laid, deleted
 * when it weathers away, never updated.
 */
export const piece = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    shape: t.string(), // 'block' | 'column' (sim/build.ts)
    x: t.f32(), y: t.f32(), z: t.f32(),
    qx: t.f32(), qy: t.f32(), qz: t.f32(), qw: t.f32(),
    sx: t.f32(), sy: t.f32(), sz: t.f32(),
    hue: t.f32(),
    builderId: t.u32(),
    placed: t.u32(),
    restsOn: t.u32(),
  },
);

/** Notable events: the seed of the NPC-published news feed. */
export const chronicle = table(
  { public: true },
  {
    id: t.u64().primaryKey().autoInc(),
    tick: t.u32(),
    kind: t.string(),
    text: t.string(),
    beingId: t.u32(),
  },
);

/** A census every 5 seconds, for charts. */
export const stat = table(
  { public: true },
  {
    tick: t.u32().primaryKey(),
    population: t.u32(),
    food: t.u32(),
    meanParts: t.f32(),
    maxGeneration: t.u32(),
    species: t.u32(),
    predators: t.u32(),
    producers: t.u32(),
  },
);

/**
 * Intents from higher cognition tiers (decision model, LLM, reasoning model)
 * running outside the tick. Written via the `intend` reducer, consumed by the
 * tick while fresh. Empty in the prototype: only Tier 0 runs.
 */
export const intent = table(
  { public: true },
  {
    beingId: t.u32().primaryKey(),
    thrustX: t.f32(), thrustY: t.f32(), thrustZ: t.f32(),
    reproduce: t.bool(),
    tier: t.u8(),
    expiresTick: t.u32(),
    note: t.string(),
  },
);

/** Drives the tick. */
export const ticker = table(
  {},
  {
    scheduledId: t.u64().primaryKey().autoInc(),
    scheduledAt: t.scheduleAt(),
  },
);

const spacetimedb = schema({ world, being, genome, food, piece, chronicle, stat, intent, ticker });
export default spacetimedb;
export type Ctx = ReducerCtx<InferSchema<typeof spacetimedb>>;

