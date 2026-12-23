/**
 * Practice at walking, off the page's thread and with its own copy of the physics. The page sends `start` (one body
 * practises) or `breed` (a herd evolves, server/src/bench/herd.ts), and `pause`. The worker answers after every round
 * with the way of walking whenever it has found a better one, or after every generation with a new best walker.
 */
import loadMujoco from '@mujoco/mujoco';
import type { Genome } from '@sim';
import { Herd, type HerdSample } from '../../../server/src/bench/herd';
import { Practice, RisePractice, Walker, type Land, type Mj } from '../../../server/src/bench/walk';

export type ToWalk =
  | { type: 'start'; run: number; genome: Genome; land: Land; rough: number; seed: number; from?: number[] }
  | { type: 'breed'; run: number; genome: Genome; land: Land; rough: number; seed: number; gens: number }
  | { type: 'pause'; value: boolean };
/** The best walker of a herd when it took the lead. */
export interface Leader { gen: number; genome: Genome; gait: number[] }
export type FromWalk =
  | { type: 'generation'; run: number; sample: HerdSample; tries: number; leader?: Leader }
  | { type: 'round'; run: number; round: number; tries: number; speed: number; falls: number; feels: boolean; gait?: number[] }
  | { type: 'rise'; run: number; ups: number; of: number; seconds: number; gait: number[] }
  | { type: 'error'; run: number; message: string };

/** Rounds of practice before it rests: at walking, and at getting up once it can walk. */
const ROUNDS = 150, RISES = 150;
/** Practice runs on coarser steps than the page shows: twice as fast, and the walks hold up on finer ones (docs/world/WALKING.md). */
const STEP = 0.01;

const engine = loadMujoco() as unknown as Promise<Mj>;
let practice: Practice | undefined, rise: RisePractice | undefined, herd: Herd | undefined, gens = 0, led = 0, run = 0, paused = false, busy = false;
const post = (m: FromWalk) => (self as unknown as Worker).postMessage(m);

function tell(better: boolean) {
  const p = practice!;
  post({ type: 'round', run, round: p.round, tries: p.tries, speed: p.best.speed, falls: p.best.falls, feels: p.feels, gait: better ? p.gait : undefined });
}
function tellHerd() {
  const h = herd!, b = h.best!, leader = b.id === led ? undefined : { gen: h.gen, genome: b.genome, gait: b.gait };
  led = b.id;
  post({ type: 'generation', run, sample: h.samples[h.samples.length - 1], tries: h.tries, leader });
}
const rises = () => practice!.feels && rise!.round < RISES && !rise!.done;
function work() {
  if (paused || !(herd ? herd.gen < gens : practice && (practice.round < ROUNDS || rises()))) { busy = false; return; }
  busy = true;
  if (herd) { herd.step(); tellHerd(); } else {
    if (practice!.round < ROUNDS) tell(practice!.step());
    if (rises() && rise!.step()) post({ type: 'rise', run, ...rise!.best, gait: rise!.gait! });
  }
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
    herd?.dispose();
    practice = herd = undefined;
    if (m.type === 'breed') {
      const h = new Herd(mj, m.genome, m.seed, { land: m.land, rough: m.rough });
      if (!h.best) { post({ type: 'error', run, message: 'That body has no legs to walk on, or is too large to breed from.' }); return; }
      herd = h; gens = m.gens; led = 0;
      tellHerd();
      if (!busy) work();
      return;
    }
    const w = Walker.of(mj, m.genome, STEP);
    if (!w) { post({ type: 'error', run, message: 'That body has no legs to walk on, or is too large to try.' }); return; }
    practice = new Practice(w, m.rough, m.seed, m.from, m.from ? 0.15 : 0.3, m.land);
    rise = new RisePractice(w, Math.min(0.4, m.rough), m.seed);
    tell(true);
    if (!busy) work();
  } catch (err) { post({ type: 'error', run, message: String(err).slice(0, 200) }); }
};
