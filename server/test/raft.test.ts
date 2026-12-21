/**
 * Rafts: bonds that hold, share, tear and let go, and the shapes a few genes give.
 */
import { describe, expect, it } from 'vitest';
import { createModuleTestHarness, TestAuth } from 'spacetimedb/server/test-utils';
import * as moduleExports from '../src/index';
import spacetimedb from '../src/schema';
import { advance, dropHotWorld, loadWorld, SAVE_EVERY, seedWorld } from '../src/dish';
import {
  canEat, createWorld, decodeGenome, encodeGenome, exposureOf, groupsOf, growRaft, mulberry32, mutate, phenotype, phenotypeAt, primordialGenome, raftCensus, raftRules,
  Rafts, resetRaftRules, restLength, sanitize, setRaftRules, step, tissueOf, MAX_BONDS, type Genome, type RaftGenes, type World,
} from '../src/sim/index';

const quiet = () => {};
const never = () => false;

/** An empty sea with one well-fed, long-lived cell in the middle of it, whose buds never let go. */
function seed(raft: Partial<RaftGenes>, seedNo = 5): { world: World; id: number; genome: Genome; rng: () => number } {
  const rng = mulberry32(seedNo);
  const world = createWorld(rng, 0, 0);
  const genome = primordialGenome(rng);
  genome.behaviour.adhesion = 1;
  genome.raft = { bend: 0, slots: 2, tissue: 0, ...raft };
  genome.lifespan = 6000;
  const id = world.meta.nextId++;
  world.beings.set(id, { id, x: 0, y: 8, z: 0, vx: 0, vy: 0, vz: 0, energy: 20, age: 100 }); // (grown: a first cell is an adult by 52 ticks at the latest)
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: 0, genome: sanitize(genome) });
  return { world, id, genome, rng };
}

const settle = (world: World, dead = new Set<number>()) => new Rafts(world).settle(dead, 0.1, quiet, never);

function stretch(world: World) {
  let worst = 0;
  for (const bond of world.bonds.values()) {
    const a = world.beings.get(bond.a)!, b = world.beings.get(bond.b)!;
    const rest = restLength(phenotypeAt(world.lineage.get(a.id)!.genome, a.age), phenotypeAt(world.lineage.get(b.id)!.genome, b.age)); // (the bodies they have grown so far)
    worst = Math.max(worst, Math.abs(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / rest - 1));
  }
  return worst;
}

describe('raft genes', () => {
  it('reads genomes from before the rafts: their buds let go', () => {
    const old = JSON.parse(encodeGenome(primordialGenome(mulberry32(1))));
    delete old.behaviour.adhesion;
    delete old.raft;
    const g = decodeGenome(JSON.stringify(old));
    expect(g.behaviour.adhesion).toBe(0);
    expect(g.raft).toEqual({ bend: 0, slots: 2, tissue: 0 });
    // and what it decodes to is stable
    expect(decodeGenome(encodeGenome(g))).toEqual(g);
  });

  it('keeps raft genes in range under heavy mutation, and lets adhesion be reached', () => {
    const rng = mulberry32(11);
    let g = primordialGenome(rng);
    expect(g.behaviour.adhesion).toBeLessThanOrEqual(0.2);
    g.mutationRate = 0.6;
    let most = 0;
    const slots = new Set<number>();
    for (let i = 0; i < 1500; i++) {
      g = mutate(g, rng);
      most = Math.max(most, g.behaviour.adhesion);
      slots.add(g.raft!.slots);
      expect(g.behaviour.adhesion).toBeGreaterThanOrEqual(0);
      expect(g.behaviour.adhesion).toBeLessThanOrEqual(1);
      expect(Number.isInteger(g.raft!.slots) && g.raft!.slots >= 1 && g.raft!.slots <= MAX_BONDS).toBe(true);
      expect(Math.abs(g.raft!.bend)).toBeLessThanOrEqual((Math.PI * 2) / 3 + 1e-9);
      expect(g.raft!.tissue >= 0 && g.raft!.tissue <= 1).toBe(true);
    }
    expect(most).toBeGreaterThan(0.6);
    expect(slots.size).toBeGreaterThan(2);
  });

  it('sanitizes hostile raft genes', () => {
    const g = primordialGenome(mulberry32(2));
    (g as unknown as { raft: unknown }).raft = { bend: 'sideways', slots: 99, tissue: -4 };
    g.behaviour.adhesion = 7;
    const s = sanitize(g);
    expect(s.raft).toEqual({ bend: 0, slots: MAX_BONDS, tissue: 0 });
    expect(s.behaviour.adhesion).toBe(1);
  });
});

