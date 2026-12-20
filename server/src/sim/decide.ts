/**
 * The "decide" interface: one schema for every rung of the cognition ladder.
 *
 *   Percept  -> Decider -> Intent
 *
 * Tier 0 (reflex rules) runs synchronously inside the tick. Higher tiers
 * (decision model, LLM, reasoning model) are slow and may run elsewhere
 * (player client, self-hosted, paid API). They do not steer: they choose a
 * goal (see mind.ts), which arrives here as `Percept.goal`, and the reflexes
 * swim toward it. A being's own rules choose its goal at once, so a slow or
 * missing model never stalls the world.
 *
 * The `intend` reducer remains for a mind that does want to steer directly:
 * the tick uses a fresh external Intent when one exists.
 */
import { CognitionTier, type Behaviour, type Genome, type Vec3 } from './genome';
import type { PlaceKind } from './memory';
import type { GoalKind } from './mind';
import type { Rng } from './rng';

export interface SeenFood {
  id: number;
  offset: Vec3; // food position minus my position
  dist: number;
  energy: number;
}

export interface SeenBeing {
  id: number;
  offset: Vec3;
  dist: number;
  radius: number; // how big it is
  kin: boolean;
  canEatIt: boolean; // my bite beats its defence
  canEatMe: boolean; // its bite beats my defence
}

export interface SeenPiece {
  id: number;
  offset: Vec3; // from me to the nearest point of the piece
  dist: number; // to its surface
  kin: boolean; // built by a relative
}

/** The next piece wanted at a planned structure my kin are raising. */
export interface SeenSite {
  id: number;
  offset: Vec3; // from me to where I should be to work on the next piece
  dist: number;
}

/** A place I remember (see memory.ts), as it lies from where I am now. */
export interface Remembered {
  kind: PlaceKind;
  offset: Vec3;
  dist: number;
  vivid: number; // 0..1: how strongly I remember it now
  age: number; // ticks since I last knew it to be so
}

export interface Percept {
  tick: number;
  self: {
    id: number;
    energy: number;
    capacity: number;
    age: number;
    lifespan: number;
    depth: number; // 0 = floor, 1 = surface
    light: number; // 0..1
    ground: number; // height above whatever is beneath me (floor or a structure)
    sheltered: boolean; // touching a structure
    land: boolean; // ashore: standing on the ground, not swimming
    uphill: Vec3; // which way the ground rises here (horizontal; length 0..1 = steepness)
    ease?: number; // 0..1: how well this place has been paying for my life lately (0.5 = breaking even)
  };
  food: SeenFood[]; // nearest first, capped
  beings: SeenBeing[]; // nearest first, capped
  pieces: SeenPiece[]; // building pieces, nearest first, capped
  site?: SeenSite; // nearest unfinished kin site, if any is in range
  /** A wayfarer I can sense: the nearest in sight, or one whose call (+1) or hush (-1) reaches me. */
  wayfarer?: SeenWayfarer;
  /** The nearest living vent I can smell (horizontal offset): nutrients well up there and the water above is rich. */
  vent?: { offset: Vec3; dist: number };
  /** The places I remember. Present when I take stock (every few seconds), and all the while I remember a danger. */
  memory?: Remembered[];
  /** Where I have set out for, and which rung of the ladder chose it (see mind.ts). */
  goal?: { kind: GoalKind; offset: Vec3; dist: number; rung: CognitionTier };
}

/** A player's body (see wayfarer.ts): not food, not prey, not kin. What to make of it is in the genes (`heed`). */
export interface SeenWayfarer {
  offset: Vec3;
  dist: number;
  call: number; // +1 it is calling, -1 it is hushing, 0 it is just there
}

export interface Intent {
  /** Desired swim direction; length 0..1 = effort. */
  thrust: Vec3;
  /** Divide now if energy allows. */
  reproduce: boolean;
  /** Lay a building piece beneath me now, if I can afford it. */
  build?: boolean;
  /** Which tier produced this intent (for observability / news). */
  tier: CognitionTier;
  /** Optional free text from language tiers ("I am going to the light"). */
  note?: string;
}

export interface Decider {
  readonly tier: CognitionTier;
  decide(p: Percept, genome: Genome, rng: Rng): Intent;
}

// ------------------------------------------------------------ Tier 0: reflexes

function add(a: Vec3, b: Vec3, k: number) {
  a[0] += b[0] * k;
  a[1] += b[1] * k;
  a[2] += b[2] * k;
}

/**
 * The way a being roams when nothing else pulls it: a unit vector that turns slowly and
 * smoothly with time (it holds a course for a minute or so, then bends away), different for every being.
 * Worked out from id and tick, so it needs no stored state and is the same on every machine.
 */
export function roamHeading(id: number, tick: number): Vec3 {
  const seed = (id * 2.399963) % (Math.PI * 2);
  const t = tick / 10; // seconds
  const yaw = seed * 3 + 1.6 * Math.sin(t * 0.021 + seed) + 1.1 * Math.sin(t * 0.0083 + seed * 1.7);
  const pitch = 0.25 * Math.sin(t * 0.017 + seed * 2.3);
  return [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch)];
}

/** How hard a goal pulls, next to the pull of food at arm's length (about 1.5). */
export const GOAL_PULL = 1.4;
/** A remembered danger is kept this far away. */
export const DREAD_RANGE = 14;

