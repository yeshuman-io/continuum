/**
 * Minds: how what a being senses becomes what it remembers, and how what it
 * remembers becomes what it sets out to do.
 *
 *   senses -> experience -> memory -> a question with typed options -> a goal -> reflexes
 *
 * Every being takes stock every few seconds. It asks itself one question,
 * "what now?", whose options are typed: carry on here, go back to a place it
 * remembers, go home, go to its kin's work. Each option has a score. The
 * rules answer at once, with a confidence, so nothing ever waits.
 *
 * The cognition ladder climbs from there. When the rules are unsure the same
 * question is written to the world as a `Thought`, and a mind outside the tick
 * (a decision model, then a language model, see worker/thinker.mjs) may answer
 * it through the `resolve` reducer. Its answer replaces the rules' choice for a
 * few minutes. Higher rungs never steer: they choose a goal, and the reflexes
 * in decide.ts do the swimming. That keeps slow, costly minds rare and useful.
 */
import { CognitionTier, express, type Genome, type Vec3 } from './genome';
import type { Percept, Remembered } from './decide';
import { forget, placeNear, remember, SAME_PLACE, sanitizePlaces, vividness, type Place } from './memory';
import type { Being, ChronicleEntry, Lineage, World } from './world';

/** A being takes stock this often (ticks), each at its own moment. */
export const THINK_EVERY = 50;
/** A goal chosen by an outside mind holds this long (3 minutes) unless it is reached first. */
export const GOAL_TICKS = 1800;
/** Ticks a being allows itself for each unit of a journey (about one unit a second). */
export const JOURNEY_TICKS = 10;
/** Within this of its goal (beyond its own radius), a being has arrived. */
export const ARRIVE = 3;
/** A hunter this close is something to remember. */
export const DREAD = 7;
/** A journey this long costs as much as the best place there is could be worth. */
export const REACH = 260;
/** How sharply the scores are told apart when choosing: lower is more decided. */
export const TEMPER = 0.1;
/** The rules' answer is unsure below this: the question may go to a mind outside the tick. */
export const UNSURE = 0.62;
/** Seconds over which a being's sense of how it is doing here is averaged. */
export const EASE_SECONDS = 15;
/** Ticks in one place before a being trusts that how it is doing says something about the place. */
export const SETTLE = 200;
/** A place that feeds this well (0.5 = breaking even) is worth remembering. */
export const GOOD = 0.6;
/** Share of the day's light a light-eater can count on, taking the night into account. */
export const DAY_SHARE = 0.4;
/** A being must have lived this long (30 seconds) before its doubts are worth an outside mind's time. */
export const WONDER_AGE = 300;
/** Questions open to outside minds at once, and the ticks between new ones. */
export const MAX_OPEN = 6;
export const ASK_EVERY = 100;
/** An unanswered question is closed (the rules' choice stands) after this long. */
export const THOUGHT_PATIENCE = 200;
/** Answered thoughts are kept this long for anyone watching, and only so many. */
export const THOUGHT_KEEP = 3000;
export const MAX_THOUGHTS = 24;

/**
 * Dials for experiments: `memory` 0 leaves every being living in the moment, as before minds.
 * `lobe` 0 makes a lobe do nothing: every being has the least mind (also `organRules.lobe`, see organs.ts).
 */
export const mindDials = { memory: 1, askEvery: ASK_EVERY, maxOpen: MAX_OPEN, lobe: 1 };

/** The most places any mind holds, however much lobe. */
export const MAX_SLOTS = 8;
/** Each this much lobe holds one more place. */
export const LOBE_PER_SLOT = 0.07;
/**
 * How much lobe opens each rung of the ladder: a small lobe may ask a decision model, a large one
 * a language model, a larger one still a reasoning model. (A lobe of one part of size 0.25 is
 * about 0.06; of size 0.65, about 0.42; two of size 0.75, about 1.1.)
 */
export const LOBE_RUNGS: Record<Exclude<CognitionTier, CognitionTier.Reflex>, number> = {
  [CognitionTier.DecisionModel]: 0.05,
  [CognitionTier.Language]: 0.4,
  [CognitionTier.Reasoning]: 1,
};

export type GoalKind = 'return' | 'home' | 'work' | 'stay';