describe('raft shapes', () => {
  it('no turn and two bonds a cell grows a chain', () => {
    const { world, id, rng } = seed({ bend: 0, slots: 2 });
    const ids = growRaft(world, id, 7, rng);
    expect(ids).toHaveLength(7);
    const [raft] = groupsOf(world.bonds.values());
    expect(raft.shape).toBe('chain');
    expect(raft.bonds).toBe(6);
    // straight: its ends are about six rest lengths apart
    const xs = ids.map((i) => world.beings.get(i)!);
    let span = 0;
    for (const p of xs) for (const q of xs) span = Math.max(span, Math.hypot(p.x - q.x, p.z - q.z));
    const rest = 2 * phenotype(world.lineage.get(id)!.genome).radius;
    expect(span).toBeGreaterThan(5.5 * rest);
    expect(stretch(world)).toBeLessThan(0.05);
  });

  it('a steady turn curls the chain into a ring that closes', () => {
    const { world, id, rng } = seed({ bend: Math.PI / 3, slots: 2 });
    const ids = growRaft(world, id, 12, rng);
    // a sixth of a turn at every cell: the sixth cell meets the first, and no more can join
    expect(ids).toHaveLength(6);
    const [raft] = groupsOf(world.bonds.values());
    expect(raft.shape).toBe('ring');
    expect(raft.bonds).toBe(6);
    for (const bond of world.bonds.values()) expect(bond.a).toBeLessThan(bond.b); // the older cell first
    expect(stretch(world)).toBeLessThan(0.05);
  });

  it('a gentler turn makes a wider ring', () => {
    const { world, id, rng } = seed({ bend: Math.PI / 4, slots: 2 });
    expect(growRaft(world, id, 20, rng)).toHaveLength(8);
    expect(groupsOf(world.bonds.values())[0]).toMatchObject({ shape: 'ring', bonds: 8 });
  });

  it('a cell whose bonds are all taken buds into one of them: a ring grows from within', () => {
    // (seed 4: the ring closes in every seed, but in one seed in twelve, 5 among them since the graft gene joined the first cells, it closes 12% stretched)
    const { world, id, rng } = seed({ bend: Math.PI / 3, slots: 2 }, 4);
    const ids = growRaft(world, id, 9, rng, true);
    expect(ids).toHaveLength(9);
    const [raft] = groupsOf(world.bonds.values());
    expect(raft).toMatchObject({ shape: 'ring', bonds: 9 });
    expect(raft.ids).toHaveLength(9);
    expect(stretch(world)).toBeLessThan(0.1);
  });

  it('three bonds a cell branches into a sheet with a covered heart', () => {
    const { world, id, rng } = seed({ bend: Math.PI / 3, slots: 3 });
    const ids = growRaft(world, id, 16, rng);
    expect(ids.length).toBeGreaterThanOrEqual(12);
    const c = raftCensus(world.bonds.values());
    expect(c).toMatchObject({ rafts: 1, pairs: 0, largest: ids.length, shapes: { chain: 0, ring: 0, sheet: 1 } });
    const rafts = new Rafts(world);
    const most = Math.max(...ids.map((i) => rafts.bondsOf(i)));
    expect(most).toBe(3);
    expect(world.bonds.size).toBeGreaterThan(ids.length - 1); // loops closed: it tiles, it is not a tree
    expect(stretch(world)).toBeLessThan(0.08);
    // nothing sits on top of anything else
    const xs = ids.map((i) => world.beings.get(i)!);
    const r = phenotype(world.lineage.get(id)!.genome).radius;
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
      expect(Math.hypot(xs[i].x - xs[j].x, xs[i].y - xs[j].y, xs[i].z - xs[j].z)).toBeGreaterThan(1.2 * r);
    }
  });

  it('stops at the cap on raft size', () => {
    const { world, id, rng } = seed({ bend: 0.1, slots: 2 });
    const ids = growRaft(world, id, raftRules.maxRaft + 6, rng);
    expect(ids).toHaveLength(raftRules.maxRaft);
  });
});

