/**
 * The breeding pool (docs/world/MOVING.md): bodies and the strokes that move them, evolving together.
 *
 * A pool keeps a few swimmers. Each generation the better ones have young: a young has its parent's body with a few
 * of the world's own mutations, practises for a while in the water of swim.ts, and is scored on how fast it gets to
 * where it is asked to go (or on what it makes of a short life with food and hunters: life.ts), less its effort. The best of old and young live on.
 *
 * What a young starts its practice from is the pool's `schooling`, the one thing that differs between two pools
 * bred from the same body with the same seed.
 */
import { layout, mutate, sanitize, type Genome } from '../sim/genome';
import { mulberry32, type Rng } from '../sim/rng';
import { course, HABITS, live, NEW_HABITS, traitsOf, type Course, type Life, type Lived } from './life';
import { bodyFrom, flail, genes, Learner, PER, swim, told, trial, type Body } from './swim';

export type Schooling = 'inherit' | 'scratch' | 'told';
export const SCHOOLINGS: { id: Schooling; name: string; about: string }[] = [
  { id: 'inherit', name: "Learns, from its parent's stroke", about: 'A young starts from the stroke its parent ended with, and practises.' },
  { id: 'scratch', name: 'Learns, from nothing', about: 'A young starts by flailing, and has as many tries as the others.' },
  { id: 'told', name: 'Is told how', about: 'Nobody learns: every body waves its tails to the same fixed stroke.' },
];

export interface PoolOptions {
  /** What it takes to do well (see life.ts). */
  life: Life;
  schooling: Schooling;
  /** How many live from one generation to the next, and how many young they have between them. */
  keep: number;
  young: number;
  /** Rounds of practice each young gets, of `Learner.lam` (12) tries each. */
  practice: number;
  /** What each part a body carries costs it, in units of speed. (In a life with food, parts cost upkeep instead.) */
  partCost: number;
  /** A young with more parts than this (whips counted as three) is not raised: it would take too long to try. */
  maxParts: number;
}
export const POOL: PoolOptions = { life: 'speed', schooling: 'inherit', keep: 12, young: 8, practice: 2, partCost: 0.002, maxParts: 48 };

export interface Swimmer {
  id: number;
  parent: number;
  /** The generation it was born in. */
  born: number;
  genome: Genome;
  body: Body;
  /** The stroke it ended its practice with. */
  stroke: number[];
  /** How many generations it has been judged in. */
  exams: number;
  /** What the pool chooses by. */
  score: number;
  /** What it achieved: speed toward where it was asked to go, less effort; or the energy it gained a second in its lives. */
  worth: number;
}
export interface PoolSample { gen: number; best: number; mean: number; worth: number; parts: number; muscles: number }

/** A parent's stroke, carried over to a body that may have gained or lost muscles: each group takes the first of its kind not yet taken. */
export function handDown(from: Body, stroke: readonly number[], to: Body): number[] {
  const out = flail(to), used = new Set<number>();
  out[0] = stroke[0];
  to.groups.forEach((g, i) => {
    const j = from.groups.findIndex((o, k) => !used.has(k) && o.role === g.role && o.chain === g.chain && o.side === g.side);
    if (j < 0) return;
    used.add(j);
    for (let k = 0; k < PER; k++) out[1 + i * PER + k] = stroke[1 + j * PER + k];
  });
  return out;
}

/** One body to a line here: castes and grafts would make a young's body differ from the one that was tried. */
export function plain(g: Genome): Genome {
  delete g.castes; delete g.caste; delete g.grafts; delete g.recipe;
  return g;
}
/** A young's genome: enough of the world's own mutations that its body is not its parent's again. */
export function vary(parent: Genome, rng: Rng): Genome {
  let g = parent;
  const was = JSON.stringify(g.body);
  for (let k = 0; k < 6 && (k < 2 || JSON.stringify(g.body) === was); k++) g = mutate(g, rng);
  return plain(g);
}

const muscles = (b: Body) => b.group.reduce((s, g) => s + (g >= 0 ? 1 : 0), 0);

export class Pool {
  readonly options: PoolOptions;
  swimmers: Swimmer[] = [];
  gen = 0;
  /** Strokes tried so far, by everyone. */
  tries = 0;
  readonly samples: PoolSample[] = [];
  /** This generation's waters: some to practise in, others to be judged in. New every time, or a pool breeds bodies that know three courses by heart, and see nothing. */
  private practiceWaters: Course[] = [];
  private examWaters: Course[] = [];
  private rng: Rng;
  private seed: number;
  private ids = 0;

  constructor(start: Genome, seed: number, options: Partial<PoolOptions> = {}) {
    this.options = { ...POOL, ...options };
    this.rng = mulberry32(seed);
    this.seed = seed;
    this.fill();
    const genome = sanitize(plain(JSON.parse(JSON.stringify(start)))), first = this.raise(genome);
    if (first) this.swimmers.push(first);
    this.record();
  }

