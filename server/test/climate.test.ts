import { afterEach, describe, expect, it } from 'vitest';
import {
  CALM, climate, createWorld, groundAt, latitude, moisture, mulberry32, phenotype, primordialGenome, resetClimate, richness, sanitize, seaReach, SEA_LEVEL,
  seaSupply, setClimate, shareOut, snowLine, step, sunAt, variety, ventsAt, ventsOf, type Genome, type World,
} from '../src/sim/index';

afterEach(() => resetClimate());

const NOON = climate.dayTicks / 2;

/** A simple body that lives on light. */
function lightEater(hue = 0.3): Genome {
  const g = primordialGenome(mulberry32(5));
  g.hue = hue;
  g.body = { ...g.body, kids: [{ op: 'part', shape: 'sphere', role: 'photo', size: 1.2, dir: [0, 1, 0] }] };
  g.behaviour = { ...g.behaviour, wander: 0, seek: 0, build: 0, ashore: 0, climb: 0, flock: 0, splitAt: 0.99 };
  delete g.recipe;
  return sanitize(g);
}

/** An empty world at a given hour, with the given beings near the surface of the open sea. */
function worldWith(tick: number, beings: { g: Genome; x: number; z: number }[]): World {
  const w = createWorld(mulberry32(3));
  w.beings.clear(); w.lineage.clear(); w.food.clear();
  w.meta.tick = tick;
  beings.forEach(({ g, x, z }, i) => {
    w.beings.set(i + 1, { id: i + 1, x, y: SEA_LEVEL - 1.5, z, vx: 0, vy: 0, vz: 0, energy: 20, age: phenotype(g).grownAt }); // (grown: a larva's pad is a small one)
    w.lineage.set(i + 1, { beingId: i + 1, parentId: 0, generation: 0, born: tick, genome: g });
  });
  w.meta.nextId = 1000;
  return w;
}

/** What being 1 has gained after one tick. */
function gainOf(w: World): number {
  step(w, mulberry32(9));
  return (w.beings.get(1)?.energy ?? 0) - 20;
}

describe('the sun', () => {
  it('rises and sets: dark at midnight, bright at noon', () => {
    expect(sunAt(0).light).toBe(0);
    expect(sunAt(NOON).light).toBeGreaterThan(1);
    expect(sunAt(climate.dayTicks).light).toBe(0);
    let lit = 0;
    for (let t = 0; t < climate.dayTicks; t++) if (sunAt(t).light > 0) lit++;
    expect(lit / climate.dayTicks).toBeGreaterThan(0.45);
    expect(lit / climate.dayTicks).toBeLessThan(0.7);
  });

  it('gives the north long days in its summer and long nights in its winter, and the south the reverse', () => {
    const year = climate.dayTicks * climate.yearDays;
    const litDuring = (from: number, z: number) => {
      let lit = 0;
      for (let t = from; t < from + climate.dayTicks; t++) if (sunAt(t, z).light > 0) lit++;
      return lit;
    };
    const north = -150, south = 150;
    expect(latitude(north)).toBeGreaterThan(0);
    const midsummer = Math.floor(year / 4), midwinter = Math.floor((3 * year) / 4);
    expect(litDuring(midsummer, north)).toBeGreaterThan(litDuring(midsummer, south) + 100);
    expect(litDuring(midwinter, north)).toBeLessThan(litDuring(midwinter, south) - 100);
    // and the cold comes down the hills in winter
    expect(snowLine(sunAt(midwinter + NOON, north))).toBeLessThan(snowLine(sunAt(midsummer + NOON, north)) - 5);
  });

  it('feeds light organs by day and not at all by night', () => {
    const g = lightEater();
    const [v] = ventsAt(NOON, 0.5).filter((x) => x.vigour >= 1 && !x.lake);
    const by = (tick: number) => {
      const w = worldWith(tick, [{ g, x: v.x, z: v.z }]);
      w.meta.ventPhase = 0.5;
      return gainOf(w);
    };
    expect(by(NOON)).toBeGreaterThan(0);
    expect(by(0)).toBeLessThan(0);
    // a body burns more slowly in the dark
    setClimate({ nightRest: 1 });
    const awake = by(0);
    resetClimate();
    expect(by(0)).toBeGreaterThan(awake);
  });
});

