/**
 * The later organs: one small scene for each rule, and each dial switching its organ off.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  acceptThought, AIR_DENSITY, aloft, CognitionTier, createWorld, decodeGenome, encodeGenome, groundAt, mindFor, mindOf, mulberry32, NEW_ORGANS, ORGAN_ROLES, OrganTick,
  organRules, phenotype, phenotypeAt, pickRole, primordialGenome, reflexDecider, resetOrganRules, sanitize, SEA_LEVEL, setOrganRules, slopeAt, step,
  type BodyNode, type Genome, type Percept, type Role, type World,
} from '../src/sim/index';

afterEach(() => resetOrganRules());

const quiet = () => {};
const never = () => false;

/** A first cell with these parts on its core, these urges, and a long life. */
function body(kids: BodyNode[], hue = 0.3, behaviour: Partial<Genome['behaviour']> = {}): Genome {
  const g = primordialGenome(mulberry32(9));
  g.hue = hue;
  g.body = { op: 'part', shape: 'sphere', role: 'core', size: 0.9, dir: [0, 0, 0], kids };
  Object.assign(g.behaviour, { adhesion: 0, wander: 0, climb: 0, ashore: 0, roam: 0 }, behaviour);
  g.lifespan = 6000;
  return sanitize(g);
}
const part = (role: Role, size = 0.5, dir: [number, number, number] = [0, 1, 0], shape: 'sphere' | 'capsule' | 'disc' = 'sphere'): BodyNode =>
  ({ op: 'part', shape, role, size, dir });

function empty(): { world: World; rng: () => number } {
  const rng = mulberry32(3);
  return { world: createWorld(rng, 0, 0), rng };
}
/** Put a being in the world, grown (or as old as `age`). */
function put(world: World, g: Genome, x: number, y: number, z: number, energy = 20, age = 500, v: [number, number, number] = [0, 0, 0]): number {
  const id = world.meta.nextId++;
  world.beings.set(id, { id, x, y, z, vx: v[0], vy: v[1], vz: v[2], energy, age });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 1, born: 0, genome: g });
  return id;
}
/** The organs' view of the world this tick, as `step()` makes it. */
function organs(world: World) {
  const bodies = new Map([...world.beings.values()].map((b) => {
    const genome = world.lineage.get(b.id)!.genome;
    return [b.id, { genome, pheno: phenotypeAt(genome, b.age) }] as const;
  }));
  return new OrganTick(world, bodies, world.meta.tick, quiet, never);
}
function percept(id: number): Percept {
  return { tick: 1, self: { id, energy: 10, capacity: 40, age: 500, lifespan: 6000, depth: 0.5, light: 1, ground: 3, sheltered: false, land: false, uphill: [0, 0, 0] }, food: [], beings: [], pieces: [] };
}
const sense = (world: World, id: number) => {
  const b = world.beings.get(id)!, g = world.lineage.get(id)!.genome, ph = phenotypeAt(g, b.age);
  const p = percept(id);
  organs(world).sense(b, g, ph, p, ph.sight);
  return p;
};
/** Somewhere a little above the sea, on gentle ground. */
function shore(): [number, number] {
  for (let a = 0; a < Math.PI * 2; a += 0.3) {
    for (let r = 30; r < 140; r += 0.5) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r, g = groundAt(x, z), s = slopeAt(x, z);
      if (g > SEA_LEVEL + 0.6 && g < SEA_LEVEL + 2 && Math.hypot(s[0], s[1]) < 0.15) return [x, z];
    }
  }
  throw new Error('no shore');
}

const EYES = [part('eye', 0.5, [0.5, 0.3, 0.8]), part('eye', 0.5, [-0.5, 0.3, 0.8])];

