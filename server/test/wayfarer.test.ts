/**
 * The wayfarer (a player's body): its physics, what its acts do to the world,
 * and the reducers a client reaches it through.
 */
import { describe, expect, it } from 'vitest';
import { ConnectionId } from 'spacetimedb';
import { createModuleTestHarness, TestAuth } from 'spacetimedb/server/test-utils';
import * as moduleExports from '../src/index';
import spacetimedb from '../src/schema';
import { advance, seedWorld } from '../src/dish';
import {
  ACT_COST, arrivalPoint, createWorld, decodeGenome, encodeGenome, FOOD_ENERGY, GIFT_ENERGY, GLIDE_SINK, GLIDE_SPEED, GRAVITY, groundAt, JUMP_SPEED, landingCost,
  lightGain, LIGHT_GAIN_MAX, LIGHT_MAX, mulberry32, newWayfarerBody, primordialGenome, SEA_LEVEL, slopeAt, SOW_MOTES, step, stepWayfarer, STONE_SHAPES,
  WALK_SPEED, WAYFARER_RADIUS, yawQuat,
  type Act, type Piece, type WayfarerBody, type WayfarerInput, type World,
} from '../src/sim/index';

const still: WayfarerInput = { moveX: 0, moveZ: 0, rise: 0, sprint: false, jump: false, canFlap: true };
const run = (b: WayfarerBody, input: Partial<WayfarerInput>, seconds: number, pieces: Piece[] = []) => {
  for (let t = 0; t < seconds; t += 1 / 30) stepWayfarer(b, { ...still, ...input }, pieces, 1 / 30);
};

/** A patch of nearly level dry ground. */
function meadow(): [number, number] {
  for (let r = 115; r < 190; r += 1) for (let a = 0; a < 6.28; a += 0.1) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (groundAt(x, z) > SEA_LEVEL + 1 && Math.hypot(...slopeAt(x, z)) < 0.08 && Math.hypot(...slopeAt(x + 4, z)) < 0.15) return [x, z];
  }
  throw new Error('no level ground');
}

