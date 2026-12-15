/**
 * The petri dish. Pure TypeScript with no SpacetimeDB or browser imports, so
 * the exact same rules run in the SpacetimeDB module (authoritative) and in the
 * browser's offline mode.
 *
 * Pressures that drive evolution:
 *  - energy: every part costs upkeep; moving costs more.
 *  - two food sources: nutrients welling up from vents on the floor, and light
 *    that is strongest at the surface (only beings with `photo` organs use it).
 *  - predation: a big enough mouth can eat a smaller, unarmoured non-relative.
 *  - limits: lifespan, a population cap and a genome size cap.
 */
import { DeciderRouter, type Intent, type Percept, type SeenBeing, type SeenFood } from './decide';
import {
  express, hueDistance, KIN_DISTANCE, mutate, ORGAN_ROLES, primordialGenome,
  type Genome, type Phenotype, type Role,
} from './genome';
import { chance, gauss, type Rng, uniform } from './rng';

export const DISH_RADIUS = 36;
export const DISH_HEIGHT = 14;
export const TICK_SECONDS = 0.1;
export const MAX_BEINGS = 320;
export const MIN_BEINGS = 6;
export const MAX_FOOD = 450;
export const FOOD_PER_SECOND = 24;
export const FOOD_ENERGY = 5;
export const VENT_COUNT = 3;

export interface Being {
  id: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  energy: number;
  age: number;
}

/** Immutable per being: who it is and where it came from. */
export interface Lineage {
  beingId: number;
  parentId: number; // 0 = spontaneously generated
  generation: number;
  born: number; // tick
  genome: Genome;
}

export interface Food {
  id: number;
  x: number; y: number; z: number;
  energy: number;
}

export interface Meta {
  tick: number;
  nextId: number;
  ventPhase: number;
  milestones: string[]; // keys of chronicle milestones already reported
  maxGeneration: number;
  maxParts: number;
}

export interface World {
  meta: Meta;
  beings: Map<number, Being>;
  lineage: Map<number, Lineage>;
  food: Map<number, Food>;
}

export interface ChronicleEntry {
  tick: number;
  kind: 'genesis' | 'organ' | 'complexity' | 'generation' | 'predation' | 'extinction' | 'boom';
  text: string;
  beingId: number;
}

export interface ExternalIntent extends Intent {
  expiresTick: number;
}

export interface StepDelta {
  born: number[];
  died: number[];
  foodAdded: number[];
  foodRemoved: number[];
  chronicle: ChronicleEntry[];
}

// ------------------------------------------------------------ phenotype cache

const phenoCache = new WeakMap<Genome, Phenotype>();
export function phenotype(g: Genome): Phenotype {
  let p = phenoCache.get(g);
  if (!p) {
    p = express(g);
    phenoCache.set(g, p);
  }
  return p;
}

// ------------------------------------------------------------ environment

export function ventPositions(phase: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < VENT_COUNT; i++) {
    const a = phase * (i % 2 ? -1 : 1) + (i * 2 * Math.PI) / VENT_COUNT;
    const r = DISH_RADIUS * (0.35 + 0.2 * i / VENT_COUNT);
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

/** Light: strongest at the surface, near zero at the floor. */
export const lightAt = (y: number) => Math.pow(Math.max(0, y) / DISH_HEIGHT, 1.5);

// ------------------------------------------------------------ creation

export function createWorld(rng: Rng, seedBeings = 24, seedFood = 220): World {
  const world: World = {
    meta: { tick: 0, nextId: 1, ventPhase: rng() * Math.PI * 2, milestones: [], maxGeneration: 0, maxParts: 2 },
    beings: new Map(),
    lineage: new Map(),
    food: new Map(),
  };
  for (let i = 0; i < seedFood; i++) spawnFood(world, rng);
  for (let i = 0; i < seedBeings; i++) spawnPrimordial(world, rng);
  return world;
}

function spawnPrimordial(world: World, rng: Rng): number {
  const id = world.meta.nextId++;
  const a = rng() * Math.PI * 2;
  const r = Math.sqrt(rng()) * DISH_RADIUS * 0.8;
  world.beings.set(id, {
    id, x: Math.cos(a) * r, y: uniform(rng, 1, DISH_HEIGHT - 1), z: Math.sin(a) * r,
    vx: 0, vy: 0, vz: 0, energy: 18, age: 0,
  });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: world.meta.tick, genome: primordialGenome(rng) });
  return id;
}

