/**
 * Continuum: the petri dish as a SpacetimeDB module.
 *
 * The database is the world. A scheduled reducer (`tick`) runs ten times a
 * second, loads the world into the pure simulation core (./sim), advances it
 * one step and writes the changes back. Clients subscribe to the tables and
 * only render: they never move a being themselves.
 */
import { ScheduleAt, SenderError, t } from 'spacetimedb/server';
import spacetimedb, { ticker } from './schema';
import { advance, seedWorld, TICK_MICROS } from './dish';
import {
  ACT_COST, ACT_REACH, asActKind, FORMS, LIGHT_GAIN_MAX, LIGHT_MAX, SEA_LEVEL, SHINE_COST, TICK_SECONDS, WORLD_RADIUS,
} from './sim/index';

export default spacetimedb;

// ------------------------------------------------------------------ reducers

export const init = spacetimedb.init((ctx) => {
  seedWorld(ctx);
  ctx.db.ticker.insert({ scheduledId: 0n, scheduledAt: ScheduleAt.interval(TICK_MICROS) });
});

export const tick = spacetimedb.reducer({ onSchedule: ticker }, { timer: ticker.rowType }, (ctx) => {
  if (!ctx.senderAuth.isInternal) throw new SenderError('tick is run by the scheduler only');
  const meta = ctx.db.world.id.find(0);
  if (!meta || meta.paused) return;
  advance(ctx);
});

/** Pour a fresh dish. */
export const reset = spacetimedb.reducer((ctx) => {
  seedWorld(ctx);
});

export const pause = spacetimedb.reducer({ paused: t.bool() }, (ctx, { paused }) => {
  const row = ctx.db.world.id.find(0);
  if (row) ctx.db.world.id.update({ ...row, paused });
});

/**
 * Entry point for the AI worker: a higher cognition tier tells a being what to
 * do for the next `ttlTicks` ticks. Same shape as the Tier 0 Intent.
 */
export const intend = spacetimedb.reducer(
  {
    beingId: t.u32(), thrustX: t.f32(), thrustY: t.f32(), thrustZ: t.f32(),
    reproduce: t.bool(), tier: t.u8(), ttlTicks: t.u32(), note: t.string(),
  },
  (ctx, a) => {
    if (!ctx.db.being.id.find(a.beingId)) throw new SenderError(`no living being #${a.beingId}`);
    const now = ctx.db.world.id.find(0)?.tick ?? 0;
    const row = {
      beingId: a.beingId, thrustX: a.thrustX, thrustY: a.thrustY, thrustZ: a.thrustZ,
      reproduce: a.reproduce, tier: a.tier, expiresTick: now + Math.max(1, Math.min(a.ttlTicks, 600)), note: a.note.slice(0, 280),
    };
    if (ctx.db.intent.beingId.find(a.beingId)) ctx.db.intent.beingId.update(row);
    else ctx.db.intent.insert(row);
  },
);

/**
 * Entry point for a designing mind outside the tick (worker/): answer the
 * brief of a being that is thinking with a plan. The proposal is JSON
 * `{ recipe, name?, note?, mind? }`; the tick checks and clamps the recipe
 * like any other, so nothing sent here can break the world. First answer wins.
 */
export const propose = spacetimedb.reducer({ beingId: t.u32(), proposal: t.string() }, (ctx, { beingId, proposal }) => {
  const row = ctx.db.design.beingId.find(beingId);
  if (!row) throw new SenderError(`#${beingId} is not designing anything`);
  if (row.answered || row.proposal) throw new SenderError(`#${beingId} already has its answer`);
  if (!proposal || proposal.length > 8000) throw new SenderError('a proposal is JSON of at most 8000 characters');
  ctx.db.design.beingId.update({ ...row, proposal });
});

/**
 * Entry point for a mind outside the tick (worker/thinker.mjs): answer a
 * being's open question. The reply is JSON `{ choice, sure?, rung?, mind?, note? }`
 * where `choice` is the key of one of the options the question offered; the
 * tick checks it, so nothing sent here can make a being do what it could not
 * have chosen for itself. `asked` names the question, so a late answer to an
 * old question is refused. First answer wins.
 */
export const resolve = spacetimedb.reducer({ beingId: t.u32(), asked: t.u32(), reply: t.string() }, (ctx, { beingId, asked, reply }) => {
  const row = ctx.db.thought.beingId.find(beingId);
  if (!row || row.asked !== asked) throw new SenderError(`#${beingId} is not asking that`);
  if (row.answered || row.reply) throw new SenderError(`#${beingId} already has its answer`);
  if (!reply || reply.length > 2000) throw new SenderError('a reply is JSON of at most 2000 characters');
  ctx.db.thought.beingId.update({ ...row, reply });
});

