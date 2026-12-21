/**
 * Self-shaping: castes (one genome, several bodies), designed young, and grafts in a life,
 * each rule on its own, and the off switch.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  acceptBrood, bodyOf, casteWeights, castBody, chooseCaste, createWorld, decodeGenome, designFor, designYoung, died, editBody, encodeGenome, express,
  graftLook, graftUpkeep, layout, MAX_BODY_NODES, MAX_PARTS, mulberry32, mutate, mutateCastes, nodesOf, partsOf, phenotype, primordialGenome, resetShapeRules,
  rulesDesign, sanitize, sanitizeCastes, setShapeRules, shapeOf, shapeRules, step, stepBroods, upkeepBill, displayUpkeep,
  type BodyNode, type Caste, type Castes, type Genome, type Moment, type World,
} from '../src/sim/index';

afterEach(() => resetShapeRules());

const tail: BodyNode = { op: 'repeat', n: 3, taper: 0.9, bend: 0, twist: 0, of: { op: 'part', shape: 'capsule', role: 'flagellum', size: 0.5, dir: [0, 0, -1] } };
const lobe = (size: number): BodyNode => ({ op: 'part', shape: 'sphere', role: 'lobe', size, dir: [0, 0.5, 0.85] });
const store: BodyNode = { op: 'mirror', of: { op: 'part', shape: 'sphere', role: 'store', size: 0.5, dir: [1, 0, 0] } };

/** A first cell with these parts on its core and no urges to go anywhere. */
function body(kids: BodyNode[], extra: Partial<Genome> = {}): Genome {
  const g = primordialGenome(mulberry32(9));
  g.hue = 0.3;
  g.body = { op: 'part', shape: 'sphere', role: 'core', size: 0.9, dir: [0, 0, 0], kids };
  Object.assign(g.behaviour, { adhesion: 0, wander: 0, climb: 0, ashore: 0, roam: 0, seek: 0, flock: 0, hunt: 0, flee: 0, build: 0, mate: 0, graft: 1 });
  g.lifespan = 6000;
  delete g.recipe;
  return sanitize({ ...g, ...extra });
}
const caste = (c: Partial<Caste>): Caste => ({ odds: 0.5, fed: 0, land: 0, held: 0, size: 1, swap: [], more: 0, ...c });
const castes = (of: Caste[], mix = 0): Castes => ({ mix, base: { odds: 0.5, fed: 0, land: 0, held: 0 }, of });
const roles = (g: Genome) => layout(g).map((p) => p.role);

function put(world: World, g: Genome, x = 0, z = 0, energy = 30): number {
  const id = world.meta.nextId++;
  world.beings.set(id, { id, x, y: 10, z, vx: 0, vy: 0, vz: 0, energy, age: 2000 });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 1, born: 0, genome: g });
  return id;
}
const calm: Moment = { hungry: false, hunted: false, dry: false, ashore: false, dark: false, site: false };

