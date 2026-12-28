import * as THREE from 'three';
import { batchedBodyMaterial, BODY_DATA_WIDTH, BODY_SLOTS } from './material';
import { PACK } from './pack';

/** Counted since the page opened, for the console and the telemetry: shapes grown, how long putting them on the graphics card's list took (ms), and how often the whole batch had to be repacked. */
export const bodyWork = { built: 0, ms: 0, repacks: 0 };

/** A grown shape that bodies can be drawn in: any number of beings of one plan, stage and skin share it. */
export interface GrownShape {
  /** How far its feet swing each way at full stretch (see strideOf). */
  stride: number;
  key: string; id: number; points: number;
  /** How far below its core it hangs, how far it reaches from it, the box it fills, and where a grip holds what it carries. */
  low: number; reach: number; box: THREE.Box3; grip?: THREE.Vector3;
  users: number;
}
/** What a grown geometry says of itself. */
/** How far the feet of a shape swing each way at full stretch: its longest leg's reach at the tip, as the shader swings it (material.ts). 0: no legs. */
const strideOf = (g: THREE.BufferGeometry) => {
  const anim = g.attributes.aAnim;
  let amp = 0;
  if (anim) for (let i = 0; i < anim.count; i++) if (Math.round(anim.getX(i) * PACK) === 2) amp = Math.max(amp, anim.getW(i) * PACK);
  return amp * 1.7;
};
export const measure = (g: THREE.BufferGeometry) => {
  if (!g.boundingBox) g.computeBoundingBox();
  return { points: g.attributes.position.count, low: g.userData.low as number, stride: strideOf(g), reach: g.boundingSphere!.center.length() * 0.5 + g.boundingSphere!.radius, box: g.boundingBox!.clone(), grip: g.userData.grip as THREE.Vector3 | undefined };
};
/** Points of shapes no body wears just now that are kept for the next one of their kind (80 bytes each). */
const IDLE = 400_000;

/**
 * All the world's bodies drawn together: one BatchedMesh holds every body's geometry, so the whole crowd
 * is a handful of draw calls (and one for the sun's shadows) instead of one or two for each body.
 * What differs between bodies frame to frame (how fed, its organs, its wings) goes in a small texture.
 * Bodies near the eye cast shadows; the rest are left out of the shadow pass.
 */
export class BodyBatch {
  readonly mesh: THREE.BatchedMesh;
  /** Which being each instance draws. */
  readonly beingOf = new Map<number, number>();
  private readonly data: { value: THREE.DataTexture };
  private capacity: number;
  private readonly slots: Slots;
  /** Every grown shape in the batch, the longest unused first. */
  private readonly shapes = new Map<string, GrownShape>();
  private idle = 0;

  constructor(capacity = 2048, vertices = 3 << 18, indices = 5 << 19) {
    this.capacity = capacity;
    this.data = { value: BodyBatch.texture(capacity) };
    this.mesh = new THREE.BatchedMesh(capacity, vertices, indices, batchedBodyMaterial(this.data));
    this.slots = new Slots(this.mesh, vertices, indices);
    this.mesh.frustumCulled = false; // (each body is culled on its own; the batch's own bounds go stale as bodies move)
    this.mesh.castShadow = true;
    // the sun's shadow map covers the whole world: only bodies near the eye are drawn into it
    const shadowPass = this.mesh.onBeforeShadow.bind(this.mesh);
    this.mesh.onBeforeShadow = (...args) => {
      // (what wears full detail is a mesh of its own, too fine to draw twice: its shape here casts the shadow)
      const hidden: number[] = [], shown: number[] = [];
      for (const id of this.standIns) if (!this.mesh.getVisibleAt(id)) { this.mesh.setVisibleAt(id, true); shown.push(id); }
      for (const id of this.shadowless) if (this.mesh.getVisibleAt(id)) { this.mesh.setVisibleAt(id, false); hidden.push(id); }
      shadowPass(...args);
      for (const id of hidden) this.mesh.setVisibleAt(id, true);
      for (const id of shown) this.mesh.setVisibleAt(id, false);
    };
  }

  /** Instances that cast no shadow. */
  private readonly shadowless = new Set<number>();
  /** Instances that are not drawn themselves but cast the shadow of what is drawn in their place. */
  private readonly standIns = new Set<number>();
  standsIn(instanceId: number, on: boolean) {
    if (on) this.standIns.add(instanceId);
    else this.standIns.delete(instanceId);
  }
  castsShadow(instanceId: number, on: boolean) {
    if (on) this.shadowless.delete(instanceId);
    else this.shadowless.add(instanceId);
  }

