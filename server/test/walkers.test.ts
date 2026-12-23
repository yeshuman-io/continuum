/** Walkers that evolve (src/bench/herd.ts), see where they are going, get up, and keep it up for a minute. */
import { readFileSync } from 'node:fs';
import loadMujoco from '@mujoco/mujoco';
import { beforeAll, describe, expect, it } from 'vitest';
import { mulberry32, primordialGenome, sanitize, type Genome } from '../src/sim/index';
import { crossing, Herd } from '../src/bench/herd';
import { GRID, HALF, heights, Practice, RISE_GENES, RisePractice, SIGHTS, STANDER, TROTTER, UNFELT, WALK_GENES, Walker, type Mj } from '../src/bench/walk';

const bodies = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: Genome['body'] }[];
const beast = (name: string) => sanitize({ ...primordialGenome(mulberry32(7)), body: name === 'Trotter' ? TROTTER : name === 'Stander' ? STANDER : bodies.find((b) => b.name === name)!.body });
let mj: Mj;
beforeAll(async () => { mj = (await loadMujoco()) as unknown as Mj; });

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

describe('a walker with its wits about it', () => {
  it('goes round a boulder it sees, where a blind one walks into it', () => {
    const w = Walker.of(mj, beast('Trotter'), 0.01)!, p = new Practice(w, 0.4, 1);
    for (let i = 0; i < 25; i++) p.step();
    // a wall across the way, with an end to go round
    const wall = new Float32Array(GRID * GRID), cell = (2 * HALF) / (GRID - 1);
    for (let k = 0; k < GRID; k++) for (let i = 0; i < GRID; i++) { const x = i * cell - HALF, y = k * cell - HALF; if (x > 6 && x < 7 && y > -1 && y < 4) wall[k * GRID + i] = 3; }
    w.lay(wall);
    const blind = w.walk(p.gait.slice(0, WALK_GENES), 7), sees = w.walk([...p.gait.slice(0, WALK_GENES), ...UNFELT, ...new Array(SIGHTS).fill(0)], 7);
    expect(sees.speed).toBeGreaterThan(blind.speed * 1.2);
    w.dispose();
  }, 60_000);

  it('learns to get up when it has fallen, and lies there when it has not learned', () => {
    const w = Walker.of(mj, beast('Stander'), 0.01)!, r = new RisePractice(w, 0.4, 3);
    w.lay(heights(0, 1));
    expect(w.getUp(new Array(RISE_GENES).fill(0), Math.PI, 0).up).toBe(false);
    while (r.best.ups < 3 && r.round < 90) r.step();
    expect(r.best.ups).toBeGreaterThanOrEqual(3);
    w.dispose();
  }, 60_000);

  it('keeps in step on a long walk, whatever its feet have felt', () => {
    const w = Walker.of(mj, beast('Trotter'), 0.01)!, p = new Practice(w, 0.4, 1);
    for (let i = 0; i < 15; i++) p.step();
    const gait = [...p.gait.slice(0, WALK_GENES), ...UNFELT];
    gait[WALK_GENES + 6] = 0.1; // the load on a foot hurries that leg's turn
    w.lay(heights(0.2, 3));
    w.place();
    const gone = [0, 0];
    for (let i = 0; i < 3000; i++) { // a minute, round and round the middle
      const a = w.state();
      w.tick(gait, Math.atan2(a.y, a.x) + 1.7);
      const b = w.state();
      if (i < 1000) gone[0] += Math.hypot(b.x - a.x, b.y - a.y);
      if (i >= 2000) gone[1] += Math.hypot(b.x - a.x, b.y - a.y);
    }
    expect(gone[1]).toBeGreaterThan(gone[0] * 0.7);
    w.dispose();
  }, 60_000);
});
