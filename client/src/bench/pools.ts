/**
 * The bench's fourth room: the breeding pool. Two pools side by side breed swimmers from the same body with the same
 * seed; what differs is how their young learn to swim (docs/world/MOVING.md). Each pool runs in its own Web Worker.
 * The page swims the best body of any generation with the stroke it learned, beside the body the pool began with.
 */
import * as THREE from 'three';
import { describeBody, layout, type Genome } from '@sim';
import { SCHOOLINGS, type PoolSample, type Schooling } from '../../../server/src/bench/pool';
import { bodyFrom, DT, swim, type Body, type Pose } from '../../../server/src/bench/swim';
import { FINE } from '../bodies';
import type { GenomeChoice } from './tanks';
import type { Champion, FromPool, ToPool } from './poolWorker';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** How long a swim is shown before it starts over, and how far apart the two lanes are. */
const SECONDS = 8, LANE = 2.4;

/** A body drawn part by part, each where its swim puts it. */
class Figure {
  readonly group = new THREE.Group();
  private rest: THREE.Matrix4[] = [];
  private path: Pose[];
  private body: Body;

  constructor(c: Champion, faint: boolean) {
    this.body = bodyFrom(layout(c.genome));
    this.path = swim(this.body, c.stroke, SECONDS, 0, true).path!;
    this.body.parts.forEach((p, i) => {
      const muscle = this.body.group[i] >= 0;
      const color = new THREE.Color().setHSL(c.genome.hue, faint ? 0.15 : muscle ? 0.7 : 0.35, faint ? 0.42 : muscle ? 0.55 : 0.72);
      const mesh = new THREE.Mesh(FINE[p.shape], new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
      const y = i ? new THREE.Vector3(...p.dir) : new THREE.Vector3(0, 0, 1), x = i ? new THREE.Vector3(...p.lat) : new THREE.Vector3(1, 0, 0);
      const z = new THREE.Vector3().crossVectors(x, y);
      // a blade's face, thin in the drawing's z, is turned to the way it sweeps
      this.rest.push((p.shape === 'blade' ? new THREE.Matrix4().makeBasis(z.clone().negate(), y, x) : new THREE.Matrix4().makeBasis(x, y, z)).scale(new THREE.Vector3(p.size, p.size, p.size)));
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    });
  }

  /** Put every part where it is `t` seconds into the swim. Returns how far it has got. */
  pose(t: number, lane: number): number {
    const q = this.path[Math.min(this.path.length - 1, Math.max(0, Math.floor(t / DT)))], R = q.R;
    const at = new THREE.Matrix4().set(R[0], R[1], R[2], q.x[0] + lane, R[3], R[4], R[5], q.x[1], R[6], R[7], R[8], q.x[2], 0, 0, 0, 1);
    const own = new THREE.Matrix4();
    this.group.children.forEach((m, i) => {
      const r = q.rot, k = i * 9, p = i * 3;
      own.set(r[k], r[k + 1], r[k + 2], q.pos[p], r[k + 3], r[k + 4], r[k + 5], q.pos[p + 1], r[k + 6], r[k + 7], r[k + 8], q.pos[p + 2], 0, 0, 0, 1);
      m.matrix.copy(at).multiply(own).multiply(this.rest[i]);
      m.matrixWorldNeedsUpdate = true;
    });
    return q.x[2];
  }

  dispose() { for (const m of this.group.children) ((m as THREE.Mesh).material as THREE.Material).dispose(); }
}

class PoolView {
  private worker?: Worker;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
  private champions: Champion[] = [];
  private samples: PoolSample[] = [];
  private first?: Figure;
  private now?: Figure;
  private shown?: Champion;
  private t = 0;
  private last = 0;
  private gens = 60;
  done = false;

