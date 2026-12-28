/**
 * An Emergent on the screen. The genome says everything about how it looks: the parts it grows (sim/grow.ts), the
 * anatomy those make (creature/anatomy.ts), what covers it and colours it (creature/skin.ts), and how it moves
 * (creature/motion.ts). This file is what keeps that body in step with the being: where it is, how fed, how old,
 * whether it swims, beats its wings, thinks, speaks or holds something. How it all fits together: docs/world/FLESH.md.
 *
 * In the world a body is one instance of the batch (creature/batch.ts), in whichever shape the wardrobe gives it
 * (creature/wardrobe.ts). On the bench it is a mesh of its own.
 */
import * as THREE from 'three';
import { ADULT, groundAt, LARVA_SIZE, lightAt, phenotypeAt, type Genome } from '@sim';
import { measure, type BodyBatch, type GrownShape } from './creature/batch';
import { fleshGeometry } from './creature/flesh';
import { Gait } from './creature/gait';
import { arrived, bodyMaterial, bodyTime, displayUniforms, HAIR_LAYERS, hairOn } from './creature/material';
import { MORSEL, morselMaterial } from './creature/morsel';
import { shapeKey } from './creature/skin';

export { bodyWork, BodyBatch } from './creature/batch';
export { setBodyTime } from './creature/material';

/** Ticks a newborn takes to swell from a bud to the size of a larva. */
export const GROW_TICKS = 30;

const carriedMaterial = morselMaterial();

/** What the renderer knows of a being each frame. */
export interface Shown { x: number; y: number; z: number; energy: number; age: number }
/**
 * What its later organs are doing this frame: whether its grip holds a nutrient, how hard it is thinking, speaking and singing (each 0..1),
 * and in the air whether its wings beat (`flap`) or are held out to glide (`glide`), each 0..1.
 */
/** `tread`: it is shown in one place, moving as if it went at the speed given (the bench). */
export interface Doing { held: boolean; think: number; speak?: number; sing?: number; flap?: number; glide?: number; tread?: boolean }

export interface Body {
  group: THREE.Group;
  /** The tick this being was born at. */
  born: number;
  /** What the body it has grown so far can hold. */
  capacity: number;
  /** The stage of growing up it is at. */
  stage: number;
  /** The genome it was grown from (a being that grafts gets a new one: see sim/shape.ts). */
  readonly genome: Genome;
  /** Set how it looks this frame. */
  show(being: Shown, speed: number, daylight: number, frame: number, doing?: Doing): void;
  /** How far its grown body reaches from its centre at full size (metres), for judging how big it looks. */
  readonly reach: number;
  /** In the world: which grown shape it is drawn in (none until its first is grown), and how finely that was built. */
  readonly drawn: string | undefined;
  readonly cells: number;
  /** Draw it in this shape of the batch from now on. */
  draw(shape: GrownShape, cells: number): void;
  /** Whether it casts a shadow (only bodies near the eye do). */
  shadow(on: boolean): void;
  /** Draw it in this skin instead (full detail, see wardrobe.ts), faded in; or, with none, as it was. */
  wear(skin: THREE.BufferGeometry | undefined): void;
  /** Whether it is drawn at all. */
  setVisible(on: boolean): void;
  /** The box it fills in the world now. */
  box(target: THREE.Box3): THREE.Box3;
  /** Whether its body has a lobe (only those are asked whether they are thinking). */
  readonly minded: boolean;
  /** Whether its grown body can sing (a voice or a lantern): only those are asked whether they sing at dusk. */
  readonly singer: boolean;
  dispose(): void;
}

const sizeAt = (maturity: number) => LARVA_SIZE + (1 - LARVA_SIZE) * maturity;

/** How finely the bench's rooms grow the bodies they are full of, and the shapes grown for them: kin of one plan share one. */
const ROOM_CELLS = 34, ROOM_SHAPES = 64;
const roomShapes = new Map<string, THREE.BufferGeometry>();
function roomShape(genome: Genome, stage: number): THREE.BufferGeometry {
  const key = shapeKey(genome, stage), g = roomShapes.get(key) ?? fleshGeometry(genome, stage, ROOM_CELLS);
  roomShapes.delete(key);
  roomShapes.set(key, g);
  // (one that is let go of while a body still wears it is only sent to the graphics card again)
  for (const [k, old] of roomShapes) { if (roomShapes.size <= ROOM_SHAPES) break; old.dispose(); roomShapes.delete(k); }
  return g;
}

/**
 * A being's body. With a batch it is drawn as one instance of the batch (the world), and not at all until it is given a
 * shape to `draw`; without one it is its own mesh with its own material (the bench), in the geometry `grow` makes.
 */