export const reflexDecider: Decider = {
  tier: CognitionTier.Reflex,
  decide(p, genome, rng) {
    const w: Behaviour = genome.behaviour;
    const v: Vec3 = [0, 0, 0];

    // Food: pull toward the nearest few particles, closer = stronger.
    for (const f of p.food.slice(0, 3)) add(v, f.offset, (w.seek / Math.max(f.dist, 0.5)) * 1.5);
    // With nothing to eat in sight, the same appetite follows the smell of a living vent:
    // nutrients well up there, and the water over it is rich for light organs.
    if (p.vent && !p.food.length && p.vent.dist > 6) add(v, p.vent.offset, (w.seek * 0.8) / p.vent.dist);

    for (const b of p.beings) {
      const k = 1 / Math.max(b.dist, 0.5);
      if (b.canEatMe && !b.kin) add(v, b.offset, -w.flee * k * 3);
      else if (b.canEatIt && !b.kin) add(v, b.offset, w.hunt * k * 2.5);
      else if (b.kin) add(v, b.offset, w.flock * k * 0.5);
    }

    // Builders are drawn to structures, their own lineage's most of all.
    const energyFrac = p.self.energy / p.self.capacity;
    if (w.build > 0) {
      for (const s of p.pieces.slice(0, 3)) add(v, s.offset, (w.build * (s.kin ? 1 : 0.4)) / Math.max(s.dist, 0.7));
      // a well-fed builder sinks toward its work
      if (energyFrac > 0.5) v[1] -= w.build * 0.3 * energyFrac;
    }

    // A well-fed builder heads for the next piece of its kin's planned structure.
    const site = w.build > 0 && energyFrac > 0.45 ? p.site : undefined;
    // The pull doesn't fade with distance: the site may be a long dive from where its kin live.
    if (site) add(v, site.offset, ((0.4 + w.build) * 1.2 * energyFrac) / Math.max(site.dist, 1e-6));

    // A wayfarer: a hush startles everything; a call draws all but the wary; otherwise it is down to the lineage.
    const wf = p.wayfarer;
    if (wf) {
      if (wf.call < 0) add(v, wf.offset, -3 / Math.max(wf.dist, 0.5));
      else if (wf.call > 0) add(v, wf.offset, ((0.7 + w.heed) * 1.6) / Math.max(wf.dist, 1e-6));
      else add(v, wf.offset, (w.heed * 1.2) / Math.max(wf.dist, 1));
    }

    // What it has set its mind on. The pull doesn't fade with distance: the place may be a long way off.
    if (p.goal) add(v, p.goal.offset, GOAL_PULL / Math.max(p.goal.dist, 1e-6));
    // Places where something hunted it are given a wide berth.
    if (p.memory) {
      for (const m of p.memory) {
        if (m.kind === 'danger' && m.dist < DREAD_RANGE) add(v, m.offset, (-w.flee * m.vivid * 2) / Math.max(m.dist, 1));
      }
    }

    // The pull of the land: uphill (toward the shore, then inland) or back down to the water.
    add(v, p.self.uphill, w.ashore * 1.2);

    // Light vs. nutrients: drift up or down.
    v[1] += w.climb * 0.4;

    // Hungry beings search harder.
    const hunger = 1 - p.self.energy / p.self.capacity;
    // A fresh random pull every tick only jitters a being on the spot (it went about 30 units
    // a minute but got 3 from where it started), so the search follows a heading that turns
    // slowly, its own for each being, with a little jitter on top.
    add(v, roamHeading(p.self.id, p.tick), w.wander * (0.6 + hunger) * 0.6);
    add(v, [rng() - 0.5, (rng() - 0.5) * 0.5, rng() - 0.5], w.wander * (0.6 + hunger) * 0.3);

    const len = Math.hypot(v[0], v[1], v[2]);
    const effort = Math.min(1, 0.25 + hunger + (p.food.length ? 0.2 : 0));
    const thrust: Vec3 = len > 1e-6 ? [(v[0] / len) * effort, (v[1] / len) * effort, (v[2] / len) * effort] : [0, 0, 0];

    return {
      thrust,
      reproduce: p.self.energy >= w.splitAt * p.self.capacity,
      // lay a piece when well fed and close to something to build on
      // ...or when it has reached the spot its kin's plan calls for. A being that carries a plan
      // and senses no site to work on may mark one out from any height, on the floor beneath it.
      // On land everything is within reach of the ground, so a being there lays pieces far less often.
      build: w.build > 0 && energyFrac > 0.4 && ((site !== undefined && site.dist < 1) || ((p.self.ground < 1.5 || (genome.recipe !== undefined && site === undefined)) && rng() < w.build * (p.self.land ? 0.002 : 0.05))),
      tier: CognitionTier.Reflex,
    };
  },
};

// ------------------------------------------------------------ router

/**
 * Picks the decider for a being. Only Tier 0 is registered in the prototype;
 * register more (in-process or proxies to an AI worker) without touching the
 * simulation.
 */
export class DeciderRouter {
  private readonly byTier = new Map<CognitionTier, Decider>([[CognitionTier.Reflex, reflexDecider]]);

  register(d: Decider) {
    this.byTier.set(d.tier, d);
  }

  forTier(tier: CognitionTier): Decider {
    for (let t = tier; t >= 0; t--) {
      const d = this.byTier.get(t);
      if (d) return d;
    }
    return reflexDecider;
  }
}
