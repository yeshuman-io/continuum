/**
 * Run the Emergent bench's trial tanks from the command line (docs/world/BENCH.md): the same scenarios
 * and checks as the bench page.
 *   npm run bench                                   list the scenarios
 *   npm run bench -- <scenario|all> [--body Dart | --genome file.json] [--seeds 5] [--organ k=v ...] [--set k=v ...] [--json]
 * A genome file may hold a genome or a bench link's genome. With no body, each bestiary body is tried.
 */
import { readFileSync } from 'node:fs';
import { climate, mulberry32, organRules, primordialGenome, sanitize, type Climate, type Genome, type OrganRules, type PartNode } from '../src/sim/index';
import { scenarioById, SCENARIOS, trial } from '../src/bench/tank';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const pairs = (flag: string, into: object) => {
  const out: Record<string, number> = {};
  args.forEach((a, i) => {
    if (a !== flag) return;
    const [k, v] = args[i + 1].split('=');
    if (!(k in into)) throw new Error(`no such dial: ${k}`);
    out[k] = Number(v);
  });
  return out;
};
const which = args.find((a, i) => !a.startsWith('--') && (i === 0 || !args[i - 1].startsWith('--')));
if (!which) {
  for (const s of SCENARIOS) console.log(`${s.id.padEnd(12)} ${s.name}: ${s.about}`);
  process.exit(0);
}
const scenarios = which === 'all' ? SCENARIOS : [scenarioById(which) ?? (() => { throw new Error(`no such scenario: ${which}`); })()];
const seeds = Array.from({ length: Number(opt('seeds') ?? 5) }, (_, i) => i + 1);
const dials = pairs('--set', climate) as Partial<Climate>;
const organ = pairs('--organ', organRules) as Partial<OrganRules>;

const bestiary = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; hue: number; body: PartNode }[];
const fromBeast = (b: { hue: number; body: PartNode }): Genome => { const g = primordialGenome(mulberry32(7)); delete g.recipe; return sanitize({ ...g, hue: b.hue, body: b.body }); };
const bodies: [string, Genome][] = opt('genome')
  ? [[opt('genome')!, sanitize(JSON.parse(readFileSync(opt('genome')!, 'utf8')) as Genome)]]
  : opt('body')
    ? [[opt('body')!, fromBeast(bestiary.find((b) => b.name.toLowerCase() === opt('body')!.toLowerCase()) ?? (() => { throw new Error(`no such body: ${opt('body')}`); })())]]
    : bestiary.map((b) => [b.name, fromBeast(b)]);

const json: unknown[] = [];
for (const s of scenarios) {
  console.log(`\n${s.name} (${s.id}): ${s.about}  [${seeds.length} seeds, ${s.seconds} s each]`);
  for (const [name, g] of bodies) {
    const began = performance.now();
    const { reports, checks } = trial(s, g, seeds, { dials, organ });
    const avg = (f: (r: (typeof reports)[number]) => number) => reports.reduce((t, r) => t + f(r), 0) / reports.length;
    const line = [
      name.padEnd(14),
      `alive ${avg((r) => r.final.alive).toFixed(1).padStart(5)}`,
      `cast left ${avg((r) => r.final.cast).toFixed(1).padStart(4)}/${s.cast.n}`,
      `born ${avg((r) => r.born).toFixed(1).padStart(5)}`,
      `aloft ${(avg((r) => r.aloftShare) * 100).toFixed(0).padStart(3)}%`,
      `ashore ${(avg((r) => r.ashoreShare) * 100).toFixed(0).padStart(3)}%`,
      `speed ${avg((r) => r.meanSpeed).toFixed(2)}`,
      checks.map((c) => `${c.passed === 1 ? 'PASS' : c.passed === 0 ? 'FAIL' : `${Math.round(c.passed * 100)}%`} ${c.text}`).join('; '),
      `(${((performance.now() - began) / 1000).toFixed(1)} s)`,
    ];
    console.log(line.join('  '));
    json.push({ scenario: s.id, body: name, checks, reports: reports.map(({ samples: _s, ...r }) => r) });
  }
}
if (args.includes('--json')) console.log(JSON.stringify(json));
