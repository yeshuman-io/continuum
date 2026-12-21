/**
 * Petitions: who may petition and where, the hidden rules' answers, grants as kinds (a role any
 * lineage can come to grow), the first bearer, the queue of asks beyond the grammar, grants kept
 * across a restart, and the off switch.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  acceptVerdict, canEat, canPetition, createWorld, decodeGenome, encodeGenome, express, firstBearer, GRANT_ROLES, grantKinds, kindOf, layout, liveGrantRoles,
  mulberry32, mutate, NEED_GRANTS, petitionLook, petitionOf, petitionRules, phenotype, pickRole, primordialGenome, PRIMITIVES, resetPetitionRules, rule,
  rulesVerdict, sanitize, scanGrants, setGrantKinds, setPetitionRules, step, stepPetitions, syncGrants, upkeepBill,
  type BodyNode, type Genome, type Grant, type Need, type Petition, type PetitionPlace, type Site, type Troubles, type World,
} from '../src/sim/index';

afterEach(() => { resetPetitionRules(); setGrantKinds([]); });

const lobe: BodyNode = { op: 'part', shape: 'sphere', role: 'lobe', size: 0.5, dir: [0, 0.5, 0.85] };
const tail: BodyNode = { op: 'part', shape: 'cone', role: 'flagellum', size: 0.5, dir: [0, 0, -1] };

function body(kids: BodyNode[], petition = 1): Genome {
  const g = primordialGenome(mulberry32(9));
  g.hue = 0.3;
  g.body = { op: 'part', shape: 'sphere', role: 'core', size: 0.9, dir: [0, 0, 0], kids };
  Object.assign(g.behaviour, { adhesion: 0, mate: 0, graft: 0, petition });
  g.lifespan = 6000;
  delete g.recipe;
  return sanitize(g);
}

function put(world: World, g: Genome, x = 0, z = 0, energy = 30): number {
  const id = world.meta.nextId++;
  world.beings.set(id, { id, x, y: 10, z, vx: 0, vy: 0, vz: 0, energy, age: 3000 });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 3, born: 0, genome: g });
  return id;
}

const site = (hue: number, x = 0, z = 0): Site => ({
  id: 77, x, z, yaw: 0, hue, founderId: 1, founded: 0, recipe: { v: 1, name: 'the Test Tower', root: { op: 'piece' } } as never,
  progress: 2, funded: 0, lastWorked: 0, done: 10, pieceIds: [1, 2, 3, 4, 5, 6],
});
const none: Troubles = { dark: false, shaded: false, cold: false, dry: false, hunted: false, unfed: false, stone: false, sunk: false, crowded: false };
const say = () => {};
const once = () => true;

/** Look at a being's troubles `n` times with these troubles; returns what it paid each time. */
function looks(world: World, id: number, troubles: Partial<Troubles>, places: PetitionPlace[], n = 8): number[] {
  const b = world.beings.get(id)!, lin = world.lineage.get(id)!, ph = phenotype(lin.genome);
  const paid: number[] = [];
  for (let i = 0; i < n; i++) {
    world.meta.tick += 50;
    paid.push(petitionLook(world, b, lin, ph, { ...none, ...troubles }, places, () => 0.01, say, once));
  }
  return paid;
}

function openPetition(world: World, need: Need, pieces = 6): Petition {
  const p: Petition = {
    id: petitionOf(world).nextId++, tick: world.meta.tick, beingId: 5, hue: 0.3, generation: 3, siteId: 77, x: 0, z: 0, need,
    brief: { v: 1, being: 5, generation: 3, need, asks: need, life: {}, body: 'core', organs: {}, place: { site: 77, pieces, structure: 'a tower' }, menu: [], granted: [], free: 12 },
    status: 'open', answer: '', mind: '', answered: 0, grantId: 0, asked: 0, times: 1,
  };
  (world.petitions ??= new Map()).set(p.id, p);
  return p;
}

/** Grant a kind of this primitive to a world, through the rules. */
function grant(world: World, need: Need): Grant {
  setPetitionRules({ odds: 1, grantEvery: 0 });
  const p = openPetition(world, need, 40);
  const v = rulesVerdict(world, p, mulberry32(2));
  expect(v.verdict).toBe('grant');
  rule(world, p, v, mulberry32(3), say, once);
  expect(p.status).toBe('granted');
  return world.grants!.find((g) => g.id === p.grantId)!;
}

