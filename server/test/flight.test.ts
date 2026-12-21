/**
 * Flight: the wing a body's flat parts make, and the rules in the air, each in a small scene.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  AIR_DRAG, airAt, createWorld, express, FlightTick, glideSpeed, GRAVITY, groundAt, heft, inFlight, loading, mulberry32, phenotype, primordialGenome,
  resetFlightRules, sanitize, SEA_LEVEL, setFlightRules, stallSpeed, step, TICK_SECONDS, thermalsNear, thermalStrength, winged, wingStep, wingUpkeep,
  type BodyNode, type Genome, type Phenotype, type Role, type World,
} from '../src/sim/index';

afterEach(() => resetFlightRules());

/** A first cell with these parts on its core, no urges to go anywhere, and a long life. */
function body(kids: BodyNode[], behaviour: Partial<Genome['behaviour']> = {}): Genome {
  const g = primordialGenome(mulberry32(9));
  g.hue = 0.3;
  g.body = { op: 'part', shape: 'sphere', role: 'core', size: 0.9, dir: [0, 0, 0], kids };
  Object.assign(g.behaviour, { adhesion: 0, wander: 0, climb: 0, ashore: 0, roam: 0, seek: 0, flock: 0, hunt: 0, flee: 0, build: 0, mate: 0 }, behaviour);
  g.lifespan = 6000;
  delete g.recipe;
  return sanitize(g);
}
/** A pair of plates held up and out, their faces to the sky: wings. */
const UP_AND_OUT: [number, number, number] = [0.45, 0.89, 0];
const pair = (size = 1, role: Role = 'photo', shape: 'disc' | 'blade' | 'sphere' = 'disc', dir = UP_AND_OUT): BodyNode => ({ op: 'mirror', of: { op: 'part', shape, role, size, dir } });
const lone = (size = 1, role: Role = 'photo', shape: 'disc' | 'sphere' = 'disc'): BodyNode => ({ op: 'part', shape, role, size, dir: UP_AND_OUT });
const tail: BodyNode = { op: 'part', shape: 'cone', role: 'flagellum', size: 0.6, dir: [0, 0, -1] };
const float = (size: number): BodyNode => ({ op: 'part', shape: 'sphere', role: 'float', size, dir: [0, 1, 0] });
const mouth = (size: number): BodyNode => ({ op: 'part', shape: 'sphere', role: 'mouth', size, dir: [0, 0, 1] });

const WINGED = () => body([pair(1), tail]);
const BARE = () => body([{ op: 'mirror', of: { op: 'part', shape: 'sphere', role: 'store', size: 1, dir: [1, 0, 0] } }, tail]);

/**
 * Fly a body on its own from a height in steady air, as the world does: on its wings if it has them,
 * otherwise falling under its weight and the air's drag. Returns how far it went before it came down
 * (or after `ticks`), how high it ended, and what it was doing tick by tick.
 */
function flyAlone(ph: Phenotype, v: [number, number, number], height: number, air: [number, number, number] = [0, 0, 0], ticks = 600, want: [number, number, number] = [0, 0, 0]) {
  const b = { vx: v[0], vy: v[1], vz: v[2] };
  const out = { cost: 0, roll: 0 };
  let x = 0, y = height, spent = 0;
  const states: string[] = [];
  for (let t = 0; t < ticks && y > 0; t++) {
    const st = winged(ph) ? wingStep(b, ph, want, air, false, TICK_SECONDS, out) : undefined;
    if (!st) {
      b.vy -= GRAVITY * TICK_SECONDS;
      const k = Math.exp(-AIR_DRAG * TICK_SECONDS);
      b.vx = air[0] + (b.vx - air[0]) * k; b.vy = air[1] + (b.vy - air[1]) * k;
    }
    states.push(st ?? 'fall');
    spent += out.cost * TICK_SECONDS;
    x += b.vx * TICK_SECONDS; y += b.vy * TICK_SECONDS;
  }
  return { x, y, states, spent, b };
}

function empty(): { world: World; rng: () => number } {
  const rng = mulberry32(3);
  return { world: createWorld(rng, 0, 0), rng };
}
function put(world: World, g: Genome, x: number, y: number, z: number, v: [number, number, number] = [0, 0, 0], energy = 30): number {
  const id = world.meta.nextId++;
  world.beings.set(id, { id, x, y, z, vx: v[0], vy: v[1], vz: v[2], energy, age: 2000 });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 1, born: 0, genome: g });
  return id;
}
/** Somewhere over open water, well away from land. */
function openSea(): [number, number] {
  for (let r = 0; r < 100; r += 2) if (groundAt(r, 0) < SEA_LEVEL - 6 && groundAt(r + 60, 0) < SEA_LEVEL - 2) return [r, 0];
  throw new Error('no open sea');
}
/** Flat dry ground. */
function flatLand(): [number, number] {
  for (let a = 0; a < Math.PI * 2; a += 0.2) {
    for (let r = 40; r < 140; r += 1) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r, g = groundAt(x, z);
      if (g > SEA_LEVEL + 1.5 && Math.abs(groundAt(x + 1, z) - g) < 0.05 && Math.abs(groundAt(x, z + 1) - g) < 0.05) return [x, z];
    }
  }
  throw new Error('no flat land');
}

