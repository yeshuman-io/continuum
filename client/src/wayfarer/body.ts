/**
 * What a wayfarer looks like: a faceted core of light inside two slow rings,
 * with five vanes that it rearranges for wherever it is. On the ground they
 * are legs and it strides; in water they trail behind and pulse; in the air
 * they spread into wings and a tail, or stream above it when it falls.
 *
 * Used for the player's own body and for other players'.
 */
import * as THREE from 'three';
import type { Form } from '@sim';

const VANES = 5;
/** How far above the physics body's centre the core rides when it stands on its legs. */
const STRIDE_LIFT = 0.55;

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
const basis = new THREE.Matrix4();

let glowTexture: THREE.Texture | undefined;
function glow(): THREE.Texture {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowTexture = new THREE.CanvasTexture(c);
  return glowTexture;
}

export interface Pose {
  form: Form;
  /** Speed over the ground (or through the water), and the vertical speed. */
  speed: number;
  vy: number;
  shine: boolean;
  /** 0..1 of the light it holds: it dims as it spends it. */
  light: number;
  /** In flight, how it is tipped, when that is known (the player's own body): nose up, and banked to its right. Radians. */
  pitch?: number;
  roll?: number;
}

export class WayfarerLook {
  /** Put this where the body is; turn it with `rotation.y`. */
  readonly group = new THREE.Group();
  private figure = new THREE.Group(); // everything but the light it sheds, so first person can hide it
  private core: THREE.Mesh;
  private heart: THREE.Mesh;
  private rings: THREE.Mesh[] = [];
  private vanes: { mesh: THREE.Mesh; dir: THREE.Vector3; up: THREE.Vector3; length: number }[] = [];
  /** The light it sheds on what is around it. Only the player's own has one: every extra light costs every surface. */
  private lamp?: THREE.PointLight;
  private halo: THREE.Sprite;
  private trail: THREE.Line;
  private trailAt: THREE.Vector3[] = [];
  private stride = 0;
  private lift = 0;
  private bank = 0;
  private pitch = 0;
  private lastYaw = 0;
  private shineLevel = 0;
  private materials: THREE.Material[] = [];
  private colors = { core: new THREE.Color(), glow: new THREE.Color(), vane: new THREE.Color() };

