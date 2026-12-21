/**
 * Building: beings lay free-form pieces that settle on the floor or on top of
 * other pieces, so structures grow out of many small acts.
 *
 * This is deliberately NOT a voxel grid. A piece has a continuous position, a
 * rotation (stored as a quaternion) and its own size on each axis. Each
 * lineage has a heritable building style (piece shape, proportions, how it
 * turns each piece and how closely it lines pieces up with the one below), so
 * architecture can evolve the same way bodies do.
 *
 * Scope of this first step (kept simple on purpose, see docs/petri-dish/BUILDING.md):
 *  - pieces only turn about the vertical axis (yaw); the quaternion is there so
 *    tilted pieces, arches and joints can come later without a table change.
 *  - a piece rests on the highest surface under its footprint and never
 *    topples: think mortar, not physics.
 *  - collision treats every piece as a box (a column is a box with w = d).
 */
import type { Vec3 } from './genome';

export const PIECE_SHAPES = ['block', 'column', 'pyramid', 'dome'] as const;
export type PieceShape = (typeof PIECE_SHAPES)[number];
/** Shapes a being drops free-form. Pyramids and domes only appear where a plan calls for them. */
export const STYLE_SHAPES = ['block', 'column'] as const;
/** Shapes with a round footprint: width and depth are the same. */
export const isRound = (shape: PieceShape) => shape === 'column' || shape === 'dome';
export const asPieceShape = (s: unknown): PieceShape => (PIECE_SHAPES.includes(s as PieceShape) ? (s as PieceShape) : 'block');

export interface Piece {
  id: number;
  shape: PieceShape;
  /** Centre of the piece. */
  x: number; y: number; z: number;
  /** Rotation as a unit quaternion. Only yaw is used for now. */
  qx: number; qy: number; qz: number; qw: number;
  /** Full size along the piece's own x, y, z axes. */
  sx: number; sy: number; sz: number;
  hue: number; // the builder's colour, so you can see who built what
  builderId: number;
  placed: number; // tick
  restsOn: number; // piece id it sits on, 0 = the floor
}

/** Largest half-diagonal of any piece footprint, for spatial queries. */
export const PIECE_REACH = 2.2;

export const yawOf = (p: Pick<Piece, 'qy' | 'qw'>) => 2 * Math.atan2(p.qy, p.qw);
export function yawQuat(yaw: number) {
  return { qx: 0, qy: Math.sin(yaw / 2), qz: 0, qw: Math.cos(yaw / 2) };
}

/** Point (world space) to the piece's local frame. */
function toLocal(p: Piece, x: number, y: number, z: number): Vec3 {
  const yaw = yawOf(p);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const dx = x - p.x, dz = z - p.z;
  // inverse of a rotation by `yaw` about +y
  return [c * dx - s * dz, y - p.y, s * dx + c * dz];
}

function toWorldDir(p: Piece, v: Vec3): Vec3 {
  const yaw = yawOf(p);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
}

/** Does the vertical line through (x, z) pass through the piece's footprint? */
export function covers(p: Piece, x: number, z: number, margin = 0): boolean {
  const l = toLocal(p, x, p.y, z);
  return Math.abs(l[0]) <= p.sx / 2 + margin && Math.abs(l[2]) <= p.sz / 2 + margin;
}

export const topOf = (p: Piece) => p.y + p.sy / 2;

/** The same distance as boxDistance's, without working out the way out (and without making anything: asked very often). */
export function boxGap(p: Piece, x: number, y: number, z: number): number {
  const yaw = yawOf(p);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const dx = x - p.x, dz = z - p.z;
  const q0 = Math.abs(c * dx - s * dz) - p.sx / 2, q1 = Math.abs(y - p.y) - p.sy / 2, q2 = Math.abs(s * dx + c * dz) - p.sz / 2;
  const outLen = Math.hypot(Math.max(q0, 0), Math.max(q1, 0), Math.max(q2, 0));
  if (outLen > 0) return outLen;
  return q0 > q1 ? (q0 > q2 ? q0 : q2) : q1 > q2 ? q1 : q2;
}

