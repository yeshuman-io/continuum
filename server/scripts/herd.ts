/**
 * Breed walkers from the command line (docs/world/WALKING.md): the same herd as the bench page.
 *   npm run herd -- --land steps --gens 30 --seeds 1,2
 *   npm run herd -- --land hills --feel           # the young practise and hand on reflexes as well as a walk
 *   npm run herd -- --land hills --scratch        # the young learn from nothing instead of from their parent's walk
 */
import { readFileSync, writeFileSync } from 'node:fs';
import loadMujoco from '@mujoco/mujoco';
import { describeBody, mulberry32, primordialGenome, sanitize, type Genome } from '../src/sim/index';
import { crossing, Herd } from '../src/bench/herd';
import { LANDS, TROTTER, type Land, type Mj } from '../src/bench/walk';

const args = process.argv.slice(2);
const opt = (name: string, fallback = '') => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const bestiary = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: Genome['body'] }[];
const name = opt('body', 'Trotter'), body = name === 'Trotter' ? TROTTER : bestiary.find((b) => b.name.toLowerCase() === name.toLowerCase())?.body;
if (!body) throw new Error(`no such body: ${name}`);
const start = sanitize({ ...primordialGenome(mulberry32(7)), hue: 0.55, body });
const land = LANDS.find((l) => l.id === opt('land', 'bumps'));
if (!land) throw new Error(`no such ground: ${opt('land')}`);
const rough = Number(opt('rough', String(land.usual))), gens = Number(opt('gens', '30')), inherit = !args.includes('--scratch'), feel = args.includes('--feel');
const mj = (await loadMujoco()) as unknown as Mj;

for (const seed of opt('seeds', '1').split(',').map(Number)) {
  const began = Date.now(), herd = new Herd(mj, start, seed, { land: land.id, rough, inherit, feel });
  while (herd.gen < gens && herd.best) herd.step();
  const b = herd.best;
  if (!b) { console.log('nothing to breed: that body has no legs, or is too large'); continue; }
  const seen = Object.fromEntries(LANDS.map((l) => { const c = crossing(mj, b.genome, b.gait, l.id as Land, l.id === land.id ? rough : l.usual); return [l.id, `${c.speed.toFixed(2)} m/s, ${c.falls} falls`]; }));
  const at = [0, 0.25, 0.5, 1].map((f) => herd.samples[Math.round(f * gens)].speed.toFixed(2)).join(' ');
  console.log(JSON.stringify({ land: land.id, rough, inherit, feel, seed, speed: at, unseen: seen, parts: b.walker.body.parts.length, legs: b.walker.legs, mass: +b.walker.body.total.toFixed(1), tries: herd.tries, secs: Math.round((Date.now() - began) / 1000), body: describeBody(b.genome.body) }));
  if (opt('save')) writeFileSync(`${opt('save')}-${land.id}-${inherit ? (feel ? 'feel' : 'inherit') : 'scratch'}-${seed}.json`, JSON.stringify({ genome: b.genome, gait: b.gait }));
  herd.dispose();
}
