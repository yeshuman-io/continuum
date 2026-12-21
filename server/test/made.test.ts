/**
 * The Made: a plan with joints passes its guard, a frame completed at a site wakes (with a core in
 * its lamp if one of its people died by it), a Made walks, pays upkeep and falls to pieces without
 * energy, a hauler takes a loose piece to its people's site, a warden shoves a hunter, a foundry's
 * copy differs from its parent, the table round-trips through the module, and the off switch.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createModuleTestHarness, TestAuth } from 'spacetimedb/server/test-utils';
import * as moduleExports from '../src/index';
import spacetimedb from '../src/schema';
import { advance, dropHotWorld, loadWorld, madeFromRow, madeRow, seedWorld } from '../src/dish';
import {
  climate, copyPlan, createWorld, designMade, groundAt, lendToSite, levelEnough, madeBody, madeGuard, madeOf, madeRules, mulberry32, noteDeath, phenotype, placeMade,
  pieceCost, planOf, poseMade, ventsOf, primordialGenome, resetMadeRules, sanitize, sanitizeRecipe, SEA_LEVEL, setMadeRules, step, stepMade,
  type BodyNode, type Genome, type MadeKind, type MadePower, type Recipe, type Site, type StepDelta, type World,
} from '../src/sim/index';

afterEach(() => resetMadeRules());

function folk(shape: 'block' | 'column' = 'column', hue = 0.3): Genome {
  const g = primordialGenome(mulberry32(4));
  g.hue = hue;
  g.style = { ...g.style, shape, w: 0.8, h: 0.6, d: 0.8 };
  Object.assign(g.behaviour, { seek: 0.5, flee: 0, hunt: 0.4, flock: 0.3, wander: 0, build: 0.6, roam: 0.4 });
  return sanitize(g);
}

function plan(kind: MadeKind, power: MadePower = 'panel', shape: 'block' | 'column' = 'column'): Recipe {
  const g = folk(shape);
  const r = designMade(mulberry32(7), g, phenotype(g), kind, power, 1);
  expect(r).toBeDefined();
  return r!;
}

/** A world with no one in it, to set things into. */
function empty(): World {
  const w = createWorld(mulberry32(5));
  w.beings.clear();
  w.lineage.clear();
  w.food.clear();
  return w;
}

/** A level stretch of dry land (or of seabed), with room around it. */
function flat(dry = true): [number, number] {
  for (let r = 40; r < 400; r += 7) for (let a = 0; a < Math.PI * 2; a += 0.3) {
    const x = Math.sin(a) * r, z = Math.cos(a) * r, g = groundAt(x, z);
    if ((dry ? g > SEA_LEVEL + 1 : g < SEA_LEVEL - 4) && levelEnough(x, z, 12) && levelEnough(x + 6, z, 6)) return [x, z];
  }
  throw new Error('no flat ground');
}

function ticker(w: World) {
  const said: string[] = [];
  const delta = () => ({ piecesAdded: [], piecesRemoved: [], sitesChanged: [], sitesRemoved: [] }) as unknown as StepDelta;
  const say = (_k: string, text: string) => { said.push(text); };
  const once = (key: string) => (w.meta.milestones.includes(key) ? false : (w.meta.milestones.push(key), true));
  const tick = (n = 1) => {
    const d = delta();
    for (let i = 0; i < n; i++) { w.meta.tick++; stepMade(w, d, say, once); }
    return d;
  };
  return { said, tick, delta, once, say };
}

function frameAt(w: World, recipe: Recipe, x: number, z: number, hue = 0.3, founderId = 1): Site {
  const site: Site = { id: w.meta.nextId++, x, z, yaw: 0, hue, founderId, founded: w.meta.tick, recipe, progress: 0, funded: 0, lastWorked: w.meta.tick, done: 0, pieceIds: [] };
  w.sites.set(site.id, site);
  return site;
}