  constructor(hue: number, private scene: THREE.Scene, lamp = true) {
    const coreMat = new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.1, flatShading: true, transparent: true, opacity: 0.86 });
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), coreMat);
    const heartMat = new THREE.MeshBasicMaterial();
    this.heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), heartMat);
    this.figure.add(this.core, this.heart);

    const ringMat = new THREE.MeshBasicMaterial();
    for (const r of [0.56, 0.66]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.016, 6, 56), ringMat);
      this.rings.push(ring);
      this.figure.add(ring);
    }

    // a vane: a long thin blade, its root at the origin, lying along +y
    const blade = new THREE.OctahedronGeometry(1, 0).scale(0.12, 0.5, 0.03).translate(0, 0.5, 0);
    const vaneMat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.35, flatShading: true, side: THREE.DoubleSide });
    for (let i = 0; i < VANES; i++) {
      const mesh = new THREE.Mesh(blade, vaneMat);
      mesh.matrixAutoUpdate = false;
      this.vanes.push({ mesh, dir: new THREE.Vector3(0, -1, 0), up: new THREE.Vector3(0, 0, 1), length: 1 });
      this.figure.add(mesh);
    }
    this.figure.traverse((o) => { o.castShadow = true; });

    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.figure.add(this.halo);
    this.group.add(this.figure);
    if (lamp) this.group.add((this.lamp = new THREE.PointLight(0xffffff, 8, 18, 2)));

    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    const trailMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.trail = new THREE.Line(trailGeo, trailMat);
    this.trail.frustumCulled = false;
    scene.add(this.trail);

    this.materials.push(coreMat, heartMat, ringMat, vaneMat, this.halo.material, trailMat);
    this.setHue(hue);
    scene.add(this.group);
  }

  setHue(hue: number) {
    const { core, glow: g, vane } = this.colors;
    core.setHSL(hue, 0.55, 0.62);
    g.setHSL(hue, 0.85, 0.6);
    vane.setHSL(hue, 0.3, 0.78);
    const coreMat = this.core.material as THREE.MeshStandardMaterial;
    coreMat.color.copy(core);
    coreMat.emissive.copy(g);
    (this.heart.material as THREE.MeshBasicMaterial).color.setHSL(hue, 0.4, 0.9).multiplyScalar(2.2);
    (this.rings[0].material as THREE.MeshBasicMaterial).color.setHSL(hue, 0.7, 0.72).multiplyScalar(1.3);
    const vaneMat = this.vanes[0].mesh.material as THREE.MeshStandardMaterial;
    vaneMat.color.copy(vane);
    vaneMat.emissive.copy(g);
    this.halo.material.color.copy(g);
    this.lamp?.color.setHSL(hue, 0.55, 0.75);
  }

  /** Hide the figure but keep its light (first person). */
  set visible(v: boolean) {
    this.figure.visible = v;
  }

  /** Where the core is drawn: above the body's centre when it stands on its legs. */
  get headHeight() {
    return this.lift;
  }

  update(pose: Pose, t: number, dt: number) {
    const k = 1 - Math.exp(-dt * 8);
    const { form, speed } = pose;
    this.stride += speed * dt * 1.5;
    this.lift += ((form === 'stride' ? STRIDE_LIFT : 0) - this.lift) * k;
    this.figure.position.y = this.lift + (form === 'stride' ? 0.05 * Math.sin(this.stride * 2) : 0.06 * Math.sin(t * 1.7));
    if (this.lamp) this.lamp.position.y = this.lift;

    // lean into turns and into the climb or the dive
    let turn = this.group.rotation.y - this.lastYaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.lastYaw = this.group.rotation.y;
    const banking = form === 'glide' ? 0.9 : form === 'swim' ? 0.5 : 0.15;
    const lean = pose.roll !== undefined && form === 'glide' ? -pose.roll : Math.max(-1, Math.min(1, (turn / Math.max(dt, 1e-3)) * 0.35)) * banking;
    this.bank += (lean - this.bank) * k;
    const climb = pose.pitch !== undefined && form === 'glide' ? pose.pitch
      : form === 'swim' || form === 'glide' ? Math.atan2(pose.vy, Math.max(speed, 2)) * 0.7 : 0;
    this.pitch += (climb - this.pitch) * k;
    this.figure.rotation.set(-this.pitch, 0, -this.bank);

    for (let i = 0; i < VANES; i++) {
      const v = this.vanes[i];
      const want = vanePose(form, i, t, this.stride, speed);
      v.dir.lerp(want.dir, k).normalize();
      v.up.lerp(want.up, k).normalize();
      v.length += (want.length - v.length) * k;
      // a frame with +y along the vane and its flat face toward `up`
      Y.copy(v.dir);
      X.crossVectors(Y, v.up);
      if (X.lengthSq() < 1e-6) X.set(1, 0, 0);
      X.normalize();
      Z.crossVectors(X, Y);
      basis.makeBasis(X, Y, Z);
      v.mesh.matrix.copy(basis).scale(X.set(1, v.length, 1)).setPosition(v.dir.x * 0.24, v.dir.y * 0.24, v.dir.z * 0.24);
    }

    this.core.rotation.set(t * 0.4, t * 0.6, 0);
    this.heart.rotation.set(-t * 0.9, t * 0.5, t * 0.3);
    this.rings[0].rotation.set(t * 0.7, t * 0.31, 0);
    this.rings[1].rotation.set(Math.PI / 2 + Math.sin(t * 0.5) * 0.4, t * -0.45, t * 0.2);

    // it dims as its light is spent, and flares when it shines
    this.shineLevel += ((pose.shine ? 1 : 0) - this.shineLevel) * (1 - Math.exp(-dt * 5));
    const lit = 0.35 + 0.65 * pose.light, s = this.shineLevel;
    const pulse = 1 + 0.06 * Math.sin(t * 3.1);
    (this.core.material as THREE.MeshStandardMaterial).emissiveIntensity = (0.9 + 2.4 * s) * lit * pulse;
    (this.vanes[0].mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = (0.25 + 1.2 * s) * lit;
    if (this.lamp) {
      this.lamp.intensity = (7 + 60 * s) * lit * pulse;
      this.lamp.distance = 16 + 14 * s;
    }
    this.halo.scale.setScalar((1.9 + 7 * s) * pulse);
    this.halo.material.opacity = (0.3 + 0.35 * s) * lit;

    this.drawTrail(lit);
  }

  private drawTrail(lit: number) {
    const head = new THREE.Vector3(this.group.position.x, this.group.position.y + this.figure.position.y, this.group.position.z);
    const last = this.trailAt[0];
    if (!last || last.distanceToSquared(head) > 0.09) {
      this.trailAt.unshift(head);
      if (this.trailAt.length > TRAIL) this.trailAt.pop();
    }
    const pos = this.trail.geometry.attributes.position as THREE.BufferAttribute;
    const col = this.trail.geometry.attributes.color as THREE.BufferAttribute;
    const c = this.colors.glow;
    for (let i = 0; i < TRAIL; i++) {
      const p = i === 0 ? head : this.trailAt[Math.min(i, this.trailAt.length - 1)] ?? head;
      pos.setXYZ(i, p.x, p.y, p.z);
      const f = (1 - i / TRAIL) ** 2 * 0.9 * lit * (this.figure.visible ? 1 : 0);
      col.setXYZ(i, c.r * f, c.g * f, c.b * f);
    }
    pos.needsUpdate = col.needsUpdate = true;
  }

  /** Forget the trail (after a jump across the world). */
  cutTrail() {
    this.trailAt.length = 0;
  }

  dispose() {
    this.scene.remove(this.group, this.trail);
    this.trail.geometry.dispose();
    for (const m of this.materials) m.dispose();
  }
}

