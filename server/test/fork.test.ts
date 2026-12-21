/**
 * Forking the live world into the behaviour lab (src/bench/fork.ts): rows as the live database gives them
 * become a world around one being that a tank runs on, inside its fence, with the food kept at the level it had.
 */
import { describe, expect, it } from 'vitest';
import { createWorld, encodeMind, mulberry32, step, type World } from '../src/sim/index';
import { forkBox, forkFromRows, type LiveRows } from '../src/bench/fork';
import { FORK_SCENARIO, Tank } from '../src/bench/tank';

/** A world as rows, the way the page reads them over SQL (camelCase), inside a box. */
function rowsOf(w: World, x: number, z: number): LiveRows {
  const { x0, x1, z0, z1 } = forkBox(x, z);
  const inside = (p: { x: number; z: number }) => p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1;
  const beings = [...w.beings.values()].filter(inside);
  const ids = new Set(beings.map((b) => b.id));
  return {
    world: { tick: w.meta.tick, nextId: w.meta.nextId, ventPhase: w.meta.ventPhase, maxGeneration: w.meta.maxGeneration, maxParts: w.meta.maxParts, milestones: JSON.stringify(w.meta.milestones) },
    beings: beings.map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z, energy: b.energy })),
    genomes: [...w.lineage.values()].filter((l) => ids.has(l.beingId)).map((l) => ({ beingId: l.beingId, parentId: l.parentId, generation: l.generation, born: l.born, hue: l.genome.hue, dna: JSON.stringify(l.genome) })),
    memories: [...(w.minds ?? new Map()).entries()].filter(([id]) => ids.has(id)).map(([beingId, m]) => ({ beingId, mind: encodeMind(m) })),
    food: [...w.food.values()].filter(inside).map((f) => ({ ...f })),
    pieces: [], sites: [], bonds: [],
  };
}

describe('forking the live world', () => {
  it('runs a piece of a world on, fenced, with its food kept at the live level', () => {
    const live = createWorld(mulberry32(4), 60, 400);
    const rng = mulberry32(5);
    for (let i = 0; i < 300; i++) step(live, rng);
    const someone = [...live.beings.values()][0];
    const fork = forkFromRows(rowsOf(live, someone.x, someone.z), someone.x, someone.z);
    expect(fork.world.beings.has(someone.id)).toBe(true);
    expect(fork.world.meta.tick).toBe(live.meta.tick);
    const before = fork.world.beings.size, level = fork.foodLevel;
    const tank = new Tank(FORK_SCENARIO, live.lineage.get(someone.id)!.genome, 1, { fork });
    tank.world.watch = { id: someone.id };
    tank.run(300);
    Tank.release();
    const a = tank.arena;
    for (const b of tank.world.beings.values()) {
      expect(Math.abs(b.x - a.x)).toBeLessThanOrEqual(a.half + 1e-9);
      expect(Math.abs(b.z - a.z)).toBeLessThanOrEqual(a.half + 1e-9);
      expect(tank.world.lineage.has(b.id)).toBe(true);
    }
    expect(before).toBeGreaterThan(0);
    // nothing is sown outside: the piece's own food, topped up to where it was (and what the dead leave)
    expect(tank.world.food.size).toBeGreaterThanOrEqual(Math.min(level, 1));
    expect(tank.world.food.size).toBeLessThanOrEqual(level * 1.5 + 10);
    for (const f of tank.world.food.values()) {
      expect(Math.abs(f.x - a.x)).toBeLessThanOrEqual(a.half + 1e-9);
      expect(Math.abs(f.z - a.z)).toBeLessThanOrEqual(a.half + 1e-9);
    }
  });
});