describe('the plan', () => {
  it('a plan with joints passes its guard, in its makers\' own architecture', () => {
    for (const shape of ['block', 'column'] as const) {
      for (const kind of ['hauler', 'warden', 'ark'] as const) {
        const r = plan(kind, 'panel', shape);
        expect(madeGuard(r)).toBeUndefined();
        const b = madeBody(r);
        expect(b.legs.length).toBeGreaterThanOrEqual(2);
        // the legs are in the makers' piece shape; the body rides above them
        for (const l of b.legs) for (const i of l.pieces) expect(b.plan.pieces[i].shape).toBe(shape);
        expect(b.plan.pieces.filter((_, i) => b.legOf[i] < 0).every((p) => p.y >= b.hip - 1e-3)).toBe(true);
        // the joints and the spec survive the guard every recipe goes through
        expect(sanitizeRecipe(JSON.parse(JSON.stringify(r)))).toEqual(r);
      }
    }
    // a people who walk on three legs build tripods
    const g = folk();
    const leg: BodyNode = { op: 'part', shape: 'capsule', role: 'leg', size: 0.4, dir: [0, -1, 0] };
    g.body = { op: 'part', shape: 'sphere', role: 'core', size: 0.8, dir: [0, 0, 0], kids: [leg, { ...leg, dir: [0.8, -0.6, 0] }, { ...leg, dir: [-0.8, -0.6, 0] }] };
    const ph = phenotype(sanitize(g));
    if (ph.roles.leg === 3) expect(madeBody(designMade(mulberry32(1), g, ph, 'hauler', 'panel', 1)!).legs.length).toBe(3);
  });

  it('a building, or a plan without legs, does not pass', () => {
    const building = sanitizeRecipe({ v: 1, root: { op: 'row', n: 3, gap: 0.2, of: { op: 'piece', shape: 'block', w: 1, h: 0.6, d: 1 } } })!;
    expect(madeGuard(building)).toMatch(/building/);
    expect(building.made).toBeUndefined();
    expect(JSON.stringify(building)).not.toMatch(/joint/);
    const legless = sanitizeRecipe({ ...building, made: { kind: 'hauler', power: 'panel', table: {}, gen: 0 } })!;
    expect(madeGuard(legless)).toMatch(/legs/);
    // joints and the spec are clamped like everything else
    const wild = sanitizeRecipe({ v: 1, root: { op: 'piece', shape: 'column', w: 1, h: 1, d: 1, joint: 9 }, made: { kind: 'robot', power: 'panel', table: {}, gen: 0 } })!;
    expect((wild.root as { joint: number }).joint).toBe(0.9);
    expect(wild.made).toBeUndefined();
  });

  it('legs swing and the body rides them', () => {
    const r = plan('hauler');
    const m = { x: 0, y: 0, z: 0, heading: 0.7, recipe: r };
    const a = poseMade(m, 0).map((p) => ({ ...p })), b = poseMade(m, Math.PI / 2);
    expect(a.length).toBe(madeBody(r).plan.pieces.length);
    expect(a.some((p, i) => p.leg >= 0 && Math.hypot(p.x - b[i].x, p.z - b[i].z) > 0.05)).toBe(true);
    for (let i = 0; i < a.length; i++) if (a[i].leg < 0) expect(Math.hypot(a[i].x - b[i].x, a[i].z - b[i].z)).toBeLessThan(1e-6);
  });
});

