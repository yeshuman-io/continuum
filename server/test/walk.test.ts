/** Walking on real ground (src/bench/walk.ts), with MuJoCo itself: a body stands, a gait can be learned, and a dead leg slows it. */
import { readFileSync } from 'node:fs';
import loadMujoco from '@mujoco/mujoco';
import { beforeAll, describe, expect, it } from 'vitest';
import { mulberry32, primordialGenome, sanitize, type Genome } from '../src/sim/index';
import { crossing, Herd } from '../src/bench/herd';
import { FIRST_STEPS, GRID, HALF, heights, LANDS, Practice, refine, REFLEXES, STANDER, TROTTER, UNFELT, WALK_FIRST, WALK_GENES, Walker, type Mj } from '../src/bench/walk';

const bodies = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: Genome['body'] }[];
const beast = (name: string) => sanitize({ ...primordialGenome(mulberry32(7)), body: name === 'Trotter' ? TROTTER : name === 'Stander' ? STANDER : bodies.find((b) => b.name === name)!.body });
let mj: Mj;
beforeAll(async () => { mj = (await loadMujoco()) as unknown as Mj; });

describe('the ground', () => {
  it('is the same from the same seed, no higher than asked, and level where a walk begins', () => {
    expect(heights(1, 3)).toEqual(heights(1, 3));
    expect(heights(1, 3)).not.toEqual(heights(1, 4));
    expect(Math.max(...heights(0.7, 3))).toBeLessThanOrEqual(0.7);
    const w = Walker.of(mj, beast('Trotter'))!;
    w.lay(heights(1, 3));
    expect(Math.abs(w.heightAt(0, 0) - w.heightAt(HALF / GRID, 0))).toBeLessThan(0.15);
    w.dispose();
  });
});

describe('the kinds of ground', () => {
  it('are level where a walk begins, as hard as asked, and the same from the same seed', () => {
    for (const l of LANDS) {
      const g = heights(l.usual, 3, l.id), mid = (GRID / 2) * GRID + GRID / 2;
      expect(heights(l.usual, 3, l.id), l.id).toEqual(g);
      expect(Math.max(...g) - g[mid], l.id).toBeGreaterThan(l.usual * 0.4);
      expect(Math.min(...g), l.id).toBeGreaterThanOrEqual(0);
      for (const d of [-2, 2, -2 * GRID, 2 * GRID]) expect(Math.abs(g[mid + d] - g[mid]), l.id).toBeLessThan(0.1);
    }
    const rises = new Set<string>(), g = heights(0.3, 3, 'steps');
    for (let i = 1; i < GRID; i++) rises.add(Math.abs(g[(GRID / 2) * GRID + i] - g[(GRID / 2) * GRID + i - 1]).toFixed(2));
    expect([...rises].sort()).toEqual(['0.00', '0.30']);
  });
});

describe('a herd', () => {
  it('gets better at walking, the same way from the same seed, and never keeps more than it may', () => {
    const breed = (inherit: boolean) => { const h = new Herd(mj, beast('Trotter'), 1, { inherit, keep: 4, young: 3 }); for (let i = 0; i < 6; i++) h.step(); return h; };
    const a = breed(true), b = breed(true);
    expect(a.samples).toEqual(b.samples);
    expect(a.beasts.length).toBeLessThanOrEqual(4);
    expect(a.best!.worth).toBeGreaterThan(a.samples[0].worth + 0.3);
    expect(a.beasts.some((x) => JSON.stringify(x.genome.body) !== JSON.stringify(beast('Trotter').body))).toBe(true);
    const c = crossing(mj, a.best!.genome, a.best!.gait, 'bumps', 0.4, 4);
    expect(c.speed).toBeGreaterThan(0.5);
    a.dispose(); b.dispose();
  }, 60_000);
  it('comes to nothing from a body without legs', () => { const h = new Herd(mj, beast('Mote'), 1); h.step(); expect(h.best).toBeUndefined(); });
});

