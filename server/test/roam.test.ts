import { afterEach, describe, expect, it } from 'vitest';
import {
  bloomAt, bloomsAt, bloomsOf, climate, createWorld, decodeGenome, groundAt, journeyHeading, moisture, mulberry32, primordialGenome,
  reflexDecider, resetClimate, restlessness, richness, ROAM_DEFAULT, sanitize, SEA_LEVEL, setClimate, step, variety,
  type Bloom, type Genome, type Percept, type Vec3, type World,
} from '../src/sim/index';

afterEach(() => resetClimate());

/** A plain cell with the given urge to roam and nothing else pulling it about. */
function cell(roam: number, extra: Partial<Genome['behaviour']> = {}): Genome {
  const g = primordialGenome(mulberry32(5));
  g.behaviour = { ...g.behaviour, seek: 1, wander: 0, flock: 0.3, build: 0, ashore: 0, climb: 0, hunt: 0, flee: 0, heed: 0, roam, ...extra };
  delete g.recipe;
  return sanitize(g);
}

function percept(over: Partial<Percept> & { energy?: number; age?: number } = {}): Percept {
  const { energy = 10, age = 2000, ...rest } = over;
  return {
    tick: 5000,
    self: { id: 7, energy, capacity: 40, age, lifespan: 3000, depth: 0.5, light: 1, ground: 5, sheltered: false, land: false, uphill: [0, 0, 0] },
    food: [], beings: [], pieces: [],
    ...rest,
  };
}

const rng = () => 0.5;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('blooms and showers', () => {
  it('are worked out from the tick alone, blooms in water and showers on low ground', () => {
    let sea = 0, land = 0;
    for (let tick = 0; tick < 40000; tick += 700) {
      const now = bloomsAt(tick, 0.37);
      expect(now).toEqual(bloomsAt(tick, 0.37));
      expect(now.length).toBe(climate.blooms + climate.showers);
      for (const b of now) {
        if (b.vigour <= 0) continue;
        expect(Math.hypot(b.x, b.z)).toBeLessThanOrEqual(climate.bloomReach);
        const above = groundAt(b.x, b.z) - SEA_LEVEL;
        if (b.land) { land++; expect(above).toBeGreaterThan(0.5); expect(above).toBeLessThan(14); }
        else { sea++; expect(above).toBeLessThan(-3); }
      }
    }
    expect(sea).toBeGreaterThan(20);
    expect(land).toBeGreaterThan(20);
  });

  it('come and go, and are somewhere else each time', () => {
    const places = new Set<string>();
    let away = 0, seen = 0;
    for (let tick = 0; tick < 60000; tick += 300) {
      const b = bloomsAt(tick, 0.1)[0];
      seen++;
      if (b.vigour <= 0) away++;
      else places.add(`${Math.round(b.x)},${Math.round(b.z)}`);
    }
    expect(away / seen).toBeGreaterThan(0.2);
    expect(away / seen).toBeLessThan(0.45);
    expect(places.size).toBeGreaterThan(5);
  });

  it('can be turned off', () => {
    setClimate({ blooms: 0, showers: 0 });
    expect(bloomsAt(1000, 0.2)).toEqual([]);
  });

  it('make the water rich and the ground wet where they are', () => {
    const bloom: Bloom = { slot: 0, x: 200, z: 0, vigour: 1, land: false, cycle: 0 };
    expect(richness(200, 0, [], [bloom])).toBeGreaterThan(richness(200, 0, []) + 0.3);
    expect(richness(200 + climate.bloomRadius + 1, 0, [], [bloom])).toBeCloseTo(richness(200 + climate.bloomRadius + 1, 0, []));
    expect(bloomAt(200, 0, [bloom], true)).toBe(0); // a bloom is not a shower
    expect(moisture(20, 1)).toBe(1);
    expect(moisture(20, 0)).toBeLessThan(0.5);
  });

  it('fill with food that has to be found, and stop filling when nobody comes', () => {
    setClimate({ seaVents: 0, lakeSeeps: 0, genesis: 0, bloomFood: 20 });
    const w: World = createWorld(mulberry32(3));
    w.beings.clear(); w.lineage.clear(); w.food.clear();
    // one far-off being keeps the world from restarting life
    const g = cell(0);
    for (let i = 1; i <= 12; i++) {
      w.beings.set(i, { id: i, x: -300 + i, y: groundAt(-300 + i, 300) + 1, z: 300, vx: 0, vy: 0, vz: 0, energy: 30, age: 0 });
      w.lineage.set(i, { beingId: i, parentId: 0, generation: 0, born: 0, genome: g });
    }
    w.meta.nextId = 1000;
    const r = mulberry32(4);
    for (let i = 0; i < 900; i++) step(w, r);
    const live = bloomsOf(w).filter((b) => b.vigour > 0);
    expect(live.length).toBeGreaterThan(0);
    for (const bl of live) {
      let held = 0;
      for (const f of w.food.values()) if (Math.hypot(f.x - bl.x, f.z - bl.z) <= climate.bloomRadius + 1.5) held++;
      // (two that overlap share what lies between them)
      expect(held).toBeLessThan(climate.bloomHold * 2);
    }
    // everything that appeared lies in or near a bloom or a shower that was there at some point
    expect(w.food.size).toBeGreaterThan(20);
    expect(w.food.size).toBeLessThanOrEqual((climate.blooms + climate.showers) * (climate.bloomHold + 1) * 2);
  });
});