function spawnFood(world: World, rng: Rng, at?: [number, number, number], energy = FOOD_ENERGY): number | undefined {
  if (world.food.size >= MAX_FOOD) return undefined;
  let x: number, y: number, z: number;
  if (at) {
    [x, y, z] = at;
  } else {
    const vents = ventPositions(world.meta.ventPhase);
    const [vx, vz] = vents[Math.floor(rng() * vents.length)];
    x = vx + gauss(rng) * 5;
    z = vz + gauss(rng) * 5;
    y = uniform(rng, 0.3, 3);
  }
  const r = Math.hypot(x, z);
  if (r > DISH_RADIUS - 0.5) {
    x *= (DISH_RADIUS - 0.5) / r;
    z *= (DISH_RADIUS - 0.5) / r;
  }
  const id = world.meta.nextId++;
  world.food.set(id, { id, x, y: Math.min(Math.max(y, 0.2), DISH_HEIGHT - 0.2), z, energy });
  return id;
}

// ------------------------------------------------------------ spatial grid

const CELL = 6;
class Grid<T extends { x: number; z: number }> {
  private cells = new Map<number, T[]>();
  private key(cx: number, cz: number) { return (cx + 512) * 1024 + (cz + 512); }
  add(item: T) {
    const k = this.key(Math.floor(item.x / CELL), Math.floor(item.z / CELL));
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = []));
    c.push(item);
  }
  near(x: number, z: number, r: number, out: T[] = []): T[] {
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const c = this.cells.get(this.key(cx, cz));
      if (c) for (const it of c) out.push(it);
    }
    return out;
  }
}

// ------------------------------------------------------------ predation rules

const attackPower = (p: Phenotype) => p.bite * 4;
const defence = (p: Phenotype) => p.mass * (1 + 3 * p.armor);
export const canEat = (a: Phenotype, b: Phenotype) => a.bite > 0 && attackPower(a) >= defence(b) && a.mass >= b.mass * 0.5;

// ------------------------------------------------------------ the tick

const router = new DeciderRouter();

