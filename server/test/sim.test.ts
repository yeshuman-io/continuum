import { describe, expect, it } from 'vitest';
import {
  census, createWorld, decodeGenome, encodeGenome, express, layout, MAX_BODY_NODES, MAX_PARTS, mulberry32, mutate,
  nodesOf, partsOf, primordialGenome, sanitize, step, type Genome,
} from '../src/sim/index';

describe('genome', () => {
  it('round-trips through JSON', () => {
    const g = primordialGenome(mulberry32(7));
    expect(decodeGenome(encodeGenome(g))).toEqual(g);
  });

  it('stays valid under heavy mutation', () => {
    const rng = mulberry32(3);
    let g: Genome = primordialGenome(rng);
    g.mutationRate = 0.6;
    for (let i = 0; i < 2000; i++) {
      g = mutate(g, rng);
      expect(partsOf(g.body)).toBeLessThanOrEqual(MAX_PARTS);
      expect(nodesOf(g.body)).toBeLessThanOrEqual(MAX_BODY_NODES);
      expect(g.body.role).toBe('core');
      layout(g).forEach((p, j) => j > 0 && expect(p.parent).toBeLessThan(j)); // parents always precede children: it stays a tree
      const ph = express(g);
      expect(Number.isFinite(ph.upkeep) && ph.mass > 0).toBe(true);
    }
  });

  it('sanitizes hostile input (e.g. from a future LLM-directed mutation)', () => {
    const bad = { hue: 7.5, body: [{ shape: 'pyramid', role: 'laser', size: 99, parent: 5, dir: [0, 0, 0] }], behaviour: primordialGenome(mulberry32(1)).behaviour } as unknown as Genome;
    const g = sanitize(bad);
    expect(g.body.role).toBe('core');
    expect(g.body.kids![0]).toMatchObject({ role: 'store', shape: 'sphere', size: 2.2 }); // the part it could not name, clamped
    expect(g.hue).toBeLessThan(1);
    expect(layout(g)).toHaveLength(partsOf(g.body));
  });
});

describe('evolution', () => {
  it('produces generations, new organs and more complex bodies', async () => {
    const rng = mulberry32(42);
    const world = createWorld(rng);
    const kinds = new Set<string>();
    for (let i = 0; i < 4000; i++) {
      for (const c of step(world, rng).chronicle) kinds.add(c.kind);
      if (i % 500 === 499) await new Promise((r) => setTimeout(r)); // let the test runner breathe: a minute without a pause and it reports a lost worker
    }
    const c = census(world);
    expect(c.population).toBeGreaterThan(0);
    expect(c.maxGeneration).toBeGreaterThan(10);
    expect(world.meta.maxParts).toBeGreaterThan(3);
    expect(kinds.has('organ')).toBe(true);
  }, 180_000); // 4,000 ticks of a whole world: about a minute on a small machine

  it('is deterministic for a given seed', () => {
    const run = () => {
      const rng = mulberry32(9);
      const w = createWorld(rng);
      for (let i = 0; i < 300; i++) step(w, rng);
      return JSON.stringify(census(w)) + w.meta.nextId;
    };
    expect(run()).toBe(run());
  });
});
