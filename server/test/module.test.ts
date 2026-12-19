/**
 * Runs the real module against SpacetimeDB's portable datastore (no server needed).
 */
import { describe, expect, it } from 'vitest';
import { createModuleTestHarness, TestAuth } from 'spacetimedb/server/test-utils';
import * as moduleExports from '../src/index';
import spacetimedb from '../src/schema';
import { advance, dropHotWorld, loadWorld, seedWorld } from '../src/dish';
import { decodeGenome } from '../src/sim/index';

function harness() {
  const h = createModuleTestHarness(spacetimedb, moduleExports, { rngSeed: 1234 });
  h.withReducerTx(TestAuth.internal(), (ctx) => seedWorld(ctx));
  return h;
}

describe('continuum module', () => {
  it('pours a dish', () => {
    const h = harness();
    expect(h.db.world.id.find(0)?.tick).toBe(0);
    expect(Number(h.db.being.count())).toBe(24);
    expect(Number(h.db.genome.count())).toBe(24);
    expect(Number(h.db.food.count())).toBeGreaterThan(100);
    for (const g of h.db.genome.iter()) expect(decodeGenome(g.dna).body[0].role).toBe('core');
  });

  it('advances the world and keeps tables consistent', () => {
    const h = harness();
    for (let i = 0; i < 600; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const w = h.db.world.id.find(0)!;
    expect(w.tick).toBe(600);
    const beings = [...h.db.being.iter()].map((b) => b.id).sort();
    const genomes = [...h.db.genome.iter()].map((g) => g.beingId).sort();
    expect(beings).toEqual(genomes);
    expect(w.maxGeneration).toBeGreaterThan(0);
    expect(Number(h.db.stat.count())).toBe(12);
    expect(Number(h.db.chronicle.count())).toBeGreaterThan(1);
  });

  it('saves building pieces and reloads them from the tables', () => {
    const h = harness();
    for (let i = 0; i < 900; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const rows = [...h.db.piece.iter()];
    expect(rows.length).toBeGreaterThan(0);
    dropHotWorld();
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      const w = loadWorld(ctx)!;
      expect([...w.pieces.keys()].sort()).toEqual(rows.map((r) => r.id).sort());
    });
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    for (const r of rows) {
      const p = h.db.piece.id.find(r.id);
      if (p) expect(p).toEqual(r); // pieces are written once and never move
    }
  });

  it('saves planned structures and reloads them with their progress', () => {
    const h = harness();
    let rows = [...h.db.site.iter()];
    for (let i = 0; i < 3000 && !rows.some((r) => r.progress > 0); i += 100) {
      for (let k = 0; k < 100; k++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
      rows = [...h.db.site.iter()];
    }
    expect(rows.some((r) => r.progress > 0)).toBe(true);
    dropHotWorld();
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      const w = loadWorld(ctx)!;
      for (const r of rows) {
        const site = w.sites.get(r.id)!;
        expect(site.progress).toBe(r.progress);
        expect(site.pieceIds).toHaveLength(r.progress);
        expect(JSON.stringify(site.recipe)).toBe(r.recipe);
        for (const id of site.pieceIds) expect(w.pieces.has(id)).toBe(true);
      }
    });
  });

  it('applies an external intent from a higher cognition tier', () => {
    const h = harness();
    const id = [...h.db.being.iter()][0].id;
    const y0 = h.db.being.id.find(id)!.y;
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      ctx.db.intent.insert({ beingId: id, thrustX: 0, thrustY: 1, thrustZ: 0, reproduce: false, tier: 2, expiresTick: 50, note: 'up to the light' });
    });
    for (let i = 0; i < 30; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const b = h.db.being.id.find(id);
    if (b) expect(b.y).toBeGreaterThan(y0);
  });
});
