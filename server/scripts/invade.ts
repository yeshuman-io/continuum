/**
 * Can a body make a living? Put a few beings with a hand-written body into a world that has
 * already evolved and count their descendants: a way to find out which bodies the rules allow,
 * as opposed to which ones evolution has found so far.
 *   npx tsx scripts/invade.ts --from world.json --body Crawler [--n 20] [--ticks 6000] [--seed 1] [--where land|sea|any] [--set dial=value ...] [--flight dial=value ...] [--shape dial=value ...] [--petition dial=value ...] [--made dial=value ...] [--made-kind hauler|warden|ark --made-n 3]
 * `--from` is a world saved by `npm run variety -- --save`; `--body` names one of docs/world/bestiary.json.
 * An entry with `castes` (one genome, several bodies: see docs/world/SHAPING.md) comes in with
 * its newcomers dealt round its bodies, and the bodies its line grows are counted.
 */
import { readFileSync } from 'node:fs';
import {
  climate, decodeGenome, describeBody, describeCaste, flightRules, sanitizeCastes, setShapeRules, shapeRules, petitionRules, setPetitionRules, madeRules, setMadeRules, designMade, describeMade, MADE_KINDS, madeVariety, placeMade, type MadeKind, type MadeRules, groundAt, mulberry32, onLand, phenotype, phenotypeAt, sanitize, SEA_LEVEL, setClimate, setFlightRules, step, wingWords,
  type Climate, type FlightRules, type FlightState, type Genome, type ShapeRules, type PetitionRules, type World,
} from '../src/sim/index';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
args.forEach((a, i) => {
  if (a !== '--set' && a !== '--flight' && a !== '--shape' && a !== '--petition' && a !== '--made') return;
  const [k, v] = args[i + 1].split('=');
  if (!(k in (a === '--set' ? climate : a === '--flight' ? flightRules : a === '--shape' ? shapeRules : a === '--made' ? madeRules : petitionRules))) throw new Error(`no such dial: ${k}`);
  if (a === '--set') setClimate({ [k]: Number(v) } as Partial<Climate>);
  else if (a === '--flight') setFlightRules({ [k]: Number(v) } as Partial<FlightRules>);
  else if (a === '--shape') setShapeRules({ [k]: Number(v) } as Partial<ShapeRules>);
  else if (a === '--made') setMadeRules({ [k]: Number(v) } as Partial<MadeRules>);
  else setPetitionRules({ [k]: Number(v) } as Partial<PetitionRules>);
});
const ticks = Number(opt('ticks', '6000')), n = Number(opt('n', '20')), rng = mulberry32(Number(opt('seed', '1')));
const j = JSON.parse(readFileSync(opt('from')!, 'utf8'));
const m = j.world[0];
const world: World = {
  meta: { tick: m.tick, nextId: m.next_id, ventPhase: m.vent_phase, milestones: JSON.parse(m.milestones), maxGeneration: m.max_generation, maxParts: m.max_parts },
  beings: new Map(), lineage: new Map(), food: new Map(), pieces: new Map(), sites: new Map(), designs: new Map(), bonds: new Map(),
};
for (const g of j.genome) world.lineage.set(g.being_id, { beingId: g.being_id, parentId: g.parent_id, generation: g.generation, born: g.born, genome: decodeGenome(g.dna) });
for (const b of j.being) if (world.lineage.has(b.id)) world.beings.set(b.id, { id: b.id, x: b.x, y: b.y, z: b.z, energy: b.energy, vx: 0, vy: 0, vz: 0, age: Math.max(0, m.tick - world.lineage.get(b.id)!.born) });
for (const f of j.food) world.food.set(f.id, { id: f.id, x: f.x, y: f.y, z: f.z, energy: f.energy });

