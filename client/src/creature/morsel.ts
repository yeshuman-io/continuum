/** What Emergents eat: a soft, lumpy, half-clear bud, adrift in the world or held in a grip. */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const MORSEL = (() => {
  const round = new THREE.IcosahedronGeometry(0.2, 2);
  round.deleteAttribute('uv');
  round.deleteAttribute('normal');
  const g = mergeVertices(round), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // lobes, as a raspberry has, and a dimple where it broke off
    const k = 1 + 0.16 * Math.sin(v.x * 34 + 1) * Math.sin(v.y * 31) * Math.sin(v.z * 36 + 2) * 2 - 0.35 * Math.exp(-(((v.y - 0.2) / 0.06) ** 2));
    p.setXYZ(i, v.x * k, v.y * k * 1.12, v.z * k);
  }
  g.computeVertexNormals();
  return g;
})();

/** Its skin: light comes through its edge, and it keeps a little of its own for the dark. */
export function morselMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0x93a03a, emissive: 0x8fb23a, roughness: 0.22 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat edge = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 1.8);\ndiffuseColor.rgb *= 0.55 + 0.6 * edge;\ntotalEmissiveRadiance *= 0.05 + 0.3 * edge;');
  };
  return m;
}
