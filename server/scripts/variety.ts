/**
 * Run the world headless and report how varied life is, to compare rule changes.
 *   npm run variety -- [--ticks 40000] [--seed 1] [--calm] [--set dayTicks=1800 ...] [--raft adhesion=0 ...] [--from snapshot.json] [--save snapshot.json] [--every 4000]
 *
 * --calm runs the old unchanging world (endless noon, undying vents) for comparison.
 * --raft turns a dial of the rafts' rules (sim/raft.ts); `--raft adhesion=0` is the world before rafts.
 * --mate turns a dial of mating (sim/mate.ts); `--mate on=0` is the world before mates, where every young is a division.
 * --organ turns a dial of the later organs (sim/organs.ts); `--organ root=0` switches roots off, `--organ darkSight=1` lets eyes ignore darkness.
 * --voice turns a dial of voices and news (sim/song.ts); `--voice on=0` is the world before voices, `--voice chorus=0` a world without the dusk chorus.
 * --flight turns a dial of flight (sim/flight.ts); `--flight on=0` is the world before flight, where only floaters leave the water.
 * --shape turns a dial of self-shaping (sim/shape.ts); `--shape on=0` is the world before castes, designed young and grafts.
 * --petition turns a dial of petitions (sim/petition.ts); `--petition on=0` is the world before petitions, `--petition grantEvery=1500` lets grants come quickly.
 * --made turns a dial of the Made (sim/made.ts); `--made on=0` is the world before the Made, `--made fast=4` lets them come four times as quickly.
 * --from starts from a copy of a live world: a JSON file with the tables' rows
 *   ({ world, being, genome, food, piece, site }, column names as in SQL).
 * --save writes the world the run ends with to a file in that same form, to start another run from or to look at.
 * The last line is a JSON summary averaged over the final third of the run.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  asPieceShape, CALM, census, climate, createWorld, decodeGenome, duskAt, encodeGenome, flightCounts, flightRules, shapeRules, setShapeRules, petitionRules, setPetitionRules, madeRules, setMadeRules, madeVariety, type MadeRules, hueDistance, isKin, KIN_DISTANCE, mateRules, mulberry32, NEW_ORGANS, organRules, phenotype, phenotypeAt, planOf, raftRules, sanitizeRecipe, seasonName, setClimate, setFlightRules, setMateRules, setOrganRules, setRaftRules, setVoiceRules, step,
  sunAt, variety, ventsOf, voiceRules, type Climate, type FlightRules, type ShapeRules, type PetitionRules, type FlightState, type MateRules, type OrganRules, type RaftRules, type VoiceRules, type World,
} from '../src/sim/index';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const ticks = Number(opt('ticks', '40000'));
const seed = Number(opt('seed', '1'));
const every = Number(opt('every', String(Math.max(1, Math.floor(ticks / 12)))));
if (args.includes('--calm')) setClimate(CALM);
args.forEach((a, i) => {
  if (a !== '--set' && a !== '--raft' && a !== '--organ' && a !== '--mate' && a !== '--voice' && a !== '--flight' && a !== '--shape' && a !== '--petition' && a !== '--made') return;
  const [k, v] = args[i + 1].split('=');
  if (!(k in (a === '--set' ? climate : a === '--raft' ? raftRules : a === '--mate' ? mateRules : a === '--voice' ? voiceRules : a === '--flight' ? flightRules : a === '--shape' ? shapeRules : a === '--petition' ? petitionRules : a === '--made' ? madeRules : organRules))) throw new Error(`no such dial: ${k}`);
  if (a === '--set') setClimate({ [k]: Number(v) } as Partial<Climate>);
  else if (a === '--raft') setRaftRules({ [k]: Number(v) } as Partial<RaftRules>);
  else if (a === '--mate') setMateRules({ [k]: Number(v) } as Partial<MateRules>);
  else if (a === '--voice') setVoiceRules({ [k]: Number(v) } as Partial<VoiceRules>);
  else if (a === '--flight') setFlightRules({ [k]: Number(v) } as Partial<FlightRules>);
  else if (a === '--shape') setShapeRules({ [k]: Number(v) } as Partial<ShapeRules>);
  else if (a === '--petition') setPetitionRules({ [k]: Number(v) } as Partial<PetitionRules>);
  else if (a === '--made') setMadeRules({ [k]: Number(v) } as Partial<MadeRules>);
  else setOrganRules({ [k]: Number(v) } as Partial<OrganRules>);
});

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

/** The world as rows, the way `--from` reads it (bonds and minds are left out: they form again). */
function snapshotOf(w: World) {
  const m = w.meta;
  return {
    world: [{ tick: m.tick, next_id: m.nextId, vent_phase: m.ventPhase, milestones: JSON.stringify(m.milestones), max_generation: m.maxGeneration, max_parts: m.maxParts }],
    being: [...w.beings.values()].map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z, energy: b.energy })),
    genome: [...w.lineage.values()].map((l) => ({ being_id: l.beingId, parent_id: l.parentId, generation: l.generation, born: l.born, dna: encodeGenome(l.genome) })),
    food: [...w.food.values()],
    piece: [...w.pieces.values()].map((p) => ({ ...p, builder_id: p.builderId, rests_on: p.restsOn })),
    site: [...w.sites.values()].map((x) => ({ id: x.id, x: x.x, z: x.z, yaw: x.yaw, hue: x.hue, founder_id: x.founderId, founded: x.founded, recipe: JSON.stringify(x.recipe), progress: x.progress, funded: x.funded, last_worked: x.lastWorked, done: x.done, piece_ids: JSON.stringify(x.pieceIds) })),
  };
}
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

