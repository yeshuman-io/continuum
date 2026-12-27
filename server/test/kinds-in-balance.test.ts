/**
 * What keeps life from settling on one kind: the sky's light is finite, a common kind pays for being
 * common, animals grow two-sided, and hides are inherited and bear on where a body can live.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  blightOn, buildOf, coverOf, COVERS, crawlerGenome, createWorld, crossover, decodeGenome, encodeGenome, grow, groundAt, lookOf, mulberry32, mutate, phenotype, primordialGenome, resetClimate, sanitize,
  sanitizeBody, SEA_LEVEL, swimmerGenome, setClimate, skinChills, skinDries, SKIN_GENES, step, takeBlight, twoSided, type BodyNode, type Genome, type PartNode, type World,
} from '../src/sim/index';
import { SMALL_WORLD } from './setup';

afterEach(() => { resetClimate(); setClimate(SMALL_WORLD); });

const part = (role: PartNode['role'], dir: [number, number, number], size = 0.5, kids?: BodyNode[]): PartNode => ({ op: 'part', shape: 'sphere', role, size, dir, ...(kids ? { kids } : {}) });
const withBody = (kids: BodyNode[], sides?: 2, hue = 0.3): Genome => {
  const g = primordialGenome(mulberry32(5));
  return sanitize({ ...g, hue, body: { op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0], kids, ...(sides ? { sides } : {}) } });
};

describe('two-sided bodies', () => {
  const kids = () => [part('flagellum', [0.2, 0.1, -1]), part('eye', [0.8, 0.4, 0.4]), part('leg', [-0.7, -0.6, 0])];
  it('put what is near the midline on it, and give what is to one side a twin', () => {
    const parts = grow(withBody(kids(), 2).body);
    expect(parts.filter((p) => p.role === 'flagellum')).toHaveLength(1);
    expect(parts.find((p) => p.role === 'flagellum')!.pos[0]).toBeCloseTo(0, 9);
    for (const role of ['eye', 'leg']) {
      const [a, b] = parts.filter((p) => p.role === role);
      expect(a.pos[0]).toBeCloseTo(-b.pos[0], 9);
      expect(a.pos[1]).toBeCloseTo(b.pos[1], 9);
    }
    // the centre of the flesh is on the midline, so nothing is lost to being lopsided
    expect(parts.reduce((x, p) => x + p.pos[0] * p.size ** 3, 0)).toBeCloseTo(0, 9);
    expect(phenotype(withBody(kids(), 2)).walk).toBeGreaterThan(2 * phenotype(withBody(kids())).walk);
  });
  it('are a gene: a body without it grows as its program says, and cleaning or writing it out changes nothing', () => {
    expect(grow(withBody(kids()).body)).toHaveLength(4);
    const g = withBody(kids(), 2);
    expect(sanitizeBody(g.body)).toEqual(g.body);
    expect(decodeGenome(encodeGenome(g))).toEqual(g);
    const mate = withBody(kids(), 2);
    expect(crossover(g, mate, mulberry32(1)).body.sides).toBe(2);
    expect(twoSided(withBody(kids()).body).kids).toHaveLength(3);
  });
  it('stay inside the budget however much is doubled', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ op: 'repeat', n: 8, taper: 1, bend: 0, twist: 0, of: part('leg', [1, -0.3, i / 12 - 0.5], 0.2) }) as BodyNode);
    expect(grow(withBody(many, 2).body).length).toBeLessThanOrEqual(64);
  });
  it('come to an old genome that swims or bites, and not to one that only drifts', () => {
    const old = (kids: BodyNode[]) => { const g = JSON.parse(encodeGenome(withBody(kids))) as Partial<Genome>; delete g.skin; return decodeGenome(JSON.stringify(g)); };
    expect(old(kids()).body.sides).toBe(2);
    expect(old([part('photo', [0.9, 0.3, 0])]).body.sides).toBeUndefined();
  });
});

describe('a front and a back', () => {
  it('draw mouths and eyes forward, tails back and legs down on a two-sided body, and leave any other alone', () => {
    const kids = () => [part('mouth', [0, 1, 0]), part('eye', [0.8, 0.2, -0.3]), part('flagellum', [0, -1, 0.1]), part('leg', [0.9, 0, 0])];
    const of = (sides?: 2) => { const parts = grow(withBody(kids(), sides).body); return (role: string) => parts.find((p) => p.role === role)!; };
    const two = of(2), one = of();
    expect(two('mouth').dir[2]).toBeGreaterThan(0.7);
    expect(two('eye').dir[2]).toBeGreaterThan(0.2);
    expect(two('flagellum').dir[2]).toBeLessThan(-0.6);
    expect(two('leg').dir[1]).toBeLessThan(-0.6);
    expect(one('mouth').dir[1]).toBeCloseTo(1, 6);
    // a lean, not a place: where the genome puts it still shows
    const low = grow(withBody([part('mouth', [0, -1, 0])], 2).body).find((p) => p.role === 'mouth')!;
    expect(low.dir[1]).toBeLessThan(two('mouth').dir[1] - 0.5);
  });
});

describe('a mouthful', () => {
  it('feeds a body with a mouth more than one that only soaks it up', () => {
    const fed = (kids: BodyNode[], soak: number) => {
      setClimate({ soak, seaVents: 0, lakeSeeps: 0, genesis: 0, blooms: 0, showers: 0, respawn: 0, dayTicks: 0 });
      const eaten = (food: boolean) => {
        const rng = mulberry32(3), w: World = createWorld(rng, 0, 0), g = withBody(kids, 2), y = groundAt(0, 0) + 2, id = w.meta.nextId++;
        Object.assign(g.behaviour, { mate: 0, build: 0, splitAt: 0.95, graft: 0 });
        w.beings.set(id, { id, x: 0, y, z: 0, vx: 0, vy: 0, vz: 0, energy: 12, age: 900 });
        w.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: 0, genome: { ...g, lifespan: 6000 } });
        if (food) { const f = w.meta.nextId++; w.food.set(f, { id: f, x: 0, y, z: 0, energy: 8 }); }
        step(w, rng);
        return w.beings.get(id)!.energy;
      };
      return eaten(true) - eaten(false);
    };
    const mouth = [part('mouth', [0, 0, 1], 0.8)], none = [part('store', [0, 0, 1], 0.8)];
    expect(fed(mouth, 0)).toBeCloseTo(8, 0);
    expect(fed(none, 0)).toBeCloseTo(8, 0);
    expect(fed(mouth, 0.65)).toBeGreaterThan(10);
    expect(fed(none, 0.65)).toBeLessThan(6);
  });
});

describe('landfall', () => {
  /** An empty world with rain on the land, run until its showers have filled; what walks there. */
  const walkers = (landfall: number) => {
    setClimate({ landfall, seaVents: 0, lakeSeeps: 0, genesis: 0, blooms: 0, showers: 6, respawn: 0, dayTicks: 0, bloomFood: 6 });
    const rng = mulberry32(4), w: World = createWorld(rng, 0, 0);
    let most = 0;
    for (let t = 0; t < 1500; t++) { step(w, rng); most = Math.max(most, w.beings.size); }
    return { most, w };
  };
  it('brings up crawlers where a shower has fed the ground and nothing comes, and they eat there', () => {
    expect(walkers(0).most).toBe(0);
    const { most, w } = walkers(4);
    expect(most).toBeGreaterThanOrEqual(4);
    expect(w.meta.milestones).toContain('first-landfall');
    expect(w.meta.milestones).toContain('first-land-meal');
  });
  it('makes bodies that walk, see and bite, and are written out and read back the same', () => {
    const rng = mulberry32(8);
    for (let i = 0; i < 40; i++) {
      const g = crawlerGenome(rng), ph = phenotype(g);
      expect(ph.walk).toBeGreaterThan(0.3);
      expect(ph.bite).toBeGreaterThan(0.05);
      expect(ph.roles.eye).toBeGreaterThanOrEqual(2);
      expect(decodeGenome(encodeGenome(g))).toEqual(g);
    }
  });
});