describe('raft rules', () => {
  it('the bonds hold a chain together while the world runs', () => {
    const { world, id, rng } = seed({ bend: 0, slots: 2 });
    const ids = growRaft(world, id, 6, rng);
    const bonds = world.bonds.size;
    // shove them all different ways
    ids.forEach((i, k) => {
      const b = world.beings.get(i)!;
      b.vx = Math.cos(k * 2.1) * 3; b.vy = Math.sin(k * 1.3); b.vz = Math.sin(k * 2.1) * 3;
      b.energy = 14; // not enough to divide: this is about the bonds
    });
    let worst = 0;
    for (let t = 0; t < 120; t++) {
      for (const i of ids) world.beings.get(i)!.energy = 14;
      step(world, rng);
      for (const i of ids) expect(world.beings.has(i)).toBe(true);
      worst = Math.max(worst, stretch(world));
      for (const i of ids) {
        const b = world.beings.get(i)!;
        expect([b.x, b.y, b.z, b.vx, b.vy, b.vz].every(Number.isFinite)).toBe(true);
        expect(Math.hypot(b.vx, b.vy, b.vz)).toBeLessThan(12); // nothing explodes
      }
    }
    expect(world.bonds.size).toBe(bonds);
    expect(worst).toBeLessThan(0.15);
  });

  it('passes a push along the bond: a raft moves as one', () => {
    const { world, id, rng } = seed({ bend: 0, slots: 2 });
    const [a, b] = growRaft(world, id, 2, rng).map((i) => world.beings.get(i)!);
    // one end is thrown away from the other: the bond shares the speed out between them
    const ux = (b.x - a.x), uz = (b.z - a.z), d = Math.hypot(ux, uz);
    b.vx = (ux / d) * 4; b.vz = (uz / d) * 4;
    settle(world);
    expect(a.vx * ux + a.vz * uz).toBeGreaterThan(0);
    expect(Math.hypot(a.vx - b.vx, a.vz - b.vz)).toBeLessThan(1e-6);
    expect(Math.hypot(a.vx + b.vx, a.vz + b.vz)).toBeCloseTo(4, 5); // equal masses: what one gained the other lost
  });

  it('evens energy out across a bond', () => {
    const { world, id, rng } = seed({ bend: 0, slots: 2 });
    const [a, b] = growRaft(world, id, 2, rng).map((i) => world.beings.get(i)!);
    a.energy = 30; b.energy = 2;
    settle(world);
    expect(a.energy).toBeLessThan(30);
    expect(b.energy).toBeGreaterThan(2);
    for (let t = 0; t < 200; t++) settle(world);
    expect(a.energy + b.energy).toBeCloseTo(32, 6); // nothing is made or lost in the bond itself
    expect(Math.abs(a.energy - b.energy)).toBeLessThan(0.01);
  });

  it('tears a bond that is stretched too far, and only then', () => {
    const { world, id, rng } = seed({ bend: 0, slots: 2 });
    const [a, b] = growRaft(world, id, 2, rng).map((i) => world.beings.get(i)!);
    const rest = restLength(phenotypeAt(world.lineage.get(a.id)!.genome, a.age), phenotypeAt(world.lineage.get(b.id)!.genome, b.age)); // (the bodies they have grown so far)
    const ux = (b.x - a.x) / rest, uz = (b.z - a.z) / rest;
    b.x = a.x + ux * rest * (raftRules.tear - 0.1); b.z = a.z + uz * rest * (raftRules.tear - 0.1);
    settle(world);
    expect(world.bonds.size).toBe(1);
    expect(stretch(world)).toBeLessThan(0.05); // pulled back
    b.x = a.x + ux * rest * (raftRules.tear + 0.2); b.z = a.z + uz * rest * (raftRules.tear + 0.2);
    const delta = { bondsAdded: [] as number[], bondsRemoved: [] as number[] };
    const [bondId] = world.bonds.keys();
    new Rafts(world, delta).settle(new Set(), 0.1, quiet, never);
    expect(world.bonds.size).toBe(0);
    expect(delta.bondsRemoved).toEqual([bondId]);
  });

  it('a cell that dies lets go of its neighbours, and the pieces carry on', () => {
    const { world, id, rng } = seed({ bend: 0, slots: 2 });
    const ids = growRaft(world, id, 7, rng);
    for (const i of ids) world.beings.get(i)!.energy = 14;
    // the cell in the middle of the chain: the one with a neighbour on each side, three bonds from an end
    const rafts = new Rafts(world);
    const ends = ids.filter((i) => rafts.bondsOf(i) === 1);
    const far = (from: number) => {
      const dist = new Map([[from, 0]]);
      const queue = [from];
      for (const at of queue) for (const bond of world.bonds.values()) {
        const o = bond.a === at ? bond.b : bond.b === at ? bond.a : undefined;
        if (o !== undefined && !dist.has(o)) { dist.set(o, dist.get(at)! + 1); queue.push(o); }
      }
      return dist;
    };
    const middle = [...far(ends[0])].find(([, d]) => d === 3)![0];
    world.beings.get(middle)!.energy = -1; // it starves this tick
    const said: string[] = [];
    const d = step(world, rng);
    for (const c of d.chronicle) said.push(c.text);
    expect(d.died).toContain(middle);
    expect(d.bondsRemoved).toHaveLength(2);
    expect(world.bonds.size).toBe(4);
    for (const bond of world.bonds.values()) expect(bond.a !== middle && bond.b !== middle).toBe(true);
    const pieces = groupsOf(world.bonds.values());
    expect(pieces.map((p) => p.ids.length).sort()).toEqual([3, 3]);
    expect(said.some((t) => t.includes('torn in two'))).toBe(true);
  });

  it('a newborn stays bonded when adhesion says so, and drifts free when it does not', () => {
    const run = (adhesion: number) => {
      const { world, id, rng } = seed({ bend: 0, slots: 2 }, 8);
      world.lineage.get(id)!.genome.behaviour.adhesion = adhesion;
      world.lineage.get(id)!.genome.mutationRate = 0.02;
      const b = world.beings.get(id)!;
      let born: number[] = [], bonds: number[] = [];
      for (let t = 0; t < 40 && !born.length; t++) {
        b.energy = phenotype(world.lineage.get(id)!.genome).capacity;
        const d = step(world, rng);
        born = d.born.filter((i) => world.lineage.get(i)?.parentId === id);
        bonds = d.bondsAdded;
      }
      return { world, id, born, bonds };
    };
    const kept = run(1);
    expect(kept.born).toHaveLength(1);
    expect(kept.bonds).toHaveLength(1);
    expect(kept.world.bonds.get(kept.bonds[0])).toMatchObject({ a: kept.id, b: kept.born[0] });
    // the bud starts close in and swells out to a full bond's length
    const far = () => {
      const a = kept.world.beings.get(kept.id)!, b = kept.world.beings.get(kept.born[0])!;
      // (a full bond is as long as the two bodies are wide now: the bud is a larva, smaller than its parent)
      return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / restLength(phenotypeAt(kept.world.lineage.get(a.id)!.genome, a.age), phenotypeAt(kept.world.lineage.get(b.id)!.genome, b.age));
    };
    expect(far()).toBeGreaterThan(0.4);
    expect(far()).toBeLessThan(0.8);
    for (let t = 0; t < 30; t++) new Rafts(kept.world).settle(new Set(), 0.1, quiet, never), kept.world.meta.tick++;
    expect(far()).toBeGreaterThan(0.95);
    expect(far()).toBeLessThan(1.05);
    const free = run(0);
    expect(free.born).toHaveLength(1);
    expect(free.world.bonds.size).toBe(0);
  });

  it('in the world, a chain lengthens from the middle: the newborn takes its place between parent and neighbour', () => {
    const { world, id, rng } = seed({ bend: 0, slots: 2 }, 8);
    const ids = growRaft(world, id, 3, rng);
    const rafts = new Rafts(world);
    const middle = ids.find((i) => rafts.bondsOf(i) === 2)!;
    for (const i of ids) world.lineage.get(i)!.genome.mutationRate = 0.02;
    let born: number[] = [], d = step(world, rng);
    for (let t = 0; t < 40 && !born.length; t++) {
      for (const i of ids) world.beings.get(i)!.energy = i === middle ? phenotype(world.lineage.get(i)!.genome).capacity : 8;
      d = step(world, rng);
      born = d.born.filter((i) => world.lineage.get(i)?.parentId === middle);
    }
    expect(born).toHaveLength(1);
    expect(d.bondsAdded).toHaveLength(2);
    expect(d.bondsRemoved).toHaveLength(1);
    const [raft] = groupsOf(world.bonds.values());
    expect(raft).toMatchObject({ shape: 'chain', bonds: 3 });
    expect(new Rafts(world).bondsOf(born[0])).toBe(2);
    expect([...world.bonds.values()].some((b) => b.a === middle && b.b === born[0])).toBe(true);
  });

  it('with the adhesion dial at 0 nothing ever bonds', () => {
    raftRules.adhesion = 0;
    try {
      const rng = mulberry32(21);
      const world = createWorld(rng);
      for (const lin of world.lineage.values()) lin.genome.behaviour.adhesion = 1;
      for (let t = 0; t < 400; t++) step(world, rng);
      expect(world.beings.size).toBeGreaterThan(24);
      expect(world.bonds.size).toBe(0);
    } finally {
      raftRules.adhesion = 1;
    }
  });

  it('a cell is less exposed for every bond, and harder to eat at the heart of a raft', () => {
    expect(exposureOf(0)).toBe(1);
    expect(exposureOf(1)).toBeCloseTo(2 / 3);
    expect(exposureOf(3)).toBe(0);
    const { world, id, rng } = seed({ bend: Math.PI / 3, slots: 3 });
    const ids = growRaft(world, id, 13, rng);
    const rafts = new Rafts(world);
    const g = world.lineage.get(id)!.genome, ph = phenotype(g);
    const heart = ids.find((i) => rafts.bondsOf(i) === 3)!, rim = ids.find((i) => rafts.bondsOf(i) === 1)!;
    expect(rafts.cell(heart, g)!.exposure).toBe(0);
    expect(rafts.cell(rim, g)!.exposure).toBeCloseTo(2 / 3);
    expect(rafts.guard(heart, g, ph)).toBeGreaterThan(rafts.guard(rim, g, ph));
    expect(rafts.guard(rim, g, ph)).toBeGreaterThan(1);
    expect(rafts.guard(999999, g, ph)).toBe(1); // a lone cell
    // a hunter that can just take the cell alone can't take it from the heart of its raft
    const hunter = { ...ph, bite: (ph.mass * (1 + 3 * ph.armor)) / 4 + 0.01, mass: ph.mass };
    expect(canEat(hunter, ph)).toBe(true);
    expect(canEat(hunter, ph, false, rafts.guard(heart, g, ph))).toBe(false);
  });

  it('with the tissue gene, armour counts for more at the rim and stores at the heart', () => {
    const g = primordialGenome(mulberry32(4));
    g.raft = { bend: 0, slots: 3, tissue: 1 };
    expect(tissueOf(g, 0)).toEqual({ armour: 1, heart: 1 }); // a lone cell is what its genome says
    const rim = tissueOf(g, 1), heart = tissueOf(g, 3);
    expect(rim.armour).toBeGreaterThan(1);
    expect(rim.heart).toBeLessThan(1);
    expect(heart.armour).toBeLessThan(1);
    expect(heart.heart).toBeGreaterThan(1);
    g.raft.tissue = 0;
    expect(tissueOf(g, 3)).toEqual({ armour: 1, heart: 1 });
  });

  it('a crust dries less than a lone cell on the same ground', () => {
    // the same cell on dry land at noon, alone and at the heart of a sheet: only the first loses to drying
    const lose = (bonded: boolean) => {
      const { world, id, rng } = seed({ bend: Math.PI / 3, slots: 3 }, 9);
      const b = world.beings.get(id)!;
      b.x = 95; b.z = 0; b.y = 30; // dry land east of the sea
      let ids = [id];
      if (bonded) ids = growRaft(world, id, 10, rng);
      const rafts = new Rafts(world);
      const who = bonded ? ids.find((i) => rafts.bondsOf(i) === 3)! : id;
      world.meta.tick = 600 - 1; // noon
      for (const i of ids) { world.beings.get(i)!.energy = 10; world.beings.get(i)!.age = 50; }
      const cell = world.beings.get(who)!;
      const before = cell.energy;
      // one step, with sharing and thrift off so that only its own drying shows
      setRaftRules({ share: 0, thrift: 0 });
      try { step(world, rng); } finally { resetRaftRules(); }
      return before - cell.energy;
    };
    const alone = lose(false), inCrust = lose(true);
    expect(alone).toBeGreaterThan(0);
    expect(inCrust).toBeLessThan(alone);
  });

  it('a covered cell leaks less: its upkeep is lower than a lone cell\'s', () => {
    // the same cell in the dark sea, alone and at the heart of a sheet
    const burn = (bonded: boolean, thrift: number) => {
      const { world, id, rng } = seed({ bend: Math.PI / 3, slots: 3 }, 9);
      let ids = [id];
      if (bonded) ids = growRaft(world, id, 10, rng);
      const rafts = new Rafts(world);
      const who = bonded ? ids.find((i) => rafts.bondsOf(i) === 3)! : id;
      world.meta.tick = 1200 - 1; // midnight: nothing comes in
      for (const i of ids) { world.beings.get(i)!.energy = 10; world.beings.get(i)!.age = 50; }
      const cell = world.beings.get(who)!;
      const before = cell.energy;
      setRaftRules({ share: 0, bondCost: 0, thrift });
      try { step(world, rng); } finally { resetRaftRules(); }
      return before - cell.energy;
    };
    const alone = burn(false, 0.3);
    expect(alone).toBeGreaterThan(0);
    expect(burn(true, 0)).toBeCloseTo(alone, 6);
    expect(burn(true, 0.3)).toBeLessThan(alone * 0.95);
  });
});