/**
 * Entry point for a language model outside the tick (worker/thinker.mjs): put a speaker's words
 * better. The reply is JSON `{ words, mind? }`; the tick cleans the words (one line, at most 240
 * characters) and writes them to the chronicle as the being's own. `asked` names the speech, so a
 * late answer to an old one is refused. First answer wins.
 */
export const utter = spacetimedb.reducer({ beingId: t.u32(), asked: t.u32(), words: t.string() }, (ctx, { beingId, asked, words }) => {
  const row = ctx.db.speech.beingId.find(beingId);
  if (!row || row.asked !== asked) throw new SenderError(`#${beingId} is not speaking`);
  if (row.answered || row.words) throw new SenderError(`#${beingId} already said it`);
  if (!words || words.length > 2000) throw new SenderError('words are JSON of at most 2000 characters');
  ctx.db.speech.beingId.update({ ...row, words });
});

/**
 * Entry point for a language model outside the tick (worker/thinker.mjs): propose how a parent's
 * young should be made. The reply is JSON `{ edits, caste?, why?, mind? }`; the tick keeps only
 * edits of the kinds a parent's own rules could make, clamps them, and passes the young through the
 * same guard as every genome, so nothing sent here can make a body the world could not grow.
 * `asked` names the brood, so a late answer is refused. First answer wins.
 */
export const breed = spacetimedb.reducer({ beingId: t.u32(), asked: t.u32(), reply: t.string() }, (ctx, { beingId, asked, reply }) => {
  const row = ctx.db.brood.beingId.find(beingId);
  if (!row || row.asked !== asked) throw new SenderError(`#${beingId} is not designing a young`);
  if (row.answered || row.reply) throw new SenderError(`#${beingId} already has its design`);
  if (!reply || reply.length > 4000) throw new SenderError('a design is JSON of at most 4000 characters');
  ctx.db.brood.beingId.update({ ...row, reply });
});

/**
 * Entry point for a judging mind outside the tick (worker/thinker.mjs): answer an open petition.
 * The reply is JSON `{ verdict: 'grant' | 'deny' | 'beyond', primitive?, name?, form?, hue?, glow?,
 * power?, why?, spec?, mind? }`; the tick keeps a grant only of a kind from the grammar's menu, cleans
 * every word, and holds it to the same hidden limits as the rules (a free slot, the pace of grants), so
 * nothing sent here can give a being a body or the world a rule it could not have. First answer wins.
 */
export const judge = spacetimedb.reducer({ petitionId: t.u32(), reply: t.string() }, (ctx, { petitionId, reply }) => {
  const row = ctx.db.petition.id.find(petitionId);
  if (!row) throw new SenderError(`no petition #${petitionId}`);
  if (row.status !== 'open' || row.reply) throw new SenderError(`petition #${petitionId} is already answered`);
  if (!reply || reply.length > 2000) throw new SenderError('a verdict is JSON of at most 2000 characters');
  ctx.db.petition.id.update({ ...row, reply });
});

/** At most this many bench questions wait at once, and this many are kept in all. */
const MUSING_OPEN = 12;
const MUSING_KEEP = 60;
const MUSING_WANTS = ['ladder', 'jev', 'haiku'];

/**
 * The Emergent bench's behaviour lab asks a real mind about a being in its own small world. The
 * question is the JSON the world itself writes (sim/mind.ts `Question`); the thinker answers it with
 * the same models, under the bench's own daily caps, through `answer`. Nothing here touches the world.
 */
export const muse = spacetimedb.reducer({ nonce: t.string(), question: t.string(), want: t.string() }, (ctx, { nonce, question, want }) => {
  if (!nonce || nonce.length > 40) throw new SenderError('a nonce is 1 to 40 characters');
  if (!question || question.length > 6000) throw new SenderError('a question is JSON of at most 6000 characters');
  if (!MUSING_WANTS.includes(want)) throw new SenderError(`want is one of ${MUSING_WANTS.join(', ')}`);
  const rows = [...ctx.db.musing.iter()].sort((a, b) => (a.id < b.id ? -1 : 1));
  if (rows.filter((r) => !r.reply).length >= MUSING_OPEN) throw new SenderError('the bench has too many questions waiting: try again in a moment');
  for (const r of rows.slice(0, Math.max(0, rows.length + 1 - MUSING_KEEP))) ctx.db.musing.id.delete(r.id);
  ctx.db.musing.insert({ id: 0n, nonce, question, want, reply: '' });
});