const from = opt('from');
const world = from ? fromSnapshot(from) : createWorld(rng);
const start = world.meta.tick;
console.log(`dials: ${JSON.stringify(climate)}`);
console.log(`rafts: ${JSON.stringify(raftRules)}`);
console.log(`organs: ${JSON.stringify(organRules)}`);
console.log(`mates: ${JSON.stringify(mateRules)}`);
console.log(`voices: ${JSON.stringify(voiceRules)}`);
console.log(`flight: ${JSON.stringify(flightRules)}`);
console.log(`shape: ${JSON.stringify(shapeRules)}`);
console.log(`petition: ${JSON.stringify(petitionRules)}`);
console.log(`made: ${JSON.stringify(madeRules)}`);
// shaping: how young born after the first third fare, by how they were made: designed or copied, and (in genomes with castes) grown as a caste or as the main body
// petitions: and (once a kind has been granted) as bearers of a granted kind or not
type Fate = 'designed' | 'copied' | 'caste' | 'main' | 'bearer' | 'other';
const fates = new Map<number, { kinds: Fate[]; kids: number }>();
const fared: Record<Fate, { age: number; kids: number }[]> = { designed: [], copied: [], caste: [], main: [], bearer: [], other: [] };
const designReasons: Record<string, number> = {};
const designSamples: string[] = [];
// flight: beings in the air by what they are doing, summed every tick (all run, and the final third), and the most up at once
const inAir = (): Record<FlightState, number> => ({ drift: 0, glide: 0, climb: 0, fly: 0, stall: 0 });
const airAll = inAir(), airTail = inAir(), airMost = inAir();
let tailTicks = 0;
const tail: ReturnType<typeof variety>[] = [];
const pops: number[] = [], lineages: number[] = [];
let beingTicks = 0;
// how long a line of big bodies lasts: for each being, how many generations of big bodies end in it
const bigLine = new Map<number, number>();
let longestBigLine = 0, bigBirths = 0;
const isBig = (id: number) => { const l = world.lineage.get(id); if (!l) return false; const ph = phenotype(l.genome); return ph.parts >= 15 && ph.span >= 3; };
let deaths = 0, births = 0, lowest = Infinity, rescues = 0;
// how far beings get in a life: where each was first seen, and how far from there it died
const firstSeen = new Map<number, [number, number]>();
for (const b of world.beings.values()) firstSeen.set(b.id, [b.x, b.z]);
const lastSeen = new Map<number, [number, number]>();
const travelled: number[] = [];
// building: pieces laid, structures begun and finished, and how much of the world's food lies by finished structures
let laid = 0, begun = 0, finished = 0;
const knownSites = new Set<number>(world.sites.keys());
const doneSites = new Set<number>([...world.sites.values()].filter((x) => x.done).map((x) => x.id));
const byStructures = () => {
  const done = [...world.sites.values()].filter((x) => x.done);
  let n = 0;
  for (const f of world.food.values()) if (done.some((x) => Math.hypot(f.x - x.x, f.z - x.z) < planOf(x).radius + 2)) n++;
  return n / Math.max(1, world.food.size);
};
const canBuild = () => {
  let plans = 0, fed = 0;
  for (const b of world.beings.values()) {
    const g = world.lineage.get(b.id)!.genome;
    if (!g.recipe) continue;
    plans++;
    if (b.energy > 0.4 * phenotype(g).capacity) fed++;
  }
  return { plans, fed };
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const foodShare: number[] = [], fedPlanners: number[] = [];
// what each young of two and each young of a division comes to: how many young it has before it dies (counted for beings born after the first third)
const kids = new Map<number, number>(), kindOf = new Map<number, 'two' | 'one'>();
const brood = { two: [] as number[], one: [] as number[] };
// the share of young born of two since the last report, from the world's running counts
let lastTally = { mated: 0, divided: 0 };
const matedShares: number[] = [];
const matedShare = (t: { mated: number; divided: number }) => {
  const mated = t.mated - lastTally.mated, all = mated + t.divided - lastTally.divided;
  lastTally = { mated: t.mated, divided: t.divided };
  return all ? mated / all : 0;
};
// voices: each being's founder (the first cell of its line, by its first parent), so a stranger that wears another line's colour can be told
// from a relative; who sang at each dusk against who could; and the words beings said
const root = new Map<number, number>();
for (const id of world.beings.keys()) root.set(id, id);
let duskSingers = new Set<number>(), duskCapable = 0, inDusk = false;
const participation: number[] = [];
const words: string[] = [];
let wordCount = 0;
/** Pairs of beings within sight of each other (10 units) that wear one colour but descend from different founders: how many a listener would turn away, and how many it lets in. */
const audit = () => {
  const bs = [...world.beings.values()];
  let mimics = 0, away = 0, kinPairs = 0, kinAway = 0;
  for (let a = 0; a < bs.length; a++) {
    const la = world.lineage.get(bs[a].id)!, pa = phenotypeAt(la.genome, bs[a].age);
    for (let c = 0; c < bs.length; c++) {
      if (a === c) continue;
      const o = bs[c];
      if (Math.abs(o.x - bs[a].x) > 10 || Math.abs(o.z - bs[a].z) > 10) continue;
      const lo = world.lineage.get(o.id)!;
      if (hueDistance(la.genome.hue, lo.genome.hue) >= KIN_DISTANCE) continue;
      const judged = isKin(la.genome, pa, lo.genome, phenotypeAt(lo.genome, o.age));
      if (root.get(bs[a].id) !== root.get(o.id)) { mimics++; if (!judged) away++; } else { kinPairs++; if (!judged) kinAway++; }
    }
  }
  return { mimics, away, kinPairs, kinAway };
};
const audits: ReturnType<typeof audit>[] = [];
const lastBorn = new Map<number, number>();
const faredOf = (k: Fate) => ({ n: fared[k].length, life: +mean(fared[k].map((f) => f.age)).toFixed(0), young: +mean(fared[k].map((f) => f.kids)).toFixed(2) });
const t0 = Date.now();
for (let i = 1; i <= ticks; i++) {
  if (i % 20 === 0) for (const b of world.beings.values()) lastSeen.set(b.id, [b.x, b.z]);
  const d = step(world, rng);
  beingTicks += world.beings.size;
  for (const id of d.born) {
    lastBorn.set(id, world.meta.tick);
    const pl = world.lineage.get(id);
    root.set(id, pl?.parentId ? root.get(pl.parentId) ?? pl.parentId : id);
    const b = world.beings.get(id);
    if (b) firstSeen.set(id, [b.x, b.z]);
    const ln = world.lineage.get(id);
    if (ln?.parentId) {
      for (const p of [ln.parentId, ln.genome.birth?.of]) if (p !== undefined && kids.has(p)) kids.set(p, kids.get(p)! + 1);
      if (i > ticks / 3) { kids.set(id, 0); kindOf.set(id, ln.genome.birth?.of ? 'two' : 'one'); }
    }
    if (ln?.parentId) {
      const parentFate = fates.get(ln.parentId);
      if (parentFate) parentFate.kids++;
      if (i > ticks / 3) {
        const kinds: Fate[] = [ln.genome.birth?.designed ? 'designed' : 'copied'];
        if (ln.genome.castes) kinds.push(ln.genome.caste ? 'caste' : 'main');
        if (world.grants?.some((g) => g.status === 'live')) kinds.push(phenotype(ln.genome).perks ? 'bearer' : 'other');
        fates.set(id, { kinds, kids: 0 });
      }
      const dz = ln.genome.birth?.designed;
      if (dz) { designReasons[dz.why] = (designReasons[dz.why] ?? 0) + 1; if (designSamples.length < 8) designSamples.push(`[${world.meta.tick}] #${id} by #${dz.by} (${dz.mind}): ${dz.why}`); }
    }
    if (isBig(id)) { bigBirths++; const run = (bigLine.get(world.lineage.get(id)!.parentId) ?? 0) + 1; bigLine.set(id, run); longestBigLine = Math.max(longestBigLine, run); }
  }
  for (const id of d.died) {
    const a = firstSeen.get(id), z = lastSeen.get(id);
    if (a && z && i > ticks / 3) travelled.push(Math.hypot(z[0] - a[0], z[1] - a[1]));
    firstSeen.delete(id); lastSeen.delete(id); root.delete(id);
    const fate = fates.get(id);
    if (fate) { const born = lastBorn.get(id) ?? world.meta.tick; for (const k of fate.kinds) fared[k].push({ age: world.meta.tick - born, kids: fate.kids }); fates.delete(id); }
    lastBorn.delete(id);
    if (kindOf.has(id)) { brood[kindOf.get(id)!].push(kids.get(id)!); kids.delete(id); kindOf.delete(id); }
    // (a line is looked up at birth, and a parent outlives the tick its child is born in; the dead are forgotten a little later)
    if (bigLine.size > 4000) for (const k of bigLine.keys()) { if (!world.beings.has(k)) bigLine.delete(k); }
  }
  laid += d.piecesAdded.length;
  for (const id of d.sitesChanged) {
    if (!knownSites.has(id)) { knownSites.add(id); begun++; }
    if (world.sites.get(id)?.done && !doneSites.has(id)) { doneSites.add(id); finished++; }
  }
  deaths += d.died.length;
  births += d.born.length;
  {
    const c = flightCounts(world);
    if (i > (ticks * 2) / 3) tailTicks++;
    for (const k of Object.keys(c) as FlightState[]) { airAll[k] += c[k]; if (i > (ticks * 2) / 3) airTail[k] += c[k]; airMost[k] = Math.max(airMost[k], c[k]); }
  }
  lowest = Math.min(lowest, world.beings.size);
  // the dusk chorus: who sang this dusk, against who could have (counted at its height)
  const dusk = duskAt(world.meta.tick, 0);
  if (dusk > 0) {
    inDusk = true;
    for (const c of world.organs?.calls ?? []) if (c.kind === 'song' && c.made === world.meta.tick) duskSingers.add(c.caller);
    if (dusk >= 1 && world.meta.tick % 10 === 0) {
      let n = 0;
      for (const b of world.beings.values()) { const g = world.lineage.get(b.id)!.genome; const ph = phenotypeAt(g, b.age); if ((ph.voice > 0 || ph.lantern > 0) && (g.song?.chorus ?? 0) > 0.02) n++; }
      duskCapable = Math.max(duskCapable, n);
    }
  } else if (inDusk) {
    inDusk = false;
    if (i > ticks / 3 && duskCapable) participation.push(duskSingers.size / duskCapable);
    duskSingers = new Set(); duskCapable = 0;
  }
  for (const c of d.chronicle) {
    if (c.kind === 'voice') { wordCount++; if (words.length < 6 || wordCount % 10 === 0) words.push(`[${c.tick}] ${c.text}`); console.log(`  [${c.tick}] ${c.text}`); }
    if (c.kind === 'extinction') rescues++;
    if (c.kind === 'shape' || c.kind === 'petition' || c.kind === 'made') console.log(`  [${c.tick}] ${c.text}`);
    if (c.kind === 'extinction' || c.kind === 'organ' || (c.kind === 'mind' && /lobe/.test(c.text)) || c.kind === 'land' || c.kind === 'raft' || c.kind === 'flight' || (c.kind === 'world' && !/^A vent|^Warm, rich|^Mid/.test(c.text))) console.log(`  [${c.tick}] ${c.text}`);
  }
  if (i % every === 0 || i === ticks) {
    const c = census(world), v = variety(world);
    const sun = sunAt(world.meta.tick, 0);
    const share = byStructures(), cb = canBuild();
    const au = audit();
    if (i > (ticks * 2) / 3) { audits.push(au); tail.push(v); matedShares.push((v.mates.tally.mated - lastTally.mated) / Math.max(1, v.mates.tally.mated + v.mates.tally.divided - lastTally.mated - lastTally.divided)); pops.push(c.population); lineages.push(c.species); foodShare.push(share); fedPlanners.push(cb.fed / Math.max(1, cb.plans)); }
    console.log(
      `t+${i} pop ${c.population} (land ${v.homes.land} surface ${v.homes.surface} mid ${v.homes.midwater} floor ${v.homes.floor}) gen ${c.maxGeneration} parts ${c.meanParts.toFixed(1)}` +
        ` | guilds ${v.guilds} eff ${v.guildsEffective.toFixed(2)} colours ${v.coloursEffective.toFixed(2)} disparity ${v.disparity.toFixed(3)} hunters ${(v.hunters * 100).toFixed(0)}%` +
        ` | ${seasonName(world.meta.tick, -60)} in the north, light ${sun.light.toFixed(2)}, vents ${ventsOf(world).filter((x) => x.vigour > 0).length}` +
        `\n     squares ${v.squares} (half of all beings in ${v.halfSquares}) crowd ${v.crowd} fed ${(v.fed * 100).toFixed(0)}% roam ${v.roam.toFixed(2)} (roamers ${(v.roamers * 100).toFixed(0)}%) land walkers ${v.landWalkers} food ${world.food.size}` +
        `\n     building: ${laid} pieces laid, ${begun} structures begun, ${finished} finished, ${[...world.sites.values()].filter((x) => !x.done).length} rising | ${cb.plans} carry a plan, ${cb.fed} of them fed enough to build | food by finished structures ${(share * 100).toFixed(0)}%` +
        `\n     ${v.top.map((g) => `${g.guild} ${(g.share * 100).toFixed(0)}%`).join(', ')}` +
        `\n     rafts ${v.rafts.rafts} (largest ${v.rafts.largest}, mean ${v.rafts.meanSize.toFixed(1)}; chain ${v.rafts.shapes.chain} ring ${v.rafts.shapes.ring} sheet ${v.rafts.shapes.sheet})` +
        ` pairs ${v.rafts.pairs} bonded ${(v.rafts.share * 100).toFixed(0)}% | genes: adhesion ${v.rafts.adhesion.toFixed(2)}, tissue ${v.rafts.tissue.bonded.toFixed(2)} bonded ${v.rafts.tissue.free.toFixed(2)} free` +
        `\n     bodies: parts ${v.bodies.meanParts.toFixed(1)} (most ${v.bodies.maxParts}), reach ${v.bodies.meanSpan.toFixed(2)} (most ${v.bodies.maxSpan.toFixed(1)}), sphere ${v.bodies.meanRadius.toFixed(2)}` +
        ` | chain ${pct(v.bodies.repeat)} pair ${pct(v.bodies.mirror)} ring ${pct(v.bodies.ring)} any ${pct(v.bodies.grown)} spiral ${pct(v.bodies.spiral)}` +
        ` | young ${pct(v.bodies.young)} (larvae ${pct(v.bodies.larvae)}), growth ${v.bodies.growth.toFixed(1)} ticks a part | big ${v.bodies.big} (${v.bodies.bigGrown} grown)` +
        `\n     plans ${v.bodies.plans} (${v.bodies.plansCommon} common, eff ${v.bodies.plansEffective.toFixed(2)}): ${v.bodies.topPlans.slice(0, 4).map((t) => `${t.plan} ${pct(t.share)}`).join(' | ')}` +
        `\n     organs: ${NEW_ORGANS.map((r) => { const c = v.organs.carriers[r]; return `${r} ${pct(c.share)}${c.share ? ` (${Object.entries(c.at).filter(([, k]) => k).map(([w, k]) => `${w} ${k}`).join(' ')})` : ''}`; }).join(', ')}` +
        `\n     aloft ${v.organs.aloft} rooted ${v.organs.rooted} | calls ${v.organs.tally.foodCalls} food ${v.organs.tally.alarms} alarm, answered ${v.organs.tally.answered}, heard ${v.organs.tally.heard} | carried ${v.organs.tally.carried} given ${v.organs.tally.given} eaten later ${v.organs.tally.eatenLater} | uprooted ${v.organs.tally.uprooted}` +
        ` | lobes ${pct(v.organs.lobes)} slots ${v.organs.slots.toFixed(2)} remembered ${v.organs.remembered.toFixed(2)} rungs ${v.organs.rungs.join('/')} asked ${v.organs.asked}` +
        `\n     mates: births of two ${pct(matedShare(v.mates.tally))} since last (${v.mates.tally.mated} of ${v.mates.tally.mated + v.mates.tally.divided} in all, ${v.mates.tally.hybrids} of two colours, ${v.mates.tally.waitedOut} waited out, ${v.mates.tally.passedOver} passed over)` +
        ` | mate gene ${v.mates.mate.toFixed(3)} (keenest lineage ${v.mates.mateLineageMax.toFixed(2)}, ${v.mates.keenLineages} over ${0.3}) | young had: of two ${mean(brood.two).toFixed(2)} (${brood.two.length}), of one ${mean(brood.one).toFixed(2)} (${brood.one.length}) | born of two ${pct(v.mates.bornOfTwo)} | hybrids ${v.mates.hybrids}, hybrid line ${v.mates.hybridLine} (longest ${v.mates.longestLine} gen)` +
        ` | ornament ${v.mates.ornament.toFixed(3)} (boldest lineage ${v.mates.boldestLineage.toFixed(2)}, ${v.mates.boldLineages} bold of ${v.mates.lineages}) choosy ${v.mates.choosy.toFixed(2)} bold liked ${v.mates.bold.toFixed(2)}` +
        ` | taste~pattern across ${v.mates.tastePatternAcross.toFixed(2)} within ${v.mates.tastePatternWithin.toFixed(2)}, bold~ornament ${v.mates.boldOrnamentAcross.toFixed(2)} | patterns ${v.mates.patterns} (eff ${v.mates.patternsEffective.toFixed(1)})` +
        `\n     voices: songs ${v.voices.songs} (${v.voices.songsCommon} common, eff ${v.voices.songsEffective.toFixed(1)}), colours of many songs ${v.voices.coloursOfManySongs}, songs of many colours ${v.voices.songsOfManyColours}` +
        ` | trust ${v.voices.trust.toFixed(2)} (most trusting lineage ${v.voices.trustLineageMax.toFixed(2)}) chorus ${v.voices.chorus.toFixed(2)} | can sing ${pct(v.voices.singers)} speakers ${v.voices.speakers}` +
        ` | sung ${v.voices.tally.sung}, participation ${pct(mean(participation))} | calls work ${v.voices.tally.calls.work} mate ${v.voices.tally.calls.mate} place ${v.voices.tally.calls.place} told ${v.voices.tally.told}` +
        ` | answered food ${v.voices.tally.answers.food} song ${v.voices.tally.answers.song} work ${v.voices.tally.answers.work} mate ${v.voices.tally.answers.mate}` +
        `\n     telling kin: turned away ${v.voices.tally.turnedAway} let in ${v.voices.tally.letIn} silent away ${v.voices.tally.silentAway} by song ${v.voices.tally.bySong} | unrelated in one colour ${au.mimics}, turned away ${au.away}; related ${au.kinPairs}, turned away ${au.kinAway}` +
        ` | known: ${v.voices.knowers} know ${v.voices.known.toFixed(1)}, learned fed ${v.voices.tally.learnedFed} bit ${v.voices.tally.learnedBit}, seen fed ${v.voices.tally.fedSeen} bit ${v.voices.tally.bitSeen}, unmasked ${v.voices.tally.bitUnmasked}, friends ${v.voices.tally.fedFriend}, repaid ${v.voices.tally.repaid}` +
        ` | words ${wordCount} (rules ${v.voices.tally.rulesWords}, waited ${v.voices.tally.waited}, model ${v.voices.tally.modelWords}) of ${JSON.stringify(v.voices.tally.told_of)}` +
        `\n     flight: in the air now ${Object.entries(v.flight.states).map(([k, n]) => `${k} ${n}`).join(' ')} | air-ticks so far ${Object.entries(airAll).map(([k, n]) => `${k} ${n}`).join(' ')}` +
        ` | winged ${pct(v.flight.winged)} (wing a unit of mass ${v.flight.wingedLoading.toFixed(2)}), mean wing ${v.flight.wing.toFixed(3)} | most-winged lineages ${v.flight.lineages.map((l) => `${l.hue} x${l.n} wing ${l.wing} load ${l.loading}`).join(', ')}` +
        ` | flights ${v.flight.tally.flights} glides ${v.flight.tally.glides} climbs ${v.flight.tally.climbs} sea>land ${v.flight.tally.seaToLand} land>sea ${v.flight.tally.landToSea} air kills ${v.flight.tally.airKills} longest ${v.flight.tally.longest.toFixed(0)} (${v.flight.tally.longestTicks} ticks) highest climb ${v.flight.tally.highest.toFixed(1)}` +
        `\n     shape: castes carried ${pct(v.shape.withCastes)}, grown as a caste ${pct(v.shape.asCaste)} | lineages of 2+ bodies ${v.shape.multiBody}, of 3+ ${v.shape.threeBody}: ${v.shape.lineages.map((l) => `${l.hue} x${l.n} [${l.bodies.join('/')}]`).join(', ')}` +
        ` | young by body ${v.shape.tally.bodies.join('/')} | designed ${v.shape.tally.designed} (rules ${v.shape.tally.byRules}, model ${v.shape.tally.byModel}, castes ${v.shape.tally.castes}, asked ${v.shape.tally.asked}) alive ${v.shape.designed} ${JSON.stringify(v.shape.tally.why)}` +
        ` | grafts ${JSON.stringify(v.shape.tally.graftOrgans)} foreign ${v.shape.tally.foreign} refused ${v.shape.tally.refused}, grafted alive ${v.shape.grafted} (${v.shape.graftsEach.toFixed(1)} each) | graft gene ${v.shape.graft.toFixed(3)} purists ${pct(v.shape.purists)} keen ${pct(v.shape.keen)}` +
        ` | young fared: designed ${JSON.stringify(faredOf('designed'))} copied ${JSON.stringify(faredOf('copied'))} caste ${JSON.stringify(faredOf('caste'))} main ${JSON.stringify(faredOf('main'))}` +
        `\n     petitions: ${v.petitions.tally.petitions} ${JSON.stringify(v.petitions.tally.byNeed)} | granted ${v.petitions.tally.granted} ${JSON.stringify(v.petitions.tally.grants)} denied ${v.petitions.tally.denied} beyond ${v.petitions.tally.beyond} (queue ${v.petitions.beyond}, asked ${v.petitions.beyondTimes}) model ${v.petitions.tally.byModel} open ${v.petitions.open}` +
        ` | kinds: ${v.petitions.grants.map((g) => `${g.name} (${g.primitive}, ${g.status}) ${pct(g.share)} of ${g.peoples} peoples, peak ${g.peak}${g.first ? '' : ', no first bearer'}`).join('; ') || 'none'}` +
        ` | first bearers ${v.petitions.tally.firstBearers} drawn ${JSON.stringify(Object.fromEntries(Object.entries(v.petitions.tally.drawn).map(([k, x]) => [k, Math.round(x ?? 0)])))} stung ${v.petitions.tally.stung} | gene ${v.petitions.gene.toFixed(3)} silent ${pct(v.petitions.silent)} keen ${pct(v.petitions.keen)}` +
        ` | young fared: bearers ${JSON.stringify(faredOf('bearer'))} others ${JSON.stringify(faredOf('other'))}` +
        `\n     made: ${madeLine()}`,
    );
  }
}
function madeLine() {
  const v = madeVariety(world), t = v.tally;
  return `plans ${t.plans}, woken ${t.woken} (${JSON.stringify(t.byKind)}), copies ${t.copied}, cores ${t.cores} | alive ${v.alive} ${JSON.stringify(v.byKind)} wild ${v.wild} frames rising ${v.frames} highest gen ${v.maxGen}` +
    ` | hauls ${t.hauls} shoves ${t.drove} young carried ${t.carried} on ${t.trips} trips | fallen ${t.fallen}, mean life ${v.meanLife} ticks, mean age now ${v.meanAge}`;
}
const save = opt('save');
if (save) writeFileSync(save, JSON.stringify(snapshotOf(world)));
console.log(JSON.stringify({
  seed, ticks, from: from ? start : 0, calm: args.includes('--calm'),
  guilds: +mean(tail.map((v) => v.guilds)).toFixed(2), guildsEffective: +mean(tail.map((v) => v.guildsEffective)).toFixed(2),
  colours: +mean(tail.map((v) => v.coloursEffective)).toFixed(2), disparity: +mean(tail.map((v) => v.disparity)).toFixed(3),
  hunters: +mean(tail.map((v) => v.hunters)).toFixed(3),
  squares: Math.round(mean(tail.map((v) => v.squares))), halfSquares: +mean(tail.map((v) => v.halfSquares)).toFixed(1), crowd: Math.round(mean(tail.map((v) => v.crowd))), fed: +mean(tail.map((v) => v.fed)).toFixed(2), roam: +mean(tail.map((v) => v.roam)).toFixed(2), roamers: +mean(tail.map((v) => v.roamers)).toFixed(2),
  landWalkers: Math.round(mean(tail.map((v) => v.landWalkers))),
  travelMedian: +(travelled.sort((a, b) => a - b)[Math.floor(travelled.length / 2)] ?? 0).toFixed(1), travelP90: +(travelled[Math.floor(travelled.length * 0.9)] ?? 0).toFixed(1),
  laid, begun, finished, foodByStructures: +mean(foodShare).toFixed(2), plannersFed: +mean(fedPlanners).toFixed(2),
  population: Math.round(mean(pops)), lowest, rescues, births, deaths,
  seconds: Math.round((Date.now() - t0) / 1000),
  // rafts, over the same final third
  generation: world.meta.maxGeneration, msPerTick: +((Date.now() - t0) / ticks).toFixed(2),
  bonded: +mean(tail.map((v) => v.rafts.share)).toFixed(3), rafts: +mean(tail.map((v) => v.rafts.rafts)).toFixed(1),
  largestRaft: Math.max(0, ...tail.map((v) => v.rafts.largest)), meanRaft: +mean(tail.map((v) => v.rafts.meanSize)).toFixed(1),
  chains: +mean(tail.map((v) => v.rafts.shapes.chain)).toFixed(1), rings: +mean(tail.map((v) => v.rafts.shapes.ring)).toFixed(1),
  sheets: +mean(tail.map((v) => v.rafts.shapes.sheet)).toFixed(1), adhesion: +mean(tail.map((v) => v.rafts.adhesion)).toFixed(3),
  // grown bodies, over the same final third (the most of anything is the most seen in it)
  colourLineages: +mean(lineages).toFixed(1),
  parts: +mean(tail.map((v) => v.bodies.meanParts)).toFixed(2), maxParts: Math.max(0, ...tail.map((v) => v.bodies.maxParts)),
  span: +mean(tail.map((v) => v.bodies.meanSpan)).toFixed(2), maxSpan: +Math.max(0, ...tail.map((v) => v.bodies.maxSpan)).toFixed(2),
  sphere: +mean(tail.map((v) => v.bodies.meanRadius)).toFixed(2),
  bodyChain: +mean(tail.map((v) => v.bodies.repeat)).toFixed(3), bodyPair: +mean(tail.map((v) => v.bodies.mirror)).toFixed(3), bodyRing: +mean(tail.map((v) => v.bodies.ring)).toFixed(3),
  bodyGrown: +mean(tail.map((v) => v.bodies.grown)).toFixed(3), bodySpiral: +mean(tail.map((v) => v.bodies.spiral)).toFixed(3),
  young: +mean(tail.map((v) => v.bodies.young)).toFixed(3), larvae: +mean(tail.map((v) => v.bodies.larvae)).toFixed(3),
  plans: +mean(tail.map((v) => v.bodies.plans)).toFixed(1), plansCommon: +mean(tail.map((v) => v.bodies.plansCommon)).toFixed(1), plansEffective: +mean(tail.map((v) => v.bodies.plansEffective)).toFixed(2),
  big: +mean(tail.map((v) => v.bodies.big)).toFixed(1), bigGrown: +mean(tail.map((v) => v.bodies.bigGrown)).toFixed(1), growth: +mean(tail.map((v) => v.bodies.growth)).toFixed(1),
  bigBirths, longestBigLine,
  // the later organs, over the same final third (counts of what they did are for the whole run)
  organs: Object.fromEntries(NEW_ORGANS.map((r) => [r, +mean(tail.map((v) => v.organs.carriers[r].share)).toFixed(3)])),
  organPlaces: Object.fromEntries(NEW_ORGANS.map((r) => [r, Object.fromEntries(Object.keys(tail[0]?.organs.carriers[r].at ?? {}).map((w) => [w, Math.round(mean(tail.map((v) => v.organs.carriers[r].at[w as 'air'])))]))])),
  aloft: +mean(tail.map((v) => v.organs.aloft)).toFixed(1), rooted: +mean(tail.map((v) => v.organs.rooted)).toFixed(1),
  organTally: world.organs?.tally ?? {},
  lobes: +mean(tail.map((v) => v.organs.lobes)).toFixed(3), slots: +mean(tail.map((v) => v.organs.slots)).toFixed(2), remembered: +mean(tail.map((v) => v.organs.remembered)).toFixed(2),
  asked: world.mindTally?.asked ?? 0,
  // mates and taste, over the same final third (the tally is for the whole run)
  matedBirths: +mean(matedShares).toFixed(3), mateGene: +mean(tail.map((v) => v.mates.mate)).toFixed(3), bornOfTwo: +mean(tail.map((v) => v.mates.bornOfTwo)).toFixed(3),
  hybrids: +mean(tail.map((v) => v.mates.hybrids)).toFixed(1), hybridLine: +mean(tail.map((v) => v.mates.hybridLine)).toFixed(1), longestHybridLine: Math.max(0, ...tail.map((v) => v.mates.longestLine)),
  ornament: +mean(tail.map((v) => v.mates.ornament)).toFixed(3), boldestLineage: +Math.max(0, ...tail.map((v) => v.mates.boldestLineage)).toFixed(2), boldLineages: +mean(tail.map((v) => v.mates.boldLineages)).toFixed(1),
  choosy: +mean(tail.map((v) => v.mates.choosy)).toFixed(3), boldLiked: +mean(tail.map((v) => v.mates.bold)).toFixed(3),
  tastePatternAcross: +mean(tail.map((v) => v.mates.tastePatternAcross)).toFixed(2), tastePatternWithin: +mean(tail.map((v) => v.mates.tastePatternWithin)).toFixed(2), boldOrnamentAcross: +mean(tail.map((v) => v.mates.boldOrnamentAcross)).toFixed(2),
  patterns: +mean(tail.map((v) => v.mates.patterns)).toFixed(1), patternsEffective: +mean(tail.map((v) => v.mates.patternsEffective)).toFixed(1),
  mateTally: world.mates?.tally ?? {},
  mateLineageMax: +Math.max(0, ...tail.map((v) => v.mates.mateLineageMax)).toFixed(2), keenLineages: +mean(tail.map((v) => v.mates.keenLineages)).toFixed(1),
  // young of two against young of a division, born after the first third and dead by the end: how many young each had, and how many such lives were counted
  broodOfTwo: +mean(brood.two).toFixed(3), broodOfOne: +mean(brood.one).toFixed(3), livesOfTwo: brood.two.length, livesOfOne: brood.one.length,
  usPerBeingTick: +((1000 * (Date.now() - t0)) / Math.max(1, beingTicks)).toFixed(1),
  // voices and news, over the same final third (the tally is for the whole run)
  songs: +mean(tail.map((v) => v.voices.songs)).toFixed(1), songsCommon: +mean(tail.map((v) => v.voices.songsCommon)).toFixed(1), songsEffective: +mean(tail.map((v) => v.voices.songsEffective)).toFixed(1),
  coloursOfManySongs: +mean(tail.map((v) => v.voices.coloursOfManySongs)).toFixed(1), songsOfManyColours: +mean(tail.map((v) => v.voices.songsOfManyColours)).toFixed(1),
  trust: +mean(tail.map((v) => v.voices.trust)).toFixed(3), trustLineageMax: +Math.max(0, ...tail.map((v) => v.voices.trustLineageMax)).toFixed(2), chorusGene: +mean(tail.map((v) => v.voices.chorus)).toFixed(3),
  canSing: +mean(tail.map((v) => v.voices.singers)).toFixed(3), speakers: +mean(tail.map((v) => v.voices.speakers)).toFixed(1), participation: +mean(participation).toFixed(3),
  knowers: +mean(tail.map((v) => v.voices.knowers)).toFixed(1),
  mimics: +mean(audits.map((a) => a.mimics)).toFixed(1), mimicsAway: +mean(audits.map((a) => a.away)).toFixed(1), relatedPairs: +mean(audits.map((a) => a.kinPairs)).toFixed(1), relatedAway: +mean(audits.map((a) => a.kinAway)).toFixed(1),
  voiceTally: world.voices?.tally ?? {}, words: wordCount, wordSamples: words.slice(0, 12),
  // flight: beings in the air at a time by what they are doing (mean over the final third, and the most at once), wing over the final third, and the tally for the whole run
  airborne: Object.fromEntries(Object.entries(airTail).map(([k, n]) => [k, +(n / Math.max(1, tailTicks)).toFixed(2)])), airborneMost: airMost, airTicks: airAll,
  winged: +mean(tail.map((v) => v.flight.winged)).toFixed(3), wing: +mean(tail.map((v) => v.flight.wing)).toFixed(3), wingedLoading: +mean(tail.map((v) => v.flight.wingedLoading)).toFixed(2),
  wingLineages: tail[tail.length - 1]?.flight.lineages ?? [], flightTally: world.flight?.tally ?? {},
  // self-shaping: castes over the final third (shares, lineages of more than one body), the tally for the whole run, and how young born after the first third fared
  withCastes: +mean(tail.map((v) => v.shape.withCastes)).toFixed(3), asCaste: +mean(tail.map((v) => v.shape.asCaste)).toFixed(3),
  multiBody: +mean(tail.map((v) => v.shape.multiBody)).toFixed(1), threeBody: +mean(tail.map((v) => v.shape.threeBody)).toFixed(1),
  casteLineages: tail[tail.length - 1]?.shape.lineages ?? [],
  designedAlive: +mean(tail.map((v) => v.shape.designed)).toFixed(1), graftedAlive: +mean(tail.map((v) => v.shape.grafted)).toFixed(1),
  graftGene: +mean(tail.map((v) => v.shape.graft)).toFixed(3), purists: +mean(tail.map((v) => v.shape.purists)).toFixed(3), keenGrafters: +mean(tail.map((v) => v.shape.keen)).toFixed(3),
  shapeTally: world.shape?.tally ?? {}, designReasons, designSamples,
  designedShare: +((world.shape?.tally.designed ?? 0) / Math.max(1, births)).toFixed(4),
  fared: { designed: faredOf('designed'), copied: faredOf('copied'), caste: faredOf('caste'), main: faredOf('main'), bearer: faredOf('bearer'), other: faredOf('other') },
  // petitions: the tally for the whole run, the kinds at the end (and how far each spread), the gene over the final third
  petitionTally: world.petition?.tally ?? {}, kinds: tail[tail.length - 1]?.petitions.grants ?? [],
  beyondQueue: [...(world.petitions?.values() ?? [])].filter((p) => p.status === 'beyond').map((p) => ({ need: p.need, times: p.times, spec: p.answer })),
  petitionGene: +mean(tail.map((v) => v.petitions.gene)).toFixed(3), silent: +mean(tail.map((v) => v.petitions.silent)).toFixed(3),
  // the Made: the tally for the whole run, and what stands at the end
  made: (() => { const v = madeVariety(world); return { ...v, tally: { ...v.tally, lives: v.tally.lives.length } }; })(),
}));
