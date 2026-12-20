import { describe, expect, it } from 'vitest';
import {
  boxDistance, census, covers, createWorld, mulberry32, overlaps, restingPlace, sanitize, step, topOf, yawOf, yawQuat,
  type Genome, type Piece,
} from '../src/sim/index';

const piece = (over: Partial<Piece>): Piece => ({
  id: 1, shape: 'block', x: 0, y: 0.5, z: 0, ...yawQuat(0), sx: 2, sy: 1, sz: 1,
  hue: 0.5, builderId: 1, placed: 0, restsOn: 0, ...over,
});

describe('building pieces', () => {
  it('rotate freely about the vertical axis', () => {
    const p = piece({ ...yawQuat(Math.PI / 2) });
    expect(yawOf(p)).toBeCloseTo(Math.PI / 2);
    // a 2 x 1 footprint turned 90 degrees is long along z, not x
    expect(covers(p, 0, 0.9)).toBe(true);
    expect(covers(p, 0.9, 0)).toBe(false);
  });

  it('measure distance to their surface, inside and out', () => {
    const p = piece({});
    expect(boxDistance(p, 0, 3, 0).dist).toBeCloseTo(2);
    expect(boxDistance(p, 0, 3, 0).normal[1]).toBeCloseTo(1);
    expect(boxDistance(p, 0, 0.5, 0).dist).toBeLessThan(0);
  });

  it('know when two of them would share space', () => {
    const a = piece({});
    expect(overlaps(a, piece({ id: 2, x: 1.5 }))).toBe(true);
    expect(overlaps(a, piece({ id: 2, x: 2.2 }))).toBe(false);
    expect(overlaps(a, piece({ id: 2, y: 1.5 }))).toBe(false); // resting on top is not overlapping
    expect(overlaps(a, piece({ id: 2, y: 1.2 }))).toBe(true);
    // turned a quarter, the long side no longer reaches
    expect(overlaps(a, piece({ id: 2, x: 1.7, z: 0, ...yawQuat(0) }))).toBe(true);
    expect(overlaps(a, piece({ id: 2, x: 1.7, z: 0, ...yawQuat(Math.PI / 2) }))).toBe(false);
    // corner to corner at 45 degrees: bounding boxes cross but the pieces don't
    expect(overlaps(piece({ sx: 1, sz: 1 }), piece({ id: 2, sx: 1, sz: 1, x: 1.15, z: 0, ...yawQuat(Math.PI / 4) }))).toBe(true);
    expect(overlaps(piece({ sx: 1, sz: 1 }), piece({ id: 2, sx: 1, sz: 1, x: 1.05, z: 1.05, ...yawQuat(Math.PI / 4) }))).toBe(false);
  });

  it('settle on the highest surface under their footprint', () => {
    const a = piece({ id: 1 });
    const b = piece({ id: 2, y: 1.5, ...yawQuat(0.7) });
    expect(restingPlace([a, b], 0, 0, 0, 1, 1).on?.id).toBe(2);
    expect(restingPlace([a, b], 0, 0, 0, 1, 1).base).toBeCloseTo(topOf(b));
    expect(restingPlace([a, b], 10, 10, 0, 1, 1)).toEqual({ base: 0, on: undefined });
  });

  it('come from a heritable style that old genomes get by default', () => {
    const g = sanitize({ hue: 0.2, body: [], behaviour: { seek: 1, flee: 0, hunt: 0, flock: 0, wander: 0.3, climb: 0, splitAt: 0.7 } } as unknown as Genome);
    expect(g.style.shape).toBe('block');
    expect(g.behaviour.build).toBeGreaterThan(0);
  });
});

describe('builders', () => {
  it('lay pieces that stack into structures, each resting exactly on the one below', () => {
    const rng = mulberry32(42);
    const world = createWorld(rng);
    for (let i = 0; i < 2500; i++) step(world, rng);
    const pieces = [...world.pieces.values()];
    expect(pieces.length).toBeGreaterThan(50);
    const stacked = pieces.filter((p) => p.restsOn);
    expect(stacked.length).toBeGreaterThan(10);
    for (const p of stacked) {
      const below = world.pieces.get(p.restsOn);
      if (below) expect(p.y - p.sy / 2).toBeCloseTo(topOf(below), 4);
    }
    expect(Math.max(...pieces.map(topOf))).toBeGreaterThan(2);
    expect(census(world).population).toBeGreaterThan(20);
  });
});