describe('the later organs in the genome', () => {
  it('are reached by mutation like any organ, the later seven more rarely', () => {
    const rng = mulberry32(1), seen = new Map<string, number>();
    for (let i = 0; i < 14000; i++) { const r = pickRole(rng); seen.set(r, (seen.get(r) ?? 0) + 1); }
    for (const r of ORGAN_ROLES) expect(seen.get(r) ?? 0).toBeGreaterThan(0);
    expect(seen.get('lantern')!).toBeLessThan(seen.get('mouth')! * 0.7);
  });

  it('old genomes decode as they were, and a new organ survives saving', () => {
    // a body from before version 3 (a flat list) and one from before the new organs
    const old = decodeGenome(JSON.stringify({ v: 2, hue: 0.4, body: [{ shape: 'sphere', role: 'core', size: 1, parent: -1, dir: [0, 0, 0] }, { shape: 'cone', role: 'flagellum', size: 0.5, parent: 0, dir: [0, 0, -1] }], behaviour: {}, style: {} }));
    expect(old.body.kids?.map((k) => k.op === 'part' && k.role)).toEqual(['flagellum']);
    const ph = phenotype(old);
    expect([ph.lantern, ph.hearing, ph.voice, ph.grip, ph.float, ph.root, ph.lobe]).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(ph.density).toBeGreaterThanOrEqual(0.8);
    // a role nobody knows becomes a store, as before
    const odd = decodeGenome(JSON.stringify({ ...JSON.parse(encodeGenome(old)), body: { op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0], kids: [{ op: 'part', shape: 'sphere', role: 'wing', size: 0.5, dir: [1, 0, 0] }] } }));
    expect(odd.body.kids![0]).toMatchObject({ role: 'store' });
    const g = body(NEW_ORGANS.map((r, i) => part(r, 0.4, [Math.cos(i), 0.2, Math.sin(i)])));
    const back = decodeGenome(encodeGenome(g));
    expect(back.body.kids!.map((k) => k.op === 'part' && k.role)).toEqual([...NEW_ORGANS]);
    const all = phenotype(back);
    for (const k of ['lantern', 'hearing', 'voice', 'grip', 'float', 'root', 'lobe'] as const) expect(all[k]).toBeGreaterThan(0);
  });

  it('each costs upkeep', () => {
    const bare = phenotype(body([])).upkeep;
    for (const r of NEW_ORGANS) expect(phenotype(body([part(r)])).upkeep).toBeGreaterThan(bare + 0.03);
  });
});

describe('lantern', () => {
  it('is seen from beyond sight, by kin and by hunters, and not when switched off', () => {
    const { world } = empty();
    const watcher = put(world, body(EYES, 0.3), 0, 8, 0);
    const range = phenotype(world.lineage.get(watcher)!.genome).sight;
    const lamp = put(world, body([part('lantern', 0.5)], 0.31), range + 6, 8, 0);
    const p = sense(world, watcher);
    expect(p.lantern).toMatchObject({ kin: true, dist: range + 6 });
    // kin gather at a light: the reflexes swim toward it
    const g = world.lineage.get(watcher)!.genome;
    g.behaviour.flock = 1;
    expect(reflexDecider.decide(p, g, mulberry32(1)).thrust[0]).toBeGreaterThan(0.2);
    // a body with no lantern at the same place is not seen
    world.lineage.get(lamp)!.genome = body([part('store', 0.5)], 0.31);
    expect(sense(world, watcher).lantern).toBeUndefined();
    world.lineage.get(lamp)!.genome = body([part('lantern', 0.5)], 0.31);
    setOrganRules({ lantern: 0 });
    expect(sense(world, watcher).lantern).toBeUndefined();
  });

  it('lights the dark, so eyes near it still see', () => {
    const { world } = empty();
    const watcher = put(world, body(EYES), 0, 1, 0);
    const b = world.beings.get(watcher)!, ph = phenotype(world.lineage.get(watcher)!.genome);
    const dark = organs(world).sight(b, ph, 0, false);
    expect(organs(world).sight(b, ph, 1, false)).toBeCloseTo(ph.sight);
    expect(dark).toBeLessThan(ph.sight * 0.8);
    put(world, body([part('lantern', 0.6)]), 2, 1, 0);
    expect(organs(world).sight(b, ph, 0, false)).toBeGreaterThan(dark + 1);
    setOrganRules({ darkSight: 1 });
    expect(organs(world).sight(b, ph, 0, false)).toBeCloseTo(ph.sight);
  });
});

