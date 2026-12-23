/**
 * The Emergent bench, room one: the body studio. Summon any genome, see it at every stage of growing up,
 * read what the rules make of it, change its body program by hand, and breed it by picking from a litter.
 * Runs entirely in this tab with the world's own rules (`@sim`); it never writes to the live world.
 * See docs/world/BENCH.md.
 */
import '../style.css';
import './bench.css';
import { decodeGenome, mulberry32, mutate, phenotype, primordialGenome, sanitize, type BodyNode, type Genome, type PartNode } from '@sim';
import bestiaryText from '../../../docs/world/bestiary.json?raw';
import { readHash, writeHash, type BenchState, type LightView, type StageView } from './link';
import { readout } from './readout';
import { BenchStage, Thumbnailer } from './stage';
import { LabRoom } from './lab';
import { PoolRoom } from './pools';
import { WalkRoom } from './walks';
import { TankRoom, type GenomeChoice } from './tanks';
import { bud, childrenOf, duplicate, fieldsOf, labelOf, nodeAt, samePath, setAt, setField, unwrap, wrap, type Path, type Wrapper } from './tree';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SHELF = 'continuum.bench.shelf';
const LITTER = 12;

interface Beast { name: string; hue: number; note: string; body: BodyNode }
const BESTIARY = (JSON.parse(bestiaryText) as { bodies: Beast[] }).bodies;

const server = import.meta.env.VITE_SPACETIME_URL as string | undefined;
const db = (import.meta.env.VITE_SPACETIME_DB as string | undefined) ?? 'continuum';
const sqlUrl = server ? `${server.replace(/^ws/, 'http').replace(/\/$/, '')}/v1/database/${db}/sql` : undefined;

// ------------------------------------------------------------------ state

const state: BenchState = { stage: 'all', light: 'day', seed: 1 };
let genome: Genome = fromBestiary(BESTIARY[1]?.name ?? 'Mote');
let selected: Path = [];
const undo: Genome[] = [];
const redo: Genome[] = [];

const stage = new BenchStage($<HTMLCanvasElement>('view'), $('labels'));
const thumbs = new Thumbnailer(140);

function fromBestiary(name: string): Genome {
  const beast = BESTIARY.find((b) => b.name.toLowerCase() === name.toLowerCase()) ?? BESTIARY[0];
  const g = primordialGenome(mulberry32(7));
  g.hue = beast.hue;
  g.body = beast.body as PartNode;
  delete g.recipe;
  return sanitize(g);
}

function note(text: string, kind: 'info' | 'warn' = 'info') {
  const el = $('note');
  el.textContent = text;
  el.className = kind;
  if (text) setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 6000);
}

/**
 * Make `next` the genome on the bench. Every genome passes `sanitize()`, the guard the world uses; if the
 * guard had to change the body (a budget, a clamp), the bench says so.
 */
function use(next: Genome, opts: { record?: boolean; frame?: boolean; why?: string; keepPick?: boolean } = {}) {
  const raw = JSON.stringify(next.body);
  const clean = sanitize(JSON.parse(JSON.stringify(next)) as Genome);
  if (opts.why === 'summon' && !opts.keepPick) ($('bestiary') as HTMLSelectElement).value = '';
  if (opts.record !== false) { undo.push(genome); if (undo.length > 100) undo.shift(); redo.length = 0; }
  genome = clean;
  if (!nodeAt(genome.body, selected)) selected = [];
  if (JSON.stringify(clean.body) !== raw && opts.why !== 'summon') note('The guard changed the body to keep it within the limits every genome must meet (parts, nodes, sizes, reach).', 'warn');
  stage.show(genome, state.stage, !opts.frame);
  drawAll();
}

// ------------------------------------------------------------------ drawing the panels

function drawAll() {
  drawReadout();
  drawTree();
  drawFields();
  drawGenes();
  scheduleLitter();
  $<HTMLButtonElement>('undo').disabled = !undo.length;
  $<HTMLButtonElement>('redo').disabled = !redo.length;
  keepAddress();
}

// the address bar always holds the bench link for what is on the bench, so a reload or a bookmark keeps it
let addressTimer = 0;
function keepAddress() {
  clearTimeout(addressTimer);
  addressTimer = window.setTimeout(async () => history.replaceState(null, '', location.pathname + location.search + (await writeHash({ ...state, genome }))), 400);
}