/** What a being has set out to do, and which mind chose it. */
export interface Goal {
  kind: GoalKind;
  x: number; y: number; z: number;
  since: number;
  /** A goal is kept until it is reached, something better turns up on the way, or this tick comes. */
  until: number;
  rung: CognitionTier;
  /** How sure the mind that chose was, 0..1. */
  sure: number;
  /** The outside mind's name, if one chose. */
  mind?: string;
  /** Its thinking in words, if it gave any. */
  note?: string;
}

export interface Mind {
  places: Place[];
  goal?: Goal;
  // ---- not saved: how things are going, relearned in seconds after a restart
  /** Energy a second from eating, from light (as at noon), and spent, averaged. */
  fed: number; lit: number; spent: number;
  /** 0..1: how well life here pays for itself. 0.5 is breaking even, and what a mind assumes until it has felt enough. */
  ease: number;
  /** Seconds of experience behind those averages, in all and in daylight, up to the full window. */
  felt: number; sunned: number;
  /** Where it last settled, and since when: what it feels says something about that place only after a while there. */
  ax: number; az: number; settled: number;
  /** The goal it last reached, until it has seen whether the journey paid. */
  arrived?: { kind: GoalKind; tick: number; from: number };
}

/** Counters for measuring what memory does (not saved). */
export interface MindTally { journeys: number; arrived: number; paid: number; asked: number; answered: number }

const lobes = new WeakMap<Genome, number>();
/** How much lobe the grown body carries (worked out once per genome). */
export function lobeOf(g: Genome): number {
  let l = lobes.get(g);
  if (l === undefined) lobes.set(g, (l = express(g).lobe));
  return l;
}

/** What the least mind is: one place, its home, and only its reflexes. */
export const NO_MIND = { slots: 1, rung: CognitionTier.Reflex };

/**
 * What kind of mind a body carries: how many places it can hold and the
 * highest rung of the ladder it may consult. It is the body's lobe (a mind
 * organ, see organs.ts): with none a being remembers only where it was born
 * and never asks a mind outside the tick; each bit of lobe holds one more
 * place, and a big enough lobe opens each rung in turn. A lobe is dear to
 * keep, so whether a mind is worth having is left to selection.
 */
export function mindOf(g: Genome): { slots: number; rung: CognitionTier } {
  const lobe = mindDials.lobe ? lobeOf(g) : 0;
  if (lobe <= 0) return NO_MIND;
  const slots = Math.min(MAX_SLOTS, 1 + Math.max(1, Math.round(lobe / LOBE_PER_SLOT)));
  const rung = lobe >= LOBE_RUNGS[CognitionTier.Reasoning] ? CognitionTier.Reasoning
    : lobe >= LOBE_RUNGS[CognitionTier.Language] ? CognitionTier.Language
    : lobe >= LOBE_RUNGS[CognitionTier.DecisionModel] ? CognitionTier.DecisionModel : CognitionTier.Reflex;
  return { slots, rung };
}

/** Commit a place to memory. A mind of one place keeps that one for its home: anything else needs a lobe. */
const memorise = (places: Place[], slots: number, place: Place) => remember(places, slots > 1 ? slots : 0, place);

const newMind = (b: Pick<Being, 'x' | 'z'>, tick: number): Mind => ({ places: [], fed: 0, lit: 0, spent: 0, ease: 0.5, felt: 0, sunned: 0, ax: b.x, az: b.z, settled: tick });

export function mindFor(world: World, b: Pick<Being, 'id' | 'x' | 'z'>): Mind {
  const minds = (world.minds ??= new Map());
  let mind = minds.get(b.id);
  if (!mind) minds.set(b.id, (mind = newMind(b, world.meta.tick)));
  return mind;
}

const tallyOf = (world: World): MindTally => (world.mindTally ??= { journeys: 0, arrived: 0, paid: 0, asked: 0, answered: 0 });

// ------------------------------------------------------------ experience

/**
 * What this tick was like: energy spent on living, gained from light and from
 * eating. Light is judged as it would be at noon, and not at all in the dark,
 * so the night does not make a good place seem a bad one.
 */
