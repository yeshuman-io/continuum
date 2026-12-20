import { describe, expect, it } from 'vitest';
import {
  createWorld, describeRecipe, expandRecipe, MAX_PLAN_PIECES, MAX_PLAN_RADIUS, mulberry32, mutateRecipe, overlaps, planOf, siteBase, primordialGenome,
  randomRecipe, sanitize, sanitizeRecipe, step, topOf, type Genome, type Recipe,
} from '../src/sim/index';

const post = { op: 'piece', shape: 'column', w: 0.6, h: 2, d: 0.6 } as const;
const slab = { op: 'piece', shape: 'block', w: 1, h: 0.4, d: 1, fit: true } as const;
const gate: Recipe = { v: 1, root: { op: 'stack', of: [{ op: 'row', n: 2, gap: 1.4, of: post }, slab] } };

describe('recipes', () => {
  it('expand into an ordered plan where every piece comes after its support', () => {
    const plan = expandRecipe(gate, 13);
    expect(plan.pieces).toHaveLength(3);
    const [a, b, lintel] = plan.pieces;
    expect(a.y).toBe(0);
    expect(b.y).toBe(0);
    expect(a.x).toBeCloseTo(-1);
    expect(b.x).toBeCloseTo(1);
    // the lintel sits on the posts and spans both of them
    expect(lintel.y).toBeCloseTo(2);
    expect(lintel.sx).toBeCloseTo(2.6);
    expect(lintel.on).toBeGreaterThanOrEqual(0);
    expect(plan.height).toBeCloseTo(2.4);
    plan.pieces.forEach((p, i) => expect(p.on).toBeLessThan(i));
  });

  it('stay small however large the structure they describe', () => {
    const temple: Recipe = { v: 1, root: { op: 'stack', of: [{ op: 'ring', n: 12, r: 5, of: post }, slab, { op: 'tower', n: 4, shrink: 0.8, turn: 0.2, of: { op: 'row', n: 3, gap: 0.1, of: { op: 'piece', shape: 'block', w: 1, h: 0.6, d: 1 } } }] } };
    const plan = expandRecipe(sanitizeRecipe(temple)!, 13);
    expect(plan.pieces.length).toBe(12 + 1 + 12);
    expect(JSON.stringify(temple).length).toBeLessThan(400);
    expect(describeRecipe(temple)).toContain('ring of 12 columns');
  });

  it('lay out halls with a grid and roof them with a fitted slab and a pyramid', () => {
    const cap = { op: 'piece', shape: 'pyramid', w: 1, h: 1.5, d: 1, fit: true } as const;
    const hall: Recipe = { v: 1, root: { op: 'stack', of: [{ op: 'grid', n: 4, m: 3, gap: 1, of: post }, slab, cap] } };
    const plan = expandRecipe(sanitizeRecipe(hall)!, 13);
    expect(plan.pieces).toHaveLength(4 * 3 + 2);
    const [roof, top] = plan.pieces.slice(-2);
    // 4 by 3 posts, 1.6 apart: the roof spans them all and the pyramid sits on the roof
    expect(roof.sx).toBeCloseTo(3 * 1.6 + 0.6);
    expect(roof.sz).toBeCloseTo(2 * 1.6 + 0.6);
    expect(top.shape).toBe('pyramid');
    expect(top.y).toBeCloseTo(2.4);
    expect(top.sx).toBeCloseTo(roof.sx);
    expect(describeRecipe(hall)).toContain('hall of 4 by 3 columns');
    // a cap on a shrinking tower fits the top tier, not the base
    const spire: Recipe = { v: 1, root: { op: 'stack', of: [{ op: 'tower', n: 3, shrink: 0.5, turn: 0, of: { op: 'piece', shape: 'block', w: 2, h: 1, d: 2 } }, cap] } };
    expect(expandRecipe(spire, 13).pieces[3].sx).toBeCloseTo(0.5);
  });

  it('are clamped to hard budgets whatever they ask for', () => {
    const greedy = sanitizeRecipe({ root: { op: 'ring', n: 999, r: 500, of: { op: 'row', n: 999, gap: -5, of: { op: 'tower', n: 99, shrink: 3, turn: 0, of: { op: 'piece', shape: 'pyramid', w: 99, h: 99, d: 99 } } } } })!;
    const plan = expandRecipe(greedy, 13);
    expect(plan.pieces.length).toBeLessThanOrEqual(MAX_PLAN_PIECES);
    expect(plan.radius).toBeLessThanOrEqual(MAX_PLAN_RADIUS * 1.5);
    expect(plan.height).toBeLessThanOrEqual(13);
    expect(sanitizeRecipe({ root: { op: 'explode' } })).toBeUndefined();
    expect(sanitizeRecipe('nonsense')).toBeUndefined();
  });

  it('vary by mutation and always stay valid', () => {
    const rng = mulberry32(7);
    let r: Recipe | undefined = randomRecipe(rng, primordialGenome(rng).style);
    const seen = new Set<string>();
    for (let i = 0; i < 400 && r; i++) {
      r = mutateRecipe(r, rng, 0.4) ?? r;
      expect(sanitizeRecipe(JSON.parse(JSON.stringify(r)))).toEqual(r);
      const plan = expandRecipe(r, 13);
      expect(plan.pieces.length).toBeGreaterThan(0);
      expect(plan.pieces.length).toBeLessThanOrEqual(MAX_PLAN_PIECES);
      seen.add(describeRecipe(r));
    }
    expect(seen.size).toBeGreaterThan(10); // structure changes, not only numbers
  });

  it('are part of the genome and survive encoding', () => {
    const g = sanitize({ ...primordialGenome(mulberry32(1)), recipe: gate } as Genome);
    expect(g.recipe).toEqual(sanitizeRecipe(gate));
    const plain = sanitize({ ...primordialGenome(mulberry32(1)), recipe: { root: 5 } } as unknown as Genome);
    expect(plain.recipe).toBeUndefined();
  });
});

