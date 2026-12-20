/** three.js view of the dish. Builds each being's body from its genome. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  DISH_HEIGHT, DISH_RADIUS, layout, MAX_FOOD, MAX_PIECES, MAX_PLAN_PIECES, MAX_SITES, PLAN_HEIGHT, expandRecipe, planOf, plannedInWorld, ventPositions,
  type Genome, type PieceShape, type Role,
} from '@sim';
import type { WorldSource } from './source';

const UNIT = {
  sphere: new THREE.SphereGeometry(0.5, 20, 14),
  cube: new THREE.BoxGeometry(1, 1, 1),
  cone: new THREE.ConeGeometry(0.5, 1, 16),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
};
const UP = new THREE.Vector3(0, 1, 0);

interface Body {
  group: THREE.Group;
  tails: { mesh: THREE.Mesh; base: number }[];
  materials: THREE.MeshStandardMaterial[];
  born: number;
}

function partMaterial(role: Role, hue: number): THREE.MeshStandardMaterial {
  const c = new THREE.Color().setHSL(hue, 0.65, 0.55);
  const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.05 });
  switch (role) {
    case 'core': m.emissive = c.clone().multiplyScalar(0.25); break;
    case 'flagellum': m.color.setHSL(hue, 0.5, 0.7); break;
    case 'mouth': m.color.setHSL(0.99, 0.75, 0.35); m.roughness = 0.3; break;
    case 'eye': m.color.set(0xffffff); m.emissive = new THREE.Color(0x99ccff).multiplyScalar(0.6); break;
    case 'photo': m.color.setHSL(0.3, 0.8, 0.45); m.emissive = new THREE.Color().setHSL(0.3, 0.9, 0.2); break;
    case 'armor': m.color.setHSL(hue, 0.25, 0.3); m.metalness = 0.8; m.roughness = 0.25; break;
    case 'store': m.color.setHSL(hue, 0.9, 0.65); m.transparent = true; m.opacity = 0.7; break;
  }
  return m;
}

function buildBody(genome: Genome): Body {
  const group = new THREE.Group();
  const tails: Body['tails'] = [];
  const materials: THREE.MeshStandardMaterial[] = [];
  for (const p of layout(genome)) {
    const mat = partMaterial(p.role, genome.hue);
    materials.push(mat);
    const mesh = new THREE.Mesh(UNIT[p.shape], mat);
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    const elongated = p.role === 'flagellum' ? 1.8 : 1;
    mesh.scale.set(p.size, p.size * elongated, p.size);
    if (p.parent >= 0) mesh.quaternion.setFromUnitVectors(UP, new THREE.Vector3(...p.dir));
    if (p.role === 'flagellum') {
      // push the tail outward so it hangs off the body instead of sitting inside it
      mesh.position.addScaledVector(new THREE.Vector3(...p.dir), p.size * 0.4);
      tails.push({ mesh, base: p.size * elongated });
    }
    group.add(mesh);
  }
  return { group, tails, materials, born: performance.now() };
}

export class DishView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  selected: number | null = null;
  onSelect: (id: number | null) => void = () => {};

  private bodies = new Map<number, Body>();
  private bodyKeys = new Map<number, string>();
  private foodMesh: THREE.InstancedMesh;
  private foodCapacity = MAX_FOOD + 64;
  private pieceMeshes: Record<PieceShape, THREE.InstancedMesh>;
  private pieceCapacity = MAX_PIECES + 128;
  /** Faint outlines of the pieces a planned structure still needs. */
  private ghostMeshes: Record<PieceShape, THREE.InstancedMesh>;
  private ghostCapacity = (MAX_SITES + 1) * MAX_PLAN_PIECES;
  private pieceSeen = new Map<number, number>(); // id -> first time drawn, for the settling animation
  private vents: THREE.Mesh[] = [];
  private ventLights: THREE.PointLight[] = [];
  private halo: THREE.Mesh;
  private beacon: THREE.Group;
  /** The planned structure to highlight, picked in the Plans panel. */
  private highlighted: number | null = null;
  private raycaster = new THREE.Raycaster();
  private tmp = new THREE.Object3D();
  private clock = new THREE.Clock();

  constructor(private canvas: HTMLCanvasElement, private source: WorldSource) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = new THREE.Color(0x05080f);
    this.scene.fog = new THREE.Fog(0x05080f, 70, 160);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
    this.camera.position.set(0, 38, 62);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, DISH_HEIGHT * 0.35, 0);
    this.controls.enableDamping = true;
    this.controls.maxDistance = 140;

    this.scene.add(new THREE.HemisphereLight(0xbfdfff, 0x101820, 0.9));
    const sun = new THREE.DirectionalLight(0xfff4d6, 1.6);
    sun.position.set(10, 60, 20);
    this.scene.add(sun);

    this.buildDish();

    this.foodMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.22, 0),
      new THREE.MeshStandardMaterial({ color: 0xc8ff7a, emissive: 0x6a9a20, roughness: 0.6 }),
      this.foodCapacity,
    );
    this.foodMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.foodMesh);

    // Building pieces: weathered, concrete-like, tinted by the builder's colour.
    const pieceMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 });
    this.pieceMeshes = {
      block: new THREE.InstancedMesh(UNIT.cube, pieceMat, this.pieceCapacity),
      column: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 20), pieceMat, this.pieceCapacity),
    };
    const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.13, depthWrite: false });
    this.ghostMeshes = {
      block: new THREE.InstancedMesh(UNIT.cube, ghostMat, this.ghostCapacity),
      column: new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 20), ghostMat, this.ghostCapacity),
    };
    for (const m of Object.values(this.ghostMeshes)) {
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 2;
      this.scene.add(m);
    }
    for (const m of Object.values(this.pieceMeshes)) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color());
      m.count = 0;
      this.scene.add(m);
    }

    this.halo = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 }),
    );
    this.halo.visible = false;
    this.scene.add(this.halo);

    // marks the structure picked in the Plans panel: a ring around its footprint and a beam above it
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffd678, transparent: true, opacity: 0.8, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 64), beaconMat);
    ring.rotation.x = Math.PI / 2;
    ring.name = 'ring';
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1, 8), beaconMat);
    beam.name = 'beam';
    this.beacon = new THREE.Group();
    this.beacon.add(ring, beam);
    this.beacon.visible = false;
    this.beacon.renderOrder = 3;
    this.scene.add(this.beacon);

    canvas.addEventListener('pointerdown', (e) => this.pick(e));
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  setSource(source: WorldSource) {
    this.source = source;
    this.pieceSeen.clear();
    for (const id of [...this.bodies.keys()]) this.removeBody(id);
  }

  private buildDish() {
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(DISH_RADIUS + 0.3, DISH_RADIUS + 0.3, DISH_HEIGHT + 1, 128, 1, true),
      new THREE.MeshPhysicalMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.1, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }),
    );
    glass.position.y = DISH_HEIGHT / 2;
    this.scene.add(glass);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(DISH_RADIUS + 0.3, 0.15, 8, 160),
      new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x335577 }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = DISH_HEIGHT + 0.5;
    this.scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(DISH_RADIUS + 0.3, 128),
      new THREE.MeshStandardMaterial({ color: 0x0d1a26, roughness: 0.9 }),
    );
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const surface = new THREE.Mesh(
      new THREE.CircleGeometry(DISH_RADIUS, 128),
      new THREE.MeshBasicMaterial({ color: 0x6fb8ff, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }),
    );
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = DISH_HEIGHT;
    this.scene.add(surface);

    for (let i = 0; i < 3; i++) {
      const vent = new THREE.Mesh(
        new THREE.CircleGeometry(4, 48),
        new THREE.MeshBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.25, depthWrite: false }),
      );
      vent.rotation.x = -Math.PI / 2;
      vent.position.y = 0.05;
      this.scene.add(vent);
      this.vents.push(vent);
      const light = new THREE.PointLight(0xff8a3d, 30, 18, 2);
      this.scene.add(light);
      this.ventLights.push(light);
    }
  }

  private resize() {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private removeBody(id: number) {
    const b = this.bodies.get(id);
    if (!b) return;
    this.scene.remove(b.group);
    for (const m of b.materials) m.dispose();
    this.bodies.delete(id);
    this.bodyKeys.delete(id);
  }

  /** Highlight a planned structure and turn the camera toward it (null clears the highlight). */
  focusSite(id: number | null) {
    this.highlighted = id;
    if (id === null) return;
    for (const site of this.source.sites()) {
      if (site.id === id) this.controls.target.set(site.x, planOf(site).height / 2, site.z);
    }
  }

  private pick(e: PointerEvent) {
    if (e.button !== 0) return;
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects([...this.bodies.values()].map((b) => b.group), true);
    let id: number | null = null;
    if (hits.length) {
      for (const [bid, b] of this.bodies) {
        let o: THREE.Object3D | null = hits[0].object;
        while (o && o !== b.group) o = o.parent;
        if (o) { id = bid; break; }
      }
    }
    this.selected = id;
    this.onSelect(id);
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const t = this.clock.elapsedTime;
    const src = this.source;
    const k = 1 - Math.exp(-dt * 10);

    // vents drift slowly
    ventPositions(src.ventPhase()).forEach(([x, z], i) => {
      this.vents[i].position.set(x, 0.05, z);
      this.ventLights[i].position.set(x, 1.5, z);
      this.ventLights[i].intensity = 25 + 8 * Math.sin(t * 1.3 + i);
    });

    // beings
    const seen = new Set<number>();
    const target = new THREE.Vector3();
    const look = new THREE.Object3D();
    for (const b of src.beings()) {
      seen.add(b.id);
      let body = this.bodies.get(b.id);
      if (!body) {
        const lin = src.lineage(b.id);
        if (!lin) continue;
        body = buildBody(lin.genome);
        body.group.position.set(b.x, b.y, b.z);
        this.bodies.set(b.id, body);
        this.scene.add(body.group);
      }
      const g = body.group;
      target.set(b.x, b.y, b.z);
      g.position.lerp(target, k);
      const speed = Math.hypot(b.vx, b.vy, b.vz);
      if (speed > 0.05) {
        look.position.copy(g.position);
        look.lookAt(g.position.x + b.vx, g.position.y + b.vy, g.position.z + b.vz);
        g.quaternion.slerp(look.quaternion, k * 0.6);
      }
      const grow = Math.min(1, (performance.now() - body.born) / 600);
      g.scale.setScalar(0.2 + 0.8 * grow);
      for (const tail of body.tails) {
        tail.mesh.scale.y = tail.base * (1 + 0.3 * Math.sin(t * (6 + speed * 4) + b.id));
      }
    }
    for (const id of [...this.bodies.keys()]) if (!seen.has(id)) this.removeBody(id);

    // selection halo
    const sel = this.selected !== null ? this.bodies.get(this.selected) : undefined;
    if (this.selected !== null && !sel) {
      this.selected = null;
      this.onSelect(null);
    }
    this.halo.visible = !!sel;
    if (sel) {
      const box = new THREE.Box3().setFromObject(sel.group);
      const s = box.getSize(new THREE.Vector3()).length() * 0.6 + 0.4;
      this.halo.position.copy(box.getCenter(new THREE.Vector3()));
      this.halo.scale.setScalar(s);
      this.halo.rotation.y += dt;
    }

    // building pieces settle into place when they first appear
    const counts: Record<PieceShape, number> = { block: 0, column: 0 };
    const now = performance.now();
    const live = new Set<number>();
    const color = new THREE.Color();
    const initial = this.pieceSeen.size === 0; // don't animate the whole world on first load
    for (const p of src.pieces()) {
      const mesh = this.pieceMeshes[p.shape];
      const i = counts[p.shape];
      if (i >= this.pieceCapacity) continue;
      live.add(p.id);
      let first = this.pieceSeen.get(p.id);
      if (first === undefined) this.pieceSeen.set(p.id, (first = initial ? now - 1000 : now));
      const s = Math.min(1, (now - first) / 450);
      const drop = (1 - s) * (1 - s) * 1.2;
      this.tmp.position.set(p.x, p.y + drop, p.z);
      this.tmp.quaternion.set(p.qx, p.qy, p.qz, p.qw);
      this.tmp.scale.set(p.sx, p.sy, p.sz);
      this.tmp.updateMatrix();
      mesh.setMatrixAt(i, this.tmp.matrix);
      color.setHSL(p.hue, 0.18, 0.42 + 0.18 * Math.min(1, p.y / DISH_HEIGHT) + 0.25 * (1 - s));
      mesh.setColorAt(i, color);
      counts[p.shape] = i + 1;
    }
    this.tmp.scale.set(1, 1, 1);
    for (const id of [...this.pieceSeen.keys()]) if (!live.has(id)) this.pieceSeen.delete(id);
    for (const shape of Object.keys(counts) as PieceShape[]) {
      const mesh = this.pieceMeshes[shape];
      mesh.count = counts[shape];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // the structure picked in the Plans panel
    this.beacon.visible = false;
    if (this.highlighted !== null) {
      for (const site of src.sites()) {
        if (site.id !== this.highlighted) continue;
        const plan = planOf(site);
        const pulse = 1 + 0.04 * Math.sin(t * 5);
        this.beacon.visible = true;
        this.beacon.position.set(site.x, 0, site.z);
        const ring = this.beacon.getObjectByName('ring')!, beam = this.beacon.getObjectByName('beam')!;
        ring.position.y = 0.06;
        ring.scale.setScalar((plan.radius + 0.5) * pulse);
        const top = DISH_HEIGHT + 3;
        beam.scale.set(1, top - plan.height - 0.3, 1);
        beam.position.y = (top + plan.height + 0.3) / 2;
      }
    }

    // planned structures: what is still to be built shows as a ghost, the next piece brighter
    const ghosts: Record<PieceShape, number> = { block: 0, column: 0 };
    for (const site of src.sites()) {
      if (site.done) continue;
      const plan = planOf(site).pieces;
      for (let k = site.progress; k < plan.length; k++) {
        const p = plan[k];
        const mesh = this.ghostMeshes[p.shape];
        const i = ghosts[p.shape];
        if (i >= this.ghostCapacity) break;
        const at = plannedInWorld(site, p);
        this.tmp.position.set(at.x, at.y, at.z);
        this.tmp.rotation.set(0, at.yaw, 0);
        this.tmp.scale.set(p.sx, p.sy, p.sz);
        this.tmp.updateMatrix();
        mesh.setMatrixAt(i, this.tmp.matrix);
        const next = k === site.progress;
        color.setHSL(site.hue, 0.5, next ? 0.75 + 0.2 * Math.sin(t * 4) : 0.55);
        if (next) color.multiplyScalar(2.2);
        mesh.setColorAt(i, color);
        ghosts[p.shape] = i + 1;
      }
    }
    // the selected being's own plan, drawn on the floor beneath it
    const chosen = this.selected !== null ? src.being(this.selected) : undefined;
    const recipe = chosen ? src.lineage(chosen.id)?.genome.recipe : undefined;
    if (chosen && recipe) {
      const at0 = { x: chosen.x, z: chosen.z, yaw: 0 };
      for (const p of expandRecipe(recipe, PLAN_HEIGHT).pieces) {
        const mesh = this.ghostMeshes[p.shape];
        const i = ghosts[p.shape];
        if (i >= this.ghostCapacity) break;
        const at = plannedInWorld(at0, p);
        this.tmp.position.set(at.x, at.y, at.z);
        this.tmp.rotation.set(0, at.yaw, 0);
        this.tmp.scale.set(p.sx, p.sy, p.sz);
        this.tmp.updateMatrix();
        mesh.setMatrixAt(i, this.tmp.matrix);
        mesh.setColorAt(i, color.setRGB(2.4, 2.4, 2.4));
        ghosts[p.shape] = i + 1;
      }
    }
    this.tmp.scale.set(1, 1, 1);
    for (const shape of Object.keys(ghosts) as PieceShape[]) {
      const mesh = this.ghostMeshes[shape];
      mesh.count = ghosts[shape];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // food
    let n = 0;
    for (const f of src.food()) {
      if (n >= this.foodCapacity) break;
      this.tmp.position.set(f.x, f.y + 0.08 * Math.sin(t * 2 + f.id), f.z);
      this.tmp.rotation.set(t + f.id, t * 0.7, 0);
      this.tmp.updateMatrix();
      this.foodMesh.setMatrixAt(n++, this.tmp.matrix);
    }
    this.foodMesh.count = n;
    this.foodMesh.instanceMatrix.needsUpdate = true;

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