/** The thinker's answer to a bench question (JSON `{ choice, sure, rung, mind, note, … }` or `{ error }`). First answer wins. */
export const answer = spacetimedb.reducer({ id: t.u64(), reply: t.string() }, (ctx, { id, reply }) => {
  const row = ctx.db.musing.id.find(id);
  if (!row) throw new SenderError(`no bench question ${id}`);
  if (row.reply) throw new SenderError(`bench question ${id} already has its answer`);
  if (!reply || reply.length > 4000) throw new SenderError('a reply is JSON of at most 4000 characters');
  ctx.db.musing.id.update({ ...row, reply });
});

// ------------------------------------------------------------------ wayfarers

const finite = (...xs: number[]) => xs.every(Number.isFinite);

/**
 * The most light a wayfarer can have by now: what it had when last counted
 * plus the fastest it could have gathered since. The client keeps the real
 * figure (it depends on where the body has been); this only bounds it.
 */
function lightBy(row: { light: number; lightTick: number }, tick: number) {
  return Math.min(LIGHT_MAX, row.light + Math.max(0, tick - row.lightTick) * TICK_SECONDS * LIGHT_GAIN_MAX);
}

/**
 * A player's client reports where its body is (sim/wayfarer.ts runs the
 * physics there). Called a few times a second while it moves.
 */
export const wander = spacetimedb.reducer(
  { x: t.f32(), y: t.f32(), z: t.f32(), yaw: t.f32(), hue: t.f32(), form: t.u8(), shine: t.bool() },
  (ctx, a) => {
    if (!finite(a.x, a.y, a.z, a.yaw, a.hue)) throw new SenderError('a wayfarer must be somewhere');
    const tick = ctx.db.world.id.find(0)?.tick ?? 0;
    const r = Math.hypot(a.x, a.z), k = r > WORLD_RADIUS ? WORLD_RADIUS / r : 1;
    const at = { x: a.x * k, y: Math.min(Math.max(a.y, 0), SEA_LEVEL + 400), z: a.z * k };
    const old = ctx.db.wayfarer.identity.find(ctx.sender);
    let light = old ? lightBy(old, tick) : LIGHT_MAX;
    // shining since the last report is paid for; with nothing left it goes out
    if (old?.shine) light -= Math.max(0, tick - old.lightTick) * TICK_SECONDS * SHINE_COST;
    const row = {
      identity: ctx.sender, ...at, yaw: a.yaw, hue: a.hue - Math.floor(a.hue), form: Math.min(a.form, FORMS.length - 1),
      shine: a.shine && light > 0, light: Math.max(0, light), lightTick: tick, seen: tick,
    };
    if (old) ctx.db.wayfarer.identity.update(row);
    else ctx.db.wayfarer.insert(row);
  },
);

/**
 * A wayfarer does something to the world (ACT_KINDS in sim/wayfarer.ts). The
 * cost in light is taken here; the next tick carries it out.
 */
export const act = spacetimedb.reducer(
  { kind: t.string(), x: t.f32(), y: t.f32(), z: t.f32(), target: t.u32() },
  (ctx, a) => {
    const kind = asActKind(a.kind);
    if (!kind) throw new SenderError(`no such act: ${a.kind.slice(0, 20)}`);
    const me = ctx.db.wayfarer.identity.find(ctx.sender);
    if (!me) throw new SenderError('only a wayfarer in the world can act');
    if (!finite(a.x, a.y, a.z) || Math.hypot(a.x - me.x, a.y - me.y, a.z - me.z) > ACT_REACH) throw new SenderError('too far from where you are');
    const tick = ctx.db.world.id.find(0)?.tick ?? 0;
    const light = lightBy(me, tick) - ACT_COST[kind];
    if (light < 0) throw new SenderError('not enough light');
    ctx.db.wayfarer.identity.update({ ...me, light, lightTick: tick });
    ctx.db.deed.insert({ id: 0n, wayfarer: ctx.sender, kind, x: a.x, y: a.y, z: a.z, target: a.target, hue: me.hue });
  },
);

/** A player left: their body goes with them. */
export const onDisconnect = spacetimedb.clientDisconnected((ctx) => {
  ctx.db.wayfarer.identity.delete(ctx.sender);
});