const bestiary = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: Genome['body']; castes?: unknown }[];
const entry = bestiary.find((b) => b.name === opt('body'));
if (!entry) throw new Error(`no such body: ${opt('body')} (there are ${bestiary.map((b) => b.name).join(', ')})`);
// each newcomer takes the place, the colour and the habits of a being that was making a living there
const where = opt('where', 'any');
const hosts = [...world.beings.values()].filter((b) => { const land = onLand(b, world.lineage.get(b.id)!.genome); return where === 'any' || (where === 'land') === land; });
const mine = new Set<number>();
for (let i = 0; i < n && hosts.length; i++) {
  const host = hosts.splice(Math.floor(rng() * hosts.length), 1)[0], lin = world.lineage.get(host.id)!;
  const castes = sanitizeCastes(entry.castes);
  const caste = castes ? i % (castes.of.length + 1) : undefined;
  lin.genome = sanitize({ ...JSON.parse(JSON.stringify(lin.genome)), body: JSON.parse(JSON.stringify(entry.body)), castes, caste, grafts: undefined, birth: undefined });
  host.age = phenotype(lin.genome).grownAt;
  host.energy = phenotype(lin.genome).capacity * 0.6;
  mine.add(host.id);
}
// --made-kind: set Made of that kind into the world as well, each beside a being of the world, in its people's architecture (see sim/made.ts)
const madeKind = opt('made-kind') as MadeKind | undefined;
if (madeKind) {
  if (!MADE_KINDS.includes(madeKind)) throw new Error(`no such kind of Made: ${madeKind} (there are ${MADE_KINDS.join(', ')})`);
  const others = [...world.beings.values()].filter((b) => !mine.has(b.id));
  for (let i = 0; i < Number(opt('made-n', '3')) && others.length; i++) {
    const host = others.splice(Math.floor(rng() * others.length), 1)[0], g = world.lineage.get(host.id)!.genome;
    const recipe = designMade(rng, g, phenotype(g), madeKind, groundAt(host.x, host.z) >= SEA_LEVEL - 2 ? 'panel' : 'furnace', host.id);
    if (!recipe) continue;
    const made = placeMade(world, recipe, host.x, host.z, g.hue);
    console.log(`  Made #${made.id}: ${describeMade(recipe)}`);
  }
}
const first = phenotype(world.lineage.get([...mine][0])!.genome);
const castes0 = sanitizeCastes(entry.castes);
if (castes0) castes0.of.forEach((c, i) => {
  const ph = phenotype({ ...world.lineage.get([...mine][0])!.genome, caste: i + 1 });
  console.log(`  body ${i + 2}: ${describeCaste(c)} | parts ${ph.parts} mass ${ph.mass.toFixed(1)} upkeep ${ph.upkeep.toFixed(2)} cap ${ph.capacity.toFixed(0)} walk ${ph.walk.toFixed(1)} grip ${ph.grip.toFixed(2)} lobe ${ph.lobe.toFixed(2)}`);
});
console.log(`${mine.size} x ${entry.name}: ${describeBody(entry.body)} | parts ${first.parts} mass ${first.mass.toFixed(1)} upkeep ${first.upkeep.toFixed(2)} cap ${first.capacity.toFixed(0)} photo ${first.photo.toFixed(1)} canopy ${first.canopy.toFixed(1)} thrust ${first.thrust.toFixed(1)} walk ${first.walk.toFixed(1)} grown at ${first.grownAt} | wings ${wingWords(first)}`);
// flight (see sim/flight.ts): the newcomers' line in the air, summed tick by tick, and the world's tally
const air: Record<FlightState, number> = { drift: 0, glide: 0, climb: 0, fly: 0, stall: 0 };
const tally0 = { ...(world.flight?.tally ?? {}) };
let births = 0, deaths = 0, starved = 0;
const energyOf = new Map<number, number>();
for (let t = 1; t <= ticks; t++) {
  if (t % 10 === 0) for (const id of mine) { const b = world.beings.get(id); if (b) energyOf.set(id, b.energy); }
  const d = step(world, rng);
  for (const [id, st] of world.flight?.state ?? []) if (mine.has(id)) air[st]++;
  for (const c of d.chronicle) if (c.kind === 'flight' || c.kind === 'made') console.log(`  [${c.tick}] ${c.text}`);
  for (const id of d.born) if (mine.has(world.lineage.get(id)!.parentId)) { mine.add(id); births++; }
  for (const id of d.died) if (mine.delete(id)) { deaths++; if ((energyOf.get(id) ?? 1) < 1) starved++; energyOf.delete(id); }
  if (t % Math.max(1, Math.floor(ticks / 8)) === 0) {
    let parts = 0, fed = 0, young = 0, land = 0;
    const bodies = [0, 0, 0, 0], carry = [0, 0];
    for (const id of mine) {
      const b = world.beings.get(id)!, g = world.lineage.get(id)!.genome, ph = phenotypeAt(g, b.age);
      bodies[g.caste ?? 0]++;
      carry[g.castes ? 0 : 1]++;
      parts += phenotype(g).parts; fed += b.energy / ph.capacity; if (ph.stage < 3) young++;
      if (groundAt(b.x, b.z) > SEA_LEVEL - 2 * ph.radius) land++;
    }
    const k = Math.max(1, mine.size);
    let wing = 0;
    for (const id of mine) wing += phenotype(world.lineage.get(id)!.genome).wing;
    console.log(`t+${t} alive ${mine.size} of ${world.beings.size} (land ${land}, young ${young}) births ${births} deaths ${deaths} (starved ${starved}) | parts ${(parts / k).toFixed(1)} fed ${((100 * fed) / k).toFixed(0)}%` +
      (castes0 ? ` | bodies ${bodies.slice(0, castes0.of.length + 1).join('/')} (lost the castes ${carry[1]}) designed ${JSON.stringify(world.shape?.tally.designed ?? 0)} grafts ${JSON.stringify(world.shape?.tally.grafts ?? {})}` : '') +
      (madeKind ? ` | made ${JSON.stringify((() => { const v = madeVariety(world); return { alive: v.alive, wildNow: v.wild, frames: v.frames, ...v.tally, lives: v.tally.lives.length }; })())}` : '') +
      ` | wing ${(wing / k).toFixed(2)}, their air-ticks ${Object.entries(air).map(([s, n]) => `${s} ${n}`).join(' ')} | world's flight ${JSON.stringify(world.flight?.tally ?? {})}`);
  }
}
console.log(`flight tally at the start ${JSON.stringify(tally0)}`);
