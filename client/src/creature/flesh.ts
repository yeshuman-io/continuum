/**
 * An Emergent in detail: the body its genome grows, as one continuous skin.
 *
 * anatomy.ts turns the parts into soft volumes that run into each other. Here
 * the surface of them all is found on a grid (surface nets), given the relief
 * that belongs to its shape (plates, folds, rings, a crest), coloured with the
 * lineage's pigments, and told how much open space is round each point, so
 * creases are dark. The finer relief (scales, pores, wrinkles) is drawn by the
 * shader (skinShader.ts), so a body needs no more points than its shape does.
 *
 * The result carries the animation values the plain body does, so both move
 * the same way. `cells` sets how fine the grid is: the same body can be grown
 * for close to and for further off.
 */
import * as THREE from 'three';
import { ADULT, type Genome } from '@sim';
import { clay, type Coat, type Volume } from './anatomy';
import { FORM, FORM_NAMES, type FormName } from './form';
import { pack } from './pack';
import type { Skin } from './skin';

/** Cells along the longest side of a body: close to, further off, from afar, and from so far that it is a few pixels across. */
export const NEAR_CELLS = 130, MID_CELLS = 56, FAR_CELLS = 20, LEAST_CELLS = 11;
/** Cells in a block: whole blocks far from any surface are skipped, and each block knows which volumes are near it. */
const BLOCK = 6;

// ---------------------------------------------------------------- noise

const hash = (x: number, y: number, z: number, k: number) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), s = (t: number) => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j), w = s(z - k);
  const l = (a: number, b: number, t: number) => a + (b - a) * t, at = (a: number, b: number, c: number) => hash(i + a, j + b, k + c, 1);
  return l(l(l(at(0, 0, 0), at(1, 0, 0), u), l(at(0, 1, 0), at(1, 1, 0), u), v), l(l(at(0, 0, 1), at(1, 0, 1), u), l(at(0, 1, 1), at(1, 1, 1), u), v), w);
}
/** A scatter of points, one a cell: how far the edge of a point's own ground is (0 on the edge), and a number of its own. */
const scute = { edge: 0, own: 0 };
function scutes(x: number, y: number, z: number): typeof scute {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let near = 9, next = 9, own = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    const dx = i + a + 0.15 + 0.7 * hash(i + a, j + b, k + c, 2) - x, dy = j + b + 0.15 + 0.7 * hash(i + a, j + b, k + c, 3) - y, dz = k + c + 0.15 + 0.7 * hash(i + a, j + b, k + c, 4) - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < near) { next = near; near = d; own = hash(i + a, j + b, k + c, 5); } else if (d < next) next = d;
  }
  scute.edge = Math.sqrt(next) - Math.sqrt(near);
  scute.own = own;
  return scute;
}
const rise = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- volumes

/** Distance from a point to one volume (about right near its surface, which is where it matters), and how far along it. */
const hit = { d: 0, t: 0.5 };
function toVolume(v: Volume, x: number, y: number, z: number): typeof hit {
  const px = x - v.a.x, py = y - v.a.y, pz = z - v.a.z;
  if (v.form === 'length') {
    const ax = v.b.x - v.a.x, ay = v.b.y - v.a.y, az = v.b.z - v.a.z;
    const t = Math.min(1, Math.max(0, (px * ax + py * ay + pz * az) / (ax * ax + ay * ay + az * az + 1e-12)));
    let qx = px - ax * t, qy = py - ay * t, qz = pz - az * t;
    hit.t = t;
    if (v.press) { const k = (qx * v.press.x + qy * v.press.y + qz * v.press.z) * (v.flat - 1); qx += v.press.x * k; qy += v.press.y * k; qz += v.press.z * k; hit.d = (Math.sqrt(qx * qx + qy * qy + qz * qz) - v.radius(t)) / Math.max(1, v.flat * 0.8); return hit; }
    hit.d = Math.sqrt(qx * qx + qy * qy + qz * qz) - v.radius(t);
    return hit;
  }
  const e = v.axes[0]!, f = v.axes[1]!, g = v.axes[2]!, h = v.half;
  const u = px * e.x + py * e.y + pz * e.z, w = px * f.x + py * f.y + pz * f.z, s = px * g.x + py * g.y + pz * g.z;
  hit.t = Math.min(1, Math.max(0, w / (2 * h.y) + 0.5));
  if (v.form === 'box') {
    const round = 0.5 * Math.min(h.x, h.y, h.z), a = Math.abs(u) - h.x + round, b = Math.abs(w) - h.y + round, c = Math.abs(s) - h.z + round;
    hit.d = Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - round;
    return hit;
  }
  const k = Math.sqrt((u / h.x) ** 2 + (w / h.y) ** 2 + (s / h.z) ** 2), l = Math.sqrt((u / (h.x * h.x)) ** 2 + (w / (h.y * h.y)) ** 2 + (s / (h.z * h.z)) ** 2);
  hit.d = l > 1e-6 ? (k * (k - 1)) / l : -Math.min(h.x, h.y, h.z);
  return hit;
}