export function feel(mind: Mind, spent: number, light: number, food: number, daylight: number, dt: number) {
  // a plain average until there is a full window of experience, then a moving one
  mind.felt = Math.min(EASE_SECONDS, mind.felt + dt);
  const k = dt / mind.felt;
  mind.spent += (Math.max(0, spent) / dt - mind.spent) * k;
  mind.fed += (Math.max(0, food) / dt - mind.fed) * k;
  if (daylight > 0.05) {
    mind.sunned = Math.min(EASE_SECONDS, mind.sunned + dt);
    mind.lit += (Math.max(0, light) / dt / daylight - mind.lit) * (dt / mind.sunned);
  }
  const income = mind.fed + mind.lit * DAY_SHARE;
  const raw = Math.min(1, income / Math.max(2 * mind.spent, 1e-6));
  // with little to go on it assumes it is breaking even
  mind.ease = 0.5 + (raw - 0.5) * (mind.felt / EASE_SECONDS);
}

/** A child begins with where it was born and the best of what its parent knew: the start of a tradition. */
export function inherit(world: World, parentId: number, child: Pick<Being, 'id' | 'x' | 'y' | 'z'>, g: Genome, otherId?: number) {
  const tick = world.meta.tick;
  const mind = mindFor(world, child);
  const slots = mindOf(g).slots;
  if (slots > 0) mind.places.push({ kind: 'home', x: child.x, y: child.y, z: child.z, strength: 0.6, tick });
  const parent = world.minds?.get(parentId);
  // born beside its parent, it starts with its parent's sense of how the place treats them
  if (parent) Object.assign(mind, { fed: parent.fed, lit: parent.lit, spent: parent.spent, ease: parent.ease, felt: parent.felt, sunned: parent.sunned });
  // a young of two parents hears from both (see mate.ts): the most vivid of what either knew, each place once
  const known = otherId === undefined ? parent?.places ?? [] : [...(parent?.places ?? []), ...(world.minds?.get(otherId)?.places ?? [])];
  const best = known.filter((p) => p.kind !== 'home' && p.kind !== 'danger').sort((a, c) => vividness(c, tick) - vividness(a, tick));
  for (const p of best) {
    if (mind.places.length >= slots) break;
    if (otherId !== undefined && placeNear(mind.places, p.kind, p.x, p.z)) continue;
    // hearsay is fainter than what one has seen for oneself
    mind.places.push({ ...p, strength: vividness(p, tick) * 0.6, tick });
  }
}

// ------------------------------------------------------------ the question

export interface Option {
  /** 'here', or the goal and which remembered place: 'return:0'. */
  key: string;
  kind: 'here' | GoalKind;
  place?: Place;
  score: number;
}

export interface Answer {
  choice: number; // index into the options
  /** Probability the chooser gave its choice, 0..1. */
  sure: number;
  probs: number[];
}

/** The options open to a being now, each scored by the rules (genes weigh them). */
export function weigh(mind: Mind, p: Percept, g: Genome, at: Pick<Being, 'x' | 'y' | 'z'>): Option[] {
  const w = g.behaviour;
  const full = p.self.energy / p.self.capacity, hunger = 1 - full;
  const trust = Math.min(1, Math.max(0, w.recall)) * mindDials.memory;
  const options: Option[] = [{ key: 'here', kind: 'here', score: 0.12 + 0.88 * mind.ease }];
  if (trust <= 0) return options; // it lives in the moment
  // somewhere a hunter was seen is worth less
  const dread = (pl: Place) => {
    let d = 0;
    for (const q of mind.places) {
      if (q.kind === 'danger' && Math.hypot(q.x - pl.x, q.z - pl.z) < SAME_PLACE * 1.5) d = Math.max(d, vividness(q, p.tick));
    }
    return 1 - 0.8 * d * Math.min(1, w.flee + 0.3);
  };
  mind.places.forEach((pl, i) => {
    const dist = Math.hypot(pl.x - at.x, pl.z - at.z);
    if (dist < SAME_PLACE) return; // already there
    const vivid = vividness(pl, p.tick), travel = dist / REACH;
    let kind: GoalKind, score: number;
    if (pl.kind === 'plenty' || pl.kind === 'beacon') {
      kind = 'return';
      score = trust * vivid * dread(pl) - travel;
    } else if (pl.kind === 'home') {
      // where I was born there was enough to divide: somewhere to fall back on when hungry
      kind = 'home';
      score = hunger > 0.5 ? trust * vivid * 0.7 * dread(pl) - travel : -1;
    } else if (pl.kind === 'work') {
      kind = 'work';
      score = w.build > 0 && full > 0.5 && !p.site ? Math.min(1, w.build + 0.3) * 0.7 * vivid * full - travel : -1;
    } else return;
    if (score <= 0) return;
    options.push({ key: `${kind}:${i}`, kind, place: pl, score });
  });
  return options;
}

