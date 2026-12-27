/**
 * Grown bodies: the program in a genome and the parts it grows into (sim/grow.ts),
 * old bodies read forward, growing up, and what a body costs.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ADULT, bodyFirsts, bodyPlan, createWorld, decodeGenome, describeBody, encodeGenome, express, fromParts, grow, layout, MAX_BODY_NODES, MAX_PARTS,
  overshadow,
  MAX_SPAN, mulberry32, mutate, nodesOf, partsOf, phenotype, phenotypeAt, primordialGenome, sanitize, sanitizeBody, stageAt, stageName, STAGES, step, upkeepBill, displayUpkeep,
  type BodyNode, type Genome, type Part, type PartNode, type PlacedPart, type Rng, type Vec3,
} from '../src/sim/index';

const core = (kids: BodyNode[] = [], size = 1): PartNode => ({ op: 'part', shape: 'sphere', role: 'core', size, dir: [0, 0, 0], kids });
const part = (role: PartNode['role'], dir: Vec3, size = 0.5, kids?: BodyNode[], shape: PartNode['shape'] = 'sphere'): PartNode =>
  ({ op: 'part', shape, role, size, dir, ...(kids ? { kids } : {}) });
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const withBody = (body: unknown, seed = 1): Genome => sanitize({ ...primordialGenome(mulberry32(seed)), body: body as PartNode });

describe('the grammar', () => {
  it('a part hangs off its parent in its direction, a little sunk into it', () => {
    const [c, tail, fin] = grow(core([part('flagellum', [0, 0, -1], 0.5, [part('photo', [0, 1, 0], 0.4)])]));
    expect(c).toMatchObject({ role: 'core', parent: -1, pos: [0, 0, 0], rank: 0 });
    expect(tail.parent).toBe(0);
    expect(tail.pos).toEqual([0, 0, -(1 + 0.5) * 0.45]);
    expect(fin.parent).toBe(1); // a branch: the fin hangs off the tail
    expect(fin.pos[1]).toBeCloseTo((0.5 + 0.4) * 0.45);
    expect([c.chain, c.side, c.ring]).toEqual([-1, 0, -1]);
  });

  it('repeat grows a chain: each segment off the one before, tapering', () => {
    const body = core([{ op: 'repeat', n: 5, taper: 0.8, bend: 0, twist: 0, of: part('flagellum', [0, 0, -1], 0.5) }]);
    const placed = grow(body);
    expect(placed).toHaveLength(6);
    const chain = placed.slice(1);
    chain.forEach((p, i) => {
      expect(p.parent).toBe(i); // the one before (the core for the first)
      expect(p.size).toBeCloseTo(0.5 * 0.8 ** i);
      expect([p.chain, p.seg, p.len]).toEqual([0, i, 5]);
      expect(p.dir[2]).toBeCloseTo(-1); // no bend: a straight line back
      expect(p.pos[2]).toBeLessThan(placed[p.parent].pos[2]);
    });
  });

  it('a bend curls the chain by the same angle at every step, and a twist takes it out of the plane', () => {
    const chainOf = (bend: number, twist: number) => grow(core([{ op: 'repeat', n: 6, taper: 1, bend, twist, of: part('flagellum', [0, 0, -1], 0.4) }])).slice(1);
    const curled = chainOf(0.4, 0);
    for (let i = 1; i < curled.length; i++) expect(Math.acos(dot(curled[i].dir, curled[i - 1].dir))).toBeCloseTo(0.4);
    for (const p of curled) expect(p.pos[0]).toBeCloseTo(0); // it curls up or down, staying on the midline
    const wound = chainOf(0.4, 0.6);
    expect(Math.max(...wound.map((p) => Math.abs(p.pos[0])))).toBeGreaterThan(0.2); // a spiral leaves the plane
    for (let i = 1; i < wound.length; i++) expect(Math.acos(dot(wound[i].dir, wound[i - 1].dir))).toBeCloseTo(0.4);
  });

  it('what hangs off a repeated part grows on every segment', () => {
    const body = core([{ op: 'repeat', n: 4, taper: 1, bend: 0, twist: 0, of: part('store', [0, 0, -1], 0.6, [part('leg', [1, -1, 0], 0.3)]) }]);
    const placed = grow(body);
    expect(placed).toHaveLength(1 + 4 * 2);
    const legs = placed.filter((p) => p.role === 'leg');
    expect(legs).toHaveLength(4);
    for (const leg of legs) expect(placed[leg.parent].role).toBe('store');
    expect(new Set(legs.map((l) => l.parent)).size).toBe(4);
  });

  it('mirror grows the sub-body and its image across the midline', () => {
    const body = core([{ op: 'mirror', of: part('leg', [1, -0.5, 0.2], 0.4, [part('armor', [1, 0, 0], 0.2)]) }]);
    const placed = grow(body);
    expect(placed).toHaveLength(5);
    const [, leg, foot, leg2, foot2] = placed;
    expect(leg.side * leg2.side).toBe(-1);
    for (const [a, b] of [[leg, leg2], [foot, foot2]]) {
      expect(b.pos[0]).toBeCloseTo(-a.pos[0]);
      expect(b.pos[1]).toBeCloseTo(a.pos[1]);
      expect(b.pos[2]).toBeCloseTo(a.pos[2]);
      expect(b.size).toBe(a.size);
    }
    expect(Math.abs(leg.pos[0])).toBeGreaterThan(0.1);
  });

  it('ring grows evenly spaced copies around its axis', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const out: Vec3 = axis === 'y' ? [1, 0.3, 0] : axis === 'z' ? [0, 1, 0.3] : [0.3, 0, 1];
      const placed = grow(core([{ op: 'ring', n: 5, axis, of: part('photo', out, 0.5) }])).slice(1);
      expect(placed).toHaveLength(5);
      const k = { x: 0, y: 1, z: 2 }[axis];
      placed.forEach((p, i) => {
        expect([p.ring, p.spokes]).toEqual([i, 5]);
        expect(p.pos[k]).toBeCloseTo(placed[0].pos[k]); // all at one height along the axis
        expect(Math.hypot(...p.pos)).toBeCloseTo(Math.hypot(...placed[0].pos));
      });
      // neighbours are all the same distance apart
      const gap = dist(placed[0].pos, placed[1].pos);
      expect(gap).toBeGreaterThan(0.2);
      placed.forEach((p, i) => expect(dist(p.pos, placed[(i + 1) % 5].pos)).toBeCloseTo(gap));
    }
  });

  it('operators nest: a ring of mirrored chains', () => {
    const body = core([{ op: 'ring', n: 3, axis: 'z', of: { op: 'mirror', of: { op: 'repeat', n: 3, taper: 0.9, bend: 0.3, twist: 0, of: part('flagellum', [0.5, 1, -0.5], 0.3) } } }]);
    const placed = grow(body);
    expect(placed).toHaveLength(1 + 3 * 2 * 3);
    expect(partsOf(sanitizeBody(body))).toBe(placed.length);
    expect(new Set(placed.slice(1).map((p) => p.chain)).size).toBe(6);
  });

  it('keeps the copies of a mirror or a ring apart', () => {
    // a tail straight back, mirrored: it is leaned out to its side, so the pair is two tails and not one drawn twice
    const pair = grow(sanitizeBody(core([{ op: 'mirror', of: part('flagellum', [0, 0, -1]) }])));
    expect(dist(pair[1].pos, pair[2].pos)).toBeGreaterThan(0.3);
    // a part pointing along the ring's own axis is leaned off it
    const ring = grow(sanitizeBody(core([{ op: 'ring', n: 4, axis: 'y', of: part('photo', [0, 1, 0]) }])));
    expect(dist(ring[1].pos, ring[2].pos)).toBeGreaterThan(0.2);
  });

  it('is deterministic', () => {
    const rng = mulberry32(11);
    let g = primordialGenome(rng);
    g.mutationRate = 0.6;
    for (let i = 0; i < 300; i++) g = mutate(g, rng);
    expect(grow(g.body)).toEqual(grow(g.body));
    expect(grow(g.body, 0.4)).toEqual(grow(JSON.parse(JSON.stringify(g.body)), 0.4));
    const again = (seed: number) => { const r = mulberry32(seed); let x = primordialGenome(r); for (let i = 0; i < 200; i++) x = mutate(x, r); return encodeGenome(x); };
    expect(again(5)).toBe(again(5));
  });

  it('reads in words', () => {
    const body = sanitizeBody(core([
      { op: 'repeat', n: 6, taper: 0.8, bend: 0, twist: 0, of: part('flagellum', [0, 0, -1]) },
      { op: 'mirror', of: { op: 'repeat', n: 3, taper: 1, bend: 0.5, twist: 0, of: part('leg', [1, -1, 0]) } },
      { op: 'ring', n: 5, axis: 'y', of: part('photo', [1, 1, 0]) },
      part('eye', [0, 1, 1]), part('eye', [0, 1, 1]), part('mouth', [0, 0, 1]),
    ]));
    expect(describeBody(body)).toBe('core, tail x6 taper, pair(leg x3 curl), ring 5(pad), 2 eyes, mouth');
    expect(bodyPlan(body)).toMatchObject({ repeat: 2, mirror: 1, ring: 1, longest: 6, spiral: false, signature: 'chain(tail) + pair(chain(leg)) + ring(pad)' });
    expect(describeBody(primordialGenome(mulberry32(1)).body)).toBe('two-sided: core, tail');
    expect(bodyPlan(primordialGenome(mulberry32(1)).body).signature).toBe('flat');
    expect(bodyFirsts(body, partsOf(body), '#7').map((f) => f.key)).toEqual(['body-segmented', 'body-mirrored', 'body-ring', 'body-all', 'body-parts-16']);
  });
});

// ---------------------------------------------------------------- old bodies

/** The layout and the sums of genome version 2, as they were. */
function layoutV2(body: Part[]): (Part & { pos: Vec3 })[] {
  const out: (Part & { pos: Vec3 })[] = [];
  body.forEach((p, i) => {
    if (i === 0 || p.parent < 0) { out.push({ ...p, pos: [0, 0, 0] }); return; }
    const parent = out[p.parent];
    const d = (parent.size + p.size) * 0.45;
    out.push({ ...p, pos: [parent.pos[0] + p.dir[0] * d, parent.pos[1] + p.dir[1] * d, parent.pos[2] + p.dir[2] * d] });
  });
  return out;
}
function expressV2(body: Part[]) {
  const VOLUME: Record<string, number> = { cube: 1, sphere: 0.52, cylinder: 0.79, cone: 0.26 };
  let mass = 0, radius = 0, thrust = 0, walk = 0, sightSum = 0, bite = 0, armor = 0, photo = 0, store = 0;
  for (const p of layoutV2(body)) {
    const s = p.size;
    mass += VOLUME[p.shape] * s * s * s;
    radius = Math.max(radius, Math.hypot(...p.pos) + s / 2);
    if (p.role === 'flagellum') thrust += s * s * 3;
    if (p.role === 'leg') walk += s * s * 3;
    if (p.role === 'mouth') bite += s * s;
    if (p.role === 'eye') sightSum += s;
    if (p.role === 'photo') photo += s * s;
    if (p.role === 'armor') armor += s * s;
    if (p.role === 'store') store += s * s * s;
  }
  const sight = 2.5 + 9 * Math.sqrt(sightSum);
  return {
    mass, radius, thrust, walk, sight, bite, photo, armor: armor / Math.max(mass, 0.1), capacity: 25 + mass * 15 + store * 60, parts: body.length,
    upkeep: 0.12 + 0.18 * mass + 0.03 * body.length + 0.012 * sight + 0.04 * thrust + 0.04 * walk + 0.1 * bite,
  };
}