/** The distance to all the volumes run together, less the hollows. `thin` keeps what is thinner than the grid from vanishing. */
function blend(volumes: readonly Volume[], hollows: readonly Volume[], x: number, y: number, z: number, thin: number): number {
  let d = 1e3;
  for (const v of volumes) {
    const h0 = toVolume(v, x, y, z), e = h0.d - (thin > 0 && v.form === 'length' ? Math.max(0, thin - v.radius(h0.t)) : 0), k = v.melt, h = Math.max(0, k - Math.abs(d - e)) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  for (const v of hollows) {
    const e = -toVolume(v, x, y, z).d, k = v.melt, h = Math.max(0, k - Math.abs(d - e)) / k;
    d = Math.max(d, e) + h * h * k * 0.25;
  }
  return d;
}

interface Surface { points: number[]; index: number[]; near(x: number, y: number, z: number): readonly Volume[]; cell: number }

/** The surface of the volumes: points, the triangles between them, and which volumes are near any place on it. */
function surface(volumes: Volume[], hollows: Volume[], cells: number): Surface {
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate();
  for (const v of volumes) for (const c of [v.a, v.b]) { const out = v.widest + v.melt * 0.4; lo.min(c.clone().subScalar(out)); hi.max(c.clone().addScalar(out)); } // (volumes that melt together swell a little beyond either)
  const span = hi.clone().sub(lo), cell = Math.max(span.x, span.y, span.z) / cells;
  lo.subScalar(cell * 3); hi.addScalar(cell * 3);
  const nb = [0, 1, 2].map((k) => Math.ceil((hi.getComponent(k) - lo.getComponent(k)) / cell / BLOCK)) as [number, number, number];
  const nx = nb[0] * BLOCK + 1, ny = nb[1] * BLOCK + 1, nz = nb[2] * BLOCK + 1, thin = cell * 0.8;
  const field = new Float32Array(nx * ny * nz).fill(1e3), reach = (BLOCK * cell * Math.sqrt(3)) / 2, wide = Math.max(...volumes.map((v) => v.melt));
  const live: number[] = [], lists: (Volume[] | undefined)[] = new Array(nb[0] * nb[1] * nb[2]);
  for (let bz = 0; bz < nb[2]; bz++) for (let by = 0; by < nb[1]; by++) for (let bx = 0; bx < nb[0]; bx++) {
    // which volumes could matter in this block
    const cx = lo.x + (bx + 0.5) * BLOCK * cell, cy = lo.y + (by + 0.5) * BLOCK * cell, cz = lo.z + (bz + 0.5) * BLOCK * cell;
    const close: Volume[] = [];
    let least = Infinity;
    for (const v of volumes) { const d = toVolume(v, cx, cy, cz).d; least = Math.min(least, d); if (d < reach * 1.3 + Math.max(v.melt, 0.4 * wide) + thin) close.push(v); }
    const cut = hollows.filter((h) => toVolume(h, cx, cy, cz).d < reach * 1.4 + h.melt);
    if (!close.length || least > reach * 1.3 + wide + thin) continue;
    if (least < -reach * 1.6 - wide && !cut.length) { fillBlock(field, nx, ny, bx, by, bz); continue; }
    lists[(bz * nb[1] + by) * nb[0] + bx] = close;
    live.push(bx, by, bz);
    for (let k = 0; k <= BLOCK; k++) for (let j = 0; j <= BLOCK; j++) for (let i = 0; i <= BLOCK; i++) {
      const at = (bz * BLOCK + k) * nx * ny + (by * BLOCK + j) * nx + bx * BLOCK + i;
      if (field[at] !== 1e3 && field[at] !== -1e3) continue;
      field[at] = blend(close, cut, lo.x + (bx * BLOCK + i) * cell, lo.y + (by * BLOCK + j) * cell, lo.z + (bz * BLOCK + k) * cell, thin);
    }
  }
  // one point in each cell the surface passes through, and a face across each edge it cuts
  const points: number[] = [], index: number[] = [], of = new Int32Array(nx * ny * nz).fill(-1);
  const f = field, sy = nx, sz = nx * ny;
  const point = (x: number, y: number, z: number): number => {
    const key = z * sz + y * sy + x, had = of[key]!;
    if (had >= 0) return had;
    let px = 0, py = 0, pz = 0, n = 0;
    for (let e = 0; e < 12; e++) {
      const axis = e >> 2, p = e & 1, q = (e >> 1) & 1;
      const ax = axis === 0 ? 0 : axis === 1 ? q : p, ay = axis === 1 ? 0 : axis === 2 ? q : p, az = axis === 2 ? 0 : axis === 0 ? q : p;
      const at = key + ax + ay * sy + az * sz, u = f[at]!, v = f[at + (axis === 0 ? 1 : axis === 1 ? sy : sz)]!;
      if (u < 0 === v < 0) continue;
      const t = u / (u - v);
      px += ax + (axis === 0 ? t : 0); py += ay + (axis === 1 ? t : 0); pz += az + (axis === 2 ? t : 0); n++;
    }
    n ||= 1;
    points.push(lo.x + (x + px / n) * cell, lo.y + (y + py / n) * cell, lo.z + (z + pz / n) * cell);
    return (of[key] = points.length / 3 - 1);
  };
  const steps = [1, sy, sz], back = [0, 0, 0], c = [0, 0, 0];
  const corner = (u: number, v: number, du: number, dv: number) => { back[0] = c[0]!; back[1] = c[1]!; back[2] = c[2]!; back[u]! -= du; back[v]! -= dv; return point(back[0]!, back[1]!, back[2]!); };
  for (let l = 0; l < live.length; l += 3) for (let k = 0; k < BLOCK; k++) for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) {
    c[0] = live[l]! * BLOCK + i; c[1] = live[l + 1]! * BLOCK + j; c[2] = live[l + 2]! * BLOCK + k;
    const at = c[2]! * sz + c[1]! * sy + c[0]!, inside = f[at]! < 0;
    for (let axis = 0; axis < 3; axis++) {
      if (f[at + steps[axis]!]! < 0 === inside) continue;
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      if (!c[u] || !c[v]) continue;
      const p = corner(u, v, 1, 1), q = corner(u, v, 0, 1), r = corner(u, v, 0, 0), s = corner(u, v, 1, 0);
      if (inside) index.push(p, q, r, p, r, s); else index.push(p, r, q, p, s, r);
    }
  }
  const size = BLOCK * cell;
  return {
    points, index, cell,
    near(x, y, z) { const a = Math.floor((x - lo.x) / size), b = Math.floor((y - lo.y) / size), d = Math.floor((z - lo.z) / size); return (a >= 0 && b >= 0 && d >= 0 && a < nb[0] && b < nb[1] && d < nb[2] && lists[(d * nb[1] + b) * nb[0] + a]) || volumes; },
  };
}

