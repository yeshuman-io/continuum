/**
 * The later organs: lantern, ear, voice, grip, float, root and lobe. Each is a
 * role a part can take (grow.ts), a strength in the phenotype (`express()` in
 * genome.ts, with its upkeep) and a rule here. Two rules bind them all: every
 * power is paid for in energy, and each is worth having somewhere, in some way
 * of life, without being the one best answer everywhere.
 *
 *  - lantern: makes its own light. Kin see it from further than they can see a
 *    body (a light to gather at), and so do hunters. It lights the water around
 *    it, so in the dark (night, the deep floor) eyes near a lantern still work.
 *    Darkness shortens sight (`darkSight`): that is what makes a light worth having.
 *  - ear: hears bodies that move, further than sight, in the dark and through
 *    walls, but only which way and how loud (bigger and faster is louder). It
 *    also hears calls.
 *  - voice: calls out when it has found plenty, and in alarm when a hunter is
 *    close. Kin with ears come to the one and flee the other; strangers with
 *    ears overhear. A voice hears calls too, nearer, so a calling lineage can
 *    heed its own kind without ears. Every call costs energy.
 *  - grip: holds one thing. It carries a nutrient instead of eating it and
 *    gives it to hungry kin it touches (or eats it later); it makes building
 *    cheaper and lets a builder work from a little further off; and it holds
 *    on, so a body gripping the ground or a structure is not pushed about.
 *  - float: a bladder of gas. A body light enough rises out of the water and
 *    drifts on the wind at a height set by how light it is, in the strongest
 *    light there is, drying fast, out of reach of food unless it trails down
 *    to it, and out of reach of anything that cannot fly.
 *  - root: an adult that settles on the ground (on land, the sea floor or a
 *    structure) takes root: it does not move and cannot be pushed, it drinks
 *    from the wet ground or from a living vent's minerals (from the same finite
 *    pools the light-eaters share), and it dries out less. Neighbours' roots
 *    compete. A hungry rooted body lets go after a while. Only adults root, so
 *    the young are the ones that travel.
 *  - lobe: a mind organ. How much lobe a body has decides how many places it
 *    can remember and how high up the cognition ladder it may ask (see `mindOf`
 *    in mind.ts). Its rules live there; its dial is here too.
 *
 * What is stored: nothing new in the tables. What a grip holds, how long a
 * rooted body has gone hungry and the calls still ringing live in memory
 * (`World.organs`) and start empty after a restart: a few dropped nutrients
 * and a few forgotten seconds. Whether a body is rooted or aloft is worked out
 * every tick from its body and where it is.
 */
import type { Heard, HeardCall, Percept, SeenBeing, SeenLantern } from './decide';
import { ADULT, AIR_DENSITY, hueDistance, KIN_DISTANCE, type Genome, type Phenotype } from './genome';
import { mindDials } from './mind';
import { bandOf, bloomAt, climate, moisture, type Bloom, type Vent } from './climate';
import { GRAVITY } from './physics';
import { groundAt, SEA_LEVEL } from './terrain';
import { airAt, AIR_CEILING } from './wind';
import { canEat, TICK_SECONDS, type Being, type ChronicleEntry, type World } from './world';
import { callKin, isKin } from './song';

