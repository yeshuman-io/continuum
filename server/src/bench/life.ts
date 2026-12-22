/**
 * Reasons to swim (docs/world/MOVING.md): short lives in which a body has to pay for itself. It finds food, spends
 * energy on staying alive and on its muscles, and in some waters is hunted. Its reflexes choose where to go; the
 * stroke it learned has to get it there. What its senses, armour and flesh are worth comes from the world's own rules.
 */
import { express, type Genome } from '../sim/genome';
import { mulberry32 } from '../sim/rng';
import { DT, swim, type Body, type Run } from './swim';

export type Life = 'speed' | 'grazing' | 'sparse' | 'hunted';
export const LIVES: { id: Life; name: string; about: string }[] = [
  { id: 'speed', name: 'Speed alone', about: 'Swim where it is asked to, fast for the effort.' },
  { id: 'grazing', name: 'Plenty of food', about: 'Many small morsels close together.' },
  { id: 'sparse', name: 'Food far apart', about: 'A few large morsels, a long way from each other.' },
  { id: 'hunted', name: 'Food and a hunter', about: 'Plenty of food, and something that comes for it.' },
];
/** How long a life is, in seconds, and what everybody starts it with. */
export const LIFETIME = 14;
export const START_ENERGY = 10;
/** Energy a unit of muscle work costs. */
const WORK_COST = 0.015;
/** The hunter: how fast it comes, how sharply it turns (radians a second), how long it can keep it up and how long it rests, and what a bite takes. */
export const HUNTER = { speed: 1.8, turn: 1.2, sprint: 4, rest: 3, bite: 5, from: 8, arrives: 2, size: 0.5 };
/** A being runs from a hunter it notices nearer than this. */
const WARY = 6;

/** What a body brings to its life besides its muscles, by the world's rules. */
export interface Traits { sight: number; notice: number; reach: number; upkeep: number; capacity: number; guard: number }
export function traitsOf(g: Genome): Traits {
  const ph = express(g);
  return { sight: ph.sight, notice: Math.max(ph.sight, ph.hearing), reach: ph.radius + 0.4, upkeep: ph.upkeep, capacity: ph.capacity, guard: Math.min(0.85, ph.armor * 1.5) };
}

/** A stroke in these waters ends with two habits: how hard it swims with nothing in sight, and toward food. (From a hunter it always gives all it has.) */
export const HABITS = 2;
export const NEW_HABITS = [1, 1];
const drive = (h: number) => 0.5 + 0.5 * Math.tanh(h);

export interface Course { food: { x: number; z: number; energy: number }[]; from: number; wander: number }
export function course(life: Life, seed: number): Course {
  const rng = mulberry32(seed * 7919 + 17), food: Course['food'] = [];
  const far = life === 'sparse', n = far ? 10 : 40, energy = far ? 14 : 4, out = far ? 18 : 15, apart = far ? 6 : 1.5;
  for (let t = 0; t < 2000 && food.length < n; t++) {
    const a = rng() * Math.PI * 2, d = 3 + (out - 3) * Math.sqrt(rng()), x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (food.every((f) => Math.hypot(f.x - x, f.z - z) >= apart)) food.push({ x, z, energy });
  }
  return { food, from: rng() * Math.PI * 2, wander: rng() * Math.PI * 2 };
}

/** A life moment by moment, for drawing it. */
export interface Diary { energy: number[]; eaten: number[]; hunter: { x: number; z: number; yaw: number; sprinting: boolean }[] }
export interface Lived { score: number; ate: number; bites: number; energy: number; seconds: number; run: Run }

/** Live one course through. Food and hunters are met on the flat: how deep it swims does not matter here. */
export function live(b: Body, stroke: readonly number[], k: Traits, life: Life, c: Course, diary?: Diary): Lived {
  const search = drive(stroke[stroke.length - 2]), forage = drive(stroke[stroke.length - 1]);
  const left = c.food.map(() => true);
  let energy = START_ENERGY, paid = 0, ate = 0, bites = 0, t = 0, near = 1;
  let hx = Math.sin(c.from) * HUNTER.from, hz = Math.cos(c.from) * HUNTER.from, hyaw = c.from + Math.PI, wind = HUNTER.sprint, resting = 0, sore = 0;
  const first = Math.min(...c.food.map((f) => Math.hypot(f.x, f.z)));
  const run = swim(b, stroke, LIFETIME, 0, !!diary, (now, at, R, work, wish) => {
    t = now;
    energy = Math.min(k.capacity, energy - k.upkeep * DT - WORK_COST * (work - paid));
    paid = work;
    // --- the nearest food it can see; what it touches it eats
    let best = -1, dist = Infinity, any = Infinity;
    for (let i = 0; i < left.length; i++) {
      if (!left[i]) continue;
      const d = Math.hypot(c.food[i].x - at[0], c.food[i].z - at[2]);
      if (d <= k.reach) { left[i] = false; ate++; energy = Math.min(k.capacity, energy + c.food[i].energy); if (diary) diary.eaten[i] = now; continue; }
      if (d < any) any = d;
      if (d < dist && d <= k.sight) { dist = d; best = i; }
    }
    if (!ate) near = Math.min(near, any / first);
    // --- the hunter
    let fled = false;
    if (life === 'hunted' && now >= HUNTER.arrives) {
      const dx = at[0] - hx, dz = at[2] - hz, d = Math.hypot(dx, dz);
      if (resting > 0) { resting -= DT; if (resting <= 0) wind = HUNTER.sprint; }
      else {
        let off = Math.atan2(dx, dz) - hyaw;
        off = Math.atan2(Math.sin(off), Math.cos(off));
        hyaw += Math.max(-HUNTER.turn * DT, Math.min(HUNTER.turn * DT, off));
        hx += Math.sin(hyaw) * HUNTER.speed * DT; hz += Math.cos(hyaw) * HUNTER.speed * DT;
        if ((wind -= DT) <= 0) resting = HUNTER.rest;
      }
      sore -= DT;
      if (d < k.reach - 0.4 + HUNTER.size && sore <= 0) { energy -= HUNTER.bite * (1 - k.guard); bites++; sore = 1; }
      if (d < Math.min(WARY, k.notice) && d > 1e-6) { wish.x = dx / d; wish.z = dz / d; wish.drive = 1; fled = true; }
    }
    if (!fled) {
      if (best >= 0) { wish.x = (c.food[best].x - at[0]) / dist; wish.z = (c.food[best].z - at[2]) / dist; wish.drive = forage; }
      // with nothing in sight it holds a course that bends slowly
      else { const a = c.wander + 0.8 * Math.sin(now * 0.4 + c.wander); wish.x = Math.sin(a); wish.z = Math.cos(a); wish.drive = search; }
    }
    if (diary) { diary.energy.push(energy); diary.hunter.push({ x: hx, z: hz, yaw: hyaw, sprinting: resting <= 0 && now >= HUNTER.arrives }); }
    if (energy <= 0) wish.stop = true;
  });
  const dead = energy <= 0, seconds = dead ? t : LIFETIME;
  // what it made of its life, a second; dying early is worse than ending poor; and a little for getting nearer to a
  // first meal, or nobody that has yet to eat could tell a better stroke from a worse
  const score = (Math.max(0, energy) - START_ENERGY) / LIFETIME - (dead ? 1 - t / LIFETIME : 0) + 0.3 * (ate ? 1 : 1 - near);
  return { score, ate, bites, energy: Math.max(0, energy), seconds, run };
}