describe('a walker', () => {
  it('is not made from a body without legs', () => { expect(Walker.of(mj, beast('Mote'))).toBeUndefined(); });

  it('stands where it is put, with every bestiary body the room offers', () => {
    for (const name of ['Trotter', 'Stander', 'Crawler', 'Strider', 'Star', 'Warden']) {
      const w = Walker.of(mj, beast(name))!;
      w.lay(heights(0.4, 1));
      w.place(1, 2, 0.5);
      for (let i = 0; i < 100; i++) w.tick(FIRST_STEPS, 0.5, true);
      const s = w.state();
      expect(s.up, name).toBeGreaterThan(0.8);
      expect(Math.hypot(s.x - 1, s.y - 2), name).toBeLessThan(1);
      w.dispose();
    }
  });

  it('learns to walk, keeps its feet when shoved, and gets nowhere with its legs dead', () => {
    const w = Walker.of(mj, beast('Trotter'), 0.01)!, p = new Practice(w, 0.4, 1);
    let was = p.best.score;
    for (let i = 0; i < 30; i++) { const better = p.step(); expect(p.best.score > was).toBe(better); was = p.best.score; }
    expect(p.gait).toHaveLength(WALK_GENES);
    const fine = Walker.of(mj, beast('Trotter'), 0.005)!; // on steps finer than it practised with, and ground it has not seen
    const mean = () => { let s = 0; for (let i = 0; i < 6; i++) { fine.lay(heights(0.4, 70000 + i)); s += fine.walk(p.gait, 4, (i - 2.5) * 0.2).speed / 6; } return s; };
    const sound = mean();
    expect(sound).toBeGreaterThan(1);
    for (let i = 0; i < fine.legs; i++) fine.dead.add(i);
    expect(mean()).toBeLessThan(sound / 4);
    fine.dead.clear();
    fine.place();
    for (let i = 0; i < 150; i++) { if (i === 75) fine.shove(1.5); fine.tick(p.gait, 0); }
    expect(fine.state().up).toBeGreaterThan(0.5);
    w.dispose(); fine.dispose();
  }, 60_000);

  it('feels its weight on its feet, more of it on the side that is pressed, and walks as before if its reflexes do nothing', () => {
    const w = Walker.of(mj, beast('Trotter'))!;
    w.lay(heights(0, 1));
    w.place();
    for (let i = 0; i < 60; i++) w.tick(FIRST_STEPS, 0, true);
    expect(w.load.reduce((s, x) => s + x, 0) / w.legs).toBeGreaterThan(0.6);
    expect(w.load.reduce((s, x) => s + x, 0) / w.legs).toBeLessThan(1.4);
    w.lay(heights(0.4, 5));
    expect(w.walk([...FIRST_STEPS, ...UNFELT], 2)).toEqual(w.walk(FIRST_STEPS, 2));
    const knocked = w.walk(FIRST_STEPS, 2, 0, [{ at: 1, across: 3 }]);
    expect(knocked).not.toEqual(w.walk(FIRST_STEPS, 2));
    w.dispose();
  });

  it('takes up its reflexes once it can walk, and starts them from the walk it has', () => {
    const w = Walker.of(mj, beast('Trotter'), 0.01)!, p = new Practice(w, 0.4, 1);
    p.round = WALK_FIRST - 1;
    p.step();
    expect(p.feels).toBe(false);
    const tries = p.tries;
    p.step();
    expect(p.feels).toBe(true);
    expect(p.tries).toBe(tries + 12);
    expect(refine(FIRST_STEPS, 0.2, mulberry32(1)).mean).toHaveLength(WALK_GENES + REFLEXES);
    expect(refine(FIRST_STEPS, 0.2, mulberry32(1)).mean.slice(0, WALK_GENES)).toEqual([...FIRST_STEPS]);
    w.dispose();
  }, 60_000);

  it('gives the same walk every time', () => {
    const w = Walker.of(mj, beast('Trotter'))!;
    w.lay(heights(0.4, 5));
    expect(w.walk(FIRST_STEPS, 2)).toEqual(w.walk(FIRST_STEPS, 2));
    w.dispose();
  });
});
