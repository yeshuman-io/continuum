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
import { voiceRules } from './song';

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
  leaf?: boolean; // too big to kill, but it stands still and lives on light: I can graze on it
  bold?: number; // how hard its display catches the eye: a hunter is drawn harder to bold prey (see mate.ts)
  known?: 'fed' | 'bit'; // I know this one: it fed me, or it ate one of my kin (see voices.ts)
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
    /** The way it is moving now, in units a second. */
    going?: Vec3;
    raft?: number; // bonded into a raft: the id of its oldest cell (the same for every cell of the raft)
    ease?: number; // 0..1: how well this place has been paying for my life lately (0.5 = breaking even)
    reach?: number; // how much further than touch my grip lets me work (see organs.ts)
    courting?: number; // looking for a mate: how much harder my kin draw me while I do (see mate.ts)
    seeking?: boolean; // looking for a mate now: a kin's call for one, or its song at dusk, draws me (see voices.ts)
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
  /** Looking for a mate: the one in sight, of my kin that are looking too, whose display I like best (see mate.ts). */
  mate?: { offset: Vec3; dist: number };
  /** The nearest bloom (in the water) or shower (ashore) I can smell: food for a while, in a place that has to be found. */
  bloom?: { offset: Vec3; dist: number; /** this near its middle, a being is there */ within?: number };
  /** What my ears make out (see organs.ts): the loudest movement around me, beyond sight and through walls, but not what made it. */
  heard?: Heard;
  /** Calls that reach my ears: kin who found plenty or saw a hunter, and others' calls overheard. */
  calls?: HeardCall[];
  /** The nearest lantern I can see: a light carries further than a body does. */
  lantern?: SeenLantern;
  /** The energy in the nutrient my grip is holding, if it holds one. */
  held?: number;
  /** A granted scent (see petition.ts): the nearest food I smell beyond sight, when none is in sight. */
  scent?: { offset: Vec3; dist: number };
  /** On my wings: the nearest rising air I feel (a thermal's core, a warm column), as a scent (see flight.ts). */
  rising?: { offset: Vec3; dist: number; pull: number };
}

/** Something moving, heard: which way and how loud, compared with the noise I make myself moving briskly. */
export interface Heard {
  offset: Vec3;
  dist: number;
  /** 0..1, how loud it is where I am. */
  loud: number;
  /** It sounds bigger than me: something to be wary of. */
  bigger: boolean;
}

/** A call (see organs.ts and voices.ts): a kind, whose it is, and where it came from. */
export interface HeardCall {
  kind: 'food' | 'alarm' | 'song' | 'work' | 'mate' | 'place';
  offset: Vec3;
  dist: number;
  kin: boolean;
}

/** A lantern seen, perhaps from beyond where its bearer could be seen. */
export interface SeenLantern {
  offset: Vec3;
  dist: number;
  kin: boolean;
  canEatIt: boolean;
  canEatMe: boolean;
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
  /** `why`, when given, is filled with each pull that went into the heading (the bench's behaviour lab reads it). */
  decide(p: Percept, genome: Genome, rng: Rng, why?: Pulls): Intent;
}

/** What went into a reflex heading, pull by pull: each named pull's share of the summed vector, before it is scaled to the effort. */
export type Pulls = Record<string, Vec3>;

// ------------------------------------------------------------ Tier 0: reflexes

