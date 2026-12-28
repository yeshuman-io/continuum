/** three.js view of the world: the land, the sea and everything living in them. Builds each being's body from its genome. */
import { kinTint } from './look/kin';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  groundAt, MAX_FOOD, MAX_PIECES, MAX_PLAN_PIECES, MAX_SITES, PLAN_HEIGHT, SEA_LEVEL, expandRecipe, planOf, plannedInWorld, siteBase, bloomsAt, climate, ventsAt,
  lampOf, MADE_MAX_PIECES, madeBody, poseMade, type MadePose,
  vividness, type PieceShape, type PlaceKind, beatOf, lastSang, songOf, waveHeading, WAVE_SPEED, type Song, phenotypeAt, GRAVITY, MAX_BANK,
} from '@sim';
import { airborne } from './airborne';
import { BodyBatch, buildBody, scratchObject, setBodyTime, type Body } from './bodies';
import { LEAST_CELLS, MID_CELLS } from './creature/flesh';
import { MORSEL, morselMaterial } from './creature/morsel';
import { Wardrobe } from './creature/wardrobe';
import { RaftView, type RaftEnd } from './rafts';
import { stoneMaterial } from './look/stone';
import { Cover } from './look/cover';
import { SmallLife } from './look/life';
import { MAX_DETAIL, settleLook, world } from './look/look';
import { Post } from './look/post';
import { buildScenery, HAZE, seaLift, skyAt, type Scenery, type Sky } from './scenery';
import type { BeingView, MindView, SiteView, WorldSource } from './source';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const UNIT = {
  sphere: new THREE.SphereGeometry(0.5, 20, 14),
  cube: new THREE.BoxGeometry(1, 1, 1),
  cone: new THREE.ConeGeometry(0.5, 1, 16),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
};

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
const FLOURISH_SECONDS = 3.2;
const MAX_FLOURISHES = 4;
const MAX_PRECINCTS = 64;
/** Petition places drawn at once (see sim/petition.ts): a soft column of light over each. */
const MAX_PETITION_PLACES = 32;

/** Lines drawn from a selected being: its remembered places and its goal. */
const MAX_RECALL = 6;
/** Courtships drawn at once, and how long each pulse lasts (seconds). */
const MAX_COURTSHIPS = 48;
const COURTSHIP_SECONDS = 2.5;
/** Dusk chorus (see sim/song.ts): bands of light drawn at once, how long each lasts after its beat (ticks), and how long a being's light runs after it speaks (ticks). */
const MAX_BANDS = 512;
const BAND_TICKS = 9;
const SPEAK_TICKS = 80;