describe('a Made in the world', () => {
  it('a frame completed at a site wakes, its pieces become its body, and a fresh core of its people goes into its lamp', () => {
    const w = empty(), [x, z] = flat(), t = ticker(w);
    const r = plan('warden');
    const site = frameAt(w, r, x, z);
    t.tick(); // a frame is counted as rising
    expect(madeOf(w).frames).toBe(1);
    // one of its people dies by the frame as it rises
    const g = folk('column', 0.31);
    g.behaviour.hunt = -0.7;
    const id = w.meta.nextId++;
    w.beings.set(id, { id, x: x + 1, y: groundAt(x + 1, z) + 0.5, z, vx: 0, vy: 0, vz: 0, energy: 1, age: 9000 });
    w.lineage.set(id, { beingId: id, parentId: 0, generation: 4, born: 0, genome: g });
    noteDeath(w, id);
    w.beings.delete(id);
    w.lineage.delete(id);
    // kin raise it (here, all at once)
    const d = t.delta();
    lendToSite(w, site, 1000, 2, d);
    expect(site.done).toBeGreaterThan(0);
    const laid = [...site.pieceIds];
    expect(laid.length).toBe(planOf(site).pieces.length);
    const woke = t.tick();
    expect(w.sites.has(site.id)).toBe(false);
    expect(w.made?.size).toBe(1);
    const m = [...w.made!.values()][0];
    expect(m.kind).toBe('warden');
    expect(m.lamp).toBe(`core:${id}`);
    expect(m.recipe.made!.table.hunt).toBeCloseTo(-0.7);
    for (const p of laid) expect(w.pieces.has(p)).toBe(false);
    expect(woke.piecesRemoved).toEqual(expect.arrayContaining(laid));
    expect(t.said.join(' ')).toMatch(/A structure walks/);
    expect(t.said.join(' ')).toMatch(/core in its lamp/);
  });

  it('a frame fed a little at a time is never left with a sliver nobody can pay', () => {
    const w = empty(), [x, z] = flat();
    w.meta.tick = 1; // (a site's done is the tick it was finished)
    const site = frameAt(w, plan('warden'), x, z);
    const d = { piecesAdded: [], piecesRemoved: [], sitesChanged: [], sitesRemoved: [] } as unknown as StepDelta;
    // a builder never gives 0.05 or less, so a sliver like this would stall the site for good
    const first = planOf(site).pieces[0];
    site.funded = pieceCost(first.sx, first.sy, first.sz, first.shape) - 0.03;
    for (let i = 0; i < 4000 && !site.done; i++) lendToSite(w, site, 0.2, 2, d);
    expect(site.done).toBeGreaterThan(0);
    expect(site.pieceIds.length).toBe(planOf(site).pieces.length);
  });

  it('walks, pays upkeep, and without energy wears out and falls to pieces', () => {
    const w = empty(), [x, z] = flat(), t = ticker(w);
    const m = placeMade(w, plan('warden', 'furnace'), x, z, 0.3); // a furnace on dry land earns nothing
    m.data.hx = x + 8; // home is over there
    const e0 = m.energy;
    t.tick(150);
    expect(Math.hypot(m.x - x, m.z - z)).toBeGreaterThan(1.5);
    expect(m.data.walked).toBeGreaterThan(1.5);
    expect(m.y).toBeCloseTo(groundAt(m.x, m.z), 5);
    expect(m.energy).toBeLessThan(e0);
    expect(e0 - m.energy).toBeGreaterThan(madeRules.upkeep * madeBody(m.recipe).pieces * 15 * 0.99);
    // no energy: it falls, and its pieces lie where it stood
    setMadeRules({ starve: 30 });
    m.energy = 0;
    const before = w.pieces.size;
    const d = t.tick(40);
    expect(w.made!.has(m.id)).toBe(false);
    expect(w.pieces.size - before).toBe(madeBody(m.recipe).pieces);
    for (const id of d.piecesAdded) {
      const p = w.pieces.get(id)!;
      expect(Math.hypot(p.x - m.x, p.z - m.z)).toBeLessThan(4);
      expect(p.y - p.sy / 2).toBeCloseTo(groundAt(p.x, p.z), 5);
    }
    expect(madeOf(w).tally.fallen).toBe(1);
  });

  it('panels earn in the light, a furnace at a living vent', () => {
    const w = empty(), [x, z] = flat(), t = ticker(w);
    w.meta.tick = climate.dayTicks ? Math.round(climate.dayTicks / 2) : 0; // noon
    const m = placeMade(w, plan('hauler', 'panel'), x, z, 0.3);
    m.energy = 1;
    t.tick(50);
    expect(m.energy).toBeGreaterThan(1);
    // a furnace at the heart of a living vent
    const v = ventsOf(w).find((vv) => vv.vigour > 0 && !vv.lake)!;
    const f = placeMade(w, plan('ark', 'furnace'), v.x, v.z, 0.3);
    f.energy = 1;
    t.tick(50);
    expect(f.energy).toBeGreaterThan(1 + 50 * 0.1 * madeRules.upkeep * madeBody(f.recipe).pieces);
  });

  it('a hauler takes a loose piece to its people\'s rising structure', () => {
    const w = empty(), [x, z] = flat(), t = ticker(w);
    const site = frameAt(w, sanitizeRecipe({ v: 1, root: { op: 'row', n: 3, gap: 0.2, of: { op: 'piece', shape: 'block', w: 0.8, h: 0.6, d: 0.8 } } })!, x + 9, z);
    const loose = { id: w.meta.nextId++, shape: 'block' as const, x: x - 3, y: groundAt(x - 3, z) + 0.4, z, qx: 0, qy: 0, qz: 0, qw: 1, sx: 1, sy: 0.8, sz: 1, hue: 0.6, builderId: 0, placed: 0, restsOn: 0 };
    w.pieces.set(loose.id, loose);
    const m = placeMade(w, plan('hauler'), x, z, 0.31);
    m.energy = madeBody(m.recipe).capacity;
    for (let i = 0; i < 1500 && !m.data.hauls; i++) { m.energy = madeBody(m.recipe).capacity; t.tick(); }
    expect(w.pieces.has(loose.id)).toBe(false);
    expect(m.data.hauls).toBe(1);
    expect(site.progress + site.funded).toBeGreaterThan(0.5);
    expect(t.said.join(' ')).toMatch(/hauled a piece/);
  });

  it('a warden drives a hunter of another people away from its site', () => {
    const w = empty(), [x, z] = flat(), t = ticker(w);
    const m = placeMade(w, plan('warden'), x, z, 0.3);
    m.energy = madeBody(m.recipe).capacity;
    const g = folk('block', 0.8);
    g.behaviour.hunt = 0.9;
    g.body = { op: 'part', shape: 'sphere', role: 'core', size: 0.8, dir: [0, 0, 0], kids: [{ op: 'part', shape: 'cone', role: 'mouth', size: 0.6, dir: [0, 0, 1] }] };
    const hg = sanitize(g);
    expect(phenotype(hg).bite).toBeGreaterThan(0);
    const id = w.meta.nextId++;
    w.beings.set(id, { id, x: x + 4, y: groundAt(x + 4, z) + 0.6, z, vx: 0, vy: 0, vz: 0, energy: 30, age: 9000 });
    w.lineage.set(id, { beingId: id, parentId: 0, generation: 4, born: 0, genome: hg });
    for (let i = 0; i < 400 && !m.data.drove; i++) t.tick();
    expect(m.data.drove).toBe(1);
    expect(w.beings.get(id)!.energy).toBeCloseTo(30 - madeRules.shove);
    expect(Math.hypot(w.beings.get(id)!.vx, w.beings.get(id)!.vz)).toBeGreaterThan(1);
  });

  it('an ark takes its people\'s young aboard and sets them down on new ground', () => {
    const w = empty(), [x, z] = flat(), t = ticker(w);
    const m = placeMade(w, plan('ark'), x, z, 0.3);
    m.energy = madeBody(m.recipe).capacity;
    const g = folk('column', 0.3);
    const young: number[] = [];
    for (let k = 0; k < 3; k++) {
      const id = w.meta.nextId++, bx = x + 3 + k, bz = z + (k - 1) * 2;
      w.beings.set(id, { id, x: bx, y: groundAt(bx, bz) + 0.4, z: bz, vx: 0, vy: 0, vz: 0, energy: 20, age: 30 });
      w.lineage.set(id, { beingId: id, parentId: 0, generation: 3, born: 0, genome: g });
      young.push(id);
    }
    // a grown stranger is not taken
    const sid = w.meta.nextId++;
    w.beings.set(sid, { id: sid, x: x - 3, y: groundAt(x - 3, z) + 0.4, z, vx: 0, vy: 0, vz: 0, energy: 20, age: 9000 });
    w.lineage.set(sid, { beingId: sid, parentId: 0, generation: 3, born: 0, genome: folk('block', 0.8) });
    let most = 0;
    for (let i = 0; i < 3000 && !m.data.trips; i++) {
      t.tick();
      most = Math.max(most, m.data.riders?.length ?? 0);
      expect(m.data.riders ?? []).not.toContain(sid);
    }
    expect(most).toBe(madeRules.seats);
    expect(m.data.trips).toBe(1);
    expect(m.data.carried).toBe(3);
    expect(Math.hypot(m.x - x, m.z - z)).toBeGreaterThan(8);
    for (const id of young) expect(Math.hypot(w.beings.get(id)!.x - x, w.beings.get(id)!.z - z)).toBeGreaterThan(8);
  });

  it('a foundry copies its plan with errors into a frame it feeds, and the copy wakes as its young', () => {
    const r = plan('hauler');
    const copies = Array.from({ length: 6 }, (_, k) => copyPlan(r, mulberry32(k + 1), 1));
    for (const c of copies) {
      expect(madeGuard(c)).toBeUndefined();
      expect(c.made!.gen).toBe(1);
    }
    expect(copies.some((c) => JSON.stringify(c.root) !== JSON.stringify(r.root))).toBe(true);
    // in the world: full, old enough, it marks out a frame of its own plan and feeds it
    setMadeRules({ copyAge: 0, copyRate: 20 });
    const w = empty(), [x, z] = flat(), t = ticker(w);
    const m = placeMade(w, r, x, z, 0.3);
    for (let i = 0; i < 400 && (w.made!.size < 2); i++) { m.energy = madeBody(m.recipe).capacity; t.tick(); }
    expect(w.made!.size).toBe(2);
    const child = [...w.made!.values()].find((c) => c.id !== m.id)!;
    expect(child.parent).toBe(m.id);
    expect(child.gen).toBe(1);
    expect(m.data.copies).toBe(1);
    expect(madeOf(w).tally.copied).toBe(1);
    expect(t.said.join(' ')).toMatch(/copied itself/);
  });
});