describe('ear', () => {
  it('hears a mover it cannot see, and not a still one', () => {
    const { world } = empty();
    const listener = put(world, body([part('ear', 0.5, [1, 0.2, 0], 'disc')]), 0, 8, 0);
    const ph = phenotype(world.lineage.get(listener)!.genome);
    expect(ph.hearing).toBeGreaterThan(ph.sight + 5);
    const mover = put(world, body([part('flagellum', 0.6, [0, 0, -1])]), ph.sight + 4, 8, 0, 20, 500, [0, 0, 3]);
    const p = sense(world, listener);
    expect(p.heard?.dist).toBeCloseTo(ph.sight + 4);
    expect(p.heard!.offset[0]).toBeGreaterThan(0);
    // still, it makes no sound
    const m = world.beings.get(mover)!;
    m.vz = 0;
    expect(sense(world, listener).heard).toBeUndefined();
    // a body with no ear hears nothing
    m.vz = 3;
    world.lineage.get(listener)!.genome = body([part('store', 0.5)]);
    expect(sense(world, listener).heard).toBeUndefined();
    world.lineage.get(listener)!.genome = body([part('ear', 0.5, [1, 0.2, 0], 'disc')]);
    setOrganRules({ ear: 0 });
    expect(sense(world, listener).heard).toBeUndefined();
  });

  it('turns from what sounds big, toward what sounds small', () => {
    const g = body([]);
    g.behaviour.flee = 1; g.behaviour.hunt = 1;
    const p = percept(1);
    p.heard = { offset: [10, 0, 0], dist: 10, loud: 1, bigger: true };
    expect(reflexDecider.decide(p, g, mulberry32(1)).thrust[0]).toBeLessThan(0);
    p.heard = { offset: [10, 0, 0], dist: 10, loud: 0.5, bigger: false };
    expect(reflexDecider.decide(p, g, mulberry32(1)).thrust[0]).toBeGreaterThan(0);
  });
});

describe('voice', () => {
  it('calls out over plenty, at a price, and kin with ears hear it; kin without do not', () => {
    const { world, rng } = empty();
    const caller = put(world, body([part('voice', 0.5)], 0.3, { splitAt: 0.95 }), 0, 0.9, 0, 39);
    const ph = phenotype(world.lineage.get(caller)!.genome);
    const deaf = put(world, body([part('store', 0.4)], 0.31), 18, 8, 0);
    const listener = put(world, body([part('ear', 0.5, [1, 0.2, 0], 'disc')], 0.31), 20, 8, 0);
    for (let i = 0; i < 40 && !world.organs?.calls.length; i++) {
      // food keeps arriving at its mouth
      world.food.set(world.meta.nextId, { id: world.meta.nextId++, x: 0, y: 0.9, z: 0, energy: 1 });
      world.beings.get(caller)!.energy = ph.capacity * 0.9;
      step(world, rng);
    }
    const call = world.organs!.calls[0];
    expect(call).toMatchObject({ kind: 'food', caller, hue: 0.3 });
    expect(world.organs!.tally.foodCalls).toBe(1);
    const heard = sense(world, listener);
    expect(heard.calls?.[0]).toMatchObject({ kind: 'food', kin: true });
    expect(sense(world, deaf).calls).toBeUndefined();
    // a kin that hears a call of plenty goes to it
    const g = world.lineage.get(listener)!.genome;
    g.behaviour.seek = 1;
    expect(reflexDecider.decide(heard, g, mulberry32(1)).thrust[0]).toBeLessThan(-0.2);
    setOrganRules({ voice: 0 });
    expect(sense(world, listener).calls).toBeUndefined();
  });

  it('an alarm sends kin away from it; a stranger hears only the calls of plenty', () => {
    const { world } = empty();
    const listener = put(world, body([part('ear', 0.5, [1, 0.2, 0], 'disc')], 0.3), 0, 8, 0);
    world.organs = undefined;
    const o = organs(world).mem;
    o.calls.push({ kind: 'alarm', strength: 0.25, hue: 0.31, x: 10, y: 8, z: 0, range: 30, caller: 999, made: 0, until: 100 });
    const p = sense(world, listener);
    expect(p.calls).toEqual([{ kind: 'alarm', offset: [10, 0, 0], dist: 10, kin: true }]);
    const g = world.lineage.get(listener)!.genome;
    g.behaviour.flee = 1;
    expect(reflexDecider.decide(p, g, mulberry32(1)).thrust[0]).toBeLessThan(-0.2);
    o.calls[0].hue = 0.8;
    expect(sense(world, listener).calls).toBeUndefined();
    o.calls[0].kind = 'food';
    expect(sense(world, listener).calls).toEqual([{ kind: 'food', offset: [10, 0, 0], dist: 10, kin: false }]);
  });

  it('a voice hears calls without ears, but only nearer', () => {
    const { world } = empty();
    const voiced = put(world, body([part('voice', 0.5)], 0.3), 0, 8, 0);
    world.organs = undefined;
    const o = organs(world).mem;
    o.calls.push({ kind: 'alarm', strength: 0.25, hue: 0.31, x: 12, y: 8, z: 0, range: 30, caller: 999, made: 0, until: 100 });
    expect(sense(world, voiced).calls).toEqual([{ kind: 'alarm', offset: [12, 0, 0], dist: 12, kin: true }]);
    o.calls[0].x = 26; // beyond what a voice alone hears, inside the call's range
    expect(sense(world, voiced).calls).toBeUndefined();
  });
});