describe('a wayfarer under physics', () => {
  it('arrives on a beach and comes to rest on the ground', () => {
    const [x, z] = arrivalPoint(0.3);
    expect(groundAt(x, z)).toBeGreaterThan(SEA_LEVEL);
    const b = newWayfarerBody(x, z);
    run(b, {}, 2);
    expect(b.grounded).toBe(true);
    expect(b.form).toBe('stride');
    expect(b.y).toBeCloseTo(groundAt(b.x, b.z) + WAYFARER_RADIUS, 2);
    expect(Math.hypot(b.x - x, b.z - z)).toBeLessThan(0.5);
  });

  it('walks at walking speed and stays on the ground', () => {
    const [x, z] = meadow();
    const b = newWayfarerBody(x, z);
    run(b, {}, 1);
    run(b, { moveX: 1 }, 2);
    expect(Math.hypot(b.vx, b.vz)).toBeGreaterThan(WALK_SPEED * 0.8);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(WALK_SPEED * 1.05);
    expect(b.y - WAYFARER_RADIUS - groundAt(b.x, b.z)).toBeLessThan(0.35);
    run(b, {}, 2);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(0.1); // friction stops it
  });

  it('jumps, rises about v²/2g and comes back down', () => {
    const [x, z] = meadow();
    const b = newWayfarerBody(x, z);
    run(b, {}, 1);
    const y0 = b.y;
    stepWayfarer(b, { ...still, jump: true }, [], 1 / 30);
    expect(b.grounded).toBe(false);
    let top = y0;
    for (let i = 0; i < 90; i++) { stepWayfarer(b, still, [], 1 / 30); top = Math.max(top, b.y); }
    expect(top - y0).toBeGreaterThan((JUMP_SPEED * JUMP_SPEED) / 24 * 0.8);
    expect(top - y0).toBeLessThan((JUMP_SPEED * JUMP_SPEED) / 24 * 1.1);
    expect(b.grounded).toBe(true);
  });

  it('cannot walk up ground that is too steep', () => {
    // find a steep mountainside
    let at: [number, number] | undefined, up: [number, number] = [0, 0];
    for (let r = 220; r < 296 && !at; r += 1) for (let a = 0; a < 6.28 && !at; a += 0.05) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const [sx, sz] = slopeAt(x, z), steep = Math.hypot(sx, sz);
      if (steep > 1.6 && groundAt(x, z) > SEA_LEVEL + 5) { at = [x, z]; up = [sx / steep, sz / steep]; }
    }
    expect(at).toBeDefined();
    const b = newWayfarerBody(at![0], at![1]);
    b.y = groundAt(b.x, b.z) + WAYFARER_RADIUS;
    b.grounded = true;
    const h0 = b.y;
    run(b, { moveX: up[0], moveZ: up[1], sprint: true }, 4);
    expect(b.y).toBeLessThan(h0 + 0.5);
  });

  it('floats at the surface, dives when told to and bobs back up', () => {
    const b = newWayfarerBody(0, 0);
    b.y = SEA_LEVEL + 3;
    run(b, {}, 6);
    expect(b.form).toBe('swim');
    expect(b.submerged).toBeGreaterThan(0.7);
    expect(b.submerged).toBeLessThan(1);
    expect(Math.abs(b.vy)).toBeLessThan(0.3);
    run(b, { rise: -1 }, 3);
    expect(b.y).toBeLessThan(SEA_LEVEL - 6);
    run(b, {}, 30);
    expect(b.y).toBeGreaterThan(SEA_LEVEL - 1.2);
  });

  it('glides on spread vanes: a slow sink and a fast run instead of a fall', () => {
    const fall = newWayfarerBody(0, 0), glide = newWayfarerBody(0, 0);
    fall.y = glide.y = SEA_LEVEL + 120;
    run(fall, {}, 2);
    expect(stepWayfarer(glide, { ...still, jump: true, canFlap: false, aimZ: 1 }, [], 1 / 30).spread).toBe(true);
    run(glide, { aimZ: 1 }, 14);
    expect(glide.form).toBe('glide');
    // nose level in still air: about GLIDE_SPEED along and GLIDE_SINK down
    expect(glide.vz).toBeGreaterThan(GLIDE_SPEED * 0.9);
    expect(glide.vz).toBeLessThan(GLIDE_SPEED * 1.1);
    expect(-glide.vy).toBeGreaterThan(GLIDE_SINK * 0.8);
    expect(-glide.vy).toBeLessThan(GLIDE_SINK * 1.2);
    expect(-fall.vy).toBeGreaterThan(12);
    expect(landingCost(-fall.vy)).toBeGreaterThan(0);
    expect(landingCost(-glide.vy)).toBe(0);
  });

  /** A wayfarer already flying level at glide speed, high over the middle of the sea. */
  const flying = () => {
    const b = newWayfarerBody(0, 0);
    Object.assign(b, { y: SEA_LEVEL + 120, vz: GLIDE_SPEED, vy: -GLIDE_SINK, spread: true });
    return b;
  };

  it('trades height for speed in a dive and speed for height in a pull-up, losing a little each time', () => {
    const b = flying();
    const y0 = b.y, e0 = GRAVITY * b.y + 0.5 * (b.vy ** 2 + b.vz ** 2);
    run(b, { aimZ: 1, aimPitch: -0.7 }, 3);
    const fast = Math.hypot(b.vx, b.vy, b.vz), low = b.y;
    expect(fast).toBeGreaterThan(GLIDE_SPEED * 1.5);
    expect(fast).toBeLessThan(30); // the vanes flutter: a dive tops out
    run(b, { aimZ: 1, aimPitch: 0.6 }, 2.5);
    expect(b.y).toBeGreaterThan(low + 8); // the speed bought height back
    expect(b.y).toBeLessThan(y0); // but not all of it
    expect(GRAVITY * b.y + 0.5 * (b.vx ** 2 + b.vy ** 2 + b.vz ** 2)).toBeLessThan(e0);
  });

  it('cannot hang on a raised nose: it slows, sinks and keeps flying', () => {
    const b = flying();
    run(b, { aimZ: 1, aimPitch: 1 }, 12);
    expect(b.form).toBe('glide');
    expect(b.vy).toBeLessThan(-0.8);
    expect(Math.hypot(b.vx, b.vz)).toBeGreaterThan(7);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(GLIDE_SPEED);
  });

  it('banks round to where the player looks', () => {
    const b = flying();
    run(b, { aimX: -1, aimZ: 0 }, 6); // look to its right (facing +z, right is -x)
    expect(b.vx).toBeLessThan(-GLIDE_SPEED * 0.7);
    expect(Math.abs(b.vz)).toBeLessThan(4);
    expect(Math.abs(b.roll)).toBeLessThan(0.2); // and levels out once it is there
  });

  it('climbs in rising air, is carried by the wind, and drops when it folds its vanes', () => {
    const b = flying();
    run(b, { aimZ: 1, air: [0, 5, 0] }, 6);
    expect(b.vy).toBeGreaterThan(2.5); // rising air 5, less its own sink
    const calm = flying(), blown = flying();
    run(calm, { aimZ: 1 }, 5);
    run(blown, { aimZ: 1, air: [4, 0, 0] }, 5);
    expect(blown.x - calm.x).toBeGreaterThan(10);
    stepWayfarer(b, { ...still, fold: true }, [], 1 / 30);
    run(b, {}, 2);
    expect(b.form).toBe('fall');
    expect(b.vy).toBeLessThan(-8);
  });

  it('folds its vanes when it lands or hits the water', () => {
    const b = flying();
    b.y = SEA_LEVEL + 6;
    run(b, { aimZ: 1 }, 8);
    expect(b.spread).toBe(false);
    expect(b.form).toBe('swim');
  });

  it('beats its vanes in the air only when it has light for it', () => {
    const a = newWayfarerBody(0, 0), b = newWayfarerBody(0, 0);
    a.y = b.y = SEA_LEVEL + 30;
    const ea = stepWayfarer(a, { ...still, jump: true, canFlap: true }, [], 1 / 30);
    const eb = stepWayfarer(b, { ...still, jump: true, canFlap: false }, [], 1 / 30);
    expect(ea.flapped).toBe(true);
    expect(a.vy).toBeGreaterThan(4);
    expect(eb.flapped).toBe(false);
    expect(b.vy).toBeLessThan(0);
  });

  it('is stopped by a structure and can stand on one', () => {
    const [x, z] = meadow();
    const g = groundAt(x + 4, z);
    const wall: Piece = { id: 1, shape: 'block', x: x + 4, y: g + 2, z, ...yawQuat(0), sx: 1, sy: 4, sz: 6, hue: 0, builderId: 0, placed: 0, restsOn: 0 };
    const b = newWayfarerBody(x, z);
    run(b, {}, 1);
    run(b, { moveX: 1 }, 3, [wall]);
    expect(b.x).toBeLessThan(x + 4 - 0.5 - WAYFARER_RADIUS + 0.05);
    const slab: Piece = { ...wall, id: 2, x, y: groundAt(x, z) + 0.5, sx: 4, sy: 1, sz: 4 };
    const c = newWayfarerBody(x, z);
    c.y = groundAt(x, z) + 5;
    run(c, {}, 3, [slab]);
    expect(c.grounded).toBe(true);
    expect(c.y).toBeCloseTo(groundAt(x, z) + 1 + WAYFARER_RADIUS, 1);
  });

  it('gathers no light in the deep and most high in the open air', () => {
    expect(lightGain(0)).toBe(0);
    expect(lightGain(SEA_LEVEL + 1)).toBeGreaterThan(lightGain(SEA_LEVEL - 5));
    expect(lightGain(SEA_LEVEL + 40)).toBeGreaterThan(lightGain(SEA_LEVEL + 1));
    expect(lightGain(SEA_LEVEL + 400, 1)).toBeLessThanOrEqual(LIGHT_GAIN_MAX);
  });
});