describe('castes: one genome, several bodies', () => {
  it('a genome from before castes reads forward as one body, growing exactly what it grew', () => {
    const g = body([tail, store]);
    const old = JSON.parse(encodeGenome(g));
    delete old.castes; delete old.caste; delete old.grafts; delete old.behaviour.graft;
    const back = decodeGenome(JSON.stringify(old));
    expect(back.castes).toBeUndefined();
    expect(back.caste).toBeUndefined();
    expect(bodyOf(back)).toBe(back.body);
    expect(layout(back)).toEqual(layout(g));
    expect(back.behaviour.graft).toBeGreaterThan(0); // the default: slight
    // junk where castes go comes out as one body, or as castes within bounds
    expect(sanitizeCastes({ of: [] })).toBeUndefined();
    const wild = sanitizeCastes({ mix: 9, of: Array(6).fill({ size: 99, more: 40, swap: [['core', 'leg'], ['eye', 'eye'], ['flagellum', 'leg'], ['flagellum', 'eye']] }) })!;
    expect(wild.of.length).toBe(3);
    expect(wild.mix).toBe(1);
    expect(wild.of[0].size).toBe(1.6);
    expect(wild.of[0].more).toBe(3);
    expect(wild.of[0].swap).toEqual([['flagellum', 'leg']]);
  });

  it('a young born as a caste grows that caste\'s body, of its parent\'s hue', () => {
    const g = body([tail, store], { castes: castes([caste({ swap: [['flagellum', 'leg']], size: 1.3 })]) });
    const worker = sanitize({ ...JSON.parse(JSON.stringify(g)), caste: 1 });
    expect(roles(g).filter((r) => r === 'flagellum').length).toBe(3);
    expect(roles(worker).filter((r) => r === 'leg').length).toBe(3);
    expect(roles(worker)).not.toContain('flagellum');
    expect(phenotype(worker).mass).toBeGreaterThan(phenotype(g).mass * 1.5);
    expect(worker.hue).toBe(g.hue);
    // a caste can never break the limits on parts and nodes
    const big = castBody(body([{ op: 'ring', n: 8, axis: 'y', of: { op: 'repeat', n: 8, taper: 1, bend: 0, twist: 0, of: { op: 'part', shape: 'capsule', role: 'leg', size: 0.3, dir: [1, -0.5, 0] } } }]).body,
      caste({ more: 3, add: { op: 'ring', n: 8, axis: 'y', of: { op: 'part', shape: 'disc', role: 'photo', size: 0.4, dir: [1, 1, 0] } } }));
    expect(partsOf(big)).toBeLessThanOrEqual(MAX_PARTS);
    expect(nodesOf(big)).toBeLessThanOrEqual(MAX_BODY_NODES);
    // the young of a caste is not born a caste: that is chosen at each birth
    expect(mutate(worker, mulberry32(1)).caste).toBeUndefined();
  });

  it('which body a young grows follows the heritable cues', () => {
    const c = castes([caste({ odds: 0.5, land: 1 }), caste({ odds: 0.5, fed: -1 })]);
    const onLand = casteWeights(c, { fed: 0.5, land: true, held: false });
    const atSea = casteWeights(c, { fed: 0.5, land: false, held: false });
    expect(onLand[1] / onLand[0]).toBeGreaterThan(5);
    expect(atSea[1] / atSea[0]).toBeLessThan(0.2);
    const hungry = casteWeights(c, { fed: 0, land: false, held: false });
    expect(hungry[2]).toBeGreaterThan(atSea[2] * 5);
    // steered toward what kin lack
    const m = castes([caste({ odds: 0.5 })], 1);
    const w = casteWeights(m, { fed: 0.5, land: false, held: false, share: [1, 0] });
    expect(w[1]).toBeGreaterThan(w[0] * 10);
    // and the draw follows the weights
    const rng = mulberry32(4);
    let born = 0;
    for (let i = 0; i < 2000; i++) if (chooseCaste(c, { fed: 0.5, land: true, held: false }, rng) === 1) born++;
    expect(born / 2000).toBeGreaterThan(0.75);
  });

  it('castes arise by mutation now and then, and not at all with castes off', () => {
    const g = body([tail, store]);
    const rng = mulberry32(2);
    let gained = 0;
    for (let i = 0; i < 4000; i++) if (mutateCastes(undefined, g.body, rng, 0.2)) gained++;
    expect(gained).toBeGreaterThan(4); // about 0.2 x 0.02 x 4000 = 16
    expect(gained).toBeLessThan(40);
    setShapeRules({ castes: 0 });
    const r = mulberry32(2), before = r();
    const r2 = mulberry32(2);
    for (let i = 0; i < 100; i++) expect(mutateCastes(undefined, g.body, r2, 0.6)).toBeUndefined();
    expect(r2()).toBe(before); // and drew nothing
  });
});

