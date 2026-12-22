/**
 * The breeding pool (docs/world/MOVING.md): bodies and the strokes that move them, evolving together.
 *
 * A pool keeps a few swimmers. Each generation the better ones have young: a young has its parent's body with a few
 * of the world's own mutations, practises for a while in the water of swim.ts, and is scored on how fast it gets to
 * where it is asked to go, less its effort and a little for every part it carries. The best of old and young live on.
 *
 * What a young starts its practice from is the pool's `schooling`, the one thing that differs between two pools
 * bred from the same body with the same seed.
 */
import { layout, mutate, sanitize, type Genome } from '../sim/genome';
import { mulberry32, type Rng } from '../sim/rng';
import { bodyFrom, flail, genes, Learner, PER, told, trial, type Body } from './swim';

export type Schooling = 'inherit' | 'scratch' | 'told';
export const SCHOOLINGS: { id: Schooling; name: string; about: string }[] = [
  { id: 'inherit', name: "Learns, from its parent's stroke", about: 'A young starts from the stroke its parent ended with, and practises.' },
  { id: 'scratch', name: 'Learns, from nothing', about: 'A young starts by flailing, and has as many tries as the others.' },
  { id: 'told', name: 'Is told how', about: 'Nobody learns: every body waves its tails to the same fixed stroke.' },
];

export interface PoolOptions {
  schooling: Schooling;
  /** How many live from one generation to the next, and how many young they have between them. */
  keep: number;
  young: number;
  /** Rounds of practice each young gets, of `Learner.lam` (12) tries each. */
  practice: number;
  /** What each part a body carries costs it, in units of speed. */
  partCost: number;
  /** A young with more parts than this (whips counted as three) is not raised: it would take too long to try. */
  maxParts: number;
}
export const POOL: PoolOptions = { schooling: 'inherit', keep: 12, young: 8, practice: 2, partCost: 0.002, maxParts: 48 };

export interface Swimmer {
  id: number;
  parent: number;
  /** The generation it was born in. */
  born: number;
  genome: Genome;
  body: Body;
  /** The stroke it ended its practice with. */
  stroke: number[];
  /** What the pool chooses by. */
  score: number;
  /** Speed toward where it was asked to go, less effort, before what its parts cost. */
  speed: number;
}
export interface PoolSample { gen: number; best: number; mean: number; speed: number; parts: number; muscles: number }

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

const muscles = (b: Body) => b.group.reduce((s, g) => s + (g >= 0 ? 1 : 0), 0);

export class Pool {
  readonly options: PoolOptions;
  swimmers: Swimmer[] = [];
  gen = 0;
  /** Strokes tried so far, by everyone. */
  tries = 0;
  readonly samples: PoolSample[] = [];
  private rng: Rng;
  private ids = 0;

  constructor(start: Genome, seed: number, options: Partial<PoolOptions> = {}) {
    this.options = { ...POOL, ...options };
    this.rng = mulberry32(seed);
    // one body to a line here: castes and grafts would make a young's body differ from the one that was tried
    const g = JSON.parse(JSON.stringify(start)) as Genome;
    delete g.castes; delete g.caste; delete g.grafts; delete g.recipe;
    const genome = sanitize(g), first = this.raise(genome);
    if (first) this.swimmers.push(first);
    this.record();
  }

  get best(): Swimmer | undefined { return this.swimmers[0]; }

  /** Grow a body and let it practise. Nothing comes of a body with no muscles, or too large to try. */
  private raise(genome: Genome, parent?: Swimmer): Swimmer | undefined {
    const { schooling, practice, partCost, maxParts } = this.options, body = bodyFrom(layout(genome));
    if (!body.groups.length || body.parts.length > maxParts) return undefined;
    let stroke = told(body), speed: number;
    if (schooling === 'told') { speed = trial(body, stroke); this.tries++; }
    else {
      const heir = schooling === 'inherit' && parent;
      const start = heir ? handDown(parent.body, parent.stroke, body) : flail(body);
      const learner = new Learner(genes(body), start, heir ? 0.25 : 0.5, this.rng);
      learner.best = start; learner.bestScore = trial(body, start);
      for (let i = 0; i < practice; i++) learner.step((w) => trial(body, w));
      this.tries += learner.tries + 1;
      stroke = learner.best; speed = learner.bestScore;
    }
    return { id: ++this.ids, parent: parent?.id ?? 0, born: this.gen, genome, body, stroke, speed, score: speed - partCost * body.parts.length };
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
    const born: Swimmer[] = [];
    for (let i = 0; i < this.options.young; i++) {
      const parent = this.choose();
      // enough of the world's mutations that its body is not its parent's again
      let g = parent.genome;
      const was = JSON.stringify(g.body);
      for (let k = 0; k < 6 && (k < 2 || JSON.stringify(g.body) === was); k++) g = mutate(g, this.rng);
      delete g.castes; delete g.caste; delete g.grafts; delete g.recipe;
      const young = this.raise(g, parent);
      if (young) born.push(young);
    }
    this.swimmers = [...this.swimmers, ...born].sort((a, b) => b.score - a.score || a.id - b.id).slice(0, this.options.keep);
    this.record();
    return born;
  }

  private record() {
    const b = this.best;
    if (!b) return;
    this.samples.push({ gen: this.gen, best: b.score, mean: this.swimmers.reduce((s, x) => s + x.score, 0) / this.swimmers.length, speed: b.speed, parts: b.body.parts.length, muscles: muscles(b.body) });
  }
}