describe('skin genes', () => {
  it('are made up once for an old genome, the same for the same kind of body, and are inherited with small changes', () => {
    const a = withBody([part('leg', [1, -1, 0])]), old = JSON.parse(encodeGenome(a)) as Partial<Genome>;
    delete old.skin;
    const x = decodeGenome(JSON.stringify(old)), y = decodeGenome(JSON.stringify(old));
    expect(x.skin).toEqual(y.skin);
    const rng = mulberry32(9);
    let g = a, moved = 0;
    for (let i = 0; i < 200; i++) {
      const next = mutate(g, rng);
      for (const k of SKIN_GENES) {
        expect(next.skin![k]).toBeGreaterThanOrEqual(0);
        expect(next.skin![k]).toBeLessThanOrEqual(1);
        moved = Math.max(moved, Math.abs(next.skin![k] - g.skin![k]));
      }
      g = next;
    }
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(0.7);
    expect(g.skin).not.toEqual(a.skin);
  });
  it('reach every covering, and each is good for something', () => {
    const at = (cover: number) => ({ ...withBody([]).skin!, cover, gloss: 0.5, tone: 0.5, fuzz: 1 });
    expect(COVERS.map((_, i) => coverOf(at((i + 0.5) / COVERS.length)))).toEqual([...COVERS]);
    const bare = at(0.01), hairy = at(0.99), scaly = at(4.5 / 8);
    expect(skinDries(scaly)).toBeLessThan(skinDries(bare));
    expect(skinChills(hairy)).toBeLessThan(skinChills(bare));
  });
});

