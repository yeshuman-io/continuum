/** three.js view of the world: the land, the sea and everything living in them. Builds each being's body from its genome. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  groundAt, layout, MAX_FOOD, MAX_PIECES, MAX_PLAN_PIECES, MAX_SITES, PLAN_HEIGHT, SEA_LEVEL, expandRecipe, planOf, plannedInWorld, siteBase, ventPositions,
  type Genome, type PieceShape, type Role,
} from '@sim';
import type { SiteView, WorldSource } from './source';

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
    case 'leg': m.color.setHSL(hue, 0.35, 0.38); m.roughness = 0.8; break;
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
    const elongated = p.role === 'flagellum' ? 1.8 : p.role === 'leg' ? 1.5 : 1;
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

/** Unit-sized geometry for each piece shape: it fills a 1 × 1 × 1 box centred on the origin. */
function pieceGeometry(shape: PieceShape): THREE.BufferGeometry {
  if (shape === 'column') return new THREE.CylinderGeometry(0.5, 0.5, 1, 20);
  if (shape === 'pyramid') {
    const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).toNonIndexed();
    g.computeVertexNormals(); // flat faces
    return g;
  }
  if (shape === 'dome') {
    const g = new THREE.SphereGeometry(0.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2, 1).translate(0, -0.5, 0);
    g.computeVertexNormals();
    return g;
  }
  return UNIT.cube;
}
const SHAPES: PieceShape[] = ['block', 'column', 'pyramid', 'dome'];
const perShape = <T>(make: (shape: PieceShape) => T) => Object.fromEntries(SHAPES.map((sh) => [sh, make(sh)])) as Record<PieceShape, T>;
/** The sky at the horizon (the fog fades into it) and overhead. */
const SKY = 0x3a5372, ZENITH = 0x080f1c;
/** The land is drawn this far from the centre; past the mountains it sinks into an ocean. */
const TERRAIN_EXTENT = 230;
const TERRAIN_CELLS = 280;

/** The ground as drawn: the real ground, falling away under the ocean far beyond where anything can go. */
function shownGround(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const fall = Math.min(1, Math.max(0, (r - 128) / 95));
  return groundAt(x, z) - fall * fall * (3 - 2 * fall) * 75;
}

const SEABED = new THREE.Color(0x0e1c2b), SHALLOWS = new THREE.Color(0x2c5560), SAND = new THREE.Color(0xa89a74);
const MOSS = new THREE.Color(0x3d6b4c), HEATH = new THREE.Color(0x6f7550), ROCK = new THREE.Color(0x5d5a5c), SNOW = new THREE.Color(0xe6edf5);

/** Colour of the ground by height and steepness: seabed, shallows, sand, moss, heath, rock, snow. */
function terrainColor(out: THREE.Color, h: number, steep: number, x: number, z: number) {
  const a = h - SEA_LEVEL; // height above the water
  const mix = (lo: number, hi: number) => Math.min(1, Math.max(0, (a - lo) / (hi - lo)));
  if (a < -1) out.copy(SEABED).lerp(SHALLOWS, mix(-12, -1) ** 2);
  // beaches line the sea and the lakes; the outer coast, past the mountains, is bare rock
  const shore = Math.hypot(x, z) < 126 ? SAND : ROCK;
  if (a < -1) { /* under water */ }
  else if (a < 1.2) out.copy(SHALLOWS).lerp(shore, mix(-1, 0.3));
  else if (a < 14) out.copy(shore).lerp(MOSS, mix(1.2, 3)).lerp(HEATH, mix(6, 14));
  else out.copy(HEATH).lerp(ROCK, mix(14, 22)).lerp(SNOW, mix(34, 42));
  if (a > 1.5 && a < 36) out.lerp(ROCK, Math.min(1, Math.max(0, (steep - 0.9) / 0.8)));
  // a little mottling so large slopes don't look flat
  const n = Math.sin(x * 0.71 + z * 1.3) * Math.sin(x * 1.9 - z * 0.47);
  out.multiplyScalar(1 + 0.06 * n);
}

