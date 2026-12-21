/**
 * A piece of the live world, for the bench's behaviour lab: rows read from the live database (through its
 * anonymous SQL endpoint) made into a small `World` the way the module itself loads one (see dish.ts), around
 * one being, ready for a tank (`TankOptions.fork`). The page does the reading; this file only builds.
 */
import {
  asPieceShape, decodeGenome, decodeMind, groundAt, mindOf, sanitizeRecipe, SEA_LEVEL, type World,
} from '../sim/index';
import type { Arena, Fork } from './tank';

/** A row as the SQL endpoint gives it, with its column names made camelCase (`being_id` → `beingId`). */
export type Row = Record<string, unknown>;

/** What the page read from the live world for one fork. */
export interface LiveRows {
  world: Row; // the singleton world row
  beings: Row[];
  genomes: Row[];
  memories: Row[];
  food: Row[];
  pieces: Row[];
  sites: Row[];
  bonds: Row[];
}

/** How far the fence stands from the forked being: a piece 48 by 48. */
export const FORK_HALF = 24;

/** The box a fork takes around a point, as SQL bounds. */
export function forkBox(x: number, z: number, half = FORK_HALF) {
  return { x0: x - half, x1: x + half, z0: z - half, z1: z + half };
}

const num = (v: unknown) => Number(v);
const str = (v: unknown) => String(v ?? '');

/** Make the rows into a world and a fence around (x, z). Rows that can't be read are left out. */
export function forkFromRows(rows: LiveRows, x: number, z: number, half = FORK_HALF): Fork {
  const tick = num(rows.world.tick);
  let milestones: string[] = [];
  try { milestones = JSON.parse(str(rows.world.milestones)) as string[]; } catch { /* none */ }
  const world: World = {
    meta: { tick, nextId: num(rows.world.nextId), ventPhase: num(rows.world.ventPhase), milestones, maxGeneration: num(rows.world.maxGeneration), maxParts: num(rows.world.maxParts) },
    beings: new Map(), lineage: new Map(), food: new Map(), pieces: new Map(), sites: new Map(), designs: new Map(), bonds: new Map(),
    minds: new Map(), thoughts: new Map(),
  };
  for (const g of rows.genomes) {
    try {
      const id = num(g.beingId);
      world.lineage.set(id, { beingId: id, parentId: num(g.parentId), generation: num(g.generation), born: num(g.born), genome: decodeGenome(str(g.dna)) });
    } catch { /* unreadable genome: the being is left out */ }
  }
  // velocity isn't stored: beings start from rest, as after a reload of the live world
  for (const b of rows.beings) {
    const id = num(b.id), lin = world.lineage.get(id);
    if (!lin) continue;
    world.beings.set(id, { id, x: num(b.x), y: num(b.y), z: num(b.z), vx: 0, vy: 0, vz: 0, energy: num(b.energy), age: Math.max(0, tick - lin.born) });
  }
  for (const m of rows.memories) {
    const id = num(m.beingId), b = world.beings.get(id), lin = world.lineage.get(id);
    if (b && lin) world.minds!.set(id, decodeMind(str(m.mind), b, tick, mindOf(lin.genome).slots));
  }
  for (const bond of [...rows.bonds].sort((p, q) => num(p.id) - num(q.id))) {
    const a = num(bond.a), b = num(bond.b);
    if (world.beings.has(a) && world.beings.has(b)) world.bonds.set(num(bond.id), { id: num(bond.id), a, b, made: num(bond.made) });
  }
  const foodAt: [number, number, number][] = [];
  for (const f of rows.food) {
    const id = num(f.id);
    world.food.set(id, { id, x: num(f.x), y: num(f.y), z: num(f.z), energy: num(f.energy) });
    foodAt.push([num(f.x), num(f.y), num(f.z)]);
  }
  for (const p of rows.pieces) {
    const id = num(p.id);
    world.pieces.set(id, {
      id, shape: asPieceShape(p.shape), x: num(p.x), y: num(p.y), z: num(p.z), qx: num(p.qx), qy: num(p.qy), qz: num(p.qz), qw: num(p.qw),
      sx: num(p.sx), sy: num(p.sy), sz: num(p.sz), hue: num(p.hue), builderId: num(p.builderId), placed: num(p.placed), restsOn: num(p.restsOn),
    });
  }
  for (const s of rows.sites) {
    try {
      const recipe = sanitizeRecipe(JSON.parse(str(s.recipe)));
      if (!recipe) continue;
      const id = num(s.id);
      const pieceIds = JSON.parse(str(s.pieceIds)) as number[]; // (one per step of the plan; any laid outside the fence is simply missing here)
      world.sites.set(id, {
        id, x: num(s.x), z: num(s.z), yaw: num(s.yaw), hue: num(s.hue), founderId: num(s.founderId), founded: num(s.founded), recipe,
        progress: num(s.progress), funded: num(s.funded), lastWorked: num(s.lastWorked), done: num(s.done), pieceIds,
      });
    } catch { /* unreadable site: left out */ }
  }
  const ground = groundAt(x, z);
  const arena: Arena = {
    name: `around ${ground < SEA_LEVEL ? 'a spot in the sea' : 'a spot ashore'} at (${Math.round(x)}, ${Math.round(z)})`,
    about: 'a piece of the live world', x, z, half,
  };
  return { world, arena, foodAt, foodLevel: world.food.size };
}
