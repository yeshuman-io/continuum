/**
 * The language tier of design (see server/src/sim/design.ts).
 *
 * Every few minutes the world lets one being stop to think and writes its
 * brief to the `design` table. This service reads that brief, asks Claude for
 * a plan in the recipe language and sends it back through the `propose`
 * reducer. The world clamps whatever arrives, and if nothing arrives in time
 * the being works a plan out by rules, so this service can be slow, capped or
 * switched off without the world noticing.
 *
 * Cost is bounded here: at most DESIGNS_PER_DAY calls a day and one every
 * MIN_MINUTES_BETWEEN minutes. Briefs beyond that are left to the rules tier.
 *
 *   node designer.mjs                 run against SpacetimeDB
 *   node designer.mjs --brief f.json  answer one brief from a file and print it (no database)
 */
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';

const STDB_URL = (process.env.STDB_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const DB_NAME = process.env.DB_NAME ?? 'continuum';
const MODEL = process.env.DESIGN_MODEL ?? 'claude-fable-5-2';
const EFFORT = process.env.DESIGN_EFFORT ?? 'low';
const PER_DAY = Number(process.env.DESIGNS_PER_DAY ?? 40);
const MIN_GAP_MS = Number(process.env.MIN_MINUTES_BETWEEN ?? 15) * 60_000;
const POLL_MS = Number(process.env.POLL_SECONDS ?? 5) * 1000;

const SYSTEM = `You are the mind of an Emergent: a small evolved being in Continuum, a world that builds itself. Emergents raise structures together from plans. Until now plans were only inherited and mutated. This being has stopped to design one on purpose, and you are doing its thinking.

You will get its brief as JSON: what it wishes for and why, the pieces its lineage lays ("style"), the plan it inherited, what stands finished and what is rising in the world, how many kin could help, and the limits.

A plan is a recipe: a small tree of operators that expands into building pieces. Sizes are in world units; the being itself is about 1 unit across.

  {"op":"piece","shape":"block"|"column"|"pyramid"|"dome","w":0.3-3,"h":0.2-3,"d":0.3-3,"fit":true?}
      One piece. Columns, pyramids and domes are round or square in plan, so d follows w.
      "fit":true sizes the piece to cover whatever is directly below it in a stack: a lintel, a roof slab, a pyramid or dome as a cap. Over a tower it covers the top tier.
  {"op":"stack","of":[node, ...]}                 up to 4 children on top of each other, first at the bottom, all centred
  {"op":"row","n":1-8,"gap":0-3,"of":node}        n copies side by side
  {"op":"grid","n":1-6,"m":1-6,"gap":0-3,"of":node}   n by m copies in a rectangle: a hall of columns, a paved floor
  {"op":"ring","n":3-12,"r":0.5-10,"of":node}     n copies around a circle of radius r, each facing along it
  {"op":"tower","n":1-6,"shrink":0.5-1,"turn":-3.14..3.14,"of":node}   n levels of the same thing, each scaled by shrink and turned by turn radians

How it gets built: pieces are laid lowest first, one at a time, by kin who each pay energy for the piece (cost grows with volume). In a stack, a child that is not "fit" sits centred at the height of the child below it, so put something beneath it that actually reaches the centre (a ring alone leaves the middle empty: roof it with a fit slab first). A plan that is never finished pays its builders nothing; a finished one repays them, more than proportionally to its size, brightens the light above it and gathers nutrients. So aim for the size range in "pieces": ambitious, but something this many kin can finish.

Limits are enforced by the world, not by you: at most limits.nodes operators, limits.depth levels of nesting and limits.pieces pieces; anything taller than limits.height is scaled down as a whole. If \"land\" is true the being has left the sea: its design will stand on dry land under open sky, where the ground is not perfectly level, and it can be seen from far off. Otherwise it stands on the seabed, under water. limits.radius is the room left there between the structures already standing: a plan whose footprint reaches further from its centre than that will find no place to be built, so keep inside it.

Design something this particular being would want, given its wish and what it has seen. It may borrow from the plan it inherited or from what stands, but it should not copy them; the world is more interesting when a design is recognisably new. Count the pieces your recipe expands to before you answer.

Answer with one JSON object and nothing else:
{"name": a name the being would give it, at most 40 characters,
 "note": one sentence in the third person, starting with "It", on what it was thinking, at most 200 characters,
 "recipe": {"v":1,"root": node}}`;

const client = new Anthropic(); // ANTHROPIC_API_KEY from the environment

/** Ask Claude for a plan. Returns the proposal as a JSON string, or undefined if there was no usable answer. */
async function design(brief) {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: EFFORT },
    // if the model declines, the API re-runs the request on its default fallback inside the same call
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: JSON.stringify(brief) }],
  });
  const u = response.usage;
  console.log(`[designer] ${response.model}: ${u.input_tokens} tokens in, ${u.output_tokens} out, stop ${response.stop_reason}`);
  if (response.stop_reason === 'refusal') return undefined;
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  let answer;
  try { answer = JSON.parse(text.slice(start, end + 1)); } catch { return undefined; }
  if (!answer || typeof answer !== 'object' || !answer.recipe) return undefined;
  return JSON.stringify({ recipe: answer.recipe, name: answer.name, note: answer.note, mind: response.model });
}