function add(a: Vec3, b: Vec3, k: number, why?: Pulls, name = '') {
  a[0] += b[0] * k;
  a[1] += b[1] * k;
  a[2] += b[2] * k;
  if (why) {
    const w = (why[name] ??= [0, 0, 0]);
    w[0] += b[0] * k; w[1] += b[1] * k; w[2] += b[2] * k;
  }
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

/**
 * How hard the senses of the later organs pull (see organs.ts). An ear knows less than an eye
 * (only which way, and whether it sounds big), so it pulls less than sight would; a call or a
 * lantern is a sign from far off, and pulls the same however far it is, like a scent.
 */
export const EAR_PULL = 0.4;
export const CALL_PULL = 1;
export const LANTERN_PULL = 0.8;
/** How hard one I know pulls (see voices.ts): toward one that fed me, away from one that ate my kin. */
export const KNOWN_PULL = 0.6;

/**
 * The way a being travels when it sets out: like `roamHeading`, but it holds a course for
 * many minutes, so a being that leaves gets somewhere.
 */
export function journeyHeading(id: number, tick: number): Vec3 {
  const seed = (id * 2.399963) % (Math.PI * 2);
  const t = tick / 10; // seconds
  const yaw = seed * 5 + 0.9 * Math.sin(t * 0.0037 + seed * 1.3) + 0.5 * Math.sin(t * 0.0011 + seed * 2.9);
  return [Math.cos(yaw), 0, Math.sin(yaw)];
}

/** For this share of its life a being is young: the age at which those that roam leave their kin. */
/** A being lays nothing unless it is this full: building is paid for out of plenty. */
export const BUILD_FED = 0.4;
export const YOUTH = 0.2;

/**
 * How restless a being is right now, 0..1: the urge to roam in its genes, woken by a full
 * belly (curiosity is what surplus is spent on) or by being young (the young leave home).
 */
export function restlessness(roam: number, energyFrac: number, age: number, lifespan: number): number {
  if (roam <= 0) return 0;
  const fed = Math.min(1, Math.max(0, (energyFrac - 0.4) / 0.3));
  const young = Math.min(1, Math.max(0, 1 - age / (YOUTH * lifespan)));
  return roam * Math.max(fed, young * 0.6);
}

/** What lies right behind a being on its way counts as this many times as far off as what lies right ahead. */
const TURN_BACK = 3;
/**
 * Which food it makes for: the nearest, but it would rather go on than turn round. In a crowd the nearest bit of food is
 * another one every few steps, as each is eaten, and one that always turned to the nearest only turned.
 */
function foodToTake(p: Percept): SeenFood | undefined {
  const go = p.self.going, pace = go ? Math.hypot(go[0], go[1], go[2]) : 0;
  if (!go || pace < 0.1 || p.food.length < 2) return p.food[0];
  let best: SeenFood | undefined, least = Infinity;
  for (const f of p.food) {
    const ahead = (f.offset[0] * go[0] + f.offset[1] * go[1] + f.offset[2] * go[2]) / (pace * Math.max(f.dist, 1e-6));
    const far = f.dist * (1 + ((TURN_BACK - 1) * (1 - ahead)) / 2);
    if (far < least) { least = far; best = f; }
  }
  return best;
}

const UP: Vec3 = [0, 1, 0], DOWN: Vec3 = [0, -1, 0];

export const reflexDecider: Decider = {
  tier: CognitionTier.Reflex,
  decide(p, genome, rng, why) {
    const w: Behaviour = genome.behaviour;
    const v: Vec3 = [0, 0, 0];

    const energyFrac = p.self.energy / p.self.capacity;
    const hunger = 1 - energyFrac;
    // The urge to leave: woken by a full belly or by youth, and only in lineages that carry it.
    const restless = restlessness(w.roam, energyFrac, p.self.age, p.self.lifespan);
    const young = p.self.age < YOUTH * p.self.lifespan;

    // Food: it makes for the nearest. (It used to be drawn to the nearest three alike, however far each was, so one with
    // food on several sides shuffled about in the middle and ate none.) A restless being is harder to hold.
    const f = foodToTake(p);
    if (f) add(v, f.offset, (w.seek / Math.max(f.dist, 0.5)) * 1.5 * (1 - 0.5 * restless), why, 'food');
    // With nothing to eat in sight, the same appetite follows a scent: a living vent, where
    // nutrients well up and the water is rich for light organs, or a bloom (ashore, a shower),
    // which is nearer food for a while. Which one wins is in the genes: a roamer goes for a
    // bloom twice as far off as the vent, a stay-at-home only for one much nearer. The scent
    // pulls hardest on the hungry; a full body can take it or leave it.
    if (!p.food.length) {
      const appetite = w.seek * 0.8 * (0.35 + 0.65 * Math.min(1, hunger * 1.4)) * (1 - 0.5 * restless);
      const lured = p.bloom && p.bloom.dist > 3 && (!p.vent || p.bloom.dist < p.vent.dist * Math.max(0.2, 0.5 + 1.5 * w.roam));
      if (lured) add(v, p.bloom!.offset, appetite / p.bloom!.dist, why, 'scent of a bloom');
      else if (p.vent && p.vent.dist > 6) add(v, p.vent.offset, appetite / p.vent.dist, why, 'scent of a vent');
      // a granted scent: food far beyond sight, smelt; it pulls like food just out of reach
      if (p.scent) add(v, p.scent.offset, (appetite * 1.5) / Math.max(p.scent.dist, 1), why, 'a far scent');
    }

    // (only the nearest leaves draw a grazer, so it goes to one plant and not to the middle of many)
    const leaf = p.beings.find((b) => b.leaf);
    for (const b of p.beings) {
      const k = 1 / Math.max(b.dist, 0.5);
      // one I know: I keep near one that fed me, and well away from one I saw eat my kin, whatever it looks like now
      if (b.known === 'bit') add(v, b.offset, -(w.flee + 0.3) * KNOWN_PULL * 4 * k, why, 'one that ate its kin');
      else if (b.known === 'fed') add(v, b.offset, (w.flock + 0.3) * KNOWN_PULL * k, why, 'one that fed it');
      if (b.canEatMe && !b.kin) add(v, b.offset, -w.flee * k * 3, why, 'flee hunters');
      else if (b === leaf) add(v, b.offset, w.seek * k * 1.5 * hunger * (1 - 0.5 * restless), why, 'leaves to graze');
      else if (b.canEatIt && !b.kin) add(v, b.offset, w.hunt * k * 2.5 * (1 + (b.bold ?? 0)), why, 'hunt prey');
      // kin draw kin, but the young of a roaming lineage push off from them, and a lineage
      // that would rather stay (a negative urge to roam) holds closer still
      // (one looking for a mate seeks its kin out)
      else if (b.kin) add(v, b.offset, young && w.roam > 0 ? -w.roam * k * 1.2 : (w.flock + Math.max(0, -w.roam) * 0.6 + (p.self.courting ?? 0)) * k * 0.5, why, 'kin');
    }

    // What the ears make out: something that sounds bigger is something to be wary of; something smaller,
    // perhaps something to eat, perhaps company. It is only a sound, so it pulls less than a sight.
    const hd = p.heard;
    if (hd && hd.dist > 1) {
      const toward = hd.bigger ? -w.flee * 1.2 : w.hunt + w.flock * 0.3;
      add(v, hd.offset, (EAR_PULL * toward * hd.loud) / hd.dist, why, 'what it hears');
    }
    // Calls: a kin's call of plenty draws the hungry most; an alarm sends kin away from where it rang;
    // a stranger's call of plenty tells a hunter where its prey is feeding.
    // The newer calls (see voices.ts): a kin's song at dusk draws its kin, the more if they are looking for a mate or young;
    // a stranger's song tells a hunter where prey is singing. A call to work draws a fed builder with no work in sight,
    // and a call for a mate draws kin that are looking for one too.
    for (const c of p.calls ?? []) {
      if (c.dist < 1) continue;
      if (c.kind === 'food') add(v, c.offset, (CALL_PULL * (c.kin ? w.seek * (0.4 + hunger) : w.hunt * 0.8)) / c.dist, why, 'calls');
      else if (c.kind === 'alarm') { if (c.kin) add(v, c.offset, (-CALL_PULL * 1.5 * w.flee) / c.dist, why, 'calls'); }
      else if (c.kind === 'song') {
        const drawn = c.kin ? Math.max(0, w.flock) + (p.self.seeking ? 1 : 0) + (young ? 0.5 : 0) : w.hunt * 0.6;
        if (drawn > 0) add(v, c.offset, (CALL_PULL * voiceRules.chorusPull * drawn) / c.dist, why, 'the chorus');
      } else if (c.kind === 'work') {
        if (c.kin && w.build > 0 && energyFrac > BUILD_FED && !p.site) add(v, c.offset, (CALL_PULL * (0.4 + w.build) * energyFrac) / c.dist, why, 'a call to work');
      } else if (c.kind === 'mate') {
        if (c.kin && p.self.seeking) add(v, c.offset, (CALL_PULL * 1.5) / c.dist, why, 'a call for a mate');
      }
    }
    // A lantern: kin gather at a light; hunters come to it, and the hunted keep away from one they know;
    // anything else with a taste for the light drifts toward it.
    const ln = p.lantern;
    if (ln && ln.dist > 2) {
      const pull = ln.kin ? w.flock : ln.canEatIt ? w.hunt * 1.2 : ln.canEatMe ? -w.flee : Math.max(0, w.climb) * 0.75;
      add(v, ln.offset, (LANTERN_PULL * pull) / ln.dist, why, 'a lantern');
    }

    // A glider turns into rising air it feels, and goes round in it (a liking for the heights draws it harder).
    if (p.rising && p.rising.dist > 3) add(v, p.rising.offset, (p.rising.pull * (0.5 + Math.max(0, w.climb))) / p.rising.dist, why, 'rising air');

    // Builders are drawn to structures, their own lineage's most of all.
    if (w.build > 0) {
      for (const s of p.pieces.slice(0, 3)) add(v, s.offset, (w.build * (s.kin ? 1 : 0.4)) / Math.max(s.dist, 0.7), why, 'structures');
      // a well-fed builder sinks toward its work
      if (energyFrac > 0.5) add(v, DOWN, w.build * 0.3 * energyFrac, why, 'sink to its work');
    }

    // A well-fed builder heads for the next piece of its kin's planned structure.
    const site = w.build > 0 && energyFrac > 0.45 ? p.site : undefined;
    // The pull doesn't fade with distance: the site may be a long dive from where its kin live.
    if (site) add(v, site.offset, ((0.4 + w.build) * 1.2 * energyFrac) / Math.max(site.dist, 1e-6), why, 'building work');

    // A wayfarer: a hush startles everything; a call draws all but the wary; otherwise it is down to the lineage.
    const wf = p.wayfarer;
    if (wf) {
      if (wf.call < 0) add(v, wf.offset, -3 / Math.max(wf.dist, 0.5), why, 'a wayfarer');
      else if (wf.call > 0) add(v, wf.offset, ((0.7 + w.heed) * 1.6) / Math.max(wf.dist, 1e-6), why, 'a wayfarer');
      else add(v, wf.offset, (w.heed * 1.2) / Math.max(wf.dist, 1), why, 'a wayfarer');
    }

    // One looking for a mate goes to the partner it likes best of those in sight.
    if (p.mate && p.mate.dist > 0.5) add(v, p.mate.offset, (2 * (p.self.courting ?? 0)) / p.mate.dist, why, 'partner');

    // What it has set its mind on. The pull doesn't fade with distance: the place may be a long way off.
    if (p.goal) add(v, p.goal.offset, GOAL_PULL / Math.max(p.goal.dist, 1e-6), why, 'its goal');
    // Places where something hunted it are given a wide berth.
    if (p.memory) {
      for (const m of p.memory) {
        if (m.kind === 'danger' && m.dist < DREAD_RANGE) add(v, m.offset, (-w.flee * m.vivid * 2) / Math.max(m.dist, 1), why, 'remembered danger');
      }
    }

    // The pull of the land: uphill (toward the shore, then inland) or back down to the water.
    add(v, p.self.uphill, w.ashore * 1.2, why, 'the land');

    // Light vs. nutrients: drift up or down.
    add(v, UP, w.climb * 0.4, why, 'light or depth');

    // Setting out: a restless being makes for a scent it has not followed yet, a bloom or the
    // smell of rain, if there is one; otherwise it holds a course of its own for a long while.
    if (restless > 0) {
      if (p.bloom && p.bloom.dist > (p.bloom.within ?? 3)) add(v, p.bloom.offset, (restless * 2) / p.bloom.dist, why, 'setting out');
      // (a being that has set its mind on a place already has somewhere to go, and one that has come to a bloom has arrived:
      // setting out again from there, it was called back at the next step, and turned on the spot for as long as the bloom lasted)
      else if (!p.goal && !p.bloom) add(v, journeyHeading(p.self.id, p.tick), restless * 2, why, 'setting out');
    }

    // Hungry beings search harder.
    // A fresh random pull every tick only jitters a being on the spot (it went about 30 units
    // a minute but got 3 from where it started), so the search follows a heading that turns
    // slowly, its own for each being, with a little jitter on top.
    add(v, roamHeading(p.self.raft ?? p.self.id, p.tick), w.wander * (0.6 + hunger) * 0.6, why, 'roaming'); // a raft roams as one
    add(v, [rng() - 0.5, (rng() - 0.5) * 0.5, rng() - 0.5], w.wander * (0.6 + hunger) * 0.3, why, 'jitter');

    const len = Math.hypot(v[0], v[1], v[2]);
    // a journey takes effort, and effort is paid for in energy: that is what roaming costs
    const effort = Math.min(1, 0.25 + hunger + (p.food.length ? 0.2 : 0) + restless * 0.5);
    const thrust: Vec3 = len > 1e-6 ? [(v[0] / len) * effort, (v[1] / len) * effort, (v[2] / len) * effort] : [0, 0, 0];

    return {
      thrust,
      reproduce: p.self.energy >= w.splitAt * p.self.capacity,
      // lay a piece when well fed and close to something to build on
      // ...or when it has reached the spot its kin's plan calls for. A being that carries a plan
      // and senses no site to work on may mark one out from any height, on the floor beneath it.
      // On land everything is within reach of the ground, so a being there lays pieces far less often.
      build: w.build > 0 && energyFrac > BUILD_FED && ((site !== undefined && site.dist < 1 + (p.self.reach ?? 0)) || ((p.self.ground < 1.5 || (genome.recipe !== undefined && site === undefined)) && rng() < w.build * (p.self.land ? 0.002 : 0.05))),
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
