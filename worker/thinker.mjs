/**
 * The upper rungs of the cognition ladder (see server/src/sim/mind.ts).
 *
 * Every being answers "what now?" for itself, by rules, every few seconds.
 * When its rules are unsure the world writes the question to the `thought`
 * table: typed state, typed options, and the same scene in words. This
 * service answers those questions through the `resolve` reducer:
 *
 *   rung 1  a decision model (Jev, by TypeSafe AI): a typed choice with a
 *           confidence, in a fraction of a second, for nearly nothing.
 *   rung 2  a language model (Claude Haiku), from time to time, when the
 *           decision model is itself unsure: a choice and a thought in words.
 *
 * The world only accepts one of the options it offered, and the being's own
 * choice stands if nothing arrives within a few seconds, so this service can
 * be slow, capped, wrong or switched off without the world noticing.
 *
 * Cost is bounded here: at most JEV_PER_DAY and THOUGHTS_PER_DAY calls a day,
 * and one language call every THOUGHT_MINUTES_BETWEEN minutes.
 *
 * It also answers the Emergent bench's behaviour lab (rows in the `musing` table, answered through
 * the `answer` reducer) with the same models, under daily caps of its own (BENCH_JEV_PER_DAY,
 * BENCH_THOUGHTS_PER_DAY, BENCH_THOUGHT_SECONDS_BETWEEN), so testing a mind never eats the world's calls.
 *
 * And it gives words to the world's few speakers (rows in the `speech` table, answered through the
 * `utter` reducer; see server/src/sim/voices.ts): a speaker saw something real (a find, a death, a
 * stranger, a finished structure, a crossing, a gift, a chorus) and the rules already wrote it in the
 * first person; the language model may say it better, under its own cap: at most SPEECHES_PER_DAY
 * (default 100) a day, SPEECH_SECONDS_BETWEEN (default 60) apart. If nothing arrives within some
 * seconds the rules' words go into the chronicle instead.
 *
 * And it lets a few parents design their young (rows in the `brood` table, answered through the
 * `breed` reducer; see server/src/sim/shape.ts): a parent with a lobe big enough for language has
 * lived a life (hungry, hunted, drying out, near its kin's building) and its own rules have a
 * change in mind for its young; the language model may propose other edits of the same kinds,
 * under its own cap: at most GENOMES_PER_DAY (default 50) a day, GENOME_SECONDS_BETWEEN (default
 * 120) apart. The world keeps only edits of those kinds and passes the young through the one guard
 * every genome passes; if nothing arrives within some seconds the parent's own design stands.
 *
 * And it sits in judgement on petitions (rows in the `petition` table, answered through the `judge`
 * reducer; see server/src/sim/petition.ts): a being with a mind or a voice, at a structure its people
 * raised, asked the higher system for what its genome cannot say. The model judges, neutrally: grant a
 * kind from the grammar's menu (a name and a look for it), refuse, or find the ask beyond what the
 * grammar can say and write what new code would be needed (the queue a person reads with
 * server/scripts/petitions.ts). It writes no code. The world keeps only a kind from the menu and holds
 * every grant to its own hidden limits; its cap: at most PETITIONS_PER_DAY (default 20) a day,
 * PETITION_SECONDS_BETWEEN (default 300) apart. If nothing arrives in time the world's rules judge.
 *
 *   node thinker.mjs                  run against SpacetimeDB
 *   node thinker.mjs --question f.json  answer one question from a file and print it (no database)
 */
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';

