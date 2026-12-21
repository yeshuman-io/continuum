/**
 * How a raft is drawn (the rules are in sim/raft.ts). The cells are ordinary
 * bodies; what makes them a raft to the eye is drawn here.
 *
 *  - Bonds are bright sinew: a strand from core to core in the lineage's
 *    colour, a little waisted in the middle. A well-fed raft's sinew is bright,
 *    a starving one's is dim.
 *  - Shared energy shows: where one cell is fuller than its neighbour, beads of
 *    light run along the bond from the fuller to the emptier, faster the bigger
 *    the difference. Across a whole raft that reads as light rippling toward
 *    whoever is hungry.
 *
 * Every bond in the world is one instance of one mesh, and every bead one
 * instance of another: two draw calls however many rafts there are.
 */
import * as THREE from 'three';
import { scratchObject } from './bodies';
import { MAX_BEINGS, MAX_BONDS, MAX_LAND_BEINGS } from '@sim';
import type { BondView } from './source';

/** More bonds than this can't exist: every being holding all it may. */
const MAX_DRAWN = ((MAX_BEINGS + MAX_LAND_BEINGS) * MAX_BONDS) / 2;
const BEADS = 2; // on each bond
const THICK = 0.085;

/** A bonded cell as drawn this frame. */
export interface RaftEnd {
  at: THREE.Vector3;
  /** How big it is drawn, 0..1 (a newborn is a bud). */
  size: number;
  /** Energy as a share of what it can hold. */
  fullness: number;
  hue: number;
}

/** A strand along +y from -0.5 to 0.5, thinner at the waist than at its ends. */
function strand(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, 7, 6, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), k = 0.55 + 1.8 * y * y;
    p.setXYZ(i, p.getX(i) * k, y, p.getZ(i) * k);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

export class RaftView {
  private sinew: THREE.InstancedMesh;
  private beads: THREE.InstancedMesh;
  private tmp = scratchObject();
  private dir = new THREE.Vector3();
  private color = new THREE.Color();
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    // unlit and brighter than the scene's whites, so the glow pass picks it up by day and it shines at night
    this.sinew = new THREE.InstancedMesh(strand(), new THREE.MeshBasicMaterial({ fog: true }), MAX_DRAWN);
    this.beads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ fog: true }), MAX_DRAWN * BEADS);
    for (const m of [this.sinew, this.beads]) {
      m.count = 0;
      m.frustumCulled = false; // rafts are spread over the whole world
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, this.color);
      scene.add(m);
    }
  }

  /**
   * Draw every bond between the cells as they are drawn this frame. `end`
   * gives a bonded cell's place, size, fullness and colour, or undefined if its
   * body isn't in the scene yet. `daylight` is 0 at night, 1 by day.
   */
  update(bonds: Iterable<BondView>, end: (id: number) => RaftEnd | undefined, seconds: number, daylight: number) {
    let n = 0, m = 0;
    const { tmp, dir, color } = this;
    // by day it has to stand out against sunlit water; at night a little goes a long way.
    // Kept under the point where the glow pass washes the lineage's colour out to white.
    const shine = 0.8 + 0.25 * daylight;
    for (const bond of bonds) {
      if (n >= MAX_DRAWN) break;
      const a = end(bond.a), b = end(bond.b);
      if (!a || !b) continue;
      dir.subVectors(b.at, a.at);
      const len = dir.length();
      if (len < 1e-4) continue;
      const thick = THICK * (0.45 + 0.55 * Math.min(a.size, b.size));
      tmp.position.addVectors(a.at, b.at).multiplyScalar(0.5);
      tmp.quaternion.setFromUnitVectors(RaftView.UP, dir.multiplyScalar(1 / len));
      tmp.scale.set(thick, len, thick);
      tmp.updateMatrix();
      this.sinew.setMatrixAt(n, tmp.matrix);
      const fed = Math.min(1, Math.max(0, (a.fullness + b.fullness) / 2));
      this.sinew.setColorAt(n, color.setHSL(a.hue, 0.9, 0.56).multiplyScalar(shine * (0.55 + 0.6 * fed)));
      n++;

      // energy on the move: beads of light run from the fuller cell to the emptier
      const flow = a.fullness - b.fullness, strength = Math.min(1, Math.abs(flow) * 4);
      if (strength < 0.06) continue;
      const from = flow > 0 ? a : b, to = flow > 0 ? b : a;
      for (let k = 0; k < BEADS; k++) {
        const phase = (seconds * (0.5 + 1.4 * strength) + bond.id * 0.371 + k / BEADS) % 1;
        tmp.position.lerpVectors(from.at, to.at, phase);
        tmp.quaternion.identity();
        // it swells out of one cell and sinks into the other
        tmp.scale.setScalar(thick * (1.3 + 0.8 * strength) * Math.sin(Math.PI * phase));
        tmp.updateMatrix();
        this.beads.setMatrixAt(m, tmp.matrix);
        this.beads.setColorAt(m, color.setHSL(a.hue, 0.6, 0.74).multiplyScalar(shine * (1.1 + 0.5 * strength)));
        m++;
      }
    }
    this.sinew.count = n;
    this.beads.count = m;
    for (const mesh of [this.sinew, this.beads]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Bonds drawn in the last frame. */
  get drawn() {
    return this.sinew.count;
  }
}