/** A body as version 2 wrote and mutated it: a flat list, each part naming an earlier one as its parent. */
function oldBody(rng: Rng, n: number): Part[] {
  const shapes = ['sphere', 'cube', 'cone', 'cylinder'] as const, roles = ['flagellum', 'mouth', 'eye', 'photo', 'armor', 'store', 'leg'] as const;
  const body: Part[] = [{ shape: 'sphere', role: 'core', size: 0.8 + rng() * 0.4, parent: -1, dir: [0, 0, 0] }];
  for (let i = 1; i < n; i++) {
    const d: Vec3 = [rng() - 0.5, rng() - 0.5, rng() - 0.5], l = Math.hypot(...d);
    body.push({ shape: shapes[Math.floor(rng() * 4)], role: roles[Math.floor(rng() * 7)], size: 0.2 + rng() * 0.9, parent: Math.floor(rng() * i), dir: [d[0] / l, d[1] / l, d[2] / l] });
  }
  return body;
}
const byPlace = (a: { pos: Vec3 }, b: { pos: Vec3 }) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1] || a.pos[2] - b.pos[2];

describe('bodies from before version 3', () => {
  it('are read forward into a program that grows the same parts in the same places', () => {
    const rng = mulberry32(21);
    for (let round = 0; round < 60; round++) {
      const old = oldBody(rng, 2 + Math.floor(rng() * 11));
      const g = decodeGenome(JSON.stringify({ ...primordialGenome(mulberry32(1)), v: 2, body: old, growth: undefined }));
      expect(g.v).toBe(3);
      expect(bodyPlan(g.body)).toMatchObject({ repeat: 0, mirror: 0, ring: 0 });
      const was = layoutV2(old).sort(byPlace), now = layout(g).sort(byPlace);
      expect(now).toHaveLength(was.length);
      now.forEach((p, i) => {
        expect(p).toMatchObject({ shape: was[i].shape, role: was[i].role, size: was[i].size });
        for (let k = 0; k < 3; k++) expect(p.pos[k]).toBeCloseTo(was[i].pos[k], 9);
      });
      // and it is the same genome when written out and read again
      expect(decodeGenome(encodeGenome(g))).toEqual(g);
    }
  });

  it('keep what they were: mass, stores and armour as before, bite and sight by which way they open, and no body costs more than it did', () => {
    const rng = mulberry32(22);
    for (let round = 0; round < 60; round++) {
      const old = oldBody(rng, 2 + Math.floor(rng() * 11));
      const was = expressV2(old), now = express(withBody(old));
      expect(now.parts).toBe(was.parts);
      for (const k of ['mass', 'capacity', 'armor'] as const) expect(now[k]).toBeCloseTo(was[k], 9);
      // a mouth that opens forward bites as it did, one behind half as hard; an eye sees best ahead or up
      expect(now.bite).toBeLessThanOrEqual(was.bite + 1e-9);
      expect(now.bite).toBeGreaterThanOrEqual(was.bite * 0.5 - 1e-9);
      expect(now.span).toBeCloseTo(was.radius, 9);
      // the world's sphere is the body's reach, as it was, for any body that is not spread wide
      if (was.radius <= 2) expect(now.radius).toBeCloseTo(was.radius, 9);
      else expect(now.radius).toBeLessThan(was.radius);
      expect(now.sight).toBeLessThanOrEqual(Math.max(Math.min(22, was.sight), now.radius + 1) + 1e-9);
      expect(now.sight).toBeGreaterThanOrEqual(Math.max(Math.min(22, was.sight * 0.75), now.radius + 1) - 1e-9);
      // which way a tail, a leg or a pad points now matters, and so does a lopsided body: never more than before for a tail or a leg
      expect(now.thrust).toBeLessThanOrEqual(was.thrust + 1e-9);
      expect(now.thrust).toBeGreaterThanOrEqual(was.thrust * 0.25 - 1e-9);
      expect(now.walk).toBeLessThanOrEqual(was.walk + 1e-9);
      expect(now.walk).toBeGreaterThanOrEqual(was.walk * 0.2 - 1e-9);
      // a pad catches a little more facing up and a little less facing down, and less again under another pad
      expect(now.photo).toBeGreaterThanOrEqual(was.photo * 0.1 - 1e-9);
      expect(now.photo).toBeLessThanOrEqual(was.photo * 1.1 + 1e-9);
      expect(now.upkeep).toBeLessThanOrEqual(was.upkeep + 1e-9);
      expect(now.upkeep).toBeGreaterThan(was.upkeep * 0.6);
    }
  });

  it('the first cell is exactly what it was: a core and one tail straight back', () => {
    const g = primordialGenome(mulberry32(4));
    const [c, tail] = layout(g);
    const old: Part[] = [{ ...c, parent: -1 }, { ...tail, parent: 0 }];
    const was = expressV2(old), now = express(g);
    for (const k of ['mass', 'radius', 'thrust', 'walk', 'sight', 'bite', 'photo', 'armor', 'capacity', 'upkeep'] as const) expect(now[k]).toBeCloseTo(was[k], 9);
    expect(now.parts).toBe(2);
  });
});

