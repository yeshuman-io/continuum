/**
 * The queue of asks beyond the grammar, as a brief a person or a coding session can act on.
 *
 * When the higher system finds a petition beyond what the grammar of grants can say (sim/petition.ts),
 * the ask is kept in the `petition` table with status 'beyond' and, in `answer`, the judge's words for
 * what new code the world would need. This prints those asks as Markdown, with the facts of the
 * petitioners' lives and the kinds the world already holds, so someone can turn one into a pull request
 * for review. Nothing here writes code or touches the world.
 *
 *   npx tsx scripts/petitions.ts                       read the live world
 *   npx tsx scripts/petitions.ts --url https://host    another SpacetimeDB (database `continuum`, or --db name)
 *   npx tsx scripts/petitions.ts --file snapshot.json  a file: { petition: [rows], grant: [rows] } (column names as in SQL),
 *                                                      or what the SQL endpoint returned for `SELECT * FROM petition`
 *   --all                                              every kept petition, not only the asks beyond the grammar
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const URL_BASE = (opt('url', 'https://spacetimedb-production-69a3ff2f.up.railway.app') ?? '').replace(/\/$/, '');
const DB = opt('db', 'continuum');

type Row = Record<string, unknown>;

/** Rows of an SQL endpoint answer (one statement) as objects keyed by column name. */
function rowsOf(answer: unknown): Row[] {
  const first = Array.isArray(answer) ? answer[0] : answer;
  const r = first as { schema?: { elements: { name: { some?: string } | string }[] }; rows?: unknown[][] };
  if (!r?.schema || !r.rows) return Array.isArray(answer) ? (answer as Row[]) : [];
  const names = r.schema.elements.map((e) => (typeof e.name === 'string' ? e.name : e.name.some ?? ''));
  return r.rows.map((row) => Object.fromEntries(row.map((v, i) => [names[i], v])));
}

async function sql(query: string): Promise<Row[]> {
  const r = await fetch(`${URL_BASE}/v1/database/${DB}/sql`, { method: 'POST', body: query, headers: { 'Content-Type': 'text/plain' } });
  if (!r.ok) throw new Error(`${query}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return rowsOf(await r.json());
}

const get = (r: Row, snake: string, camel = snake.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())) => r[snake] ?? r[camel];
const parse = <T>(s: unknown, fallback: T): T => { try { return JSON.parse(String(s)) as T; } catch { return fallback; } };

async function main() {
  let petitions: Row[], grants: Row[];
  const file = opt('file');
  if (file) {
    const j = JSON.parse(readFileSync(file, 'utf8'));
    petitions = j.petition ? (Array.isArray(j.petition) ? j.petition : rowsOf(j.petition)) : rowsOf(j);
    grants = j.grant ? (Array.isArray(j.grant) ? j.grant : rowsOf(j.grant)) : [];
  } else {
    petitions = await sql('SELECT * FROM petition');
    grants = await sql('SELECT * FROM grant').catch(() => []);
  }
  const all = args.includes('--all');
  const asks = petitions.filter((p) => all || get(p, 'status') === 'beyond').sort((a, b) => Number(get(b, 'times')) - Number(get(a, 'times')) || Number(get(b, 'tick')) - Number(get(a, 'tick')));
  const live = grants.filter((g) => get(g, 'status') === 'live');
  const out: string[] = [];
  out.push(`# Petitions${all ? '' : ' beyond the grammar'}`, '');
  out.push(`From ${file ?? `${URL_BASE} (${DB})`}. ${asks.length} ${all ? 'kept petitions' : 'asks the grammar of grants cannot say'}; ${live.length} granted kinds live, ${grants.length - live.length} faded.`, '');
  out.push('Each ask below is a need the beings kept running into that no kind of organ from the menu (vent, dark, shade, warm, moist, stone, scent, sting, buoy) can answer. The judge\'s words say what new code the world would need. Turning one into a change is a person\'s call: keep the two rules (every power is paid for in energy; grant kinds, not outcomes), keep tables additive, and send it as a pull request for review.', '');
  if (live.length) {
    out.push('## Kinds the world already holds', '');
    for (const g of live) {
      const spec = parse<{ power?: number; why?: string }>(get(g, 'spec'), {});
      out.push(`- **${get(g, 'name')}** (${get(g, 'primitive')}, power ${spec.power ?? '?'}): granted at tick ${get(g, 'tick')} to #${get(g, 'petitioner')}'s people by ${get(g, 'mind')}; ${get(g, 'bearers')} bearers of ${get(g, 'lineages')} peoples now, ${get(g, 'peak')} at most.`);
    }
    out.push('');
  }
  if (!asks.length) out.push('_Nothing is waiting._', '');
  for (const p of asks) {
    const brief = parse<{ asks?: string; life?: Record<string, number>; body?: string; organs?: Record<string, number>; place?: { structure?: string; pieces?: number } }>(get(p, 'brief'), {});
    const times = Number(get(p, 'times') ?? 1);
    out.push(`## ${brief.asks ?? get(p, 'need')}${times > 1 ? ` (asked ${times} times)` : ''}`, '');
    out.push(`- Status: ${get(p, 'status')}, judged by ${get(p, 'mind') || 'nobody yet'} at tick ${get(p, 'answered')}.`);
    out.push(`- What new code would need (the judge's words): ${get(p, 'answer') || '(none given)'}`);
    out.push(`- Asked by #${get(p, 'being_id')} (generation ${get(p, 'generation')}, hue ${Number(get(p, 'hue')).toFixed(2)}) at tick ${get(p, 'tick')}, at ${brief.place?.structure ?? `site ${get(p, 'site_id')}`} (${brief.place?.pieces ?? '?'} pieces), x ${Number(get(p, 'x')).toFixed(0)} z ${Number(get(p, 'z')).toFixed(0)}.`);
    if (brief.life) out.push(`- Its life (fading counts of the looks each trouble came up at): ${Object.entries(brief.life).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
    if (brief.body) out.push(`- Its body: ${brief.body}${brief.organs ? ` (${Object.entries(brief.organs).map(([k, v]) => `${v} ${k}`).join(', ')})` : ''}.`);
    out.push('');
  }
  console.log(out.join('\n'));
}

main().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