// ------------------------------------------------------------------ the world's side

const act = (kind: Act['kind'], x: number, y: number, z: number, target = 0): Act => ({ wayfarer: 'w', kind, x, y, z, target, hue: 0.6 });

function world(seed = 5): { w: World; rng: () => number } {
  const rng = mulberry32(seed);
  const w = createWorld(rng);
  for (let i = 0; i < 50; i++) step(w, rng);
  return { w, rng };
}

describe('what a wayfarer does to the world', () => {
  it('sows nutrients where it is', () => {
    const { w, rng } = world();
    const before = new Set(w.food.keys());
    w.acts = [act('sow', 80, groundAt(80, 0) + 1, 0)];
    const d = step(w, rng);
    const fresh = [...w.food.values()].filter((f) => !before.has(f.id) && Math.hypot(f.x - 80, f.z) < 12);
    expect(fresh).toHaveLength(SOW_MOTES);
    expect(fresh.every((f) => f.energy === FOOD_ENERGY)).toBe(true);
    expect(d.chronicle.some((c) => c.kind === 'wayfarer')).toBe(true);
    expect(w.acts).toHaveLength(0);
  });

  it('draws beings with a call and scatters them with a hush', () => {
    const spread = (kind: 'call' | 'hush' | undefined) => {
      const { w, rng } = world(11);
      const at = { x: 10, y: 7, z: -8 };
      const near = [...w.beings.values()].filter((b) => Math.hypot(b.x - at.x, b.y - at.y, b.z - at.z) < 25).map((b) => b.id);
      expect(near.length).toBeGreaterThan(3);
      for (let i = 0; i < 60; i++) {
        if (kind && i % 30 === 0) w.acts = [act(kind, at.x, at.y, at.z)];
        step(w, rng);
      }
      const left = near.map((id) => w.beings.get(id)).filter((b) => b !== undefined);
      return left.reduce((s, b) => s + Math.hypot(b.x - at.x, b.y - at.y, b.z - at.z), 0) / left.length;
    };
    const none = spread(undefined), called = spread('call'), hushed = spread('hush');
    expect(called).toBeLessThan(none - 1);
    expect(hushed).toBeGreaterThan(none + 1);
  });

  it('lets a lineage that heeds wayfarers follow one, and a wary one keep away', () => {
    const drift = (heed: number) => {
      const { w, rng } = world(3);
      const b = [...w.beings.values()][0];
      const lin = w.lineage.get(b.id)!;
      // eyes, so that it sees the wayfarer from where it starts; every other urge is stilled, so that only `heed` moves it
      lin.genome = decodeGenome(encodeGenome({ ...lin.genome, body: { ...lin.genome.body, kids: [...(lin.genome.body.kids ?? []), { op: 'part', shape: 'sphere', role: 'eye', size: 0.6, dir: [0, 1, 0] }] }, behaviour: { ...lin.genome.behaviour, heed, seek: 0, wander: 0, flee: 0, hunt: 0, flock: 0, roam: 0, recall: 0, ashore: 0, climb: 0 } }));
      b.energy = 40;
      const start = { x: b.x + 4, y: b.y, z: b.z };
      for (let i = 0; i < 40 && w.beings.has(b.id); i++) {
        w.wayfarers = [{ id: 'w', ...start, hue: 0, shine: false }];
        step(w, rng);
      }
      return Math.hypot(b.x - start.x, b.y - start.y, b.z - start.z);
    };
    expect(drift(1)).toBeLessThan(drift(0) - 0.3);
    expect(drift(-1)).toBeGreaterThan(drift(0) + 0.3);
  });

  it('gives light to a being within reach', () => {
    const { w, rng } = world();
    const b = [...w.beings.values()][0];
    b.energy = 5;
    w.acts = [act('gift', b.x + 1, b.y, b.z, b.id)];
    step(w, rng);
    expect(b.energy).toBeGreaterThan(5 + GIFT_ENERGY - 2);
  });

  it('lends light to a rising structure, piece by piece', () => {
    const { w, rng } = world();
    const founder = [...w.beings.values()][0];
    const recipe = { v: 1, root: { op: 'ring', n: 6, r: 2.5, of: { op: 'piece', shape: 'column', w: 0.6, h: 1.5, d: 0.6 } } } as never;
    w.sites.set(9001, { id: 9001, x: 0, z: 0, yaw: 0, hue: 0.3, founderId: founder.id, founded: w.meta.tick, recipe, progress: 0, funded: 0, lastWorked: w.meta.tick, done: 0, pieceIds: [] });
    let chronicle: string[] = [];
    for (let i = 0; i < 12 && !w.sites.get(9001)!.done; i++) {
      w.acts = [act('raise', 1, 1, 1)];
      chronicle = chronicle.concat(step(w, rng).chronicle.map((c) => c.text));
    }
    const site = w.sites.get(9001)!;
    expect(site.done).toBeGreaterThan(0);
    expect(site.pieceIds).toHaveLength(6);
    for (const id of site.pieceIds) expect(w.pieces.get(id)?.builderId).toBe(0);
    expect(chronicle.some((t) => t.includes("with a wayfarer's help"))).toBe(true);
  });

  it('sets stones that stack, and leaves marked-out sites alone', () => {
    const { w, rng } = world();
    const x = 135, z = 20, g = groundAt(x, z);
    expect(g).toBeGreaterThan(SEA_LEVEL);
    w.acts = [act('lay', x, g + WAYFARER_RADIUS, z, 0)];
    step(w, rng);
    const first = [...w.pieces.values()].find((p) => p.builderId === 0 && Math.hypot(p.x - x, p.z - z) < 0.01)!;
    expect(first.shape).toBe(STONE_SHAPES[0].shape);
    expect(first.y - first.sy / 2).toBeCloseTo(g, 4);
    w.acts = [act('lay', x, first.y + first.sy / 2 + WAYFARER_RADIUS, z, 1)];
    step(w, rng);
    const second = [...w.pieces.values()].find((p) => p.restsOn === first.id)!;
    expect(second.shape).toBe(STONE_SHAPES[1].shape);
    expect(second.y - second.sy / 2).toBeCloseTo(first.y + first.sy / 2, 4);
    // nothing on a site the beings have marked out
    const recipe = { v: 1, root: { op: 'ring', n: 6, r: 2.5, of: { op: 'piece', shape: 'column', w: 0.6, h: 1.5, d: 0.6 } } } as never;
    w.sites.set(9002, { id: 9002, x: -70, z: 0, yaw: 0, hue: 0.3, founderId: 1, founded: w.meta.tick, recipe, progress: 0, funded: 0, lastWorked: w.meta.tick, done: 0, pieceIds: [] });
    // (count the wayfarer's own stones: beings may lay pieces of theirs in the same tick)
    const stones = () => [...w.pieces.values()].filter((p) => p.builderId === 0).length;
    const n = stones();
    w.acts = [act('lay', -70, groundAt(-70, 0) + WAYFARER_RADIUS, 0, 0)];
    step(w, rng);
    expect(stones()).toBe(n);
  });

  it('feeds light-eaters around it when it shines', () => {
    const gain = (shine: boolean) => {
      const { w, rng } = world(2);
      w.meta.tick = 600; // noon: light organs earn nothing at night
      const b = [...w.beings.values()][0];
      const lin = w.lineage.get(b.id)!;
      lin.genome = decodeGenome(encodeGenome({ ...lin.genome, body: { ...lin.genome.body, kids: [...(lin.genome.body.kids ?? []), { op: 'part', shape: 'sphere', role: 'photo', size: 1, dir: [0, 1, 0] }] } }));
      b.y = SEA_LEVEL - 2;
      b.energy = 10;
      for (const o of [...w.beings.values()]) if (o !== b) { w.beings.delete(o.id); w.lineage.delete(o.id); }
      w.food.clear();
      w.wayfarers = [{ id: 'w', x: b.x + 2, y: b.y, z: b.z, hue: 0, shine }];
      step(w, rng);
      return b.energy - 10;
    };
    expect(gain(true)).toBeGreaterThan(gain(false) + 0.01);
  });

  it('gives genomes from before the wayfarers a neutral view of them', () => {
    const g = primordialGenome(mulberry32(1));
    const old = JSON.parse(encodeGenome(g));
    delete old.behaviour.heed;
    expect(decodeGenome(JSON.stringify(old)).behaviour.heed).toBe(0);
  });
});