describe('petitioning', () => {
  it('takes a mind or a voice, a finished structure of its own people, a trouble that keeps coming, and the offering', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    const mind = body([lobe, tail]), plain = body([tail]);
    expect(canPetition(mind, phenotype(mind))).toBe(true);
    expect(canPetition(plain, phenotype(plain))).toBe(false); // no lobe, no voice
    expect(canPetition(body([lobe, tail], 0), phenotype(body([lobe, tail], 0)))).toBe(false); // the Silence: the urge at 0
    const places: PetitionPlace[] = [{ site: site(0.3), r: 5, pieces: 6 }];
    const id = put(world, mind, 1, 1);
    // a trouble that came up once is not enough; one that keeps coming is
    const paid = looks(world, id, { cold: true }, places);
    expect(paid.slice(0, 3).every((x) => x === 0)).toBe(true);
    expect(paid.filter((x) => x > 0)).toEqual([petitionRules.offering]);
    const p = [...world.petitions!.values()][0];
    expect(p).toMatchObject({ beingId: id, need: 'cold', status: 'open', siteId: 77, hue: 0.3, generation: 3 });
    expect(p.brief.life.cold).toBeGreaterThanOrEqual(petitionRules.persist);
    expect(p.brief.menu.map((m) => m.primitive)).toEqual([...PRIMITIVES]);
    // not at a structure of its own people: no petition
    const w2 = createWorld(mulberry32(1), 0, 0);
    expect(looks(w2, put(w2, mind, 1, 1), { cold: true }, [{ site: site(0.7), r: 5, pieces: 6 }]).every((x) => x === 0)).toBe(true);
    expect(looks(w2, put(w2, mind, 40, 40), { cold: true }, places).every((x) => x === 0)).toBe(true);
    // too hungry to make the offering
    const w3 = createWorld(mulberry32(1), 0, 0);
    expect(looks(w3, put(w3, mind, 1, 1, 3), { cold: true }, places).every((x) => x === 0)).toBe(true);
  });

  it('is rationed across the world: one at a time within the gap', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    const places: PetitionPlace[] = [{ site: site(0.3), r: 5, pieces: 6 }];
    const a = put(world, body([lobe, tail]), 1, 1), b = put(world, body([lobe, tail]), 2, 1);
    looks(world, a, { cold: true }, places);
    expect(looks(world, b, { cold: true }, places).filter((x) => x > 0)).toEqual([]); // within the gap
    expect(world.petitions!.size).toBe(1);
  });
});

