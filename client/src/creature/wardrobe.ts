/**
 * What every Emergent in the world is drawn in. All of them wear grown flesh (flesh.ts); how finely it is built goes by
 * how big the being looks from where you are:
 *
 *  - a few pixels across, some five hundred triangles;
 *  - from afar, a couple of thousand;
 *  - the forty or so that look biggest, about seventeen thousand;
 *  - the few you stand next to, full detail with hair, each as a mesh of its own faded in over the batched one.
 *
 * Shapes are grown in workers, what you look at first. Beings of one plan, stage and skin share one shape. Until its first
 * shape is grown a being is not drawn; from then on it always wears the best one there is.
 */
import * as THREE from 'three';
import { grantKinds, type Genome, type GrantKind } from '@sim';
import type { Body } from '../bodies';
import { look } from '../look/look';
import type { BodyBatch } from './batch';
import { FAR_CELLS, fleshGeometry, LEAST_CELLS, MID_CELLS, NEAR_CELLS } from './flesh';
import type { FromFlesh, ToFlesh } from './fleshWorker';
import { shapeKey } from './skin';

/** The most in full detail at once, how far off an edge can be for it (metres), and how much further one that has it keeps it. */
const MOST_NEAR = 6, NEAR = 16, KEEP = 20;
/** The most points all of those may have between them, the biggest first (a plain animal has about 40,000, a plant in full leaf several times that). */
const NEAR_POINTS = 120_000;
/** The most in middling detail at once, and how big one must look for it (its reach, as a share of the picture's height). */
const MOST_MID = 40, MID_SIZE = 0.09;
/** The most points all of those may have between them: one in full leaf has five times those of a plain animal, and a mat of them once took half the frame. A shape not grown yet is taken to have `POINTS`. */
const MID_POINTS = 230_000, POINTS = 10_000;
/** The most points of the smaller ones that still get more than the least shape. */
const FAR_POINTS = 170_000;
/** Smaller than this it is drawn in the least shape there is. */
const LEAST_SIZE = 0.03;
/** Skins in full detail kept for bodies you may come back to (about 4 MB each). */
const KEPT = 12;
/** Milliseconds of a frame that may go on taking in what the workers have grown. */
const TAKE_MS = 3;
/** Shapes each worker has waiting besides the one it is growing, so that it never stands idle for a frame. */
const AHEAD = 1;

interface Want { key: string; genome: Genome; stage: number; cells: number; urgency: number }

/** Grows shapes in workers, the most wanted first. */
class Grower {
  private readonly workers: { worker: Worker; busy: number }[] = [];
  private readonly growing = new Set<string>();
  private readonly failed = new Set<string>();
  private wants: Want[] = [];
  readonly grown: { key: string; geometry: THREE.BufferGeometry }[] = [];
  private broken = false;