function fillBlock(field: Float32Array, nx: number, ny: number, bx: number, by: number, bz: number) {
  for (let k = 0; k <= BLOCK; k++) for (let j = 0; j <= BLOCK; j++) for (let i = 0; i <= BLOCK; i++) {
    const at = (bz * BLOCK + k) * nx * ny + (by * BLOCK + j) * nx + bx * BLOCK + i;
    if (field[at] === 1e3) field[at] = -1e3;
  }
}

// ---------------------------------------------------------------- relief worked into the shape

const relief = { out: 0, light: 1, within: 0 };
function wear(shape: Coat['shape'], size: number, t: number, x: number, y: number, z: number, sk: Skin): typeof relief {
  const s = Math.min(1.2, size);
  let out = 0, light = 1, within = 0;
  if (shape === 'scutes') {
    const p = scutes((x * 3.6) / s, (y * 3.6) / s, (z * 3.6) / s), up = rise(0, 0.2, p.edge);
    out = s * (0.045 * up + 0.03 * rise(0.1, 0.8, p.edge) + 0.02 * (p.own - 0.5) * up); light = (0.42 + 0.58 * up) * (0.82 + 0.36 * p.own);
  } else if (shape === 'folds') {
    const f = Math.abs(noise((x * 5) / s, (y * 5) / s, (z * 5) / s) - 0.5) * 2, g = rise(0.02, 0.3, f);
    out = s * 0.07 * (g - 0.5); light = 0.45 + 0.6 * g; within = 1 - g;
  } else if (shape === 'lobes') {
    const p = scutes((x * 2.3) / s, (y * 2.3) / s, (z * 2.3) / s), up = rise(0, 0.6, p.edge);
    out = s * 0.05 * up; light = 0.8 + 0.25 * up; within = up;
  } else if (shape === 'ring') {
    const ring = Math.sin(t * Math.PI * 2 * Math.round(4 + 5 * sk.ribs));
    out = 0.016 * s * sk.ribs * ring * (1 - t * 0.7); light = 1 + 0.12 * sk.ribs * ring;
  } else if (shape === 'ribs') {
    const ring = Math.sin(t * Math.PI * 2 * 5);
    out = 0.035 * s * ring; light = 0.85 + 0.25 * ring; within = 0.5 + 0.5 * ring;
  } else if (shape === 'cords') {
    const cord = Math.abs(noise((x * 9) / s, (y * 3) / s, (z * 9) / s) - 0.5) * 2;
    out = 0.03 * s * cord; light = 0.7 + 0.4 * cord;
  }
  relief.out = out; relief.light = light; relief.within = within;
  return relief;
}