describe('planned structures', () => {
  it('are founded, built piece by piece by kin, and completed', () => {
    const rng = mulberry32(1);
    const world = createWorld(rng);
    const chronicle: string[] = [];
    let founded = 0;
    for (let i = 0; i < 2500; i++) {
      const d = step(world, rng);
      founded += d.sitesChanged.filter((id) => world.sites.get(id)?.progress === 0 && world.sites.get(id)?.funded === 0).length;
      chronicle.push(...d.chronicle.map((c) => c.text));
    }
    expect(founded).toBeGreaterThan(0);
    expect(chronicle.some((t) => t.includes('marked out the first planned structure'))).toBe(true);
    expect(chronicle.some((t) => t.includes('first planned structure stands complete'))).toBe(true);
    const done = [...world.sites.values()].filter((s) => s.done);
    expect(done.length).toBeGreaterThan(0);
    for (const site of done) {
      const plan = planOf(site);
      expect(site.pieceIds).toHaveLength(plan.pieces.length);
      // every piece is exactly where the plan put it, and protected from weathering
      site.pieceIds.forEach((id, k) => {
        const p = world.pieces.get(id)!;
        expect(p).toBeDefined();
        expect(topOf(p)).toBeCloseTo(siteBase(site) + plan.pieces[k].y + plan.pieces[k].sy); // a site stands on the ground at its centre
      });
    }
    // nothing loose shares space with a planned structure: rubble in the way was cleared
    const planned = new Set([...world.sites.values()].flatMap((site) => site.pieceIds));
    for (const id of planned) {
      for (const q of world.pieces.values()) {
        if (!planned.has(q.id)) expect(overlaps(world.pieces.get(id)!, q)).toBe(false);
      }
    }
    expect(world.beings.size).toBeGreaterThan(20);
  });
});
