/**
 * The bench's second room: trial tanks. Two tanks side by side run the same scenario with the same
 * seed, so the only difference between them is the genome or the dials you chose. Each tank runs in
 * its own Web Worker (the world's dials are module-wide, so two tanks cannot share a thread) and is
 * drawn with the game's own body renderer on a patch of the real terrain.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { climate, groundAt, organRules, SEA_LEVEL, type Climate, type Genome, type OrganRules } from '@sim';
import { ARENAS, SCENARIOS, scenarioById, type Sample, type TankReport } from '../../../server/src/bench/tank';
import { buildBody, setBodyTime, type Body } from '../bodies';
import type { FromTank, ToTank } from './tankWorker';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Where a tank's genome comes from: the studio's body, the shelf, or the bestiary. */
export interface GenomeChoice { key: string; label: string; genome: () => Genome }

/** Read "organ.lobe=0 climate.nightRest=1" (or bare names) into dial patches. Unknown names are reported. */
export function parseDials(text: string): { dials: Partial<Climate>; organ: Partial<OrganRules>; bad: string[] } {
  const dials: Record<string, number> = {}, organ: Record<string, number> = {}, bad: string[] = [];
  for (const word of text.split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(?:(climate|organ)\.)?([A-Za-z]+)=(-?[\d.]+)$/.exec(word);
    if (!m) { bad.push(word); continue; }
    const [, group, key, v] = m;
    if ((group === 'organ' || !group) && key in organRules) organ[key] = Number(v);
    else if ((group === 'climate' || !group) && key in climate) dials[key] = Number(v);
    else bad.push(word);
  }
  return { dials: dials as Partial<Climate>, organ: organ as Partial<OrganRules>, bad };
}