/** The dials. Each organ's switch (1 on, 0 off: the organ does nothing, though it is still paid for) and its numbers. */
export const organRules = {
  // ---- lantern
  lantern: 1,
  /** A lantern is seen from this many times as far as its watcher's eyes see a body... */
  beacon: 1.6,
  /** ...but from no further than this. */
  beaconMax: 34,
  /** How far a lantern lights the water around it, for a lantern of strength 1 (scaled by the root of its strength). */
  glow: 12,
  /** Energy a second a lantern of strength 1 burns while it shines in the dark (none in full light). */
  burn: 0.08,
  // ---- darkness: sight
  /** The share of its sight an eye keeps in total darkness (night, the deep floor). 1 = sight ignores darkness, as before lanterns. */
  darkSight: 0.7,
  // ---- ear
  ear: 1,
  // ---- voice
  voice: 1,
  /** How far a call carries, for a voice of strength about 0.16 (one part of size 0.4); stronger voices carry further. */
  callRange: 30,
  /** Ticks a call rings. */
  callTicks: 30,
  /** How far a being with a voice and no ears hears calls. */
  voiceHears: 20,
  /** Energy a call costs, on top of the voice's upkeep (more for a louder voice). */
  callCost: 0.3,
  // ---- grip
  grip: 1,
  /** A builder with a grip pays this much less for each piece... */
  gripDiscount: 0.3,
  /** ...and can work from this much further off. */
  gripReach: 1.5,
  /** Energy a second it costs to hold a nutrient. */
  carryCost: 0.01,
  // ---- float
  float: 1,
  /** How high above the water or the ground the lightest body settles. A body just light enough to rise hangs just clear of the surface. */
  airRise: 12,
  /** How much of the wind a body in the air takes on (the rest is lost to its drag). */
  airCarry: 0.6,
  /** Light in the open air, unshaded (1 = the water's surface; the ground has 1.15 and shares it). */
  airLight: 1.3,
  /** Up there the light is not held back by poor water or dry ground: it is worth at least this much of the richest. */
  airFloor: 0.6,
  /** ...and nobody up there shades it: a body in the air keeps this share of what it catches, however many share the land or sea below. */
  airShare: 0.5,
  /** How much faster than on land the air dries a body. */
  airDrying: 1.25,
  // ---- root
  root: 1,
  /** Energy a second a root of strength 1 draws from ground as wet as the shore, or from the heart of a vent's plume. */
  rootGain: 0.6,
  /** Roots within this distance of each other share what the ground gives. */
  rootRange: 2.5,
  /** How much a rooted body dries out, compared with one standing loose: it drinks. */
  rootDrink: 0.4,
  /** A rooted body this hungry (share of what it can hold) for `rootPatience` ticks lets go, for `uprootTicks`. */
  rootHunger: 0.25,
  rootPatience: 300,
  uprootTicks: 600,
  /** A rooted parent casts its young this many times as far as a loose one does. */
  rootScatter: 2.5,
  // ---- lobe
  lobe: 1,
};
export type OrganRules = typeof organRules;
const defaults: OrganRules = { ...organRules };

export function setOrganRules(patch: Partial<OrganRules>): void {
  Object.assign(organRules, patch);
  mindDials.lobe = organRules.lobe;
}
export function resetOrganRules(): void {
  setOrganRules(defaults);
}

/** What a call means: plenty and alarm here; a song, a call to work, for a mate and the name of a place (see voices.ts). */
export type CryKind = 'food' | 'alarm' | 'song' | 'work' | 'mate' | 'place';

/** A call, while it rings: a kind, how strong, whose (the lineage's hue and the caller's song) and where. */
export interface Cry {
  kind: CryKind;
  strength: number;
  hue: number;
  /** The caller's phrase (see song.ts): a listener that trusts songs tells kin by it. Calls from before songs have none. */
  phrase?: [number, number, number, number];
  /** A lantern's flashes: seen by eyes, not heard by ears. */
  seen?: boolean;
  /** For a call naming a place: where it is, and how vivid the caller's memory of it was. */
  place?: { x: number; y: number; z: number; strength: number };
  x: number; y: number; z: number;
  /** How far it carries. */
  range: number;
  caller: number;
  made: number;
  until: number;
}

/** Counters for measuring what the organs do (not saved). */
export interface OrganTally {
  foodCalls: number; alarms: number; heard: number; answered: number;
  carried: number; given: number; eatenLater: number;
  uprooted: number;
}

/** A being on its way to a call it heard. */
export interface Answering { x: number; z: number; until: number; kind: CryKind; caller: number }

/** What the organs keep from one tick to the next, in memory only (see the note at the top). */
export interface OrganMemory {
  calls: Cry[];
  /** The energy in the nutrient each gripping being holds. */
  held: Map<number, number>;
  /** Ticks each rooted being has gone hungry. */
  hunger: Map<number, number>;
  /** Beings that let go of the ground, and the tick until which they stay loose. */
  loose: Map<number, number>;
  /** Kin on their way to a call they heard (plenty, a song, work, a mate): where, until when it counts as answering it, what and whose. */
  answering: Map<number, Answering>;
  tally: OrganTally;
}