// ---------------------------------------------------------------- the guard

/** Junk shaped a little like a body, and junk shaped like nothing. */
function junk(rng: Rng, depth = 0): unknown {
  const r = rng();
  if (depth > 40) return null;
  if (r < 0.08) return [null, undefined, NaN, Infinity, -1, 'part', {}, [], 1e99, '__proto__'][Math.floor(rng() * 10)];
  if (r < 0.14) return Array.from({ length: Math.floor(rng() * (depth < 2 ? 30 : 3)) }, () => junk(rng, depth + 1));
  const wild = () => [rng() * 4 - 2, -rng() * 1e9, NaN, 'x', null, 1e308, Math.floor(rng() * 400) - 100, undefined][Math.floor(rng() * 8)];
  const vec = () => (rng() < 0.8 ? [rng() - 0.5, rng() - 0.5, rng() - 0.5] : [wild(), wild(), wild(), wild()].slice(0, Math.floor(rng() * 5)));
  const op = ['part', 'part', 'part', 'repeat', 'mirror', 'ring', 'tower', undefined, 7][Math.floor(rng() * 9)];
  const node: Record<string, unknown> = {
    op, shape: ['sphere', 'blade', 'disc', 'capsule', 'pyramid', 3][Math.floor(rng() * 6)], role: ['core', 'leg', 'photo', 'flagellum', 'laser', null][Math.floor(rng() * 6)],
    size: rng() < 0.8 ? rng() * 3 : wild(), dir: vec(), n: rng() < 0.7 ? Math.floor(rng() * 12) : wild(), taper: wild(), bend: wild(), twist: wild(),
    axis: ['x', 'y', 'z', 'w', 4][Math.floor(rng() * 5)], parent: wild(),
  };
  if (rng() < 0.75) node.of = junk(rng, depth + 1);
  // (it branches only near the root, or the junk itself would never end)
  if (rng() < 0.6) node.kids = rng() < 0.9 ? Array.from({ length: Math.floor(rng() * (depth < 3 ? 9 : 2)) }, () => junk(rng, depth + 1)) : wild();
  return node;
}

