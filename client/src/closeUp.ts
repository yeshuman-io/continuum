/**
 * Which Emergents are drawn in full detail: the few that look biggest from
 * where you are. Their skins are grown in a worker (fleshWorker.ts), the most
 * wanted first. Until one is ready its plain body is drawn, and then it fades
 * in over the plain body and takes its place.
 */
import * as THREE from 'three';
import type { Body } from './bodies';
import type { FromFlesh, ToFlesh } from './fleshWorker';
import { look } from './look/look';

/** The most drawn in full detail at once. */
const MOST = 6;
/** How far off its edge can be, in metres; one already in detail keeps it a little further. */
const NEAR = 16, KEEP = 20;
/** Skins kept for bodies you may come back to (about 7 MB each). */
const KEPT = 12;

const ball = new THREE.Sphere(), lens = new THREE.Matrix4();

export class CloseUp {
  private worker: Worker | undefined;
  private growing: string | undefined;
  /** Grown skins, the latest used last. */
  private readonly skins = new Map<string, THREE.BufferGeometry>();
  private readonly failed = new Set<string>();
  private readonly dressed = new Map<number, { body: Body; key: string }>();
  private ranked: { id: number; body: Body; big: number }[] = [];

  private readonly view = new THREE.Frustum();

  /** How many are in detail now, for the console. */
  get count() { return this.dressed.size; }

  has(id: number) { return this.dressed.has(id); }

  /** Before any body is seen this frame: where the eye is and which way it looks. */
  look(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  /** Tell of a body that is drawn this frame. Says whether it is in view. */
  see(id: number, body: Body, far2: number): boolean {
    const size = body.reach * body.group.scale.x, limit = size + (this.dressed.has(id) ? KEEP : NEAR);
    ball.center.copy(body.group.position);
    ball.radius = size;
    const inView = this.view.intersectsSphere(ball);
    if (far2 > limit * limit || look.flesh.value <= 0) return inView;
    const far = Math.sqrt(far2);
    // what is out of view matters far less, but still counts: you may turn round
    this.ranked.push({ id, body, big: (ball.radius / Math.max(1, far)) * (inView ? 1 : 0.15) });
    return inView;
  }

  /** After every body has been seen this frame: `first` (the picked one) comes before all others. */
  update(first: number | null) {
    const room = Math.round(MOST * look.flesh.value), key = (id: number, b: Body) => `${id}/${b.stage}`;
    // one already in detail has to be clearly outdone to lose its place, so that two do not trade back and forth
    const worth = (r: { id: number; big: number }) => (r.id === first ? 1e3 : r.big * (this.dressed.has(r.id) ? 1.3 : 1));
    const chosen = this.ranked.sort((a, b) => worth(b) - worth(a)).slice(0, room);
    this.ranked = [];
    const now = new Map(chosen.map((c) => [c.id, c]));
    for (const [id, d] of this.dressed) {
      const c = now.get(id);
      if (c && c.body === d.body) continue; // (one that has reached its next stage keeps its old skin until the new one is grown)
      d.body.wear(undefined);
      this.dressed.delete(id);
    }
    let next: ToFlesh | undefined;
    for (const { id, body } of chosen) {
      const k = key(id, body);
      if (this.dressed.get(id)?.key === k) continue;
      const skin = this.skins.get(k);
      if (skin && skin.userData.genome === body.genome) {
        this.skins.delete(k);
        this.skins.set(k, skin);
        body.wear(skin);
        this.dressed.set(id, { body, key: k });
      } else if (!next && !this.failed.has(k)) next = { key: k, genome: body.genome, stage: body.stage };
    }
    if (next && !this.growing) this.grow(next);
    const worn = new Set([...this.dressed.values()].map((d) => d.key));
    for (const [k, g] of this.skins) {
      if (this.skins.size <= KEPT) break;
      if (worn.has(k)) continue;
      g.dispose();
      this.skins.delete(k);
    }
  }

  private grow(ask: ToFlesh) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./fleshWorker.ts', import.meta.url), { type: 'module' });
      // no worker, no detail: the plain bodies stay
      this.worker.onerror = (e) => console.warn('[continuum] bodies stay plain, the worker that grows detail failed:', e.message);
    }
    this.growing = ask.key;
    this.worker.onmessage = ({ data }: MessageEvent<FromFlesh>) => {
      this.growing = undefined;
      if (data.error) {
        this.failed.add(data.key);
        console.warn('[continuum] a body could not be grown in detail:', data.error);
        return;
      }
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(data.attributes)) g.setAttribute(name, new THREE.BufferAttribute(a.array, a.size));
      g.setIndex(new THREE.BufferAttribute(data.index, 1));
      // (roomy enough for limbs in motion)
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...data.centre), data.radius * 1.3);
      g.userData = { low: data.low, hide: data.hide, genome: ask.genome };
      this.skins.get(data.key)?.dispose();
      this.skins.set(data.key, g);
    };
    this.worker.postMessage(ask);
  }
}