export const organsOf = (world: World): OrganMemory => (world.organs ??= {
  calls: [], held: new Map(), hunger: new Map(), loose: new Map(), answering: new Map(),
  tally: { foodCalls: 0, alarms: 0, heard: 0, answered: 0, carried: 0, given: 0, eatenLater: 0, uprooted: 0 },
});

// ------------------------------------------------------------ small rules, used here and by the tests

/** A lantern's light reaches this far. */
export const glowRange = (lantern: number) => organRules.glow * Math.sqrt(Math.min(1, lantern) / 0.25) * 0.5;
/** How far a voice of this strength carries. */
export const callRangeOf = (voice: number) => Math.min(45, organRules.callRange * (0.6 + Math.sqrt(voice)));
/** How much of what a piece costs a builder with this phenotype pays. */
export const buildCost = (ph: Partial<Pick<Phenotype, 'grip'>>) => (organRules.grip && (ph.grip ?? 0) > 0 ? 1 - organRules.gripDiscount : 1);
/** How much further than touch a builder with this phenotype can work. */
export const buildReach = (ph: Partial<Pick<Phenotype, 'grip'>>) => (organRules.grip && (ph.grip ?? 0) > 0 ? organRules.gripReach : 0);
/** Is this body light enough to rise out of the water? */
export const floats = (ph: Pick<Phenotype, 'density'>) => organRules.float > 0 && ph.density < AIR_DENSITY;
/** The height a body light enough to fly settles at, over ground or water at `surface`. */
export function settleHeight(ph: Pick<Phenotype, 'density' | 'radius'>, surface: number): number {
  const lightness = Math.min(1, Math.max(0, (AIR_DENSITY - ph.density) / AIR_DENSITY));
  return Math.min(AIR_CEILING - 10, surface + ph.radius + 0.3 + organRules.airRise * lightness);
}
/** Is this being up in the air: light enough to fly, and clear of the water and the ground? */
export function aloft(b: Pick<Being, 'x' | 'y' | 'z'>, ph: Pick<Phenotype, 'density' | 'radius'>): boolean {
  return floats(ph) && b.y - ph.radius > Math.max(SEA_LEVEL, groundAt(b.x, b.z)) + 0.05;
}
/** Can this body take root here now? A grown body with roots, standing on something, that has not let go. */
export const canRoot = (ph: Pick<Phenotype, 'root' | 'stage'>, standing: boolean) => organRules.root > 0 && ph.root > 0 && ph.stage === ADULT && standing;
/** How rich the water is in a vent's minerals here: 1 at the heart of a full plume, 0 outside any. */
export function ventMinerals(x: number, z: number, vents: readonly Vent[]): number {
  let rich = 0;
  for (const v of vents) {
    if (v.vigour <= 0) continue;
    const d2 = ((x - v.x) * (x - v.x) + (z - v.z) * (z - v.z)) / (climate.plumeRadius * climate.plumeRadius);
    if (d2 < 1) rich += v.vigour * (1 - d2) * (1 - d2);
  }
  return Math.min(1.1, rich);
}

// ------------------------------------------------------------ a coarse grid for the things sensed from far off

const COARSE = 16;
class Coarse<T extends { x: number; z: number }> {
  private cells = new Map<number, T[]>();
  size = 0;
  private key(cx: number, cz: number) { return (cx + 512) * 1024 + (cz + 512); }
  add(item: T) {
    const k = this.key(Math.floor(item.x / COARSE), Math.floor(item.z / COARSE));
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = []));
    c.push(item);
    this.size++;
  }
  /** Everything in the cells that a circle of radius `r` around (x, z) touches. */
  each(x: number, z: number, r: number, visit: (item: T) => void) {
    if (!this.size) return;
    const x0 = Math.floor((x - r) / COARSE), x1 = Math.floor((x + r) / COARSE);
    const z0 = Math.floor((z - r) / COARSE), z1 = Math.floor((z + r) / COARSE);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const c = this.cells.get(this.key(cx, cz));
      if (c) for (const it of c) visit(it);
    }
  }
}

interface Lamp { id: number; x: number; y: number; z: number; hue: number; g: Genome; strength: number; reach: number; ph: Phenotype }
interface Noise { id: number; x: number; y: number; z: number; loud: number }

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;
type Once = (key: string) => boolean;
type Bodies = Map<number, { genome: Genome; pheno: Phenotype }>;