describe('the made table', () => {
  it('a Made round-trips through its row and through the module\'s load and save', () => {
    const w = empty(), [x, z] = flat();
    const m = placeMade(w, plan('ark'), x, z, 0.4, 1.2);
    m.data.riders = [5];
    m.lamp = 'core:9';
    expect(madeFromRow(madeRow(m))).toEqual(JSON.parse(JSON.stringify(m)));
    const h = createModuleTestHarness(spacetimedb, moduleExports, { rngSeed: 7 });
    h.withReducerTx(TestAuth.internal(), (ctx) => seedWorld(ctx));
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    // a Made written into the table joins the running world at its next load
    h.withReducerTx(TestAuth.internal(), (ctx) => { ctx.db.made.insert(madeRow({ ...m, id: 50000 })); });
    dropHotWorld();
    for (let i = 0; i < 6; i++) h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    const row = h.db.made.id.find(50000)!;
    expect(row).toBeDefined();
    expect(JSON.parse(row.plan)).toEqual(JSON.parse(JSON.stringify(m.recipe)));
    dropHotWorld();
    h.withReducerTx(TestAuth.internal(), (ctx) => {
      const back = loadWorld(ctx)!.made!.get(50000)!;
      expect(back).toEqual(madeFromRow(row));
      expect(back.kind).toBe('ark');
    });
    // a reset clears it
    h.withReducerTx(TestAuth.internal(), (ctx) => seedWorld(ctx));
    expect(Number(h.db.made.count())).toBe(0);
  });
});

describe('the off switch', () => {
  it('with on 0 nothing wakes or moves, and until a Made is planned the world runs exactly as with none', () => {
    setMadeRules({ on: 0 });
    const w = empty(), [x, z] = flat();
    const m = placeMade(w, plan('hauler'), x, z, 0.3);
    m.data.hx = x + 10;
    const site = frameAt(w, plan('warden'), x - 10, z);
    lendToSite(w, site, 1000, 2, { piecesAdded: [], piecesRemoved: [], sitesChanged: [], sitesRemoved: [] } as unknown as StepDelta);
    const rng = mulberry32(3);
    for (let i = 0; i < 30; i++) step(w, rng);
    expect(m.x).toBe(x);
    expect(w.sites.has(site.id)).toBe(true);
    // the same world twice, with and without the Made: identical (no wright is due yet)
    const run = (on: number) => {
      setMadeRules({ on });
      const world = createWorld(mulberry32(11)), r2 = mulberry32(11);
      for (let i = 0; i < 700; i++) step(world, r2);
      return JSON.stringify([...world.beings.values()]) + JSON.stringify([...world.pieces.values()]) + JSON.stringify([...world.sites.values()]);
    };
    expect(run(1)).toBe(run(0));
  });
});
