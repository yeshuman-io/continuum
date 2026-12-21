/**
 * The bench's third room: the behaviour lab. One small world (a trial tank) runs in this tab, tick by
 * tick, and one being in it is watched closely: what it senses and remembers, the pulls that make its
 * heading, where every bit of its energy goes, and what it asks the real minds (Jev, Haiku) when its
 * rules are unsure. The run can be stepped, rewound and replayed exactly: a saved moment every second,
 * and everything done to the world from outside (a mind's answer, a planted memory, a question asked
 * by hand) is kept as an event at its tick, so a replay does it again at the same tick.
 * See docs/world/BENCH.md.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  acceptThought, choose, CognitionTier, groundAt, lobeOf, mindDials, mindFor, mindOf, phenotypeAt, questionOf, remember, sanitize, SEA_LEVEL, sunAt,
  THINK_EVERY, TICK_SECONDS, vividness, weigh, type Genome, type PartNode, type PlaceKind, type Thought, type TickTrace, type World,
} from '@sim';
import { FORK_HALF, forkBox, forkFromRows, type Row } from '../../../server/src/bench/fork';
import { FORK_SCENARIO, SCENARIOS, scenarioById, Tank, type TankSave } from '../../../server/src/bench/tank';
import { buildBody, setBodyTime, type Body } from '../bodies';
import { askMind, mindsReachable, type MindReply, type Want } from './minds';
import { arenaGroup, parseDials, type GenomeChoice } from './tanks';

const server = import.meta.env.VITE_SPACETIME_URL as string | undefined;
const sqlUrl = server ? `${server.replace(/^ws/, 'http').replace(/\/$/, '')}/v1/database/${(import.meta.env.VITE_SPACETIME_DB as string | undefined) ?? 'continuum'}/sql` : undefined;

/** Rows of a query on the live database, keyed by column name made camelCase. */
async function sql(query: string): Promise<Row[]> {
  const r = await fetch(sqlUrl!, { method: 'POST', body: query });
  if (!r.ok) throw new Error(`the live database said ${r.status}: ${(await r.text()).slice(0, 120)}`);
  const [result] = (await r.json()) as { schema: { elements: { name: { some: string } }[] }; rows: unknown[][] }[];
  const names = result.schema.elements.map((e) => e.name.some.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()));
  return result.rows.map((row) => Object.fromEntries(row.map((v, i) => [names[i], v])));
}