describe('the higher system', () => {
  it('grants kinds from the grammar by hidden rules, slowly, and not twice the same kind', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    const g = grant(world, 'cold');
    expect(g.primitive).toBe('warm');
    expect(NEED_GRANTS.cold).toContain(g.primitive);
    expect(g.slot).toBe(0);
    expect(g.name.length).toBeGreaterThan(2);
    expect(kindOf(GRANT_ROLES[g.slot])).toMatchObject({ primitive: 'warm', name: g.name });
    expect(liveGrantRoles).toEqual(['g0']);
    // the same need again: the world already holds its kind
    const again = rulesVerdict(world, openPetition(world, 'cold'), mulberry32(4));
    expect(again.verdict).toBe('deny');
    // grants are rationed in time
    setPetitionRules({ odds: 1, grantEvery: 1000 });
    expect(rulesVerdict(world, openPetition(world, 'hunted'), mulberry32(4)).verdict).toBe('deny');
    world.meta.tick += 1000;
    expect(rulesVerdict(world, openPetition(world, 'hunted'), mulberry32(4))).toMatchObject({ verdict: 'grant', primitive: 'sting' });
    // and not every ask is answered
    setPetitionRules({ odds: 0, grantEvery: 0 });
    expect(rulesVerdict(world, openPetition(world, 'dry'), mulberry32(4)).verdict).toBe('deny');
  });

  it('waits before it answers, and a mind outside the tick is held to the grammar and the same hidden limits', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    setPetitionRules({ odds: 1, grantEvery: 0 });
    const p = openPetition(world, 'dry');
    p.asked = 1;
    world.meta.tick += petitionRules.slow + 1;
    stepPetitions(world, mulberry32(1), say, once);
    expect(p.status).toBe('open'); // a model was asked: it has `wait` ticks
    expect(acceptVerdict(world, p, { verdict: 'grant', primitive: 'wings' }, mulberry32(1), say, once)).toBe(false); // not in the grammar
    expect(acceptVerdict(world, p, { verdict: 'grant', primitive: 'moist', name: 'dew <b>coat</b> 99!!', form: 'veil', hue: 1.25, power: 9, mind: 'claude-haiku' }, mulberry32(1), say, once)).toBe(true);
    const g = world.grants![0];
    expect(g).toMatchObject({ primitive: 'moist', power: 1.5, mind: 'claude-haiku' });
    expect(g.name).toBe('dew b coat b');
    expect(g.look).toMatchObject({ form: 'veil', hue: 0.25 });
    // the model cannot grant past the hidden rate
    setPetitionRules({ grantEvery: 100000 });
    const q = openPetition(world, 'cold');
    acceptVerdict(world, q, { verdict: 'grant', primitive: 'warm' }, mulberry32(1), say, once);
    expect(q.status).toBe('denied');
    expect(world.grants!.length).toBe(1);
    // without a model the rules answer after `slow`
    const r = openPetition(world, 'hunted');
    world.meta.tick += petitionRules.slow + 1;
    stepPetitions(world, mulberry32(1), say, once);
    expect(r.status).toBe('denied');
  });

  it('keeps an ask beyond the grammar in the queue, with what new code would need, one per need', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    const p = openPetition(world, 'crowded');
    world.meta.tick += petitionRules.slow + 1;
    stepPetitions(world, mulberry32(1), say, once);
    expect(p.status).toBe('beyond');
    expect(p.answer).toMatch(/new world code/);
    const q = openPetition(world, 'crowded');
    world.meta.tick += petitionRules.slow + 1;
    const out = stepPetitions(world, mulberry32(1), say, once);
    expect(world.petitions!.has(q.id)).toBe(false);
    expect(out.removed).toContain(q.id);
    expect(p.times).toBe(2);
    // a model may say a thing is beyond, in its own words
    const r = openPetition(world, 'dark');
    expect(acceptVerdict(world, r, { verdict: 'beyond', spec: 'A new material: glass grown from vent minerals, for walls that let light through.', mind: 'm' }, mulberry32(1), say, once)).toBe(true);
    expect(r).toMatchObject({ status: 'beyond', mind: 'm' });
  });
});