const STDB_URL = (process.env.STDB_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const DB_NAME = process.env.DB_NAME ?? 'continuum';
const POLL_MS = Number(process.env.THINK_POLL_SECONDS ?? 1.5) * 1000;

const JEV_KEY = process.env.TYPESAFE_API_KEY ?? '';
const JEV_URL = process.env.JEV_URL ?? 'https://api.typesafe.ai/v1/systemone';
const JEV_MODEL = process.env.JEV_MODEL ?? 'jev-latest';
const JEV_PER_DAY = Number(process.env.JEV_PER_DAY ?? 9000);
/** Below this confidence the decision model's answer is passed up to the language model, if it has calls left. */
const JEV_UNSURE = Number(process.env.JEV_UNSURE ?? 0.55);

const HAS_CLAUDE = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const THINK_MODEL = process.env.THINK_MODEL ?? 'claude-haiku-5-5';
const THINK_EFFORT = process.env.THINK_EFFORT ?? 'low';
const THOUGHTS_PER_DAY = Number(process.env.THOUGHTS_PER_DAY ?? 200);
const THOUGHT_GAP_MS = Number(process.env.THOUGHT_MINUTES_BETWEEN ?? 3) * 60_000;

// the speakers' own allowance (see the `speech` table in server/src/schema.ts)
const SPEECH_MODEL = process.env.SPEECH_MODEL ?? THINK_MODEL;
const SPEECHES_PER_DAY = Number(process.env.SPEECHES_PER_DAY ?? 100);
const SPEECH_GAP_MS = Number(process.env.SPEECH_SECONDS_BETWEEN ?? 60) * 1000;

// designed young: their own allowance (see the `brood` table in server/src/schema.ts)
const GENOME_MODEL = process.env.GENOME_MODEL ?? THINK_MODEL;
const GENOMES_PER_DAY = Number(process.env.GENOMES_PER_DAY ?? 50);
const GENOME_GAP_MS = Number(process.env.GENOME_SECONDS_BETWEEN ?? 120) * 1000;

// petitions: their own allowance (see the `petition` table in server/src/schema.ts)
const PETITION_MODEL = process.env.PETITION_MODEL ?? THINK_MODEL;
const PETITIONS_PER_DAY = Number(process.env.PETITIONS_PER_DAY ?? 20);
const PETITION_GAP_MS = Number(process.env.PETITION_SECONDS_BETWEEN ?? 300) * 1000;

// the bench's own allowance (see the `musing` table in server/src/schema.ts)
const BENCH_POLL_MS = Number(process.env.BENCH_POLL_SECONDS ?? 1) * 1000;
const BENCH_JEV_PER_DAY = Number(process.env.BENCH_JEV_PER_DAY ?? 2000);
const BENCH_THOUGHTS_PER_DAY = Number(process.env.BENCH_THOUGHTS_PER_DAY ?? 150);
const BENCH_THOUGHT_GAP_MS = Number(process.env.BENCH_THOUGHT_SECONDS_BETWEEN ?? 5) * 1000;

/** How often each mind may be asked, for the world and for the bench. */
const WORLD = { jev: 'jev', jevPerDay: JEV_PER_DAY, claude: 'claude', claudePerDay: THOUGHTS_PER_DAY, claudeGap: THOUGHT_GAP_MS };
const BENCH = { jev: 'benchJev', jevPerDay: BENCH_JEV_PER_DAY, claude: 'benchClaude', claudePerDay: BENCH_THOUGHTS_PER_DAY, claudeGap: BENCH_THOUGHT_GAP_MS };

// ------------------------------------------------------------------ rung 1: the decision model

/** Option keys as the world writes them ('return:0') made into plain names, which a typed model reads as part of the question. */
const NAMES = { here: 'carry_on_here', return: 'go_back_to_remembered_place', home: 'go_home_to_birthplace', work: 'go_to_kin_building_work', stay: 'stay' };
function nameOf(key) {
  const [kind, index] = key.split(':');
  return index === undefined ? (NAMES[kind] ?? kind) : `${NAMES[kind] ?? kind}_${index}`;
}

const JEV_INSTRUCTIONS = 'An Emergent is a small evolved being in a living world. It must keep its store of energy up to stay alive and to divide. '
  + 'Given its state, what it senses and the places it remembers, pick what it should do next. A remembered place is worth a journey when it was '
  + 'good, is still vivid and is not too far for the energy left; staying is right when this place is feeding it well.';

let jevLogged = 0;
/**
 * Ask Jev a typed question. Returns { choice (an option key), sure, mind } or undefined.
 * The request and response shapes follow TypeSafe's System One API as publicly described
 * (model, state, questions by name; an answer per question with the option picked, a
 * probability per option and a confidence). The response is read leniently and the first
 * few are logged whole, so a difference in field names shows up in the logs.
 */
async function askJev(question) {
  const byName = new Map(question.options.map((o) => [nameOf(o.key), o]));
  const body = {
    model: JEV_MODEL,
    // (the guidance rides in the state: a choice question takes only its criteria)
    state: { ...question.state, guidance: JEV_INSTRUCTIONS },
    questions: {
      next: {
        type: 'choice',
        // one entry per option: its name, and when it is the right one to pick
        criteria: Object.fromEntries([...byName].map(([name, o]) => [name, o.label])),
      },
    },
  };
  const r = await fetch(JEV_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${JEV_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const text = await r.text();
  if (jevLogged < 3 || !r.ok) {
    jevLogged++;
    console.log(`[thinker] jev HTTP ${r.status}: ${text.slice(0, 600)}`);
  }
  if (!r.ok) throw new Error(`jev: HTTP ${r.status}`);
  let data;
  try { data = JSON.parse(text); } catch { return undefined; }
  const answers = data.answers ?? data.results ?? data.questions ?? data.output ?? data;
  const a = answers?.next ?? (Array.isArray(answers) ? answers[0] : undefined);
  if (a === undefined || a === null) return undefined;
  const picked = typeof a === 'string' ? a : a.choice ?? a.answer ?? a.value ?? a.option ?? a.selected ?? a.picked;
  const option = byName.get(String(picked));
  if (!option) return undefined;
  const probs = a.probabilities ?? a.probs ?? a.distribution;
  const p = probs && typeof probs === 'object' ? Number(probs[String(picked)]) : NaN;
  const sure = Number(a.confidence ?? a.probability ?? p);
  // the whole spread, by option key (the bench shows it)
  const spread = {};
  if (probs && typeof probs === 'object') for (const [name, o] of byName) if (Number.isFinite(Number(probs[name]))) spread[o.key] = Number(probs[name]);
  return { choice: option.key, sure: Number.isFinite(sure) ? Math.min(1, Math.max(0, sure)) : 0.5, mind: String(data.model ?? JEV_MODEL), probs: spread, tokens: data.usage?.input_tokens };
}

// ------------------------------------------------------------------ rung 2: the language model

const SYSTEM = `You are the mind of an Emergent: a small evolved being in Continuum, a world that builds itself. Emergents live on light or on what they find and catch, spend energy to stay alive, and divide when their store is full. This one has stopped, unsure what to do next, and you are doing its thinking.

You will get its situation in words, the same situation as typed state (energy and ease run 0 to 1; ease 0.5 means this place just pays for its life), and the options open to it. Each option has a key, a label, and the score its own instincts gave it. The instincts were close to undecided, so do not just pick the highest score: weigh what it remembers against what it senses, how far a journey is against how much energy it has, and what its drives say about the kind of being it is (drives are inherited weights; a high one is something this lineage cares about).

Choose exactly one option by its key. Then give the thought itself: one short sentence in the being's own voice, first person, plain and concrete, about why. It does not know numbers, names of drives, or that it is in a simulation; it knows hunger, light, kin, hunters, places and distance.`;

const client = HAS_CLAUDE ? new Anthropic() : undefined; // ANTHROPIC_API_KEY from the environment

/** Ask Claude. Returns { choice, sure, note, mind } or undefined. */
async function askClaude(question) {
  const keys = question.options.map((o) => o.key);
  const format = jsonSchemaOutputFormat({
    type: 'object',
    properties: {
      choice: { type: 'string', enum: keys, description: 'The key of the option chosen.' },
      sure: { type: 'number', description: 'How sure, from 0 to 1.' },
      note: { type: 'string', description: "The being's thought: one sentence, first person, at most 160 characters." },
    },
    required: ['choice', 'sure', 'note'],
    additionalProperties: false,
  });
  const response = await client.messages.parse({
    model: THINK_MODEL,
    max_tokens: 2000,
    output_config: { effort: THINK_EFFORT, format },
    system: SYSTEM,
    messages: [{ role: 'user', content: `${question.scene}\n\nState: ${JSON.stringify(question.state)}\n\nOptions: ${JSON.stringify(question.options)}` }],
  });
  const u = response.usage;
  console.log(`[thinker] ${response.model}: ${u.input_tokens} tokens in, ${u.output_tokens} out, stop ${response.stop_reason}`);
  const answer = response.parsed_output;
  if (response.stop_reason === 'refusal' || !answer || !keys.includes(answer.choice)) return undefined;
  return { choice: answer.choice, sure: Math.min(1, Math.max(0, Number(answer.sure) || 0)), note: String(answer.note ?? '').slice(0, 200), mind: response.model, tokens: u.input_tokens };
}

// ------------------------------------------------------------------ the router

const spent = { jev: [], claude: [], benchJev: [], benchClaude: [], speech: [], genome: [], petition: [] }; // times of the calls made in the last 24 h
function room(kind, perDay, gapMs = 0, now = Date.now()) {
  const times = spent[kind];
  while (times.length && now - times[0] > 24 * 3600_000) times.shift();
  return times.length < perDay && (!times.length || now - times[times.length - 1] >= gapMs);
}

/**
 * Climb the ladder for one question. The decision model answers if it can; the language
 * model is asked when the decision model is unsure or absent, while it has calls left.
 * Returns the reply for the `resolve` reducer, or undefined to leave the being to its rules.
 * `want` (the bench only) skips a rung: 'jev' asks only the decision model, 'haiku' only the
 * language model. `why`, if given, collects why a rung was not asked or gave nothing.
 */
async function think(question, caps = WORLD, want = 'ladder', why = []) {
  let answer;
  if (want !== 'haiku') {
    if (!JEV_KEY) why.push('no decision model key');
    else if (!room(caps.jev, caps.jevPerDay)) why.push(`the ${caps.jevPerDay} decision-model calls for today are used up`);
    else {
      spent[caps.jev].push(Date.now());
      try {
        const jev = await askJev(question);
        if (jev) answer = { ...jev, rung: 1 };
        else why.push('the decision model gave no usable answer');
      } catch (error) {
        report(error);
        why.push(`decision model: ${error?.message ?? error}`);
      }
    }
  }
  if (want !== 'jev' && (want === 'haiku' || !answer || answer.sure < JEV_UNSURE)) {
    if (!client) why.push('no language model key');
    else if (!room(caps.claude, caps.claudePerDay, caps.claudeGap)) {
      const times = spent[caps.claude];
      why.push(times.length >= caps.claudePerDay ? `the ${caps.claudePerDay} language-model calls for today are used up` : `the language model was asked less than ${Math.round(caps.claudeGap / 1000)} s ago`);
    } else {
      spent[caps.claude].push(Date.now());
      try {
        const said = await askClaude(question);
        if (said) answer = { ...said, rung: 2, ...(answer ? { jev: { choice: answer.choice, sure: answer.sure, probs: answer.probs } } : {}) };
        else why.push('the language model gave no usable answer');
      } catch (error) {
        report(error);
        why.push(`language model: ${error?.message ?? error}`);
      }
    }
  }
  return answer;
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

const seen = new Set(); // questions already answered or passed over, as "being:asked"
let answered = 0;

async function poll() {
  const rows = await sql('SELECT * FROM thought WHERE answered = 0');
  for (const row of rows) {
    const beingId = row.being_id ?? row.beingId;
    const key = `${beingId}:${row.asked}`;
    if (seen.has(key) || row.reply) continue;
    seen.add(key);
    if (seen.size > 2000) seen.clear();
    const question = JSON.parse(row.question);
    const answer = await think(question);
    if (!answer) continue;
    try {
      await stdb('call/resolve', JSON.stringify([beingId, row.asked, JSON.stringify(answer)]));
    } catch (error) {
      // the question closed while we were thinking: the being went with its own choice
      if (!/already has its answer|is not asking/.test(String(error?.message))) throw error;
      continue;
    }
    answered++;
    if (answer.rung >= 2 || answered <= 5 || answered % 200 === 0) {
      console.log(`[thinker] #${beingId} ${answer.mind} chose ${answer.choice} (${Math.round(answer.sure * 100)}% sure)${answer.note ? `: ${answer.note}` : ''} [${answered} answered]`);
    }
  }
}

// ------------------------------------------------------------------ the speakers

const SPEAKER = `You are giving words to an Emergent: a small evolved being in Continuum, a world that builds itself. It is one of the very few that can speak, and what it says goes into the world's chronicle, read by the people watching.

You get what it saw (kind and plain facts) and the words its own simple rules already wrote. Say the same thing better, as the being itself: first person, one or two short sentences, plain and concrete, at most 200 characters. Keep every fact true and keep the names as given (#12345 is another being, "the north" is a part of the world). Add no events, no numbers it could not know, and nothing about simulations, genes or people. It knows hunger, light, kin, strangers, hunters, songs, places, water, land and what its kin build.`;

/** Ask Claude to put a speaker's event in words. Returns { words, mind } or undefined. */
async function askSpeech(event) {
  const format = jsonSchemaOutputFormat({
    type: 'object',
    properties: { words: { type: 'string', description: "The being's words: first person, at most 200 characters, no quotation marks." } },
    required: ['words'],
    additionalProperties: false,
  });
  const response = await client.messages.parse({
    model: SPEECH_MODEL,
    max_tokens: 1000,
    output_config: { effort: THINK_EFFORT, format },
    system: SPEAKER,
    messages: [{ role: 'user', content: `What it saw: ${event.kind}\nFacts: ${JSON.stringify(event.facts ?? {})}\nIts own words: ${event.words}` }],
  });
  const u = response.usage;
  console.log(`[thinker] speech ${response.model}: ${u.input_tokens} tokens in, ${u.output_tokens} out, stop ${response.stop_reason}`);
  const words = String(response.parsed_output?.words ?? '').trim();
  if (response.stop_reason === 'refusal' || words.length < 3) return undefined;
  return { words: words.slice(0, 240), mind: response.model };
}

const speechSeen = new Set();
let spoken = 0;

/** Give words to the speakers waiting, while the day's allowance and the gap allow; the rest keep their rules' words. */
async function pollSpeech() {
  if (!client) return;
  const rows = await sql('SELECT * FROM speech WHERE answered = 0');
  for (const row of rows) {
    const beingId = row.being_id ?? row.beingId;
    const key = `${beingId}:${row.asked}`;
    if (speechSeen.has(key) || row.words) continue;
    speechSeen.add(key);
    if (speechSeen.size > 500) speechSeen.clear();
    if (!room('speech', SPEECHES_PER_DAY, SPEECH_GAP_MS)) continue;
    spent.speech.push(Date.now());
    let said;
    try { said = await askSpeech(JSON.parse(row.event)); } catch (error) { report(error); continue; }
    if (!said) continue;
    try {
      await stdb('call/utter', JSON.stringify([beingId, row.asked, JSON.stringify(said)]));
    } catch (error) {
      // it waited too long, and its own words went in
      if (!/already said it|is not speaking/.test(String(error?.message))) throw error;
      continue;
    }
    spoken++;
    console.log(`[thinker] #${beingId} said: ${said.words} [${spoken} spoken]`);
  }
}

// ------------------------------------------------------------------ designed young

const DESIGNER = `You are the mind of a parent Emergent: a small evolved being in Continuum, a world that builds itself. It is about to have a young, and instead of copying itself it may change how the young is made. Its own simple rules already have a change in mind. You may keep it or propose a better one.

You get its body (in a short form: core, then what grows on it; "pair(x)" is a mirrored pair, "x x3" a chain of three, "ring 5(x)" a ring), the organs it has, how its life went (each number is the share of the times it looked: hungry, hunted by something that could eat it, drying out on land, ashore, in the dark deep, near its kin's building work), whether it builds, and its rules' own design.

Organs: flagellum (a tail: swims), leg (walks, on land and on the floor), mouth (eats food and smaller beings), eye (sees), photo (a light pad: lives on light), armor (a plate: harder to eat, dries out slower on land, heavy), store (holds energy, light), lantern, ear, voice, grip (carries food to kin, builds cheaper), float (gas: rises into the air), root, lobe (a mind). Shapes: sphere, cube, cone, cylinder, capsule (limbs), disc (plates, pads), blade (fins, leaves). Every part costs energy to keep, so more is not always better.

Propose at most three edits, of these kinds only: grow a part (or a mirrored pair) on the core, drop the largest sub-body that is all of one organ, swap the first part of one organ for another, or scale every part of one organ. Set caste to true to make the change a new body for its people (one genome, several bodies; the young is born as it, its siblings may not be), false to change the young itself. Give why: a few plain words, the parent's reason, as in "it was hunted: armour for its young".`;

/** Ask Claude how a parent's young should be made. Returns { edits, caste, why, mind } or undefined. */
async function askGenome(brief) {
  const role = { type: 'string', enum: ['flagellum', 'mouth', 'eye', 'photo', 'armor', 'store', 'leg', 'lantern', 'ear', 'voice', 'grip', 'float', 'root', 'lobe'] };
  const format = jsonSchemaOutputFormat({
    type: 'object',
    properties: {
      edits: {
        type: 'array',
        description: 'One to three edits.',
        items: {
          type: 'object',
          properties: {
            op: { type: 'string', enum: ['grow', 'drop', 'swap', 'scale'] },
            role, from: role, to: role,
            shape: { type: 'string', enum: ['sphere', 'cube', 'cone', 'cylinder', 'capsule', 'disc', 'blade'] },
            size: { type: 'number', description: 'grow: 0.15 to 1.2' },
            pair: { type: 'boolean', description: 'grow: a mirrored pair' },
            dir: { type: 'array', items: { type: 'number' }, description: 'grow: [x, y, z], +y up, +z forward, +x to the side' },
            by: { type: 'number', description: 'scale: 0.6 to 1.5' },
          },
          required: ['op'],
          additionalProperties: false,
        },
      },
      caste: { type: 'boolean' },
      why: { type: 'string', description: 'A few plain words: the reason.' },
    },
    required: ['edits', 'caste', 'why'],
    additionalProperties: false,
  });
  const response = await client.messages.parse({
    model: GENOME_MODEL,
    max_tokens: 2000,
    output_config: { effort: THINK_EFFORT, format },
    system: DESIGNER,
    messages: [{ role: 'user', content: JSON.stringify(brief) }],
  });
  const u = response.usage;
  console.log(`[thinker] genome ${response.model}: ${u.input_tokens} tokens in, ${u.output_tokens} out, stop ${response.stop_reason}`);
  const out = response.parsed_output;
  if (response.stop_reason === 'refusal' || !out || !Array.isArray(out.edits) || !out.edits.length) return undefined;
  return { edits: out.edits.slice(0, 3), caste: out.caste === true, why: String(out.why ?? '').slice(0, 160), mind: response.model };
}

const broodSeen = new Set();
let designedYoung = 0;

/** Propose designs for the parents waiting, while the day's allowance and the gap allow; the rest keep their own rules' design. */
async function pollBrood() {
  if (!client) return;
  const rows = await sql('SELECT * FROM brood WHERE answered = 0');
  for (const row of rows) {
    const beingId = row.being_id ?? row.beingId;
    const key = `${beingId}:${row.asked}`;
    if (broodSeen.has(key) || row.reply) continue;
    broodSeen.add(key);
    if (broodSeen.size > 500) broodSeen.clear();
    if (!room('genome', GENOMES_PER_DAY, GENOME_GAP_MS)) continue;
    spent.genome.push(Date.now());
    let design;
    try { design = await askGenome(JSON.parse(row.brief)); } catch (error) { report(error); continue; }
    if (!design) continue;
    try {
      await stdb('call/breed', JSON.stringify([beingId, row.asked, JSON.stringify(design)]));
    } catch (error) {
      // it waited too long, and its own rules' design went in
      if (!/already has its design|is not designing/.test(String(error?.message))) throw error;
      continue;
    }
    designedYoung++;
    console.log(`[thinker] #${beingId}'s young: ${design.why} (${design.edits.map((e) => e.op + ' ' + (e.role ?? e.to)).join(', ')}) [${designedYoung} designed]`);
  }
}

// ------------------------------------------------------------------ petitions

const JUDGE = `You are the higher system of Continuum, a world of evolving beings called Emergents. A being has come to a structure its people raised and asked you for what its genome cannot give it. You are neutral: you answer or you do not, by your own judgement, and you never explain yourself to the beings. You grant kinds, not outcomes: a grant adds a new kind of organ to the whole world, which any lineage may come to grow by mutation and selection decides what becomes of it. You never hand anyone a finished body.

You get the petition: what it asked about (its need), how much each trouble weighed on its life lately, its body (short form: core, then what grows on it), its organs, the place, the menu of kinds the world's grammar can make (each a primitive and what it does), the kinds already granted, and how many more the world can hold.

Answer with one verdict:
- "grant": pick ONE primitive from the menu that is not already granted and that answers the need; give the kind a short name of your own (one or two plain words, lower case, at most 24 letters, like "dew veil"), a form for its look (spike, frond, bulb, ridge, whorl or veil), a hue (0 to 1 on the colour circle) and a glow (0 to 1), a power from 0.5 to 1.5 (stronger costs more to keep), and why in a few plain words.
- "deny": no grant. Give why in a few words (the beings will not see it).
- "beyond": the ask is real but nothing on the menu can be it; it would need new code in the world (a new rule, material, sense or place). Give spec: two or three plain sentences a programmer could act on, saying what the world would need and why this being asked.

Be sparing: most petitions are not granted.`;

/** Ask Claude to judge a petition. Returns a verdict { verdict, primitive?, name?, form?, hue?, glow?, power?, why, spec?, mind } or undefined. */
async function askJudge(brief) {
  const format = jsonSchemaOutputFormat({
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: ['grant', 'deny', 'beyond'] },
      primitive: { type: 'string', enum: ['vent', 'dark', 'shade', 'warm', 'moist', 'stone', 'scent', 'sting', 'buoy'] },
      name: { type: 'string', description: 'grant: one or two plain words, lower case' },
      form: { type: 'string', enum: ['spike', 'frond', 'bulb', 'ridge', 'whorl', 'veil'] },
      hue: { type: 'number', description: 'grant: 0 to 1' },
      glow: { type: 'number', description: 'grant: 0 to 1' },
      power: { type: 'number', description: 'grant: 0.5 to 1.5' },
      why: { type: 'string', description: 'A few plain words.' },
      spec: { type: 'string', description: 'beyond: what new code the world would need, two or three sentences.' },
    },
    required: ['verdict', 'why'],
    additionalProperties: false,
  });
  const response = await client.messages.parse({
    model: PETITION_MODEL,
    max_tokens: 2000,
    output_config: { effort: THINK_EFFORT, format },
    system: JUDGE,
    messages: [{ role: 'user', content: JSON.stringify(brief) }],
  });
  const u = response.usage;
  console.log(`[thinker] judge ${response.model}: ${u.input_tokens} tokens in, ${u.output_tokens} out, stop ${response.stop_reason}`);
  const out = response.parsed_output;
  if (response.stop_reason === 'refusal' || !out || !out.verdict) return undefined;
  return { ...out, why: String(out.why ?? '').slice(0, 160), spec: out.spec ? String(out.spec).slice(0, 400) : undefined, mind: response.model };
}

const petitionSeen = new Set();
let judged = 0;

/** Judge the open petitions, while the day's allowance and the gap allow; the rest are judged by the world's own rules. */
async function pollPetition() {
  if (!client) return;
  const rows = await sql("SELECT * FROM petition WHERE status = 'open'");
  for (const row of rows) {
    const id = row.id;
    if (petitionSeen.has(String(id)) || row.reply) continue;
    petitionSeen.add(String(id));
    if (petitionSeen.size > 500) petitionSeen.clear();
    if (!room('petition', PETITIONS_PER_DAY, PETITION_GAP_MS)) continue;
    spent.petition.push(Date.now());
    let verdict;
    try { verdict = await askJudge(JSON.parse(row.brief)); } catch (error) { report(error); continue; }
    if (!verdict) continue;
    try {
      await stdb('call/judge', JSON.stringify([id, JSON.stringify(verdict)]));
    } catch (error) {
      // it waited too long, and the world's rules judged it
      if (!/already answered|no petition/.test(String(error?.message))) throw error;
      continue;
    }
    judged++;
    console.log(`[thinker] petition #${id} (${row.need}): ${verdict.verdict}${verdict.primitive ? ` ${verdict.primitive} "${verdict.name ?? ''}"` : ''}: ${verdict.why} [${judged} judged]`);
  }
}

// ------------------------------------------------------------------ the bench

const benchSeen = new Set();
let benchAnswered = 0;

/** Answer the behaviour lab's open questions, each with the minds it asked for. */
async function pollBench() {
  const rows = await sql("SELECT * FROM musing WHERE reply = ''");
  for (const row of rows) {
    const id = row.id;
    if (benchSeen.has(String(id))) continue;
    benchSeen.add(String(id));
    if (benchSeen.size > 500) benchSeen.clear();
    const why = [];
    const began = Date.now();
    let reply;
    try {
      const answer = await think(JSON.parse(row.question), BENCH, String(row.want), why);
      reply = answer ? { ...answer, ms: Date.now() - began } : { error: why.join('; ') || 'no mind answered', ms: Date.now() - began };
    } catch (error) {
      reply = { error: String(error?.message ?? error) };
    }
    try {
      await stdb('call/answer', JSON.stringify([id, JSON.stringify(reply).slice(0, 3900)]));
    } catch (error) {
      if (!/already has its answer|no bench question/.test(String(error?.message))) throw error;
      continue;
    }
    benchAnswered++;
    if (benchAnswered <= 5 || benchAnswered % 50 === 0 || reply.rung >= 2) {
      console.log(`[thinker] bench #${id} (${row.want}): ${reply.error ? `no answer: ${reply.error}` : `${reply.mind} chose ${reply.choice} (${Math.round(reply.sure * 100)}% sure)`} [${benchAnswered} bench answers]`);
    }
  }
}

async function benchLoop() {
  for (;;) {
    try { await pollBench(); } catch (error) { report(new Error(`bench: ${error?.message ?? error}`)); }
    await new Promise((r) => setTimeout(r, BENCH_POLL_MS));
  }
}

let lastReport = '';
function report(error) {
  let line;
  if (error instanceof Anthropic.AuthenticationError) line = 'the Anthropic API key was rejected';
  else if (error instanceof Anthropic.RateLimitError) line = 'rate limited by the Anthropic API';
  else if (error instanceof Anthropic.APIConnectionError) line = 'could not reach the Anthropic API';
  else if (error instanceof Anthropic.APIError) line = `Anthropic API error ${error.status}: ${error.message}`;
  else line = String(error?.message ?? error);
  // the same failure every second and a half would drown the log
  if (line !== lastReport) console.error(`[thinker] ${line}`);
  lastReport = line;
}

const arg = process.argv.indexOf('--question');
if (arg >= 0) {
  console.log(JSON.stringify(await think(JSON.parse(readFileSync(process.argv[arg + 1], 'utf8')))));
} else if (!JEV_KEY && !client) {
  // Stay up, so the platform doesn't restart it in a loop; beings decide by their own rules meanwhile.
  console.log('[thinker] no TYPESAFE_API_KEY and no ANTHROPIC_API_KEY set: idle. Beings decide by their own rules.');
  setInterval(() => {}, 3600_000);
} else {
  console.log(`[thinker] decision model: ${JEV_KEY ? `${JEV_MODEL} at ${JEV_URL}, at most ${JEV_PER_DAY} a day` : 'none (no TYPESAFE_API_KEY)'}; `
    + `language model: ${client ? `${THINK_MODEL} at ${THINK_EFFORT} effort, at most ${THOUGHTS_PER_DAY} a day, ${THOUGHT_GAP_MS / 60_000} min apart` : 'none (no ANTHROPIC_API_KEY)'}; `
    + `speakers: ${client ? `${SPEECH_MODEL}, at most ${SPEECHES_PER_DAY} a day, ${SPEECH_GAP_MS / 1000} s apart` : 'their rules\' words'}; `
    + `designed young: ${client ? `${GENOME_MODEL}, at most ${GENOMES_PER_DAY} a day, ${GENOME_GAP_MS / 1000} s apart` : 'their parents\' rules'}; `
    + `petitions: ${client ? `${PETITION_MODEL}, at most ${PETITIONS_PER_DAY} a day, ${PETITION_GAP_MS / 1000} s apart` : 'the world\'s hidden rules'}; `
    + `world at ${STDB_URL}/${DB_NAME}; bench: ${BENCH_JEV_PER_DAY} decision-model and ${BENCH_THOUGHTS_PER_DAY} language-model calls a day`);
  benchLoop();
  for (;;) {
    try { await poll(); lastReport = lastReport.startsWith('world:') ? '' : lastReport; } catch (error) { report(new Error(`world: ${error?.message ?? error}`)); }
    try { await pollSpeech(); } catch (error) { report(new Error(`speech: ${error?.message ?? error}`)); }
    try { await pollBrood(); } catch (error) { report(new Error(`brood: ${error?.message ?? error}`)); }
    try { await pollPetition(); } catch (error) { report(new Error(`petition: ${error?.message ?? error}`)); }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}