describe('breed by design', () => {
  it('a designed young passes the guard and is marked with who designed it and why', () => {
    const g = body([tail, lobe(0.4)]);
    const ph = express(g);
    const life = { looks: 10, hungry: 0, hunted: 8, dry: 0, ashore: 0, dark: 0, site: 0 };
    const d = rulesDesign(g, ph, life);
    expect(d.why).toMatch(/hunted/);
    const young = designYoung(g, d, 77);
    expect(young.birth?.designed).toEqual({ by: 77, mind: 'rules', why: d.why });
    expect(roles(young)).toContain('armor');
    expect(phenotype(young).armor).toBeGreaterThan(phenotype(g).armor);
    expect(decodeGenome(encodeGenome(young))).toEqual(young); // the guard changes nothing more
    // a design for kin that build makes a mason caste, and the young is born as it
    const builder = body([tail, lobe(0.4)]);
    builder.behaviour.build = 0.8;
    const mason = designYoung(builder, rulesDesign(builder, express(builder), { looks: 10, hungry: 0, hunted: 0, dry: 0, ashore: 0, dark: 0, site: 9 }), 5);
    expect(mason.castes?.of.length).toBe(1);
    expect(mason.caste).toBe(1);
    expect(express(mason).grip).toBeGreaterThan(0);
    expect(express({ ...mason, caste: 0 }).grip).toBe(0); // its siblings of the main body have none
    // whatever a design asks, the body stays within its limits
    const huge = editBody(g.body, Array(3).fill({ op: 'grow', role: 'leg', shape: 'capsule', size: 1.2, pair: true, dir: [1, -1, 0] }));
    expect(partsOf(huge)).toBeLessThanOrEqual(MAX_PARTS);
  });

  it('how many births are designed follows the dial', () => {
    setShapeRules({ ask: 0 });
    const rng = mulberry32(6);
    const world = createWorld(rng, 0, 0);
    const g = body([tail, lobe(0.3)]);
    const id = put(world, g, 0, 0, 1000);
    const lin = world.lineage.get(id)!, b = world.beings.get(id)!, ph = express(g);
    const run = (n: number) => { let k = 0; for (let i = 0; i < n; i++) if (designFor(world, b, lin, ph, rng)) k++; return k; };
    expect(run(20000) / 20000).toBeCloseTo(shapeRules.design, 2);
    setShapeRules({ design: 0.1 });
    expect(run(5000) / 5000).toBeGreaterThan(0.08);
    setShapeRules({ design: 0 });
    expect(run(2000)).toBe(0);
    // a parent without a lobe never designs, however high the dial
    setShapeRules({ design: 1 });
    const plain = body([tail]);
    const pid = put(world, plain, 5, 0, 1000);
    for (let i = 0; i < 200; i++) expect(designFor(world, world.beings.get(pid)!, world.lineage.get(pid)!, express(plain), rng)).toBeUndefined();
  });

  it('a parent with a lobe for language waits for a language model, and takes only edits that make sense', () => {
    setShapeRules({ design: 1 });
    const rng = mulberry32(8);
    const world = createWorld(rng, 0, 0);
    const g = body([tail, lobe(0.8)]);
    const id = put(world, g, 0, 0, 1000);
    const lin = world.lineage.get(id)!, b = world.beings.get(id)!, ph = express(g);
    expect(designFor(world, b, lin, ph, rng)).toBe('wait');
    const brood = world.broods!.get(id)!;
    expect(brood.brief.rules.edits.length).toBeGreaterThan(0);
    expect(acceptBrood(world, brood, { edits: [{ op: 'grow', role: 'core' }, 'junk'] })).toBe(false);
    expect(acceptBrood(world, brood, { edits: [{ op: 'grow', role: 'leg', shape: 'capsule', size: 9, pair: true, dir: [1, -1, 0] }], why: 'legs <b>', mind: 'claude-haiku' })).toBe(true);
    const d = designFor(world, b, lin, ph, rng);
    expect(d && d !== 'wait' && d.edits[0]).toMatchObject({ op: 'grow', role: 'leg', size: 1.2 });
    expect(d && d !== 'wait' && d.why).toBe('legs b');
    // one nobody answers in time gets its own rules' design
    const other = put(world, g, 9, 0, 1000);
    world.meta.tick += 1000;
    expect(designFor(world, world.beings.get(other)!, world.lineage.get(other)!, ph, rng)).toBe('wait');
    world.meta.tick += shapeRules.wait + 1;
    stepBroods(world);
    expect(world.broods!.get(other)!.design?.mind).toBe('rules');
  });

  it('designed young are born into a running world, rarely, and are paid for', () => {
    setShapeRules({ design: 1, ask: 0 });
    const rng = mulberry32(12);
    const world = createWorld(rng, 0, 120);
    for (let i = 0; i < 12; i++) put(world, body([tail, lobe(0.3), store]), (i % 4) * 3, Math.floor(i / 4) * 3, 60);
    let designed = 0;
    for (let t = 0; t < 400; t++) for (const id of step(world, rng).born) if (world.lineage.get(id)?.genome.birth?.designed) designed++;
    expect(designed).toBeGreaterThan(0);
    expect(shapeOf(world).tally.designed).toBe(designed);
  });
});