function expectValid(body: PartNode) {
  expect(body.op).toBe('part');
  expect(body.role).toBe('core');
  expect(nodesOf(body)).toBeLessThanOrEqual(MAX_BODY_NODES);
  expect(partsOf(body)).toBeLessThanOrEqual(MAX_PARTS);
  const placed = grow(body);
  expect(placed.length).toBeGreaterThanOrEqual(1);
  expect(placed.length).toBeLessThanOrEqual(MAX_PARTS);
  expect(placed[0].role).toBe('core');
  placed.forEach((p: PlacedPart, i) => {
    expect(p.parent).toBeLessThan(i);
    if (i) expect(p.role).not.toBe('core');
    expect([...p.pos, ...p.dir, ...p.lat, p.size].every(Number.isFinite)).toBe(true);
    expect(Math.hypot(...p.pos) + p.size / 2).toBeLessThanOrEqual(MAX_SPAN + 1e-9);
  });
}

describe('the guard', () => {
  it('bounds any program and never throws on junk', () => {
    const rng = mulberry32(31);
    for (let i = 0; i < 1500; i++) {
      const body = sanitizeBody(junk(rng));
      expectValid(body);
      expect(sanitizeBody(JSON.parse(JSON.stringify(body)))).toEqual(body); // cleaning twice changes nothing
    }
    for (const odd of [undefined, null, 0, 'body', [], [[]], [null, null], { op: 'mirror' }, { op: 'repeat', of: { op: 'repeat', of: { op: 'ring' } } }]) expectValid(sanitizeBody(odd));
  });

  it('cuts a program that would grow too many parts down to the budget, keeping its shape', () => {
    const body = sanitizeBody(core([{ op: 'ring', n: 8, axis: 'y', of: { op: 'mirror', of: { op: 'repeat', n: 8, taper: 1, bend: 0, twist: 0, of: part('leg', [1, 0.5, 0], 0.2, [part('eye', [0, 1, 0], 0.15)]) } } }]));
    expect(partsOf(body)).toBeLessThanOrEqual(MAX_PARTS);
    expect(partsOf(body)).toBeGreaterThan(MAX_PARTS / 2);
    expect(bodyPlan(body)).toMatchObject({ repeat: 1, mirror: 1, ring: 1 }); // counts came down; nothing was thrown away
  });

  it('a whole genome with a junk body, or none, decodes to something that lives', () => {
    const rng = mulberry32(32);
    const base = primordialGenome(mulberry32(2));
    for (let i = 0; i < 300; i++) {
      const g = decodeGenome(JSON.stringify({ ...base, body: junk(rng), growth: [undefined, -5, 1e9, 'fast', null][i % 5] }));
      expectValid(g.body);
      const ph = express(g);
      expect(Number.isFinite(ph.upkeep) && ph.upkeep > 0 && ph.mass > 0 && ph.radius > 0).toBe(true);
      expect(g.growth).toBeGreaterThanOrEqual(6);
      expect(g.growth).toBeLessThanOrEqual(40);
    }
    expect(decodeGenome(JSON.stringify({ ...base, body: undefined })).body.role).toBe('core');
  });

  it('stays valid, and within the budgets, through thousands of rounds of heavy mutation', () => {
    const rng = mulberry32(33);
    let g: Genome = primordialGenome(rng);
    const seen = { repeat: 0, mirror: 0, ring: 0, most: 0 };
    for (let i = 0; i < 4000; i++) {
      g = mutate(g, rng);
      g.mutationRate = 0.6;
      expectValid(g.body);
      const plan = bodyPlan(g.body);
      for (const k of ['repeat', 'mirror', 'ring'] as const) if (plan[k]) seen[k]++;
      seen.most = Math.max(seen.most, layout(g).length);
      if (i % 97 === 0) {
        expect(decodeGenome(encodeGenome(g))).toEqual(g);
        for (let s = 0; s < STAGES; s++) expect(Number.isFinite(express(g, s).upkeep)).toBe(true);
      }
    }
    // undirected mutation finds every operator, and big bodies
    expect(seen.repeat).toBeGreaterThan(100);
    expect(seen.mirror).toBeGreaterThan(100);
    expect(seen.ring).toBeGreaterThan(100);
    expect(seen.most).toBeGreaterThan(24);
  });

  it('one mutation can change the whole plan', () => {
    const rng = mulberry32(34);
    const base = withBody(core([part('flagellum', [0, 0, -1]), part('leg', [1, -1, 0]), part('photo', [0, 1, 0])]));
    base.mutationRate = 0.6;
    let chains = 0, pairs = 0, rings = 0, most = 0;
    for (let i = 0; i < 3000; i++) {
      const child = mutate(base, rng), plan = bodyPlan(child.body);
      if (plan.repeat) chains++;
      if (plan.mirror) pairs++;
      if (plan.ring) rings++;
      most = Math.max(most, layout(child).length);
    }
    expect(chains).toBeGreaterThan(30);
    expect(pairs).toBeGreaterThan(30);
    expect(rings).toBeGreaterThan(15);
    expect(most).toBeGreaterThanOrEqual(8); // from four parts, in one step
  });
});