const FLOURISH_SECONDS = 3.2;
const MAX_FLOURISHES = 4;
const MAX_PRECINCTS = 64;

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
  /** A soft glow around the pieces of finished structures. */
  private auraMeshes: Record<PieceShape, THREE.InstancedMesh>;
  /** A thin ring on the floor around every planned structure, faint while it rises. */
  private precincts: THREE.InstancedMesh;
  /** site id -> when it was first seen finished, for the completion flourish */
  private finished = new Map<number, number>();
  private flourishes: { ring: THREE.Mesh; beam: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private vents: THREE.Mesh[] = [];
  private ventLights: THREE.PointLight[] = [];
  private halo: THREE.Mesh;
  private beacon: THREE.Group;
  /** The planned structure to highlight, picked in the Plans panel. */
  private highlighted: number | null = null;
  /** The structure under the pointer in the panel: marked the same way, without moving the camera. */
  private peeked: number | null = null;
  private raycaster = new THREE.Raycaster();
  private tmp = new THREE.Object3D();
  private clock = new THREE.Clock();

  constructor(private canvas: HTMLCanvasElement, private source: WorldSource) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 220, 900);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2500);
    this.camera.position.set(-34, 62, 104);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, SEA_LEVEL * 0.7, 6);
    this.controls.enableDamping = true;
    this.controls.maxDistance = 420;
    this.controls.maxPolarAngle = 1.52; // stay above the ground

    this.scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x1a2230, 1.0));
    const sun = new THREE.DirectionalLight(0xfff0d0, 1.9);
    sun.position.set(-80, 110, 60);
    this.scene.add(sun);

    this.buildWorld();

    this.foodMesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.22, 0),
      new THREE.MeshStandardMaterial({ color: 0xc8ff7a, emissive: 0x6a9a20, roughness: 0.6 }),
      this.foodCapacity,
    );
    this.foodMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.foodMesh);

    // Building pieces: weathered, concrete-like, tinted by the builder's colour.
    const pieceMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02 });
    this.pieceMeshes = perShape((sh) => new THREE.InstancedMesh(pieceGeometry(sh), pieceMat, this.pieceCapacity));
    const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.13, depthWrite: false });
    this.ghostMeshes = perShape((sh) => new THREE.InstancedMesh(pieceGeometry(sh), ghostMat, this.ghostCapacity));
    const auraMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.auraMeshes = perShape((sh) => new THREE.InstancedMesh(pieceGeometry(sh), auraMat, this.pieceCapacity));
    for (const m of Object.values(this.auraMeshes)) {
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 1;
      this.scene.add(m);
    }
    this.precincts = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.965, 1, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      MAX_PRECINCTS,
    );
    this.precincts.count = 0;
    this.precincts.frustumCulled = false;
    this.scene.add(this.precincts);
    // when a structure is finished: a ring sweeps outward across the floor and a beam fades above it
    for (let k = 0; k < MAX_FLOURISHES; k++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 96).rotateX(-Math.PI / 2), mat);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 16, 1, true), mat);
      ring.visible = beam.visible = false;
      this.scene.add(ring, beam);
      this.flourishes.push({ ring, beam, mat });
    }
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
    this.finished.clear();
    for (const id of [...this.bodies.keys()]) this.removeBody(id);
  }

  /** The land, the sea over it and the vents on the seabed. */
  private buildWorld() {
    // the sky: lighter at the horizon, dark overhead
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(2200, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { horizon: { value: new THREE.Color(SKY) }, zenith: { value: new THREE.Color(ZENITH) } },
        vertexShader: 'varying float h; void main() { h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform vec3 horizon; uniform vec3 zenith; varying float h; void main() { gl_FragColor = vec4(mix(horizon, zenith, pow(clamp(h * 1.25, 0.0, 1.0), 0.7)), 1.0);\n#include <colorspace_fragment>\n}',
      }),
    );
    sky.renderOrder = -1;
    this.scene.add(sky);

    const geo = new THREE.PlaneGeometry(TERRAIN_EXTENT * 2, TERRAIN_EXTENT * 2, TERRAIN_CELLS, TERRAIN_CELLS).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = shownGround(x, z);
      pos.setY(i, h);
      const steep = Math.hypot(shownGround(x + 1, z) - h, shownGround(x, z + 1) - h);
      terrainColor(c, h, steep, x, z);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const land = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true }));
    this.scene.add(land);

    // the sea, the lakes and the ocean beyond the mountains are one sheet of water
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(3000, 96).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x3f8fd0, transparent: true, opacity: 0.3, roughness: 0.15, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
    );
    water.position.y = SEA_LEVEL;
    this.scene.add(water);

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
      if (site.id === id) this.controls.target.set(site.x, siteBase(site) + planOf(site).height / 2, site.z);
    }
  }

  /** Mark a structure while the pointer is over it in the panel (null clears it). */
  peekSite(id: number | null) {
    this.peeked = id;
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
      const floor = groundAt(x, z);
      this.vents[i].position.set(x, floor + 0.05, z);
      this.ventLights[i].position.set(x, floor + 1.5, z);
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

    // Which planned structure each piece belongs to, and which structures were just finished.
    const now = performance.now();
    const owner = new Map<number, SiteView>();
    const standing = new Set<number>();
    for (const site of src.sites()) {
      standing.add(site.id);
      for (const id of site.pieceIds) owner.set(id, site);
      if (site.done && !this.finished.has(site.id)) {
        // only celebrate what finishes while we watch, not what was already standing
        this.finished.set(site.id, src.tick() - site.done < 100 ? now : -1e9);
      }
    }
    for (const id of [...this.finished.keys()]) if (!standing.has(id)) this.finished.delete(id);

    // Building pieces settle into place when they first appear. Loose pieces are
    // weathered grey; a rising structure takes its lineage's colour; a finished
    // one brightens and glows, with a wave of light climbing it as it completes.
    const counts = perShape(() => 0);
    const auras = perShape(() => 0);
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
      const site = owner.get(p.id);
      const lift = 0.18 * Math.min(1, Math.max(0, p.y / SEA_LEVEL)) + 0.25 * (1 - s);
      if (!site) color.setHSL(p.hue, 0.16, 0.4 + lift);
      else if (!site.done) color.setHSL(site.hue, 0.42, 0.46 + lift);
      else color.setHSL(site.hue, 0.5, 0.6 + lift * 0.6);
      mesh.setColorAt(i, color);
      counts[p.shape] = i + 1;
      if (site?.done) {
        const age = (now - (this.finished.get(site.id) ?? -1e9)) / 1000;
        let glow = 0.1 + 0.06 * Math.sin(t * 1.4 - p.y * 0.7 + site.id);
        if (age < FLOURISH_SECONDS) {
          const wave = (age / 1.8) * (planOf(site).height + 2) - 1;
          glow += 1.6 * Math.exp(-(((p.y - siteBase(site) - wave) / 1.3) ** 2)) + 0.5 * (1 - age / FLOURISH_SECONDS);
        }
        const aura = this.auraMeshes[p.shape];
        this.tmp.scale.set(p.sx + 0.08, p.sy + 0.08, p.sz + 0.08);
        this.tmp.updateMatrix();
        aura.setMatrixAt(auras[p.shape], this.tmp.matrix);
        aura.setColorAt(auras[p.shape], color.setHSL(site.hue, 0.85, 0.55).multiplyScalar(glow));
        auras[p.shape]++;
      }
    }
    this.tmp.scale.set(1, 1, 1);
    for (const id of [...this.pieceSeen.keys()]) if (!live.has(id)) this.pieceSeen.delete(id);
    for (const shape of SHAPES) {
      for (const [mesh, n] of [[this.pieceMeshes[shape], counts[shape]], [this.auraMeshes[shape], auras[shape]]] as const) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }

    // a ring on the floor marks out every planned structure; flourishes play over the newly finished
    let rings = 0, playing = 0;
    for (const f of this.flourishes) f.ring.visible = f.beam.visible = false;
    for (const site of src.sites()) {
      const plan = planOf(site), base = siteBase(site);
      if (rings < MAX_PRECINCTS) {
        this.tmp.position.set(site.x, base + 0.12, site.z);
        this.tmp.quaternion.identity();
        this.tmp.scale.setScalar(plan.radius + 0.6);
        this.tmp.updateMatrix();
        this.precincts.setMatrixAt(rings, this.tmp.matrix);
        const lit = site.done ? 0.55 + 0.15 * Math.sin(t * 1.4 + site.id) : 0.22;
        this.precincts.setColorAt(rings++, color.setHSL(site.hue, 0.8, 0.6).multiplyScalar(lit));
      }
      const age = (now - (this.finished.get(site.id) ?? -1e9)) / 1000;
      if (site.done && age < FLOURISH_SECONDS && playing < MAX_FLOURISHES) {
        const f = this.flourishes[playing++];
        const k = age / FLOURISH_SECONDS, ease = 1 - (1 - k) ** 3;
        f.mat.color.setHSL(site.hue, 0.8, 0.65).multiplyScalar(0.9 * (1 - k) ** 1.5);
        f.ring.visible = f.beam.visible = true;
        f.ring.position.set(site.x, base + 0.16, site.z);
        f.ring.scale.setScalar(plan.radius + 0.6 + ease * 14);
        const top = Math.max(SEA_LEVEL + 3, base + plan.height + 10), w = 0.25 + (plan.radius * 0.5) * (1 - ease);
        f.beam.scale.set(w, top - base - plan.height, w);
        f.beam.position.set(site.x, (top + base + plan.height) / 2, site.z);
      }
    }
    this.tmp.scale.set(1, 1, 1);
    this.precincts.count = rings;
    this.precincts.instanceMatrix.needsUpdate = true;
    if (this.precincts.instanceColor) this.precincts.instanceColor.needsUpdate = true;

    // the structure picked in the Plans panel
    this.beacon.visible = false;
    const marked = this.peeked ?? this.highlighted;
    if (marked !== null) {
      for (const site of src.sites()) {
        if (site.id !== marked) continue;
        const plan = planOf(site);
        const pulse = 1 + 0.04 * Math.sin(t * 5);
        this.beacon.visible = true;
        this.beacon.position.set(site.x, siteBase(site), site.z);
        const ring = this.beacon.getObjectByName('ring')!, beam = this.beacon.getObjectByName('beam')!;
        ring.position.y = 0.06;
        ring.scale.setScalar((plan.radius + 0.5) * pulse);
        const top = Math.max(SEA_LEVEL + 3 - siteBase(site), plan.height + 10); // above the beacon's own base
        beam.scale.set(1, top - plan.height - 0.3, 1);
        beam.position.y = (top + plan.height + 0.3) / 2;
      }
    }

    // planned structures: what is still to be built shows as a ghost, the next piece brighter
    const ghosts = perShape(() => 0);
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
    for (const shape of SHAPES) {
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