// ------------------------------------------------------------------ SpacetimeDB over HTTP

let token;
async function stdb(path, body) {
  if (!token) {
    const r = await fetch(`${STDB_URL}/v1/identity`, { method: 'POST' });
    if (!r.ok) throw new Error(`identity: HTTP ${r.status}`);
    token = (await r.json()).token;
  }
  const r = await fetch(`${STDB_URL}/v1/database/${DB_NAME}/${path}`, {
    method: 'POST', body,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': path === 'sql' ? 'text/plain' : 'application/json' },
  });
  if (r.status === 401) token = undefined;
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r;
}

/** Rows of a SQL query as objects keyed by column name. */
async function sql(query) {
  const [result] = await (await stdb('sql', query)).json();
  const names = result.schema.elements.map((e) => e.name.some);
  return result.rows.map((row) => Object.fromEntries(row.map((v, i) => [names[i], v])));
}

// ------------------------------------------------------------------ the loop

const spent = []; // times of the calls made in the last 24 h
const seen = new Set(); // briefs already answered or passed over, as "being:asked"

function mayThink(now) {
  while (spent.length && now - spent[0] > 24 * 3600_000) spent.shift();
  if (spent.length >= PER_DAY) return 'the daily limit is reached';
  if (spent.length && now - spent[spent.length - 1] < MIN_GAP_MS) return 'the last design was too recent';
  return undefined;
}

async function poll() {
  const rows = await sql('SELECT * FROM design WHERE answered = 0');
  for (const row of rows) {
    const beingId = row.being_id ?? row.beingId;
    const key = `${beingId}:${row.asked}`;
    if (seen.has(key) || row.proposal) continue;
    seen.add(key);
    if (seen.size > 500) seen.clear();
    const why = mayThink(Date.now());
    if (why) {
      console.log(`[designer] leaving #${beingId} to work it out itself: ${why}`);
      continue;
    }
    spent.push(Date.now());
    const proposal = await design(JSON.parse(row.brief));
    if (!proposal) {
      console.log(`[designer] no usable plan for #${beingId}`);
      continue;
    }
    await stdb('call/propose', JSON.stringify([beingId, proposal]));
    console.log(`[designer] proposed a plan for #${beingId}: ${proposal.slice(0, 300)}`);
  }
}

function report(error) {
  if (error instanceof Anthropic.AuthenticationError) console.error('[designer] the API key was rejected');
  else if (error instanceof Anthropic.RateLimitError) console.error('[designer] rate limited');
  else if (error instanceof Anthropic.APIConnectionError) console.error('[designer] could not reach the API');
  else if (error instanceof Anthropic.APIError) console.error(`[designer] API error ${error.status}: ${error.message}`);
  else console.error(`[designer] ${error?.message ?? error}`);
}

const briefArg = process.argv.indexOf('--brief');
if (briefArg >= 0) {
  console.log(await design(JSON.parse(readFileSync(process.argv[briefArg + 1], 'utf8'))));
} else if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
  // Stay up, so the platform doesn't restart it in a loop; beings design by rules meanwhile.
  console.log('[designer] no ANTHROPIC_API_KEY set: idle. Beings work their designs out by rules.');
  setInterval(() => {}, 3600_000);
} else {
  console.log(`[designer] ${MODEL} at ${EFFORT} effort, at most ${PER_DAY} designs a day, ${MIN_GAP_MS / 60_000} min apart; world at ${STDB_URL}/${DB_NAME}`);
  for (;;) {
    try { await poll(); } catch (error) { report(error); }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}
