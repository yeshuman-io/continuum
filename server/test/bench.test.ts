/**
 * The Emergent bench's trial tanks (src/bench/tank.ts): a tank holds only its cast and their young,
 * inside its fence; the same seed gives the same run; the world's dials are put back afterwards.
 */
import { describe, expect, it } from 'vitest';
import { climate, groundAt, mulberry32, primordialGenome, SEA_LEVEL, type Genome } from '../src/sim/index';
import { ARENAS, scenarioById, SCENARIOS, Tank } from '../src/bench/tank';

const cell = (): Genome => primordialGenome(mulberry32(3));

describe('trial tanks', () => {
  it('every arena is the kind of place it says it is', () => {
    const wet = (a: (typeof ARENAS)[keyof typeof ARENAS]) => groundAt(a.x, a.z) < SEA_LEVEL;
    for (const id of ['open-sea', 'deep', 'shallows'] as const) expect(wet(ARENAS[id]), id).toBe(true);
    for (const id of ['lowland', 'slope', 'cliff', 'ridge'] as const) expect(wet(ARENAS[id]), id).toBe(false);
    expect(SEA_LEVEL - groundAt(ARENAS.deep.x, ARENAS.deep.z)).toBeGreaterThan(30);
  });

  it('holds only its cast and their young, inside the fence, and puts the dials back', () => {
    const tank = new Tank(scenarioById('open-water')!, cell(), 1).run(400);
    const a = tank.arena;
    const cast = new Set([...tank.world.lineage.values()].filter((l) => l.parentId === 0).map((l) => l.beingId));
    expect(cast.size).toBe(12);
    for (const b of tank.world.beings.values()) {
      expect(Math.abs(b.x - a.x)).toBeLessThanOrEqual(a.half + 1e-9);
      expect(Math.abs(b.z - a.z)).toBeLessThanOrEqual(a.half + 1e-9);
      // follow the line back: it ends in the cast, never in a cell that arose on its own
      let id = b.id;
      while (tank.world.lineage.get(id)!.parentId) id = tank.world.lineage.get(id)!.parentId;
      expect(cast.has(id)).toBe(true);
    }
    expect(climate.respawn).toBe(0);
    Tank.release();
    expect(climate.respawn).toBe(1);
    expect(climate.foodRate).toBeGreaterThan(0);
  });

  it('gives the same run for the same seed, and a different one for another', () => {
    const run = (seed: number) => { const r = new Tank(scenarioById('walk')!, cell(), seed).run(300).report(); Tank.release(); return r; };
    expect(run(4).samples).toEqual(run(4).samples);
    expect(run(5).samples).not.toEqual(run(4).samples);
  });

  it('runs every scenario', () => {
    for (const s of SCENARIOS) {
      const r = new Tank(s, cell(), 2).run(100).report();
      expect(r.samples.length, s.id).toBeGreaterThan(5);
      expect(r.checks.length, s.id).toBe(s.checks.length);
    }
    Tank.release();
  });
});