function drawReadout() {
  const r = readout(genome);
  $('facts').innerHTML = r.facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  $('bill').innerHTML = r.bill;
  $('stages').innerHTML = r.stages;
}

function drawTree() {
  const out: string[] = [];
  const walk = (n: BodyNode, path: Path, depth: number) => {
    const sel = samePath(path, selected) ? ' sel' : '';
    out.push(`<li class="op-${n.op}${sel}" data-path='${JSON.stringify(path)}' style="padding-left:${6 + depth * 14}px">${labelOf(n, path.length === 0)}</li>`);
    for (const c of childrenOf(n)) walk(c.node, [...path, c.step], depth + 1);
  };
  walk(genome.body, [], 0);
  $('tree').innerHTML = out.join('');
}

function drawFields() {
  const n = nodeAt(genome.body, selected);
  const box = $('fields');
  if (!n) { box.innerHTML = ''; return; }
  const isCore = selected.length === 0;
  const html: string[] = [];
  for (const fd of fieldsOf(n, isCore)) {
    const v = (n as unknown as Record<string, unknown>)[fd.key];
    if (fd.kind === 'range') {
      html.push(`<label class="field"><span>${fd.label}</span><input type="range" data-key="${fd.key}" min="${fd.min}" max="${fd.max}" step="${fd.step}" value="${v}"><b>${Number(v).toFixed(fd.step >= 1 ? 0 : 2)}</b></label>`);
    } else if (fd.kind === 'choice') {
      html.push(`<label class="field"><span>${fd.label}</span><select data-key="${fd.key}">${fd.options.map((o) => `<option${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select></label>`);
    } else {
      const d = v as number[];
      ['x (right)', 'y (up)', 'z (forward)'].forEach((axis, i) => {
        html.push(`<label class="field"><span>${i === 0 ? 'Direction ' : ''}${axis}</span><input type="range" data-dir="${i}" min="-1" max="1" step="0.01" value="${d[i]}"><b>${d[i].toFixed(2)}</b></label>`);
      });
    }
  }
  if (!html.length) html.push('<p class="note">A pair has nothing to set: it grows its sub-body and the mirror image of it.</p>');
  box.innerHTML = html.join('');
  // which actions make sense for this node
  const part = n.op === 'part';
  const act = (id: string, on: boolean) => { $<HTMLButtonElement>(id).disabled = !on; };
  act('wrapRepeat', part && !isCore);
  act('wrapMirror', !isCore);
  act('wrapRing', !isCore);
  act('unwrap', !part);
  act('budIt', part);
  act('dupIt', typeof selected[selected.length - 1] === 'number');
  act('dropIt', !isCore);
}

function drawGenes() {
  $<HTMLInputElement>('hue').value = String(genome.hue);
  $<HTMLInputElement>('growth').value = String(genome.growth ?? 20);
  $('growthVal').textContent = (genome.growth ?? 20).toFixed(0);
  $('hueSwatch').style.background = `hsl(${genome.hue * 360}deg 60% 55%)`;
}

// ------------------------------------------------------------------ the litter

let litterTimer = 0;
let litter: Genome[] = [];
function scheduleLitter() {
  clearTimeout(litterTimer);
  litterTimer = window.setTimeout(drawLitter, 250);
}
function drawLitter() {
  const rng = mulberry32(state.seed * 7919 + 13);
  litter = Array.from({ length: LITTER }, () => mutate(genome, rng));
  const pictures = thumbs.shots(litter);
  $('litter').innerHTML = litter.map((g, i) => `<button class="pup" data-i="${i}" title="Pick this child"><img src="${pictures[i]}" alt=""><span>${countParts(g)} parts</span></button>`).join('');
}
const countParts = (g: Genome) => phenotype(g).parts;

// ------------------------------------------------------------------ summoning

async function summonLive(id: number) {
  if (!sqlUrl) { note('This build has no live world to ask (no database address).', 'warn'); return; }
  note(`Asking the live world for #${id}…`);
  try {
    const res = await fetch(sqlUrl, { method: 'POST', body: `select dna from genome where being_id = ${Math.floor(id)}` });
    if (!res.ok) throw new Error(await res.text());
    const [table] = (await res.json()) as [{ rows: unknown[][] }];
    const dna = table?.rows?.[0]?.[0];
    if (typeof dna !== 'string') { note(`The live world has no record of #${id}: it may have died and been forgotten.`, 'warn'); return; }
    use(decodeGenome(dna), { frame: true, why: 'summon' });
    note(`#${id} from the live world.`);
  } catch (err) {
    note(`Could not reach the live world: ${String(err).slice(0, 160)}`, 'warn');
  }
}

function loadShelf(): { name: string; genome: Genome }[] {
  try { return JSON.parse(localStorage.getItem(SHELF) ?? '[]'); } catch { return []; }
}
function saveShelf(items: { name: string; genome: Genome }[]) {
  localStorage.setItem(SHELF, JSON.stringify(items));
  drawShelf();
}
function drawShelf() {
  const items = loadShelf();
  $('shelf').innerHTML = items.length
    ? items.map((it, i) => `<li><button data-load="${i}">${it.name.replace(/[<&]/g, '')}</button><button class="x" data-drop="${i}" title="Take it off the shelf">×</button></li>`).join('')
    : '<li class="note">Nothing kept yet.</li>';
}

// ------------------------------------------------------------------ wiring

function edit(next: PartNode) {
  use({ ...genome, body: next });
}

$('tree').addEventListener('click', (e) => {
  const li = (e.target as HTMLElement).closest('li[data-path]') as HTMLElement | null;
  if (!li) return;
  selected = JSON.parse(li.dataset.path!) as Path;
  drawTree();
  drawFields();
});

$('fields').addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const n = nodeAt(genome.body, selected);
  if (!n) return;
  const out = el.parentElement?.querySelector('b');
  if (el.dataset.dir !== undefined && n.op === 'part') {
    const d = [...n.dir] as [number, number, number];
    d[Number(el.dataset.dir)] = Number(el.value);
    if (out) out.textContent = Number(el.value).toFixed(2);
    // live while dragging, one undo step per drag
    use({ ...genome, body: setField(genome.body, selected, 'dir', d) }, { record: e.type === 'change' });
    return;
  }
  const key = el.dataset.key!;
  const value = el instanceof HTMLSelectElement ? el.value : Number(el.value);
  if (out) out.textContent = typeof value === 'number' ? value.toFixed(Number((el as HTMLInputElement).step) >= 1 ? 0 : 2) : value;
  use({ ...genome, body: setField(genome.body, selected, key, value) }, { record: false });
});
// a drag of a slider is one step to undo: recorded when it is let go
let before: Genome | undefined;
$('fields').addEventListener('pointerdown', () => { before = genome; });
$('fields').addEventListener('change', () => {
  if (before && before !== genome) { undo.push(before); redo.length = 0; }
  before = undefined;
  drawFields();
  $<HTMLButtonElement>('undo').disabled = !undo.length;
});

const wrapWith = (how: Wrapper) => () => edit(wrap(genome.body, selected, how));
$('wrapRepeat').onclick = wrapWith('repeat');
$('wrapMirror').onclick = wrapWith('mirror');
$('wrapRing').onclick = wrapWith('ring');
$('unwrap').onclick = () => edit(unwrap(genome.body, selected));
$('budIt').onclick = () => {
  const n = nodeAt(genome.body, selected);
  const kids = n?.op === 'part' ? n.kids?.length ?? 0 : 0;
  edit(bud(genome.body, selected, $<HTMLSelectElement>('budRole').value as PartNode['role']));
  selected = [...selected, kids];
  drawTree();
  drawFields();
};
$('dupIt').onclick = () => edit(duplicate(genome.body, selected));
$('dropIt').onclick = () => {
  const next = setAt(genome.body, selected, undefined);
  selected = selected.slice(0, -1);
  while (selected.length && !nodeAt(next, selected)) selected = selected.slice(0, -1);
  edit(next);
};

$('hue').addEventListener('input', (e) => use({ ...genome, hue: Number((e.target as HTMLInputElement).value) }, { record: false }));
$('growth').addEventListener('input', (e) => use({ ...genome, growth: Number((e.target as HTMLInputElement).value) }, { record: false }));

$('undo').onclick = () => {
  const prev = undo.pop();
  if (!prev) return;
  redo.push(genome);
  use(prev, { record: false });
};
$('redo').onclick = () => {
  const next = redo.pop();
  if (!next) return;
  undo.push(genome);
  use(next, { record: false });
};
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).matches('input, textarea, select')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? $('redo') : $('undo')).click(); }
});

