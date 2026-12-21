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

/** What a being *is*: written at birth, and again only if it changes its own body in its life (a graft: see sim/shape.ts). */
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
    shape: t.string(), // one of PIECE_SHAPES (sim/build.ts)
    x: t.f32(), y: t.f32(), z: t.f32(),
    qx: t.f32(), qy: t.f32(), qz: t.f32(), qw: t.f32(),
    sx: t.f32(), sy: t.f32(), sz: t.f32(),
    hue: t.f32(),
    builderId: t.u32(),
    placed: t.u32(),
    restsOn: t.u32(),
  },
);

/**
 * Planned structures: a recipe (a small program that expands into pieces, see
 * sim/recipe.ts), where it stands and how far along it is. Updated when a
 * builder puts energy toward the next piece, not every tick.
 */
export const site = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    x: t.f32(), z: t.f32(),
    yaw: t.f32(),
    hue: t.f32(),
    founderId: t.u32(),
    founded: t.u32(),
    recipe: t.string(), // JSON Recipe
    progress: t.u32(),
    funded: t.f32(),
    lastWorked: t.u32(),
    done: t.u32(),
    pieceIds: t.string(), // JSON number[]
  },
);

/**
 * Plans beings worked out on purpose (sim/design.ts). The tick writes a row
 * with a brief when a being begins to think. A mind outside the tick may answer
 * through the `propose` reducer, which fills `proposal`; the tick then checks
 * it and writes `recipe`. A handful of rows, each written two or three times.
 */
export const design = table(
  { public: true },
  {
    beingId: t.u32().primaryKey(),
    hue: t.f32(),
    asked: t.u32(),
    brief: t.string(), // JSON Brief
    proposal: t.string(), // JSON Proposal as sent by an outside mind; '' if none
    recipe: t.string(), // JSON Recipe; '' while thinking
    tier: t.u8(), // 0 thinking, 1 rules, 2 language model
    mind: t.string(), // 'rules' or the model's name
    note: t.string(),
    answered: t.u32(),
    site: t.u32(),
  },
);

/**
 * Bonds between beings: offspring that stayed joined to their parents
 * (sim/raft.ts). Written once when made, deleted when broken or when either
 * cell dies, never updated. `a` is the older of the two cells (for a bud's
 * bond, the parent).
 */
export const bond = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    a: t.u32(),
    b: t.u32(),
    made: t.u32(), // tick
  },
);

/**
 * What each being remembers and has set out to do (sim/mind.ts): a few places
 * and a goal, as JSON. Written when a memory is made or lost or the goal
 * changes, a few rows at a save, so a row can lag the being by some seconds.
 */
export const memory = table(
  { public: true },
  {
    beingId: t.u32().primaryKey(),
    mind: t.string(), // JSON, see encodeMind
  },
);

/**
 * Questions beings put to minds outside the tick (sim/mind.ts). The tick
 * writes a row when a being's own rules are unsure what to do next. A mind
 * outside (worker/thinker.mjs: a decision model, then a language model) may
 * answer through the `resolve` reducer, which fills `reply`; the tick checks
 * it against the options that were offered. A few rows, each written twice.
 */
export const thought = table(
  { public: true },
  {
    beingId: t.u32().primaryKey(),
    hue: t.f32(),
    asked: t.u32(),
    question: t.string(), // JSON Question: typed state, options, and the scene in words
    local: t.string(), // the option the rules chose at once
    localSure: t.f32(),
    reply: t.string(), // JSON Reply as sent by an outside mind; '' if none
    choice: t.string(), // the option that stands; '' while open
    rung: t.u8(), // 0 rules, 1 decision model, 2 language model, 3 reasoning model
    mind: t.string(), // 'rules' or the model's name
    sure: t.f32(),
    note: t.string(),
    answered: t.u32(),
  },
);

/**
 * Speakers' words (sim/voices.ts). When one of the few beings that speak tells of what it saw,
 * its own words may wait here a few seconds for a language model (worker/thinker.mjs) to put
 * them better, through the `utter` reducer, which fills `words`; if none answers, the being's
 * own words go to the chronicle. A row or two at a time, each written twice.
 */
export const speech = table(
  { public: true },
  {
    beingId: t.u32().primaryKey(),
    hue: t.f32(),
    asked: t.u32(),
    generation: t.u32(),
    event: t.string(), // JSON SpeechEvent: what it tells of, its own words for it, and the facts
    words: t.string(), // JSON reply from a language model ({ words, mind }); '' if none
    said: t.string(), // the words that stand; '' while it waits
    mind: t.string(), // 'rules' or the model's name
    answered: t.u32(),
  },
);

/**
 * Designs parents put to a language model (sim/shape.ts). When a parent with a lobe big enough
 * for language designs its young, the question waits here a few seconds (its life, its body, and
 * what its own rules would change) for a language model (worker/thinker.mjs) to propose edits
 * through the `breed` reducer, which fills `reply`; the tick cleans them and passes the young
 * through the one guard every genome passes. If none answers, its own rules' design stands.
 * A row or two at a time, each written two or three times.
 */
export const brood = table(
  { public: true },
  {
    beingId: t.u32().primaryKey(),
    hue: t.f32(),
    asked: t.u32(),
    generation: t.u32(),
    brief: t.string(), // JSON BroodBrief: its body, its life, its own rules' design, and what may be sent back
    reply: t.string(), // JSON reply from a language model ({ edits, caste, why, mind }); '' if none
    design: t.string(), // JSON design that stands ({ edits, caste, why, mind }); '' while it waits
    mind: t.string(), // 'rules' or the model's name
    answered: t.u32(),
    young: t.u32(), // the young it became; 0 until born
  },
);