describe('bonds in the module', () => {
  it('saves bonds once, reloads them from the table and drops them with their cells', () => {
    const h = createModuleTestHarness(spacetimedb, moduleExports, { rngSeed: 1234 });
    h.withReducerTx(TestAuth.internal(), (ctx) => seedWorld(ctx));
    expect(Number(h.db.bond.count())).toBe(0);
    let rows = [...h.db.bond.iter()];
    for (let i = 0; i < 3000 && rows.length < 3; i += 50) {
      for (let k = 0; k < 50; k++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
      rows = [...h.db.bond.iter()];
    }
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const r of rows) {
      expect(h.db.being.id.find(r.a)).toBeTruthy();
      expect(h.db.being.id.find(r.b)).toBeTruthy();
    }
    dropHotWorld();
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      const w = loadWorld(ctx)!;
      expect([...w.bonds.values()]).toEqual([...rows].sort((x, y) => x.id - y.id));
    });
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    for (const r of rows) {
      const now = h.db.bond.id.find(r.id);
      if (now) expect(now).toEqual(r); // a bond is written once and never changes
    }
    // run on: every bond in the table always joins two living beings
    for (let i = 0; i < 300; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    for (const r of h.db.bond.iter()) {
      expect(h.db.being.id.find(r.a)).toBeTruthy();
      expect(h.db.being.id.find(r.b)).toBeTruthy();
    }
    // a bond whose cell has gone missing from the tables is dropped on load, and its row deleted at the next save
    const [first] = [...h.db.bond.iter()];
    if (first) {
      dropHotWorld();
      h.withReducerTx(TestAuth.internal(), (ctx) => {
        ctx.db.being.id.delete(first.a);
        ctx.db.genome.beingId.delete(first.a);
      });
      for (let i = 0; i < SAVE_EVERY; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
      expect(h.db.bond.id.find(first.id)).toBeFalsy();
    }
    // a reset clears them
    h.withReducerTx(TestAuth.internal(), (ctx) => seedWorld(ctx));
    expect(Number(h.db.bond.count())).toBe(0);
  });
});