/** A soft stripe: bright along its middle, fading to nothing at its edges and ends. For the chorus bands. */
function bandTexture(): THREE.DataTexture {
  const w = 64, h = 16, data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = (i + 0.5) / w * 2 - 1, v = (j + 0.5) / h * 2 - 1;
    const a = Math.pow(Math.max(0, 1 - u * u), 1.5) * Math.exp(-v * v * 4.5);
    data.set([255, 255, 255, Math.round(a * 255)], (j * w + i) * 4);
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** A soft round shadow: dark in the middle, fading to nothing at the rim. */
function shadowTexture(): THREE.DataTexture {
  const w = 32, data = new Uint8Array(w * w * 4);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    const u = (i + 0.5) / w * 2 - 1, v = (j + 0.5) / w * 2 - 1;
    data.set([0, 0, 0, Math.round(Math.pow(Math.max(0, 1 - (u * u + v * v)), 1.6) * 255)], (j * w + i) * 4);
  }
  const tex = new THREE.DataTexture(data, w, w);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
/** At most this many shadows of beings in the air are drawn. */
const MAX_SHADOWS = 256;
/**
 * Bodies further than this from the eye (metres) cast no shadow: the sun's shadow map covers the whole world,
 * so without a limit every one of the 2,000 bodies is drawn a second time for it, wherever the eye looks.
 */
const BODY_SHADOW_RANGE = 70;
/** The same for a body worn in one of the plainer shapes: it looks small, and there are hundreds of them. */
const PLAIN_SHADOW_RANGE = 25;
/** The steepest a body is drawn to climb or dive: so much up for one along (about 35 degrees). */
const STEEPEST = 0.7;
/** A body that would cover fewer pixels than this across is not drawn at all (nor animated). */
const BODY_MIN_PIXELS = 2;
/** Within this many metres of the eye a body is brought up to date every frame; out to FAR_RANGE every other frame; beyond, every fourth. */
const NEAR_EVERY_FRAME = 45;
const FAR_RANGE = 120;
/** Milliseconds of a frame that may go on meeting new beings: the rest wait for the next frame. */
const MEET_MS = 4;

const RECALL_COLOURS: Record<PlaceKind, number> = { plenty: 0x9dffb0, danger: 0xff6a5a, home: 0x9ad0ff, work: 0xd9c7ff, beacon: 0xffffff };

/** Light in a column has no walls: this thins a glowing tube out to nothing toward the sides of its outline, whichever way it is seen from. */
function softSided<M extends THREE.Material>(mat: M): M {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFacing;').replace('#include <project_vertex>', `#include <project_vertex>
      vec3 outward = vec3( normal.x, 0.0, normal.z );
      #ifdef USE_INSTANCING
        outward = mat3( instanceMatrix ) * outward;
      #endif
      outward = normalize( normalMatrix * outward );
      // across the column only: looking up or down it must not dim it
      vec3 axis = normalize( normalMatrix * vec3( 0.0, 1.0, 0.0 ) ), toEye = normalize( -mvPosition.xyz );
      toEye = normalize( toEye - axis * dot( toEye, axis ) + 1e-5 );
      vFacing = abs( dot( outward, toEye ) );`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFacing;').replace('#include <opaque_fragment>', 'outgoingLight *= vFacing * vFacing;\n#include <opaque_fragment>');
  };
  return mat;
}

export class DishView {
  readonly renderer: THREE.WebGLRenderer;
  /** What happens to the picture after the world is drawn: air, shade, beams, glow, film. */
  private post: Post;
  private cover: Cover;
  private smallLife: SmallLife;
  /** The glow pass: its strength, radius and threshold are dials (see console/params.ts). */
  readonly bloom: UnrealBloomPass;
  private scenery!: Scenery;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  selected: number | null = null;
  /** The few nearest you, in full detail. */
  /** Called when an Emergent sings a beat of its song, or speaks (quieter). */
  onSing: ((b: BeingView, song: Song, hue: number, size: number, loud: number) => void) | undefined;
  private sang = new Map<number, number>();
  /** When each one last spoke, as sounded. */
  private voiced = new Map<number, number>();
  /** How much daylight there is where the view is, 0..1. */
  get daylight() { return this.sky.day; }
  onSelect: (id: number | null) => void = () => {};

  private bodies = new Map<number, Body>();
  private bodyKeys = new Map<number, string>();
  /** Frames drawn so far: bodies take turns at what need not be done for each on every frame. */
  private frames = 0;
  /** Bonds between beings: sinew, and the light that runs along it (see rafts.ts). */
  private rafts: RaftView;
  /** Each drawn being as a bond sees it: where it is, how big, how full, what colour. */
  private ends = new Map<number, RaftEnd>();
  private foodMesh: THREE.InstancedMesh;
  private foodCapacity = MAX_FOOD + 64;
  private pieceMeshes: Record<PieceShape, THREE.InstancedMesh>;
  /** (the Made are drawn in the same meshes, piece for piece: see drawMade) */
  private pieceCapacity = MAX_PIECES + 128 + 40 * MADE_MAX_PIECES;
  /** The Made (sim/made.ts): where each is drawn (smoothed toward where the world says it is) and how far through its stride. */
  private gait = new Map<number, { x: number; z: number; heading: number; phase: number }>();
  /** Each Made's housed lamp: a glow under its body, blank or holding a core. One draw for all. */
  private madeLamps: THREE.InstancedMesh;
  /** Which Made each drawn instance of a piece mesh belongs to, past the building pieces (for picking). */
  private madeOwners = perShape(() => [] as number[]);
  private madeStart = perShape(() => 0);
  private poses: MadePose[] = [];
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
  /** Petition places (sim/petition.ts): a soft column of light rising from where beings asked the higher system for something, brighter where it granted. One draw for all. */
  private petitionColumns: THREE.InstancedMesh;
  /** The places to light, worked out now and then (they change slowly). */
  private petitionPlaces: { x: number; z: number; base: number; top: number; hue: number; lit: number; seed: number }[] = [];
  private petitionTick = -1;
  private vents: { mouth: THREE.Mesh; plume: THREE.Mesh; light: THREE.PointLight }[] = [];
  private blooms: { patch: THREE.Mesh; veil: THREE.Mesh }[] = [];
  private sky!: Sky;
  private skyTick = -1;
  private sunLamp!: THREE.DirectionalLight;
  private skyLight!: THREE.HemisphereLight;
  private halo: THREE.Mesh;
  /** Calls ringing (offline only, see sim/organs.ts): a brief ring that spreads from the caller, in its lineage's colour. One draw for all. */
  private callRings: THREE.InstancedMesh;
  /** The dusk chorus: a band of light where each singer's beat falls, carried on across the water with its lineage's wave. One draw for all. */
  private chorusBands: THREE.InstancedMesh;
  /** Beings in the air (see sim/flight.ts): a soft shadow on the ground or the water under each. One draw for all. */
  private airShadows: THREE.InstancedMesh;
  /** How each flyer is banked, and the way it was heading, for turning a turn into a bank when the world does not say (live). */
  private banks = new Map<number, { roll: number; yaw: number }>();
  /** Each drawn singer's song, read once from its genome. */
  private songs = new Map<number, Song>();
  /** Who has spoken lately (a 'voice' entry in the chronicle), and when. */
  private speaking = new Map<number, number>();
  private heard = -1;
  /** The selected being's mind made visible: a line to each place it remembers, a mark on each, the goal brightest. */
  private recallLines: THREE.LineSegments;
  /** Courtship (see sim/mate.ts): when a young of two appears, light runs between its two parents through it, and a ring spreads from it. */
  private courtLines: THREE.LineSegments;
  private courtRings: THREE.InstancedMesh;
  private courtships: { a: number; b: number; child: number; at: number; hue: number }[] = [];
  private recallMarks: THREE.Mesh[] = [];
  private beacon: THREE.Group;
  /** The planned structure to highlight, picked in the Plans panel. */
  private highlighted: number | null = null;
  /** The structure under the pointer in the panel: marked the same way, without moving the camera. */
  private peeked: number | null = null;
  private raycaster = new THREE.Raycaster();
  private tmp = scratchObject();
  private clock = new THREE.Clock();
  /** Draw calls and triangles of the last two frames (see drawStats). */
  private cost = [{ calls: 0, triangles: 0 }, { calls: 0, triangles: 0 }];
  /** Every body in the world, drawn together. */
  private batch = new BodyBatch();
  private readonly wardrobe = new Wardrobe(this.batch);
  private drawn = 0;

  constructor(private canvas: HTMLCanvasElement, private source: WorldSource) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // counted over the whole frame (shadows, the scene, the glow passes), and cleared in frame()
    this.renderer.info.autoReset = false;
    // shadows are redrawn every other frame: the land is large and little in it moves fast
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.background = HAZE.clone();
    this.scene.fog = new THREE.Fog(HAZE, 750, 3000);
    this.scene.add(this.batch.mesh);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.2, 9000);
    this.camera.position.set(60, 95, 190);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, SEA_LEVEL * 0.7, 6);
    this.controls.enableDamping = true;
    this.controls.maxDistance = 1600;
    this.controls.maxPolarAngle = 1.52; // stay above the ground

    // sky light from above, warm light bounced off the ground, and a low sun that casts shadows
    this.skyLight = new THREE.HemisphereLight(0xa9c8ff, 0x6b5a48, 1.6);
    this.scene.add(this.skyLight);
    const sun = this.sunLamp = new THREE.DirectionalLight(0xffe2b8, 2.7);
    sun.position.set(-0.55, 0.4, -0.73).multiplyScalar(900);
    sun.castShadow = true;
    const reach = 660;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 50, far: 2200 });
    sun.shadow.mapSize.setScalar(Math.min(4096, this.renderer.capabilities.maxTextureSize));
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.35;
    this.scene.add(sun);

    this.post = new Post(this.renderer);
    this.bloom = this.post.bloom;

    this.buildWorld();

    this.cover = new Cover(this.scene);
    this.smallLife = new SmallLife(this.scene);

    this.foodMesh = new THREE.InstancedMesh(
      MORSEL,
      morselMaterial(),
      this.foodCapacity,
    );
    this.foodMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.foodMesh);
    this.rafts = new RaftView(this.scene);

    // Building pieces: weathered stone, leaning toward the builder's colour (see look/stone.ts).
    this.pieceMeshes = perShape((sh) => new THREE.InstancedMesh(pieceGeometry(sh), stoneMaterial(sh), this.pieceCapacity));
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
    // petition places: an open column, bright at its foot and fading to nothing as it rises
    {
      const column = new THREE.CylinderGeometry(1, 1, 1, 20, 6, true).translate(0, 0.5, 0);
      const pos = column.attributes.position, fade = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) fade.fill((1 - pos.getY(i)) ** 1.6, i * 3, i * 3 + 3);
      column.setAttribute('color', new THREE.BufferAttribute(fade, 3));
      this.petitionColumns = new THREE.InstancedMesh(
        column,
        softSided(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })),
        MAX_PETITION_PLACES,
      );
      this.petitionColumns.count = 0;
      this.petitionColumns.frustumCulled = false;
      this.scene.add(this.petitionColumns);
    }
    // when a structure is finished: a ring sweeps outward across the floor and a beam fades above it
    for (let k = 0; k < MAX_FLOURISHES; k++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 96).rotateX(-Math.PI / 2), mat);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 16, 1, true), softSided(mat.clone()));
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
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false; // instances are spread over the whole world
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color());
      m.count = 0;
      this.scene.add(m);
    }

    this.madeLamps = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 16, 10),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      64,
    );
    this.madeLamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.madeLamps.setColorAt(0, new THREE.Color());
    this.madeLamps.count = 0;
    this.madeLamps.frustumCulled = false;
    this.scene.add(this.madeLamps);

    this.halo = new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.35 }),
    );
    this.halo.visible = false;
    this.scene.add(this.halo);
    this.callRings = new THREE.InstancedMesh(
      new THREE.TorusGeometry(1, 0.05, 4, 40).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      256,
    );
    this.callRings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.callRings.count = 0;

    this.airShadows = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.5 }),
      MAX_SHADOWS,
    );
    this.airShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.airShadows.count = 0;
    this.airShadows.frustumCulled = false;
    this.airShadows.renderOrder = 1;
    this.scene.add(this.airShadows);
    this.callRings.frustumCulled = false;
    this.scene.add(this.callRings);

    this.chorusBands = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: bandTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
      MAX_BANDS,
    );
    this.chorusBands.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chorusBands.count = 0;
    this.chorusBands.frustumCulled = false;
    this.chorusBands.renderOrder = 2;
    this.scene.add(this.chorusBands);

    const court = new THREE.BufferGeometry();
    court.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_COURTSHIPS * 12), 3));
    court.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_COURTSHIPS * 12), 3));
    this.courtLines = new THREE.LineSegments(court, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.courtLines.frustumCulled = false;
    this.scene.add(this.courtLines);
    this.courtRings = new THREE.InstancedMesh(
      new THREE.TorusGeometry(1, 0.035, 4, 32),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      MAX_COURTSHIPS * 3,
    );
    this.courtRings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.courtRings.count = 0;
    this.courtRings.frustumCulled = false;
    this.scene.add(this.courtRings);

    const recall = new THREE.BufferGeometry();
    recall.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_RECALL * 6), 3));
    recall.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_RECALL * 6), 3));
    this.recallLines = new THREE.LineSegments(recall, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthTest: false }));
    this.recallLines.frustumCulled = false;
    this.recallLines.renderOrder = 5;
    this.recallLines.visible = false;
    this.scene.add(this.recallLines);
    for (let i = 0; i < MAX_RECALL; i++) {
      const mark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.7),
        new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.8, depthTest: false }),
      );
      mark.renderOrder = 5;
      mark.visible = false;
      this.recallMarks.push(mark);
      this.scene.add(mark);
    }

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
    this.scenery = buildScenery(this.scene);

  }

  /** One vent: its glowing mouth on the floor, the plume of rich water rising from it, and its light. */
  private addVent() {
    const mouth = new THREE.Mesh(
      new THREE.CircleGeometry(4, 48),
      new THREE.MeshBasicMaterial({ color: 0xff8a3d, transparent: true, opacity: 0.25, depthWrite: false }),
    );
    mouth.rotation.x = -Math.PI / 2;
    // the plume: a column that widens as it rises and fades toward the surface
    const geo = new THREE.CylinderGeometry(1, 0.28, 1, 40, 8, true).translate(0, 0.5, 0);
    const fade = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < geo.attributes.position.count; i++) {
      const k = (1 - geo.attributes.position.getY(i)) ** 1.6;
      fade.set([k, k, k], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(fade, 3));
    const plume = new THREE.Mesh(geo, softSided(new THREE.MeshBasicMaterial({
      color: 0xff9a4d, vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    })));
    const light = new THREE.PointLight(0xff8a3d, 30, 18, 2);
    this.scene.add(mouth, plume, light);
    this.vents.push({ mouth, plume, light });
  }

  /**
   * One bloom or shower. At sea: a soft green stain just under the surface. On land: a veil
   * of rain over the ground it falls on.
   */
  private addBloom() {
    // the stain is strongest at its heart and thins to nothing at its edge
    const disc = new THREE.CircleGeometry(1, 48, 0, Math.PI * 2);
    const thin = new Float32Array(disc.attributes.position.count * 3);
    for (let i = 0; i < disc.attributes.position.count; i++) {
      const k = (1 - Math.min(1, Math.hypot(disc.attributes.position.getX(i), disc.attributes.position.getY(i)))) ** 0.7;
      thin.set([k, k, k], i * 3);
    }
    disc.setAttribute('color', new THREE.BufferAttribute(thin, 3));
    const patch = new THREE.Mesh(
      disc,
      new THREE.MeshBasicMaterial({ color: 0x7dffa0, vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
    );
    patch.rotation.x = -Math.PI / 2;
    // the veil: brightest where it meets the patch, fading away from it
    const geo = new THREE.CylinderGeometry(1, 1, 1, 40, 6, true).translate(0, 0.5, 0);
    const fade = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < geo.attributes.position.count; i++) {
      const k = (1 - geo.attributes.position.getY(i)) ** 1.4;
      fade.set([k, k, k], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(fade, 3));
    const veil = new THREE.Mesh(geo, softSided(new THREE.MeshBasicMaterial({
      color: 0x7dffa0, vertexColors: true, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false,
    })));
    this.scene.add(patch, veil);
    this.blooms.push({ patch, veil });
  }

  /** How many pixels are drawn for each one on the page, at most: lower is faster and softer. */
  get pixelRatio() {
    return this.maxPixelRatio;
  }
  set pixelRatio(r: number) {
    this.maxPixelRatio = r;
    this.renderer.setPixelRatio(r);
    this.resize();
  }
  private maxPixelRatio = Math.min(devicePixelRatio, 2);
  /** Draw fewer pixels while frames come slowly, and more again once they come quickly (never more than pixelRatio). */
  autoResolution = true;
  /** How much of the look the graphics card is keeping up with: see NEEDS in look/look.ts. */
  detail = MAX_DETAIL;
  private gaveUp = 0;
  private slowFor = 0;
  private quickFor = 0;
  private frameMs = 16;
  /** The pixels drawn now for each one on the page (below pixelRatio while frames are slow). */
  get drawnPixelRatio() {
    return this.renderer.getPixelRatio();
  }

  private adaptResolution(dt: number) {
    if (dt <= 0) return;
    this.frameMs += (dt * 1000 - this.frameMs) * 0.05;
    const now = this.renderer.getPixelRatio();
    if (!this.autoResolution) {
      this.detail = MAX_DETAIL;
      if (now !== this.maxPixelRatio) { this.renderer.setPixelRatio(this.maxPixelRatio); this.resize(); }
      return;
    }
    // under 50 frames a second for a second: a quarter fewer pixels each way; over 70 (or the screen's own rate) for three seconds: back up
    this.slowFor = this.frameMs > 20 ? this.slowFor + dt : 0;
    this.quickFor = this.frameMs < 14.5 ? this.quickFor + dt : 0;
    let next = now;
    // at the lowest resolution and still slow: give up the dearest parts of the look, one step at a time
    if (this.slowFor > 2 && now <= 1 && this.detail > 0) { this.detail--; this.slowFor = this.quickFor = 0; this.gaveUp++; }
    // and take them back once there has been room for a good while (longer each time that turned out to be too soon)
    else if (this.quickFor > 10 * this.gaveUp && this.detail < MAX_DETAIL) { this.detail++; this.slowFor = this.quickFor = 0; }
    if (this.slowFor > 1 && now > 1) next = Math.max(1, now - 0.25);
    else if (this.quickFor > 3 && now < this.maxPixelRatio) next = Math.min(this.maxPixelRatio, now + 0.25);
    if (next !== now) {
      this.slowFor = this.quickFor = 0;
      this.renderer.setPixelRatio(next);
      this.resize();
    }
  }

  /** Whether the sun casts shadows. */
  get shadows() {
    return this.sunLamp.castShadow;
  }
  set shadows(on: boolean) {
    this.sunLamp.castShadow = on;
  }

  /** What the last frame cost to draw, and what is held on the graphics card. */
  drawStats() {
    const { memory } = this.renderer.info;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    // shadows are drawn every other frame: count the dearer of the last two, so the figure holds still
    const [a, b] = this.cost;
    return { calls: Math.max(a.calls, b.calls), triangles: Math.max(a.triangles, b.triangles), geometries: memory.geometries, textures: memory.textures, bodies: this.bodies.size, bonds: this.rafts.drawn, width: size.x, height: size.y,
      // (without it, a batch is drawn one body at a time and each counts as a call)
      multiDraw: this.renderer.extensions.has('WEBGL_multi_draw') };
  }

  /** The ring of light that leaves a structure as it is finished goes on across the sea. */
  private crossTheSea(dt: number) {
    const w = world.wave.value;
    if (w.w <= 0) return;
    w.z += dt * 34;
    w.w = 1.2 * (1 - THREE.MathUtils.smoothstep(w.z, 180, 460));
  }

  private resize() {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    const drawn = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.setSize(drawn.x, drawn.y);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private thinking = new Set<number>();
  private ringColor = new THREE.Color();

  /**
   * The Made: each drawn as its plan's pieces, in the same meshes and materials as the structures
   * (so they look like their makers' architecture), its legs swinging in a simple stride as it walks,
   * and its lamp glowing under its body. Where it stands is smoothed toward where the world says.
   */
  private drawMade(src: WorldSource, counts: Record<PieceShape, number>, color: THREE.Color, t: number, dt: number) {
    for (const shape of SHAPES) { this.madeStart[shape] = counts[shape]; this.madeOwners[shape].length = 0; }
    const seen = new Set<number>();
    let lamps = 0;
    const k = 1 - Math.exp(-dt * 5);
    for (const m of src.made()) {
      seen.add(m.id);
      const body = madeBody(m.recipe);
      let g = this.gait.get(m.id);
      if (!g) this.gait.set(m.id, (g = { x: m.x, z: m.z, heading: m.heading, phase: 0 }));
      const ox = g.x, oz = g.z;
      g.x += (m.x - g.x) * k;
      g.z += (m.z - g.z) * k;
      if (Math.hypot(m.x - g.x, m.z - g.z) > 8) { g.x = m.x; g.z = m.z; }
      g.heading += ((((m.heading - g.heading) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI) * k;
      // a stride is about as long as its legs; standing, its legs settle together
      const moved = Math.hypot(g.x - ox, g.z - oz);
      if (moved > 1e-4) g.phase += (moved / Math.max(0.6, body.hip * 1.3)) * Math.PI * 2;
      else g.phase += ((Math.round(g.phase / Math.PI) * Math.PI) - g.phase) * Math.min(1, dt * 3);
      const at = { x: g.x, y: groundAt(g.x, g.z), z: g.z, heading: g.heading, recipe: m.recipe };
      const worn = 1 - 0.35 * m.wear;
      for (const p of poseMade(at, g.phase, this.poses)) {
        const i = counts[p.shape];
        if (i >= this.pieceCapacity) continue;
        this.tmp.position.set(p.x, p.y, p.z);
        this.tmp.quaternion.set(p.qx, p.qy, p.qz, p.qw);
        this.tmp.scale.set(p.sx, p.sy, p.sz);
        this.tmp.updateMatrix();
        const mesh = this.pieceMeshes[p.shape];
        mesh.setMatrixAt(i, this.tmp.matrix);
        // masonry in its makers' colour, the legs a shade darker, greyer as it wears
        mesh.setColorAt(i, color.setHSL(kinTint(m.hue), 0.3 * worn, (p.leg >= 0 ? 0.36 : 0.46) * worn + 0.06));
        this.madeOwners[p.shape].push(m.id);
        counts[p.shape] = i + 1;
      }
      if (lamps < 64) {
        const [lx, ly, lz] = lampOf(at);
        const core = m.lamp.startsWith('core');
        const r = 0.16 + 0.05 * Math.min(1, body.radius / 2);
        this.tmp.position.set(lx, ly, lz);
        this.tmp.quaternion.identity();
        this.tmp.scale.setScalar(r);
        this.tmp.updateMatrix();
        this.madeLamps.setMatrixAt(lamps, this.tmp.matrix);
        // a blank lamp burns a steady warm white; a lamp with a core pulses in its people's colour; a warden's sweeps brighter
        const beat = core ? 1.4 + 0.7 * Math.sin(t * 2.4 + m.id) : m.kind === 'warden' ? 1.5 + 0.6 * Math.max(0, Math.sin(t * 1.3 + m.id)) : 1.5;
        if (core) color.setHSL(kinTint(m.hue), 0.9, 0.62).multiplyScalar(beat);
        else color.setRGB(1, 0.84, 0.6).multiplyScalar(beat * (m.energy > 0 ? 1 : 0.25));
        this.madeLamps.setColorAt(lamps++, color);
      }
    }
    for (const id of [...this.gait.keys()]) if (!seen.has(id)) this.gait.delete(id);
    this.madeLamps.count = lamps;
    this.madeLamps.instanceMatrix.needsUpdate = true;
    if (this.madeLamps.instanceColor) this.madeLamps.instanceColor.needsUpdate = true;
  }

  /** Calls ringing now: each a ring spreading from where it was made over the call's short life, fading as it goes. */
  private drawCalls(src: WorldSource, tick: number) {
    let n = 0;
    for (const c of src.calls?.() ?? []) {
      if (n >= 256) break;
      const life = Math.min(1, Math.max(0, (tick - c.made) / Math.max(1, c.until - c.made)));
      const r = 0.6 + life * Math.min(c.range, 14);
      this.tmp.position.set(c.x, c.y, c.z);
      this.tmp.quaternion.identity();
      this.tmp.scale.set(r, r, r);
      this.tmp.updateMatrix();
      this.callRings.setMatrixAt(n, this.tmp.matrix);
      // (an alarm is whiter and harsher than a call of plenty; with additive blending, darker is fainter)
      this.ringColor.setHSL(kinTint(c.hue), c.kind === 'alarm' ? 0.3 : 0.85, c.kind === 'alarm' ? 0.75 : 0.6).multiplyScalar((1 - life) * 1.6);
      this.callRings.setColorAt(n, this.ringColor);
      n++;
    }
    this.callRings.count = n;
    this.callRings.instanceMatrix.needsUpdate = true;
    if (this.callRings.instanceColor) this.callRings.instanceColor.needsUpdate = true;
  }

  /**
   * One band of the dusk chorus: a soft stripe across the lineage's wave, on the water above the singer (or the ground under it),
   * carried on with the wave front and fading as it goes. Many singers of one song on one front make a long travelling line.
   */
  private chorusBand(n: number, x: number, z: number, song: Song, since: number) {
    const a = waveHeading(song), dx = Math.cos(a), dz = Math.sin(a);
    const life = since / BAND_TICKS, run = since * WAVE_SPEED * 0.6;
    const px = x + dx * run, pz = z + dz * run;
    this.tmp.position.set(px, Math.max(SEA_LEVEL + 0.08, groundAt(px, pz) + 0.25), pz);
    this.tmp.rotation.set(0, -(a + Math.PI / 2), 0);
    this.tmp.scale.set(8 + 6 * life, 1, 1.6 + 1.2 * life);
    this.tmp.updateMatrix();
    this.chorusBands.setMatrixAt(n, this.tmp.matrix);
    const fade = (1 - life) * (1 - life);
    this.chorusBands.setColorAt(n, this.ringColor.setHSL(this.bandHue(song), 0.8, 0.62).multiplyScalar(fade * 2.2));
  }

  /** The colour of a song's light: its phrase picks it, so two lineages of one colour but different songs light the dusk differently. */
  private bandHue(song: Song) {
    return (song.phrase[1] * 0.7 + song.phrase[2] * 0.3) % 1;
  }

  /** Courtships under way: a pulse of light from each parent to the young between them, a ring round each parent and one spreading from the young (turned to face the eye), fading together. */
  private drawCourtships(t: number) {
    this.courtships = this.courtships.filter((c) => t - c.at < COURTSHIP_SECONDS && this.bodies.has(c.child));
    const pos = this.courtLines.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.courtLines.geometry.attributes.color as THREE.BufferAttribute;
    let n = 0, rings = 0;
    for (const c of this.courtships) {
      const young = this.bodies.get(c.child)!.group.position;
      const life = (t - c.at) / COURTSHIP_SECONDS;
      // a quick double beat, then it fades
      const beat = (1 - life) * (0.55 + 0.45 * Math.cos(life * Math.PI * 6));
      // the thread of light between them bright, the rings faint, so the bodies still show through
      this.ringColor.setHSL(kinTint(c.hue), 0.9, 0.72).multiplyScalar(beat * 1.8);
      const lr = this.ringColor.r, lg = this.ringColor.g, lb = this.ringColor.b;
      this.ringColor.multiplyScalar(0.45);
      let v = n * 4;
      const ring = (at: THREE.Vector3, r: number) => {
        this.tmp.position.copy(at);
        this.tmp.quaternion.copy(this.camera.quaternion);
        this.tmp.scale.set(r, r, r);
        this.tmp.updateMatrix();
        this.courtRings.setMatrixAt(rings, this.tmp.matrix);
        this.courtRings.setColorAt(rings++, this.ringColor);
      };
      for (const parent of [c.a, c.b]) {
        const body = this.bodies.get(parent);
        const p = body?.group.position ?? young;
        pos.setXYZ(v, p.x, p.y, p.z); col.setXYZ(v++, lr, lg, lb);
        pos.setXYZ(v, young.x, young.y, young.z); col.setXYZ(v++, lr, lg, lb);
        if (body) ring(p, 1.1 + 0.15 * Math.sin(life * Math.PI * 6));
      }
      ring(young, 0.5 + life * 2.5);
      n++;
    }
    this.courtLines.geometry.setDrawRange(0, n * 4);
    pos.needsUpdate = col.needsUpdate = true;
    this.courtRings.count = rings;
    this.courtRings.instanceMatrix.needsUpdate = true;
    if (this.courtRings.instanceColor) this.courtRings.instanceColor.needsUpdate = true;
  }

  private removeBody(id: number) {
    this.sang.delete(id);
    this.voiced.delete(id);
    const b = this.bodies.get(id);
    if (!b) return;
    this.scene.remove(b.group);
    b.dispose();
    this.bodies.delete(id);
    this.bodyKeys.delete(id);
    this.ends.delete(id);
    this.songs.delete(id);
    this.banks.delete(id);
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
    // (a body in full detail is hidden in the batch, which is what is searched: show it for the search)
    const hidden = [...this.batch.beingOf.keys()].filter((i) => this.wardrobe.has(this.batch.beingOf.get(i)!) && !this.batch.mesh.getVisibleAt(i));
    for (const i of hidden) this.batch.mesh.setVisibleAt(i, true);
    const hits = this.raycaster.intersectObject(this.batch.mesh, false);
    for (const i of hidden) this.batch.mesh.setVisibleAt(i, false);
    let id: number | null = null;
    const hit = hits[0]?.batchId;
    if (hit !== undefined) id = this.batch.beingOf.get(hit) ?? null;
    // a Made, if one is nearer than any body: its pieces are drawn after the building pieces in the same meshes
    if (this.gait.size) {
      for (const shape of SHAPES) {
        const mesh = this.pieceMeshes[shape];
        for (const h of this.raycaster.intersectObject(mesh, false)) {
          const k = (h.instanceId ?? -1) - this.madeStart[shape];
          if (k < 0 || k >= this.madeOwners[shape].length) continue;
          if (hits[0] && hits[0].distance < h.distance) break;
          hits.unshift(h);
          id = this.madeOwners[shape][k];
          break;
        }
      }
    }
    this.selected = id;
    this.onSelect(id);
  }

  /** How long handing the last frame to the graphics card took, ms: long when the card can't keep up. */
  drawMs = 0;
  /** Megabytes of bodies' shapes on the graphics card and how many shapes, how many bodies are in middling and in full detail, and how many still wait for a shape. */
  bodyStats() {
    return { mb: this.batch.bytes / 1e6, shapes: this.batch.count, fine: this.wardrobe.mid, near: this.wardrobe.near, waiting: this.wardrobe.waiting };
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    const t = this.clock.elapsedTime;
    const src = this.source;
    const k = 1 - Math.exp(-dt * 10);
    this.adaptResolution(dt);
    settleLook(this.detail, dt);

    // the sky: the world's tick sets the hour and the season; the view's latitude sets how the season falls
    const tick = src.tick();
    this.skyTick = Math.abs(tick - this.skyTick) > 40 ? tick : this.skyTick + (tick - this.skyTick) * Math.min(1, dt * 4);
    const sky = this.sky = skyAt(this.skyTick, this.controls.target.z, this.sky);
    this.sunLamp.position.copy(sky.light).multiplyScalar(900).add(this.sunLamp.target.position);
    this.sunLamp.color.copy(sky.lamp);
    this.sunLamp.intensity = sky.lampStrength;
    this.skyLight.intensity = sky.ambient;
    this.skyLight.color.setRGB(0.3 + 0.36 * sky.day + 0.3 * sky.warm * sky.day, 0.4 + 0.38 * sky.day, 0.75 + 0.25 * sky.day);
    (this.scene.background as THREE.Color).copy(sky.haze);
    (this.scene.fog as THREE.Fog).color.copy(sky.haze);

    // vents: a living one glows and sends up a plume; a dormant one is a dark scar on the floor
    const vents = ventsAt(tick, src.ventPhase());
    while (this.vents.length < vents.length) this.addVent();
    this.vents.forEach((mesh, i) => {
      const v = vents[i];
      mesh.mouth.visible = mesh.plume.visible = mesh.light.visible = !!v;
      if (!v) return;
      const floor = groundAt(v.x, v.z);
      const alive = v.vigour > 0;
      const hue = v.lake ? 0x4fe0c0 : 0xff8a3d;
      (mesh.mouth.material as THREE.MeshBasicMaterial).color.setHex(alive ? hue : 0x1c1a1f);
      (mesh.mouth.material as THREE.MeshBasicMaterial).opacity = alive ? 0.12 + 0.2 * v.vigour : 0.4;
      mesh.mouth.position.set(v.x, floor + 0.05, v.z);
      mesh.plume.visible = alive;
      mesh.plume.position.set(v.x, floor, v.z);
      const reach = climate.ventCycle ? climate.plumeRadius * 0.55 : 5;
      mesh.plume.scale.set(reach, Math.max(1, SEA_LEVEL - floor - 0.3), reach);
      (mesh.plume.material as THREE.MeshBasicMaterial).color.setHex(hue);
      (mesh.plume.material as THREE.MeshBasicMaterial).opacity = (0.1 + 0.035 * Math.sin(t * 0.9 + i)) * v.vigour * (climate.ventCycle ? 1 : 0.5);
      mesh.light.color.setHex(hue);
      mesh.light.position.set(v.x, floor + 1.5, v.z);
      mesh.light.intensity = (25 + 8 * Math.sin(t * 1.3 + i)) * v.vigour;
    });

    // blooms and showers: a green stain on the water, a veil of rain on the land
    const blooms = bloomsAt(tick, src.ventPhase());
    while (this.blooms.length < blooms.length) this.addBloom();
    this.blooms.forEach((mesh, i) => {
      const bl = blooms[i];
      mesh.patch.visible = mesh.veil.visible = !!bl && bl.vigour > 0;
      if (!bl || bl.vigour <= 0) return;
      const r = climate.bloomRadius, ground = groundAt(bl.x, bl.z);
      const breath = 1 + 0.04 * Math.sin(t * 0.7 + i * 1.9);
      const hue = bl.land ? 0x9fd4ff : 0x7dffa0;
      const patchMat = mesh.patch.material as THREE.MeshBasicMaterial, veilMat = mesh.veil.material as THREE.MeshBasicMaterial;
      patchMat.color.setHex(hue);
      veilMat.color.setHex(hue);
      mesh.patch.scale.set(r * 1.15 * breath, r * 1.15 * breath, 1);
      if (bl.land) {
        // rain: a veil that is densest at the ground and thins away upward, and wet ground that shines a little
        mesh.patch.position.set(bl.x, ground + 2.5, bl.z);
        patchMat.opacity = 0.12 * bl.vigour;
        mesh.veil.position.set(bl.x, ground - 2, bl.z);
        mesh.veil.scale.set(r, 30, r);
        veilMat.opacity = (0.06 + 0.015 * Math.sin(t * 2.3 + i)) * bl.vigour;
      } else {
        // a bloom: a soft green stain just under the surface, no more
        mesh.veil.visible = false;
        mesh.patch.position.set(bl.x, SEA_LEVEL - 0.12, bl.z);
        patchMat.opacity = (0.55 + 0.08 * Math.sin(t * 0.9 + i)) * bl.vigour;
      }
    });

    // who has spoken lately: their words are in the chronicle (see sim/voices.ts)
    const said = src.chronicle();
    const latest = said.length ? said[said.length - 1].tick : -1;
    if (latest !== this.heard) {
      this.heard = latest;
      this.speaking.clear();
      for (let i = said.length - 1; i >= 0 && said[i].tick > tick - SPEAK_TICKS * 4; i--) if (said[i].kind === 'voice' && !this.speaking.has(said[i].beingId)) this.speaking.set(said[i].beingId, said[i].tick);
    }
    let bands = 0;

    // beings
    setBodyTime(t);
    this.frames++;
    const seen = new Set<number>();
    const target = new THREE.Vector3();
    const look = scratchObject();
    let shadows = 0;
    // how many pixels a metre covers at one metre from the eye (for culling bodies too small to see)
    const eye = this.camera.position;
    const pxPerMetre = this.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    this.wardrobe.look(this.camera);
    const meetUntil = performance.now() + MEET_MS;
    for (const b of src.beings()) {
      seen.add(b.id);
      let body = this.bodies.get(b.id);
      // a being that grafted has a new body (see sim/shape.ts): now and then, look
      if (body && (this.frames + b.id) % 30 === 0 && src.lineage(b.id)?.genome !== body.genome) {
        this.removeBody(b.id);
        body = undefined;
      }
      if (!body) {
        const lin = src.lineage(b.id);
        if (!lin || performance.now() > meetUntil) continue;
        body = buildBody(lin.genome, b.id, lin.born, b.age, this.batch);
        body.group.position.set(b.x, b.y, b.z);
        this.bodies.set(b.id, body);
        this.ends.set(b.id, { at: body.group.position, size: 1, fullness: 1, hue: lin.genome.hue });
        this.scene.add(body.group);
        // a young of two, just born: its parents court (see sim/mate.ts)
        const other = lin.genome.birth?.of;
        if (other && tick - lin.born < 30 && this.courtships.length < MAX_COURTSHIPS) this.courtships.push({ a: lin.parentId, b: other, child: b.id, at: t, hue: lin.genome.hue });
      }
      const g = body.group;
      target.set(b.x, b.y, b.z);
      g.position.lerp(target, k);
      // far and small: not drawn, cast no shadow, and not animated this frame
      const far2 = g.position.distanceToSquared(eye);
      const across = body.reach * g.scale.x * pxPerMetre;
      if (across * across < BODY_MIN_PIXELS * BODY_MIN_PIXELS * far2 * 0.25 && b.id !== this.selected) {
        body.setVisible(false);
        const end = this.ends.get(b.id)!;
        end.size = g.scale.x;
        end.fullness = b.energy / body.capacity;
        continue;
      }
      body.setVisible(true);
      this.wardrobe.see(b.id, body, far2);
      const shaded = body.cells >= MID_CELLS ? BODY_SHADOW_RANGE : PLAIN_SHADOW_RANGE;
      body.shadow(far2 < shaded * shaded && body.cells > LEAST_CELLS);
      // far off, a body is brought up to date only every few frames, each on its own turn (a step there is too small to see)
      const every = far2 < NEAR_EVERY_FRAME * NEAR_EVERY_FRAME || b.id === this.selected ? 1 : far2 < FAR_RANGE * FAR_RANGE ? 2 : 4;
      if (every > 1 && (this.frames + b.id) % every !== 0) {
        const end = this.ends.get(b.id)!;
        end.size = g.scale.x;
        end.fullness = b.energy / body.capacity;
        continue;
      }
      const kk = every > 1 ? 1 - (1 - k) ** every : k;
      const speed = Math.hypot(b.vx, b.vy, b.vz);
      // in the air (see sim/flight.ts): what it is doing there, and how it banks into a turn
      let air: ReturnType<typeof airborne>;
      if (b.y > SEA_LEVEL) {
        const lin = src.lineage(b.id);
        if (lin) air = airborne(src, b, phenotypeAt(lin.genome, b.age));
      }
      let roll = 0;
      if (air && air.state !== 'drift') {
        const yaw = Math.atan2(b.vx, b.vz), was = this.banks.get(b.id);
        // (the world says how it banks offline; live, a turn is read as a bank: tighter and faster is steeper)
        let want = air.roll;
        if (!src.flight && was && dt > 0) {
          const turn = Math.atan2(Math.sin(yaw - was.yaw), Math.cos(yaw - was.yaw)) / (dt * every);
          want = Math.max(-MAX_BANK, Math.min(MAX_BANK, -Math.atan((Math.hypot(b.vx, b.vz) * turn) / GRAVITY)));
        }
        // drawn gentler than the sim banks: a small body steeply rolled reads as tumbling, not turning
        want = Math.max(-0.7, Math.min(0.7, want * 0.6));
        roll = (was?.roll ?? 0) + (want - (was?.roll ?? 0)) * kk * 0.5;
        this.banks.set(b.id, { roll, yaw });
      } else this.banks.delete(b.id);
      if (speed > 0.05) {
        look.position.copy(g.position);
        // it noses up or down as it climbs or sinks, but no steeper than an animal would: one that goes straight up or down keeps the way it faced
        let ax = b.vx, az = b.vz, flat = Math.hypot(ax, az);
        if (flat < 0.3 * speed) {
          const q = g.quaternion, fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), f = Math.hypot(fx, fz);
          if (f > 0.01) { ax = (fx / f) * speed; az = (fz / f) * speed; flat = speed; }
        }
        const climb = Math.max(-STEEPEST * flat, Math.min(STEEPEST * flat, b.vy));
        look.lookAt(g.position.x + ax, g.position.y + climb, g.position.z + az);
        if (roll) look.rotateZ(roll);
        g.quaternion.slerp(look.quaternion, kk * 0.6);
      }
      // a soft shadow on the ground or the water under anything in the air, spreading the higher it is
      if (air && shadows < MAX_SHADOWS) {
        const floor = Math.max(SEA_LEVEL, groundAt(b.x, b.z)), up = b.y - floor;
        const size = (1.4 + up * 0.05) * Math.max(0.6, g.scale.x) * 2.2;
        this.tmp.position.set(g.position.x, floor + 0.06, g.position.z);
        this.tmp.quaternion.identity();
        this.tmp.scale.set(size, 1, size);
        this.tmp.updateMatrix();
        this.airShadows.setMatrixAt(shadows, this.tmp.matrix);
        shadows++;
      }
      // a lobe shines while its being has a question open to an outside mind, or has just chosen where to go
      let think = 0;
      if (body.minded) {
        const q = src.thought(b.id);
        if (q && !q.answered) think = 1;
        else if ((this.frames + b.id) % 8 === 0 || this.thinking.has(b.id)) {
          const goal = src.mind(b.id)?.goal;
          think = goal && tick - goal.since < 40 ? 0.6 : 0;
          if (think) this.thinking.add(b.id); else this.thinking.delete(b.id);
        }
      }
      // the dusk chorus: a singer flashes on its beat, and a band of light leaves it with its lineage's wave
      let sing = 0;
      if (body.singer && b.energy > 0.3 * body.capacity) {
        let song = this.songs.get(b.id);
        if (!song) { const lin = src.lineage(b.id); if (lin) this.songs.set(b.id, song = songOf(lin.genome)); }
        const frac = song && lastSang(b.id, b.x, b.z, song, this.skyTick);
        if (song && frac !== undefined) {
          const since = frac * beatOf(song);
          sing = since < 3 ? 1 - since / 3 : 0;
          // a new beat: the time since the last one has started again
          if (since < 4 && since < (this.sang.get(b.id) ?? Infinity)) this.onSing?.(b, song, src.lineage(b.id)?.genome.hue ?? 0, g.scale.x, 1);
          this.sang.set(b.id, since);
          if (since < BAND_TICKS && bands < MAX_BANDS) this.chorusBand(bands++, b.x, b.z, song, since);
        }
      }
      const spoke = this.speaking.get(b.id);
      const speak = spoke !== undefined && tick - spoke < SPEAK_TICKS ? 1 - Math.max(0, tick - spoke - SPEAK_TICKS * 0.7) / (SPEAK_TICKS * 0.3) : 0;
      if (spoke !== undefined && this.voiced.get(b.id) !== spoke) {
        this.voiced.set(b.id, spoke);
        const lin = src.lineage(b.id);
        if (lin && tick - spoke < 30) this.onSing?.(b, songOf(lin.genome), lin.genome.hue, g.scale.x, 0.7);
      }
      body.show(b, speed, sky.day, this.frames, {
        held: src.held?.(b.id) !== undefined, think, speak, sing,
        flap: air?.state === 'fly' || air?.state === 'stall' ? 1 : 0, glide: air?.state === 'glide' || air?.state === 'climb' ? 1 : 0,
      });
      const end = this.ends.get(b.id)!;
      end.size = g.scale.x;
      end.fullness = b.energy / body.capacity;
    }
    for (const id of [...this.bodies.keys()]) if (!seen.has(id)) this.removeBody(id);
    this.wardrobe.update(this.selected);
    this.batch.commit();
    this.chorusBands.count = bands;
    this.airShadows.count = shadows;
    this.airShadows.instanceMatrix.needsUpdate = true;
    this.chorusBands.instanceMatrix.needsUpdate = true;
    if (this.chorusBands.instanceColor) this.chorusBands.instanceColor.needsUpdate = true;
    this.drawCalls(src, tick);
    this.drawCourtships(t);
    // bonds: sinew between the cores of bonded cells, and light running along it where energy flows
    this.rafts.update(src.bonds(), (id) => this.ends.get(id), t, sky.day);

    // selection halo
    const sel = this.selected !== null ? this.bodies.get(this.selected) : undefined;
    const selMade = this.selected !== null && !sel ? this.gait.get(this.selected) : undefined;
    if (this.selected !== null && !sel && !selMade) {
      this.selected = null;
      this.onSelect(null);
    }
    this.halo.visible = !!sel || !!selMade;
    if (selMade) {
      const m = [...src.made()].find((x) => x.id === this.selected);
      if (m) {
        const b = madeBody(m.recipe);
        this.halo.position.set(selMade.x, groundAt(selMade.x, selMade.z) + b.height / 2, selMade.z);
        this.halo.scale.setScalar(Math.max(b.radius, b.height / 2) + 0.6);
        this.halo.rotation.y += dt;
      }
    }
    if (sel) {
      const box = sel.box(new THREE.Box3());
      const s = box.getSize(new THREE.Vector3()).length() * 0.6 + 0.4;
      this.halo.position.copy(box.getCenter(new THREE.Vector3()));
      this.halo.scale.setScalar(s);
      this.halo.rotation.y += dt;
    }
    this.drawRecall(sel ? this.halo.position : undefined, sel && this.selected !== null ? src.mind(this.selected) : undefined, tick, dt);

    // Which planned structure each piece belongs to, and which structures were just finished.
    const now = performance.now();
    const owner = new Map<number, SiteView>();
    const standing = new Set<number>();
    for (const site of src.sites()) {
      standing.add(site.id);
      for (const id of site.pieceIds) owner.set(id, site);
      if (site.done && !this.finished.has(site.id)) {
        // only celebrate what finishes while we watch, not what was already standing
        const fresh = src.tick() - site.done < 100;
        this.finished.set(site.id, fresh ? now : -1e9);
        if (fresh) world.wave.value.set(site.x, site.z, 0, 1.2);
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
      if (!site) color.setHSL(kinTint(p.hue), 0.16, 0.4 + lift);
      else if (!site.done) color.setHSL(kinTint(site.hue), 0.42, 0.46 + lift);
      else color.setHSL(kinTint(site.hue), 0.42, 0.56 + lift * 0.6);
      mesh.setColorAt(i, color);
      counts[p.shape] = i + 1;
      if (site?.done) {
        const age = (now - (this.finished.get(site.id) ?? -1e9)) / 1000;
        let glow = 0.025 + 0.015 * Math.sin(t * 1.4 - p.y * 0.7 + site.id);
        if (age < FLOURISH_SECONDS) {
          const wave = (age / 1.8) * (planOf(site).height + 2) - 1;
          glow += 1.6 * Math.exp(-(((p.y - siteBase(site) - wave) / 1.3) ** 2)) + 0.5 * (1 - age / FLOURISH_SECONDS);
        }
        const aura = this.auraMeshes[p.shape];
        this.tmp.scale.set(p.sx + 0.08, p.sy + 0.08, p.sz + 0.08);
        this.tmp.updateMatrix();
        aura.setMatrixAt(auras[p.shape], this.tmp.matrix);
        aura.setColorAt(auras[p.shape], color.setHSL(kinTint(site.hue), 0.85, 0.55).multiplyScalar(glow));
        auras[p.shape]++;
      }
    }
    this.drawMade(src, counts, color, t, dt);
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
        this.precincts.setColorAt(rings++, color.setHSL(kinTint(site.hue), 0.8, 0.6).multiplyScalar(lit));
      }
      const age = (now - (this.finished.get(site.id) ?? -1e9)) / 1000;
      if (site.done && age < FLOURISH_SECONDS && playing < MAX_FLOURISHES) {
        const f = this.flourishes[playing++];
        const k = age / FLOURISH_SECONDS, ease = 1 - (1 - k) ** 3;
        f.mat.color.setHSL(kinTint(site.hue), 0.8, 0.65).multiplyScalar(0.9 * (1 - k) ** 1.5);
        (f.beam.material as THREE.MeshBasicMaterial).color.copy(f.mat.color);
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

    this.drawPetitionPlaces(src, t, tick);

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
        color.setHSL(kinTint(site.hue), 0.5, next ? 0.75 + 0.2 * Math.sin(t * 4) : 0.55);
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
    this.renderer.info.reset();
    this.scenery.update(this.renderer, t, sky, this.controls.target.x, this.controls.target.z);
    this.crossTheSea(dt);
    this.post.under = eye.y < SEA_LEVEL + seaLift(eye.x, eye.z, SEA_LEVEL - groundAt(eye.x, eye.z));
    const under = this.post.under;
    world.eye.value.set(eye.x, eye.z);
    world.dry.value = under ? 0.3 : 1;
    this.cover.update(eye.y - Math.max(SEA_LEVEL, groundAt(eye.x, eye.z)), this.camera);
    this.smallLife.update(eye, this.controls.target, under, this.renderer.domElement.height);
    // close to a picked Emergent the lens opens: it stays sharp and what is behind it goes soft
    const near = sel ? sel.group.position.distanceTo(eye) : Infinity;
    this.post.aperture += (THREE.MathUtils.smoothstep(16 - near, 0, 9) - this.post.aperture) * k * 0.4;
    if (sel) this.post.focus = near;
    if (this.drawn++ % 2 === 0) this.renderer.shadowMap.needsUpdate = true;
    const began = performance.now();
    this.post.render(this.scene, this.camera);
    this.drawMs = performance.now() - began;
    const { calls, triangles } = this.renderer.info.render;
    this.cost = [this.cost[1], { calls, triangles }];
  }

  /** Show what the selected being remembers (a line and a mark for each place, fainter as the memory fades) and where it has set out for. */
  /**
   * Petition places (sim/petition.ts): a soft column of light over each structure where beings petitioned,
   * the brighter the more often they asked, and bright in the granted kind's own colour where the higher
   * system answered with a grant.
   */
  private drawPetitionPlaces(src: WorldSource, t: number, tick: number): void {
    if (tick !== this.petitionTick && (this.petitionTick < 0 || Math.abs(tick - this.petitionTick) >= 20)) {
      this.petitionTick = tick;
      const sites = new Map<number, SiteView>();
      for (const site of src.sites()) sites.set(site.id, site);
      const grants = new Map<number, number>();
      for (const g of src.grants()) grants.set(g.id, g.look.hue);
      const places = new Map<string, { x: number; z: number; base: number; top: number; hue: number; lit: number; seed: number }>();
      for (const p of src.petitions()) {
        const site = sites.get(p.siteId);
        const key = site ? `s${site.id}` : `${Math.round(p.x / 4)},${Math.round(p.z / 4)}`;
        let place = places.get(key);
        if (!place) {
          const base = site ? siteBase(site) : groundAt(p.x, p.z);
          const height = site ? planOf(site).height : 2;
          place = { x: site?.x ?? p.x, z: site?.z ?? p.z, base, top: Math.max(SEA_LEVEL + 4, base + height + 14) - base, hue: kinTint(p.hue), lit: 0, seed: p.siteId };
          places.set(key, place);
        }
        place.lit += 0.12 * Math.max(1, p.times);
        const granted = grants.get(p.grantId);
        if (p.status === 'granted' && granted !== undefined) {
          place.hue = granted;
          place.lit += 1;
        }
      }
      this.petitionPlaces = [...places.values()].sort((a, b) => b.lit - a.lit).slice(0, MAX_PETITION_PLACES);
    }
    const color = new THREE.Color();
    let n = 0;
    for (const place of this.petitionPlaces) {
      const glow = Math.min(1.4, 0.22 + place.lit) * (0.85 + 0.15 * Math.sin(t * 0.7 + place.seed));
      this.tmp.position.set(place.x, place.base, place.z);
      this.tmp.quaternion.identity();
      this.tmp.scale.set(1.3 + Math.min(1.2, place.lit * 0.6), place.top, 1.3 + Math.min(1.2, place.lit * 0.6));
      this.tmp.updateMatrix();
      this.petitionColumns.setMatrixAt(n, this.tmp.matrix);
      this.petitionColumns.setColorAt(n++, color.setHSL(place.hue, 0.6, 0.62).multiplyScalar(glow * 0.35));
    }
    this.tmp.scale.set(1, 1, 1);
    this.petitionColumns.count = n;
    this.petitionColumns.instanceMatrix.needsUpdate = true;
    if (this.petitionColumns.instanceColor) this.petitionColumns.instanceColor.needsUpdate = true;
  }

  private drawRecall(from: THREE.Vector3 | undefined, mind: MindView | undefined, tick: number, dt: number) {
    const pos = this.recallLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.recallLines.geometry.getAttribute('color') as THREE.BufferAttribute;
    const c = new THREE.Color();
    let n = 0;
    const add = (x: number, y: number, z: number, colour: number, strength: number, size: number) => {
      if (!from || n >= MAX_RECALL) return;
      c.setHex(colour).multiplyScalar(0.35 + 0.65 * strength);
      pos.setXYZ(n * 2, from.x, from.y, from.z);
      pos.setXYZ(n * 2 + 1, x, y, z);
      col.setXYZ(n * 2, c.r, c.g, c.b);
      col.setXYZ(n * 2 + 1, c.r, c.g, c.b);
      const mark = this.recallMarks[n++];
      mark.visible = true;
      mark.position.set(x, y, z);
      mark.scale.setScalar(size);
      mark.rotation.y += dt * (size > 1 ? 2 : 0.6);
      (mark.material as THREE.MeshBasicMaterial).color.copy(c);
    };
    if (from && mind) {
      const goal = mind.goal && mind.goal.kind !== 'stay' ? mind.goal : undefined;
      for (const p of mind.places) {
        const isGoal = goal !== undefined && Math.hypot(goal.x - p.x, goal.z - p.z) < 1;
        add(p.x, p.y, p.z, RECALL_COLOURS[p.kind], isGoal ? 1 : vividness(p, tick), isGoal ? 1.8 : 1);
      }
    }
    for (let i = n; i < MAX_RECALL; i++) this.recallMarks[i].visible = false;
    this.recallLines.visible = n > 0;
    this.recallLines.geometry.setDrawRange(0, n * 2);
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }
}