  constructor(readonly el: HTMLElement, onStudio: (g: Genome) => void) {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.q('canvas.poolView'), antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.background = new THREE.Color(0x06222e);
    this.scene.fog = new THREE.Fog(0x06222e, 18, 50);
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
    sun.position.set(-4, 10, 3);
    this.scene.add(new THREE.HemisphereLight(0xc9efff, 0x0a3b46, 2), sun);
    // a line every two units, the start line brighter
    for (let z = -12; z <= 60; z += 2) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(14, 0.02, z ? 0.04 : 0.12), new THREE.MeshBasicMaterial({ color: z ? 0x175566 : 0x8fd3e8 }));
      line.position.set(0, -2.4, z);
      this.scene.add(line);
    }
    this.q<HTMLInputElement>('.poolGen').oninput = () => { this.show(); this.chart(); };
    this.q<HTMLButtonElement>('.poolStudio').onclick = () => { if (this.shown) onStudio(this.shown.genome); };
  }

  private q<T extends HTMLElement = HTMLElement>(s: string): T { return this.el.querySelector(s) as T; }

  start(genome: Genome, seed: number, gens: number) {
    this.stop();
    this.gens = gens;
    this.done = false;
    this.champions = []; this.samples = [];
    const slide = this.q<HTMLInputElement>('.poolGen');
    slide.max = slide.value = '0';
    this.q('.result').textContent = '';
    this.worker = new Worker(new URL('./poolWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromPool>) => this.receive(e.data);
    this.send({ type: 'start', genome, seed, gens, schooling: this.q<HTMLSelectElement>('.poolSchool').value as Schooling });
  }
  send(m: ToPool) { this.worker?.postMessage(m); }
  stop() {
    this.worker?.terminate();
    this.worker = undefined;
    for (const f of [this.first, this.now]) if (f) { this.scene.remove(f.group); f.dispose(); }
    this.first = this.now = this.shown = undefined;
  }

  private receive(m: FromPool) {
    if (m.type === 'error') { this.q('.result').textContent = m.message; return; }
    const slide = this.q<HTMLInputElement>('.poolGen'), follow = slide.value === slide.max;
    this.samples.push(m.sample);
    if (m.champion) this.champions.push(m.champion);
    slide.max = String(m.sample.gen);
    if (follow) slide.value = slide.max; // stay on the newest, unless someone has gone back to look
    this.done = m.done;
    this.q('.now').textContent = `Generation ${m.sample.gen} of ${this.gens} · ${m.tries.toLocaleString()} strokes tried${m.done ? ' · done' : ''}`;
    this.show();
    this.chart();
  }

  /** The best swimmer at the generation the slider is on. */
  private show() {
    const gen = Number(this.q<HTMLInputElement>('.poolGen').value);
    const c = [...this.champions].reverse().find((x) => x.gen <= gen);
    if (!c) return;
    if (!this.first) { this.first = new Figure(this.champions[0], true); this.scene.add(this.first.group); }
    if (c !== this.shown) {
      if (this.now) { this.scene.remove(this.now.group); this.now.dispose(); }
      this.now = new Figure(c, false);
      this.scene.add(this.now.group);
      this.shown = c;
      this.t = 0;
    }
    this.q('.result').innerHTML = `<b>Best at generation ${gen}</b>, ${c.speed.toFixed(2)} units a second after effort: ${esc(describeBody(c.genome.body))}`;
  }

  draw(t: number) {
    const c = this.renderer.domElement, w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.t += Math.max(0, Math.min(0.1, t - this.last));
    this.last = t;
    if (this.t > SECONDS) this.t = 0;
    this.first?.pose(this.t, LANE);
    const far = this.now?.pose(this.t, -LANE * 0.4) ?? 0;
    // the start line stays in view until the leader has gone too far for both
    const mid = Math.max(1.5, far * 0.62), back = Math.max(14, Math.min(24, 12 + far * 0.7)) * Math.max(1, 1.3 / this.camera.aspect);
    this.camera.position.set(-back * 0.72, back * 0.7, mid);
    this.camera.lookAt(0.4, 0, mid);
    this.renderer.render(this.scene, this.camera);
  }

  /** The speed of the best (bright) and how the pool scores on average (dim), generation by generation. */
  private chart() {
    const c = this.q<HTMLCanvasElement>('canvas.chart'), w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio), g = c.getContext('2d')!;
    const top = Math.max(2, ...this.samples.map((s) => s.speed)), x = (gen: number) => (gen / this.gens) * w, y = (v: number) => h - 2 - (Math.max(0, v) / top) * (h - 6);
    const line = (f: (s: PoolSample) => number, color: string, wide: number) => {
      g.strokeStyle = color; g.lineWidth = wide * devicePixelRatio; g.beginPath();
      this.samples.forEach((s, i) => (i ? g.lineTo(x(s.gen), y(f(s))) : g.moveTo(x(s.gen), y(f(s)))));
      g.stroke();
    };
    line((s) => s.mean, '#4a6f8a', 1.5);
    line((s) => s.speed, '#ff9b4e', 2);
    g.fillStyle = '#ffd58f';
    g.fillRect(x(Number(this.q<HTMLInputElement>('.poolGen').value)) - devicePixelRatio, 0, 2 * devicePixelRatio, h);
    g.fillStyle = '#86a2bf'; g.font = `${11 * devicePixelRatio}px system-ui`;
    g.fillText(`${top.toFixed(1)} units a second`, 4, 12 * devicePixelRatio);
  }

  get reading() { return { samples: this.samples, champions: this.champions, done: this.done }; }
}

export class PoolRoom {
  readonly views: PoolView[];
  private running = false;

  constructor(private root: HTMLElement, private choices: () => GenomeChoice[], onStudio: (g: Genome) => void) {
    this.views = [...root.querySelectorAll<HTMLElement>('.pool')].map((el, i) => {
      const pick = el.querySelector('.poolSchool') as HTMLSelectElement;
      pick.innerHTML = SCHOOLINGS.map((s) => `<option value="${s.id}" title="${esc(s.about)}">${esc(s.name)}</option>`).join('');
      pick.value = SCHOOLINGS[i ? 2 : 0].id;
      return new PoolView(el, onStudio);
    });
    this.button('#runPools').onclick = () => this.run();
    this.button('#pausePools').onclick = () => { this.running = !this.running; this.label(); for (const v of this.views) v.send({ type: 'pause', value: !this.running }); };
  }
  private button(s: string) { return this.root.querySelector(s) as HTMLButtonElement; }
  private label() { this.button('#pausePools').textContent = this.running ? 'Pause' : 'Resume'; }

  refresh() {
    const sel = this.root.querySelector('#poolGenome') as HTMLSelectElement, was = sel.value || 'bestiary:Mote';
    sel.innerHTML = this.choices().map((c) => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join('');
    if ([...sel.options].some((o) => o.value === was)) sel.value = was;
  }

  run() {
    const all = this.choices(), key = (this.root.querySelector('#poolGenome') as HTMLSelectElement).value;
    const genome = (all.find((c) => c.key === key) ?? all[0]).genome();
    const n = (id: string, fallback: number) => Math.max(1, Math.floor(Number((this.root.querySelector(id) as HTMLInputElement).value)) || fallback);
    this.running = true;
    this.label();
    for (const v of this.views) v.start(genome, n('#poolSeed', 1), Math.min(1000, n('#poolGens', 40)));
  }

  /** Hold the breeding while the room is not open. */
  rest(away: boolean) { for (const v of this.views) v.send({ type: 'pause', value: away || !this.running }); }
  draw(t: number) { for (const v of this.views) v.draw(t); }
}
