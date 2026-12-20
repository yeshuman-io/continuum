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
