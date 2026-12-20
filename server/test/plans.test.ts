/**
 * What stands between a being and the plan it carries: room in the world for another
 * unfinished structure, a full enough belly, and a body that can get to the work. And
 * what a finished structure does with the food it catches.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILD_FED, climate, createWorld, groundAt, MAX_SITES, mulberry32, phenotype, planOf, planStateOf, primordialGenome, roomForSite, SEA_LEVEL,
  setClimate, SITES_PER_KIN, step, yawQuat,
  type Genome, type Piece, type Recipe, type Site, type World,
} from '../src/sim/index';

const recipe = { v: 1, root: { op: 'ring', n: 6, r: 2.5, of: { op: 'piece', shape: 'column', w: 0.6, h: 1.5, d: 0.6 } } } as unknown as Recipe;
const site = (id: number, x: number, z: number, hue: number, more: Partial<Site> = {}): Site => ({
  id, x, z, yaw: 0, hue, founderId: 1, founded: 0, recipe, progress: 0, funded: 0, lastWorked: 0, done: 0, pieceIds: [], ...more,
});

/** A spot of level dry ground well away from the sea, where nothing in a young world lives. */
function dryGround(): { x: number; z: number } {
  for (let x = 125; x < 149; x += 2) {
    for (let z = -40; z <= 40; z += 4) {
      const g = groundAt(x, z);
      if (g > SEA_LEVEL + 1 && Math.abs(groundAt(x + 3, z) - g) < 1 && Math.abs(groundAt(x, z + 3) - g) < 1) return { x, z };
    }
  }
  throw new Error('no dry ground found');
}

const foodBy = (w: World, s: Site) => [...w.food.values()].filter((f) => Math.hypot(f.x - s.x, f.z - s.z) < planOf(s).radius + 2);

describe('the food a finished structure catches', () => {
  const shipped = climate.monumentFood;
  afterEach(() => setClimate({ monumentFood: shipped }));

  /** A finished structure of 20 pieces on dry ground where nothing lives, left for a while. */
  const leave = (hold: number, tower = false) => {
    setClimate({ monumentFood: hold });
    const rng = mulberry32(3);
    const w = createWorld(rng);
    const at = dryGround();
    const s = site(9001, at.x, at.z, 0.3, { done: 1, progress: 20, pieceIds: Array.from({ length: 20 }, (_, i) => 900000 + i) });
    w.sites.set(s.id, s);
    if (tower) {
      const sy = 6;
      const piece: Piece = { id: 900005, shape: 'block', x: at.x, y: groundAt(at.x, at.z) + sy / 2, z: at.z, ...yawQuat(0), sx: 3, sy, sz: 3, hue: 0.3, builderId: 0, placed: 0, restsOn: 0 };
      w.pieces.set(piece.id, piece);
    }
    for (let i = 0; i < 400; i++) step(w, rng);
    return { w, s };
  };

  it('stops piling up once the structure has its fill, and what it would have caught rises at the vents', () => {
    const limited = leave(2), unlimited = leave(0);
    const held = foodBy(limited.w, limited.s).length;
    expect(held).toBeGreaterThan(20);
    expect(held).toBeLessThanOrEqual(20 * 2);
    expect(foodBy(unlimited.w, unlimited.s).length).toBeGreaterThan(held + 10);
  });

  it('comes to rest beside a tower on dry land, not on top where nothing can get to it', () => {
    const { w, s } = leave(2, true);
    const near = foodBy(w, s);
    expect(near.length).toBeGreaterThan(10);
    for (const f of near) expect(f.y - groundAt(f.x, f.z)).toBeLessThan(1.6);
    // none of it is inside the tower either
    expect(near.some((f) => Math.abs(f.x - s.x) < 1.4 && Math.abs(f.z - s.z) < 1.4)).toBe(false);
  });
});

describe('room for unfinished structures', () => {
  it('is shared: one people cannot hold every place', () => {
    const theirs = Array.from({ length: SITES_PER_KIN }, (_, i) => site(i + 1, i * 30, 0, 0.3));
    expect(roomForSite(theirs.slice(1), 0.3)).toBe(true);
    expect(roomForSite(theirs, 0.3)).toBe(false);
    expect(roomForSite(theirs, 0.31)).toBe(false); // kin by colour
    expect(roomForSite(theirs, 0.7)).toBe(true);
    // finished structures take no place
    expect(roomForSite(theirs.map((s, i) => (i ? s : { ...s, done: 5 })), 0.3)).toBe(true);
  });

  it('runs out for everyone when the world has as many as it holds', () => {
    const all = Array.from({ length: MAX_SITES }, (_, i) => site(i + 1, i * 30, 0, (i % 10) / 10));
    expect(roomForSite(all, 0.55)).toBe(false);
    expect(roomForSite(all.slice(1), 0.55)).toBe(true);
  });
});

describe('what a being is doing about its plan', () => {
  const genome = (build: number, withPlan = true): Genome => {
    const g = primordialGenome(mulberry32(1));
    g.behaviour.build = build;
    g.hue = 0.3;
    if (withPlan) g.recipe = recipe;
    else delete g.recipe;
    return g;
  };
  /** A being in open water with this share of a full belly. */
  const being = (g: Genome, fed: number) => ({ x: 0, y: 5, z: 0, energy: fed * phenotype(g).capacity });

  it('is nothing without a plan, and nothing without the urge', () => {
    expect(planStateOf(being(genome(0.5, false), 0.9), genome(0.5, false), []).state).toBe('none');
    const g = genome(0);
    expect(planStateOf(being(g, 0.9), g, []).state).toBe('no-urge');
  });

  it('waits on hunger first: building is paid for out of plenty', () => {
    const g = genome(0.5);
    const st = planStateOf(being(g, BUILD_FED - 0.1), g, []);
    expect(st.state).toBe('hungry');
    expect(planStateOf(being(g, BUILD_FED + 0.1), g, []).state).toBe('looking');
  });

  it('has nowhere to mark it out when its people already have their share rising', () => {
    const g = genome(0.5);
    const far = Array.from({ length: SITES_PER_KIN }, (_, i) => site(i + 1, 200 + i * 30, 200, 0.3));
    expect(planStateOf(being(g, 0.9), g, far).state).toBe('no-room');
  });

  it('works on a structure of its kin that it can reach, and is stranded when its body cannot get there', () => {
    const g = genome(0.5);
    g.body = g.body.filter((p) => p.role !== 'flagellum' && p.role !== 'leg'); // nothing to push with
    const b = being(g, 0.9);
    const kin = site(1, 8, 0, 0.3);
    const st = planStateOf(b, g, [kin]);
    expect(st.state).toBe('stranded');
    // another people's site is not its work
    expect(planStateOf(b, g, [site(2, 8, 0, 0.7)]).state).toBe('looking');
    // right where the next piece goes, it is at work
    const next = planOf(kin).pieces[0];
    const here = { ...b, x: kin.x + next.x, z: kin.z + next.z, y: groundAt(kin.x + next.x, kin.z + next.z) + next.sy + phenotype(g).radius };
    expect(planStateOf(here, g, [kin]).state).toBe('working');
  });
});