export function step(
  world: World,
  rng: Rng,
  externalIntents?: Map<number, ExternalIntent>,
  dt = TICK_SECONDS,
): StepDelta {
  const m = world.meta;
  m.tick += 1;
  m.ventPhase += dt * 0.015;
  const delta: StepDelta = { born: [], died: [], foodAdded: [], foodRemoved: [], chronicle: [] };
  const say = (kind: ChronicleEntry['kind'], text: string, beingId = 0) =>
    delta.chronicle.push({ tick: m.tick, kind, text, beingId });
  const once = (key: string) => {
    if (m.milestones.includes(key)) return false;
    m.milestones.push(key);
    return true;
  };

  // 1. Nutrients well up from the vents.
  let toSpawn = FOOD_PER_SECOND * dt;
  while (toSpawn > 0) {
    if (toSpawn >= 1 || chance(rng, toSpawn)) {
      const id = spawnFood(world, rng);
      if (id !== undefined) delta.foodAdded.push(id);
    }
    toSpawn -= 1;
  }

  // 2. Index the world.
  const foodGrid = new Grid<Food>();
  for (const f of world.food.values()) foodGrid.add(f);
  const beingGrid = new Grid<Being>();
  for (const b of world.beings.values()) beingGrid.add(b);

  const dead = new Set<number>();
  const eaten = new Set<number>();
  const births: { parent: Being; lineage: Lineage }[] = [];

  const kill = (b: Being, pheno: Phenotype) => {
    if (dead.has(b.id)) return;
    dead.add(b.id);
    const pieces = Math.min(3, Math.max(1, Math.round(pheno.mass)));
    for (let i = 0; i < pieces; i++) {
      const id = spawnFood(world, rng, [b.x + gauss(rng) * 0.5, b.y, b.z + gauss(rng) * 0.5], Math.max(2, (pheno.mass * 4) / pieces));
      if (id !== undefined) delta.foodAdded.push(id);
    }
  };

  // 3. Every being senses, decides, moves, eats.
  for (const b of world.beings.values()) {
    if (dead.has(b.id)) continue;
    const lin = world.lineage.get(b.id)!;
    const g = lin.genome;
    const ph = phenotype(g);

    // --- perceive
    const foods: SeenFood[] = [];
    for (const f of foodGrid.near(b.x, b.z, ph.sight)) {
      if (eaten.has(f.id)) continue;
      const o: [number, number, number] = [f.x - b.x, f.y - b.y, f.z - b.z];
      const d = Math.hypot(o[0], o[1], o[2]);
      if (d <= ph.sight) foods.push({ id: f.id, offset: o, dist: d, energy: f.energy });
    }
    foods.sort((a, c) => a.dist - c.dist);
    const others: SeenBeing[] = [];
    for (const o of beingGrid.near(b.x, b.z, ph.sight)) {
      if (o.id === b.id || dead.has(o.id)) continue;
      const off: [number, number, number] = [o.x - b.x, o.y - b.y, o.z - b.z];
      const d = Math.hypot(off[0], off[1], off[2]);
      if (d > ph.sight) continue;
      const og = world.lineage.get(o.id)!.genome;
      const op = phenotype(og);
      others.push({
        id: o.id, offset: off, dist: d,
        kin: hueDistance(g.hue, og.hue) < KIN_DISTANCE,
        canEatIt: canEat(ph, op), canEatMe: canEat(op, ph),
      });
    }
    others.sort((a, c) => a.dist - c.dist);

    const percept: Percept = {
      tick: m.tick,
      self: { id: b.id, energy: b.energy, capacity: ph.capacity, age: b.age, lifespan: g.lifespan, depth: b.y / DISH_HEIGHT, light: lightAt(b.y) },
      food: foods.slice(0, 5),
      beings: others.slice(0, 6),
    };

    // --- decide (external intent from a higher tier wins while fresh)
    const ext = externalIntents?.get(b.id);
    const intent: Intent = ext && ext.expiresTick >= m.tick ? ext : router.forTier(g.cognition.tier).decide(percept, g, rng);

    // --- move
    const effort = Math.min(1, Math.hypot(intent.thrust[0], intent.thrust[1], intent.thrust[2]));
    const accel = (ph.thrust / ph.mass) * 4;
    b.vx += intent.thrust[0] * accel * dt;
    b.vy += intent.thrust[1] * accel * dt;
    b.vz += intent.thrust[2] * accel * dt;
    const drag = Math.exp(-1.6 * dt);
    b.vx *= drag; b.vy *= drag; b.vz *= drag;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    const rr = Math.hypot(b.x, b.z), lim = DISH_RADIUS - ph.radius;
    if (rr > lim) {
      const nx = b.x / rr, nz = b.z / rr;
      b.x = nx * lim; b.z = nz * lim;
      const vn = b.vx * nx + b.vz * nz;
      if (vn > 0) { b.vx -= 1.5 * vn * nx; b.vz -= 1.5 * vn * nz; }
    }
    if (b.y < ph.radius) { b.y = ph.radius; b.vy = Math.abs(b.vy) * 0.5; }
    if (b.y > DISH_HEIGHT - ph.radius) { b.y = DISH_HEIGHT - ph.radius; b.vy = -Math.abs(b.vy) * 0.5; }

    // --- metabolism
    b.energy -= (ph.upkeep + effort * ph.thrust * 0.12) * dt;
    b.energy += ph.photo * lightAt(b.y) * 1.6 * dt;

    // --- eat nutrients
    for (const f of foods) {
      if (f.dist > ph.radius + 0.4 || eaten.has(f.id)) continue;
      eaten.add(f.id);
      b.energy += f.energy;
    }

    // --- eat each other
    for (const o of others) {
      if (!o.canEatIt || o.kin || o.dist > ph.radius + 0.6 || dead.has(o.id)) continue;
      const prey = world.beings.get(o.id)!;
      const preyPh = phenotype(world.lineage.get(o.id)!.genome);
      dead.add(prey.id);
      b.energy += prey.energy * 0.8 + preyPh.mass * 3;
      if (once('first-predation')) say('predation', `For the first time, one being ate another: #${b.id} (generation ${lin.generation}) consumed #${prey.id}.`, b.id);
    }
    b.energy = Math.min(b.energy, ph.capacity);

    // --- age and death
    b.age += 1;
    if (b.energy <= 0 || b.age > g.lifespan) {
      kill(b, ph);
      continue;
    }

    // --- divide
    if (intent.reproduce && b.age > 40 && world.beings.size + births.length < MAX_BEINGS && b.energy >= 0.3 * ph.capacity) {
      const childGenome = mutate(g, rng);
      b.energy *= 0.45; // the parent keeps 45%, the child gets 45%, 10% is lost to the division
      births.push({ parent: b, lineage: { beingId: 0, parentId: b.id, generation: lin.generation + 1, born: m.tick, genome: childGenome } });
    }
  }

  // 4. Apply deaths, eaten food and births.
  for (const id of eaten) {
    world.food.delete(id);
    delta.foodRemoved.push(id);
  }
  for (const id of dead) {
    world.beings.delete(id);
    world.lineage.delete(id);
    delta.died.push(id);
  }
  for (const { parent, lineage } of births) {
    const id = m.nextId++;
    lineage.beingId = id;
    world.beings.set(id, {
      id,
      x: parent.x + gauss(rng) * 0.6, y: parent.y + gauss(rng) * 0.3, z: parent.z + gauss(rng) * 0.6,
      vx: -parent.vx, vy: -parent.vy, vz: -parent.vz,
      energy: parent.energy, age: 0,
    });
    world.lineage.set(id, lineage);
    delta.born.push(id);
    noticeMilestones(world, lineage, say, once);
  }
  // Food that appeared and was eaten within this same tick never existed outside it.
  if (delta.foodRemoved.length && delta.foodAdded.length) {
    const added = new Set(delta.foodAdded);
    const transient = new Set(delta.foodRemoved.filter((id) => added.has(id)));
    delta.foodAdded = delta.foodAdded.filter((id) => !transient.has(id));
    delta.foodRemoved = delta.foodRemoved.filter((id) => !transient.has(id));
  }

  // 5. Life finds a way: if the dish is nearly empty, new cells arise spontaneously.
  if (world.beings.size < MIN_BEINGS) {
    const fresh = MIN_BEINGS * 2 - world.beings.size;
    for (let i = 0; i < fresh; i++) delta.born.push(spawnPrimordial(world, rng));
    say('extinction', `Life nearly vanished. ${fresh} new cells arose spontaneously from the medium.`);
  }
  if (world.beings.size >= MAX_BEINGS && once(`boom-${Math.floor(m.tick / 6000)}`)) {
    say('boom', `The dish is full: ${world.beings.size} beings are competing for space.`);
  }
  return delta;
}