describe('the wing', () => {
  it('comes from flat plates with their faces to the sky; a pair counts double a lone part; fins, tails and plates on edge are not wings', () => {
    const none = express(BARE());
    expect(none.wing).toBe(0);
    expect(winged(none)).toBe(false);
    const two = express(body([pair(1)])), one = express(body([lone(1)]));
    expect(two.wing).toBeGreaterThan(1.5);
    expect(two.wing).toBeGreaterThanOrEqual(4 * one.wing); // twice the parts, each counted double (and a lone part makes a body lopsided too)
    const pads = express(body([pair(1, 'photo', 'sphere')])), plates = express(body([pair(1, 'armor', 'disc')]));
    expect(pads.wing).toBeCloseTo(two.wing * 0.6, 5);
    expect(plates.wing).toBeCloseTo(two.wing, 5);
    expect(winged(two)).toBe(true);
    // a disc held out sideways stands on edge, and a fin is drawn standing on edge too
    expect(express(body([pair(1, 'photo', 'disc', [1, 0, 0])])).wing).toBeLessThan(0.05);
    expect(express(body([pair(1, 'flagellum', 'blade', [1, 0, 0])])).wing).toBe(0);
    // a leaf held level is flat to the sky
    expect(express(body([pair(1, 'photo', 'blade', [1, 0, 0])])).wing).toBeGreaterThan(1.5);
  });

  it('a part-filled bladder takes weight off it in the air, so it flies slower; a body that floats outright has none', () => {
    const plain = express(WINGED()), light = express(body([pair(1), tail, float(0.6)])), floater = express(body([pair(1), float(1.4)]));
    expect(heft(plain)).toBe(1);
    expect(heft(light)).toBeGreaterThan(0.2);
    expect(heft(light)).toBeLessThan(0.8);
    expect(heft(floater)).toBe(0);
    expect(stallSpeed(light)).toBeLessThan(stallSpeed(plain) * 0.85);
    expect(glideSpeed(plain)).toBeGreaterThan(stallSpeed(plain));
  });
});

describe('in the air', () => {
  it('a winged body glides far further than a wingless one from the same height', () => {
    const wings = flyAlone(express(WINGED()), [6, 0, 0], 20);
    const bare = flyAlone(express(BARE()), [6, 0, 0], 20);
    expect(bare.x).toBeLessThan(15);
    expect(wings.x).toBeGreaterThan(bare.x * 4);
    // a steady glide: about four or five along for one down, and without a beat it costs nothing
    expect(wings.x / 20).toBeGreaterThan(3.5);
    expect(wings.states.filter((s) => s === 'glide').length).toBeGreaterThan(wings.states.length * 0.9);
    expect(wings.spent).toBe(0);
  });

  it('climbs on rising air without a beat', () => {
    const ph = express(WINGED());
    const still = flyAlone(ph, [6, 0, 0], 20, [0, 0, 0], 100);
    const thermal = flyAlone(ph, [6, 0, 0], 20, [0, 3, 0], 100);
    expect(still.y).toBeLessThan(20);
    expect(thermal.y).toBeGreaterThan(30);
    expect(thermal.states.filter((s) => s === 'climb').length).toBeGreaterThan(50);
    expect(thermal.spent).toBe(0);
  });

  it('stalls and falls when it is too slow, and picks up speed into a glide again', () => {
    const ph = express(WINGED());
    const slow = flyAlone(ph, [0.5, 0, 0], 40, [0, 0, 0], 10);
    expect(slow.states[0]).toBe('stall');
    expect(slow.b.vy).toBeLessThan(-4); // falling fast
    const later = flyAlone(ph, [0.5, 0, 0], 40, [0, 0, 0], 120);
    expect(later.states.slice(-20).every((s) => s === 'glide')).toBe(true);
    expect(later.y).toBeGreaterThan(0);
  });

  it('beats its wings to fly level, at a price; gliding costs nothing', () => {
    const ph = express(WINGED());
    const flapping = flyAlone(ph, [3, 0, 0], 20, [0, 0, 0], 100, [1, 0, 0]);
    expect(flapping.states).toContain('fly');
    expect(flapping.spent).toBeGreaterThan(0);
    expect(wingUpkeep(ph)).toBeGreaterThan(0);
    expect(wingUpkeep(express(BARE()))).toBe(0);
  });

  it('takes off from the ground only when the air over its wings would lift it', () => {
    const ph = express(body([pair(1.2), tail, float(0.7)]));
    const out = { cost: 0, roll: 0 };
    const calm = { vx: 1, vy: 0, vz: 0 };
    expect(wingStep(calm, ph, [1, 0, 0], [0, 0, 0], true, TICK_SECONDS, out)).toBeUndefined();
    const windy = { vx: 1, vy: 0, vz: 0 };
    expect(wingStep(windy, ph, [1, 0, 0], [-5, 0, 0], true, TICK_SECONDS, out)).toBe('fly');
    expect(windy.vy).toBeGreaterThan(0);
  });

  it('with the switch off nothing has a wing', () => {
    setFlightRules({ on: 0 });
    expect(winged(express(WINGED()))).toBe(false);
    const off = flyAlone(express(WINGED()), [6, 0, 0], 20);
    expect(off.x).toBeLessThan(15);
  });
});