describe('blight', () => {
  it('weighs on the common and not on the rare, by build, by colour and by look', () => {
    setClimate({ blight: 4, blightFree: 0.08 });
    const common = withBody([part('photo', [0, 1, 0])], undefined, 0.3), rare = withBody([part('mouth', [0, 0, 1])], 2, 0.8);
    common.skin = { ...common.skin!, cover: 0.1, tone: 0.2, warm: 0.2 };
    rare.skin = { ...rare.skin!, cover: 0.9, tone: 0.8, warm: 0.8 };
    expect(buildOf(common)).not.toBe(buildOf(rare));
    const now = takeBlight(0, [...Array<Genome>(180).fill(common), ...Array<Genome>(12).fill(rare)]);
    expect(blightOn(now, rare)).toBe(1);
    expect(blightOn(now, common)).toBeGreaterThan(4);
    // the same build in a colour of its own is worn down less
    expect(blightOn(now, { ...common, hue: 0.8 })).toBeLessThan(blightOn(now, common));
    // and so is one in another coat
    expect(lookOf(common)).not.toBe(lookOf(rare));
    expect(blightOn(now, { ...common, skin: rare.skin })).toBeLessThan(blightOn(now, common));
    setClimate({ blight: 0 });
    expect(blightOn(now, common)).toBe(1);
  });
});