/** How long growing bodies has taken, by kind of work, for tuning. */
export const fleshCost = { surface: 0, paint: 0 };

/** A body in detail, ready for the same material as the plain one. */
export function fleshGeometry(genome: Genome, stage = ADULT, cells = NEAR_CELLS): THREE.BufferGeometry {
  const t0 = performance.now();
  const { volumes, hollows, extras, skin: sk, grip } = clay(genome, stage, cells >= 100 ? 1 : cells >= 40 ? 0.4 : cells >= 16 ? 0.1 : 0.05), { points, index, near, cell } = surface(volumes, hollows, cells), n = points.length / 3;
  const t1 = performance.now();
  const total = n + extras.count, data = Object.fromEntries(FORM_NAMES.map((k) => [k, new Float32Array(total * FORM[k])])) as Record<FormName, Float32Array>;
  data.position.set(points);
  const normals = (upTo: number) => {
    const p = data.position, o = data.normal;
    o.fill(0, 0, n * 3);
    for (let k = 0; k < upTo; k += 3) {
      const a = index[k]! * 3, b = index[k + 1]! * 3, c = index[k + 2]! * 3;
      const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const q of [a, b, c]) { o[q]! += x; o[q + 1]! += y; o[q + 2]! += z; }
    }
    for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(o[i]!, o[i + 1]!, o[i + 2]!) || 1; o[i]! /= l; o[i + 1]! /= l; o[i + 2]! /= l; }
  };
  normals(index.length);

  /** How open the space in front of a point is, 0 (shut in) to 1: how much nearer the body is than a flat surface would leave it. */
  const open = (x: number, y: number, z: number, nx: number, ny: number, nz: number): number => {
    let shut = 0, w = 1;
    for (let k = 1; k <= 4; k++) { const d = 0.055 * k * k * 0.55 + cell * 0.6, px = x + nx * d, py = y + ny * d, pz = z + nz * d; shut += (w * Math.max(0, d - blend(near(px, py, pz), hollows, px, py, pz, 0))) / d; w *= 0.72; }
    return Math.max(0.05, 1 - shut * 0.52);
  };

  const smooth = data.normal.slice(), d: number[] = [], t: number[] = [], pig = sk.pigments, gut = pig.flesh.clone().multiplyScalar(0.55);
  for (let i = 0; i < n; i++) {
    const x = points[i * 3]!, y = points[i * 3 + 1]!, z = points[i * 3 + 2]!, sx = smooth[i * 3]!, sy = smooth[i * 3 + 1]!, sz = smooth[i * 3 + 2]!, list = near(x, y, z);
    let best = list[0]!, least = Infinity;
    for (let k = 0; k < list.length; k++) { const h = toVolume(list[k]!, x, y, z); d[k] = h.d; t[k] = h.t; if (h.d < least) { least = h.d; best = list[k]!; } }
    const m = best.motion;
    // the back is dark and the belly pale, by which way the skin faces and how high it sits, with an uneven edge
    const facing = rise(-0.62, 0.42, sy + 0.55 * (noise(x * 2.3, y * 2.3, z * 2.3) - 0.5) + 0.12 * y);
    let sum = 0, r = 0, g = 0, b = 0, glow = 0, rough = 0, soft = 0, out = 0, light = 0, within = 0, cover = 0, leather = 0, plate = 0, along = 0, wave = 0, moving = 0;
    for (let k = 0; k < list.length; k++) {
      const q = list[k]!, over = (d[k]! - least) / (0.3 * q.melt + 0.008);
      if (over > 5) continue;
      const f = Math.exp(-over), c = q.coat, run = q.run[0] + (q.run[1] - q.run[0]) * t[k]!, tip = c.tip ? rise(0.35, 1, run) : 0;
      sum += f;
      const mixIn = (a: number, e: number, o: number | undefined) => { const v = e + (a - e) * facing; return o === undefined ? v : v + (o - v) * tip; };
      r += f * mixIn(c.back.r, c.belly.r, c.tip?.r); g += f * mixIn(c.back.g, c.belly.g, c.tip?.g); b += f * mixIn(c.back.b, c.belly.b, c.tip?.b);
      glow += f * c.glow; rough += f * c.roughness; soft += f * c.soft * (1 - tip);
      cover += f * c.cover; leather += f * c.leather; plate += f * c.plate;
      const e = wear(c.shape, q.size, t[k]!, x, y, z, sk);
      out += f * e.out; light += f * e.light; within += f * e.within;
      if (q.motion.kind === m.kind && q.motion.phase === m.phase && q.motion.wavePhase === m.wavePhase) { along += f * (q.motion.t0 + q.motion.dt * run); wave += f * (q.motion.u0 + q.motion.du * run); moving += f; }
    }
    let inner = 0;
    for (const h of hollows) inner = Math.max(inner, 1 - rise(0, 0.05 * h.size, toVolume(h, x, y, z).d));
    // a crest along the back of a bold lineage: a row of low spines
    const mid = Math.exp(-((x / (0.05 + 0.04 * best.size)) ** 2)) * rise(0.55, 0.95, sy) * (best.coat.soft > 0.4 ? 1 : 0);
    out = (out / sum + 0.1 * Math.min(1, best.size) * sk.crest * mid * (0.4 + 0.6 * Math.abs(Math.sin(z * 11)))) * (1 - inner);
    light = Math.max(0.15, light / sum);
    const o = open(x, y, z, sx, sy, sz), i3 = i * 3, i4 = i * 4;
    r = (r / sum) * light; g = (g / sum) * light; b = (b / sum) * light;
    // pigment lies thicker in folds and thinner where skin is stretched
    const deep = 1 - 0.25 * (1 - o);
    data.color[i3] = (r + (gut.r - r) * inner) * deep; data.color[i3 + 1] = (g + (gut.g - g) * inner) * deep; data.color[i3 + 2] = (b + (gut.b - b) * inner) * deep;
    data.position[i3]! += sx * out; data.position[i3 + 1]! += sy * out; data.position[i3 + 2]! += sz * out;
    data.aTissue[i3] = (glow / sum) * (0.25 + 0.9 * (within / sum)) * (1 - inner); data.aTissue[i3 + 1] = (rough / sum) * (1 - inner) + 0.16 * inner; data.aTissue[i3 + 2] = best.coat.follows;
    data.aSoft[i] = (soft / sum) * (1 - inner);
    data.aRest[i4] = x; data.aRest[i4 + 1] = y; data.aRest[i4 + 2] = z; data.aRest[i4 + 3] = 0;
    data.aCover[i4] = (cover / sum) * (1 - inner); data.aCover[i4 + 1] = (leather / sum) * (1 - inner); data.aCover[i4 + 2] = (plate / sum) * (1 - inner); data.aCover[i4 + 3] = o;
    data.aAnim[i4] = m.kind; data.aAnim[i4 + 1] = m.phase; data.aAnim[i4 + 2] = along / moving; data.aAnim[i4 + 3] = m.amp;
    data.aAxis[i3] = m.axis.x; data.aAxis[i3 + 1] = m.axis.y; data.aAxis[i3 + 2] = m.axis.z;
    data.aSwing[i3] = m.swing.x; data.aSwing[i3 + 1] = m.swing.y; data.aSwing[i3 + 2] = m.swing.z;
    data.aWave[i4] = wave / moving; data.aWave[i4 + 1] = m.waveAmp; data.aWave[i4 + 2] = m.wavePhase; data.aWave[i4 + 3] = 3.6;
    data.aWaveDir[i3] = m.wave.x; data.aWaveDir[i3 + 1] = m.wave.y; data.aWaveDir[i3 + 2] = m.wave.z;
  }
  normals(index.length);
  // the pieces set into it, shaded by the flesh round them
  for (const k of FORM_NAMES) data[k].set(extras.data[k], n * FORM[k]);
  for (let i = n; i < total; i++) {
    const p = data.position, q = data.normal, o = open(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!, q[i * 3]!, q[i * 3 + 1]!, q[i * 3 + 2]!);
    data.aCover[i * 4 + 3]! *= data.aRest[i * 4 + 3] === 3 ? 0.4 + 0.6 * o : o;
  }
  const all = new Uint32Array(index.length + extras.index.length);
  all.set(index);
  for (let i = 0; i < extras.index.length; i++) all[index.length + i] = extras.index[i]! + n;
  const whole = pack(data);
  whole.setIndex(new THREE.BufferAttribute(all, 1));
  whole.computeBoundingSphere();
  whole.computeBoundingBox();
  whole.userData.hide = index.length; // the skin comes first, then what is set into it (hair grows on the skin only)
  whole.userData.low = -whole.boundingBox!.min.y;
  whole.userData.grip = grip;
  if (cells >= 100 && sk.hair > 0) whole.userData.coat = fleshGeometry(genome, stage, MID_CELLS);
  fleshCost.surface += t1 - t0; fleshCost.paint += performance.now() - t1;
  return whole;
}
