/**
 * The herd (docs/world/WALKING.md): walkers whose bodies and ways of walking evolve together, on one kind of ground.
 *
 * It breeds as the pool does (pool.ts): the better ones have young, a young has its parent's body with a few of the
 * world's own mutations, practises for a while, and is judged. Here the judging is real physics (walk.ts), on ground
 * nobody has walked before, new every generation. A way of walking is written for legs in general, so a young can take
 * up its parent's whatever its own body has become.
 */
import { sanitize, type Genome } from '../sim/genome';
import { mulberry32, type Rng } from '../sim/rng';
import { plain, vary } from './pool';
import { Learner } from './swim';
import { FIRST_STEPS, heights, refine, WALK_GENES, Walker, type Land, type Mj } from './walk';

export interface HerdOptions {
  land: Land;
  /** How hard the ground is, in metres (see LANDS). */
  rough: number;
  /** Whether a young starts from its parent's way of walking, or from the first steps everybody is born with. */
  inherit: boolean;
  /** Whether the young have reflexes to practise and hand on (see REFLEXES in walk.ts), or only a rhythm. It did not pay in 20 herds of each (docs/world/WALKING.md), so it is off. */
  feel: boolean;
  /** How many live from one generation to the next, and how many young they have between them. */
  keep: number;
  young: number;
  /** Rounds of practice each young gets, of 12 tries each. */
  practice: number;
  /** What each part a body carries costs it, in metres a second. */
  partCost: number;
  /** A young with more parts than this is not raised: it would take too long to try. */
  maxParts: number;
}
export const HERD: HerdOptions = { land: 'bumps', rough: 0.4, inherit: true, feel: false, keep: 8, young: 6, practice: 2, partCost: 0.01, maxParts: 32 };

/** Seconds a walk lasts, and the engine's step while breeding: twice the page's, and winners are checked on finer ones. */
const SECS = 4, STEP = 0.01;
/** Grounds a generation is judged on, and the ways it is asked to go on them. */
const AIMS = [-0.6, 0, 0.6];

export interface Beast {
  id: number;
  parent: number;
  born: number;
  genome: Genome;
  walker: Walker;
  gait: number[];
  /** How many generations it has been judged in, and the mean of what it did: score (walk.ts), and speed in metres a second. */
  exams: number;
  worth: number;
  speed: number;
}
export interface HerdSample { gen: number; worth: number; speed: number; mean: number; parts: number; legs: number }

export class Herd {
  readonly options: HerdOptions;
  beasts: Beast[] = [];
  gen = 0;
  /** Ways of walking tried so far, by everyone. */
  tries = 0;
  readonly samples: HerdSample[] = [];
  private rng: Rng;
  private ids = 0;
  private practiceGrounds: Float32Array[] = [];
  private examGrounds: Float32Array[] = [];

  constructor(private mj: Mj, start: Genome, private seed: number, options: Partial<HerdOptions> = {}) {
    this.options = { ...HERD, ...options };
    this.rng = mulberry32(seed);
    this.lay();
    const first = this.raise(sanitize(plain(JSON.parse(JSON.stringify(start)))));
    if (first) this.beasts.push(first);
    this.record();
  }
  get best(): Beast | undefined { return this.beasts[0]; }

  /** This generation's ground: some to practise on, some to be judged on. */
  private lay() {
    const { land, rough, practice } = this.options, at = this.seed * 100_003 + this.gen * 23;
    this.practiceGrounds = Array.from({ length: practice }, (_, i) => heights(rough, at + i, land));
    this.examGrounds = AIMS.map((_, i) => heights(rough, at + 10 + i, land));
  }
  private judge(w: Walker, gait: readonly number[]) {
    let worth = 0, speed = 0;
    AIMS.forEach((aim, i) => { w.lay(this.examGrounds[i]); const r = w.walk(gait, SECS, aim); worth += r.score / AIMS.length; speed += r.speed / AIMS.length; });
    return { worth: worth - this.options.partCost * w.body.parts.length, speed };
  }

  /** Grow a body and let it practise. Nothing comes of a body with no legs, or too large to try. */
  private raise(genome: Genome, parent?: Beast): Beast | undefined {
    const walker = Walker.of(this.mj, genome, STEP);
    if (!walker || walker.body.parts.length > this.options.maxParts) { walker?.dispose(); return undefined; }
    const heir = this.options.inherit && parent, start = heir ? parent.gait : [...FIRST_STEPS];
    // the first of a line learns to walk; its young learn to feel as well
    const learner = heir && this.options.feel ? refine(start, 0.2, this.rng) : new Learner(WALK_GENES, start, heir ? 0.2 : 0.3, this.rng);
    for (const ground of this.practiceGrounds) {
      const aim = (this.rng() - 0.5) * 1.4;
      walker.lay(ground);
      learner.step((w) => walker.walk(w, SECS, aim).score);
    }
    this.tries += learner.tries;
    // it keeps what serves it on ground it did not practise on: where its practice was heading, or what it began with
    const ways = [start, learner.mean].map((gait) => ({ gait: [...gait], ...this.judge(walker, gait) }));
    const kept = ways[1].worth > ways[0].worth ? ways[1] : ways[0];
    return { id: ++this.ids, parent: parent?.id ?? 0, born: this.gen, exams: 1, genome, walker, ...kept };
  }

  /** The better of two picked at random (they are kept best first). */
  private choose(): Beast {
    const at = () => Math.floor(this.rng() * this.beasts.length);
    return this.beasts[Math.min(at(), at())];
  }

  /** One generation. */
  step() {
    if (!this.beasts.length) return;
    this.gen++;
    this.lay();
    const born: Beast[] = [];
    for (let i = 0; i < this.options.young; i++) {
      const parent = this.choose(), young = this.raise(vary(parent.genome, this.rng), parent);
      if (young) born.push(young);
    }
    // one good day proves little: the old are judged again beside the young, and stand on the mean of their days
    for (const b of this.beasts) {
      const now = this.judge(b.walker, b.gait);
      b.worth = (b.worth * b.exams + now.worth) / (b.exams + 1);
      b.speed = (b.speed * b.exams + now.speed) / (b.exams + 1);
      b.exams++;
    }
    const all = [...this.beasts, ...born].sort((a, b) => b.worth - a.worth || a.id - b.id);
    for (const b of all.splice(this.options.keep)) b.walker.dispose();
    this.beasts = all;
    this.record();
  }

  private record() {
    const b = this.best;
    if (!b) return;
    this.samples.push({ gen: this.gen, worth: b.worth, speed: b.speed, mean: this.beasts.reduce((s, x) => s + x.worth, 0) / this.beasts.length, parts: b.walker.body.parts.length, legs: b.walker.legs });
  }
  dispose() { for (const b of this.beasts) b.walker.dispose(); this.beasts = []; }
}

/** How a body and its way of walking do on ground the herd never saw, in steps as fine as the page's: means of `n` walks. */
export function crossing(mj: Mj, genome: Genome, gait: readonly number[], land: Land, rough: number, n = 12, step = 0.005): { score: number; speed: number; falls: number } {
  const w = Walker.of(mj, genome, step), out = { score: 0, speed: 0, falls: 0 };
  if (!w) return out;
  for (let i = 0; i < n; i++) {
    w.lay(heights(rough, 5_000_011 + i, land));
    const r = w.walk(gait, SECS, ((i % 5) - 2) * 0.3);
    out.score += r.score / n; out.speed += r.speed / n; out.falls += r.fell ? 1 : 0;
  }
  w.dispose();
  return out;
}