export function buildBody(genome: Genome, id: number, born: number, age = 0, batch?: BodyBatch, grow: (genome: Genome, stage: number) => THREE.BufferGeometry = roomShape): Body {
  let ph = phenotypeAt(genome, age);
  const state = { value: new THREE.Vector4(1, 0, (id * 2.399) % 6.283, 1) };
  const organ = { value: new THREE.Vector4(0, 0, 0, 0) };
  const fly = { value: new THREE.Vector4(0, 0, 0, 0) };
  const display = displayUniforms(genome), grown = phenotypeAt(genome, Infinity);
  const group = new THREE.Group();
  // (its rotation is never read: skip working out the Euler angles each time the quaternion turns)
  (group.quaternion as unknown as { _onChange(cb: () => void): void })._onChange(() => {});

  /** What it is drawn in now: how far it hangs below its core, how far it reaches, and the stage of growing up that shape is of. */
  let worn: { low: number; stride: number; reach: number; box: THREE.Box3; grip?: THREE.Vector3 } = { low: ph.radius, stride: 0, reach: ph.span, box: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3().setScalar(ph.span * 2)) };
  let wornStage = ph.stage, shape: GrownShape | undefined, fineness = 0, instanceId = -1;
  // the body's own mesh, or (batched) just where the instance sits: the batch draws it there
  const own = batch ? undefined : new THREE.Mesh(grow(genome, ph.stage), bodyMaterial(state, organ, fly, display));
  const mesh: THREE.Object3D = own ?? new THREE.Object3D();
  group.add(mesh);

  // full detail, worn over the batched body and then instead of it, and hair, on the skins of those whose kind has it
  let skin: THREE.Mesh | undefined, hair: THREE.Mesh | undefined, seen = true, casts = true;
  const there = { value: 0 }, hairLook = { value: new THREE.Vector2(0, HAIR_LAYERS) };
  const comb = (on: THREE.Mesh | undefined) => {
    if (hair) { hair.removeFromParent(); (hair.material as THREE.Material).dispose(); hair = undefined; }
    if (on && display.skin.w > 0) hair = hairOn(on, bodyMaterial(state, organ, fly, display, there, hairLook), 0.05 + 0.13 * display.skin.w, hairLook);
  };
  // what a grip carries
  let carried: THREE.Mesh | undefined;
  const fit = () => {
    if (worn.grip && !carried) { carried = new THREE.Mesh(MORSEL, carriedMaterial); carried.visible = false; mesh.add(carried); }
    if (carried) { if (worn.grip) carried.position.copy(worn.grip); else carried.visible = false; }
  };
  if (own) {
    own.castShadow = true;
    there.value = 1;
    worn = measure(own.geometry);
    comb(own);
    fit();
  }

  let settle = 0;
  const gait = new Gait();
  const instance = new THREE.Matrix4();
  /** Hand the batch where it is and how it is. */
  const place = () => {
    if (!batch || instanceId < 0) return;
    group.updateMatrix();
    mesh.updateMatrix();
    batch.mesh.setMatrixAt(instanceId, instance.multiplyMatrices(group.matrix, mesh.matrix));
    batch.write(instanceId, 0, state.value);
    batch.write(instanceId, 1, organ.value);
    batch.write(instanceId, 2, fly.value);
  };
  const body: Body = {
    group, born, capacity: ph.capacity, stage: ph.stage, genome,
    get reach() { return worn.reach; },
    get drawn() { return shape?.key; },
    get cells() { return fineness; },
    draw(next, cells) {
      if (!batch || next === shape) return;
      batch.wear(next);
      if (instanceId < 0) {
        instanceId = batch.addInstance(next.id, id);
        batch.write(instanceId, 3, display.hide);
        batch.write(instanceId, 4, display.ink);
        batch.write(instanceId, 5, display.skin);
        batch.write(instanceId, 6, display.kin);
      } else batch.mesh.setGeometryIdAt(instanceId, next.id);
      if (shape) batch.unwear(shape);
      shape = worn = next;
      fineness = cells;
      // (a finer or a plainer shape of what it already is changes nothing else; the shape of a new stage does)
      wornStage = body.stage;
      fit();
      body.setVisible(seen);
      body.shadow(casts);
      place();
    },
    shadow(on) {
      casts = on;
      if (own) own.castShadow = on;
      else if (instanceId >= 0) batch!.castsShadow(instanceId, on);
    },
    wear(next) {
      if (!next) {
        if (!skin) return;
        comb(undefined);
        mesh.remove(skin); // (whoever grew the skin keeps it)
        (skin.material as THREE.Material).dispose();
        skin = undefined;
        body.setVisible(seen);
        return;
      }
      if (skin) { skin.geometry = next; comb(skin); return; }
      there.value = 0;
      skin = new THREE.Mesh(next, bodyMaterial(state, organ, fly, display, there));
      skin.receiveShadow = true;
      mesh.add(skin);
      comb(skin);
    },
    setVisible(on) {
      seen = on;
      if (own) { group.visible = on; return; }
      if (skin) skin.visible = on;
      if (instanceId >= 0) {
        batch!.mesh.setVisibleAt(instanceId, on && !(skin && there.value >= 1));
        batch!.standsIn(instanceId, on && !!skin);
      }
      if (carried && !on) carried.visible = false;
    },
    box(target) { group.updateMatrixWorld(true); return target.copy(worn.box).applyMatrix4(mesh.matrixWorld); },
    minded: grown.lobe > 0,
    singer: grown.voice > 0 || grown.lantern > 0,
    show(b, speed, daylight, frame, doing) {
      // it grows up: when its age takes it to the next stage it is to be drawn as the body it now has
      const now = phenotypeAt(genome, b.age);
      if (now !== ph) {
        ph = now;
        body.capacity = ph.capacity;
        if (ph.stage !== body.stage) {
          body.stage = ph.stage;
          if (own) { own.geometry = grow(genome, body.stage); worn = measure(own.geometry); wornStage = body.stage; comb(own); fit(); }
        }
      }
      // a lantern shines in the dark: at night, and in the deep where the sun does not reach
      organ.value.x = 1 - Math.min(1, daylight * Math.min(1, lightAt(b.y)));
      organ.value.y += ((doing?.think ?? 0) - organ.value.y) * 0.15;
      organ.value.z += ((doing?.speak ?? 0) - organ.value.z) * 0.2;
      organ.value.w = doing?.sing ?? 0;
      fly.value.x += ((doing?.flap ?? 0) - fly.value.x) * 0.2;
      fly.value.y += ((doing?.glide ?? 0) - fly.value.y) * 0.1;
      if (carried) carried.visible = !!doing?.held && !!worn.grip;
      state.value.x = Math.min(1, Math.max(0, b.energy / ph.capacity));
      // (by how far it is drawn to have gone, not by what the last update said: feet and body must agree)
      gait.move(group.position, bodyTime(), worn.stride * group.scale.x, doing?.tread ? speed : undefined);
      state.value.y = gait.speed;
      fly.value.z = gait.step;
      fly.value.w = gait.beat;
      state.value.w = daylight;
      // a newborn is a bud that swells to a larva; from then on it swells toward the size of its next stage
      // (by the stage it is drawn at: the next one's shape may still be growing)
      const bud = Math.min(1, Math.max(0, b.age / GROW_TICKS)), grownUp = ph.stage < ADULT ? Math.min(1, b.age / ph.grownAt) : 1;
      group.scale.setScalar((0.3 + 0.7 * bud * bud * (3 - 2 * bud)) * (sizeAt(grownUp) / sizeAt(wornStage / ADULT)));
      // Standing on the ground, it stands on its feet: the world holds it as a sphere, and its legs may end short of that or below it.
      // (looked at for a few bodies each frame: finding the ground is not free)
      if ((frame + id) % 6 === 0) settle = b.y - ph.radius - groundAt(b.x, b.z) < 0.12 ? ((skin?.geometry.userData.low as number | undefined) ?? worn.low) * group.scale.x - ph.radius : 0;
      if (skin && there.value < 1 && (there.value = Math.min(1, there.value + 0.03)) >= 1) {
        arrived(skin.material as THREE.MeshStandardMaterial);
        if (hair) arrived(hair.material as THREE.MeshStandardMaterial);
      }
      mesh.position.y += (settle / group.scale.x - mesh.position.y) * 0.2;
      place();
    },
    dispose() {
      body.wear(undefined);
      comb(undefined);
      if (own) (own.material as THREE.Material).dispose(); // (whoever grew the shape keeps it)
      if (batch && shape) {
        batch.remove(instanceId);
        batch.unwear(shape);
      }
    },
  };
  return body;
}

/** An Object3D used only to compose matrices: its Euler angles are never read, so skip working them out each time its quaternion turns. */
export function scratchObject(): THREE.Object3D {
  const o = new THREE.Object3D();
  (o.quaternion as unknown as { _onChange(cb: () => void): void })._onChange(() => {});
  return o;
}