/**
 * Signed distance from a point to the piece's box (negative inside), plus the
 * outward direction to push a sphere out along.
 */
export function boxDistance(p: Piece, x: number, y: number, z: number): { dist: number; normal: Vec3 } {
  const l = toLocal(p, x, y, z);
  const h: Vec3 = [p.sx / 2, p.sy / 2, p.sz / 2];
  const q: Vec3 = [Math.abs(l[0]) - h[0], Math.abs(l[1]) - h[1], Math.abs(l[2]) - h[2]];
  const outside: Vec3 = [Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)];
  const outLen = Math.hypot(outside[0], outside[1], outside[2]);
  if (outLen > 0) {
    const n: Vec3 = [Math.sign(l[0]) * outside[0] / outLen, Math.sign(l[1]) * outside[1] / outLen, Math.sign(l[2]) * outside[2] / outLen];
    return { dist: outLen, normal: toWorldDir(p, n) };
  }
  // inside: leave through the nearest face
  const axis = q[0] > q[1] ? (q[0] > q[2] ? 0 : 2) : q[1] > q[2] ? 1 : 2;
  const n: Vec3 = [0, 0, 0];
  n[axis] = Math.sign(l[axis]) || 1;
  return { dist: q[axis], normal: toWorldDir(p, n) };
}

/**
 * Where a piece of this footprint comes to rest: the highest top among the
 * pieces under it (sampled at its centre and corners), or the ground
 * (`floor`: the height of the terrain there).
 */
export function restingPlace(
  candidates: Iterable<Piece>,
  x: number, z: number, yaw: number, sx: number, sz: number,
  floor = 0,
): { base: number; on: Piece | undefined } {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const pts: [number, number][] = [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
  let base = floor;
  let on: Piece | undefined;
  for (const p of candidates) {
    const top = topOf(p);
    if (top <= base) continue;
    for (const [u, v] of pts) {
      const lx = (u * sx) / 2 * 0.9, lz = (v * sz) / 2 * 0.9;
      const wx = x + c * lx + s * lz, wz = z - s * lx + c * lz;
      if (covers(p, wx, wz)) {
        base = top;
        on = p;
        break;
      }
    }
  }
  return { base, on };
}

/** Smallest difference between two angles, in (-pi, pi]. */
export function angleDiff(a: number, b: number) {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/**
 * Do two pieces occupy some of the same space? Both are treated as boxes
 * turned about the vertical axis. Pieces that merely touch (one resting on
 * another, or side by side) don't count: they must sink into each other by
 * more than `slack`.
 */
export function overlaps(a: Piece, b: Piece, slack = 0.05): boolean {
  if (Math.min(topOf(a), topOf(b)) - Math.max(a.y - a.sy / 2, b.y - b.sy / 2) <= slack) return false;
  const ya = yawOf(a), yb = yawOf(b);
  // separating axes: the two footprint directions of each box
  const axes: [number, number][] = [
    [Math.cos(ya), -Math.sin(ya)], [Math.sin(ya), Math.cos(ya)],
    [Math.cos(yb), -Math.sin(yb)], [Math.sin(yb), Math.cos(yb)],
  ];
  const dx = b.x - a.x, dz = b.z - a.z;
  const reach = (p: Piece, yaw: number, ax: number, az: number) =>
    (Math.abs(ax * Math.cos(yaw) - az * Math.sin(yaw)) * p.sx + Math.abs(ax * Math.sin(yaw) + az * Math.cos(yaw)) * p.sz) / 2;
  for (const [ax, az] of axes) {
    if (Math.abs(dx * ax + dz * az) >= reach(a, ya, ax, az) + reach(b, yb, ax, az) - slack) return false;
  }
  return true;
}