describe('in the world', () => {
  it('a winged body launched over the sea glides far before it comes down, and the chronicle tells of the first glide', () => {
    const [x, z] = openSea();
    const run = (g: Genome) => {
      const { world, rng } = empty();
      const ph = phenotype(g);
      const id = put(world, g, x, SEA_LEVEL + 20 + ph.radius, z, [6, 0, 0]);
      const said: string[] = [];
      for (let i = 0; i < 400; i++) {
        const b = world.beings.get(id)!;
        if (b.y - ph.radius < SEA_LEVEL + 0.2) break;
        said.push(...step(world, rng).chronicle.filter((c) => c.kind === 'flight').map((c) => c.text));
      }
      const b = world.beings.get(id)!;
      return { far: Math.hypot(b.x - x, b.z - z), said, world };
    };
    const wings = run(WINGED()), bare = run(BARE());
    expect(wings.far).toBeGreaterThan(bare.far * 3);
    expect(wings.said.some((t) => /glided/.test(t))).toBe(true);
    expect(bare.said).toEqual([]);
    expect(wings.world.flight!.tally.flights).toBe(1);
  });

  it('a glider in a thermal over the land climbs on it', () => {
    // a strong thermal over open land, and a time when it is up
    const [lx, lz] = flatLand();
    const th = thermalsNear(lx, lz, 200).find((t) => t.ground > SEA_LEVEL + 3)!;
    let tick = 0;
    while (thermalStrength(th, tick * TICK_SECONDS) < 0.95) tick += 10;
    const { world, rng } = empty();
    world.meta.tick = tick;
    const g = WINGED(), ph = phenotype(g);
    const y0 = th.ground + 25;
    expect(airAt(th.x, y0, th.z, tick * TICK_SECONDS)[1]).toBeGreaterThan(3);
    const id = put(world, g, th.x - 3, y0, th.z, [5, 0, 0]);
    let top = y0;
    for (let i = 0; i < 60; i++) { step(world, rng); top = Math.max(top, world.beings.get(id)!.y); }
    expect(top).toBeGreaterThan(y0 + 3);
    expect(inFlight(world.beings.get(id)!, ph)).toBe(true);
  });

  it('a hunter on its wings that comes down on its prey takes it, and that is a kill from the air', () => {
    const [x, z] = flatLand();
    const { world, rng } = empty();
    const prey = { ...body([]), hue: 0.8 }, hunter = body([pair(1.2), mouth(0.9), tail], { hunt: 1 });
    const pp = phenotype(prey), hp = phenotype(hunter);
    const preyId = put(world, prey, x, groundAt(x, z) + pp.radius, z);
    const said: string[] = [];
    put(world, hunter, x - 1.5, groundAt(x, z) + pp.radius * 2 + hp.radius, z, [6, -1, 0]);
    for (let i = 0; i < 5 && world.beings.has(preyId); i++) said.push(...step(world, rng).chronicle.map((c) => c.text));
    expect(world.beings.has(preyId)).toBe(false);
    expect(world.flight!.tally.airKills).toBe(1);
    expect(said.some((t) => /from the air/.test(t))).toBe(true);
  });

  it('counts a flight that took off over the sea and came down on land as a crossing', () => {
    const { world } = empty();
    const [sx, sz] = openSea(), [lx, lz] = flatLand();
    const g = WINGED(), ph = phenotype(g);
    const id = put(world, g, sx, SEA_LEVEL + 10, sz);
    const said: string[] = [];
    const ft = (tick: number) => new FlightTick(world, tick, (_k, t) => said.push(t), (k) => !world.meta.milestones.includes(k) && !!world.meta.milestones.push(k), () => []);
    const b = world.beings.get(id)!;
    for (let t = 1; t <= 30; t++) {
      const f = ft(t);
      f.mem.state.set(id, 'glide');
      b.x = sx + ((lx - sx) * t) / 30; b.z = sz + ((lz - sz) * t) / 30;
      b.y = Math.max(SEA_LEVEL, groundAt(b.x, b.z)) + 8;
      f.after(b, ph);
    }
    // it lands
    const f = ft(31);
    b.y = groundAt(b.x, b.z) + ph.radius;
    f.after(b, ph);
    expect(world.flight!.tally.seaToLand).toBe(1);
    expect(said.some((t) => /crossing from sea to land/.test(t))).toBe(true);
  });

  it('with flight off the world keeps no flight at all', () => {
    setFlightRules({ on: 0 });
    const [x, z] = openSea();
    const { world, rng } = empty();
    put(world, WINGED(), x, SEA_LEVEL + 20, z, [6, 0, 0]);
    for (let i = 0; i < 30; i++) step(world, rng);
    expect(world.flight).toBeUndefined();
  });
});
