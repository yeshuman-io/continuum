/**
 * Run the world headless and report what memory and goals are doing.
 *   npm run minds -- [--ticks 12000] [--seed 1] [--from snapshot.json] [--memory 0] [--every 2000]
 *
 * --memory 0 runs the same world with memory unused, for comparison.
 * --from starts from a copy of a live world (see scripts/variety.ts).
 * The last line is a JSON summary; `meanPop` and `meanLand` are means over the last two thirds of the run.
 */
import { readFileSync } from 'node:fs';
import {
  census, createWorld, decodeGenome, mindDials, mulberry32, onLand, phenotype, sanitizeRecipe, asPieceShape, step, variety, vividness, type World,
} from '../src/sim/index';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const ticks = Number(opt('ticks', '12000'));
const seed = Number(opt('seed', '1'));
const every = Number(opt('every', String(Math.max(1, Math.floor(ticks / 6)))));
mindDials.memory = Number(opt('memory', '1'));

const rng = mulberry32(seed);
function fromSnapshot(path: string): World {
  const j = JSON.parse(readFileSync(path, 'utf8'));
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

const from = opt('from');
const world = from ? fromSnapshot(from) : createWorld(rng);
let births = 0, deaths = 0, thoughts = 0;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, c) => a + c, 0) / xs.length : 0);

function report(i: number, ms: number) {
  const tick = world.meta.tick;
  const minds = [...world.beings.keys()].map((id) => world.minds?.get(id)).filter((m) => m !== undefined);
  const kinds: Record<string, number> = {};
  const goals: Record<string, number> = {};
  let places = 0;
  for (const m of minds) {
    for (const p of m.places) { kinds[p.kind] = (kinds[p.kind] ?? 0) + 1; places++; }
    if (m.goal) goals[m.goal.kind] = (goals[m.goal.kind] ?? 0) + 1;
  }
  const recall = mean([...world.lineage.values()].map((l) => l.genome.behaviour.recall));
  const fed = mean([...world.beings.values()].map((b) => b.energy / phenotype(world.lineage.get(b.id)!.genome).capacity));
  const squares = new Set([...world.beings.values()].map((b) => `${Math.floor(b.x / 20)}:${Math.floor(b.z / 20)}`)).size;
  const vivid = mean(minds.flatMap((m) => m.places.map((p) => vividness(p, tick))));
  const t = world.mindTally ?? { journeys: 0, arrived: 0, paid: 0, asked: 0, answered: 0 };
  const c = census(world), v = variety(world);
  const row = {
    t: i, pop: c.population, land: v.homes.land, fed: +fed.toFixed(2), ease: +mean(minds.map((m) => m.ease)).toFixed(2), squares,
    recall: +recall.toFixed(3), places: +(places / Math.max(1, minds.length)).toFixed(2), vivid: +vivid.toFixed(2), kinds, goals,
    journeys: t.journeys, arrived: t.arrived, paid: t.paid, asked: t.asked, births, deaths, guilds: +v.guildsEffective.toFixed(2),
    msPerTick: +(ms / i).toFixed(2),
  };
  console.log(JSON.stringify(row));
  return row;
}

const t0 = Date.now();
let last;
// population swings widely from minute to minute, so compare runs by its mean over the last two thirds
let popSum = 0, popN = 0, landSum = 0;
for (let i = 1; i <= ticks; i++) {
  const d = step(world, rng);
  if (i > ticks / 3 && i % 50 === 0) {
    popSum += world.beings.size; popN++;
    for (const b of world.beings.values()) if (onLand(b, world.lineage.get(b.id)!.genome)) landSum++;
  }
  births += d.born.length;
  deaths += d.died.length;
  thoughts += d.thoughtsChanged.length;
  for (const c of d.chronicle) if (c.kind === 'mind') console.log(`  [${c.tick}] ${c.text}`);
  if (i % every === 0 || i === ticks) last = report(i, Date.now() - t0);
}
console.log(JSON.stringify({ memory: mindDials.memory, seed, ticks, meanPop: Math.round(popSum / Math.max(1, popN)), meanLand: Math.round(landSum / Math.max(1, popN)), ...last }));