describe('the urge to roam', () => {
  it('is given to genomes written before it existed', () => {
    const old = JSON.parse(JSON.stringify(cell(0.9)));
    delete old.behaviour.roam;
    expect(decodeGenome(JSON.stringify(old)).behaviour.roam).toBe(ROAM_DEFAULT);
  });

  it('wakes with a full belly or with youth, and only where the genes carry it', () => {
    expect(restlessness(0.8, 0.2, 2000, 3000)).toBe(0); // hungry and grown
    expect(restlessness(0.8, 0.9, 2000, 3000)).toBeCloseTo(0.8); // fed
    expect(restlessness(0.8, 0.2, 0, 3000)).toBeGreaterThan(0.4); // young
    expect(restlessness(-0.5, 0.9, 0, 3000)).toBe(0); // a stay-at-home
  });

  it('sends a fed roamer off on a course of its own, and leaves a stay-at-home where it is', () => {
    const heading = journeyHeading(7, 5000);
    const roamer = reflexDecider.decide(percept({ energy: 36 }), cell(0.9), rng);
    const homebody = reflexDecider.decide(percept({ energy: 36 }), cell(-0.5), rng);
    expect(dot(roamer.thrust, heading)).toBeGreaterThan(0.5);
    expect(Math.hypot(...homebody.thrust)).toBeLessThan(0.05);
    // a journey is paid for: the roamer works harder than a fed being with nowhere to go
    expect(Math.hypot(...roamer.thrust)).toBeGreaterThan(0.6);
  });

  it('holds a course for minutes at a time', () => {
    const a = journeyHeading(11, 10000), b = journeyHeading(11, 10000 + 1800);
    expect(dot(a, b)).toBeGreaterThan(0.7);
  });

  it('lets the hungry follow the scent of a bloom, by how far each lineage will go for one', () => {
    const vent = { offset: [20, 0, 0] as Vec3, dist: 20 };
    const near = { offset: [0, 0, 8] as Vec3, dist: 8 }, far = { offset: [0, 0, 30] as Vec3, dist: 30 };
    const toward = (roam: number, bloom: typeof near) => reflexDecider.decide(percept({ energy: 6, vent, bloom }), cell(roam), rng).thrust;
    // a bloom much nearer than the vent draws anyone
    expect(toward(-0.5, { offset: [0, 0, 3.5], dist: 3.5 })[2]).toBeGreaterThan(0.5);
    expect(toward(0.3, near)[2]).toBeGreaterThan(0.5);
    // one further off than the vent draws only a roamer
    expect(toward(0.9, far)[2]).toBeGreaterThan(0.5);
    expect(toward(0, far)[0]).toBeGreaterThan(0.5);
    // and food in sight beats any scent
    const fed = reflexDecider.decide(percept({ energy: 6, vent, bloom: near, food: [{ id: 1, offset: [-2, 0, 0], dist: 2, energy: 5 }] }), cell(0.3), rng);
    expect(fed.thrust[0]).toBeLessThan(-0.5);
  });

  it('sends the young of a roaming lineage away from their kin, and keeps the rest together', () => {
    const kin = [{ id: 2, offset: [3, 0, 0] as Vec3, dist: 3, radius: 1, kin: true, canEatIt: false, canEatMe: false }];
    const young = reflexDecider.decide(percept({ energy: 6, age: 10, beings: kin }), cell(0.9), rng);
    const grown = reflexDecider.decide(percept({ energy: 6, age: 2000, beings: kin }), cell(0.9), rng);
    const heading = journeyHeading(7, 5000);
    // the pull of kin on the young roamer is away; take out the course it has set to see it
    expect(young.thrust[0] - heading[0] * dot(young.thrust, heading)).toBeLessThan(grown.thrust[0]);
    expect(grown.thrust[0]).toBeGreaterThan(0);
  });
});

