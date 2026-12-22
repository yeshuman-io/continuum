/**
 * Breed swimmers from the command line (docs/world/MOVING.md): the same pool as the bench page.
 *   npm run pool -- --body Mote --gens 60 --seeds 1,2,3 --schooling inherit
 *   npm run pool -- --body Dart --gens 40 --life hunted    # bred to eat and to get away, and tried in all three waters
 *   npm run pool -- --genome file.json --school 480     # how fast the last body gets with a long schooling of its own
 */
import { readFileSync } from 'node:fs';
import { describeBody, mulberry32, primordialGenome, sanitize, type Genome } from '../src/sim/index';
import { Pool, SCHOOLINGS, type Schooling } from '../src/bench/pool';
import { LIVES, traitsOf, type Life } from '../src/bench/life';
import { flail, genes, Learner, trial } from '../src/bench/swim';

const args = process.argv.slice(2);
const opt = (name: string, fallback = '') => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const bestiary = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: Genome['body'] }[];
const body = opt('body', 'Mote');
const start: Genome = opt('genome')
  ? JSON.parse(readFileSync(opt('genome'), 'utf8'))
  : sanitize({ ...primordialGenome(mulberry32(7)), body: (bestiary.find((b) => b.name.toLowerCase() === body.toLowerCase()) ?? (() => { throw new Error(`no such body: ${body}`); })()).body });
const gens = Number(opt('gens', '60')), school = Number(opt('school', '480'));
const which = opt('schooling', 'inherit') as Schooling;
if (!SCHOOLINGS.some((s) => s.id === which)) throw new Error(`no such schooling: ${which}`);
const life = opt('life', 'speed') as Life;
if (!LIVES.some((l) => l.id === life)) throw new Error(`no such life: ${life}`);

for (const seed of opt('seeds', '1').split(',').map(Number)) {
  const pool = new Pool(start, seed, { schooling: which, life });
  while (pool.gen < gens && pool.best) pool.step();
  const b = pool.best;
  if (!b) { console.log('nothing to breed: that body has no muscles, or is too large'); continue; }
  const at = [0, 0.25, 0.5, 1].map((f) => pool.samples[Math.round(f * gens)].worth.toFixed(2)).join(' ');
  if (life !== 'speed') {
    // judged in waters the pool never swam in, its own and the other kinds
    const seen = Object.fromEntries(LIVES.filter((l) => l.id !== 'speed').map((l) => { const e = pool.examine(b, 12, l.id); return [l.id, `${e.score.toFixed(2)} (ate ${e.ate.toFixed(1)}, bitten ${e.bites.toFixed(1)})`]; }));
    const k = traitsOf(b.genome), habits = b.stroke.slice(-2).map((h) => +(0.5 + 0.5 * Math.tanh(h)).toFixed(2));
    console.log(JSON.stringify({ life, schooling: which, seed, worth: at, unseen: seen, speed: +pool.examine(b, 1).speed.toFixed(2), search: habits[0], forage: habits[1], sight: +k.sight.toFixed(1), notice: +k.notice.toFixed(1), guard: +k.guard.toFixed(2), reach: +k.reach.toFixed(2), upkeep: +k.upkeep.toFixed(2), mass: +b.body.total.toFixed(1), body: describeBody(b.genome.body) }));
    continue;
  }
  // what the body itself is worth: the same long schooling from nothing for every pool's winner, whatever it learned in the pool
  let able = -Infinity;
  for (const s of [1, 2]) { const l = new Learner(genes(b.body), flail(b.body), 0.5, mulberry32(s)); while (l.tries < school) l.step((w) => trial(b.body, w)); able = Math.max(able, l.bestScore); }
  console.log(JSON.stringify({ schooling: which, seed, worth: at, able: +able.toFixed(2), parts: b.body.parts.length, tries: pool.tries, body: describeBody(b.genome.body) }));
}