// summon
$('bestiary').innerHTML = '<option value="">(choose)</option>' + BESTIARY.map((b) => `<option value="${b.name}" title="${b.note}">${b.name}</option>`).join('');
$('bestiary').addEventListener('change', (e) => {
  const name = (e.target as HTMLSelectElement).value;
  if (name) use(fromBestiary(name), { frame: true, why: 'summon', keepPick: true });
});
$('firstCell').onclick = () => use(primordialGenome(mulberry32(Date.now() & 0xffff)), { frame: true, why: 'summon' });
$('drift').onclick = () => {
  // a random line of descent: twenty generations of chance, no selection
  const rng = mulberry32((Date.now() & 0xffffff) ^ state.seed);
  let g = genome;
  for (let i = 0; i < 20; i++) g = mutate(g, rng);
  use(g, { frame: true });
  note('Twenty generations of chance from the last body, with nothing choosing.');
};
$('liveForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = Number($<HTMLInputElement>('liveId').value.replace('#', ''));
  if (id > 0) void summonLive(id);
});
$('pasteGo').onclick = () => {
  try {
    const g = JSON.parse($<HTMLTextAreaElement>('paste').value) as Genome;
    // a bare body is welcome too: it gets the current genome's other genes
    use(g && (g as unknown as { op?: string }).op ? { ...genome, body: g as unknown as PartNode } : g, { frame: true, why: 'summon' });
    note('Genome read.');
  } catch (err) {
    note(`That is not a genome: ${String(err).slice(0, 120)}`, 'warn');
  }
};
$('copyJson').onclick = async () => {
  await navigator.clipboard.writeText(JSON.stringify(genome, null, 1));
  note('Genome copied as JSON.');
};