/**
 * A typed answer with a probability: the shape a decision model gives. Here the rules give it:
 * the best-scoring option, and how far it stands out from the rest. (It is not drawn by chance:
 * a being asks every few seconds and keeps to a journey once begun, so even a rare unlucky
 * draw would send most of them off on journeys they thought little of.)
 */
export function choose(options: Option[], temper = TEMPER): Answer {
  let choice = 0;
  for (let i = 1; i < options.length; i++) if (options[i].score > options[choice].score) choice = i;
  const weights = options.map((o) => Math.exp((o.score - options[choice].score) / temper));
  const sum = weights.reduce((a, c) => a + c, 0);
  const probs = weights.map((x) => x / sum);
  return { choice, sure: probs[choice], probs };
}

/** Make an option the being's goal. Returns true if what it is doing changed (not just how sure it is). */
function adopt(mind: Mind, o: Option, tick: number, by: { rung: CognitionTier; sure: number; mind?: string; note?: string }, at: Pick<Being, 'x' | 'y' | 'z'>, tally: MindTally): boolean {
  const old = mind.goal;
  if (o.kind === 'here' && by.rung === CognitionTier.Reflex) {
    mind.goal = undefined;
    return old !== undefined;
  }
  const to = o.kind === 'here' ? at : o.place!;
  const kind: GoalKind = o.kind === 'here' ? 'stay' : o.kind;
  const same = old !== undefined && old.kind === kind && Math.hypot(old.x - to.x, old.z - to.z) < SAME_PLACE;
  mind.goal = {
    kind, x: to.x, y: to.y, z: to.z, since: same ? old.since : tick,
    // its own rules allow as long as the journey should take, twice over; an outside mind's choice holds a set time
    until: same ? old.until : by.rung === CognitionTier.Reflex ? tick + Math.min(GOAL_TICKS * 2, 300 + Math.hypot(to.x - at.x, to.z - at.z) * JOURNEY_TICKS * 2) : tick + GOAL_TICKS,
    rung: by.rung, sure: by.sure, mind: by.mind, note: by.note,
  };
  if (!same && kind !== 'stay') tally.journeys++;
  return !same || old.rung !== by.rung;
}

// ------------------------------------------------------------ every tick

export interface MindEvents {
  /** This being's memory or goal changed in a way worth saving. */
  changed(id: number): void;
  say(kind: ChronicleEntry['kind'], text: string, beingId?: number): void;
  once(key: string): boolean;
}

/**
 * A being attends to its world: senses become memories, every few seconds it
 * takes stock and picks a goal, and what it remembers and wants is added to
 * its percept for whatever mind decides next (the reflexes, or a higher rung).
 */