describe('the sky', () => {
  /** Drifters light enough to hang in the air, all fed the same, at noon; what they have left after a while. */
  const left = (sky: number, n: number) => {
    setClimate({ sky, seaVents: 0, lakeSeeps: 0, genesis: 0, blooms: 0, showers: 0, respawn: 0, dayTicks: 0, ventCycle: 1 });
    const rng = mulberry32(3), w: World = createWorld(rng, 0);
    const g = withBody([part('photo', [0, 1, 0], 0.9), part('float', [1, 0.4, 0], 1.1), part('float', [-1, 0.4, 0], 1.1)]);
    Object.assign(g.behaviour, { mate: 0, build: 0, splitAt: 0.95, graft: 0 });
    for (let i = 0; i < n; i++) {
      const id = w.meta.nextId++;
      w.beings.set(id, { id, x: (i % 10) * 6 - 30, y: SEA_LEVEL + 8, z: Math.floor(i / 10) * 6 - 30, vx: 0, vy: 0, vz: 0, energy: 12, age: 900 });
      w.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: 0, genome: { ...g, lifespan: 6000 } });
    }
    for (let t = 0; t < 60; t++) step(w, rng);
    let e = 0;
    for (const b of w.beings.values()) e += b.energy;
    return e / n;
  };
  it('feeds a few as it always did, and a crowd only what it holds', () => {
    const few = left(5, 4), free = left(0, 60), crowd = left(5, 60);
    expect(few).toBeCloseTo(left(0, 4), 1);
    expect(crowd).toBeLessThan(free - 1);
  });
});

describe('grazing', () => {
  const plant = () => ({ ...withBody([part('photo', [1, 0.5, 0], 1), part('photo', [-1, 0.5, 0], 1), part('armor', [0, -1, 0], 0.6)]), hue: 0.3 });
  /** One animal beside one plant on dry land, both hungry; how much each has after a few ticks, against the same with no grazing. */
  const beside = (graze: number, animal: Genome) => {
    setClimate({ graze, showers: 0, blooms: 0, respawn: 0, genesis: 0, dayTicks: 0, seaVents: 0, lakeSeeps: 0 });
    const w: World = createWorld(mulberry32(4), 0, 0);
    let x = 0; while (groundAt(x, 0) < SEA_LEVEL + 2) x += 3;
    const put = (genome: Genome, at: number) => {
      const ph = phenotype(genome), id = w.meta.nextId++;
      w.beings.set(id, { id, x: at, y: groundAt(at, 0) + ph.radius, z: 0, vx: 0, vy: 0, vz: 0, energy: ph.capacity * 0.4, age: ph.grownAt });
      w.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: -ph.grownAt, genome });
      return id;
    };
    const p = put(plant(), x), a = put(animal, x + 0.8);
    const rng = mulberry32(2);
    for (let t = 0; t < 10; t++) step(w, rng);
    return { plant: w.beings.get(p)!.energy, animal: w.beings.get(a)!.energy, said: w.meta.milestones };
  };
  const crawler = () => ({ ...crawlerGenome(mulberry32(8)), hue: 0.8 });
  it('feeds an animal on a plant too big for it to kill, and leaves the plant standing with less', () => {
    expect(phenotype(plant()).photo).toBeGreaterThan(0.15);
    const no = beside(0, crawler()), yes = beside(14, crawler());
    expect(yes.animal).toBeGreaterThan(no.animal);
    expect(yes.plant).toBeLessThan(no.plant);
    expect(yes.plant).toBeGreaterThan(0);
    expect(yes.said).toContain('first-grazing');
    expect(no.said).not.toContain('first-grazing');
  });
  it('gives nothing to a body without a mouth', () => {
    const blind = () => ({ ...withBody([part('leg', [0.8, -0.5, 0.4]), part('leg', [0.8, -0.5, -0.4])], 2), hue: 0.8 });
    expect(beside(14, blind()).plant).toBeCloseTo(beside(0, blind()).plant, 9);
  });
  it('makes swimmers that swim, see and bite, and are written out and read back the same', () => {
    const rng = mulberry32(9);
    for (let i = 0; i < 40; i++) {
      const g = swimmerGenome(rng), ph = phenotype(g);
      expect(ph.thrust).toBeGreaterThan(0.3);
      expect(ph.bite).toBeGreaterThan(0.05);
      expect(ph.roles.eye).toBeGreaterThanOrEqual(2);
      expect(decodeGenome(encodeGenome(g))).toEqual(g);
    }
  });
});
