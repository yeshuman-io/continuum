/**
 * The bench's fifth room: walking ground (docs/world/WALKING.md). One body with weight, joints and motors stands on
 * uneven ground, and the physics runs live in this page. A worker practises on its own copy and hands over each better way
 * of walking, so the body on show improves as you watch. Or the worker breeds a herd on this ground, and the body on show
 * is the best walker of the generation the slider is on. Click the ground to send it somewhere, shove it, or cut a leg.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { describeBody, mulberry32, primordialGenome, sanitize, type Genome } from '@sim';
import { BEAT, FIRST_STEPS, GRID, HALF, heights, LANDS, STAND, STANDER, toMj, TROTTER, WALK_GENES, Walker, type Mj } from '../../../server/src/bench/walk';
import { FINE } from '../bodies';
import type { GenomeChoice } from './tanks';
import type { FromWalk, Leader, ToWalk } from './walkWorker';

/** How near counts as there, how long it may lie on its back before it is set on its feet, and how far apart the marks it is sent to are. */
const THERE = 1.8, HELP_AFTER = 2.5, STROLL = 13;
/** It is sent elsewhere if it has not got a metre further in this many seconds. */
const BORED = 8;
/** Most physics the page will catch up on in one frame, in beats: a slow computer sees slow motion rather than a jump. */
const CATCH_UP = 4;
/** Generations a herd is bred for. */
const GENS = 40;
const DEAD = new THREE.Color(0xd0402c), PRESSED = new THREE.Color(0xffb45a);
/** The room's own bodies, beside those on the shelf. */
const OWN: Record<string, { label: string; body: Genome['body'] }> = { trotter: { label: 'Trotter (four legs)', body: TROTTER }, stander: { label: 'Stander (four legs under it)', body: STANDER } };

