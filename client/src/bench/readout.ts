/**
 * What the rules make of a body, in plain words: the bench's reading of `express()` (server/src/sim/genome.ts).
 * Nothing here is a rule of its own; every number comes from the sim.
 */
import {
  ADULT, AIR_DENSITY, bodyPlan, describeBody, express, LAND_LIGHT, MAX_BODY_NODES, MAX_PARTS, mindOf, nodesOf, organRules, phenotype, stageName, upkeepBill, displayUpkeep, graftUpkeep, wingUpkeep, wingWords,
  type Genome, type Phenotype, type UpkeepBill,
} from '@sim';

const f = (x: number, d = 2) => (Math.abs(x) >= 100 ? Math.round(x).toLocaleString() : x.toFixed(d));
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const RUNGS = ['its own rules only', 'a decision model (Jev)', 'a language model (Haiku)', 'a reasoning model'];

const BILL_WORDS: Record<keyof UpkeepBill, string> = {
  living: 'being alive', flesh: 'flesh', parts: 'parts', sight: 'sight', tails: 'tails', legs: 'legs', mouths: 'mouths',
  lantern: 'lanterns', hearing: 'ears', voice: 'voice', grip: 'grips', root: 'roots', lobe: 'lobe', granted: 'granted organs',
};

/** Whether it sinks, swims level, or rises into the air. */
export function buoyancy(ph: Pick<Phenotype, 'density'>): string {
  if (organRules.float > 0 && ph.density < AIR_DENSITY) return `rises into the air (density ${f(ph.density)}, air lifts below ${f(AIR_DENSITY)})`;
  if (ph.density < 1) return `floats up in water (density ${f(ph.density)})`;
  if (ph.density > 1) return `sinks in water (density ${f(ph.density)})`;
  return 'hangs level in water (density 1.00)';
}

/** The most light it could take: alone, on open land, at noon. The world shares light out among neighbours, so this is a ceiling. */
export const lightAtBest = (ph: Pick<Phenotype, 'photo'>) => ph.photo * LAND_LIGHT * 1.6;

export function readout(g: Genome): { facts: [string, string][]; bill: string; stages: string } {
  const ph = phenotype(g);
  const plan = bodyPlan(g.body);
  const mind = mindOf(g);
  const nodes = nodesOf(g.body);
  const best = lightAtBest(ph);
  const facts: [string, string][] = [
    ['Body', esc(describeBody(g.body))],
    ['Plan', `${esc(plan.signature)}${plan.spiral ? ', spiral' : ''}${plan.longest ? `, longest chain ${plan.longest}` : ''}`],
    ['Budget', `${ph.parts} of ${MAX_PARTS} parts, ${nodes} of ${MAX_BODY_NODES} nodes`],
    ['Reach', `${f(ph.span, 1)} from the core; the world holds it as a sphere of ${f(ph.radius, 1)}`],
    ['Grows up', `adult at ${f(ph.grownAt / 10, 0)} s; lives about ${f(g.lifespan / 10, 0)} s`],
    ['Swims', ph.thrust > 0 ? `tail power ${f(ph.thrust)}` : 'no tails: drifts'],
    ['Walks', ph.walk > 0 ? `leg power ${f(ph.walk)}` : 'no legs'],
    ['In water', buoyancy(ph)],
    ['Wings', wingWords(ph)],
    ['Sees', `${f(ph.sight, 1)} units${ph.roles.eye ? '' : ' (no eyes: only what touches it)'}`],
    ['Hears', ph.hearing > 0 ? `${f(ph.hearing, 1)} units` : 'deaf'],
    ['Eats', [ph.bite > 0 ? `bite ${f(ph.bite)}` : 'no mouth', ph.photo > 0 ? `light pads ${f(ph.photo)} (at best ${f(best)} a second)` : ''].filter(Boolean).join('; ')],
    ['Armour', ph.armor > 0 ? f(ph.armor) : 'none'],
    ['Holds', `${f(ph.capacity, 0)} energy`],
    ['Mind', mind.slots > 1 || mind.rung > 0 ? `remembers ${mind.slots} places; can ask ${RUNGS[mind.rung]}` : 'no lobe: one place (home), reflexes only'],
  ];
  const extra = [
    ph.lantern > 0 && `lantern ${f(ph.lantern)}`, ph.voice > 0 && `voice ${f(ph.voice)}`, ph.grip > 0 && `grip ${f(ph.grip)}`,
    ph.float > 0 && `gas ${f(ph.float * 100, 0)}% of its body`, ph.root > 0 && `root ${f(ph.root)}`, ph.lobe > 0 && `lobe ${f(ph.lobe)}`,
  ].filter(Boolean);
  if (extra.length) facts.push(['Organs', extra.join(', ')]);

  // the upkeep bill, largest first, against what light could bring in at best
  const bill = upkeepBill(ph);
  const items = (Object.entries(bill) as [keyof UpkeepBill, number][]).filter(([, v]) => v > 0.0005).sort((a, b) => b[1] - a[1]);
  const top = Math.max(ph.upkeep, best, 0.01);
  const row = (name: string, v: number, cls = '') => `<div class="billRow ${cls}"><span>${name}</span><i style="width:${(100 * v) / top}%"></i><b>${f(v)}</b></div>`;
  const billHtml = [
    ...items.map(([k, v]) => row(BILL_WORDS[k], v)),
    ...(displayUpkeep(g, ph.mass) > 0.0005 ? [row('display (ornament)', displayUpkeep(g, ph.mass))] : []),
    ...(graftUpkeep(g) > 0.0005 ? [row('grafted parts (kept alive)', graftUpkeep(g))] : []),
    row('upkeep in all', ph.upkeep, 'total'),
    ...(wingUpkeep(ph) > 0.0005 ? [row('wings held out, in the air', wingUpkeep(ph))] : []),
    ...(ph.photo > 0 ? [row('light at best', best, 'income')] : []),
    `<p class="note">Energy a second. Night, cold and effort add to the bill (wing beats too, in the air); light is shared among neighbours, so it is a ceiling.${ph.photo > 0 ? (best > ph.upkeep ? ' Its light could pay its way at noon.' : ' Light alone cannot pay its way: it must eat.') : ''}</p>`,
  ].join('');

  // how it grows up: parts and upkeep at each stage
  const stages = [0, 1, 2, ADULT].map((s) => {
    const p = express(g, s);
    return `<tr><td>${stageName(s)}${s > 0 && s < ADULT ? ` ${s}` : ''}</td><td>${p.parts}</td><td>${f(p.upkeep)}</td><td>${f(p.capacity, 0)}</td></tr>`;
  });
  const stagesHtml = `<table class="stages"><thead><tr><th>Stage</th><th>Parts</th><th>Upkeep/s</th><th>Holds</th></tr></thead><tbody>${stages.join('')}</tbody></table>`;
  return { facts, bill: billHtml, stages: stagesHtml };
}
