/**
 * How a raft is drawn (the rules are in sim/raft.ts). The cells are ordinary
 * bodies; what makes them a raft to the eye is drawn here.
 *
 *  - Bonds are cords of living tissue, as between a mother and her young: twisted,
 *    wet, waisted in the middle and leaning toward the lineage's colour. A
 *    well-fed raft's cords are flushed, a starving one's are grey. At night they
 *    glow faintly.
 *  - Shared energy shows: where one cell is fuller than its neighbour, swellings
 *    run along the cord from the fuller to the emptier, as a swallow goes down a
 *    throat, faster the bigger the difference.
 *
 * Every bond in the world is one instance of one mesh, and every bead one
 * instance of another: two draw calls however many rafts there are.
 */
import { kinTint } from './look/kin';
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
  const g = new THREE.CylinderGeometry(1, 1, 1, 6, 12, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i));
    // three strands wound round each other, that sway a little off the straight
    const k = (0.6 + 5 * y ** 4) * (1 + 0.28 * Math.cos(3 * a + y * 26)), sway = Math.cos(Math.PI * y);
    p.setXYZ(i, Math.cos(a) * k + sway * 0.9 * Math.sin(y * 9), y, Math.sin(a) * k + sway * 0.9 * Math.cos(y * 7));
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

export class RaftView {
  private sinew: THREE.InstancedMesh;
  private beads: THREE.InstancedMesh;
  private tissue: THREE.MeshStandardMaterial;
  private tmp = scratchObject();
  private dir = new THREE.Vector3();
  private color = new THREE.Color();
  private kin = new THREE.Color();
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    const tissue = this.tissue = new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0 });
    // (what glow it has is its own colour)
    tissue.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb;'); };
    this.sinew = new THREE.InstancedMesh(strand(), tissue, MAX_DRAWN);
    this.beads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), tissue, MAX_DRAWN * BEADS);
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
    this.tissue.emissive.setScalar(0.05 + 0.5 * (1 - daylight));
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
      this.sinew.setColorAt(n, color.setRGB(0.3, 0.13, 0.1).lerp(this.kin.setHSL(kinTint(a.hue), 0.45, 0.3), 0.45).multiplyScalar(0.45 + 0.75 * fed));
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
        tmp.scale.setScalar(thick * (1.2 + 0.6 * strength) * Math.sin(Math.PI * phase));
        tmp.updateMatrix();
        this.beads.setMatrixAt(m, tmp.matrix);
        this.beads.setColorAt(m, color.setRGB(0.5, 0.24, 0.17).lerp(this.kin.setHSL(kinTint(a.hue), 0.5, 0.42), 0.45));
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