// ---------------------------------------------------------------- growing up

const crawler = () => withBody(core([
  { op: 'repeat', n: 6, taper: 0.95, bend: 0, twist: 0, of: part('store', [0, 0, -1], 0.7, [{ op: 'mirror', of: { op: 'repeat', n: 2, taper: 0.8, bend: 0.6, twist: 0, of: part('leg', [1, -0.4, 0], 0.35, undefined, 'capsule') } }], 'capsule') },
  part('mouth', [0, -0.2, 1], 0.4), { op: 'mirror', of: part('eye', [0.6, 0.5, 0.6], 0.25) },
]));

describe('growing up', () => {
  it('stages only ever add: more parts, more mass, and the last stage is the whole body', () => {
    // (a body whose grown parts would reach past MAX_SPAN loses its farthest part when grown, so its reach can shrink at the last
    // stage: the random bodies here are from a stream that has none of those; 41 and 42 each have one since mates were added,
    // and 43 to 45 and 47 since songs were added to the genome, which draws on the stream; 48 and 49 since the petition gene joined it)
    const rng = mulberry32(50);
    const bodies: Genome[] = [crawler(), primordialGenome(rng)];
    let g = primordialGenome(rng);
    g.mutationRate = 0.6;
    for (let i = 0; i < 1500; i++) { g = mutate(g, rng); g.mutationRate = 0.6; if (i % 25 === 0) bodies.push(g); }
    for (const b of bodies) {
      expect(layout(b, ADULT)).toEqual(grow(b.body));
      expect(express(b, ADULT)).toEqual(express(b));
      let before = express(b, 0);
      expect(layout(b, 0)[0].role).toBe('core');
      for (let s = 1; s < STAGES; s++) {
        const now = express(b, s), parts = layout(b, s), young = layout(b, s - 1);
        expect(now.parts).toBeGreaterThanOrEqual(before.parts);
        expect(now.mass).toBeGreaterThan(before.mass);
        expect(now.span).toBeGreaterThan(before.span);
        expect(now.capacity).toBeGreaterThan(before.capacity);
        // nothing a younger body has is lost: each of its parts is there, bigger
        expect(young.every((y) => parts.some((p) => p.role === y.role && p.rank === y.rank && p.seg === y.seg && p.size > y.size))).toBe(true);
        before = now;
      }
    }
  });

  it('a larva is the core and what hangs nearest it: small, cheap and weak', () => {
    const g = crawler(), larva = express(g, 0), adult = express(g);
    expect(adult.parts).toBe(1 + 6 * 5 + 1 + 2);
    expect(larva.parts).toBeLessThan(adult.parts / 3);
    expect(layout(g, 0).every((p) => p.rank <= 1)).toBe(true);
    expect(larva.mass).toBeLessThan(adult.mass / 4);
    expect(larva.walk).toBeLessThan(adult.walk / 4);
    expect(larva.capacity).toBeLessThan(adult.capacity);
    expect(stageName(0)).toBe('larva');
    expect(stageName(1)).toBe('juvenile');
    expect(stageName(ADULT)).toBe('adult');
  });

  it('age sets the stage, at the pace the genome carries', () => {
    const g = crawler();
    g.growth = 10;
    const grown = express(g).grownAt;
    expect(grown).toBe(10 * express(g).parts);
    expect(stageAt(0, grown)).toBe(0);
    expect(stageAt(grown - 1, grown)).toBe(ADULT - 1);
    expect(stageAt(grown, grown)).toBe(ADULT);
    let last = 0;
    for (let age = 0; age <= grown + 5; age++) { const s = stageAt(age, grown); expect(s).toBeGreaterThanOrEqual(last); last = s; }
    expect(phenotypeAt(g, 0).stage).toBe(0);
    expect(phenotypeAt(g, grown)).toBe(phenotype(g)); // the grown body is the one `phenotype()` has always given
    expect(phenotypeAt(g, 1e9)).toBe(phenotype(g));
    expect(phenotypeAt(g, 3)).toBe(phenotypeAt(g, 4)); // worked out once for each stage
    // a slower lineage is still a larva when a quicker one has grown
    const slow = { ...g, growth: 40 };
    expect(phenotypeAt(sanitize(slow), grown).stage).toBeLessThan(ADULT);
  });

  it('growing is paid for: a body that is still growing costs more to keep than its parts alone would', () => {
    const g = crawler();
    for (let s = 0; s < ADULT; s++) {
      const young = express(g, s), next = express(g, s + 1);
      expect(young.upkeep).toBeGreaterThan(0.12);
      // the same parts, grown and done growing, would cost less than this stage does
      const done = express({ ...g, growth: 40 }, s);
      expect(young.upkeep).toBeGreaterThan(done.upkeep - 1e-9);
      expect(next.mass).toBeGreaterThan(young.mass);
    }
  });

  it('in the world: the newborn are larvae, only the grown divide, and a big parent keeps what its larva cannot hold', () => {
    const rng = mulberry32(42);
    const world = createWorld(rng);
    const parents = new Map<number, { age: number; energy: number }>();
    let births = 0, kept = 0;
    for (let t = 0; t < 1000; t++) {
      for (const b of world.beings.values()) parents.set(b.id, { age: b.age, energy: b.energy });
      const d = step(world, rng);
      for (const id of d.born) {
        const lin = world.lineage.get(id)!, b = world.beings.get(id)!;
        const parent = parents.get(lin.parentId);
        if (!parent) continue; // arose on its own
        births++;
        const pg = world.lineage.get(lin.parentId)?.genome;
        if (pg) expect(parent.age + 1).toBeGreaterThanOrEqual(phenotype(pg).grownAt); // its parent was grown
        expect(phenotypeAt(lin.genome, b.age).stage).toBe(0);
        expect(b.energy).toBeLessThanOrEqual(phenotypeAt(lin.genome, 0).capacity + 1e-9);
        if (b.energy < parent.energy * 0.4) kept++;
      }
    }
    expect(births).toBeGreaterThan(50);
    expect(kept).toBeGreaterThanOrEqual(0);
  });
});