const GENERATION_MARKS = [5, 10, 25, 50, 100, 200, 400, 800, 1600];
const ROLE_NAMES: Record<Role, string> = {
  core: 'core', flagellum: 'tail', mouth: 'mouth', eye: 'eye', photo: 'light-harvesting organ', armor: 'armour plate', store: 'energy store',
};

const article = (w: string) => (/^[aeiou]/.test(w) ? `an ${w}` : `a ${w}`);

function noticeMilestones(
  world: World,
  lin: Lineage,
  say: (k: ChronicleEntry['kind'], t: string, id?: number) => void,
  once: (k: string) => boolean,
) {
  const m = world.meta;
  const ph = phenotype(lin.genome);
  if (lin.generation > m.maxGeneration) {
    m.maxGeneration = lin.generation;
    if (GENERATION_MARKS.includes(lin.generation) && once(`gen-${lin.generation}`)) {
      say('generation', `Generation ${lin.generation} was born (#${lin.beingId}).`, lin.beingId);
    }
  }
  for (const role of ORGAN_ROLES) {
    if (role === 'flagellum' || ph.roles[role] === 0) continue;
    if (once(`organ-${role}`)) say('organ', `A new organ appeared: #${lin.beingId} (generation ${lin.generation}) is the first with ${article(ROLE_NAMES[role])}.`, lin.beingId);
  }
  if (ph.parts > m.maxParts) {
    m.maxParts = ph.parts;
    if (ph.parts >= 4) say('complexity', `New record for body complexity: #${lin.beingId} has ${ph.parts} parts.`, lin.beingId);
  }
}

// ------------------------------------------------------------ stats

export interface Census {
  population: number;
  food: number;
  meanParts: number;
  maxGeneration: number;
  species: number;
  predators: number;
  producers: number;
}

export function census(world: World): Census {
  let parts = 0, predators = 0, producers = 0, maxGen = 0;
  const buckets = new Map<number, number>();
  for (const lin of world.lineage.values()) {
    const ph = phenotype(lin.genome);
    parts += ph.parts;
    if (ph.bite > 0) predators++;
    if (ph.photo > 0) producers++;
    maxGen = Math.max(maxGen, lin.generation);
    const k = Math.floor(lin.genome.hue / KIN_DISTANCE);
    buckets.set(k, (buckets.get(k) ?? 0) + 1);
  }
  const n = world.lineage.size;
  return {
    population: n,
    food: world.food.size,
    meanParts: n ? parts / n : 0,
    maxGeneration: maxGen,
    species: [...buckets.values()].filter((c) => c >= 3).length,
    predators,
    producers,
  };
}
