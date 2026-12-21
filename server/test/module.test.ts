/**
 * Runs the real module against SpacetimeDB's portable datastore (no server needed).
 */
import { describe, expect, it } from 'vitest';
import { createModuleTestHarness, TestAuth } from 'spacetimedb/server/test-utils';
import * as moduleExports from '../src/index';
import spacetimedb from '../src/schema';
import { advance, dropHotWorld, loadWorld, seedWorld } from '../src/dish';
import { decodeGenome, decodeMind, encodeGenome, kindOf, mindDials, setGrantKinds } from '../src/sim/index';

function harness(rngSeed = 1234) {
  const h = createModuleTestHarness(spacetimedb, moduleExports, { rngSeed });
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
    for (const g of h.db.genome.iter()) expect(decodeGenome(g.dna).body.role).toBe('core');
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

  it('lets an outside mind answer a being that is designing, and reloads designs from the tables', () => {
    const h = harness();
    let asked: number | undefined;
    for (let i = 0; i < 2400 && asked === undefined; i++) {
      h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
      asked = [...h.db.design.iter()].find((d) => !d.answered)?.beingId;
    }
    expect(asked).toBeDefined();
    const brief = JSON.parse(h.db.design.beingId.find(asked!)!.brief);
    expect(brief.being).toBe(asked);
    const recipe = { v: 1, root: { op: 'stack', of: [{ op: 'ring', n: 5, r: 2, of: { op: 'piece', shape: 'column', w: 0.5, h: 2, d: 0.5 } }, { op: 'piece', shape: 'dome', w: 1, h: 1, d: 1, fit: true }] } };
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      const row = ctx.db.design.beingId.find(asked!)!;
      ctx.db.design.beingId.update({ ...row, proposal: JSON.stringify({ recipe, name: 'The Bell', note: 'It wanted a roof.', mind: 'test-mind' }) });
    });
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const row = h.db.design.beingId.find(asked!)!;
    expect(row.tier).toBe(2);
    expect(row.mind).toBe('test-mind');
    expect(row.proposal).toBe('');
    expect(JSON.parse(row.recipe)).toMatchObject({ name: 'The Bell', by: asked, tier: 2 });
    expect([...h.db.chronicle.iter()].some((c) => c.kind === 'design' && c.text.includes('“The Bell”'))).toBe(true);
    dropHotWorld();
    const w = h.withReducerTx(TestAuth.internal(), (ctx) => loadWorld(ctx))!;
    expect(w.designs.get(asked!)?.recipe?.name).toBe('The Bell');
  });
  it('lets a language model propose how a parent\'s young is made, keeping only edits that make sense', () => {
    const h = harness();
    for (let i = 0; i < 30; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const parent = [...h.db.being.iter()][0].id;
    const tick = h.db.world.id.find(0)!.tick;
    const rules = { edits: [{ op: 'grow', role: 'armor', shape: 'disc', size: 0.5, pair: false, dir: [0, 1, 0] }], caste: false, why: 'it was hunted: armour for its young' };
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      ctx.db.brood.insert({ beingId: parent, hue: 0.5, asked: tick, generation: 1, brief: JSON.stringify({ v: 1, being: parent, rules }), reply: '', design: '', mind: '', answered: 0, young: 0 });
    });
    dropHotWorld();
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    // junk is cleared and changes nothing
    h.withReducerTx(TestAuth.internal(), (ctx) => { ctx.db.brood.beingId.update({ ...ctx.db.brood.beingId.find(parent)!, reply: JSON.stringify({ edits: [{ op: 'grow', role: 'core' }] }) }); });
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    let row = h.db.brood.beingId.find(parent)!;
    expect(row).toMatchObject({ reply: '', answered: 0, design: '' });
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      ctx.db.brood.beingId.update({ ...ctx.db.brood.beingId.find(parent)!, reply: JSON.stringify({ edits: [{ op: 'grow', role: 'leg', shape: 'capsule', size: 0.5, pair: true, dir: [0.6, -0.8, 0] }], why: 'legs, for the land', mind: 'test-mind' }) });
    });
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    row = h.db.brood.beingId.find(parent)!;
    expect(row.reply).toBe('');
    expect(row.mind).toBe('test-mind');
    expect(JSON.parse(row.design)).toMatchObject({ edits: [{ op: 'grow', role: 'leg', pair: true }], why: 'legs, for the land', mind: 'test-mind' });
    dropHotWorld();
    const w = h.withReducerTx(TestAuth.internal(), (ctx) => loadWorld(ctx))!;
    expect(w.broods!.get(parent)?.design?.why).toBe('legs, for the land');
  });

  it('lets a judging mind answer a petition, keeps the grant in its table, and loads it back into the rules', () => {
    const h = harness();
    for (let i = 0; i < 30; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const tick = h.db.world.id.find(0)!.tick;
    const brief = { v: 1, being: 5, generation: 1, need: 'cold', asks: 'the cold of the heights', life: { cold: 5 }, body: 'core', organs: {}, place: { site: 1, pieces: 8, structure: 'a tower' }, menu: [], granted: [], free: 12 };
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      ctx.db.petition.insert({ id: 1, tick, beingId: 5, hue: 0.3, generation: 1, siteId: 1, x: 2, z: 3, need: 'cold', brief: JSON.stringify(brief), status: 'open', reply: '', answer: '', mind: '', answered: 0, grantId: 0, times: 1 });
    });
    dropHotWorld();
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    // a verdict outside the grammar is cleared and changes nothing
    h.withReducerTx(TestAuth.internal(), (ctx) => { ctx.db.petition.id.update({ ...ctx.db.petition.id.find(1)!, reply: JSON.stringify({ verdict: 'grant', primitive: 'fire' }) }); });
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    expect(h.db.petition.id.find(1)).toMatchObject({ reply: '', status: 'open' });
    h.withReducerTx(TestAuth.internal(), (ctx) => { ctx.db.petition.id.update({ ...ctx.db.petition.id.find(1)!, reply: JSON.stringify({ verdict: 'grant', primitive: 'warm', name: 'frost coat', mind: 'test-judge' }) }); });
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const row = h.db.petition.id.find(1)!;
    expect(row).toMatchObject({ status: 'granted', mind: 'test-judge', grantId: 1 });
    const g = h.db.grant.id.find(1)!;
    expect(g).toMatchObject({ primitive: 'warm', name: 'frost coat', status: 'live', slot: 0, petitioner: 5 });
    // a restart: the grant is read back into the world's rules
    setGrantKinds([]);
    dropHotWorld();
    const w = h.withReducerTx(TestAuth.internal(), (ctx) => loadWorld(ctx))!;
    expect(w.grants!.map((x) => x.name)).toEqual(['frost coat']);
    expect(kindOf('g0')?.primitive).toBe('warm');
    expect([...h.db.chronicle.iter()].some((c) => c.kind === 'petition' && c.text.includes('frost coat'))).toBe(true);
    setGrantKinds([]);
  });

  it('saves what beings remember, and forgets the dead', () => {
    const h = harness();
    for (let i = 0; i < 1200; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const rows = [...h.db.memory.iter()];
    expect(rows.length).toBeGreaterThan(10);
    const living = new Set([...h.db.being.iter()].map((b) => b.id));
    expect(rows.every((r) => living.has(r.beingId))).toBe(true);
    expect(rows.some((r) => decodeMind(r.mind, { x: 0, z: 0 }, 1200).places.length > 0)).toBe(true);
    dropHotWorld();
    const w = h.withReducerTx(TestAuth.internal(), (ctx) => loadWorld(ctx))!;
    const row = rows.find((r) => decodeMind(r.mind, { x: 0, z: 0 }, 1200).places.length > 0)!;
    expect(w.minds!.get(row.beingId)!.places).toEqual(decodeMind(row.mind, { x: 0, z: 0 }, 1200).places);
  });

  it('lets an outside mind answer a being that is unsure what to do, and only with an option it was offered', () => {
    const h = harness(11);
    mindDials.askEvery = 1;
    try {
      // (whether some being in a young world grows a lobe soon is luck, so give every first being one big enough to ask a
      // decision model: what is tested here is the asking and the answering, not whether minds evolve)
      h.withReducerTx(TestAuth.internal(), (ctx) => {
        for (const row of [...ctx.db.genome.iter()]) {
          const g = decodeGenome(row.dna);
          (g.body.kids ??= []).push({ op: 'part', shape: 'sphere', role: 'lobe', size: 0.4, dir: [0, 1, 0.3] });
          ctx.db.genome.beingId.update({ ...row, dna: encodeGenome(g) });
        }
      });
      dropHotWorld();
      const open = () => [...h.db.thought.iter()].find((t) => !t.answered && !t.reply);
      let asked = open();
      for (let i = 0; i < 6000 && !asked; i++) {
        h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
        asked = open();
      }
      expect(asked).toBeDefined();
      // a being takes an answer in words only if its lobe reaches that rung (see mindOf): give this one a large lobe
      h.withReducerTx(TestAuth.internal(), (ctx) => {
        const row = ctx.db.genome.beingId.find(asked!.beingId)!;
        const g = decodeGenome(row.dna);
        (g.body.kids ??= []).push({ op: 'part', shape: 'sphere', role: 'lobe', size: 1, dir: [0, 1, 0.3] });
        ctx.db.genome.beingId.update({ ...row, dna: encodeGenome(g) });
      });
      dropHotWorld();
      const question = JSON.parse(asked!.question);
      expect(question.options.length).toBeGreaterThan(1);
      expect(question.scene).toMatch(/^An Emergent of generation/);
      // an answer that was never on offer is cleared and changes nothing
      h.withReducerTx(TestAuth.internal(), (ctx) => {
        ctx.db.thought.beingId.update({ ...ctx.db.thought.beingId.find(asked!.beingId)!, reply: JSON.stringify({ choice: 'fly:to-the-moon', rung: 2 }) });
      });
      h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
      let row = h.db.thought.beingId.find(asked!.beingId);
      if (!row || row.answered || !h.db.being.id.find(asked!.beingId)) return; // it died or its own choice stood meanwhile
      expect(row.reply).toBe('');
      const choice = question.options[question.options.length - 1].key as string;
      h.withReducerTx(TestAuth.internal(), (ctx) => {
        ctx.db.thought.beingId.update({ ...ctx.db.thought.beingId.find(asked!.beingId)!, reply: JSON.stringify({ choice, rung: 2, sure: 0.8, mind: 'test-mind', note: 'I fed there once.' }) });
      });
      h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
      row = h.db.thought.beingId.find(asked!.beingId)!;
      expect(row).toMatchObject({ choice, rung: 2, mind: 'test-mind', note: 'I fed there once.', reply: '' });
      expect(row.answered).toBeGreaterThan(0);
      expect([...h.db.chronicle.iter()].some((c) => c.kind === 'mind' && c.text.includes('“I fed there once.”'))).toBe(true);
    } finally {
      mindDials.askEvery = 100;
    }
  });
});