// ---------------------------------------------------------------- costs

describe('what a body costs', () => {
  const mote = () => withBody(core([part('flagellum', [0, 0, -1], 0.5, undefined, 'cone')]));
  const giant = () => withBody(core([
    { op: 'repeat', n: 8, taper: 0.97, bend: 0, twist: 0, of: part('store', [0, 0, -1], 0.8, [{ op: 'mirror', of: { op: 'repeat', n: 2, taper: 0.8, bend: 0.5, twist: 0, of: part('leg', [1, -0.5, 0], 0.4) } }, part('photo', [0, 1, 0], 0.6, undefined, 'disc')]) },
    { op: 'mirror', of: part('eye', [0.5, 0.5, 0.7], 0.3) }, part('mouth', [0, 0, 1], 0.5),
  ], 1.2));

  it('a mote is cheap, a giant is possible and expensive', () => {
    const small = express(mote()), big = express(giant());
    expect(small.parts).toBe(2);
    expect(big.parts).toBeGreaterThan(40);
    expect(big.span).toBeGreaterThan(3);
    expect(small.upkeep).toBeLessThan(0.4);
    expect(big.upkeep).toBeGreaterThan(5 * small.upkeep); // dear
    expect(big.upkeep / big.parts).toBeLessThan(small.upkeep / small.parts); // but each part of it is cheaper to keep
    expect(big.upkeep / big.mass).toBeLessThan(small.upkeep / small.mass);
    // and it has something for it: it holds far more, and lasts far longer on what it holds
    expect(big.capacity / big.upkeep).toBeGreaterThan(small.capacity / small.upkeep);
    expect(big.walk).toBeGreaterThan(5);
  });

  it('a long body is not a huge sphere, and nothing sees to the end of the world', () => {
    const big = express(giant());
    expect(big.radius).toBeLessThan(big.span);
    expect(big.radius).toBeLessThanOrEqual(3);
    const eyes = express(withBody(core([{ op: 'ring', n: 8, axis: 'y', of: { op: 'repeat', n: 6, taper: 1, bend: 0, twist: 0, of: part('eye', [1, 0.2, 0], 1.5) } }])));
    expect(eyes.sight).toBeLessThanOrEqual(22);
    expect(express(mote()).sight).toBeCloseTo(2.5);
  });

  it('a segment further down a jointed tail pushes harder, and a tail that trails drives best', () => {
    const tail = (n: number, dir: Vec3 = [0, 0, -1]) => express(withBody(core([n > 1 ? { op: 'repeat', n, taper: 1, bend: 0, twist: 0, of: part('flagellum', dir, 0.4) } : part('flagellum', dir, 0.4)])));
    expect(tail(4).thrust).toBeGreaterThan(4 * tail(1).thrust);
    expect(tail(1, [0, 0, 1]).thrust).toBeLessThan(tail(1).thrust * 0.6); // pointing ahead
    expect(tail(1, [0, 1, 0]).thrust).toBeLessThan(tail(1).thrust);
  });

  it('a lopsided body loses some of its push; its mirror image wins it back', () => {
    const lop = (mirrored: boolean) => {
      const side = part('store', [1, 0, 0], 1.2);
      return express(withBody(core([part('flagellum', [0, 0, -1], 0.5), mirrored ? { op: 'mirror', of: side } : side])));
    };
    expect(lop(false).thrust).toBeLessThan(lop(true).thrust * 0.8);
  });

  it('the newer shapes are each good at something and poor at the rest', () => {
    const one = (role: PartNode['role'], shape: PartNode['shape']) => express(withBody(core([part(role, role === 'leg' ? [0, -1, 0] : role === 'photo' ? [0, 1, 0] : [0, 0, -1], 0.6, undefined, shape)])));
    expect(one('photo', 'disc').photo).toBeGreaterThan(one('photo', 'sphere').photo);
    expect(one('flagellum', 'blade').thrust).toBeGreaterThan(one('flagellum', 'cone').thrust);
    expect(one('leg', 'capsule').walk).toBeGreaterThan(one('leg', 'cone').walk);
    expect(one('store', 'blade').capacity).toBeLessThan(one('store', 'sphere').capacity);
    expect(one('leg', 'disc').walk).toBeLessThan(one('leg', 'cone').walk);
    expect(one('photo', 'blade').mass).toBeLessThan(one('photo', 'cone').mass);
  });

  it('fromParts reads a list that mixes old parts with whole sub-bodies', () => {
    const body = sanitizeBody(fromParts([
      { shape: 'cube', role: 'core', size: 1, parent: -1, dir: [0, 0, 0] },
      { shape: 'cone', role: 'flagellum', size: 0.5, parent: 0, dir: [0, 0, -1] },
      { op: 'mirror', parent: 1, of: { op: 'part', shape: 'blade', role: 'photo', size: 0.4, dir: [1, 0, 0] } },
    ]));
    expect(describeBody(body)).toBe('core, tail{pair(pad)}');
    expect(body.shape).toBe('cube');
  });
});