describe('grafts', () => {
  it('a being grows a part for a purpose and pays for it, and drops one that does it no good', () => {
    const world = createWorld(mulberry32(3), 0, 0);
    const g = body([tail, store]);
    const id = put(world, g, 0, 0, 40);
    const b = world.beings.get(id)!, lin = world.lineage.get(id)!, ph = phenotype(g);
    expect(graftLook(world, b, lin, ph, calm, mulberry32(1), () => {}, () => true)).toBeUndefined(); // nothing lacking
    const done = graftLook(world, b, lin, ph, { ...calm, hunted: true }, mulberry32(1), () => {}, () => true)!;
    expect(done.genome.grafts?.[0]).toMatchObject({ kind: 'grow', role: 'armor', why: 'it was hunted' });
    expect(phenotype(done.genome).armor).toBeGreaterThan(ph.armor);
    expect(done.cost).toBeGreaterThan(shapeRules.graftFee);
    // the graft costs to keep, and the bill shows it
    const after = express(done.genome);
    expect(graftUpkeep(done.genome)).toBeGreaterThan(0);
    const bill = upkeepBill(after);
    expect(Object.values(bill).reduce((a, c) => a + c, 0) + displayUpkeep(done.genome, after.mass) + graftUpkeep(done.genome)).toBeCloseTo(after.upkeep, 9);
    // its young inherit the genome, not the graft
    expect(mutate(done.genome, mulberry32(2)).grafts).toBeUndefined();
    // a walker on land drops its tails
    const walker = body([tail, { op: 'mirror', of: { op: 'part', shape: 'capsule', role: 'leg', size: 0.7, dir: [0.6, -0.8, 0] } }]);
    const w = put(world, walker, 4, 0, 40);
    const shed = graftLook(world, world.beings.get(w)!, world.lineage.get(w)!, phenotype(walker), { ...calm, ashore: true }, mulberry32(1), () => {}, () => true)!;
    expect(shed.genome.grafts?.[0].kind).toBe('drop');
    expect(roles(shed.genome)).not.toContain('flagellum');
    expect(phenotype(shed.genome).upkeep).toBeLessThan(phenotype(walker).upkeep);
    // a purist never grafts; and a life holds only so many
    const purist = body([tail, store]);
    purist.behaviour.graft = 0;
    const p = put(world, purist, 8, 0, 40);
    expect(graftLook(world, world.beings.get(p)!, world.lineage.get(p)!, phenotype(purist), { ...calm, hunted: true }, mulberry32(1), () => {}, () => true)).toBeUndefined();
    setShapeRules({ grafts: 1 });
    lin.genome = done.genome;
    expect(graftLook(world, b, lin, phenotype(done.genome), { ...calm, site: true }, mulberry32(1), () => {}, () => true)).toBeUndefined();
  });

  it('an organ of the kind it needs is taken from a fresh carcass, for only the fee', () => {
    const world = createWorld(mulberry32(3), 0, 0);
    const donor = body([{ op: 'part', shape: 'disc', role: 'armor', size: 0.8, dir: [0, 1, 0] }, tail]);
    donor.hue = 0.8;
    const dead = put(world, donor, 1, 0, 0);
    died(world, world.beings.get(dead)!, donor);
    const g = body([tail, store]);
    const id = put(world, g, 0, 0, 40);
    const said: string[] = [];
    const done = graftLook(world, world.beings.get(id)!, world.lineage.get(id)!, phenotype(g), { ...calm, hunted: true }, mulberry32(1), (_k, t) => said.push(t), () => true)!;
    expect(done.genome.grafts?.[0]).toMatchObject({ kind: 'take', role: 'armor', donor: dead, size: 0.8 });
    expect(done.cost).toBe(shapeRules.graftFee);
    expect(said.some((t) => /taken from the dead/.test(t))).toBe(true);
    expect(said.some((t) => /another colour/.test(t))).toBe(true);
    expect(shapeOf(world).tally.foreign).toBe(1);
    // it is gone from the carcass
    expect(shapeOf(world).carcasses[0].parts.some((p) => p.role === 'armor')).toBe(false);
  });
});

describe('the off switch', () => {
  it('with shaping off no young grows a caste, nobody designs and nobody grafts', () => {
    setShapeRules({ on: 0, design: 1 });
    const rng = mulberry32(5);
    const world = createWorld(rng, 0, 120);
    const g = body([tail, lobe(0.3), store], { castes: castes([caste({ odds: 1 })]) });
    for (let i = 0; i < 12; i++) put(world, JSON.parse(JSON.stringify(g)) as Genome, (i % 4) * 3, Math.floor(i / 4) * 3, 60);
    let born = 0;
    for (let t = 0; t < 400; t++) {
      for (const id of step(world, rng).born) {
        born++;
        const k = world.lineage.get(id)!.genome;
        expect(k.caste).toBeUndefined();
        expect(k.birth?.designed).toBeUndefined();
      }
    }
    expect(born).toBeGreaterThan(0);
    for (const l of world.lineage.values()) expect(l.genome.grafts).toBeUndefined();
  });
});
