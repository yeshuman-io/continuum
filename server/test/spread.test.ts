/**
 * What spreads life out: a young one needs room where it comes to rest, and some young
 * are cast off to be carried far, downwind on land and with the current in the water.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  ashore, CARRY_LEAST, CAST_DEFAULT, climate, createWorld, decodeGenome, encodeGenome, groundAt, mulberry32, mutate, phenotype, phenotypeAt, primordialGenome,
  resetClimate, sanitize, SEA_LEVEL, setClimate, step, TICK_SECONDS, windAt, type Genome, type World,
} from '../src/sim/index';
import { SMALL_WORLD } from './setup';

/** A still, empty world: no vents, no finds, nothing arising on its own. */
const still = { seaVents: 0, lakeSeeps: 0, genesis: 0, blooms: 0, showers: 0, respawn: 0 };
afterEach(() => { resetClimate(); setClimate(SMALL_WORLD); });

/** A simple cell that stays where it is put, lives long and divides alone whenever it is fed. */
function cell(rng: () => number, cast: number): Genome {
  const g = primordialGenome(rng);
  Object.assign(g.behaviour, { seek: 0, wander: 0, flock: 0, roam: 0, climb: 0, ashore: 0, adhesion: 0, mate: 0, build: 0, splitAt: 0.3, cast });
  g.lifespan = 6000;
  g.mutationRate = 0.02;
  return sanitize(g);
}

function put(world: World, g: Genome, x: number, y: number, z: number): number {
  const id = world.meta.nextId++;
  world.beings.set(id, { id, x, y, z, vx: 0, vy: 0, vz: 0, energy: phenotype(g).capacity, age: 100 });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: 0, genome: g });
  return id;
}

/** Keep these fed, run the world, and return every young one born to them: where, and with how much. */
function breed(world: World, rng: () => number, parents: number[], ticks: number) {
  const young: { parent: number; x: number; y: number; z: number; energy: number; far: number; tick: number }[] = [];
  const mine = new Set(parents);
  for (let t = 0; t < ticks; t++) {
    for (const id of parents) {
      const b = world.beings.get(id);
      if (b) b.energy = phenotype(world.lineage.get(id)!.genome).capacity;
    }
    const d = step(world, rng);
    for (const id of d.born) {
      const lin = world.lineage.get(id), b = world.beings.get(id);
      if (!lin || !b || !mine.has(lin.parentId)) continue;
      const p = world.beings.get(lin.parentId)!;
      young.push({ parent: lin.parentId, x: b.x, y: b.y, z: b.z, energy: b.energy, far: Math.hypot(b.x - p.x, b.z - p.z), tick: world.meta.tick });
    }
  }
  return young;
}

describe('the cast gene', () => {
  it('is given to genomes from before it existed, and stays in range under mutation', () => {
    const old = JSON.parse(encodeGenome(primordialGenome(mulberry32(1))));
    delete old.behaviour.cast;
    expect(decodeGenome(JSON.stringify(old)).behaviour.cast).toBe(CAST_DEFAULT);
    const rng = mulberry32(4);
    let g = primordialGenome(rng);
    g.mutationRate = 0.6;
    for (let i = 0; i < 300; i++) {
      g = mutate(g, rng);
      expect(g.behaviour.cast).toBeGreaterThanOrEqual(0);
      expect(g.behaviour.cast).toBeLessThanOrEqual(1);
    }
  });
});

describe('room', () => {
  /** Forty cells packed together and one alone far off, all fed: who gets to have young? */
  const crowdAndLoner = (room: number) => {
    setClimate({ ...still, room, roomRange: 8, carry: 0 });
    const rng = mulberry32(7);
    const world = createWorld(rng, 0, 0);
    const g = cell(rng, 0);
    const crowd: number[] = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2, r = 1 + (i % 4);
      crowd.push(put(world, g, Math.cos(a) * r, 8, Math.sin(a) * r));
    }
    const loner = put(world, g, 60, 8, 0);
    const young = breed(world, rng, [...crowd, loner], 25);
    return { inCrowd: young.filter((y) => y.parent !== loner).length, alone: young.filter((y) => y.parent === loner).length };
  };

  it('goes to the one in open water, and a crowd has few young', () => {
    const free = crowdAndLoner(0), tight = crowdAndLoner(6);
    // with no such rule everyone divides as fast as it is fed
    expect(free.inCrowd).toBeGreaterThan(200);
    // with it, the crowd's young are mostly shaded out and the loner's take
    expect(tight.inCrowd).toBeLessThan(free.inCrowd / 4);
    expect(tight.alone).toBeGreaterThan(5);
    expect(tight.alone).toBeGreaterThan(free.alone * 0.6);
  });
});