// ------------------------------------------------------------------ the module

function harness() {
  const h = createModuleTestHarness(spacetimedb, moduleExports, { rngSeed: 99 });
  h.withReducerTx(TestAuth.internal(), (ctx) => seedWorld(ctx));
  return h;
}
const player = (name: string) => TestAuth.fromJwtPayload(JSON.stringify({ iss: 'test', sub: name }), ConnectionId.random());

describe('wayfarers in the module', () => {
  it('keeps a row per player, carries out their acts in the tick and takes the light they cost', () => {
    const h = harness();
    const alice = player('alice');
    const here = { x: 70, y: groundAt(70, 5) + WAYFARER_RADIUS, z: 5 };
    h.withReducerTx(alice, (ctx) => moduleExports.wander(ctx, { ...here, yaw: 0, hue: 0.4, form: 0, shine: false }));
    expect(Number(h.db.wayfarer.count())).toBe(1);
    const row = [...h.db.wayfarer.iter()][0];
    expect(row.light).toBe(LIGHT_MAX);

    const food = Number(h.db.food.count());
    h.withReducerTx(alice, (ctx) => moduleExports.act(ctx, { kind: 'sow', ...here, target: 0 }));
    expect(Number(h.db.deed.count())).toBe(1);
    expect([...h.db.wayfarer.iter()][0].light).toBe(LIGHT_MAX - ACT_COST.sow);
    h.withReducerTx(TestAuth.internal(), (ctx) => advance(ctx));
    expect(Number(h.db.deed.count())).toBe(0);
    expect(Number(h.db.food.count())).toBeGreaterThanOrEqual(food + SOW_MOTES - 1);
    expect([...h.db.chronicle.iter()].some((c) => c.kind === 'wayfarer')).toBe(true);
  });

  it('refuses acts from nobody, from too far away and without the light for them', () => {
    const h = harness();
    const bob = player('bob');
    const here = { x: 70, y: groundAt(70, 5) + WAYFARER_RADIUS, z: 5 };
    expect(() => h.withReducerTx(bob, (ctx) => moduleExports.act(ctx, { kind: 'sow', ...here, target: 0 }))).toThrow();
    h.withReducerTx(bob, (ctx) => moduleExports.wander(ctx, { ...here, yaw: 0, hue: 0.4, form: 0, shine: false }));
    expect(() => h.withReducerTx(bob, (ctx) => moduleExports.act(ctx, { kind: 'smite', ...here, target: 0 }))).toThrow();
    expect(() => h.withReducerTx(bob, (ctx) => moduleExports.act(ctx, { kind: 'sow', ...here, x: -70, target: 0 }))).toThrow();
    let done = 0;
    expect(() => {
      for (; done < 50; done++) h.withReducerTx(bob, (ctx) => moduleExports.act(ctx, { kind: 'raise', ...here, target: 0 }));
    }).toThrow(/light/);
    expect(done).toBe(Math.floor(LIGHT_MAX / ACT_COST.raise));
  });

  it('removes a wayfarer when its player disconnects', () => {
    const h = harness();
    const carol = player('carol');
    h.withReducerTx(carol, (ctx) => moduleExports.wander(ctx, { x: 0, y: 5, z: 0, yaw: 0, hue: 0.1, form: 1, shine: true }));
    expect(Number(h.db.wayfarer.count())).toBe(1);
    h.withReducerTx(carol, (ctx) => moduleExports.onDisconnect(ctx, {}));
    expect(Number(h.db.wayfarer.count())).toBe(0);
  });
});
