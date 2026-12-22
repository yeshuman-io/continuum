/**
 * One breeding pool, run off the page's thread. The page sends `start` and `pause`; the worker answers with a
 * `generation` after each round of breeding (the newest reading, and the best swimmer when a new one takes the lead).
 */
import type { Genome } from '@sim';
import type { Life } from '../../../server/src/bench/life';
import { Pool, type PoolSample, type Schooling } from '../../../server/src/bench/pool';

export type ToPool = { type: 'start'; genome: Genome; seed: number; schooling: Schooling; life: Life; gens: number } | { type: 'pause'; value: boolean };
export interface Champion { id: number; gen: number; genome: Genome; stroke: number[]; worth: number }
export type FromPool =
  | { type: 'generation'; sample: PoolSample; tries: number; champion?: Champion; done: boolean }
  | { type: 'error'; message: string };

let pool: Pool | undefined, gens = 0, paused = false, led = 0;
const post = (m: FromPool) => (self as unknown as Worker).postMessage(m);

function tell() {
  const b = pool!.best!;
  const champion = b.id !== led ? { id: b.id, gen: pool!.gen, genome: b.genome, stroke: b.stroke, worth: b.worth } : undefined;
  led = b.id;
  post({ type: 'generation', sample: pool!.samples[pool!.samples.length - 1], tries: pool!.tries, champion, done: pool!.gen >= gens });
}
function run() {
  if (!pool || paused || pool.gen >= gens) return;
  pool.step();
  tell();
  setTimeout(run); // (a breath between generations, so a pause is heard)
}
self.onmessage = (e: MessageEvent<ToPool>) => {
  const m = e.data;
  if (m.type === 'pause') { const was = paused; paused = m.value; if (was && !paused) run(); return; }
  try {
    pool = new Pool(m.genome, m.seed, { schooling: m.schooling, life: m.life });
    gens = m.gens;
    if (!pool.best) { post({ type: 'error', message: 'That body has nothing to swim with (no tail and no leg), or has too many parts for the pool.' }); return; }
    tell();
    run();
  } catch (err) { post({ type: 'error', message: String(err) }); }
};