/** Rows whose `column` is one of `ids`, a few dozen ids a query. */
async function byIds(table: string, column: string, ids: number[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    if (chunk.length) out.push(...await sql(`select * from ${table} where ${chunk.map((id) => `${column} = ${id}`).join(' or ')}`));
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const RUNG = ['rules', 'decision model', 'language model', 'reasoning model'];
const MIND_DEFAULTS = { ...mindDials };

/** Something done to the world from outside the tick, kept so a replay does it again at the same tick. */
interface LabEvent { tick: number; what: string; apply: (w: World) => string }

/** One question in the thought log. */
interface Asked {
  tick: number; beingId: number; thought: Thought; want: Want; byHand: boolean;
  reply?: MindReply; outcome?: string; pending: boolean;
}

/** The colour of each pull's arrow, and of its row in the panel. */
const PULL_COLOURS: Record<string, string> = {
  food: '#8fe36a', 'scent of a bloom': '#5fd0c0', 'scent of a vent': '#3fb0ff', 'flee hunters': '#ff5a5a', 'hunt prey': '#ffb84e',
  kin: '#7aa8ff', partner: '#ff7ad9', 'what it hears': '#c08aff', calls: '#ff9bd1', 'a lantern': '#fff07a', structures: '#b0a080', 'building work': '#ff9b4e',
  'sink to its work': '#a08060', 'a wayfarer': '#ffffff', 'its goal': '#ffe14e', 'remembered danger': '#ff3a8a', 'the land': '#c49a5e',
  'light or depth': '#e0e0a0', 'setting out': '#4effd8', roaming: '#8899aa', jitter: '#556070',
};
const PLACE_COLOURS: Record<PlaceKind, number> = { plenty: 0x8fe36a, danger: 0xff4a6a, home: 0xffd24e, work: 0xff9b4e, beacon: 0xc08aff };
const LEDGER: [keyof TickTrace['ledger'] | 'other', string][] = [
  ['light', 'light'], ['food', 'food'], ['prey', 'prey'], ['roots', 'roots'], ['raft', 'raft share'],
  ['upkeep', 'living (upkeep)'], ['moving', 'moving'], ['organs', 'organs at work'], ['drying', 'drying out'], ['bonds', 'raft bonds'],
  ['fall', 'hard landings'], ['given', 'given to kin'], ['full', 'store full, spilled'], ['other', 'building, dividing'],
];

/** A copy of the genome with one more lobe on its core (the lab's way to give any body a mind to test). */
function withLobe(g: Genome, size: number): Genome {
  const out = JSON.parse(JSON.stringify(g)) as Genome;
  const core = out.body as PartNode;
  (core.kids ??= []).push({ op: 'part', shape: 'sphere', role: 'lobe', size, dir: [0, 1, 0] } as PartNode);
  return sanitize(out);
}

export class LabRoom {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.1, 500);
  private controls: OrbitControls;
  private hemi = new THREE.HemisphereLight(0xcfe6ff, 0x3a3226, 1.2);
  private sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
  private terrain?: THREE.Group;
  private arenaId = '';
  private bodies = new Map<number, { body: Body; at: THREE.Vector3; to: THREE.Vector3; yaw: number }>();
  private food: THREE.InstancedMesh;
  private pieces: THREE.InstancedMesh; // building pieces, drawn as blocks tinted by their builder
  private piecesDrawn = '';
  private near = new THREE.Group(); // overlays that move with the watched being
  private far = new THREE.Group(); // overlays fixed in the world: remembered places, the goal
  private sight: THREE.Mesh;
  private ring: THREE.Mesh;
  private ray = new THREE.Raycaster();
  private frameNo = 0;

  tank?: Tank;
  private genome?: Genome;
  private saves: TankSave[] = [];
  private events: LabEvent[] = [];
  private traces = new Map<number, TickTrace>();
  private asked: Asked[] = [];
  private said: { tick: number; text: string }[] = [];
  private startTick = 0;
  private maxTick = 0;
  private playing = false;
  private owed = 0;
  private last = performance.now();
  private waiting = false; // a mind is thinking and the lab waits for it
  private drawnTick = -1;
  private panelAt = 0;
  private overlayTick = -1;
  private planting: PlaceKind | '' = '';
  private diedAt = 0;

  constructor(private root: HTMLElement, private choices: () => GenomeChoice[]) {
    const canvas = root.querySelector('canvas.labView') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.sun.position.set(30, 60, 20);
    this.scene.add(this.hemi, this.sun, this.near, this.far);
    this.food = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.22, 0), new THREE.MeshStandardMaterial({ color: 0xc8ff7a, emissive: 0x4a7a10 }), 800);
    this.food.count = 0;
    this.food.frustumCulled = false;
    this.scene.add(this.food);
    this.pieces = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.9 }), 1500);
    this.pieces.count = 0;
    this.pieces.frustumCulled = false;
    this.scene.add(this.pieces);
    this.sight = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: 0x9fd0ff, wireframe: true, transparent: true, opacity: 0.16, depthWrite: false }));
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 40), new THREE.MeshBasicMaterial({ color: 0xffd58f }));
    this.ring.rotation.x = Math.PI / 2;

    const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
    $<HTMLSelectElement>('#labScenario').innerHTML = SCENARIOS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
    $<HTMLButtonElement>('#labStart').onclick = () => this.start();
    $<HTMLFormElement>('#labForkForm').onsubmit = (e) => {
      e.preventDefault();
      const id = Number($<HTMLInputElement>('#labLiveId').value.replace(/\D/g, ''));
      if (id) void this.fork(id);
    };
    $<HTMLButtonElement>('#labPlay').onclick = () => this.play(!this.playing);
    $<HTMLButtonElement>('#labTick').onclick = () => { this.play(false); this.forward(1); };
    $<HTMLButtonElement>('#labSecond').onclick = () => { this.play(false); this.forward(Math.round(1 / TICK_SECONDS)); };
    $<HTMLButtonElement>('#labDecide').onclick = () => { this.play(false); this.toNextDecision(); };
    $<HTMLButtonElement>('#labBackTick').onclick = () => { this.play(false); this.back(1); };
    $<HTMLButtonElement>('#labBack').onclick = () => { this.play(false); this.back(Math.round(1 / TICK_SECONDS)); };
    $<HTMLButtonElement>('#labBack10').onclick = () => { this.play(false); this.back(Math.round(10 / TICK_SECONDS)); };
    $<HTMLInputElement>('#labTime').oninput = (e) => { this.play(false); this.goto(Number((e.target as HTMLInputElement).value)); };
    $<HTMLButtonElement>('#labAsk').onclick = () => this.askNow();
    root.querySelectorAll<HTMLButtonElement>('[data-plant]').forEach((b) => b.onclick = () => {
      this.planting = this.planting === b.dataset.plant ? '' : (b.dataset.plant as PlaceKind);
      root.querySelectorAll<HTMLButtonElement>('[data-plant]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.plant === this.planting)));
      this.note(this.planting ? `Click the ground to plant a ${this.planting} memory in #${this.watched}.` : '');
    });
    // a click (not a drag) picks a being, or plants a memory
    let down: [number, number] | undefined;
    canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) this.click(e);
      down = undefined;
    });
    $('#labLog').addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest('[data-goto]') as HTMLElement | null;
      if (t) { this.play(false); this.goto(Number(t.dataset.goto)); }
    });
    if (!mindsReachable()) this.note('This build has no live database, so questions cannot reach the real minds.');
  }

  private $<T extends HTMLElement = HTMLElement>(sel: string) { return this.root.querySelector(sel) as T; }
  private note(text: string) { this.$('#labNote').textContent = text; }
  get watched() { return this.tank?.world.watch?.id ?? 0; }
  private get tick() { return this.tank?.world.meta.tick ?? 0; }

  /** Fill the body picker (the studio's body first). */
  refresh() {
    const sel = this.$<HTMLSelectElement>('#labGenome');
    const was = sel.value;
    sel.innerHTML = this.choices().map((c) => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join('');
    if (was && [...sel.options].some((o) => o.value === was)) sel.value = was;
    if (!this.tank && !new URLSearchParams(location.hash.slice(1)).get('fork')) this.start();
  }

  /** A new run: the chosen body, scenario, cast, seed, lobe and dials. */
  start() {
    this.play(false);
    const all = this.choices();
    const choice = all.find((c) => c.key === this.$<HTMLSelectElement>('#labGenome').value) ?? all[0];
    const lobe = Number(this.$<HTMLSelectElement>('#labLobe').value);
    let g = choice.genome();
    if (lobe > 0) g = withLobe(g, lobe);
    this.genome = g;
    const scenario = scenarioById(this.$<HTMLSelectElement>('#labScenario').value) ?? SCENARIOS[0];
    const seed = Number(this.$<HTMLInputElement>('#labSeed').value) || 1;
    const cast = Math.max(1, Math.min(80, Number(this.$<HTMLInputElement>('#labCast').value) || 6));
    // dials: the world's (climate.), the organs' (organ.) and the mind's (mind.)
    const { dials, organ, bad } = this.dials();
    this.begin(new Tank(scenario, g, seed, { dials, organ, cast }), 0);
    const { slots, rung } = mindOf(g);
    this.note(`${bad.length ? `Not a dial: ${bad.join(', ')}. ` : ''}${cast} in ${scenario.name.toLowerCase()}. Its mind: ${rung > CognitionTier.Reflex ? `asks up to a ${RUNG[rung]}, holds ${slots} places` : 'no lobe, reflexes only (give it a lobe above to let it ask)'}. Click a being to watch it.`);
  }

  /** The dials typed in, split into the world's, the organs' and the mind's. */
  private dials() {
    const mind: Record<string, number> = {}, rest: string[] = [];
    for (const word of this.$<HTMLInputElement>('#labDials').value.split(/[\s,;]+/).filter(Boolean)) {
      const m = /^mind\.([A-Za-z]+)=(-?[\d.]+)$/.exec(word);
      if (m && m[1] in mindDials) mind[m[1]] = Number(m[2]);
      else rest.push(word);
    }
    Object.assign(mindDials, MIND_DEFAULTS, mind);
    return parseDials(rest.join(' '));
  }

  /**
   * Copy the live world around a being into the lab and watch it there: its neighbours, their genomes and
   * memories, the food, pieces and sites, at the live world's tick. Bodies run as bred (the Mind choice is not used).
   */
  async fork(id: number) {
    if (!sqlUrl) { this.note('This build has no live world to fork.'); return; }
    this.play(false);
    this.note(`Reading the live world around #${id}…`);
    try {
      const [me] = await sql(`select * from being where id = ${Math.floor(id)}`);
      if (!me) { this.note(`#${id} is not alive in the live world.`); return; }
      const x = Number(me.x), z = Number(me.z), { x0, x1, z0, z1 } = forkBox(x, z);
      const inBox = (m = 0) => `x > ${x0 - m} and x < ${x1 + m} and z > ${z0 - m} and z < ${z1 + m}`;
      const [world] = await sql('select * from world');
      // a crowded piece is made smaller, so the lab can still run it at about the world's own pace
      let beings = await sql(`select * from being where ${inBox()}`);
      const half = beings.length > 600 ? 10 : beings.length > 300 ? 14 : FORK_HALF;
      const within = (r: Row, m = 0) => Math.abs(Number(r.x) - x) < half + m && Math.abs(Number(r.z) - z) < half + m;
      beings = beings.filter((r) => within(r));
      const ids = beings.map((b) => Number(b.id));
      const [genomes, memories, bonds, food, pieces, sites] = await Promise.all([
        byIds('genome', 'being_id', ids), byIds('memory', 'being_id', ids), byIds('bond', 'a', ids),
        sql(`select * from food where ${inBox()}`), sql(`select * from piece where ${inBox(8)}`), sql(`select * from site where ${inBox(8)}`),
      ]);
      const fork = forkFromRows({ world, beings, genomes, memories, food: food.filter((r) => within(r)), pieces: pieces.filter((r) => within(r, 8)), sites: sites.filter((r) => within(r, 8)), bonds }, x, z, half);
      const lin = fork.world.lineage.get(id);
      if (!lin) { this.note(`#${id}'s genome could not be read.`); return; }
      const { dials, organ, bad } = this.dials();
      this.$<HTMLInputElement>('#labLiveId').value = String(id);
      this.begin(new Tank(FORK_SCENARIO, lin.genome, Number(this.$<HTMLInputElement>('#labSeed').value) || 1, { fork, dials, organ }), id);
      const { slots, rung } = mindOf(lin.genome);
      this.note(`${bad.length ? `Not a dial: ${bad.join(', ')}. ` : ''}The live world around #${id} (${half * 2} by ${half * 2}): ${fork.world.beings.size} beings, ${fork.world.food.size} food, ${fork.world.pieces.size} pieces, ${fork.world.minds!.size} remembering. #${id} ${rung > CognitionTier.Reflex ? `can ask up to a ${RUNG[rung]} and holds ${slots} places` : 'has no lobe: reflexes only'}.`);
    } catch (e) {
      this.note(`Could not fork the live world: ${String((e as Error).message ?? e)}`);
    }
  }

  /** Start watching a new tank (made from a scenario or forked from the live world). */
  private begin(tank: Tank, watch: number) {
    this.tank = tank;
    const w = this.tank.world;
    w.watch = { id: w.beings.has(watch) ? watch : [...w.beings.keys()][0] };
    this.saves = [this.tank.save()];
    this.events = [];
    this.traces.clear();
    this.asked = [];
    this.said = [];
    this.startTick = this.maxTick = w.meta.tick;
    this.diedAt = 0;
    this.waiting = false;
    this.buildArena();
    for (const b of this.bodies.values()) { this.scene.remove(b.body.group); b.body.dispose(); }
    this.bodies.clear();
    this.forward(1);
    this.frameWatched();
  }

  private frameDistance() {
    const w = this.tank?.world, lin = w?.lineage.get(this.watched), b = w?.beings.get(this.watched);
    return lin && b ? Math.max(14, phenotypeAt(lin.genome, b.age).radius * 14) : 20;
  }

  /** Bring the camera close to the watched being. */
  private frameWatched() {
    const b = this.tank?.world.beings.get(this.watched);
    if (!b) return;
    const off = this.camera.position.clone().sub(this.controls.target).setLength(this.frameDistance());
    off.y = Math.max(off.y, 5);
    this.controls.target.set(b.x, b.y, b.z);
    this.camera.position.set(b.x, b.y, b.z).add(off.setLength(this.frameDistance()));
    this.controls.update();
  }

  /** The ground, water and fence of the tank (a scenario's arena, or the piece of the live world). */
  private buildArena() {
    const a = this.tank!.arena;
    const key = `${a.x},${a.z},${a.half}`;
    if (this.arenaId === key) return;
    this.arenaId = key;
    if (this.terrain) this.scene.remove(this.terrain);
    const { group, lo, top } = arenaGroup(a);
    this.terrain = group;
    this.scene.add(group);
    this.controls.target.set(a.x, (lo + top) / 2 - 3, a.z);
    this.camera.position.set(a.x + a.half * 1.2, top + a.half * 0.6, a.z + a.half * 1.5);
    this.controls.update();
  }

  // ------------------------------------------------------------------ time

  play(on: boolean) {
    this.playing = on && !!this.tank;
    this.owed = 0;
    this.last = performance.now();
    this.$('#labPlay').textContent = this.playing ? 'Pause' : 'Play';
  }

  /**
   * One tick forward. Replays a tick it has run before exactly (the events at that tick are done
   * again); on new ground it asks the real minds when the watched being's rules are unsure.
   */
  private stepOnce(): boolean {
    const tank = this.tank;
    if (!tank || this.waiting) return false;
    tank.step();
    const w = tank.world, t = w.meta.tick;
    const tr = w.watch?.trace;
    if (tr && tr.tick === t) this.traces.set(t, tr);
    if (this.watched && !w.beings.has(this.watched) && !this.diedAt) this.diedAt = t;
    for (const e of this.events) if (e.tick === t) e.apply(w);
    const fresh = t > this.maxTick;
    if (fresh) {
      this.maxTick = t;
      if (t % 10 === 0) {
        this.saves.push(tank.save());
        if (this.saves.length > 600) this.saves.splice(1, 1); // keep the start, and the last ten minutes
      }
      for (const k of this.traces.keys()) { if (k < t - 6000) this.traces.delete(k); else break; }
      // a question the watched being just put to a mind outside the tick
      const th = w.thoughts?.get(this.watched);
      if (th && !th.answered && th.asked === t && this.$<HTMLInputElement>('#labMinds').checked) this.send(th, false);
    }
    return true;
  }

  private forward(n: number) {
    for (let i = 0; i < n; i++) if (!this.stepOnce()) break;
    this.drawnTick = -1;
  }

  private back(n: number) { this.goto(Math.max(this.startTick, this.tick - n)); }

  /** Go to any tick already run (or run on to it), the same as it went. */
  goto(target: number) {
    const tank = this.tank;
    if (!tank || this.waiting) return;
    target = Math.max(this.startTick, Math.min(target, this.maxTick));
    let save = this.saves[0];
    for (const s of this.saves) if (s.world.meta.tick <= target - 1 && s.world.meta.tick >= save.world.meta.tick) save = s;
    if (target === this.startTick) save = this.saves[0];
    tank.load(save);
    this.diedAt = 0;
    while (this.tick < target) this.stepOnce();
    this.snap = true;
    this.drawnTick = -1;
  }
  private snap = false;

  private toNextDecision() {
    const id = this.watched;
    for (let i = 0; i < THINK_EVERY; i++) {
      if (!this.stepOnce()) break;
      if ((this.tick + id) % THINK_EVERY === 0) break;
    }
    this.drawnTick = -1;
  }

  /** Something is done to the world at this tick from outside: keep it, and forget what came after it before. */
  private act(what: string, apply: (w: World) => string): string {
    const t = this.tick;
    this.events = this.events.filter((e) => e.tick <= t);
    // (a moment saved at this very tick was saved before this was done)
    this.saves = this.saves.filter((s, i) => i === 0 || s.world.meta.tick < t);
    for (const k of [...this.traces.keys()]) if (k > t) this.traces.delete(k);
    this.asked = this.asked.filter((a) => a.tick <= t);
    this.maxTick = t;
    const e: LabEvent = { tick: t, what, apply };
    this.events.push(e);
    const out = apply(this.tank!.world);
    this.drawnTick = -1;
    return out;
  }

  // ------------------------------------------------------------------ minds

  /** Put a being's question to the real minds; when the answer comes, the being hears it at this tick. */
  private send(thought: Thought, byHand: boolean) {
    const want = this.$<HTMLSelectElement>('#labWant').value as Want;
    const wait = this.$<HTMLInputElement>('#labWait').checked;
    const entry: Asked = { tick: this.tick, beingId: thought.beingId, thought: structuredClone(thought), want, byHand, pending: true };
    this.asked.push(entry);
    if (wait) { this.waiting = true; this.note(`#${thought.beingId} is asking ${want === 'ladder' ? 'the minds' : want === 'jev' ? 'Jev' : 'Haiku'}: waiting for the answer…`); }
    this.drawnTick = -1;
    void askMind(thought.question, want).then((reply) => {
      entry.reply = reply;
      entry.pending = false;
      this.waiting = false;
      if (reply.error || !reply.choice) {
        entry.outcome = `No answer: ${reply.error ?? 'nothing usable'}. Its own choice stands.`;
      } else if (!this.tank || entry.tick > this.maxTick || this.tick < entry.tick) {
        entry.outcome = 'The run went back or changed before the answer came.';
      } else {
        const { beingId, asked } = thought;
        entry.outcome = this.act(`answer to #${beingId}`, (w) => {
          const t = w.thoughts?.get(beingId);
          if (!t || t.asked !== asked) return 'The question had gone (the being died or asked again).';
          if (t.answered) return 'Too late: the question had closed and its own choice stood.';
          const ok = acceptThought(w, t, reply, { say: (_k, text) => this.said.push({ tick: w.meta.tick, text }), once: (key) => !w.meta.milestones.includes(key) && !!w.meta.milestones.push(key), changed: () => {} });
          return ok ? `Taken: it now means to ${t.choice === 'here' ? 'stay' : t.choice}, as a ${RUNG[t.rung]} chose.` : 'Not taken: its body cannot hear a mind (no lobe), or the choice was not one offered.';
        });
      }
      this.note('');
      this.drawnTick = -1;
    });
  }

  /** Ask now, whatever its rules think: the question it would put, from what it senses this tick. */
  private askNow() {
    const w = this.tank?.world, id = this.watched;
    const b = w?.beings.get(id), lin = w?.lineage.get(id), tr = this.traces.get(this.tick);
    if (!w || !b || !lin || !tr) { this.note('Step once first: the question is made from what it sensed this tick.'); return; }
    if (this.waiting) return;
    const open = w.thoughts?.get(id);
    if (open && !open.answered) { this.note(`#${id} is already asking.`); return; }
    const mind = mindFor(w, b);
    const options = weigh(mind, tr.percept, lin.genome, b);
    const answer = choose(options);
    const thought: Thought = {
      beingId: id, hue: lin.genome.hue, asked: this.tick, question: questionOf(b, lin, mind, tr.percept, options),
      local: options[answer.choice].key, localSure: answer.sure, choice: '', rung: CognitionTier.Reflex, mind: '', sure: 0, note: '', answered: 0,
    };
    const copy = structuredClone(thought);
    this.act(`question from #${id}`, (world) => { (world.thoughts ??= new Map()).set(id, structuredClone(copy)); return ''; });
    if (options.length < 2) this.note('It has only one option (carry on here). Plant a memory to give it a choice.');
    this.send(w.thoughts!.get(id)!, true);
  }

  // ------------------------------------------------------------------ clicks

  private click(e: PointerEvent) {
    const c = this.renderer.domElement, r = c.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    if (this.planting && this.terrain) {
      const hit = this.ray.intersectObject(this.terrain.getObjectByName('ground')!, false)[0];
      if (hit) this.plant(this.planting, hit.point);
      return;
    }
    const groups = [...this.bodies.entries()];
    const hits = this.ray.intersectObjects(groups.map(([, b]) => b.body.group), true);
    if (!hits.length) return;
    let o: THREE.Object3D | null = hits[0].object;
    while (o && !groups.some(([, b]) => b.body.group === o)) o = o.parent;
    const found = groups.find(([, b]) => b.body.group === o);
    if (found) this.watch(found[0]);
  }

  /** Watch another being. Paused, the lab replays to this tick so its trace is there at once. */
  watch(id: number) {
    const w = this.tank?.world;
    if (!w || !w.beings.has(id)) return;
    w.watch = { id };
    this.diedAt = 0;
    this.traces.clear();
    if (!this.playing) this.goto(this.tick);
    this.drawnTick = -1;
    this.frameWatched();
  }

  private plant(kind: PlaceKind, at: THREE.Vector3) {
    const id = this.watched;
    const w = this.tank?.world;
    const b = w?.beings.get(id);
    if (!w || !b) return;
    // in the water a place is remembered at the depth the being swims at
    const y = groundAt(at.x, at.z) < SEA_LEVEL ? Math.max(at.y + 1, Math.min(b.y, SEA_LEVEL - 0.5)) : at.y + 1;
    const place = { kind, x: at.x, y, z: at.z, strength: 1, tick: this.tick };
    const out = this.act(`${kind} memory for #${id}`, (world) => {
      const being = world.beings.get(id), lin = world.lineage.get(id);
      if (!being || !lin) return '';
      const { slots } = mindOf(lin.genome);
      // the world's own rule: a mind of one place keeps only its home
      return remember(mindFor(world, being).places, slots > 1 ? slots : 0, { ...place }) ? 'kept' : 'refused';
    });
    this.note(out === 'kept' ? `#${id} now remembers a ${kind} place there.` : `#${id} could not keep it: without a lobe it holds only its home.`);
  }

  // ------------------------------------------------------------------ drawing

  draw(t: number) {
    const c = this.renderer.domElement;
    const cw = c.clientWidth, ch = c.clientHeight;
    if (!cw || !ch) return;
    if (c.width !== Math.round(cw * this.renderer.getPixelRatio())) {
      this.renderer.setSize(cw, ch, false);
      this.camera.aspect = cw / ch;
      this.camera.updateProjectionMatrix();
    }
    const now = performance.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (this.playing && this.tank && !this.waiting) {
      const speed = Number(this.$<HTMLSelectElement>('#labSpeed').value);
      this.owed += (dt * speed) / TICK_SECONDS;
      const began = performance.now();
      while (this.owed >= 1 && performance.now() - began < 12) { if (!this.stepOnce()) break; this.owed -= 1; }
      this.owed = Math.min(this.owed, 50);
    }
    const w = this.tank?.world;
    if (!w) return;
    setBodyTime(t);
    const daylight = sunAt(w.meta.tick).light;
    this.hemi.intensity = 0.25 + 0.95 * daylight;
    this.sun.intensity = 0.3 + 1.9 * daylight;
    this.scene.background = new THREE.Color().setHSL(0.6, 0.45, 0.06 + 0.5 * daylight);
    this.syncBodies(daylight);
    const id = this.watched;
    const mine = this.bodies.get(id);
    if (mine) {
      this.near.position.copy(mine.at);
      if (this.$<HTMLInputElement>('#labFollow').checked) this.controls.target.lerp(mine.at, 0.08);
    }
    this.near.visible = !!mine;
    if (this.overlayTick !== this.tick) this.drawOverlays();
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.frameNo++;
    if (this.drawnTick !== this.tick && (now - this.panelAt > 120 || !this.playing)) {
      this.panelAt = now;
      this.drawnTick = this.tick;
      this.drawPanel();
    }
  }

  private syncBodies(daylight: number) {
    const w = this.tank!.world;
    for (const b of w.beings.values()) {
      let v = this.bodies.get(b.id);
      if (!v) {
        const lin = w.lineage.get(b.id);
        if (!lin) continue;
        const body = buildBody(lin.genome, b.id, lin.born, b.age);
        this.scene.add(body.group);
        v = { body, at: new THREE.Vector3(b.x, b.y, b.z), to: new THREE.Vector3(), yaw: 0 };
        this.bodies.set(b.id, v);
      }
      v.to.set(b.x, b.y, b.z);
      if (this.snap) v.at.copy(v.to);
      else v.at.lerp(v.to, this.playing ? 0.35 : 1);
      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0.05) {
        let d = Math.atan2(b.vx, b.vz) - v.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.yaw += d * (this.playing ? 0.15 : 1);
      }
      v.body.group.position.copy(v.at);
      v.body.group.rotation.y = v.yaw;
      v.body.show({ x: v.at.x, y: v.at.y, z: v.at.z, energy: b.energy, age: b.age }, Math.min(1, speed / 3), daylight, this.frameNo,
        { held: false, think: w.thoughts?.get(b.id) && !w.thoughts.get(b.id)!.answered ? 1 : 0 });
    }
    for (const [bid, v] of this.bodies) if (!w.beings.has(bid)) { this.scene.remove(v.body.group); v.body.dispose(); this.bodies.delete(bid); }
    this.snap = false;
    const mat = new THREE.Matrix4();
    let i = 0;
    for (const f of w.food.values()) { if (i >= 800) break; this.food.setMatrixAt(i++, mat.makeTranslation(f.x, f.y, f.z)); }
    this.food.count = i;
    this.food.instanceMatrix.needsUpdate = true;
    // pieces change rarely: redraw them when the set does
    const key = `${w.pieces.size}:${w.meta.nextId}`;
    if (key !== this.piecesDrawn) {
      this.piecesDrawn = key;
      const q = new THREE.Quaternion(), pos = new THREE.Vector3(), size = new THREE.Vector3(), col = new THREE.Color();
      let n = 0;
      for (const p of w.pieces.values()) {
        if (n >= 1500) break;
        this.pieces.setMatrixAt(n, mat.compose(pos.set(p.x, p.y, p.z), q.set(p.qx, p.qy, p.qz, p.qw), size.set(p.sx, p.sy, p.sz)));
        this.pieces.setColorAt(n++, col.setHSL(p.hue, 0.25, 0.55));
      }
      this.pieces.count = n;
      this.pieces.instanceMatrix.needsUpdate = true;
      if (this.pieces.instanceColor) this.pieces.instanceColor.needsUpdate = true;
    }
  }

  /** What the watched being sensed, remembers and wants, and the pulls on it, drawn into the tank. */
  private drawOverlays() {
    this.overlayTick = this.tick;
    const dispose = (g: THREE.Group) => {
      for (const o of [...g.children]) {
        g.remove(o);
        if (o === this.sight || o === this.ring) continue;
        o.traverse((x) => { const m = x as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); });
      }
    };
    dispose(this.near);
    dispose(this.far);
    const w = this.tank!.world, id = this.watched, tr = this.traces.get(this.tick), b = w.beings.get(id);
    if (!tr || !b) return;
    const p = tr.percept;
    // what it can see
    this.sight.scale.setScalar(Math.max(0.5, tr.sight));
    this.ring.scale.setScalar(phenotypeAt(w.lineage.get(id)!.genome, b.age).radius + 0.35);
    this.near.add(this.sight, this.ring);
    const pts: number[] = [], cols: number[] = [];
    const col = new THREE.Color();
    const line = (o: readonly number[], hex: number, clip = Infinity) => {
      const len = Math.hypot(o[0], o[1], o[2]), k = len > clip ? clip / len : 1;
      col.setHex(hex);
      pts.push(0, 0, 0, o[0] * k, o[1] * k, o[2] * k);
      cols.push(col.r, col.g, col.b, col.r, col.g, col.b);
    };
    for (const f of p.food) line(f.offset, 0x8fe36a);
    for (const o of p.beings) line(o.offset, o.canEatMe && !o.kin ? 0xff4a4a : o.canEatIt && !o.kin ? 0xffb84e : o.kin ? 0x7aa8ff : 0x8a96a8);
    for (const s of p.pieces) line(s.offset, 0xb0a080);
    if (p.site) line(p.site.offset, 0xff9b4e);
    if (p.vent) line(p.vent.offset, 0x3fb0ff, 12);
    if (p.bloom) line(p.bloom.offset, 0x5fd0c0, 12);
    if (p.heard) line(p.heard.offset, 0xc08aff, 10);
    for (const c of p.calls ?? []) line(c.offset, 0xff9bd1, 14);
    if (p.lantern) line(p.lantern.offset, 0xfff07a, 14);
    if (p.wayfarer) line(p.wayfarer.offset, 0xffffff, 14);
    if (pts.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      this.near.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthTest: false })));
    }
    // the pulls on it, and the way it chose to swim
    const pulls = Object.entries(tr.pulls).map(([name, v]) => ({ name, v, len: Math.hypot(v[0], v[1], v[2]) })).filter((x) => x.len > 1e-4);
    const top = Math.max(1e-6, ...pulls.map((x) => x.len));
    for (const x of pulls) {
      if (x.len < top * 0.04) continue;
      const dir = new THREE.Vector3(x.v[0], x.v[1], x.v[2]).normalize();
      this.near.add(new THREE.ArrowHelper(dir, new THREE.Vector3(), 1 + 5 * (x.len / top), new THREE.Color(PULL_COLOURS[x.name] ?? '#cccccc'), 0.5, 0.28));
    }
    const th = tr.intent.thrust, eff = Math.hypot(th[0], th[1], th[2]);
    if (eff > 1e-4) this.near.add(new THREE.ArrowHelper(new THREE.Vector3(th[0], th[1], th[2]).normalize(), new THREE.Vector3(), 2 + 6 * eff, 0xffffff, 0.8, 0.45));
    // what it remembers, and where it has set out for
    const mind = w.minds?.get(id);
    for (const pl of mind?.places ?? []) {
      const v = vividness(pl, this.tick);
      const g = groundAt(pl.x, pl.z);
      const pin = new THREE.Group();
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, Math.max(0.5, pl.y - g + 1.5), 6), new THREE.MeshBasicMaterial({ color: PLACE_COLOURS[pl.kind], transparent: true, opacity: 0.3 + 0.7 * v }));
      stalk.position.set(pl.x, (g + pl.y + 1.5) / 2, pl.z);
      const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), new THREE.MeshBasicMaterial({ color: PLACE_COLOURS[pl.kind], transparent: true, opacity: 0.3 + 0.7 * v }));
      head.position.set(pl.x, pl.y + 1.5, pl.z);
      pin.add(stalk, head);
      this.far.add(pin);
    }
    if (mind?.goal && mind.goal.kind !== 'stay') {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(b.x, b.y, b.z), new THREE.Vector3(mind.goal.x, mind.goal.y, mind.goal.z)]);
      const l = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: 0xffe14e, dashSize: 0.8, gapSize: 0.5 }));
      l.computeLineDistances();
      this.far.add(l);
    }
  }

  private drawPanel() {
    const w = this.tank?.world;
    if (!w) return;
    const t = this.tick, id = this.watched, b = w.beings.get(id), lin = w.lineage.get(id), tr = this.traces.get(t);
    const time = this.$<HTMLInputElement>('#labTime');
    time.min = String(this.startTick);
    time.max = String(Math.max(this.maxTick, this.startTick + 1));
    time.value = String(t);
    this.$('#labClock').textContent = `${((t - this.startTick) * TICK_SECONDS).toFixed(1)} s · tick ${t}${t < this.maxTick ? ` · replaying (run to ${((this.maxTick - this.startTick) * TICK_SECONDS).toFixed(0)} s)` : ''} · ${w.beings.size} alive`;
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    const f1 = (x: number) => x.toFixed(1);

    // who
    let who = '';
    if (!b || !lin) {
      who = `<p>#${id} ${this.diedAt ? `died at ${((this.diedAt - this.startTick) * TICK_SECONDS).toFixed(1)} s` : 'is not here'}. Click another being to watch it.</p>`;
    } else {
      const g = lin.genome, { slots, rung } = mindOf(g), lobe = lobeOf(g);
      const cap = tr?.percept.self.capacity ?? 1;
      const ground = groundAt(b.x, b.z);
      who = `<p><b>#${id}</b> · generation ${lin.generation} · ${f1(b.age * TICK_SECONDS)} s old of ${f1(g.lifespan * TICK_SECONDS)} · ${b.y < SEA_LEVEL ? `${f1(SEA_LEVEL - b.y)} below the surface` : `${f1(b.y - Math.max(ground, SEA_LEVEL))} above the ${ground >= SEA_LEVEL ? 'ground' : 'water'}`}</p>`
        + `<div class="meter"><span style="width:${pct(Math.min(1, b.energy / cap))}"></span></div><p class="note">energy ${f1(b.energy)} of ${f1(cap)} · light ${pct(tr?.percept.self.light ?? 0)} · ${tr?.percept.self.land ? 'ashore' : 'in the water'}</p>`
        + `<p class="note">Mind: ${rung > CognitionTier.Reflex ? `lobe ${lobe.toFixed(2)}, asks up to a ${RUNG[rung]}, holds ${slots} places` : 'no lobe: reflexes only, remembers only its home'}</p>`;
    }
    this.$('#labWho').innerHTML = who;

    // senses
    let senses = '<p class="note">Step once to see what it senses.</p>';
    if (tr && b) {
      const p = tr.percept;
      const rows: string[] = [];
      const d = (x: number) => x.toFixed(1);
      if (p.food.length) rows.push(`<li><i style="background:#8fe36a"></i>${p.food.length} food, nearest ${d(p.food[0].dist)}</li>`);
      const hunters = p.beings.filter((o) => o.canEatMe && !o.kin), prey = p.beings.filter((o) => o.canEatIt && !o.kin), kin = p.beings.filter((o) => o.kin);
      if (hunters.length) rows.push(`<li><i style="background:#ff4a4a"></i>${hunters.length} that could eat it, nearest ${d(hunters[0].dist)}</li>`);
      if (prey.length) rows.push(`<li><i style="background:#ffb84e"></i>${prey.length} it could eat, nearest ${d(prey[0].dist)}</li>`);
      if (kin.length) rows.push(`<li><i style="background:#7aa8ff"></i>${kin.length} kin, nearest ${d(kin[0].dist)}</li>`);
      if (p.beings.length > hunters.length + prey.length + kin.length) rows.push(`<li><i style="background:#8a96a8"></i>${p.beings.length - hunters.length - prey.length - kin.length} others</li>`);
      if (p.pieces.length) rows.push(`<li><i style="background:#b0a080"></i>${p.pieces.length} building pieces</li>`);
      if (p.vent) rows.push(`<li><i style="background:#3fb0ff"></i>smells a vent ${d(p.vent.dist)} off</li>`);
      if (p.bloom) rows.push(`<li><i style="background:#5fd0c0"></i>smells a ${p.self.land ? 'shower' : 'bloom'} ${d(p.bloom.dist)} off</li>`);
      if (p.heard) rows.push(`<li><i style="background:#c08aff"></i>hears something ${p.heard.bigger ? 'bigger' : 'smaller'} ${d(p.heard.dist)} off</li>`);
      for (const c of p.calls ?? []) rows.push(`<li><i style="background:#ff9bd1"></i>a ${c.kin ? 'kin' : 'stranger'}'s ${c.kind} call ${d(c.dist)} off</li>`);
      if (p.lantern) rows.push(`<li><i style="background:#fff07a"></i>a lantern ${d(p.lantern.dist)} off</li>`);
      if (p.wayfarer) rows.push(`<li><i style="background:#fff"></i>a wayfarer</li>`);
      senses = `<p class="note">Sight ${d(tr.sight)} units.</p><ul class="legend">${rows.join('') || '<li>nothing</li>'}</ul>`;
    }
    this.$('#labSenses').innerHTML = senses;

    // why it moves
    let why = '';
    if (tr && b) {
      const pulls = Object.entries(tr.pulls).map(([name, v]) => ({ name, len: Math.hypot(v[0], v[1], v[2]), up: v[1] })).filter((x) => x.len > 1e-4).sort((a, c) => c.len - a.len);
      const top = Math.max(1e-6, ...pulls.map((x) => x.len));
      const th = tr.intent.thrust, eff = Math.hypot(th[0], th[1], th[2]);
      why = `<p class="note">Effort ${pct(eff)}${tr.intent.reproduce ? ' · ready to divide' : ''}${tr.intent.build ? ' · laying a piece' : ''}${Object.keys(tr.pulls).length ? '' : ' · moved by an outside intent'}</p>`
        + `<ul class="bars">${pulls.map((x) => `<li><span class="lbl"><i style="background:${PULL_COLOURS[x.name] ?? '#ccc'}"></i>${esc(x.name)}</span><span class="bar"><span style="width:${(x.len / top) * 100}%;background:${PULL_COLOURS[x.name] ?? '#ccc'}"></span></span><span class="num">${x.len.toFixed(2)}</span></li>`).join('')}</ul>`;
    }
    this.$('#labWhy').innerHTML = why;

    // energy
    let energy = '';
    if (tr && b) {
      const row = (tr0: TickTrace, key: (typeof LEDGER)[number][0], after?: number) => key === 'other'
        ? (after === undefined ? 0 : after - tr0.energy - Object.values(tr0.ledger).reduce((a, c) => a + c, 0))
        : tr0.ledger[key];
      const recent: TickTrace[] = [];
      for (let k = t; k > t - 100 && this.traces.has(k); k--) recent.push(this.traces.get(k)!);
      const per = (x: number) => x / TICK_SECONDS;
      const items = LEDGER.map(([key, label]) => {
        const now = row(tr, key, b.energy);
        const mean = recent.length ? recent.reduce((a, x, i) => a + (key === 'other' ? (i === 0 ? now : 0) : row(x, key)), 0) / recent.length : 0;
        return { label, now: per(now), mean: per(mean) };
      }).filter((x) => Math.abs(x.now) > 1e-6 || Math.abs(x.mean) > 1e-6);
      const top = Math.max(1e-6, ...items.map((x) => Math.max(Math.abs(x.now), Math.abs(x.mean))));
      const net = items.reduce((a, x) => a + x.now, 0);
      energy = `<p class="note">Per second, this tick and (faint) the last ${f1(recent.length * TICK_SECONDS)} s. Net now ${net >= 0 ? '+' : ''}${net.toFixed(3)}.</p>`
        + `<ul class="bars ledger">${items.map((x) => `<li><span class="lbl">${esc(x.label)}</span><span class="bar two"><span class="${x.now >= 0 ? 'gain' : 'cost'}" style="width:${(Math.abs(x.now) / top) * 100}%"></span><span class="mean ${x.mean >= 0 ? 'gain' : 'cost'}" style="width:${(Math.abs(x.mean) / top) * 100}%"></span></span><span class="num">${x.now >= 0 ? '+' : ''}${x.now.toFixed(3)}</span></li>`).join('')}</ul>`;
    }
    this.$('#labEnergy').innerHTML = energy;

    // mind
    let mindHtml = '';
    const mind = b ? w.minds?.get(id) : undefined;
    if (mind && b) {
      const goal = mind.goal;
      mindHtml = `<p class="note">Life here is ${mind.ease > 0.65 ? 'paying well' : mind.ease > 0.45 ? 'just paying' : mind.ease > 0.2 ? 'paying poorly' : 'starving it'} (ease ${mind.ease.toFixed(2)}) · next takes stock in ${f1((((THINK_EVERY - ((t + id) % THINK_EVERY)) % THINK_EVERY) || THINK_EVERY) * TICK_SECONDS)} s</p>`
        + `<p>${goal ? `Goal: <b>${goal.kind === 'stay' ? 'stay here' : `${goal.kind} to a place ${f1(Math.hypot(goal.x - b.x, goal.z - b.z))} off`}</b>, chosen by ${goal.mind ? esc(goal.mind) : RUNG[goal.rung]} (${pct(goal.sure)} sure)${goal.note ? `: “${esc(goal.note)}”` : ''}` : 'No goal: it lives in the moment.'}</p>`
        + `<ul class="legend">${mind.places.map((pl, i) => `<li><i style="background:#${PLACE_COLOURS[pl.kind].toString(16).padStart(6, '0')}"></i>${i}: ${pl.kind}, ${f1(Math.hypot(pl.x - b.x, pl.z - b.z))} off, ${pct(vividness(pl, t))} vivid</li>`).join('') || '<li>remembers nowhere yet</li>'}</ul>`;
    }
    this.$('#labMind').innerHTML = mindHtml;
    this.drawLog();
    this.$<HTMLButtonElement>('#labPlay').disabled = this.waiting;
  }

  private drawLog() {
    const out: string[] = [];
    for (const a of [...this.asked].reverse()) {
      const q = a.thought.question, r = a.reply;
      const probs = r?.probs ?? r?.jev?.probs ?? {};
      const at = ((a.tick - this.startTick) * TICK_SECONDS).toFixed(1);
      const head = `<p><a data-goto="${a.tick}">${at} s</a> · #${a.beingId} ${a.byHand ? 'was asked by hand' : 'was unsure and asked'} ${a.want === 'ladder' ? 'the ladder' : a.want === 'jev' ? 'Jev' : 'Haiku'} · its rules said <b>${esc(a.thought.local)}</b> (${Math.round(a.thought.localSure * 100)}%)</p>`;
      const opts = `<ul class="opts">${q.options.map((o) => {
        const p = probs[o.key];
        const marks = [o.key === a.thought.local ? 'rules' : '', r?.jev?.choice === o.key ? 'Jev' : '', r?.choice === o.key ? (r.rung && r.rung >= 2 ? 'Haiku' : 'Jev') : ''].filter(Boolean);
        return `<li class="${r?.choice === o.key ? 'chosen' : ''}"><span>${esc(o.label)}</span><span class="num">rules ${o.score.toFixed(2)}${p !== undefined ? ` · Jev ${Math.round(p * 100)}%` : ''}</span>${marks.length ? `<em>${marks.join(', ')}</em>` : ''}</li>`;
      }).join('')}</ul>`;
      const ans = a.pending ? '<p class="note">Thinking…</p>'
        : r?.error ? `<p class="warn">${esc(a.outcome ?? r.error)}</p>`
        : `<p>${esc(r?.mind ?? 'a mind')} chose <b>${esc(r?.choice ?? '')}</b> (${Math.round((r?.sure ?? 0) * 100)}% sure) in ${((r?.ms ?? 0) / 1000).toFixed(1)} s${r?.tokens ? `, ${r.tokens} tokens in` : ''}${r?.note ? `: “${esc(r.note)}”` : ''}</p><p class="note">${esc(a.outcome ?? '')}</p>`;
      out.push(`<li>${head}<details><summary>The question in words</summary><p class="note">${esc(q.scene)}</p></details>${opts}${ans}</li>`);
    }
    for (const s of this.said.slice(-5).reverse()) out.push(`<li class="said">${esc(s.text)}</li>`);
    const html = out.join('') || '<li class="note">No questions yet. A being with a lobe asks when its rules are unsure; or press “Ask now”.</li>';
    const box = this.$('#labLog');
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }

  /** For headless checks. */
  get state() {
    return { tick: this.tick, maxTick: this.maxTick, watched: this.watched, waiting: this.waiting, asked: this.asked, events: this.events.map((e) => [e.tick, e.what]), trace: this.traces.get(this.tick) };
  }
}