/** The patch of terrain a tank stands on, its water, and its fence; and the lowest ground and the top of the fence. */
export function arenaGroup(id: keyof typeof ARENAS): { group: THREE.Group; lo: number; top: number } {
  const a = ARENAS[id];
  const g = new THREE.Group();
  const size = a.half * 2 + 10, n = 56;
  const geo = new THREE.PlaneGeometry(size, size, n, n);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors: number[] = [];
  const col = new THREE.Color();
  let lo = Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + a.x, z = pos.getZ(i) + a.z, y = groundAt(x, z);
    pos.setXYZ(i, x, y, z);
    lo = Math.min(lo, y);
    // sand under water, green on the low wet land, brown rising to grey rock
    if (y < SEA_LEVEL) col.setRGB(0.55, 0.5, 0.38);
    else col.setHSL(0.25 - Math.min(0.17, (y - SEA_LEVEL) / 200), 0.32, Math.max(0.28, 0.42 - (y - SEA_LEVEL) / 300));
    colors.push(col.r, col.g, col.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  ground.name = 'ground';
  g.add(ground);
  if (lo < SEA_LEVEL) {
    const water = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshPhysicalMaterial({ color: 0x2a7fb8, transparent: true, opacity: 0.32, roughness: 0.1, depthWrite: false, side: THREE.DoubleSide }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(a.x, SEA_LEVEL, a.z);
    water.renderOrder = 3;
    g.add(water);
  }
  // the fence: glass walls drawn as their edges, from the lowest ground to well above the highest
  const top = Math.max(SEA_LEVEL, ...[[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([i, j]) => groundAt(a.x + i * a.half, a.z + j * a.half))) + 12;
  const box = new THREE.Box3(new THREE.Vector3(a.x - a.half, lo, a.z - a.half), new THREE.Vector3(a.x + a.half, top, a.z + a.half));
  const fence = new THREE.Box3Helper(box, new THREE.Color(0x9fd0ff));
  (fence.material as THREE.LineBasicMaterial).transparent = true;
  (fence.material as THREE.LineBasicMaterial).opacity = 0.35;
  g.add(fence);
  return { group: g, lo, top };
}

/** One tank on the page: its controls, its 3D view, its chart and its result. */
class TankView {
  private worker?: Worker;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  private controls: OrbitControls;
  private terrain?: THREE.Group;
  private bodies = new Map<number, { body: Body; genome: Genome; born: number; at: THREE.Vector3; to: THREE.Vector3; yaw: number; v: [number, number]; energy: number; age: number }>();
  private food: THREE.InstancedMesh;
  private samples: Sample[] = [];
  private daylight = 1;
  private hemi = new THREE.HemisphereLight(0xcfe6ff, 0x3a3226, 1.2);
  private sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
  private frameNo = 0;
  private arenaId = '';
  report?: TankReport;
  onDone?: () => void;

  constructor(readonly el: HTMLElement) {
    const canvas = el.querySelector('canvas.tankView') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.sun.position.set(30, 60, 20);
    this.scene.add(this.hemi, this.sun);
    this.food = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.22, 0), new THREE.MeshStandardMaterial({ color: 0xc8ff7a, emissive: 0x4a7a10 }), 600);
    this.food.count = 0;
    this.food.frustumCulled = false;
    this.scene.add(this.food);
  }

  resize() {
    const c = this.renderer.domElement;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** The patch of terrain the tank stands on, its water, and its fence. */
  private buildArena(id: keyof typeof ARENAS) {
    if (this.arenaId === id) return;
    this.arenaId = id;
    if (this.terrain) this.scene.remove(this.terrain);
    const a = ARENAS[id];
    const { group: g, lo, top } = arenaGroup(id);
    this.scene.add(g);
    this.terrain = g;
    this.controls.target.set(a.x, (lo + top) / 2 - 3, a.z);
    this.camera.position.set(a.x + a.half * 1.5, top + a.half * 0.9, a.z + a.half * 1.9);
    this.controls.update();
  }

  start(scenarioId: string, genome: Genome, seed: number, dialText: string, speed: number) {
    this.stop();
    const s = scenarioById(scenarioId)!;
    this.buildArena(s.arena);
    const { dials, organ, bad } = parseDials(dialText);
    this.el.querySelector('.dialNote')!.textContent = bad.length ? `Not a dial: ${bad.join(', ')}` : '';
    this.samples = [];
    this.report = undefined;
    this.drawResult();
    this.worker = new Worker(new URL('./tankWorker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromTank>) => this.receive(e.data);
    this.send({ type: 'speed', value: speed });
    this.send({ type: 'start', scenario: scenarioId, genome, seed, dials, organ });
  }

  send(m: ToTank) { this.worker?.postMessage(m); }

  stop() {
    this.worker?.terminate();
    this.worker = undefined;
    for (const b of this.bodies.values()) { this.scene.remove(b.body.group); b.body.dispose(); }
    this.bodies.clear();
    this.food.count = 0;
  }

  private receive(m: FromTank) {
    if (m.type === 'error') { this.el.querySelector('.result')!.textContent = m.message; return; }
    if (m.type === 'done') { this.report = m.report; this.drawResult(); this.onDone?.(); return; }
    this.daylight = m.daylight;
    this.samples.push(...m.samples);
    for (const [id, genome, born] of m.born) {
      const body = buildBody(genome, id, born, 0);
      this.scene.add(body.group);
      this.bodies.set(id, { body, genome, born, at: new THREE.Vector3(), to: new THREE.Vector3(), yaw: 0, v: [0, 0], energy: 0, age: 0 });
    }
    const seen = new Set<number>();
    for (let i = 0; i < m.beings.length; i += 8) {
      const id = m.beings[i];
      const b = this.bodies.get(id);
      if (!b) continue;
      seen.add(id);
      const fresh = b.at.lengthSq() === 0;
      b.to.set(m.beings[i + 1], m.beings[i + 2], m.beings[i + 3]);
      if (fresh) b.at.copy(b.to);
      b.v = [m.beings[i + 4], m.beings[i + 5]];
      b.energy = m.beings[i + 6];
      b.age = m.beings[i + 7];
    }
    for (const [id, b] of this.bodies) if (!seen.has(id)) { this.scene.remove(b.body.group); b.body.dispose(); this.bodies.delete(id); }
    const mat = new THREE.Matrix4();
    this.food.count = Math.min(600, m.food.length / 3);
    for (let i = 0; i < this.food.count; i++) this.food.setMatrixAt(i, mat.makeTranslation(m.food[i * 3], m.food[i * 3 + 1], m.food[i * 3 + 2]));
    this.food.instanceMatrix.needsUpdate = true;
    this.drawChart();
    this.drawNow(m.sample);
  }

  draw(t: number) {
    this.resize();
    setBodyTime(t);
    this.hemi.intensity = 0.25 + 0.95 * this.daylight;
    this.sun.intensity = 0.3 + 1.9 * this.daylight;
    this.scene.background = new THREE.Color().setHSL(0.6, 0.45, 0.06 + 0.5 * this.daylight);
    for (const b of this.bodies.values()) {
      b.at.lerp(b.to, 0.35);
      b.body.group.position.copy(b.at);
      const speed = Math.hypot(b.v[0], b.v[1]);
      if (speed > 0.05) {
        const want = Math.atan2(b.v[0], b.v[1]);
        let d = want - b.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        b.yaw += d * 0.15;
      }
      b.body.group.rotation.y = b.yaw;
      b.body.show({ x: b.at.x, y: b.at.y, z: b.at.z, energy: b.energy, age: b.age }, Math.min(1, speed / 3), this.daylight, this.frameNo);
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.frameNo++;
  }

  private drawNow(s: Sample) {
    this.el.querySelector('.now')!.innerHTML = `<b>${s.t.toFixed(0)} s</b> · alive ${s.alive} (cast ${s.cast}) · born ${s.born} · died ${s.died} · energy ${(s.energy * 100).toFixed(0)}% · aloft ${(s.aloft * 100).toFixed(0)}% · ashore ${(s.ashore * 100).toFixed(0)}%`;
  }

  /** Alive (blue) and mean energy (orange) over the run. */
  private drawChart() {
    const c = this.el.querySelector('canvas.chart') as HTMLCanvasElement;
    const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    const ss = this.samples;
    if (ss.length < 2) return;
    const s = scenarioById((this.el.closest('#tanks') as HTMLElement | null)?.dataset.scenario ?? '')!;
    const tMax = s ? s.seconds : ss[ss.length - 1].t;
    const top = Math.max(...ss.map((x) => x.alive), 1);
    const line = (f: (x: Sample) => number, color: string) => {
      g.strokeStyle = color;
      g.lineWidth = 1.5 * devicePixelRatio;
      g.beginPath();
      ss.forEach((x, i) => { const px = (x.t / tMax) * w, py = h - f(x) * (h - 4) - 2; if (i) g.lineTo(px, py); else g.moveTo(px, py); });
      g.stroke();
    };
    line((x) => x.alive / top, '#4ea3ff');
    line((x) => x.energy, '#ff9b4e');
    g.fillStyle = '#86a2bf';
    g.font = `${10 * devicePixelRatio}px system-ui`;
    g.fillText(`alive (peak ${top})`, 4, 12 * devicePixelRatio);
  }

  private drawResult() {
    const box = this.el.querySelector('.result') as HTMLElement;
    const r = this.report;
    if (!r) { box.innerHTML = ''; return; }
    box.innerHTML = `<ul class="checks">${r.checks.map((c) => `<li class="${c.pass ? 'pass' : 'fail'}">${c.pass ? '✓' : '✗'} ${esc(c.text)}</li>`).join('')}</ul>`
      + `<p class="note">At the end: ${r.final.alive} alive, ${r.born} born, ${r.died} died over ${r.seconds.toFixed(0)} s; aloft ${(r.aloftShare * 100).toFixed(0)}% and ashore ${(r.ashoreShare * 100).toFixed(0)}% of the time; moving ${r.meanSpeed.toFixed(2)} a second.</p>`;
  }
}

/** The room: scenario, seed and speed for both tanks, and a genome and dials for each. */
export class TankRoom {
  private views: TankView[];
  private running = false;

  constructor(private root: HTMLElement, private choices: () => GenomeChoice[]) {
    const scen = root.querySelector('#scenario') as HTMLSelectElement;
    scen.innerHTML = SCENARIOS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
    scen.onchange = () => this.describe();
    this.views = [...root.querySelectorAll<HTMLElement>('.tank')].map((el) => new TankView(el));
    (root.querySelector('#runTanks') as HTMLButtonElement).onclick = () => this.run();
    (root.querySelector('#pauseTanks') as HTMLButtonElement).onclick = (e) => {
      this.running = !this.running;
      (e.target as HTMLButtonElement).textContent = this.running ? 'Pause' : 'Resume';
      for (const v of this.views) v.send({ type: 'pause', value: !this.running });
    };
    (root.querySelector('#tankSpeed') as HTMLSelectElement).onchange = (e) => {
      for (const v of this.views) v.send({ type: 'speed', value: Number((e.target as HTMLSelectElement).value) });
    };
    this.describe();
  }

  /** Fill the genome pickers (the studio's body first) and say what the scenario asks. */
  refresh() {
    const opts = this.choices().map((c) => `<option value="${esc(c.key)}">${esc(c.label)}</option>`).join('');
    for (const sel of this.root.querySelectorAll<HTMLSelectElement>('.tankGenome')) {
      const was = sel.value;
      sel.innerHTML = opts;
      if (was && [...sel.options].some((o) => o.value === was)) sel.value = was;
    }
  }

  private describe() {
    const s = scenarioById((this.root.querySelector('#scenario') as HTMLSelectElement).value)!;
    this.root.dataset.scenario = s.id;
    const a = ARENAS[s.arena];
    this.root.querySelector('#scenarioAbout')!.textContent = `${s.about} ${a.name}: ${a.about} ${s.cast.n} start; ${s.seconds} s; ${s.clock === 'noon' ? 'endless noon' : s.clock === 'night' ? 'from midnight' : 'from dawn'}.`;
  }

  run() {
    const s = (this.root.querySelector('#scenario') as HTMLSelectElement).value;
    const seed = Number((this.root.querySelector('#tankSeed') as HTMLInputElement).value) || 1;
    const speed = Number((this.root.querySelector('#tankSpeed') as HTMLSelectElement).value);
    const all = this.choices();
    this.running = true;
    (this.root.querySelector('#pauseTanks') as HTMLButtonElement).textContent = 'Pause';
    this.views.forEach((v) => {
      const key = (v.el.querySelector('.tankGenome') as HTMLSelectElement).value;
      const choice = all.find((c) => c.key === key) ?? all[0];
      v.start(s, choice.genome(), seed, (v.el.querySelector('.tankDials') as HTMLInputElement).value, speed);
    });
  }

  stop() { for (const v of this.views) v.stop(); this.running = false; }

  draw(t: number) { for (const v of this.views) v.draw(t); }

  /** For headless checks. */
  get reports() { return this.views.map((v) => v.report); }
}
