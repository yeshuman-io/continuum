/**
 * One trial tank, run off the page's thread so the page stays smooth at speed. The page sends
 * `start`, `speed` and `pause`; the worker answers with a `frame` about fifteen times a second
 * (where everything is, the newest reading) and `done` with the report at the end.
 */
import { sunAt, TICK_SECONDS, type Climate, type Genome, type OrganRules } from '@sim';
import { scenarioById, Tank, type Sample, type TankReport } from '../../../server/src/bench/tank';

export type ToTank =
  | { type: 'start'; scenario: string; genome: Genome; seed: number; dials?: Partial<Climate>; organ?: Partial<OrganRules> }
  | { type: 'speed'; value: number } // world seconds per real second; 0 = as fast as it goes
  | { type: 'pause'; value: boolean };

export interface FrameMsg {
  type: 'frame';
  t: number;
  tick: number;
  daylight: number;
  /** Eight numbers a being: id, x, y, z, vx, vz, energy, age. */
  beings: number[];
  /** Genomes of beings this frame shows for the first time, with the tick each was born. */
  born: [number, Genome, number][];
  food: number[];
  sample: Sample;
  samples: Sample[];
}
export type FromTank = FrameMsg | { type: 'done'; report: TankReport } | { type: 'error'; message: string };

let tank: Tank | undefined;
let speed = 10;
let paused = false;
let owed = 0;
let last = performance.now();
let lastFrame = 0;
const known = new Set<number>();
let sent = 0; // samples already sent

const post = (m: FromTank) => (self as unknown as Worker).postMessage(m);

function frame() {
  if (!tank) return;
  const w = tank.world;
  const beings: number[] = [];
  const born: [number, Genome, number][] = [];
  for (const b of w.beings.values()) {
    beings.push(b.id, b.x, b.y, b.z, b.vx, b.vz, b.energy, b.age);
    if (!known.has(b.id)) {
      known.add(b.id);
      const lin = w.lineage.get(b.id);
      if (lin) born.push([b.id, lin.genome, lin.born]);
    }
  }
  const food: number[] = [];
  for (const f of w.food.values()) food.push(f.x, f.y, f.z);
  const samples = tank.samples.slice(sent);
  sent = tank.samples.length;
  post({ type: 'frame', t: tank.seconds, tick: w.meta.tick, daylight: sunAt(w.meta.tick).light, beings, born, food, sample: tank.samples[tank.samples.length - 1], samples });
}

setInterval(() => {
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  if (!tank || paused || tank.done) return;
  const began = performance.now();
  if (speed > 0) {
    owed += (dt * speed) / TICK_SECONDS;
    owed = Math.min(owed, 2000);
    while (owed >= 1 && !tank.done && performance.now() - began < 14) { tank.step(); owed -= 1; }
  } else {
    while (!tank.done && performance.now() - began < 14) tank.step();
  }
  if (now - lastFrame > 66 || tank.done) { lastFrame = now; frame(); }
  if (tank.done) post({ type: 'done', report: tank.report() });
}, 16);

self.onmessage = (e: MessageEvent<ToTank>) => {
  const m = e.data;
  try {
    if (m.type === 'start') {
      const s = scenarioById(m.scenario);
      if (!s) throw new Error(`no such scenario: ${m.scenario}`);
      tank = new Tank(s, m.genome, m.seed, { dials: m.dials, organ: m.organ });
      known.clear();
      sent = 0;
      owed = 0;
      frame();
    } else if (m.type === 'speed') speed = m.value;
    else if (m.type === 'pause') paused = m.value;
  } catch (err) {
    post({ type: 'error', message: String(err) });
  }
};