describe('a carcass', () => {
  it('is worth more when the body died with its stores full', () => {
    const left = (carcass: number) => {
      setClimate({ seaVents: 0, lakeSeeps: 0, genesis: 0, blooms: 0, showers: 0, carcass });
      const w: World = createWorld(mulberry32(3));
      w.beings.clear(); w.lineage.clear(); w.food.clear();
      const g = cell(0);
      g.lifespan = 400;
      for (let i = 1; i <= 12; i++) {
        w.beings.set(i, { id: i, x: i * 3, y: 6, z: 0, vx: 0, vy: 0, vz: 0, energy: 30, age: i === 1 ? 400 : 0 });
        w.lineage.set(i, { beingId: i, parentId: 0, generation: 0, born: 0, genome: { ...g, behaviour: { ...g.behaviour, seek: 0, splitAt: 0.95 } } });
      }
      w.meta.nextId = 1000;
      const d = step(w, mulberry32(4));
      expect(d.died).toContain(1);
      let energy = 0;
      for (const f of w.food.values()) energy += f.energy;
      resetClimate();
      return energy;
    };
    expect(left(0.5)).toBeGreaterThan(left(0) + 8);
  });
});

describe('measuring range', () => {
  it('counts the squares of the world that are lived in', () => {
    const w = createWorld(mulberry32(2));
    const v = variety(w);
    expect(v.squares).toBeGreaterThan(0);
    expect(v.fed).toBeGreaterThan(0);
    expect(v.roam).toBeGreaterThan(-0.2);
    expect(v.roamers).toBeGreaterThanOrEqual(0);
  });
});

describe('getting somewhere', () => {
  const food = (x: number, z: number) => ({ id: 1, offset: [x, 0, z] as Vec3, dist: Math.hypot(x, z), energy: 8 });
  const heading = (p: Percept, g = cell(0)) => reflexDecider.decide(p, g, rng).thrust;
  const moving = (going: Vec3, over: Partial<Percept>): Percept => { const p = percept(over); return { ...p, self: { ...p.self, going } }; };

  it('makes for one food, not for the middle of several', () => {
    const t = heading(percept({ food: [food(3, 0), food(-3.1, 0), food(0, 3.2)] }));
    expect(t[0]).toBeGreaterThan(0.2);
    expect(Math.abs(t[2])).toBeLessThan(0.05);
  });

  it('would rather go on than turn round, unless what lies behind is far nearer', () => {
    const near = [food(-3, 0), food(4, 0)];
    expect(heading(moving([1, 0, 0], { food: near }))[0]).toBeGreaterThan(0);
    expect(heading(moving([-1, 0, 0], { food: near }))[0]).toBeLessThan(0);
    expect(heading(moving([1, 0, 0], { food: [food(-1, 0), food(6, 0)] }))[0]).toBeLessThan(0);
  });

  it('stays at a bloom it has come to, instead of setting out and being called back', () => {
    const rover = cell(1.5), at = percept({ energy: 38, bloom: { offset: [2, 0, 0], dist: 2, within: 6 } });
    expect(Math.hypot(...heading(at, rover))).toBeLessThan(0.05);
    expect(Math.hypot(...heading(percept({ energy: 38 }), rover))).toBeGreaterThan(0.2); // (with none in smell it sets out)
  });
});
