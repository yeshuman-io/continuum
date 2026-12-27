/** Grows bodies (flesh.ts) off the page's thread, one at a time: from about 20 ms for one seen from afar to half a second for one in full detail. */
import type * as THREE from 'three';
import { setGrantKinds, type Genome, type GrantKind } from '@sim';
import { fleshGeometry } from './flesh';

/** `kinds` are the organs the world has granted: a worker has its own copy of the rules, and they decide how those look. */
export interface ToFlesh { key: string; genome: Genome; stage: number; cells: number; kinds: GrantKind[] }
type Numbers = Float32Array | Int16Array | Int8Array | Uint16Array | Uint8Array;
type Triple = [number, number, number];
export interface Shape {
  attributes: Record<string, { array: Numbers; size: number; normalized: boolean }>; index: Uint32Array;
  low: number; hide: number; grip?: Triple; centre: Triple; radius: number; box: [Triple, Triple]; coat?: Shape;
}
export interface FromFlesh { key: string; shape?: Shape; error?: string }

function message(g: THREE.BufferGeometry, hand: Transferable[]): Shape {
  const attributes: Shape['attributes'] = {}, index = g.index!.array as Uint32Array, ball = g.boundingSphere!, coat = g.userData.coat as THREE.BufferGeometry | undefined;
  for (const [name, a] of Object.entries(g.attributes)) {
    attributes[name] = { array: a.array as Numbers, size: a.itemSize, normalized: a.normalized };
    hand.push(a.array.buffer as ArrayBuffer);
  }
  hand.push(index.buffer);
  return {
    attributes, index, low: g.userData.low as number, hide: g.userData.hide as number, grip: (g.userData.grip as THREE.Vector3 | undefined)?.toArray(), centre: ball.center.toArray(), radius: ball.radius,
    box: [g.boundingBox!.min.toArray(), g.boundingBox!.max.toArray()], coat: coat && message(coat, hand),
  };
}

const post = postMessage as (m: FromFlesh, transfer: Transferable[]) => void;
onmessage = (e: MessageEvent<ToFlesh>) => {
  const { key, genome, stage, cells, kinds } = e.data;
  try {
    setGrantKinds(kinds);
    const hand: Transferable[] = [], shape = message(fleshGeometry(genome, stage, cells), hand);
    post({ key, shape }, hand);
  } catch (err) {
    post({ key, error: String(err) }, []);
  }
};