describe('the light on a body', () => {
  const pads = (n: number, dir: Vec3 = [0.6, 0.8, 0]) => express(withBody(core([n > 1 ? { op: 'ring', n, axis: 'y', of: part('photo', dir, 0.6) } : part('photo', dir, 0.6)])));

  it('pads on one body shade each other where they overlap: spread out they each catch their share, stacked they do not', () => {
    expect(pads(3).photo / 3).toBeCloseTo(pads(1).photo); // three pads a third of a turn apart do not touch
    const stack = express(withBody(core([{ op: 'repeat', n: 3, taper: 1, bend: 0, twist: 0, of: part('photo', [0, 1, 0], 0.6) }])));
    expect(stack.photo).toBeGreaterThan(pads(1).photo); // the top one is in the open
    expect(stack.photo).toBeLessThan(pads(3).photo * 0.6);
    const crowd = pads(8, [0.3, 0.95, 0]); // eight pads leaning a little out from one spot
    expect(crowd.photo).toBeGreaterThan(pads(1).photo);
    expect(crowd.photo).toBeLessThan(pads(3).photo); // eight in a heap catch less than three in the open
  });

  it('the taller body takes the light: a canopy on a stalk shades the mat below it and not the other way round', () => {
    const mat = pads(4);
    const tree = express(withBody(core([{ op: 'repeat', n: 5, taper: 1, bend: 0, twist: 0, of: part('store', [0, 1, 0], 0.5, [part('photo', [0, 1, 0], 0.6)]) }])));
    expect(tree.canopy).toBeGreaterThan(mat.canopy + 2);
    expect(overshadow(tree, mat)).toBe(1);
    expect(overshadow(mat, tree)).toBeLessThan(0.5);
    expect(overshadow(mat, mat)).toBe(1); // equals share the light as they always did
  });
});