  private static texture(capacity: number): THREE.DataTexture {
    const rows = Math.ceil((capacity * BODY_SLOTS) / BODY_DATA_WIDTH);
    const t = new THREE.DataTexture(new Float32Array(BODY_DATA_WIDTH * rows * 4), BODY_DATA_WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    return t;
  }

  /** A shape that has been grown, if it has. */
  shape(key: string): GrownShape | undefined {
    return this.shapes.get(key);
  }

  /** Put a grown shape into the batch (its geometry is copied, and may be let go of). */
  put(key: string, g: THREE.BufferGeometry): GrownShape {
    const had = this.shapes.get(key);
    if (had) return had;
    if (this.idle >= IDLE) this.sweep();
    const t = performance.now(), shape: GrownShape = { key, id: this.slots.put(g), users: 0, ...measure(g) };
    bodyWork.built++;
    bodyWork.ms += performance.now() - t;
    this.shapes.set(key, shape);
    this.idle += shape.points;
    return shape;
  }

  /** Let go of half of the shapes that nothing wears, those unused the longest. */
  private sweep() {
    for (const [key, s] of this.shapes) {
      if (this.idle <= IDLE / 2) break;
      if (s.users) continue;
      this.shapes.delete(key);
      this.slots.release(s.id);
      this.idle -= s.points;
    }
  }

  /** A body puts a shape on, or takes it off. */
  wear(shape: GrownShape) {
    if (shape.users++ === 0) this.idle -= shape.points;
  }
  unwear(shape: GrownShape) {
    if (--shape.users > 0) return;
    this.idle += shape.points;
    this.shapes.delete(shape.key); // (to the end: it was used until now)
    this.shapes.set(shape.key, shape);
  }

  /** Bytes of the bodies' shapes, and how many shapes there are. */
  get bytes() { return this.slots.bytes; }
  get count() { return this.shapes.size; }

  addInstance(geometryId: number, beingId: number): number {
    if (this.mesh.instanceCount >= this.capacity) this.grow();
    const id = this.mesh.addInstance(geometryId);
    this.beingOf.set(id, beingId);
    return id;
  }

  private grow() {
    const was = this.data.value;
    this.capacity *= 2;
    this.mesh.setInstanceCount(this.capacity);
    const next = BodyBatch.texture(this.capacity);
    (next.image.data as Float32Array).set(was.image.data as Float32Array);
    this.data.value = next;
    was.dispose();
  }

  remove(instanceId: number) {
    this.mesh.deleteInstance(instanceId);
    this.beingOf.delete(instanceId);
    this.shadowless.delete(instanceId);
    this.standIns.delete(instanceId);
  }

  /** Set one of an instance's values (slot: 0 body, 1 organs, 2 wings, 3 covering, 4 ink, 5 skin, 6 kin). */
  write(instanceId: number, slot: number, v: THREE.Vector4) {
    v.toArray(this.data.value.image.data as Float32Array, (instanceId * BODY_SLOTS + slot) * 4);
  }

  /** Send this frame's values to the graphics card (once a frame, after every body has been shown). */
  commit() {
    this.data.value.needsUpdate = true;
  }

  dispose() {
    this.mesh.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.data.value.dispose();
  }
}

/**
 * The geometries of one batch. What a body leaves behind is kept as an empty slot for the next one that
 * fits, so births and deaths write only their own few kilobytes. Moving everything together to make room
 * (repacking) sends the whole buffer to the graphics card again, so it is the last resort, and then the
 * buffer grows too unless a good part of it came free.
 */
class Slots {
  /** Empty slots: the id of the geometry that was there, and what fits. */
  private free: { id: number; v: number; i: number }[] = [];
  private readonly held = new Map<number, { v: number; i: number }>();

  constructor(readonly mesh: THREE.BatchedMesh, private vertices: number, private indices: number) {}

  put(g: THREE.BufferGeometry): number {
    const v = g.attributes.position.count, i = g.index!.count, mesh = this.mesh;
    let best = -1;
    // the tightest slot it fits (and not one far too big for it: a bigger body will want that)
    for (let k = 0; k < this.free.length; k++) {
      const f = this.free[k];
      if (f.v >= v && f.i >= i && f.v <= v * 2 + 64 && (best < 0 || f.v < this.free[best].v)) best = k;
    }
    if (best >= 0) {
      const f = this.free[best];
      this.free[best] = this.free[this.free.length - 1];
      this.free.pop();
      this.held.set(f.id, f);
      return mesh.setGeometryAt(f.id, g);
    }
    // a little room to spare, so that the slot suits more of those that come after
    const rv = Math.ceil(v / 64) * 64, ri = Math.ceil(i / 384) * 384;
    const fits = (spare = 0) => mesh.unusedVertexCount >= rv + spare * this.vertices && mesh.unusedIndexCount >= ri + spare * this.indices;
    if (!fits()) {
      for (const f of this.free) mesh.deleteGeometry(f.id);
      this.free = [];
      mesh.optimize();
      bodyWork.repacks++;
      if (!fits(0.25)) {
        this.vertices = Math.ceil(Math.max(this.vertices * 1.5, this.vertices + rv));
        this.indices = Math.ceil(Math.max(this.indices * 1.5, this.indices + ri));
        mesh.setGeometrySize(this.vertices, this.indices);
      }
    }
    const id = mesh.addGeometry(g, rv, ri);
    this.held.set(id, { v: rv, i: ri });
    return id;
  }

  /** The body that was here is gone (whatever instance drew it must be gone too, or draw another by now). */
  release(id: number) {
    const h = this.held.get(id);
    if (!h) return;
    this.held.delete(id);
    this.free.push({ id, v: h.v, i: h.i });
  }

  /** Bytes the batch's buffers take (once on the graphics card, and once more in the page). */
  get bytes(): number {
    const g = this.mesh.geometry;
    let n = g.index?.array.byteLength ?? 0;
    for (const a of Object.values(g.attributes)) n += a.array.byteLength;
    return n;
  }
}