describe('grip', () => {
  it('carries a nutrient instead of eating it when full, and hands it to hungry kin it touches', () => {
    const { world, rng } = empty();
    const g = body([part('grip', 0.5, [0, -0.3, 1], 'capsule')], 0.3);
    const ph = phenotype(g);
    const carrier = put(world, g, 0, ph.radius, 0, ph.capacity * 0.97);
    const kinG = body([part('store', 0.4)], 0.31);
    const kin = put(world, kinG, 3, phenotype(kinG).radius, 0, 2);
    const food = world.meta.nextId++;
    world.food.set(food, { id: food, x: 0, y: ph.radius, z: 0, energy: 5 });
    step(world, rng);
    expect(world.organs!.held.get(carrier)).toBe(5);
    expect(world.food.has(food)).toBe(false);
    const before = world.beings.get(kin)!.energy;
    // it comes to its kin's side
    const c = world.beings.get(carrier)!, k = world.beings.get(kin)!;
    c.x = k.x - (ph.radius + phenotype(kinG).radius) * 0.9; c.z = k.z;
    step(world, rng);
    expect(world.organs!.held.has(carrier)).toBe(false);
    expect(world.beings.get(kin)!.energy).toBeGreaterThan(before + 4);
    expect(world.organs!.tally).toMatchObject({ carried: 1, given: 1 });
  });

  it('holds on: a gripping body on the ground is not pushed aside; and it builds cheaper, from further off', () => {
    const run = (grip: boolean) => {
      const { world, rng } = empty();
      const g = body([part(grip ? 'grip' : 'store', 0.5, [0, -0.3, 1], 'capsule')]);
      const ph = phenotype(g);
      const id = put(world, g, 0, ph.radius, 0);
      put(world, body([part('store', 0.5)], 0.8), 0.6, ph.radius, 0);
      for (let i = 0; i < 10; i++) step(world, rng);
      return Math.abs(world.beings.get(id)!.x);
    };
    expect(run(true)).toBeLessThan(0.01);
    expect(run(false)).toBeGreaterThan(0.05);
    setOrganRules({ grip: 0 });
    expect(run(true)).toBeGreaterThan(0.05);
  });
});

describe('float', () => {
  it('a body that is a third gas or more rises out of the water into the air and drifts; one without does not', () => {
    const fly = (kids: BodyNode[]) => {
      const { world, rng } = empty();
      const id = put(world, body(kids), 0, 6, 0);
      for (let i = 0; i < 150; i++) step(world, rng);
      return { b: world.beings.get(id)!, ph: phenotype(world.lineage.get(id)!.genome), world };
    };
    const up = fly([part('float', 1.3)]);
    expect(up.ph.density).toBeLessThan(AIR_DENSITY);
    expect(up.b.y - up.ph.radius).toBeGreaterThan(SEA_LEVEL + 1);
    expect(aloft(up.b, up.ph)).toBe(true);
    expect(Math.hypot(up.b.x, up.b.z)).toBeGreaterThan(5); // carried by the wind
    const small = fly([part('float', 0.5)]); // some gas: it bobs at the surface
    expect(small.ph.density).toBeGreaterThan(AIR_DENSITY);
    expect(small.b.y).toBeLessThan(SEA_LEVEL + small.ph.radius);
    const none = fly([part('store', 1.3)]);
    expect(none.b.y).toBeLessThan(SEA_LEVEL);
    setOrganRules({ float: 0 });
    const off = fly([part('float', 1.3)]);
    expect(off.b.y - off.ph.radius).toBeLessThan(SEA_LEVEL);
  });
});