  private fill() {
    const { life } = this.options, at = this.seed * 100003 + this.gen * 11;
    if (life === 'speed') return;
    this.practiceWaters = [0, 1, 2].map((i) => course(life, at + i));
    this.examWaters = [3, 4, 5, 6, 7, 8].map((i) => course(life, at + i));
  }

  get best(): Swimmer | undefined { return this.swimmers[0]; }

  /** Grow a body and let it practise. Nothing comes of a body with no muscles, or too large to try. */
  private raise(genome: Genome, parent?: Swimmer): Swimmer | undefined {
    const { life, schooling, practice, partCost, maxParts } = this.options, body = bodyFrom(layout(genome));
    if (!body.groups.length || body.parts.length > maxParts) return undefined;
    const speed = life === 'speed', habits = speed ? 0 : HABITS, own = speed ? [] : NEW_HABITS;
    const k = traitsOf(genome);
    const inWaters = (waters: Course[]) => (w: number[]) => waters.reduce((s, c) => s + live(body, w, k, life, c).score, 0) / waters.length;
    const judge = speed ? (w: number[]) => trial(body, w) : inWaters(this.practiceWaters), exam = inWaters(this.examWaters);
    let stroke = [...told(body), ...own], worth: number;
    if (schooling === 'told') { worth = speed ? judge(stroke) : exam(stroke); this.tries++; }
    else {
      const heir = schooling === 'inherit' && parent;
      const start = heir ? [...handDown(parent.body, parent.stroke, body), ...(speed ? [] : parent.stroke.slice(-HABITS))] : [...flail(body), ...own];
      const learner = new Learner(genes(body) + habits, start, heir ? 0.25 : 0.5, this.rng);
      learner.best = start; learner.bestScore = judge(start);
      for (let i = 0; i < practice; i++) learner.step(judge);
      this.tries += learner.tries + 1;
      stroke = learner.best; worth = learner.bestScore;
      if (!speed) {
        // it keeps what serves it in waters it did not practise in: its best try, where its practice was heading, or what it began with
        worth = -Infinity;
        for (const w of [start, learner.best, learner.mean]) { const v = exam(w); if (v > worth) { worth = v; stroke = [...w]; } }
      }
    }
    return { id: ++this.ids, parent: parent?.id ?? 0, born: this.gen, exams: 1, genome, body, stroke, worth, score: worth - (speed ? partCost * body.parts.length : 0) };
  }

  /** In a life of chances one good day proves little: everybody is judged again each generation, and stands on the mean of its days. */
  private judgeAgain() {
    const { life } = this.options;
    if (life === 'speed') return;
    for (const x of this.swimmers) {
      const k = traitsOf(x.genome), v = this.examWaters.reduce((s, c) => s + live(x.body, x.stroke, k, life, c).score, 0) / this.examWaters.length;
      x.worth = x.score = (x.worth * x.exams + v) / (x.exams + 1);
      x.exams++;
    }
  }

  /** How a swimmer does in waters it never practised in: the mean of each reading over `n` lives. */
  examine(x: Swimmer, n = 12, life: Life = this.options.life): Omit<Lived, 'run'> & { speed: number } {
    const k = traitsOf(x.genome), out = { score: 0, ate: 0, bites: 0, energy: 0, seconds: 0, speed: swim(x.body, x.stroke, 6).z / 6 };
    const stroke = x.stroke.length > genes(x.body) ? x.stroke : [...x.stroke, ...NEW_HABITS];
    for (let i = 0; i < n; i++) {
      const r = live(x.body, stroke, k, life, course(life, -1 - i));
      out.score += r.score / n; out.ate += r.ate / n; out.bites += r.bites / n; out.energy += r.energy / n; out.seconds += r.seconds / n;
    }
    return out;
  }

  /** The better of two swimmers picked at random. */
  private choose(): Swimmer {
    const at = () => Math.floor(this.rng() * this.swimmers.length);
    return this.swimmers[Math.min(at(), at())]; // (they are kept best first)
  }

  /** One generation. Returns the young that were raised. */
  step(): Swimmer[] {
    if (!this.swimmers.length) return [];
    this.gen++;
    this.fill();
    const born: Swimmer[] = [];
    for (let i = 0; i < this.options.young; i++) {
      const parent = this.choose();
      const young = this.raise(vary(parent.genome, this.rng), parent);
      if (young) born.push(young);
    }
    this.judgeAgain();
    this.swimmers = [...this.swimmers, ...born].sort((a, b) => b.score - a.score || a.id - b.id).slice(0, this.options.keep);
    this.record();
    return born;
  }

  private record() {
    const b = this.best;
    if (!b) return;
    this.samples.push({ gen: this.gen, best: b.score, mean: this.swimmers.reduce((s, x) => s + x.score, 0) / this.swimmers.length, worth: b.worth, parts: b.body.parts.length, muscles: muscles(b.body) });
  }
}