export function attend(world: World, b: Being, lin: Lineage, radius: number, p: Percept, ev: MindEvents) {
  const mind = mindFor(world, b), g = lin.genome, tick = p.tick;
  const { slots, rung } = mindOf(g);
  const tally = tallyOf(world);
  let changed = false;

  // has it moved on? then how it feels says less about where it is
  if (Math.hypot(b.x - mind.ax, b.z - mind.az) > SAME_PLACE) { mind.ax = b.x; mind.az = b.z; mind.settled = tick; }

  // a hunter close by makes this a place to keep away from
  for (const o of p.beings) {
    if (o.dist > DREAD) break; // nearest first
    if (!o.canEatMe || o.kin) continue;
    changed = memorise(mind.places, slots, { kind: 'danger', x: b.x + o.offset[0], y: b.y + o.offset[1], z: b.z + o.offset[2], strength: 1, tick }) || changed;
    break;
  }

  // arriving
  const goal = mind.goal;
  if (goal && goal.kind !== 'stay' && Math.hypot(goal.x - b.x, goal.z - b.z) < ARRIVE + radius) {
    mind.arrived = { kind: goal.kind, tick, from: Math.hypot(goal.x - mind.ax, goal.z - mind.az) };
    tally.arrived++;
    mind.goal = undefined;
    changed = true;
  } else if (goal && tick > goal.until) {
    // it never got there: the place is not what it was thought to be
    const lost = goal.kind === 'stay' ? undefined : mind.places.find((pl) => Math.hypot(pl.x - goal.x, pl.z - goal.z) < 1);
    if (lost) { lost.strength = vividness(lost, tick) * 0.5; lost.tick = tick; }
    mind.goal = undefined;
    changed = true;
  }

  if ((tick + b.id) % THINK_EVERY === 0) {
    const settled = tick - mind.settled >= SETTLE;
    if (settled) {
      // what this place is like, now that it has been here a while
      const here = placeNear(mind.places, 'plenty', b.x, b.z);
      if (here) {
        const was = vividness(here, tick);
        // good news is believed at once, disappointment sinks in
        here.strength = mind.ease > was ? mind.ease : was + (mind.ease - was) * 0.3;
        here.tick = tick;
      } else if (mind.ease > GOOD) {
        changed = memorise(mind.places, slots, { kind: 'plenty', x: b.x, y: b.y, z: b.z, strength: mind.ease, tick }) || changed;
      }
      const arrived = mind.arrived;
      if (arrived) {
        mind.arrived = undefined;
        if (mind.ease > 0.5) {
          tally.paid++;
          if (arrived.kind === 'return' && ev.once('first-return')) {
            ev.say('mind', `#${b.id} (generation ${lin.generation}) went back to a place it remembered feeding well, and fed there again. Memory has begun to pay.`, b.id);
          }
        }
      }
    }
    // its kin's building work is remembered by where the structure stands, not by where the next piece goes
    const site = p.site ? world.sites.get(p.site.id) : undefined;
    if (site) changed = memorise(mind.places, slots, { kind: 'work', x: site.x, y: b.y + p.site!.offset[1], z: site.z, strength: 0.8, tick }) || changed;
    changed = forget(mind.places, tick) || changed;

    // what now? A being that has set out keeps to it (whichever mind chose), unless it comes on somewhere good on the way.
    if (mind.goal && mind.goal.kind !== 'stay' && mind.ease > GOOD + 0.1) {
      mind.goal = undefined;
      changed = true;
    }
    if (!mind.goal) {
      const options = weigh(mind, p, g, b);
      const answer = choose(options);
      changed = adopt(mind, options[answer.choice], tick, { rung: CognitionTier.Reflex, sure: answer.sure }, b, tally) || changed;
      if (answer.sure < UNSURE && options.length > 1 && rung > CognitionTier.Reflex && p.self.age >= WONDER_AGE) wonder(world, b, lin, mind, p, options, answer);
    }
  }

  // what it remembers and wants, as its mind's eye sees it from here
  // (worked out when it takes stock, and every tick while a remembered danger needs keeping clear of)
  const thinking = (tick + b.id) % THINK_EVERY === 0;
  if (mind.places.length && mindDials.memory > 0 && (thinking || mind.places.some((pl) => pl.kind === 'danger'))) {
    p.memory = mind.places.map((pl): Remembered => {
      const offset: Vec3 = [pl.x - b.x, pl.y - b.y, pl.z - b.z];
      return { kind: pl.kind, offset, dist: Math.hypot(offset[0], offset[1], offset[2]), vivid: vividness(pl, tick), age: tick - pl.tick };
    });
  }
  if (mind.goal && mind.goal.kind !== 'stay') {
    const offset: Vec3 = [mind.goal.x - b.x, mind.goal.y - b.y, mind.goal.z - b.z];
    p.goal = { kind: mind.goal.kind, offset, dist: Math.hypot(offset[0], offset[1], offset[2]), rung: mind.goal.rung };
  }
  p.self.ease = mind.ease;
  if (changed) ev.changed(b.id);
}

// ------------------------------------------------------------ thoughts: questions for minds outside the tick

/** The question as an outside mind receives it: typed state, typed options, and the same thing in words. */
export interface Question {
  state: {
    kind: string; // what it lives on
    on: 'land' | 'water';
    generation: number;
    energy: number; // 0..1 of its store
    ease: number; // 0..1, 0.5 = breaking even here
    light: number;
    sees: { food: number; kin: number; hunters: number; prey: number; structures: number; vent: boolean; wayfarer: boolean; site: boolean };
    remembers: { kind: string; distance: number; toward: string; vivid: number; minutesAgo: number }[];
    drives: Record<string, number>;
  };
  options: { key: string; label: string; score: number }[];
  scene: string;
}

