/**
 * The bench's 3D view: one Emergent (or its four growth stages side by side) on a plain floor, a wayfarer
 * beside it for scale, lit as day, night or the deep sea. Bodies are built by the game's own renderer
 * (`buildBody` in ../bodies.ts), so what you see here is what the world draws.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ADULT, phenotype, stageName, WAYFARER_RADIUS, type Genome } from '@sim';
import { buildBody, setBodyTime, type Body } from '../bodies';
import { WayfarerLook } from '../wayfarer/body';
import { FAR_CELLS, fleshGeometry, MID_CELLS, NEAR_CELLS } from '../creature/flesh';
import type { LightView, StageView } from './link';

/** High above any terrain, so the game's renderer never tries to stand a bench body on the world's ground. */
const ALOFT = 1000;

/** How far from its core a drawn body reaches, from its geometry's bounding sphere. */
function drawnReach(body: Body): number {
  const mesh = body.group.children[0] as THREE.Mesh;
  const bs = mesh.geometry.boundingSphere;
  return bs ? bs.center.length() + bs.radius : 1;
}

interface Shown { body: Body; stage: number; age: number; label: HTMLElement; x: number; z: number }

export class BenchStage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.05, 500);
  readonly controls: OrbitControls;
  /** How hard it swims or walks, 0..1, and how hard its lobe is thinking. */
  motion = 0.6;
  think = 0;
  turntable = true;
  /** Draw bodies in full detail (see flesh.ts), and what that took. */
  detailed = false;
  cost = { ms: 0, triangles: 0 };
  private shown: Shown[] = [];
  private hemi = new THREE.HemisphereLight(0xcfe6ff, 0x3a3226, 1.1);
  private sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
  private floor: THREE.Mesh;
  private grid: THREE.GridHelper;
  private wayfarer: WayfarerLook;
  private daylight = 1;
  private clock = new THREE.Clock();
  private frame = 0;
  /** Starts three-quarters on, head to the right (+z is a body's forward). */
  private spin = Math.PI / 2 - 0.5;

  constructor(private canvas: HTMLCanvasElement, private labels: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.addEventListener('start', () => { this.turntable = false; this.onTurntable?.(false); });
    this.camera.position.set(4, 3, 6);

    this.sun.position.set(6, 10, 4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -14; sc.right = sc.top = 14; sc.near = 1; sc.far = 40;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: 0x2a3340, roughness: 0.95 }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.grid = new THREE.GridHelper(40, 40, 0x46607e, 0x2c3b4d);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.45;
    this.grid.position.y = 0.002;
    this.scene.add(this.floor, this.grid);

    this.wayfarer = new WayfarerLook(0.12, this.scene, false);
    // it stands still here: its trail would only draw a streak from where it was made
    this.wayfarer['trail'].visible = false;
    this.light('day');
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  onTurntable?: (on: boolean) => void;

  /** The part of the view the panels leave clear, as fractions of the canvas. */
  private clearWidth = 1;
  private clearHeight = 1;

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    // aim at the middle of the gap between the panels, not the middle of the screen
    const edge = (id: string, side: 'left' | 'right' | 'top' | 'bottom', fallback: number) => {
      const el = document.getElementById(id);
      return el && el.getClientRects().length ? el.getBoundingClientRect()[side] : fallback;
    };
    const left = edge('left', 'right', 0), right = edge('right', 'left', w), top = edge('top', 'bottom', 0), bottom = edge('bottom', 'top', h);
    this.clearWidth = Math.max(0.3, (right - left) / w);
    this.clearHeight = Math.max(0.3, (bottom - top) / h);
    this.camera.setViewOffset(w, h, w / 2 - (left + right) / 2, h / 2 - (top + bottom) / 2, w, h);
    this.camera.updateProjectionMatrix();
  }

  light(view: LightView) {
    const day = view === 'day';
    this.daylight = day ? 1 : 0;
    const sky = day ? 0x8fb4d9 : view === 'night' ? 0x070b14 : 0x041a2c;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = view === 'deep' ? new THREE.FogExp2(0x062238, 0.07) : new THREE.Fog(sky, 60, 160);
    this.hemi.intensity = day ? 1.1 : view === 'night' ? 0.18 : 0.3;
    this.hemi.color.set(view === 'deep' ? 0x5fb6ff : 0xcfe6ff);
    this.sun.intensity = day ? 2.2 : view === 'night' ? 0.25 : 0.4;
    this.sun.color.set(day ? 0xfff2dd : 0x9fb8ff);
    (this.floor.material as THREE.MeshStandardMaterial).color.set(view === 'deep' ? 0x0d2a3a : 0x2a3340);
  }

  /** Show a genome: at one stage, or all four side by side. Frames the camera unless `keepView`. */
  show(genome: Genome, stage: StageView, keepView = false) {
    this.clear();
    const grown = phenotype(genome);
    const stages = stage === 'all' ? [0, 1, 2, ADULT] : [Number(stage)];
    const began = performance.now();
    const built = stages.map((s) => {
      // the age that shows this stage as the world draws it: just into the stage (a larva once it has budded)
      const age = s >= ADULT ? grown.grownAt : s === 0 ? Math.min(30, Math.floor(grown.grownAt / 3) - 1) : Math.ceil((s / ADULT) * grown.grownAt) + 1;
      return { s, age, body: buildBody(genome, 1, 0, age, undefined, (g, k) => fleshGeometry(g, k, this.detailed ? NEAR_CELLS : MID_CELLS)) };
    });
    this.cost = { ms: performance.now() - began, triangles: built.reduce((n, { body }) => n + ((body.group.children[0] as THREE.Mesh).geometry.index?.count ?? 0) / 3, 0) };
    // how far the drawn body reaches (blades and pads can stand out past the reach the rules count)
    const reach = Math.max(grown.span, ...built.map(({ body }) => drawnReach(body)));
    // spaced by the grown body's reach, so the adult never touches its younger selves
    const gap = Math.max(2, reach * 1.7 + 0.8);
    built.forEach(({ s, age, body }, i) => {
      const x = (i - (stages.length - 1) / 2) * gap;
      body.group.position.set(x, 0, 0);
      this.scene.add(body.group);
      const label = document.createElement('div');
      label.className = 'stageLabel';
      label.textContent = stages.length > 1 ? stageName(s) + (s > 0 && s < ADULT ? ` ${s}` : '') : '';
      this.labels.append(label);
      this.shown.push({ body, stage: s, age, label, x, z: reach + 0.4 });
    });
    // the wayfarer stands to one side, for scale
    this.wayfarer.group.position.set(-((stages.length - 1) / 2) * gap - gap * 0.6 - 0.8, WAYFARER_RADIUS, 0.6);
    this.wayfarer.group.rotation.y = Math.PI / 5;
    if (!keepView) this.frameAll(stages.length, gap, reach);
  }

  private frameAll(n: number, gap: number, span: number) {
    // far enough to hold the row (and the wayfarer at its end) in the 40° view, no further
    const wide = (n - 1) * gap + span * 2 + 3;
    const tall = span * 2 + 1;
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const d = Math.max(3.5, (wide * 0.95) / (2 * half * this.camera.aspect * this.clearWidth), (tall * 1.4) / (2 * half * this.clearHeight));
    this.controls.target.set(-gap * 0.3, Math.max(0.5, span * 0.5), 0);
    this.camera.position.set(d * 0.2 - gap * 0.3, Math.max(1.5, span * 0.8 + d * 0.3), d);
    this.controls.update();
  }

  private clear() {
    for (const s of this.shown) {
      this.scene.remove(s.body.group);
      s.body.dispose();
      (s.body.group.children[0] as THREE.Mesh).geometry.dispose();
      s.label.remove();
    }
    this.shown = [];
  }

  /** Draw one frame. */
  draw() {
    const dt = Math.min(0.1, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    setBodyTime(t);
    if (this.turntable) this.spin += dt * 0.35;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const v = new THREE.Vector3();
    for (const s of this.shown) {
      s.body.show({ x: 0, y: ALOFT, z: 0, energy: s.body.capacity * 0.85, age: s.age }, this.motion, this.daylight, this.frame, { held: false, think: this.think, tread: true });
      // stand it on the floor: `low` is how far below its core the body hangs (its feet, if it has any)
      const mesh = s.body.group.children[0] as THREE.Mesh;
      const low = (mesh.geometry.userData.low as number | undefined) ?? 0.5;
      s.body.group.position.y = low * s.body.group.scale.y + 0.02;
      s.body.group.rotation.y = this.spin;
      v.set(s.x, 0, s.z).project(this.camera);
      s.label.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, 0)`;
      s.label.style.display = v.z < 1 ? '' : 'none';
    }
    this.wayfarer.update({ form: 'stride', speed: 0, vy: 0, shine: false, light: 0.8 }, t, dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.frame++;
  }
}

/**
 * Small pictures of genomes, for the litter: one off-screen renderer, one body at a time, the same framing
 * for every child so their sizes compare.
 */
export class Thumbnailer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);

  constructor(private size = 150) {
    const canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.setSize(size, size, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.4);
    sun.position.set(4, 8, 6);
    this.scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x3a3226, 1.2), sun);
  }

  /** Pictures of grown bodies, all framed alike (to fit the largest), so their sizes compare. */
  shots(genomes: Genome[]): string[] {
    const geometries = genomes.map((g) => fleshGeometry(g, ADULT, FAR_CELLS));
    const reach = Math.max(1, ...geometries.map((g) => (g.boundingSphere ? g.boundingSphere.center.length() + g.boundingSphere.radius : 1)));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    const d = reach * 3.1;
    this.camera.position.set(d * 0.55, d * 0.45, d * 0.75);
    this.camera.lookAt(0, 0, 0);
    const out = geometries.map((geometry) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.rotation.y = -Math.PI / 4;
      this.scene.add(mesh);
      this.renderer.render(this.scene, this.camera);
      this.scene.remove(mesh);
      geometry.dispose();
      return this.renderer.domElement.toDataURL('image/png');
    });
    mat.dispose();
    return out;
  }
}
