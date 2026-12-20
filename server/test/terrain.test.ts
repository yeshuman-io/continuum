import { describe, expect, it } from 'vitest';
import {
  createWorld, express, groundAt, mulberry32, onLand, plannedInWorld, primordialGenome, sanitize, SEA_LEVEL, step, WORLD_RADIUS,
  type Genome, type World,
} from '../src/sim/index';

/** A spot on dry, fairly level lowland. */
function findLand(): [number, number] {
  for (let r = 50; r < 90; r += 1) for (let a = 0; a < 6.28; a += 0.2) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = groundAt(x, z);
    if (h > SEA_LEVEL + 1.5 && h < SEA_LEVEL + 6 && Math.abs(groundAt(x + 3, z) - h) < 0.6 && Math.abs(groundAt(x, z + 3) - h) < 0.6) return [x, z];
  }
  throw new Error('no level land found');
}

function withOrgan(role: 'leg' | 'flagellum'): Genome {
  const g = primordialGenome(mulberry32(5));
  g.body = [g.body[0], { shape: 'cone', role, size: 0.6, parent: 0, dir: [0, 0, -1] }];
  g.behaviour = { ...g.behaviour, wander: 1, seek: 0, build: 0, ashore: 0, splitAt: 0.95 };
  delete g.recipe;
  return sanitize(g);
}

function alone(world: World, g: Genome, x: number, z: number) {
  world.beings.clear(); world.lineage.clear(); world.food.clear();
  world.meta.nextId = 100;
  world.beings.set(1, { id: 1, x, y: groundAt(x, z) + 1, z, vx: 0, vy: 0, vz: 0, energy: 30, age: 0 });
  world.lineage.set(1, { beingId: 1, parentId: 0, generation: 0, born: 0, genome: g });
  return world.beings.get(1)!;
}

describe('terrain', () => {
  it('keeps the old dish floor, and has a sea, land and mountains', () => {
    for (let a = 0; a < 6.28; a += 0.3) for (const r of [0, 8, 16, 20]) expect(groundAt(Math.cos(a) * r, Math.sin(a) * r)).toBe(0);
    let land = 0, peak = 0, n = 0;
    for (let x = -WORLD_RADIUS; x <= WORLD_RADIUS; x += 4) for (let z = -WORLD_RADIUS; z <= WORLD_RADIUS; z += 4) {
      if (Math.hypot(x, z) > WORLD_RADIUS) continue;
      const h = groundAt(x, z);
      n++;
      if (h > SEA_LEVEL) land++;
      peak = Math.max(peak, h);
    }
    expect(land / n).toBeGreaterThan(0.5);
    expect(land / n).toBeLessThan(0.95);
    expect(peak).toBeGreaterThan(SEA_LEVEL + 30);
  });

  it('is continuous: no steps between nearby points', () => {
    for (let i = 0; i < 2000; i++) {
      const x = (i * 37) % 240 - 120, z = (i * 91) % 240 - 120;
      expect(Math.abs(groundAt(x + 0.01, z) - groundAt(x, z))).toBeLessThan(0.1);
    }
  });
});

describe('life on land', () => {
  it('stands on the ground, and legs carry it further than a tail does', () => {
    const [x, z] = findLand();
    const travelled = (role: 'leg' | 'flagellum') => {
      const rng = mulberry32(11);
      const world = createWorld(rng, 0, 0);
      const g = withOrgan(role);
      const b = alone(world, g, x, z);
      let far = 0;
      for (let i = 0; i < 300; i++) {
        step(world, rng);
        const me = world.beings.get(1);
        if (!me) break;
        me.energy = 30; // keep it fed
        if (onLand(me, g)) expect(me.y).toBeCloseTo(groundAt(me.x, me.z) + express(g).radius, 5);
        far = Math.max(far, Math.hypot(me.x - x, me.z - z));
      }
      expect(b).toBeDefined();
      return far;
    };
    const walker = travelled('leg'), flopper = travelled('flagellum');
    expect(walker).toBeGreaterThan(flopper * 3);
  });

  it('swimmers stay between the seabed and the surface', () => {
    const rng = mulberry32(4);
    const world = createWorld(rng);
    for (let i = 0; i < 600; i++) step(world, rng);
    for (const b of world.beings.values()) {
      const g = world.lineage.get(b.id)!.genome;
      const r = express(g).radius;
      expect(b.y).toBeGreaterThanOrEqual(groundAt(b.x, b.z) + r - 1e-6);
      if (!onLand(b, g)) expect(b.y).toBeLessThanOrEqual(SEA_LEVEL - r + 1e-6);
      expect(Math.hypot(b.x, b.z)).toBeLessThanOrEqual(WORLD_RADIUS);
    }
  });

  it('planned structures stand on the ground where they are founded', () => {
    const [x, z] = findLand();
    const at = plannedInWorld({ x, z, yaw: 0 }, { x: 0, y: 0, z: 0, sx: 1, sy: 2, sz: 1, yaw: 0 } as never);
    expect(at.y).toBeCloseTo(groundAt(x, z) + 1, 6);
  });
});
