/** Plain unit shapes, for the bench's rooms that draw a body as the physics sees it: a box or a ball for each part. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Shape } from '@sim';

const lathe = (profile: [number, number][], segments: number) =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/**
 * Unit shapes (they fill a 1 x 1 x 1 box, long axis +y), with every edge rounded.
 * A disc is thin along y; a blade is long along y, wide along x and thin along z.
 * Each comes fine and plain: small parts and the parts of big bodies are plain.
 */
function unitShapes(fine: boolean): Record<Shape, THREE.BufferGeometry> {
  const round = fine ? 12 : 7;
  const blade = lathe([[0, -0.5], [0.2, -0.42], [0.4, -0.18], [0.44, 0.04], [0.32, 0.28], [0.14, 0.44], [0, 0.5]], round);
  blade.scale(1, 1, 0.2);
  blade.computeVertexNormals();
  const shapes: Record<Shape, THREE.BufferGeometry> = {
    sphere: new THREE.SphereGeometry(0.5, fine ? 14 : 8, fine ? 10 : 6),
    cube: mergeVertices(new RoundedBoxGeometry(1, 1, 1, fine ? 3 : 1, 0.2)), // (it comes without an index; give it one so every shape merges and reshapes the same way)
    cone: lathe(fine
      ? [[0, -0.5], [0.36, -0.5], [0.47, -0.45], [0.5, -0.36], [0.44, -0.2], [0.3, 0.1], [0.17, 0.34], [0.09, 0.45], [0.03, 0.495], [0, 0.5]]
      : [[0, -0.5], [0.42, -0.47], [0.5, -0.36], [0.3, 0.1], [0.09, 0.45], [0, 0.5]], round),
    cylinder: lathe(fine
      ? [[0, -0.5], [0.36, -0.5], [0.46, -0.46], [0.5, -0.37], [0.5, 0.37], [0.46, 0.46], [0.36, 0.5], [0, 0.5]]
      : [[0, -0.5], [0.44, -0.47], [0.5, -0.37], [0.5, 0.37], [0.44, 0.47], [0, 0.5]], round),
    capsule: lathe(fine
      ? [[0, -0.5], [0.2, -0.475], [0.33, -0.41], [0.4, -0.3], [0.4, 0.3], [0.33, 0.41], [0.2, 0.475], [0, 0.5]]
      : [[0, -0.5], [0.3, -0.43], [0.4, -0.28], [0.4, 0.28], [0.3, 0.43], [0, 0.5]], round),
    disc: lathe([[0, -0.16], [0.3, -0.14], [0.45, -0.08], [0.5, 0], [0.45, 0.08], [0.3, 0.14], [0, 0.16]], fine ? 14 : 8),
    blade,
  };
  for (const g of Object.values(shapes)) g.deleteAttribute('uv');
  return shapes;
}
export const FINE = unitShapes(true);