export class WalkRoom {
  private q = <T extends HTMLElement = HTMLElement>(s: string) => this.root.querySelector(s) as T;
  private renderer?: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  private controls!: OrbitControls;
  private sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  private land?: THREE.Mesh;
  private flag = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 12).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffd58f, emissive: 0x7a5410 }));
  private figure = new THREE.Group();
  private shapes: THREE.Matrix4[] = [];
  private mj?: Mj;
  private walker?: Walker;
  private worker?: Worker;
  private run = 0;
  private gait: number[] = [...FIRST_STEPS];
  private practised = false;
  private wanted = '';
  private goal = { x: STROLL, y: 0 };
  private clock = 0;
  private behind = 0;
  private down = 0;
  private falls = 0;
  /** How it gets up, once it has learned to; which side it lies on while it does; and how often it has. */
  private riser?: number[];
  private lying = 0;
  private standing = 0;
  private rose = 0;
  private calm = 0;
  private been = { x: 0, y: 0, for: 0 };
  private riseNote = '';
  private pace: number[] = [];
  private poses = new Float32Array(0);
  private speeds: number[] = [];
  private paused = false;
  private numb = false;
  /** While breeding: the best walkers so far, each from the generation it took the lead in, and the one on show. */
  private leaders?: Leader[];
  private shown?: Leader;
  private tried = 0;
  /** The ground the herd is bred on, in words. */
  private home = '';
  private follow = new THREE.Vector3();
  private rng = mulberry32(11);

  constructor(private root: HTMLElement, private choices: () => GenomeChoice[], onStudio: (g: Genome) => void) {
    this.q('.walkLand').replaceChildren(...LANDS.map((l) => new Option(l.name, l.id)));
    this.q('.walkGo').onclick = () => void this.start(true);
    this.q('.walkBreed').onclick = () => void this.start(true, true);
    this.q('.walkGen').oninput = () => this.showLeader();
    this.q('.walkStudio').onclick = () => { if (this.shown) onStudio(this.shown.genome); };
    this.q('.walkPause').onclick = () => {
      this.paused = !this.paused;
      this.q('.walkPause').textContent = this.paused ? 'Go on' : 'Pause';
      this.tell({ type: 'pause', value: this.paused });
    };
    this.q('.walkShove').onclick = () => this.walker?.shove((this.rng() < 0.5 ? -1 : 1) * 2);
    this.q('.walkTip').onclick = () => {
      const w = this.walker, s = w?.state();
      if (w && s) { w.tip(...w.clear(s.x, s.y), Math.PI * (this.rng() < 0.5 ? 0.85 : -0.85), s.yaw); this.down = this.lying = 0; }
    };
    this.q('.walkNumb').onclick = () => { this.numb = !this.numb; this.q('.walkNumb').setAttribute('aria-pressed', String(this.numb)); };
    this.q('.walkUp').onclick = () => this.setDown();
    this.q<HTMLSelectElement>('.walkBody').onchange = () => void this.start(true);
    // new ground: it keeps what it has learned, and practises on; a herd keeps breeding for the ground it was begun on
    this.q('.walkRough').onchange = () => this.newGround();
    this.q('.walkLand').onchange = () => { this.setRange(); this.newGround(); };
    this.setRange();
  }

  private get kind() { return LANDS[this.q<HTMLSelectElement>('.walkLand').selectedIndex]; }
  private get rough() { return Number(this.q<HTMLInputElement>('.walkRough').value); }
  private setRange() {
    const r = this.q<HTMLInputElement>('.walkRough'), l = this.kind;
    r.max = String(l.most); r.value = String(l.usual);
    this.q('.walkAsks').textContent = l.asks;
    this.sayRough();
  }
  private sayRough() { this.q('.walkRoughVal').textContent = `${this.rough.toFixed(1)} m`; }
  private newGround() {
    this.sayRough();
    if (!this.leaders) { void this.start(false); return; }
    if (!this.walker) return;
    this.layGround();
    this.setDown(0, 0);
    this.stroll();
  }

  private tell(m: ToWalk) { this.worker?.postMessage(m); }
  private say(text: string) { this.q('.walkNote').textContent = text; }

  /** The room was opened: fill the list of bodies, and begin if nothing is walking yet. */
  refresh() {
    const sel = this.q<HTMLSelectElement>('.walkBody'), was = sel.value || 'trotter';
    sel.replaceChildren(...[...Object.entries(OWN).map(([key, o]) => ({ key, label: o.label })), ...this.choices()].map((c) => new Option(c.label, c.key)));
    sel.value = was;
    if (sel.selectedIndex < 0) sel.value = 'trotter';
    this.stage();
    this.resize();
    if (!this.walker) void this.start(true);
  }

  /** Practice stops while nobody is looking. */
  rest(away: boolean) { this.tell({ type: 'pause', value: away || this.paused }); }

  private genome(): Genome {
    const key = this.q<HTMLSelectElement>('.walkBody').value, c = this.choices().find((x) => x.key === key);
    return c ? c.genome() : sanitize({ ...primordialGenome(mulberry32(7)), hue: 0.55, body: (OWN[key] ?? OWN.trotter).body });
  }

  private stage() {
    if (this.renderer) return;
    const canvas = this.q<HTMLCanvasElement>('.walkView');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.scene.background = new THREE.Color(0xe6bd86);
    this.scene.fog = new THREE.Fog(0xe6bd86, 16, 44);
    this.scene.add(new THREE.HemisphereLight(0xfff0d8, 0x7a4630, 1.5), this.sun, this.sun.target, this.figure, this.flag);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 40 });
    this.sun.shadow.normalBias = 0.03;
    // the engine's upright is z
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(-3, -7.5, 4);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 30;
    this.controls.maxPolarAngle = 1.5;
    // a click (not a drag) on the ground sends it there
    let from = [0, 0];
    canvas.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5 || !this.land) return;
      const b = canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), this.camera);
      const hit = ray.intersectObject(this.land)[0];
      if (hit) this.send(hit.point.x, hit.point.y);
    });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
  }
  private resize() {
    const el = this.q('.walkView').parentElement!, w = el.clientWidth, h = el.clientHeight;
    if (!this.renderer || !w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private layGround() {
    this.walker!.lay(heights(this.rough, 4242, this.kind.id));
    this.drawLand(this.rough * (this.kind.id === 'steps' ? 5 : 1));
  }

  /** Put a body on the ground and set its practice going, from nothing or from what it knows already; or breed from it. */
  private async start(fresh: boolean, breed = false) {
    const run = ++this.run, genome = this.genome(), rough = this.rough, land = this.kind.id;
    if (!this.mj) {
      this.say('Loading the physics (about 6 MB)…');
      try {
        const { default: load } = await import('@mujoco/mujoco');
        this.mj = (await load()) as unknown as Mj;
      } catch (err) { this.say(`The physics engine did not load: ${String(err).slice(0, 120)}`); return; }
      if (run !== this.run) return;
    }
    const next = Walker.of(this.mj, genome);
    if (!next) { this.say('That body has no legs to walk on, or is too large to try. Choose another.'); return; }
    this.walker?.dispose();
    this.walker = next;
    if (fresh) { this.riser = undefined; this.riseNote = ''; }
    if (fresh) { this.gait = [...FIRST_STEPS]; this.practised = false; this.speeds = []; }
    this.home = `${this.kind.name.toLowerCase()} of ${rough.toFixed(1)} m`;
    this.leaders = breed ? [] : undefined;
    this.shown = undefined;
    this.q('.walkLine').classList.toggle('hidden', !breed);
    const slide = this.q<HTMLInputElement>('.walkGen');
    slide.max = slide.value = '0';
    this.layGround();
    this.drawBody(genome);
    this.drawLegs();
    this.falls = this.rose = 0;
    this.setDown(0, 0);
    this.stroll();
    this.say(breed ? 'The first of the herd is learning to walk…' : 'Getting ready to practise…');
    if (!this.worker) {
      this.worker = new Worker(new URL('./walkWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<FromWalk>) => this.hear(e.data);
      this.worker.onerror = (e) => this.say(`Practice stopped: ${e.message}`);
    }
    // (what was begun by hand should run, even if the last thing was paused)
    if (this.paused) this.q('.walkPause').click();
    this.tell(breed ? { type: 'breed', run, genome, land, rough, seed: 1 + Math.floor(Math.random() * 1e6), gens: GENS } : { type: 'start', run, genome, land, rough, seed: 1, from: fresh ? undefined : this.gait });
  }

  /** The best walker at the generation the slider is on goes where the last one stood, on the ground as it is set now. */
  private showLeader() {
    const gen = Number(this.q<HTMLInputElement>('.walkGen').value), c = this.leaders?.slice().reverse().find((x) => x.gen <= gen);
    if (!c || !this.mj) return;
    if (c !== this.shown) {
      const next = Walker.of(this.mj, c.genome), was = this.walker?.state();
      if (!next) return;
      next.lay(this.walker!.ground);
      this.walker!.dispose();
      this.walker = next;
      this.shown = c;
      this.gait = c.gait;
      this.practised = true;
      this.falls = 0;
      this.drawBody(c.genome);
      this.drawLegs();
      this.setDown(was?.x ?? 0, was?.y ?? 0);
    }
    const last = this.speeds.length - 1;
    this.say(`Generation ${gen}${gen < last ? ` of ${last} so far` : last >= GENS ? ', the last' : ''}: the best walks at ${Math.max(0, this.speeds[gen] ?? 0).toFixed(1)} metres a second. ${describeBody(c.genome.body)}. ${this.tried.toLocaleString()} tries by the whole herd, bred on ${this.home}.`);
    this.drawChart();
  }

  private hear(m: FromWalk) {
    if (m.run !== this.run) return;
    if (m.type === 'error') { this.say(m.message); return; }
    if (m.type === 'generation') {
      const slide = this.q<HTMLInputElement>('.walkGen'), follow = slide.value === slide.max;
      this.speeds.push(m.sample.speed);
      this.tried = m.tries;
      if (m.leader) this.leaders?.push(m.leader);
      slide.max = String(m.sample.gen);
      if (follow) slide.value = slide.max; // stay on the newest, unless someone has gone back to look
      this.showLeader();
      return;
    }
    if (m.type === 'rise') {
      this.riser = m.gait;
      this.riseNote = ` It gets up from ${m.ups} of ${m.of} test falls, in ${m.seconds.toFixed(1)} seconds.`;
      return;
    }
    if (m.gait) { this.gait = m.gait; if (m.round) this.practised = true; }
    this.speeds.push(m.speed);
    const falls = m.falls ? `, falling in ${m.falls} of 4 tests` : '';
    this.say(`${m.tries.toLocaleString()} tries. Its best walk makes ${Math.max(0, m.speed).toFixed(1)} metres a second${falls}. ${m.feels ? 'It is practising its reflexes, and is knocked about as it does.' : 'Reflexes, and getting up, come after it can walk.'}${this.riseNote}`);
    this.drawChart();
  }

  /** Off to somewhere else, but not to the top of a boulder. */
  private stroll() {
    for (let i = 0; i < 20; i++) {
      const a = this.rng() * Math.PI * 2, x = Math.cos(a) * STROLL, y = Math.sin(a) * STROLL;
      this.send(x, y);
      if (this.kind.id !== 'boulders' || this.walker!.heightAt(x, y) < 0.3) return;
    }
  }
  private send(x: number, y: number) {
    const far = HALF - 4;
    this.goal = { x: Math.max(-far, Math.min(far, x)), y: Math.max(-far, Math.min(far, y)) };
    this.flag.position.set(this.goal.x, this.goal.y, this.walker!.heightAt(this.goal.x, this.goal.y) + 0.45);
  }
  private setDown(x?: number, y?: number) {
    const w = this.walker;
    if (!w) return;
    const s = w.state(), at = x === undefined || y === undefined ? { x: s.x, y: s.y } : { x, y }, far = HALF - 3;
    if (!Number.isFinite(at.x + at.y) || Math.max(Math.abs(at.x), Math.abs(at.y)) > far) at.x = at.y = 0;
    [at.x, at.y] = w.clear(at.x, at.y);
    w.place(at.x, at.y, Math.atan2(this.goal.y - at.y, this.goal.x - at.x));
    this.down = this.lying = this.calm = 0;
  }

  // ---------------------------------------------------------------- drawing

  private drawLand(rough: number) {
    if (this.land) { this.scene.remove(this.land); this.land.geometry.dispose(); }
    const geo = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, GRID - 1, GRID - 1), p = geo.attributes.position, ground = this.walker!.ground, colors: number[] = [];
    const low = new THREE.Color(0xb9713a), high = new THREE.Color(0xe8b174), c = new THREE.Color();
    // (the plane is laid out from its far edge; the engine's heights start at the near one)
    for (let i = 0; i < p.count; i++) {
      const col = i % GRID, row = GRID - 1 - Math.floor(i / GRID), h = ground[row * GRID + col];
      p.setZ(i, h);
      c.copy(low).lerp(high, Math.min(1, h / Math.max(0.3, rough)));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.land = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
    this.land.receiveShadow = true;
    this.scene.add(this.land);
  }

  private drawBody(g: Genome) {
    for (const m of this.figure.children) ((m as THREE.Mesh).material as THREE.Material).dispose();
    this.figure.clear();
    this.shapes = [];
    const parts = this.walker!.body.parts;
    this.poses = new Float32Array(parts.length * 7);
    parts.forEach((p, i) => {
      const mesh = new THREE.Mesh(FINE[p.shape], new THREE.MeshStandardMaterial({ roughness: 0.55 }));
      mesh.userData.color = new THREE.Color().setHSL(g.hue, p.role === 'leg' ? 0.55 : 0.3, p.role === 'eye' ? 0.12 : p.role === 'leg' ? 0.4 : 0.74);
      const y = new THREE.Vector3(...(i ? toMj(p.dir) : [1, 0, 0])), x = new THREE.Vector3(...(i ? toMj(p.lat) : [0, 1, 0])), z = new THREE.Vector3().crossVectors(x, y);
      // a leg is drawn about as thin as the engine takes it to be, or its feet would sink into the ground
      const thick = p.role === 'leg' ? p.size * 0.5 : p.size;
      this.shapes.push(new THREE.Matrix4().makeBasis(x, y, z).scale(new THREE.Vector3(thick, p.size * (p.role === 'leg' ? 1.15 : 1), thick)));
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.figure.add(mesh);
    });
    this.colour();
  }
  private colour() {
    const w = this.walker!;
    this.figure.children.forEach((m, i) => ((m as THREE.Mesh).material as THREE.MeshStandardMaterial).color.copy(w.dead.has(w.legOf[i]) ? DEAD : m.userData.color));
  }

  /** One switch a leg. */
  private drawLegs() {
    const w = this.walker!, box = this.q('.walkLegs');
    box.replaceChildren(...Array.from({ length: w.legs }, (_, leg) => {
      const h = w.hinges.find((x) => x.leg === leg)!, b = document.createElement('button');
      b.textContent = String(leg + 1);
      b.title = `Cut the power to leg ${leg + 1} (${h.side > 0 ? 'left' : 'right'}${h.along > 0.1 ? ', front' : h.along < -0.1 ? ', behind' : ''})`;
      b.setAttribute('aria-pressed', 'false');
      b.onclick = () => {
        if (!w.dead.delete(leg)) w.dead.add(leg);
        b.setAttribute('aria-pressed', String(w.dead.has(leg)));
        this.colour();
      };
      return b;
    }));
  }

  private drawChart() {
    const c = this.q<HTMLCanvasElement>('.walkChart'), k = Math.min(2, devicePixelRatio), w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d')!;
    if (!w) return;
    c.width = w * k; c.height = h * k;
    g.scale(k, k);
    const top = Math.max(2, ...this.speeds), n = Math.max(this.leaders ? GENS + 1 : 30, this.speeds.length);
    g.strokeStyle = '#ff9b4e'; g.lineWidth = 2; g.beginPath();
    this.speeds.forEach((s, i) => g.lineTo((i / (n - 1)) * (w - 2) + 1, h - 3 - (Math.max(0, s) / top) * (h - 20)));
    g.stroke();
    if (this.leaders) { // which generation is on show
      const x = (Number(this.q<HTMLInputElement>('.walkGen').value) / (n - 1)) * (w - 2) + 1;
      g.strokeStyle = '#ffd58f'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 16); g.lineTo(x, h); g.stroke();
    }
    g.fillStyle = '#8fb3d9'; g.font = '11px system-ui, sans-serif';
    g.fillText(`${top.toFixed(1)} metres a second`, 4, 11);
  }

  draw(now: number) {
    const gap = Math.max(0, Math.min(0.25, now - this.clock)), w = this.walker;
    this.clock = now;
    if (!w || !this.renderer) return;
    this.behind = Math.min(CATCH_UP * BEAT, this.behind + gap);
    for (; this.behind >= BEAT; this.behind -= BEAT) {
      const s = w.state(), dx = this.goal.x - s.x, dy = this.goal.y - s.y;
      if (Math.hypot(s.x - this.been.x, s.y - this.been.y) > 1) this.been = { x: s.x, y: s.y, for: 0 };
      else this.been.for += BEAT;
      if (Math.hypot(dx, dy) < THERE || this.been.for > BORED) { // there, or stuck: off to somewhere else
        this.been.for = 0;
        this.stroll();
      }
      if (this.lying) {
        w.struggle(this.riser!, this.lying);
        this.standing = s.up > 0.7 ? this.standing + BEAT : 0;
        this.down += BEAT;
        if (this.standing > 0.4) { this.lying = this.down = 0; this.rose++; this.calm = STAND; w.t = 0; }
      } else if (this.calm > 0) { this.calm -= BEAT; w.stand(); // it stands a moment before it walks on
      } else w.tick(this.numb ? this.gait.slice(0, WALK_GENES) : this.gait, Math.atan2(dy, dx));
      this.pace.push(Math.hypot(s.vx, s.vy));
      if (this.pace.length > 50) this.pace.shift();
      if (!this.lying) this.down = s.up < 0.2 ? this.down + BEAT : 0;
      if (this.riser && !this.lying && this.down > 0.4) { this.lying = w.lies(); this.standing = this.down = 0; w.t = 0; this.falls++; }
      const lost = !Number.isFinite(s.x + s.y + s.z) || s.z < -1 || Math.max(Math.abs(s.x), Math.abs(s.y)) > HALF - 0.5;
      if (lost || this.down > (this.lying ? 2 * HELP_AFTER : HELP_AFTER)) { if (!lost && !this.lying) this.falls++; this.setDown(); }
    }
    w.pose(this.poses);
    const at = new THREE.Matrix4(), place = new THREE.Vector3(), turn = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = this.poses;
    this.figure.children.forEach((m, i) => {
      const k = i * 7;
      at.compose(place.set(p[k], p[k + 1], p[k + 2]), turn.set(p[k + 4], p[k + 5], p[k + 6], p[k + 3]), one);
      m.matrix.multiplyMatrices(at, this.shapes[i]);
      m.matrixWorldNeedsUpdate = true;
      // a leg glows by the weight its foot feels
      const leg = w.legOf[i], feels = !this.numb && this.gait.length > WALK_GENES && leg >= 0 && !w.dead.has(leg);
      ((m as THREE.Mesh).material as THREE.MeshStandardMaterial).emissive.copy(PRESSED).multiplyScalar(feels ? 0.35 * Math.min(1.5, w.load[leg]) : 0);
    });
    // the camera goes along with it, from wherever you have turned it to
    const step = place.set(p[0], p[1], p[2]).sub(this.follow).multiplyScalar(this.follow.lengthSq() ? 0.12 : 1);
    this.follow.add(step);
    this.camera.position.add(step);
    this.controls.target.copy(this.follow);
    this.controls.update();
    this.sun.target.position.copy(this.follow);
    this.sun.position.copy(this.follow).add(new THREE.Vector3(-6, -5, 11));
    const pace = this.pace.reduce((a, b) => a + b, 0) / (this.pace.length || 1), state = this.lying ? 'Getting up' : this.down > 0.3 ? 'On its back' : this.practised ? `${pace.toFixed(1)} m/s` : 'Has not learned to walk yet';
    const words = `${state}${this.falls ? ` · fallen ${this.falls} ${this.falls === 1 ? 'time' : 'times'}${this.rose ? `, got up ${this.rose}` : ''}` : ''}`;
    if (words !== this.wanted) this.q('.walkNow').textContent = this.wanted = words;
    this.renderer.render(this.scene, this.camera);
  }
}