  constructor(private readonly most = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2))) {}

  /** Ask for a shape, this frame: ask again each frame while it is still wanted. */
  want(key: string, genome: Genome, stage: number, cells: number, urgency: number) {
    if (!this.growing.has(key) && !this.failed.has(key)) this.wants.push({ key, genome, stage, cells, urgency });
  }

  /** After everything has been asked for: give the workers their next. */
  send() {
    if (!this.wants.length) return;
    while (!this.broken && this.workers.length < this.most) this.hire();
    if (this.broken) this.byHand();
    else {
      let room = 0;
      for (const w of this.workers) room += 1 + AHEAD - w.busy;
      for (; room > 0; room--) {
        const next = this.best();
        if (!next) break;
        const w = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
        w.busy++;
        this.growing.add(next.key);
        w.worker.postMessage({ key: next.key, genome: next.genome, stage: next.stage, cells: next.cells, kinds: grantKinds.filter((k): k is GrantKind => !!k) } satisfies ToFlesh);
      }
    }
    this.wants = [];
  }

  private best(): Want | undefined {
    let best: Want | undefined;
    for (const w of this.wants) if (!this.growing.has(w.key) && (!best || w.urgency > best.urgency)) best = w;
    return best;
  }

  /** No workers here: grow the plainer shapes on the page itself, one a frame. */
  private byHand() {
    this.wants = this.wants.filter((w) => w.cells < NEAR_CELLS);
    const next = this.best();
    if (next) this.grown.push({ key: next.key, geometry: fleshGeometry(next.genome, next.stage, next.cells) });
  }

  private hire() {
    const mine = { worker: undefined as unknown as Worker, busy: 0 };
    try {
      mine.worker = new Worker(new URL('./fleshWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      this.broken = true;
      return;
    }
    mine.worker.onerror = (e) => {
      console.warn('[continuum] the workers that grow bodies failed, growing them on the page:', e.message);
      this.broken = true;
      this.growing.clear();
    };
    mine.worker.onmessage = ({ data }: MessageEvent<FromFlesh>) => {
      mine.busy--;
      this.growing.delete(data.key);
      if (!data.shape) {
        this.failed.add(data.key);
        console.warn('[continuum] a body could not be grown:', data.error);
        return;
      }
      this.grown.push({ key: data.key, geometry: unpackMessage(data.shape) });
    };
    this.workers.push(mine);
  }
}

/** A geometry as it came from a worker. */
function unpackMessage(s: NonNullable<FromFlesh['shape']>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(s.attributes)) g.setAttribute(name, new THREE.BufferAttribute(a.array, a.size, a.normalized));
  g.setIndex(new THREE.BufferAttribute(s.index, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...s.centre), s.radius);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(...s.box[0]), new THREE.Vector3(...s.box[1]));
  g.userData = { low: s.low, hide: s.hide, grip: s.grip && new THREE.Vector3(...s.grip), coat: s.coat && unpackMessage(s.coat) };
  return g;
}

const ball = new THREE.Sphere(), lens = new THREE.Matrix4();

export class Wardrobe {
  private readonly grower = new Grower();
  /** Skins in full detail, the latest used last. */
  private readonly skins = new Map<string, THREE.BufferGeometry>();
  private readonly dressed = new Map<number, { body: Body; key: string }>();
  private seen: { id: number; body: Body; size: number; near: number }[] = [];
  private readonly view = new THREE.Frustum();
  private perHeight = 1;

  /** How many are in full detail and in middling detail, and how many still wait for their first shape. */
  near = 0;
  mid = 0;
  waiting = 0;

  constructor(private readonly batch: BodyBatch) {}

  has(id: number) { return this.dressed.has(id); }

  /** Before any body is seen this frame: where the eye is and which way it looks. */
  look(camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.perHeight = 1 / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }

  /** Tell of a body that is to be drawn this frame. `far2` is how far it is from the eye, squared. */
  see(id: number, body: Body, far2: number) {
    const reach = body.reach * body.group.scale.x, far = Math.sqrt(far2);
    ball.center.copy(body.group.position);
    ball.radius = reach;
    const inView = this.view.intersectsSphere(ball);
    // what is out of view matters far less, but still counts: you may turn round
    this.seen.push({ id, body, size: (reach / Math.sqrt(far2 + 1)) * this.perHeight * (inView ? 1 : 0.3), near: far - reach });
  }