describe('root', () => {
  const rooted = () => body([part('root', 0.6, [0, -1, 0], 'capsule'), part('store', 0.4)]);

  it('a grown body on wet ground takes root: it stays put under a push and draws from the ground, while a larva of the same genome moves', () => {
    const [x, z] = shore();
    const run = (age: number, rule = 1) => {
      setOrganRules({ root: rule });
      const { world, rng } = empty();
      const g = rooted();
      const ph = phenotypeAt(g, age);
      const id = put(world, g, x, groundAt(x, z) + ph.radius, z, 10, age, [2, 0, 0]);
      const e0 = world.beings.get(id)!.energy;
      for (let i = 0; i < 20; i++) step(world, rng);
      const b = world.beings.get(id)!;
      return { moved: Math.hypot(b.x - x, b.z - z), gained: b.energy - e0 };
    };
    const adult = run(500), larva = run(0), off = run(500, 0);
    expect(adult.moved).toBeLessThan(1e-6);
    expect(larva.moved).toBeGreaterThan(0.1);
    expect(off.moved).toBeGreaterThan(0.1);
    // roots draw from the wet ground, day and night: the rooted adult ends better off than the same body unrooted
    expect(adult.gained).toBeGreaterThan(off.gained + 0.5);
  });

  it('a hungry rooted body lets go after a while', () => {
    const [x, z] = shore();
    const { world, rng } = empty();
    const g = rooted();
    const ph = phenotype(g);
    const id = put(world, g, x, groundAt(x, z) + ph.radius, z, ph.capacity * 0.1);
    for (let i = 0; i < organRules.rootPatience + 5; i++) { step(world, rng); world.beings.get(id)!.energy = ph.capacity * 0.1; }
    expect(world.organs!.loose.has(id)).toBe(true);
    expect(world.organs!.tally.uprooted).toBe(1);
  });
});

describe('lobe', () => {
  it('more lobe, more remembered places and higher rungs; none, only home and the reflexes', () => {
    expect(mindOf(body([]))).toEqual({ slots: 1, rung: CognitionTier.Reflex });
    const small = mindOf(body([part('lobe', 0.3)]));
    expect(small.rung).toBe(CognitionTier.DecisionModel);
    expect(small.slots).toBeGreaterThanOrEqual(2);
    const large = mindOf(body([part('lobe', 0.7)]));
    expect(large.rung).toBe(CognitionTier.Language);
    expect(large.slots).toBeGreaterThan(small.slots);
    const huge = mindOf(body([part('lobe', 1), part('lobe', 1, [0, 1, -0.5])]));
    expect(huge).toEqual({ slots: 8, rung: CognitionTier.Reasoning });
    setOrganRules({ lobe: 0 });
    expect(mindOf(body([part('lobe', 1)]))).toEqual({ slots: 1, rung: CognitionTier.Reflex });
  });

  it('a mind of one place keeps its home and nothing else', () => {
    const { world, rng } = empty();
    for (let i = 0; i < 6; i++) put(world, body([part('flagellum', 0.5, [0, 0, -1])]), i * 3, 5, 0);
    for (let i = 0; i < 400; i++) step(world, rng);
    // (a grandchild may have grown a lobe by then, and with it room for more)
    const plain = [...(world.minds ?? [])].filter(([id]) => { const l = world.lineage.get(id); return !!l && mindOf(l.genome).slots === 1; });
    expect(plain.length).toBeGreaterThan(0);
    for (const [, m] of plain) expect(m.places.every((p) => p.kind === 'home')).toBe(true);
  });

  it('a small lobe takes an outside mind’s choice only as high as it reaches, and none without a lobe', () => {
    const { world } = empty();
    const id = put(world, body([part('lobe', 0.3)]), 0, 5, 0);
    const mind = mindFor(world, world.beings.get(id)!);
    mind.places = [{ kind: 'plenty', x: 40, y: 5, z: 0, strength: 0.8, tick: 0 }];
    const ask = () => ({
      beingId: id, hue: 0.3, asked: 0, local: 'here', localSure: 0.5, choice: '', rung: CognitionTier.Reflex, mind: '', sure: 0, note: '', answered: 0,
      question: { state: {} as never, scene: '', options: [{ key: 'here', label: 'Carry on around here', score: 0.5 }, { key: 'return:0', label: 'Go back', score: 0.5 }] },
    });
    const t = ask();
    expect(acceptThought(world, t, { choice: 'return:0', rung: 2, note: 'I fed there.' }, { say: quiet, once: never, changed: quiet })).toBe(true);
    expect(t).toMatchObject({ rung: CognitionTier.DecisionModel, note: '' });
    world.lineage.get(id)!.genome = body([]);
    expect(acceptThought(world, ask(), { choice: 'here', rung: 1 }, { say: quiet, once: never, changed: quiet })).toBe(false);
  });
});
