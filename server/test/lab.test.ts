/**
 * The bench's behaviour lab: watching a being changes nothing about the run, its trace adds up
 * (the pulls make the heading, the ledger makes the energy change), and a tank can go back to a
 * saved moment and run on exactly as it did the first time.
 */
import { describe, expect, it } from 'vitest';
import { mulberry32, primordialGenome, resumable, type Genome } from '../src/sim/index';
import { scenarioById, Tank } from '../src/bench/tank';

const cell = (): Genome => primordialGenome(mulberry32(3));
const where = (t: Tank) => [...t.world.beings.values()].map((b) => [b.id, b.x, b.y, b.z, b.energy]);

describe('behaviour lab', () => {
  it('a resumable stream is mulberry32, and can go back', () => {
    const a = mulberry32(9), b = resumable(9);
    for (let i = 0; i < 50; i++) expect(b()).toBe(a());
    const at = b.state(), next = [b(), b(), b()];
    b.restore(at);
    expect([b(), b(), b()]).toEqual(next);
  });

  it('watching a being does not change the run', () => {
    const plain = new Tank(scenarioById('open-water')!, cell(), 5).run(300);
    const after = where(plain);
    const watched = new Tank(scenarioById('open-water')!, cell(), 5);
    watched.world.watch = { id: [...watched.world.beings.keys()][0] };
    watched.run(300);
    Tank.release();
    expect(where(watched)).toEqual(after);
  });

  it('the trace adds up: pulls make the heading, the ledger makes the energy change', () => {
    const tank = new Tank(scenarioById('open-water')!, cell(), 2);
    const id = [...tank.world.beings.keys()][0];
    tank.world.watch = { id };
    let checked = 0;
    for (let i = 0; i < 400 && tank.world.beings.has(id); i++) {
      const births = tank.world.meta.nextId;
      tank.step();
      const tr = tank.world.watch.trace!;
      expect(tr.tick).toBe(tank.world.meta.tick);
      const b = tank.world.beings.get(id);
      if (!b) break;
      // the summed pulls point the way it swims (the heading is their sum, scaled to the effort)
      const sum = [0, 0, 0];
      for (const v of Object.values(tr.pulls)) { sum[0] += v[0]; sum[1] += v[1]; sum[2] += v[2]; }
      const len = Math.hypot(sum[0], sum[1], sum[2]), effort = Math.hypot(...tr.intent.thrust);
      if (len > 1e-6) for (let k = 0; k < 3; k++) expect(tr.intent.thrust[k]).toBeCloseTo((sum[k] / len) * effort, 9);
      // with no division and no building this tick, the ledger is the whole change
      if (tank.world.meta.nextId === births) {
        const total = Object.values(tr.ledger).reduce((a, c) => a + c, 0);
        expect(b.energy).toBeCloseTo(tr.energy + total, 9);
        checked++;
      }
    }
    Tank.release();
    expect(checked).toBeGreaterThan(50);
  });

  it('goes back to a saved moment and runs on the same', () => {
    const tank = new Tank(scenarioById('open-water')!, cell(), 7).run(120);
    const save = tank.save();
    tank.run(200);
    const first = where(tank), samples = tank.samples.length;
    tank.load(save);
    expect(tank.world.meta.tick).toBe(save.world.meta.tick);
    tank.run(200);
    Tank.release();
    expect(where(tank)).toEqual(first);
    expect(tank.samples.length).toBe(samples);
  });
});
