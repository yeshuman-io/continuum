/** Walking on real ground (src/bench/walk.ts), with MuJoCo itself: a body stands, a gait can be learned, and a dead leg slows it. */
import { readFileSync } from 'node:fs';
import loadMujoco from '@mujoco/mujoco';
import { beforeAll, describe, expect, it } from 'vitest';
import { mulberry32, primordialGenome, sanitize, type Genome } from '../src/sim/index';
import { FIRST_STEPS, GRID, HALF, heights, Practice, TROTTER, WALK_GENES, Walker, type Mj } from '../src/bench/walk';

const bodies = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: Genome['body'] }[];
const beast = (name: string) => sanitize({ ...primordialGenome(mulberry32(7)), body: name === 'Trotter' ? TROTTER : bodies.find((b) => b.name === name)!.body });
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

describe('a walker', () => {
  it('is not made from a body without legs', () => { expect(Walker.of(mj, beast('Mote'))).toBeUndefined(); });

  it('stands where it is put, with every bestiary body the room offers', () => {
    for (const name of ['Trotter', 'Crawler', 'Strider', 'Star', 'Warden']) {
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

  it('gives the same walk every time', () => {
    const w = Walker.of(mj, beast('Trotter'))!;
    w.lay(heights(0.4, 5));
    expect(w.walk(FIRST_STEPS, 2)).toEqual(w.walk(FIRST_STEPS, 2));
    w.dispose();
  });
});