/** Calls a being may set out for, and be counted as answering when it gets there. */
const ANSWERABLE: CryKind[] = ['food', 'song', 'work', 'mate'];
/** A noise softer than this share of a being's own brisk movement is not worth turning toward. */
const FAINT = 0.15;
/** A being is on its way to a call it heard for this long. */
const ANSWER_TICKS = 300;
/** Within this of where a call rang, a being that heard it from further off has answered it. */
const ANSWERED = 5;
/** A hunter within this range is worth an alarm. */
const ALARM_RANGE = 8;
/** A being gives what it holds to kin it touches that are hungrier than this, and eats it itself below `EAT_HELD`. */
const GIVE_BELOW = 0.45;
const EAT_HELD = 0.3;
/** Rooted bodies this many in one patch of ground are a grove; this many in the air in one patch are a flock. */
const GROVE = 10;
const FLOCK = 8;

/**
 * The organs' part of one tick. Made once a tick from the world as it stands
 * (who carries a lantern, who is moving and how loudly, which calls still ring),
 * then asked by each being in turn. Everything that is not needed is skipped:
 * a world with no lanterns, ears or voices pays almost nothing for them.
 */
export class OrganTick {
  readonly mem: OrganMemory;
  private lamps = new Coarse<Lamp>();
  private noise = new Map<number, Noise[]>();
  private ringing = new Coarse<Cry>();
  private rooted: { x: number; z: number; id: number; photo: number; canopy: number }[] = [];
  private rootedIds = new Set<number>();
  private flying: { x: number; z: number; id: number }[] = [];
  private flashes = 0;
  /** The calls the last being to sense heard, and whether it took each for its kin's (see voices.ts). */
  lastHeard?: { call: Cry; kin: boolean }[];
  /** Told when a being comes to a call it heard from afar, and when one feeds another (see voices.ts). */
  onArrive?: (b: Being, a: Answering) => void;
  onGive?: (giver: Being, receiver: Being, repaid: boolean) => void;

  constructor(private world: World, private bodies: Bodies, private tick: number, private say: Say, private once: Once) {
    this.mem = organsOf(world);
    const mem = this.mem;
    mem.calls = mem.calls.filter((c) => c.until >= tick);
    for (const c of mem.calls) { this.ringing.add(c); if (c.seen) this.flashes++; }
    for (const [id, until] of mem.loose) if (until < tick || !world.beings.has(id)) mem.loose.delete(id);
    let ears = false;
    for (const { pheno } of bodies.values()) if (pheno.hearing > 0) { ears = true; break; }
    for (const b of world.beings.values()) {
      const ph = bodies.get(b.id)!.pheno;
      if (organRules.lantern && ph.lantern > 0) {
        const g = bodies.get(b.id)!.genome;
        this.lamps.add({ id: b.id, x: b.x, y: b.y, z: b.z, hue: g.hue, g, strength: Math.min(1, ph.lantern * 4), reach: glowRange(ph.lantern), ph });
      }
      if (ears && organRules.ear) {
        // bigger and faster is louder (speed from the last tick)
        const loud = ph.mass * Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
        if (loud > 0.02) {
          // each patch keeps its two loudest movers, so a listener in it can still hear the loudest that is not itself
          const k = (Math.floor(b.x / COARSE) + 512) * 1024 + (Math.floor(b.z / COARSE) + 512);
          let cell = this.noise.get(k);
          if (!cell) this.noise.set(k, (cell = []));
          const n = { id: b.id, x: b.x, y: b.y, z: b.z, loud };
          if (cell.length < 2) { cell.push(n); cell.sort((a, c) => c.loud - a.loud); } else if (loud > cell[1].loud) { cell[1] = n; cell.sort((a, c) => c.loud - a.loud); }
        }
      }
    }
  }

  /**
   * How far this being sees now. Eyes see less in the dark (at night, and in the deep where the
   * sun does not reach), unless a lantern lights the water nearby. Touch is never lost.
   * `light` is the light where it is (0 in the dark, 1 at the sunlit surface).
   */
  sight(b: Being, ph: Phenotype, light: number, high: boolean): number {
    // a body in the air feels down its trailing threads as far as they hang
    const touch = ph.radius + 1 + (high ? ph.hang : 0);
    const dark = organRules.darkSight;
    if (dark >= 1 || light >= 1) return Math.max(touch, ph.sight);
    let ambient = light;
    if (this.lamps.size && ambient < 1) ambient += this.glowAt(b.x, b.y, b.z);
    return Math.max(touch, ph.sight * (dark + (1 - dark) * Math.min(1, ambient)));
  }