/**
 * Petitions to the higher system (sim/petition.ts). A being with a mind or a voice, at a finished
 * structure of its people, asks for what its genome cannot say; the ask is kept here with the facts
 * of its life. A language model (worker/thinker.mjs) may judge it through the `judge` reducer, which
 * fills `reply`; the tick cleans the verdict and holds it to the hidden rules, or the rules judge it
 * if none comes. Open petitions, the latest answered, and the queue of asks beyond the grammar
 * (`status = 'beyond'`, with `answer` saying what new code would be needed: see server/scripts/petitions.ts).
 * A few dozen rows, each written a few times.
 */
export const petition = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    tick: t.u32(),
    beingId: t.u32(),
    hue: t.f32(),
    generation: t.u32(),
    siteId: t.u32(),
    x: t.f32(),
    z: t.f32(),
    need: t.string(),
    brief: t.string(), // JSON PetitionBrief: its life, its body, the place, the menu of kinds, what the world holds
    status: t.string(), // 'open' | 'granted' | 'denied' | 'beyond'
    reply: t.string(), // JSON verdict from a language model; '' if none
    answer: t.string(), // the judge's words: why not, the grant, or what new code an ask beyond the grammar needs
    mind: t.string(), // 'rules' or the model's name
    answered: t.u32(),
    grantId: t.u32(),
    times: t.u32(), // how many times an ask beyond the grammar was made
  },
);

/**
 * Kinds of organ the world was granted (sim/petition.ts, sim/kinds.ts): a name, a look and an effect
 * from a small grammar of primitives, as data. Loaded into the world's rules on start, so they outlive
 * restarts. At most 12 live at once (one per slot); a kind nothing bears for long fades. One row per grant.
 */
export const grant = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    slot: t.u8(),
    tick: t.u32(),
    primitive: t.string(),
    name: t.string(),
    spec: t.string(), // JSON { power, upkeep, look: { hue, form, glow }, need, why }
    petitionId: t.u32(),
    petitioner: t.u32(),
    hue: t.f32(),
    x: t.f32(),
    z: t.f32(),
    mind: t.string(),
    status: t.string(), // 'live' | 'faded'
    bearers: t.u32(),
    peak: t.u32(),
    lineages: t.u32(),
    firstBearer: t.u32(),
    lastBorne: t.u32(),
  },
);

/**
 * The Made (sim/made.ts): structures that walk. A frame raised at a site from a plan with joints wakes
 * as a Made; it walks, basks or feeds at the vents, works for its people, copies itself and wears out.
 * At most a few dozen rows, each rewritten as it moves (with the beings, every few ticks).
 */
export const made = table(
  { public: true },
  {
    id: t.u32().primaryKey(),
    kind: t.string(), // 'hauler' | 'warden' | 'ark'
    plan: t.string(), // JSON recipe: the pieces, with joints, and the `made` spec (power, table, generation)
    x: t.f32(), y: t.f32(), z: t.f32(), // y: the ground it stands on
    heading: t.f32(),
    energy: t.f32(),
    wear: t.f32(), // 0 new; it falls at 1
    hue: t.f32(), // its makers' colour
    lamp: t.string(), // '' blank, or 'core:<id>': the core of one of its people that died by its frame
    born: t.u32(),
    state: t.string(), // its strongest pull, in words
    gen: t.u32(),
    parent: t.u32(), // the Made whose foundry copied it; 0 for a wright's
    data: t.string(), // JSON MadeData: what it carries, home, its frame, what it has done
  },
);

/**
 * Questions from the Emergent bench's behaviour lab (client/src/bench/lab.ts), put to the same minds
 * that answer the world's beings (worker/thinker.mjs), under caps of their own. The page writes a row
 * through `muse` with a nonce of its own making, the thinker answers through `answer`, and the page
 * reads its row back by nonce. Not part of the world: the tick never reads it. A few dozen rows.
 */
export const musing = table(
  { public: true },
  {
    id: t.u64().primaryKey().autoInc(),
    nonce: t.string(), // the asking page's own name for the question
    question: t.string(), // JSON Question, as the world writes them (sim/mind.ts)
    want: t.string(), // which minds: 'ladder' (as the world asks), 'jev' or 'haiku'
    reply: t.string(), // JSON reply from the thinker; '' while open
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

/**
 * Players' bodies in the world (sim/wayfarer.ts). Each client simulates its
 * own body and reports where it is a few times a second through the `wander`
 * reducer; the tick reads these rows so beings can sense wayfarers, and other
 * clients draw them. The row is removed when the client disconnects.
 */
export const wayfarer = table(
  { public: true },
  {
    identity: t.identity().primaryKey(),
    x: t.f32(), y: t.f32(), z: t.f32(),
    yaw: t.f32(),
    hue: t.f32(),
    form: t.u8(), // index into FORMS: stride, swim, glide, fall
    shine: t.bool(),
    light: t.f32(), // what it had left at `lightTick`
    lightTick: t.u32(),
    seen: t.u32(), // tick it last reported
  },
);

/** What wayfarers asked to do (the `act` reducer). The next tick carries each one out and deletes it. */
export const deed = table(
  {},
  {
    id: t.u64().primaryKey().autoInc(),
    wayfarer: t.identity(),
    kind: t.string(), // one of ACT_KINDS
    x: t.f32(), y: t.f32(), z: t.f32(),
    target: t.u32(),
    hue: t.f32(),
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

const spacetimedb = schema({ world, being, genome, food, piece, site, design, bond, memory, thought, speech, brood, petition, grant, made, musing, chronicle, stat, intent, wayfarer, deed, ticker });
export default spacetimedb;
export type Ctx = ReducerCtx<InferSchema<typeof spacetimedb>>;

