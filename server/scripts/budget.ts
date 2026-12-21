/**
 * The performance budget: does one tick of the world still fit? Run it before merging any change to the rules.
 *   npm run budget                                  # a copy of the live world, read from the live database
 *   npm run budget -- --from snapshot.json          # or a saved copy (rows as in SQL, see scripts/variety.ts)
 *   npm run budget -- --ticks 300 --warm 100 --budget 70 --server https://…
 *
 * It runs `--warm` ticks, then times `--ticks` more, and fails (exit 1) when the mean tick takes longer than
 * `--budget` ms. The budget is for Node on a laptop or this sandbox: the live server has run 1.05 to 1.3 times
 * slower, and its limit is 100 ms (ten ticks a second), so 75 here leaves it about a fifth to spare.
 * See docs/world/PERFORMANCE.md.
 */
import { readFileSync } from 'node:fs';
import { asPieceShape, census, decodeGenome, mulberry32, sanitizeRecipe, step, type World } from '../src/sim/index';

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const ticks = Number(opt('ticks', '300'));
const warm = Number(opt('warm', '100'));
const budget = Number(opt('budget', '75'));
const server = opt('server', 'https://spacetimedb-production-69a3ff2f.up.railway.app');
const from = opt('from', '');

type Rows = Record<string, Record<string, unknown>[]>;

/** The live tables as rows, by plain SQL (anonymous reads are allowed). */
async function live(): Promise<Rows> {
  const out: Rows = {};
  for (const table of ['world', 'being', 'genome', 'food', 'piece', 'site']) {
    const res = await fetch(`${server}/v1/database/continuum/sql`, { method: 'POST', body: `select * from ${table}` });
    if (!res.ok) throw new Error(`${table}: ${res.status} ${await res.text()}`);
    const [{ schema, rows }] = (await res.json()) as [{ schema: { elements: { name: { some?: string } }[] }; rows: unknown[][] }];
    const names = schema.elements.map((e) => e.name.some ?? '');
    // (an option or a one-field value comes as an object of one key: take what is inside)
    const plain = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 1 ? Object.values(v)[0] : v);
    out[table] = rows.map((r) => Object.fromEntries(names.map((n, i) => [n, plain(r[i])])));
  }
  return out;
}

/** A world from rows (bonds and minds are left out: they form again in the warm-up). */
function worldOf(j: any): World {
  const m = j.world[0];
  const w: World = {
    meta: { tick: m.tick, nextId: m.next_id, ventPhase: m.vent_phase, milestones: JSON.parse(m.milestones), maxGeneration: m.max_generation, maxParts: m.max_parts },
    beings: new Map(), lineage: new Map(), food: new Map(), pieces: new Map(), sites: new Map(), designs: new Map(), bonds: new Map(),
  };
  for (const g of j.genome) w.lineage.set(g.being_id, { beingId: g.being_id, parentId: g.parent_id, generation: g.generation, born: g.born, genome: decodeGenome(g.dna) });
  for (const b of j.being) {
    if (!w.lineage.has(b.id)) continue;
    w.beings.set(b.id, { id: b.id, x: b.x, y: b.y, z: b.z, energy: b.energy, vx: 0, vy: 0, vz: 0, age: Math.max(0, m.tick - w.lineage.get(b.id)!.born) });
  }
  for (const id of [...w.lineage.keys()]) if (!w.beings.has(id)) w.lineage.delete(id);
  for (const f of j.food) w.food.set(f.id, { id: f.id, x: f.x, y: f.y, z: f.z, energy: f.energy });
  for (const p of j.piece) {
    w.pieces.set(p.id, { id: p.id, shape: asPieceShape(p.shape), x: p.x, y: p.y, z: p.z, qx: p.qx, qy: p.qy, qz: p.qz, qw: p.qw, sx: p.sx, sy: p.sy, sz: p.sz, hue: p.hue, builderId: p.builder_id, placed: p.placed, restsOn: p.rests_on });
  }
  for (const s of j.site) {
    const recipe = sanitizeRecipe(JSON.parse(s.recipe));
    if (!recipe) continue;
    w.sites.set(s.id, { id: s.id, x: s.x, z: s.z, yaw: s.yaw, hue: s.hue, founderId: s.founder_id, founded: s.founded, recipe, progress: s.progress, funded: s.funded, lastWorked: s.last_worked, done: s.done, pieceIds: JSON.parse(s.piece_ids) });
  }
  return w;
}

const rows = from ? JSON.parse(readFileSync(from, 'utf8')) : await live();
const world = worldOf(rows);
const rng = mulberry32(1);
for (let i = 0; i < warm; i++) step(world, rng);
const times: number[] = [];
for (let i = 0; i < ticks; i++) {
  const t = performance.now();
  step(world, rng);
  times.push(performance.now() - t);
}
const sorted = [...times].sort((a, b) => a - b);
const mean = times.reduce((a, b) => a + b, 0) / times.length;
const p90 = sorted[Math.floor(sorted.length * 0.9)];
const c = census(world);
const pass = mean <= budget;
console.log(`${pass ? 'PASS' : 'OVER BUDGET'}: a tick takes ${mean.toFixed(1)} ms on average (90% under ${p90.toFixed(1)} ms), budget ${budget} ms`);
console.log(JSON.stringify({ pass, mean: +mean.toFixed(1), p90: +p90.toFixed(1), budget, beings: world.beings.size, pieces: world.pieces.size, bonds: world.bonds.size, food: world.food.size, census: c }));
process.exit(pass ? 0 : 1);