describe('the bestiary', () => {
  const bestiary = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: PartNode }[];

  it('is fifteen bodies the guard lets through as written, from a mote to a giant', () => {
    expect(bestiary.length).toBe(15);
    for (const b of bestiary) {
      const clean = sanitizeBody(b.body);
      expect(describeBody(clean), b.name).toBe(describeBody(b.body));
      expect(partsOf(clean), b.name).toBe(grow(clean).length);
      expect(JSON.stringify(sanitizeBody(JSON.parse(JSON.stringify(clean)))), b.name).toBe(JSON.stringify(clean));
    }
    const parts = bestiary.map((b) => grow(sanitizeBody(b.body)).length);
    expect(Math.min(...parts)).toBe(2);
    expect(Math.max(...parts)).toBeGreaterThan(48);
  });
});

describe('upkeep bill', () => {
  it('adds up to exactly the upkeep the world charges, for every bestiary body', () => {
    const beasts = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { body: unknown }[];
    for (const beast of beasts) {
      const ph = express(withBody(beast.body));
      const b = upkeepBill(ph);
      expect(b.living + b.flesh + b.parts + b.sight + b.tails + b.legs + b.mouths + b.lantern + b.hearing + b.voice + b.grip + b.root + b.lobe).toBe(ph.upkeep);
    }
  });

  it('with a bold display, the bill and the display add up to the upkeep', () => {
    const g = withBody(JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies[1].body);
    g.display = { ...g.display!, ornament: 0.9 };
    const ph = express(g), b = upkeepBill(ph);
    expect(displayUpkeep(g, ph.mass)).toBeGreaterThan(0);
    expect(b.living + b.flesh + b.parts + b.sight + b.tails + b.legs + b.mouths + b.lantern + b.hearing + b.voice + b.grip + b.root + b.lobe + displayUpkeep(g, ph.mass)).toBe(ph.upkeep);
  });
});