const TRAIL = 44;
const want = { dir: new THREE.Vector3(), up: new THREE.Vector3(), length: 1 };

/** Where vane `i` points (in the body's frame: +z ahead, +y up), which way its flat faces and how long it is. */
function vanePose(form: Form, i: number, t: number, stride: number, speed: number) {
  const a = (i / VANES) * Math.PI * 2 + Math.PI / VANES;
  const sa = Math.sin(a), ca = Math.cos(a);
  switch (form) {
    case 'stride': {
      // legs, splayed and stepping in turn
      const gait = Math.min(1, speed / 5);
      const phase = stride * 2 + i * ((Math.PI * 2 * 2) / VANES);
      const swing = Math.sin(phase) * 0.32 * gait, raise = Math.max(0, Math.cos(phase)) * 0.22 * gait;
      want.dir.set(sa * 0.52, -0.85 + raise, ca * 0.52 + swing);
      want.up.set(sa, 0.4, ca);
      want.length = 1.02 - raise * 0.5 + 0.02 * Math.sin(t * 1.7 + i);
      break;
    }
    case 'swim': {
      // trailing behind, opening and closing like a bell
      const beat = Math.sin(t * (2.2 + speed * 0.7) - i * 0.5);
      const open = (speed > 1 ? 0.26 : 0.62) + 0.2 * beat;
      want.dir.set(sa * open, ca * open, speed > 1 ? -1 : -0.55);
      want.up.set(sa, ca, 0.4);
      want.length = 1.05 + 0.1 * beat;
      break;
    }
    case 'glide': {
      // two vanes a side for wings, one for a tail
      const flutter = 0.03 * Math.sin(t * 9 + i * 1.7);
      if (i === 2) { want.dir.set(0, 0.04 + flutter, -1); want.length = 0.9; } // a = pi: straight back
      else {
        const side = sa > 0 ? 1 : -1, lead = i === 0 || i === 4;
        want.dir.set(side * (lead ? 1 : 0.82), 0.1 + flutter, lead ? 0.12 : -0.52);
        want.length = lead ? 1.75 : 1.35;
      }
      want.up.set(0, 1, 0);
      break;
    }
    default: {
      // falling: streaming above it
      const flutter = 0.12 * Math.sin(t * 13 + i * 2.1);
      want.dir.set(sa * (0.42 + flutter), 0.9, ca * (0.42 + flutter));
      want.up.set(sa, -0.3, ca);
      want.length = 1;
    }
  }
  want.dir.normalize();
  return want;
}