describe('the vents', () => {
  it('are the same for everyone who asks, and sit on the deep sea floor or in a lake', () => {
    expect(ventsAt(12345, 3.2)).toEqual(ventsAt(12345, 3.2));
    for (const t of [0, 5000, 40000, 200000]) {
      const vents = ventsAt(t, 1.7);
      expect(vents).toHaveLength(climate.seaVents + climate.lakeSeeps);
      for (const v of vents) {
        const depth = SEA_LEVEL - groundAt(v.x, v.z);
        if (v.lake) {
          expect(depth).toBeGreaterThan(1);
          expect(Math.hypot(v.x, v.z)).toBeGreaterThan(seaReach());
        } else {
          expect(depth).toBeGreaterThanOrEqual(7);
        }
      }
      // the first keeps to the old heart of the sea
      expect(Math.hypot(vents[0].x, vents[0].z)).toBeLessThanOrEqual(26);
    }
  });

  it('die, lie dormant and open again somewhere else', () => {
    const seen = new Map<number, { x: number; z: number }[]>();
    let dormant = 0, flowing = 0;
    for (let t = 0; t < climate.ventCycle * 4; t += 50) {
      for (const v of ventsAt(t, 2.4)) {
        if (v.vigour > 0) flowing++; else dormant++;
        const places = seen.get(v.slot) ?? [];
        if (!places.some((p) => p.x === v.x && p.z === v.z)) places.push({ x: v.x, z: v.z });
        seen.set(v.slot, places);
      }
    }
    expect(dormant).toBeGreaterThan(0);
    expect(dormant / (dormant + flowing)).toBeCloseTo(climate.ventRest, 1);
    for (const places of seen.values()) expect(places.length).toBeGreaterThanOrEqual(2);
  });

  it('make the water above them rich, and leave the open sea thin', () => {
    const vents = ventsAt(NOON, 0.5);
    const v = vents.find((x) => x.vigour >= 1 && !x.lake)!;
    expect(richness(v.x, v.z, vents)).toBeGreaterThan(0.95);
    // somewhere in deep water far from every living vent
    let far: [number, number] | undefined;
    for (let a = 0; a < 6.28 && !far; a += 0.1) for (let r = 5; r < seaReach(); r += 5) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (SEA_LEVEL - groundAt(x, z) > 10 && vents.every((o) => Math.hypot(o.x - x, o.z - z) > climate.plumeRadius + 2)) { far = [x, z]; break; }
    }
    expect(far).toBeDefined();
    expect(richness(far![0], far![1], vents)).toBeCloseTo(climate.openSea, 5);
    // a quiet sea still holds a little
    expect(seaSupply(vents.map((o) => ({ ...o, vigour: 0 })))).toBeGreaterThan(0);
  });

  it('spark new life when one opens with nothing living near it', () => {
    const seed = 0.5;
    // find a moment when a sea vent opens
    let opening = -1, slot = -1;
    for (let t = 1; t < climate.ventCycle * 3 && opening < 0; t++) {
      const now = ventsAt(t, seed), before = ventsAt(t - 1, seed);
      const i = now.findIndex((v, k) => !v.lake && v.vigour > 0 && before[k].vigour <= 0);
      if (i >= 0) { opening = t; slot = i; }
    }
    expect(opening).toBeGreaterThan(0);
    const w = worldWith(opening - 1, []);
    w.meta.ventPhase = seed;
    const d = step(w, mulberry32(4));
    const vent = ventsOf(w)[slot];
    expect(d.chronicle.some((c) => c.kind === 'genesis' && c.text.startsWith('New life'))).toBe(true);
    const near = [...w.beings.values()].filter((b) => Math.hypot(b.x - vent.x, b.z - vent.z) < 6);
    expect(near.length).toBe(climate.genesis);
  });
});