describe('carried young', () => {
  const brood = (cast: number, carry = 30) => {
    setClimate({ ...still, room: 0, carry, carryCost: 0.25 });
    const rng = mulberry32(9);
    const world = createWorld(rng, 0, 0);
    const g = cell(rng, cast);
    const id = put(world, g, 0, 8, 0);
    return { young: breed(world, rng, [id], 120), g };
  };

  it('settle beside the parent when it does not cast them off', () => {
    const { young } = brood(0);
    expect(young.length).toBeGreaterThan(20);
    for (const y of young) expect(y.far).toBeLessThan(CARRY_LEAST);
    // and with the rule off, the gene does nothing
    for (const y of brood(1, 0).young) expect(y.far).toBeLessThan(CARRY_LEAST);
  });

  it('go far with the current when it does, stay in the water, and pay for the journey', () => {
    const near = brood(0), far = brood(1);
    expect(far.young.length).toBeGreaterThan(20);
    const larva = phenotypeAt(far.g, 0).radius;
    for (const y of far.young) {
      expect(y.far).toBeGreaterThanOrEqual(CARRY_LEAST - 0.5);
      expect(ashore(groundAt(y.x, y.z), larva)).toBe(false);
      expect(y.y).toBeLessThan(SEA_LEVEL);
    }
    const mean = far.young.reduce((n, y) => n + y.far, 0) / far.young.length;
    expect(mean).toBeGreaterThan(18);
    expect(mean).toBeLessThan(60);
    // a few go much further than most
    expect(Math.max(...far.young.map((y) => y.far))).toBeGreaterThan(mean * 2);
    // any way the current runs, not one way
    expect(far.young.some((y) => y.x > 0)).toBe(true);
    expect(far.young.some((y) => y.x < 0)).toBe(true);
    // the journey takes a quarter of what the young one was given
    const given = (set: typeof far.young) => set.reduce((n, y) => n + y.energy, 0) / set.length;
    expect(given(far.young) / given(near.young)).toBeGreaterThan(0.6);
    expect(given(far.young) / given(near.young)).toBeLessThan(0.85);
  });

  it('go downwind on land, and come down on land', () => {
    setClimate({ ...still, room: 0, carry: 20, carryCost: 0.25, dryWithHeight: 0 });
    const rng = mulberry32(3);
    const world = createWorld(rng, 0, 0);
    const g = cell(rng, 1);
    // a broad stretch of low dry ground: the nearest such spot to the south-east shore
    let at: { x: number; z: number } | undefined;
    for (let r = 100; r < 200 && !at; r += 4) {
      for (let a = 0; a < Math.PI * 2 && !at; a += 0.2) {
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        let dry = 0;
        for (let k = 0; k < 16; k++) if (groundAt(x + Math.cos(k) * 25, z + Math.sin(k) * 25) > SEA_LEVEL + 0.5) dry++;
        if (groundAt(x, z) > SEA_LEVEL + 0.5 && dry >= 15) at = { x, z };
      }
    }
    expect(at).toBeDefined();
    const id = put(world, g, at!.x, groundAt(at!.x, at!.z) + phenotype(g).radius, at!.z);
    const young = breed(world, rng, [id], 150);
    expect(young.length).toBeGreaterThan(10);
    const larva = phenotypeAt(g, 0).radius;
    let along = 0;
    for (const y of young) {
      expect(ashore(groundAt(y.x, y.z), larva)).toBe(true);
      const [wx, wz] = windAt(y.tick * TICK_SECONDS), w = Math.hypot(wx, wz);
      const p = world.beings.get(id)!;
      along += ((y.x - p.x) * wx + (y.z - p.z) * wz) / w / Math.max(1e-6, y.far);
    }
    // on average they lie well downwind of the parent (1 would be dead downwind)
    expect(along / young.length).toBeGreaterThan(0.6);
    expect(climate.carry).toBe(20);
  });
});