  /** How much light the lanterns around a place give it (its own included). */
  glowAt(x: number, y: number, z: number): number {
    let glow = 0;
    this.lamps.each(x, z, organRules.glow, (l) => {
      const dx = l.x - x, dy = l.y - y, dz = l.z - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < l.reach) glow += l.strength * (1 - d / l.reach);
    });
    return glow;
  }

  /** What the later organs add to a being's percept: what it hears, the calls that reach it, the nearest lantern it sees, what it holds. */
  sense(b: Being, g: Genome, ph: Phenotype, p: Percept, sight: number) {
    const mem = this.mem;
    const held = mem.held.get(b.id);
    if (held !== undefined) p.held = held;
    const reach = buildReach(ph);
    if (reach) p.self.reach = reach;

    // a lantern, seen from further than the body that carries it
    if (this.lamps.size && ph.roles.eye > 0) {
      const range = Math.min(organRules.beaconMax, ph.sight * organRules.beacon);
      let best: SeenLantern | undefined;
      this.lamps.each(b.x, b.z, range, (l) => {
        if (l.id === b.id) return;
        const o: [number, number, number] = [l.x - b.x, l.y - b.y, l.z - b.z];
        const d = Math.sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2]);
        if (d > range || (best && d >= best.dist)) return;
        // (a lantern flashes its bearer's song, so one that trusts songs tells kin by it: see song.ts)
        best = { offset: o, dist: d, kin: isKin(g, ph, l.g, l.ph), canEatIt: canEat(ph, l.ph), canEatMe: canEat(l.ph, ph) };
      });
      if (best) p.lantern = best;
    }

    // (a voice hears calls too, if nothing else: a lineage that calls can heed its own kind without ears;
    // and eyes see a lantern flash its song, as far as they see a lantern)
    this.lastHeard = undefined;
    const callEar = Math.max(ph.hearing * 1.5, organRules.voice && ph.voice > 0 ? organRules.voiceHears : 0);
    const callEye = this.flashes && ph.roles.eye > 0 ? Math.min(organRules.beaconMax, ph.sight * organRules.beacon) : 0;
    if (!(callEar > 0) && !callEye) return;
    // moving bodies, heard: the loudest, wherever it is in range, and only roughly (direction and loudness)
    if (callEar > 0 && organRules.ear && ph.hearing > 0 && this.noise.size) {
      const r = ph.hearing, mine = ph.mass * 2;
      let best: Heard | undefined, bestLoud = FAINT;
      const x0 = Math.floor((b.x - r) / COARSE), x1 = Math.floor((b.x + r) / COARSE);
      const z0 = Math.floor((b.z - r) / COARSE), z1 = Math.floor((b.z + r) / COARSE);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const cell = this.noise.get((cx + 512) * 1024 + (cz + 512));
        if (!cell) continue;
        const n = cell[0].id === b.id ? cell[1] : cell[0];
        if (!n) continue;
        const o: [number, number, number] = [n.x - b.x, n.y - b.y, n.z - b.z];
        const d = Math.sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2]);
        if (d >= r) continue;
        const loud = (n.loud * (1 - d / r)) / mine;
        if (loud > bestLoud) { bestLoud = loud; best = { offset: o, dist: d, loud: Math.min(1, loud), bigger: loud > 1 }; }
      }
      if (best) {
        p.heard = best;
        mem.tally.heard++;
        if (best.dist > sight && this.once('first-heard')) this.say('organ', `For the first time a being heard what it could not see: #${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}) turned toward something moving ${Math.round(best.dist)} units away.`, b.id);
      }
    }
    // calls: the nearest of each kind, kin's and strangers' (a call carries its caller's song: see song.ts)
    if (organRules.voice && this.ringing.size) {
      const found = new Map<string, HeardCall & { call: Cry }>();
      this.ringing.each(b.x, b.z, 45, (c) => {
        if (c.caller === b.id) return;
        const o: [number, number, number] = [c.x - b.x, c.y - b.y, c.z - b.z];
        const d = Math.sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2]);
        if (d > Math.min(c.range, c.seen ? callEye : callEar)) return;
        const kin = callKin(g, hueDistance(g.hue, c.hue), c.phrase);
        // a stranger's alarm, its call to work or for a mate, or the place it names mean nothing to it
        if (!kin && c.kind !== 'food' && c.kind !== 'song') return;
        const key = `${c.kind}${kin}`, had = found.get(key);
        if (!had || d < had.dist) found.set(key, { kind: c.kind, offset: o, dist: d, kin, call: c });
      });
      if (found.size) {
        p.calls = [...found.values()].map(({ kind, offset, dist, kin }) => ({ kind, offset, dist, kin }));
        this.lastHeard = [...found.values()].map(({ call, kin }) => ({ call, kin }));
        // a kin's call heard from some way off (plenty, a song, work, a mate): if it gets there, it answered
        if (!mem.answering.has(b.id)) {
          for (const k of ANSWERABLE) {
            const c = found.get(`${k}true`);
            if (!c || c.dist <= ANSWERED + 3) continue;
            mem.answering.set(b.id, { x: c.call.x, z: c.call.z, until: this.tick + ANSWER_TICKS, kind: k, caller: c.call.caller });
            break;
          }
        }
      }
    }
  }

  /** Is this being anchored this tick? 'root': it has taken root and does not move; 'grip': it holds on and is not pushed. */
  hold(b: Being, ph: Phenotype, standing: boolean, sheltered: boolean): 'root' | 'grip' | undefined {
    const mem = this.mem;
    if (canRoot(ph, standing) && !mem.loose.has(b.id)) {
      // a hungry rooted body lets go after a while, and goes looking
      if (b.energy < organRules.rootHunger * ph.capacity) {
        const t = (mem.hunger.get(b.id) ?? 0) + 1;
        if (t >= organRules.rootPatience) {
          mem.hunger.delete(b.id);
          mem.loose.set(b.id, this.tick + organRules.uprootTicks);
          mem.tally.uprooted++;
          return undefined;
        }
        mem.hunger.set(b.id, t);
      } else if (mem.hunger.size) mem.hunger.delete(b.id);
      this.rooted.push({ x: b.x, z: b.z, id: b.id, photo: ph.photo, canopy: ph.canopy });
      this.rootedIds.add(b.id);
      if (this.once('first-root')) {
        this.say('organ', `For the first time a being has taken root: #${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}) holds fast to the ${groundAt(b.x, b.z) >= SEA_LEVEL ? 'ground' : 'sea floor'} and draws from it. Its young will have to do the travelling.`, b.id);
      }
      return 'root';
    }
    if (organRules.grip && ph.grip > 0 && (standing || sheltered)) return 'grip';
    return undefined;
  }

  /**
   * A body light enough to fly: out of the water it rises to the height its lightness sets and
   * is carried by the wind. Returns true if it is up in the air. Called after weight is applied.
   */
  drift(b: Being, ph: Phenotype, wet: number, dt: number): boolean {
    if (!floats(ph)) return false;
    // whatever of it is out of the water is held up by its gas
    b.vy += GRAVITY * (1 - wet) * dt;
    if (wet > 0.5) return false;
    const surface = Math.max(SEA_LEVEL, groundAt(b.x, b.z));
    const air = airAt(b.x, Math.max(b.y, SEA_LEVEL), b.z, this.tick * TICK_SECONDS);
    const carry = organRules.airCarry;
    // it settles toward its height, rising and sinking with the air; and goes where the wind goes
    const want = Math.max(-3, Math.min(3, (settleHeight(ph, surface) - b.y) * 0.8)) + air[1] * carry;
    const k = Math.min(1, 2 * dt), h = Math.min(1, 1.2 * dt);
    b.vy += (want - b.vy) * k;
    b.vx += (air[0] * carry - b.vx) * h;
    b.vz += (air[2] * carry - b.vz) * h;
    const up = b.y - ph.radius > surface + 0.05;
    if (up) {
      this.flying.push({ x: b.x, z: b.z, id: b.id });
      if (this.once('first-flight')) this.say('organ', `For the first time a being has left the water for the air: #${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}), buoyed by a bladder of gas, drifts on the wind.`, b.id);
    }
    return up;
  }

  /** A rooted body draws from the ground: from the wet land (the rain's pool) or a living vent's minerals (the sea's). Returns the energy drawn. */
  drink(
    b: Being, ph: Phenotype, isAshore: boolean, roots: number, vents: readonly Vent[], blooms: readonly Bloom[],
    thirst: { sea: number[]; land: number[] }, share: { sea: number[]; land: number[] }, dt: number,
  ): number {
    const q = isAshore ? moisture(b.y - ph.radius - SEA_LEVEL, bloomAt(b.x, b.z, blooms as Bloom[], true)) : ventMinerals(b.x, b.z, vents);
    if (q <= 0.02) return 0;
    // neighbours' roots take from the same ground
    const want = (organRules.rootGain * ph.root * q) / (1 + roots);
    const band = bandOf(q / 1.1);
    (isAshore ? thirst.land : thirst.sea)[band] += want;
    return want * (isAshore ? share.land : share.sea)[band] * dt;
  }

  /** Energy a second its organs burn as they act: a lantern shining in the dark, a grip holding a nutrient. */
  running(b: Being, ph: Phenotype, light: number): number {
    let e = 0;
    if (organRules.lantern && ph.lantern > 0) e += organRules.burn * Math.min(1, ph.lantern * 4) * (1 - Math.min(1, light));
    if (this.mem.held.has(b.id)) e += organRules.carryCost;
    return e;
  }

  /** A gripping being that is nearly full takes a nutrient it touches into its grip instead of eating it. Returns true if it did. */
  carry(b: Being, ph: Phenotype, energy: number): boolean {
    if (!organRules.grip || !(ph.grip > 0) || this.mem.held.has(b.id) || b.energy + energy < ph.capacity * 0.9) return false;
    this.mem.held.set(b.id, energy);
    this.mem.tally.carried++;
    if (this.once('first-carry')) this.say('organ', `For the first time a being picked something up and kept it: #${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}) holds a nutrient in its grip instead of eating it.`, b.id);
    return true;
  }

  /** What it holds goes to hungry kin it touches (or to one that once fed it: see voices.ts), or it eats it itself when hungry. */
  tend(b: Being, ph: Phenotype, others: readonly SeenBeing[]) {
    const mem = this.mem, held = mem.held.get(b.id);
    if (held === undefined) return;
    for (const o of others) {
      if (!o.kin || o.dist > ph.radius + o.radius + 0.4) continue;
      const them = this.world.beings.get(o.id), body = this.bodies.get(o.id);
      if (!them || !body || them.energy >= GIVE_BELOW * body.pheno.capacity) continue;
      them.energy = Math.min(body.pheno.capacity, them.energy + held);
      mem.held.delete(b.id);
      mem.tally.given++;
      // (one it knows fed it, of another colour, is fed back: a debt repaid)
      this.onGive?.(b, them, o.known === 'fed' && hueDistance(this.bodies.get(b.id)!.genome.hue, body.genome.hue) >= KIN_DISTANCE);
      if (this.once('first-gift')) this.say('organ', `#${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}) carried food to hungry kin and gave it to #${o.id}: the first meal brought to another.`, b.id);
      return;
    }
    if (b.energy < EAT_HELD * ph.capacity) {
      b.energy += held;
      mem.held.delete(b.id);
      mem.tally.eatenLater++;
    }
  }

  /** What it was holding when it died (it falls with the body). */
  release(id: number): number {
    const held = this.mem.held.get(id) ?? 0;
    this.mem.held.delete(id);
    this.mem.hunger.delete(id);
    this.mem.answering.delete(id);
    return held;
  }

  /** A being with a voice calls when it has found plenty, and in alarm when a hunter is close. Each call costs energy. */
  call(b: Being, g: Genome, ph: Phenotype, p: Percept, ate: boolean) {
    if (!organRules.voice || !(ph.voice > 0)) return;
    let kind: Cry['kind'] | undefined;
    // (an alarm can be raised once a second, a call of plenty every three: worked out from the tick, so nothing is stored)
    // (and at one it knows ate its kin, from further off: see voices.ts)
    if ((this.tick + b.id) % 10 === 0 && p.beings.some((o) => (o.canEatMe && !o.kin && o.dist < ALARM_RANGE) || (o.known === 'bit' && o.dist < ALARM_RANGE * 2))) kind = 'alarm';
    else if (ate && (this.tick + b.id) % 30 === 0 && b.energy > 0.6 * ph.capacity) kind = 'food';
    if (!kind) return;
    b.energy -= organRules.callCost * (0.5 + ph.voice);
    const c: Cry = { kind, strength: ph.voice, hue: g.hue, phrase: g.song?.phrase, x: b.x, y: b.y, z: b.z, range: callRangeOf(ph.voice), caller: b.id, made: this.tick, until: this.tick + organRules.callTicks };
    this.mem.calls.push(c);
    if (kind === 'food') this.mem.tally.foodCalls++;
    else this.mem.tally.alarms++;
    const who = `#${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0})`;
    if (kind === 'food' && this.once('first-call')) this.say('organ', `For the first time a being called out: ${who} found plenty and said so, for any of its kin with ears to hear.`, b.id);
    if (kind === 'alarm' && this.once('first-alarm')) this.say('organ', `${who} cried out in alarm at a hunter: the first warning given.`, b.id);
  }

  /** Has this being reached a call of plenty it set out for? */
  arrive(b: Being) {
    const a = this.mem.answering.get(b.id);
    if (!a) return;
    if (a.until < this.tick) { this.mem.answering.delete(b.id); return; }
    const dx = b.x - a.x, dz = b.z - a.z;
    if (dx * dx + dz * dz > ANSWERED * ANSWERED) return;
    this.mem.answering.delete(b.id);
    this.onArrive?.(b, a);
    if (a.kind !== 'food') return;
    this.mem.tally.answered++;
    if (this.once('first-call-answered')) this.say('organ', `A call was answered: #${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}) heard its kin call out over plenty and came.`, b.id);
  }

  /** Once a tick, after every being has had its turn: what the organs have come to, for the chronicle. */
  finish() {
    if (this.tick % 100 !== 0) return;
    const patches = (list: { x: number; z: number }[]) => {
      const n = new Map<number, number>();
      let most = 0;
      for (const it of list) {
        const k = (Math.floor(it.x / COARSE) + 512) * 1024 + (Math.floor(it.z / COARSE) + 512);
        const c = (n.get(k) ?? 0) + 1;
        n.set(k, c);
        most = Math.max(most, c);
      }
      return most;
    };
    if (this.rooted.length >= GROVE && patches(this.rooted) >= GROVE && this.once('first-grove')) {
      const one = this.rooted[0];
      this.say('organ', `A grove: ${patches(this.rooted)} rooted beings stand together in one patch of ${groundAt(one.x, one.z) >= SEA_LEVEL ? 'ground' : 'sea floor'}.`, one.id);
    }
    const plant = this.rooted.find((r) => r.photo > 0 && r.canopy >= 1.5);
    if (plant && this.once('first-plant')) {
      this.say('organ', `Something like a plant: #${plant.id} (generation ${this.world.lineage.get(plant.id)?.generation ?? 0}) is rooted, lives on light, and holds its light organs up on a stalk ${plant.canopy.toFixed(1)} units tall.`, plant.id);
    }
    if (this.flying.length >= FLOCK && patches(this.flying) >= FLOCK && this.once('first-air-flock')) {
      this.say('organ', `A flock in the air: ${patches(this.flying)} beings drift together on the wind.`, this.flying[0].id);
    }
  }

  /** A lantern shining where it is dark, the first time. */
  lit(b: Being, ph: Phenotype, light: number) {
    if (ph.lantern > 0 && light < 0.2 && organRules.lantern && this.once('first-lantern-lit')) {
      this.say('organ', `A light in the dark: #${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}) shines with a lantern of its own ${b.y < SEA_LEVEL - 8 ? 'in the deep' : 'in the night'}.`, b.id);
    }
  }

  /** How far a rooted parent casts its young, compared with a loose one. */
  scatter(parent: Being): number {
    return this.rootedIds.has(parent.id) ? organRules.rootScatter : 1;
  }

  /** How many beings took root this tick, and how many are up in the air. */
  get counts() { return { rooted: this.rooted.length, aloft: this.flying.length }; }
}
