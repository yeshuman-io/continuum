/**
 * Blight: what a kind pays for being common.
 *
 * Without it nothing in the rules cares how many of a kind there already are, so one
 * good answer spreads until it is nearly the only one. In nature that does not last: the
 * commoner a kind, the more that lives off it learns to. Here a being pays more to stay
 * alive the larger the share of all life its own kind has become, so the rare always have
 * an opening and the common are always worn down toward the rest.
 *
 * What spreads is told apart in three ways, and each wears a being down by itself:
 *  - by build: which organs make up its flesh, and whether it is grown in chains, pairs
 *    or rings (`buildOf`). A lineage escapes by becoming another sort of animal.
 *  - by colour, the mark of its people. A people escapes by drifting apart.
 *  - by look (`lookOf`): what covers it, how dark and how warm. What hunts by eye learns the
 *    common look first, so an odd hide is worth something. A lineage escapes by changing its coat.
 *
 * Nothing is stored: the counts are taken again every `BLIGHT_EVERY` ticks.
 */
import { climate } from './climate';
import { bodyPlan, layout, SHAPE_VOLUME, type Genome } from './genome';
import { COVERS } from './skin';

export const BLIGHT_EVERY = 25;
/** An organ belongs to a body's build when it is at least this share of the flesh beyond its core. */
const PART_OF_BUILD = 0.15;
/** Peoples are told apart by colour in this many steps round the circle. */
const COLOURS = 20;
/** Fewer beings than this is not a crowd, whatever share of life they are. */
const LEAST_CROWD = 40;

const builds = new WeakMap<Genome, string>();
/** What sort of animal a genome grows, in a word: its chief organs and how they are laid out. */
export function buildOf(g: Genome): string {
  const known = builds.get(g);
  if (known !== undefined) return known;
  const flesh = new Map<string, number>();
  let all = 0;
  for (const p of layout(g)) {
    if (p.parent < 0) continue;
    const v = SHAPE_VOLUME[p.shape] * p.size ** 3;
    flesh.set(p.role, (flesh.get(p.role) ?? 0) + v);
    all += v;
  }
  const chief = [...flesh].filter(([, v]) => v >= PART_OF_BUILD * all).map(([r]) => r).sort();
  const plan = bodyPlan(g.body);
  const build = `${chief.join('+') || 'bare'}/${plan.repeat ? 'c' : ''}${plan.mirror ? 'p' : ''}${plan.ring ? 'r' : ''}`;
  builds.set(g, build);
  return build;
}

const colourOf = (g: Genome) => Math.floor(g.hue * COLOURS) % COLOURS;

/** The look of a hide, as something that hunts by eye would sort it: one of the coverings, in three tones and three warmths. */
export const lookOf = (g: Genome) => (g.skin ? Math.min(COVERS.length - 1, Math.floor(g.skin.cover * COVERS.length)) * 9 + Math.min(2, Math.floor(g.skin.tone * 3)) * 3 + Math.min(2, Math.floor(g.skin.warm * 3)) : -1);

export interface Blight { tick: number; all: number; builds: Map<string, number>; colours: number[]; looks: Map<number, number> }

/** How much of life each kind is, now. */
export function takeBlight(tick: number, genomes: Iterable<Genome>): Blight {
  const b: Blight = { tick, all: 0, builds: new Map(), colours: new Array<number>(COLOURS).fill(0), looks: new Map() };
  for (const g of genomes) {
    const build = buildOf(g);
    b.all++;
    b.builds.set(build, (b.builds.get(build) ?? 0) + 1);
    b.colours[colourOf(g)]++;
    b.looks.set(lookOf(g), (b.looks.get(lookOf(g)) ?? 0) + 1);
  }
  return b;
}

/** How many times its usual upkeep a being pays, for how common its build, its colour and its look are (1 = nothing extra). */
export function blightOn(b: Blight, g: Genome): number {
  if (!climate.blight || !b.all) return 1;
  const worn = (n: number) => (n < LEAST_CROWD ? 0 : Math.max(0, n / b.all - climate.blightFree));
  return 1 + climate.blight * (worn(b.builds.get(buildOf(g)) ?? 0) + 0.5 * worn(b.colours[colourOf(g)]) + 0.5 * worn(b.looks.get(lookOf(g)) ?? 0));
}
