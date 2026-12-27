/**
 * A body's points as the graphics card keeps them: whole numbers of 8 and 16 bits instead of 32-bit ones, 80 bytes a
 * point instead of 152, since there are over a million points in a world's worth of bodies.
 */
import * as THREE from 'three';
import { FORM, type FormName } from './form';

/** Largest value that motions, resting places and hinges are kept to (metres, radians): 1 part in 32,767 of it is their precision. */
export const PACK = 32;
const TURN = Math.PI * 2;

/** The attributes as packed: how many numbers each point has, of which kind, and what 1 stands for. */
const KEPT: Record<string, { size: number; as: typeof Int16Array | typeof Int8Array | typeof Uint16Array | typeof Uint8Array; one: number }> = {
  normal: { size: 4, as: Int16Array, one: 1 }, color: { size: 4, as: Uint16Array, one: 1 },
  aTissue: { size: 4, as: Int16Array, one: PACK }, aAnim: { size: 4, as: Int16Array, one: PACK }, aAxis: { size: 4, as: Int8Array, one: 1 }, aSwing: { size: 4, as: Int16Array, one: PACK },
  aWave: { size: 4, as: Int16Array, one: PACK }, aWaveDir: { size: 4, as: Int8Array, one: 1 }, aRest: { size: 4, as: Int16Array, one: PACK }, aCover: { size: 4, as: Uint8Array, one: 1 },
};
const TOP = new Map<unknown, number>([[Int16Array, 32767], [Int8Array, 127], [Uint16Array, 65535], [Uint8Array, 255]]);

/** Pack a body's points. The softness of its tissue rides as the fourth number of aTissue. */
export function pack(data: Record<FormName, Float32Array>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = data.position.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
  // (a phase means the same a whole turn on)
  for (let i = 0; i < n; i++) { data.aAnim[i * 4 + 1]! %= TURN; data.aWave[i * 4 + 2]! %= TURN; }
  for (const [name, { size, as, one }] of Object.entries(KEPT)) {
    const from = data[name as FormName], had = FORM[name as FormName], top = TOP.get(as)!, least = as === Uint16Array || as === Uint8Array ? 0 : -top, k = top / one, to = new as(n * size);
    for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) {
      const v = c < had ? from[i * had + c]! * k : name === 'aTissue' ? data.aSoft[i]! * k : name === 'color' ? top : 0;
      to[i * size + c] = Math.max(least, Math.min(top, Math.round(v)));
    }
    g.setAttribute(name, new THREE.BufferAttribute(to, size, true));
  }
  return g;
}
