/**
 * The breeding pool (src/bench/pool.ts) and the water it swims in (src/bench/swim.ts): nothing travels without
 * pushing on the water, a stroke can be learned and handed down, and the same seed breeds the same swimmers.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layout, mulberry32, primordialGenome, sanitize, type Genome } from '../src/sim/index';
import { handDown, Pool } from '../src/bench/pool';
import { bodyFrom, flail, genes, Learner, swim, trial } from '../src/bench/swim';

const bodies = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: Genome['body'] }[];
const beast = (name: string) => sanitize({ ...primordialGenome(mulberry32(7)), body: bodies.find((b) => b.name === name)!.body });
const school = (name: string, tries: number) => {
  const b = bodyFrom(layout(beast(name))), l = new Learner(genes(b), flail(b), 0.5, mulberry32(1));
  while (l.tries < tries) l.step((w) => trial(b, w));
  return { b, l };
};

describe('the water', () => {
  it('leaves a body that holds still where it is', () => {
    const b = bodyFrom(layout(beast('Dart'))), r = swim(b, new Array(genes(b)).fill(0), 4);
    expect(Math.hypot(r.x, r.y, r.z)).toBeLessThan(1e-9);
    expect(r.work).toBeLessThan(1e-9);
  });

  it('carries a body that beats both sides alike straight on, and one that beats them in turn not', () => {
    const g = beast('Mote');
    g.body.kids = [{ op: 'mirror', of: { op: 'part', shape: 'capsule', role: 'flagellum', size: 0.7, dir: [0.7, 0, -0.7] } }];
    const b = bodyFrom(layout(g)), beat = (sides: number) => swim(b, [0, 1, 0, 0.5, sides, 0, 0], 4);
    expect(b.groups).toHaveLength(1); // the pair is one gene, and one rhythm
    expect(Math.abs(beat(0).x)).toBeLessThan(1e-6);
    expect(Math.abs(beat(0).z)).toBeGreaterThan(0.05);
    expect(Math.abs(beat(1).x)).toBeGreaterThan(1e-4);
  });

  it('gives the same swim every time, and bodies stay within a sane speed', () => {
    const { b, l } = school('Needle', 48);
    const a = swim(b, l.best, 6), c = swim(b, l.best, 6);
    expect(a).toEqual(c);
    expect(Math.hypot(a.x, a.y, a.z) / 6).toBeLessThan(6);
  });
});

describe('learning to swim', () => {
  it('finds a stroke that a newborn does not have, and steers with it', () => {
    const { b, l } = school('Dart', 300);
    expect(l.bestScore).toBeGreaterThan(trial(b, flail(b)) + 0.2);
    expect(swim(b, l.best, 6).z).toBeGreaterThan(1.5);
    // asked to go to one side, it ends up further to that side than when asked to go to the other
    expect(swim(b, l.best, 6, 1.2).x).toBeGreaterThan(swim(b, l.best, 6, -1.2).x + 1);
  });

  it('hands a stroke down whole to the same body, and in part to one that has changed', () => {
    const { b, l } = school('Dart', 60);
    expect(handDown(b, l.best, b)).toEqual(l.best);
    const other = bodyFrom(layout(beast('Needle')));
    expect(handDown(b, l.best, other)).toHaveLength(genes(other));
  });
});

describe('the breeding pool', () => {
  it('breeds the same swimmers from the same seed, and never loses its best', () => {
    const run = () => { const p = new Pool(beast('Mote'), 3); for (let i = 0; i < 8; i++) p.step(); return p; };
    const a = run(), b = run();
    expect(a.samples).toEqual(b.samples);
    expect(a.swimmers.length).toBeLessThanOrEqual(a.options.keep);
    for (let i = 1; i < a.samples.length; i++) expect(a.samples[i].best).toBeGreaterThanOrEqual(a.samples[i - 1].best);
    expect(a.best!.speed).toBeGreaterThan(a.samples[0].speed);
  });

  it('is empty for a body with nothing to swim with', () => {
    const g = beast('Mote');
    g.body.kids = [];
    const p = new Pool(g, 1);
    expect(p.best).toBeUndefined();
    expect(p.step()).toEqual([]);
  });

  it('tries one stroke a body when nobody learns', () => {
    const p = new Pool(beast('Mote'), 1, { schooling: 'told' });
    for (let i = 0; i < 5; i++) p.step();
    expect(p.tries).toBeLessThanOrEqual(1 + 5 * p.options.young);
  });
});