  /** After every body has been seen this frame: `first` (the picked one) comes before all others. */
  update(first: number | null) {
    const t0 = performance.now();
    for (let g = this.grower.grown.pop(); g; g = this.grower.grown.pop()) {
      if (g.key.startsWith(`${NEAR_CELLS}/`)) this.skins.set(g.key, g.geometry);
      else { this.batch.put(g.key, g.geometry); g.geometry.dispose(); }
      if (performance.now() - t0 > TAKE_MS) break;
    }

    const all = this.seen, big: typeof all = [], small: typeof all = [];
    this.seen = [];
    this.waiting = 0;
    for (const s of all) {
      if (s.id === first) s.size = Math.max(s.size, 9);
      // one that is finer already has to be clearly outdone to lose its place, so that two do not trade back and forth
      if (this.dressed.has(s.id)) s.size *= 1.3;
      else if (s.body.cells === MID_CELLS || (s.body.cells === FAR_CELLS && s.size < MID_SIZE / 1.2)) s.size *= 1.2;
      if (s.size > MID_SIZE) big.push(s);
      else if (s.size > LEAST_SIZE) small.push(s);
      else this.draw(s, LEAST_CELLS);
    }
    big.sort((a, b) => b.size - a.size);
    this.mid = 0;
    const points = (s: { body: Body }, cells: number, guess: number) => this.batch.shape(`${cells}/${shapeKey(s.body.genome, s.body.stage)}`)?.points ?? guess;
    let mids = 0, fars = 0;
    /** The biggest that are left get the finer shape while there is room for it, and those past that the least. */
    const plainer = (s: { body: Body; size: number }) => {
      const costs = points(s, FAR_CELLS, POINTS / 10), room = fars + costs <= FAR_POINTS;
      if (room) fars += costs;
      this.draw(s, room ? FAR_CELLS : LEAST_CELLS);
    };
    for (const s of big) {
      const costs = this.mid < MOST_MID ? points(s, MID_CELLS, POINTS) : Infinity;
      if (mids + costs <= MID_POINTS) { this.mid++; mids += costs; this.draw(s, MID_CELLS); } else plainer(s);
    }
    small.sort((a, b) => b.size - a.size);
    for (const s of small) plainer(s);

    // full detail
    const room = Math.round(MOST_NEAR * look.flesh.value), chosen = new Map<number, Body>();
    let nears = 0;
    for (const s of big) {
      if (chosen.size >= room) break;
      if (s.near >= (this.dressed.has(s.id) ? KEEP : NEAR)) continue;
      const costs = this.skins.get(`${NEAR_CELLS}/${shapeKey(s.body.genome, s.body.stage)}`)?.attributes.position!.count ?? NEAR_POINTS / MOST_NEAR;
      if (chosen.size && nears + costs > NEAR_POINTS) continue;
      nears += costs;
      chosen.set(s.id, s.body);
    }
    for (const [id, d] of this.dressed) {
      if (chosen.get(id) === d.body) continue; // (one that has reached its next stage keeps its old skin until the new one is grown)
      d.body.wear(undefined);
      this.dressed.delete(id);
    }
    let turn = 0;
    for (const [id, body] of chosen) {
      const key = `${NEAR_CELLS}/${shapeKey(body.genome, body.stage)}`;
      if (this.dressed.get(id)?.key === key) continue;
      const skin = this.skins.get(key);
      if (skin && body.drawn) {
        this.skins.delete(key);
        this.skins.set(key, skin);
        body.wear(skin);
        this.dressed.set(id, { body, key });
      } else if (!skin) this.grower.want(key, body.genome, body.stage, NEAR_CELLS, 2 - 0.1 * turn++);
    }
    this.near = this.dressed.size;
    this.grower.send();

    const worn = new Set([...this.dressed.values()].map((d) => d.key));
    for (const [k, g] of this.skins) {
      if (this.skins.size <= KEPT) break;
      if (worn.has(k)) continue;
      (g.userData.coat as THREE.BufferGeometry | undefined)?.dispose();
      g.dispose();
      this.skins.delete(k);
    }
  }

  /** Draw a body in its shape at this fineness; while that is still growing it keeps what it has, or takes the other. */
  private draw({ body, size }: { body: Body; size: number }, cells: number) {
    const plan = shapeKey(body.genome, body.stage), key = `${cells}/${plan}`;
    if (body.drawn === key) return;
    const shape = this.batch.shape(key);
    if (shape) { body.draw(shape, cells); return; }
    if (body.drawn) this.grower.want(key, body.genome, body.stage, cells, size);
    else {
      // nothing to show of it yet: the plainest first, and before any refinement of others
      this.waiting++;
      const first = Math.min(cells, FAR_CELLS), plain = `${first}/${plan}`, had = this.batch.shape(plain);
      if (had) body.draw(had, first);
      else this.grower.want(plain, body.genome, body.stage, first, 10 + size);
    }
  }
}