describe('finite light', () => {
  it('is shared with neighbours in the water, and most of all with those of the same colour', () => {
    const [v] = ventsAt(NOON, 0.5).filter((x) => x.vigour >= 1 && !x.lake);
    const gain = (others: number[]) => {
      const w = worldWith(NOON, [
        { g: lightEater(0.3), x: v.x, z: v.z },
        ...others.map((hue, i) => ({ g: lightEater(hue), x: v.x + 1.8 * Math.cos(i * 2.1), z: v.z + 1.8 * Math.sin(i * 2.1) })),
      ]);
      w.meta.ventPhase = 0.5;
      return gainOf(w);
    };
    const alone = gain([]), amongKin = gain([0.3, 0.31, 0.29]), amongOthers = gain([0.6, 0.75, 0.9]);
    expect(alone).toBeGreaterThan(amongOthers);
    expect(amongOthers).toBeGreaterThan(amongKin);
  });

  it('serves the richest places first when there is not enough for everyone', () => {
    const wanted = [0, 0, 100, 0, 0, 0, 0, 0, 0, 100];
    expect(shareOut(Infinity, wanted).every((f) => f === 1)).toBe(true);
    expect(shareOut(500, wanted).every((f) => f === 1)).toBe(true);
    const tight = shareOut(150, wanted);
    expect(tight[9]).toBe(1);
    expect(tight[2]).toBeCloseTo(0.5, 5);
    const tighter = shareOut(50, wanted);
    expect(tighter[9]).toBeCloseTo(0.5, 5);
    expect(tighter[2]).toBe(climate.leastShare); // thin, but never quite nothing
    // on land, the low wet ground is the best place
    expect(moisture(0)).toBeGreaterThan(moisture(12));
    expect(moisture(12)).toBeGreaterThan(moisture(30));
  });

  it('cannot feed a crowd: the minerals are enough for a few light-eaters and not for many', () => {
    const [v] = ventsAt(NOON, 0.5).filter((x) => x.vigour >= 1 && !x.lake);
    const each = (n: number) => {
      const w = worldWith(NOON, Array.from({ length: n }, (_, i) => {
        // spread wide enough that neighbours don't shade each other: only the minerals limit them
        const a = i * 2.39996, r = 4.5 * Math.sqrt(i);
        return { g: lightEater((i * 0.137) % 1), x: v.x + Math.cos(a) * r * 0.9, z: v.z + Math.sin(a) * r * 0.9 };
      }));
      w.meta.ventPhase = 0.5;
      const rng = mulberry32(9);
      step(w, rng); // the first tick measures what everyone wants
      const total = () => [...w.beings.values()].reduce((sum, b) => sum + b.energy, 0);
      const before = total();
      step(w, rng);
      return (total() - before) / n;
    };
    // (at least six beings, or the empty sea would spark new cells of its own)
    setClimate({ seaMinerals: 0 });
    const fewFree = each(6), crowdFree = each(30);
    setClimate({ seaMinerals: 6 });
    expect(each(6)).toBeCloseTo(fewFree, 6); // enough for a few
    expect(each(30)).toBeLessThan(crowdFree - 0.01); // not for a crowd
  });
});

describe('how many the world holds', () => {
  it('ships with room for 1,500, and what feeds them scaled to match', () => {
    resetClimate();
    expect(climate.seaBeings + climate.landBeings).toBe(1500);
    // the same balance as the 560 the rules were tuned for
    const k = 1500 / 560;
    for (const [dial, was] of [['foodRate', 24], ['foodMax', 450], ['ventFood', 70], ['seaMinerals', 80]] as const) {
      expect(climate[dial] / was).toBeGreaterThan(k * 0.95);
      expect(climate[dial] / was).toBeLessThan(k * 1.05);
    }
    // the rain is kept to about two thirds of that on purpose, so plants leave room on land for what walks (docs/world/BALANCE.md, "Grazing")
    expect(climate.rain / (260 * k)).toBeGreaterThan(0.6);
    expect(climate.rain / (260 * k)).toBeLessThan(0.7);
  });

  it('lets no more be born into the water than the dial allows', () => {
    const grow = (room: number) => {
      // (a seed where nobody wades out of the shallows while the sea is full: that is one more swimmer, but not a birth)
      const rng = mulberry32(6);
      const w = createWorld(rng);
      const start = w.beings.size;
      setClimate({ seaBeings: start + room, genesis: 0 });
      let most = start;
      for (let i = 0; i < 2500; i++) {
        step(w, rng);
        let swimming = 0;
        for (const b of w.beings.values()) if (SEA_LEVEL - groundAt(b.x, b.z) > 3) swimming++;
        most = Math.max(most, swimming);
      }
      return most - start;
    };
    expect(grow(4)).toBeLessThanOrEqual(4);
    expect(grow(80)).toBeGreaterThan(4);
  });
});

describe('the calm world', () => {
  it('is the old one: endless noon and three vents that never die', () => {
    setClimate(CALM);
    expect(sunAt(0).light).toBe(1);
    expect(sunAt(777, 100).light).toBe(1);
    const vents = ventsAt(5000, 1);
    expect(vents).toHaveLength(3);
    expect(vents.every((v) => v.vigour === 1)).toBe(true);
    expect(richness(80, 0, vents)).toBe(1);
  });
});

describe('variety', () => {
  it('counts the ways of living in a world', () => {
    const rng = mulberry32(11);
    const w = createWorld(rng);
    for (let i = 0; i < 300; i++) step(w, rng);
    const v = variety(w);
    expect(v.guilds).toBeGreaterThanOrEqual(1);
    expect(v.guildsEffective).toBeGreaterThanOrEqual(1);
    expect(v.top[0].share).toBeGreaterThan(0);
    expect(v.homes.land + v.homes.surface + v.homes.midwater + v.homes.floor).toBe(w.beings.size);
  });
});
