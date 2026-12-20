/** Short-lived marks of what a wayfarer does: rings that spread, shells of light, beams between two points. */
import * as THREE from 'three';

interface Effect {
  object: THREE.Object3D;
  material: THREE.Material & { opacity: number };
  born: number;
  seconds: number;
  /** Size at the start and at the end (rings and shells). */
  from: number;
  to: number;
  opacity: number;
}

const RING = new THREE.RingGeometry(0.96, 1, 72).rotateX(-Math.PI / 2);
const SHELL = new THREE.SphereGeometry(1, 28, 16);

export class Effects {
  private live: Effect[] = [];
  private t = 0;

  constructor(private scene: THREE.Scene) {}

  private add(object: THREE.Object3D, material: Effect['material'], seconds: number, from: number, to: number, opacity: number) {
    object.renderOrder = 4;
    this.scene.add(object);
    this.live.push({ object, material, born: this.t, seconds, from, to, opacity });
  }

  /** A flat ring spreading over the ground or the water. */
  ring(at: THREE.Vector3, color: THREE.Color, to: number, seconds = 1.2, from = 0.4) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(RING, mat);
    mesh.position.copy(at);
    this.add(mesh, mat, seconds, from, to, 0.9);
  }

  /** A shell of light swelling out from a point: a call or a hush, seen from anywhere. */
  shell(at: THREE.Vector3, color: THREE.Color, to: number, seconds = 1.6) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide });
    const mesh = new THREE.Mesh(SHELL, mat);
    mesh.position.copy(at);
    this.add(mesh, mat, seconds, 0.6, to, 0.1);
  }

  /** A line of light from one point to another: a gift, or light lent to a structure. */
  beam(from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color, seconds = 0.9) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const length = from.distanceTo(to);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 8, 1, true), mat);
    mesh.position.copy(from).lerp(to, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    mesh.scale.set(1, length, 1);
    this.add(mesh, mat, seconds, 1, 1, 1);
    (mesh as THREE.Object3D).userData.beam = true;
  }

  update(dt: number) {
    this.t += dt;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i];
      const k = (this.t - e.born) / e.seconds;
      if (k >= 1) {
        this.scene.remove(e.object);
        e.material.dispose();
        if (e.object.userData.beam) (e.object as THREE.Mesh).geometry.dispose();
        this.live.splice(i, 1);
        continue;
      }
      const ease = 1 - (1 - k) ** 3;
      if (e.object.userData.beam) {
        const w = 1 + 2 * Math.sin(k * Math.PI);
        e.object.scale.x = e.object.scale.z = w;
      } else {
        e.object.scale.setScalar(e.from + (e.to - e.from) * ease);
      }
      e.material.opacity = e.opacity * (1 - k) ** 1.5;
    }
  }
}