export interface Thought {
  beingId: number;
  hue: number;
  asked: number;
  question: Question;
  /** What the rules chose at once (an option key), and how sure they were. */
  local: string;
  localSure: number;
  /** The answer that stands: '' while the question is open. */
  choice: string;
  rung: CognitionTier;
  mind: string;
  sure: number;
  note: string;
  answered: number; // tick; 0 while open
}

const DIRECTIONS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
/** Which way an offset points, in words. */
export const toward = (dx: number, dz: number) => DIRECTIONS[((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8];

const minutes = (ticks: number) => Math.round(ticks / 60) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;

function labelOf(o: Option, at: Pick<Being, 'x' | 'z'>, tick: number): string {
  if (o.kind === 'here' || !o.place) return 'Carry on around here';
  const pl = o.place, dist = Math.round(Math.hypot(pl.x - at.x, pl.z - at.z)), dir = toward(pl.x - at.x, pl.z - at.z);
  const when = `${minutes(tick - pl.tick)} minutes ago`;
  if (o.kind === 'return') return pl.kind === 'beacon' ? `Go to the landmark seen ${dist} units to the ${dir}` : `Go back to the place ${dist} units to the ${dir} where it fed well ${when}`;
  if (o.kind === 'home') return `Go back to where it was born, ${dist} units to the ${dir}`;
  return `Go to its kin's building work ${dist} units to the ${dir}`;
}

/** What a being lives on, in a word or two, from its percept and body. */
function livingOf(mind: Mind): string {
  if (mind.lit + mind.fed < 1e-4) return 'being that has found nothing to live on yet';
  if (mind.lit * DAY_SHARE > mind.fed * 2) return 'light-eater';
  if (mind.fed > mind.lit * DAY_SHARE * 2) return 'forager';
  return 'light-eater and forager';
}

/** Put a being's situation as a question: typed for a decision model, in words for a language model. */
export function questionOf(b: Being, lin: Lineage, mind: Mind, p: Percept, options: Option[]): Question {
  const beh = lin.genome.behaviour as unknown as Record<string, number>;
  const sees = {
    food: p.food.length,
    kin: p.beings.filter((o) => o.kin).length,
    hunters: p.beings.filter((o) => o.canEatMe && !o.kin).length,
    prey: p.beings.filter((o) => o.canEatIt && !o.kin).length,
    structures: p.pieces.length,
    vent: p.vent !== undefined, wayfarer: p.wayfarer !== undefined, site: p.site !== undefined,
  };
  const remembers = mind.places.map((pl) => ({
    kind: pl.kind, distance: Math.round(Math.hypot(pl.x - b.x, pl.z - b.z)), toward: toward(pl.x - b.x, pl.z - b.z),
    vivid: round2(vividness(pl, p.tick)), minutesAgo: minutes(p.tick - pl.tick),
  }));
  const state: Question['state'] = {
    kind: livingOf(mind), on: p.self.land ? 'land' : 'water', generation: lin.generation,
    energy: round2(p.self.energy / p.self.capacity), ease: round2(mind.ease), light: round2(p.self.light),
    sees, remembers,
    drives: Object.fromEntries(Object.entries(beh).map(([k, v]) => [k, round2(v)])),
  };
  const how = mind.ease > 0.65 ? 'feeding it well' : mind.ease > 0.45 ? 'just about keeping it alive' : mind.ease > 0.2 ? 'feeding it poorly' : 'starving it';
  const seen = [
    sees.food && `${sees.food} motes of food`, sees.kin && `${sees.kin} of its kin`, sees.hunters && `${sees.hunters} that could eat it`,
    sees.prey && `${sees.prey} it could eat`, sees.structures && 'built structures', sees.vent && 'the smell of a living vent',
    sees.wayfarer && 'a wayfarer', sees.site && 'a structure its kin are raising',
  ].filter(Boolean);
  const memories = remembers.map((r) => {
    const what = r.kind === 'plenty' ? 'a place where it fed well' : r.kind === 'danger' ? 'a place where something hunted it' : r.kind === 'home' ? 'the place it was born'
      : r.kind === 'work' ? "its kin's building work" : 'a landmark';
    return `${what}, ${r.distance} units to the ${r.toward} (${r.vivid > 0.6 ? 'vivid' : r.vivid > 0.3 ? 'fading' : 'faint'}, ${r.minutesAgo} minutes old)`;
  });
  const scene = `An Emergent of generation ${lin.generation}, a ${state.kind} ${p.self.land ? 'on land' : 'in the water'}. Its store of energy is ${Math.round(state.energy * 100)}% full and this place is ${how}. `
    + `${p.self.light < 0.05 ? 'It is dark. ' : ''}It senses ${seen.length ? seen.join(', ') : 'nothing of note'}. `
    + `It remembers ${memories.length ? memories.join('; ') : 'nowhere else'}.`;
  return { state, options: options.map((o) => ({ key: o.key, label: labelOf(o, b, p.tick), score: round2(o.score) })), scene };
}

/** The rules were unsure: if there is room, put the question where a mind outside the tick can see it. */
function wonder(world: World, b: Being, lin: Lineage, mind: Mind, p: Percept, options: Option[], answer: Answer) {
  const thoughts = (world.thoughts ??= new Map());
  if (thoughts.has(b.id)) return;
  let open = 0, last = -Infinity;
  for (const t of thoughts.values()) {
    if (!t.answered) open++;
    last = Math.max(last, t.asked);
  }
  if (open >= mindDials.maxOpen || p.tick - last < mindDials.askEvery) return;
  thoughts.set(b.id, {
    beingId: b.id, hue: lin.genome.hue, asked: p.tick, question: questionOf(b, lin, mind, p, options),
    local: options[answer.choice].key, localSure: answer.sure,
    choice: '', rung: CognitionTier.Reflex, mind: '', sure: 0, note: '', answered: 0,
  });
  tallyOf(world).asked++;
  (world.thoughtsChanged ??= []).push(b.id);
}

/** Close questions nobody answered, and clear away old thoughts. Returns the beings whose thought row changed or went. */
export function stepThoughts(world: World): { changed: number[]; removed: number[] } {
  const changed = world.thoughtsChanged ?? [], removed: number[] = [];
  world.thoughtsChanged = [];
  const thoughts = world.thoughts;
  if (!thoughts?.size) return { changed, removed };
  const tick = world.meta.tick;
  for (const t of thoughts.values()) {
    if (!t.answered && tick - t.asked > THOUGHT_PATIENCE) {
      t.choice = t.local; t.rung = CognitionTier.Reflex; t.mind = 'rules'; t.sure = t.localSure; t.answered = tick;
      changed.push(t.beingId);
    } else if (t.answered && (tick - t.answered > THOUGHT_KEEP || !world.beings.has(t.beingId))) {
      thoughts.delete(t.beingId);
      removed.push(t.beingId);
    }
  }
  if (thoughts.size > MAX_THOUGHTS) {
    const done = [...thoughts.values()].filter((t) => t.answered).sort((a, c) => a.answered - c.answered);
    for (const t of done.slice(0, thoughts.size - MAX_THOUGHTS)) {
      thoughts.delete(t.beingId);
      removed.push(t.beingId);
    }
  }
  return { changed, removed: removed.filter((id) => !thoughts.has(id)) };
}

/** What an outside mind may send back. Anything else in it is ignored. */
export interface Reply { choice?: unknown; sure?: unknown; rung?: unknown; mind?: unknown; note?: unknown }

/**
 * An outside mind answered a being's question. The answer must be one of the
 * options that were offered; everything else is clamped. Returns true if it was taken.
 */
export function acceptThought(world: World, t: Thought, reply: Reply, ev: Pick<MindEvents, 'say' | 'once' | 'changed'>): boolean {
  if (t.answered) return false;
  const b = world.beings.get(t.beingId), lin = world.lineage.get(t.beingId);
  const key = typeof reply.choice === 'string' ? reply.choice : '';
  const offered = t.question.options.find((o) => o.key === key);
  if (!b || !lin || !offered) return false;
  const tick = world.meta.tick, mind = mindFor(world, b);
  // a being takes an answer only from as high up the ladder as its lobe reaches: a small lobe takes a
  // language model's choice as a decision model's, and does not think it in words (see `mindOf`)
  const own = mindOf(lin.genome).rung;
  if (own <= CognitionTier.Reflex) return false;
  const asked = Math.min(CognitionTier.Reasoning, Math.max(CognitionTier.DecisionModel, Math.floor(Number(reply.rung) || CognitionTier.DecisionModel))) as CognitionTier;
  const rung = Math.min(asked, own) as CognitionTier;
  const sure = Math.min(1, Math.max(0, Number(reply.sure) || 0));
  const name = String(reply.mind ?? 'a mind').slice(0, 40);
  const note = rung >= CognitionTier.Language ? String(reply.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  t.choice = key; t.rung = rung; t.mind = name; t.sure = sure; t.note = note; t.answered = tick;
  tallyOf(world).answered++;

  // the place the option named may have been forgotten since: then the answer is recorded but changes nothing
  const [kind, index] = key.split(':');
  const place = kind === 'here' ? undefined : mind.places[Number(index)];
  const label = offered.label.charAt(0).toLowerCase() + offered.label.slice(1);
  if (kind === 'here' || place) {
    const option: Option = { key, kind: kind as Option['kind'], place, score: offered.score };
    if (adopt(mind, option, tick, { rung, sure, mind: name, note: note || undefined }, b, tallyOf(world))) ev.changed(b.id);
  }
  // (since minds grew out of lobes, only a being with one can be answered at all)
  if (ev.once('first-lobe-answer')) {
    ev.once('first-decision-model');
    ev.say('mind', `#${b.id} (generation ${lin.generation}) has a lobe, and used it: unsure what to do, it asked a bigger mind, and chose to ${label}.`, b.id);
  }
  if (rung >= CognitionTier.Language && note) {
    ev.say('mind', `#${b.id} (generation ${lin.generation}) stopped to think: “${note}” It chose to ${label}.`, b.id);
  } else if (ev.once('first-decision-model')) {
    ev.say('mind', `For the first time a being's choice was weighed by a mind beyond its reflexes: #${b.id} chose to ${label}.`, b.id);
  }
  return true;
}

// ------------------------------------------------------------ saving

/** A mind as saved text: places and the goal. How things are going is relearned. */
export function encodeMind(mind: Mind): string {
  const r = (x: number) => Math.round(x * 10) / 10;
  const g = mind.goal;
  return JSON.stringify({
    p: mind.places.map((p) => [p.kind, r(p.x), r(p.y), r(p.z), round2(p.strength), p.tick]),
    ...(g ? { g: { k: g.kind, x: r(g.x), y: r(g.y), z: r(g.z), s: g.since, u: g.until, r: g.rung, c: round2(g.sure), m: g.mind, n: g.note } } : {}),
  });
}

const GOAL_KINDS: readonly GoalKind[] = ['return', 'home', 'work', 'stay'];

export function decodeMind(text: string, at: Pick<Being, 'x' | 'z'>, tick: number, slots = MAX_SLOTS): Mind {
  const mind = newMind(at, tick);
  let raw: { p?: unknown; g?: Record<string, unknown> };
  try { raw = JSON.parse(text); } catch { return mind; }
  if (!raw || typeof raw !== 'object') return mind;
  if (Array.isArray(raw.p)) {
    const places = sanitizePlaces(raw.p.map((a) => (Array.isArray(a) ? { kind: a[0], x: a[1], y: a[2], z: a[3], strength: a[4], tick: a[5] } : a)), MAX_SLOTS);
    // a mind with room for fewer places than it was saved with keeps its home first
    mind.places = places.length > slots ? [...places.filter((p) => p.kind === 'home'), ...places.filter((p) => p.kind !== 'home')].slice(0, slots) : places;
  }
  const g = raw.g;
  if (g && GOAL_KINDS.includes(g.k as GoalKind) && [g.x, g.y, g.z, g.s, g.u].every((n) => Number.isFinite(n))) {
    mind.goal = {
      kind: g.k as GoalKind, x: g.x as number, y: g.y as number, z: g.z as number, since: g.s as number, until: g.u as number,
      rung: Math.min(3, Math.max(0, Math.floor(Number(g.r) || 0))), sure: Math.min(1, Math.max(0, Number(g.c) || 0)),
      mind: typeof g.m === 'string' ? g.m.slice(0, 40) : undefined, note: typeof g.n === 'string' ? g.n.slice(0, 200) : undefined,
    };
  }
  return mind;
}