describe('a granted kind', () => {
  it('is a role parts can take: guarded, paid for, and it does what its primitive says', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    const g = grant(world, 'hunted'); // sting
    const role = GRANT_ROLES[g.slot];
    const bare = body([tail]);
    const bearer = body([tail, { op: 'part', shape: 'cone', role, size: 0.5, dir: [0, 1, 0] }]);
    expect(layout(bearer).some((p) => p.role === role)).toBe(true);
    const ph = express(bearer), ph0 = express(bare);
    expect(ph.perks?.sting).toBeCloseTo(0.25 * g.power, 6);
    expect(ph.granted).toBeCloseTo(0.25 * g.power * g.upkeep, 6);
    expect(upkeepBill(ph).granted).toBeCloseTo(ph.granted, 9);
    expect(ph.upkeep).toBeGreaterThan(ph0.upkeep + ph.granted * 0.99);
    // a sting makes it harder to take
    const hunter = express(body([{ op: 'part', shape: 'sphere', role: 'mouth', size: 0.36, dir: [0, 0, 1] }]));
    expect(canEat(hunter, ph0)).toBe(true);
    expect(canEat(hunter, ph)).toBe(false);
  });

  it('is guarded by sanitize: an unknown role becomes a store, an empty slot is inert flesh', () => {
    const wild = decodeGenome(JSON.stringify({ ...body([tail]), body: { op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0], kids: [{ op: 'part', shape: 'cone', role: 'wings', size: 0.5, dir: [0, 1, 0] }, { op: 'part', shape: 'cone', role: 'g99', size: 0.5, dir: [1, 0, 0] }] } }));
    expect(layout(wild).map((p) => p.role)).toEqual(['core', 'store', 'store']);
    const husk = decodeGenome(JSON.stringify({ ...body([tail]), body: { op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0], kids: [{ op: 'part', shape: 'cone', role: 'g7', size: 0.5, dir: [0, 1, 0] }] } }));
    expect(layout(husk).map((p) => p.role)).toEqual(['core', 'g7']); // kept: it would come alive with a kind in its slot
    const ph = express(husk);
    expect(ph.perks).toBeUndefined();
    expect(ph.granted).toBe(0);
  });

  it('is inherited, and mutation brings it into every lineage alike (kinds, not outcomes)', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    const g = grant(world, 'cold');
    const role = GRANT_ROLES[g.slot];
    const bearer = body([tail, { op: 'part', shape: 'capsule', role, size: 0.5, dir: [0, 1, 0] }]);
    let kept = 0;
    const rng = mulberry32(5);
    for (let i = 0; i < 50; i++) if (layout(mutate(bearer, rng)).some((p) => p.role === role)) kept++;
    expect(kept).toBeGreaterThan(40);
    // any lineage's mutation picks it now and then, at `spread` the rate of an old organ
    let picked = 0;
    for (let i = 0; i < 20000; i++) if (pickRole(rng) === role) picked++;
    expect(picked / 20000).toBeGreaterThan(0.005);
    expect(picked / 20000).toBeLessThan(0.03);
    let strangers = 0;
    for (let i = 0; i < 300; i++) {
      let s = primordialGenome(mulberry32(100 + i));
      for (let k = 0; k < 20; k++) s = mutate(s, rng);
      if (layout(s).some((p) => p.role === role)) strangers++;
    }
    expect(strangers).toBeGreaterThan(0);
  });

  it('has a first bearer: the petitioner\'s people\'s next young, with one small part of it', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    const g = grant(world, 'dry');
    const young = body([tail]);
    expect(firstBearer(world, 0.8, young, 99, say)).toBe(young); // another people's young: not it
    const first = firstBearer(world, 0.31, young, 100, say);
    const added = layout(first).filter((p) => p.role === GRANT_ROLES[g.slot]);
    expect(added.length).toBe(1);
    expect(layout(first).length).toBe(layout(young).length + 1);
    expect(first.birth?.granted).toBe(g.id);
    expect(g.firstBearer).toBe(100);
    expect(firstBearer(world, 0.3, young, 101, say)).toBe(young); // only the first
    // its young carry the part, not the note
    const child = mutate(first, mulberry32(8));
    expect(child.birth?.granted).toBeUndefined();
  });

  it('fades when nothing bears it, and frees its slot', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    setPetitionRules({ fade: 100 });
    const g = grant(world, 'stone');
    const id = put(world, body([tail, { op: 'part', shape: 'capsule', role: GRANT_ROLES[g.slot], size: 0.5, dir: [0, 1, 0] }]));
    scanGrants(world, say, once);
    expect(g).toMatchObject({ bearers: 1, lineages: 1, status: 'live' });
    world.beings.delete(id); world.lineage.delete(id);
    world.meta.tick += 200;
    scanGrants(world, say, once);
    expect(g.status).toBe('faded');
    expect(grantKinds[g.slot]).toBeUndefined();
    expect(liveGrantRoles).toEqual([]);
  });

  it('is kept across a restart: the grants are loaded back into the rules', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    const g = grant(world, 'unfed');
    const bearer = body([{ op: 'part', shape: 'blade', role: GRANT_ROLES[g.slot], size: 0.5, dir: [0, 1, 0] }]);
    const dna = encodeGenome(bearer);
    const saved = JSON.parse(JSON.stringify(world.grants)) as Grant[];
    // a restart: a new module, nothing granted, until the grants are loaded
    setGrantKinds([]);
    const back = createWorld(mulberry32(2), 0, 0);
    back.grants = saved;
    syncGrants(back);
    const ph = express(decodeGenome(dna));
    expect(ph.perks?.scent).toBeCloseTo(0.25 * g.power, 6);
    expect(petitionOf(back).lastGrant).toBe(g.tick);
  });
});

describe('the off switch', () => {
  it('with petitions off nobody petitions, the genes do not drift, and no mutation picks a granted kind', () => {
    const world = createWorld(mulberry32(1), 0, 0);
    grant(world, 'cold');
    setPetitionRules({ on: 0 });
    const g = body([lobe, tail]);
    expect(canPetition(g, phenotype(g))).toBe(false);
    const rng = mulberry32(3);
    for (let i = 0; i < 5000; i++) expect(GRANT_ROLES).not.toContain(pickRole(rng) as never);
    expect(mutate(g, mulberry32(4)).behaviour.petition).toBe(g.behaviour.petition);
    expect(primordialGenome(mulberry32(4)).behaviour.petition).toBe(0.05);
  });

  it('a world run with petitions on asks, and one run with them off never does', () => {
    setPetitionRules({ on: 0 });
    const off = createWorld(mulberry32(7), 60);
    for (let i = 0; i < 400; i++) step(off, mulberry32(i));
    expect(off.petitions).toBeUndefined();
    expect(off.petition).toBeUndefined();
  });
});