// shelf
$('keep').onclick = () => {
  const name = $<HTMLInputElement>('keepName').value.trim() || `Body ${loadShelf().length + 1}`;
  saveShelf([...loadShelf(), { name, genome }]);
  $<HTMLInputElement>('keepName').value = '';
  note(`Kept “${name}” on the shelf (in this browser).`);
};
$('shelf').addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const items = loadShelf();
  if (t.dataset.load) use(items[Number(t.dataset.load)].genome, { frame: true, why: 'summon' });
  if (t.dataset.drop) { items.splice(Number(t.dataset.drop), 1); saveShelf(items); }
});

// view
function pick(group: string, value: string) {
  document.querySelectorAll<HTMLButtonElement>(`[data-${group}]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[group] === value)));
}
document.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((b) => b.onclick = () => {
  state.stage = b.dataset.stage as StageView;
  pick('stage', state.stage);
  stage.show(genome, state.stage);
  keepAddress();
});
document.querySelectorAll<HTMLButtonElement>('[data-light]').forEach((b) => b.onclick = () => {
  state.light = b.dataset.light as LightView;
  pick('light', state.light);
  stage.light(state.light);
  keepAddress();
});
$('motion').addEventListener('input', (e) => { stage.motion = Number((e.target as HTMLInputElement).value); });
$('think').addEventListener('input', (e) => { stage.think = Number((e.target as HTMLInputElement).value); });
$<HTMLInputElement>('detailed').onchange = (e) => {
  stage.detailed = (e.target as HTMLInputElement).checked;
  stage.show(genome, state.stage, true);
  note(`${Math.round(stage.cost.triangles).toLocaleString()} triangles, built in ${Math.round(stage.cost.ms)} ms`);
};
$<HTMLInputElement>('turn').onchange = (e) => { stage.turntable = (e.target as HTMLInputElement).checked; };
// handy for poking at the bench from the devtools console, as in the game
Object.assign(window, { bench: { stage } });
stage.onTurntable = (on) => { $<HTMLInputElement>('turn').checked = on; };
$('newLitter').onclick = () => { state.seed++; drawLitter(); keepAddress(); };
$('litter').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('.pup') as HTMLElement | null;
  if (!b) return;
  use(litter[Number(b.dataset.i)]);
  note('Picked: the bench now holds that child, and shows its own litter.');
});
$('share').onclick = async () => {
  const url = location.origin + location.pathname + (await writeHash({ ...state, genome }));
  try { await navigator.clipboard.writeText(url); note('Bench link copied: it opens this exact body, view and litter.'); }
  catch { prompt('Bench link', url); }
};

// ------------------------------------------------------------------ rooms

type Room = NonNullable<BenchState['room']>;
let room: Room = 'studio';
/** The bodies a tank can hold: the one in the studio, the shelf, the bestiary. */
const choices = (): GenomeChoice[] => [
  { key: 'studio', label: 'The body in the studio', genome: () => genome },
  ...loadShelf().map((it, i) => ({ key: `shelf:${i}`, label: `Shelf: ${it.name}`, genome: () => it.genome })),
  ...BESTIARY.map((b) => ({ key: `bestiary:${b.name}`, label: `Bestiary: ${b.name}`, genome: () => fromBestiary(b.name) })),
];
const tanks = new TankRoom($('tanks'), choices);
const lab = new LabRoom($('lab'), choices);
const pool = new PoolRoom($('pool'), choices, (g) => { enter('studio'); use(g, { frame: true, why: 'summon' }); });
const walk = new WalkRoom($('walk'), choices, (g) => { enter('studio'); use(g, { frame: true, why: 'summon' }); });
function enter(next: Room) {
  room = next;
  document.body.classList.toggle('room-tanks', room === 'tanks');
  document.body.classList.toggle('room-lab', room === 'lab');
  $('tanks').classList.toggle('hidden', room !== 'tanks');
  $('lab').classList.toggle('hidden', room !== 'lab');
  document.body.classList.toggle('room-pool', room === 'pool');
  $('pool').classList.toggle('hidden', room !== 'pool');
  pool.rest(room !== 'pool');
  document.body.classList.toggle('room-walk', room === 'walk');
  $('walk').classList.toggle('hidden', room !== 'walk');
  walk.rest(room !== 'walk');
  pick('room', room);
  if (room === 'tanks') tanks.refresh();
  else if (room === 'lab') lab.refresh();
  else if (room === 'pool') pool.refresh();
  else if (room === 'walk') walk.refresh();
  else stage.resize();
  state.room = room;
  keepAddress();
}
document.querySelectorAll<HTMLButtonElement>('[data-room]').forEach((b) => b.onclick = () => enter(b.dataset.room as Room));

// ------------------------------------------------------------------ start

async function start() {
  const from = await readHash(location.hash);
  Object.assign(state, { stage: from.stage ?? state.stage, light: from.light ?? state.light, seed: from.seed ?? state.seed });
  pick('stage', state.stage);
  pick('light', state.light);
  stage.light(state.light);
  drawShelf();
  const named = from.genome || from.being ? '' : BESTIARY.find((b) => b.name.toLowerCase() === (from.bestiary ?? BESTIARY[1]?.name ?? '').toLowerCase())?.name ?? '';
  if (from.genome) use(from.genome, { record: false, frame: true, why: 'summon' });
  else use(fromBestiary(named || BESTIARY[0].name), { record: false, frame: true, why: 'summon' });
  ($('bestiary') as HTMLSelectElement).value = named;
  if (from.being) void summonLive(from.being);
  // #room=lab&fork=1234 (the game's "Watch in the lab"): the live world around that being
  const forkId = Number(new URLSearchParams(location.hash.slice(1)).get('fork'));
  if (forkId) { enter('lab'); void lab.fork(forkId); }
  else enter(from.room ?? 'studio');
  const loop = (ms: number) => { if (room === 'studio') stage.draw(); else if (room === 'lab') lab.draw(ms / 1000); else if (room === 'pool') pool.draw(ms / 1000); else if (room === 'walk') walk.draw(ms / 1000); else tanks.draw(ms / 1000); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
void start();

// for headless checks and the console of a curious visitor
(window as unknown as { bench: unknown }).bench = { stage, tanks, lab, pool, walk, get genome() { return genome; }, use, state, enter };
