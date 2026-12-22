/**
 * Practice at walking, off the page's thread and with its own copy of the physics. The page sends `start` and `pause`;
 * the worker answers after every round, with the way of walking whenever it has found a better one.
 */
import loadMujoco from '@mujoco/mujoco';
import type { Genome } from '@sim';
import { Practice, Walker, type Mj } from '../../../server/src/bench/walk';

export type ToWalk = { type: 'start'; run: number; genome: Genome; rough: number; seed: number; from?: number[] } | { type: 'pause'; value: boolean };
export type FromWalk =
  | { type: 'round'; run: number; round: number; tries: number; speed: number; falls: number; gait?: number[] }
  | { type: 'error'; run: number; message: string };

/** Rounds of practice before it rests. */
const ROUNDS = 150;
/** Practice runs on coarser steps than the page shows: twice as fast, and the walks hold up on finer ones (docs/world/WALKING.md). */
const STEP = 0.01;

const engine = loadMujoco() as unknown as Promise<Mj>;
let practice: Practice | undefined, run = 0, paused = false, busy = false;
const post = (m: FromWalk) => (self as unknown as Worker).postMessage(m);

function tell(better: boolean) {
  const p = practice!;
  post({ type: 'round', run, round: p.round, tries: p.tries, speed: p.best.speed, falls: p.best.falls, gait: better ? p.gait : undefined });
}
function work() {
  if (!practice || paused || practice.round >= ROUNDS) { busy = false; return; }
  busy = true;
  tell(practice.step());
  setTimeout(work); // let a message in between rounds
}

self.onmessage = async (e: MessageEvent<ToWalk>) => {
  const m = e.data;
  if (m.type === 'pause') { paused = m.value; if (!paused && !busy) work(); return; }
  run = m.run;
  try {
    const mj = await engine;
    if (m.run !== run) return; // another start came while the engine loaded
    practice?.walker.dispose();
    practice = undefined;
    const w = Walker.of(mj, m.genome, STEP);
    if (!w) { post({ type: 'error', run, message: 'That body has no legs to walk on, or is too large to try.' }); return; }
    practice = new Practice(w, m.rough, m.seed, m.from, m.from ? 0.15 : 0.3);
    tell(true);
    if (!busy) work();
  } catch (err) { post({ type: 'error', run, message: String(err).slice(0, 200) }); }
};
