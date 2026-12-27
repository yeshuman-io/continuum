/** Grows bodies in full detail (flesh.ts) off the page's thread, one at a time: each takes half a second or more. */
import type { Genome } from '@sim';
import { fleshGeometry } from './creature/flesh';

export interface ToFlesh { key: string; genome: Genome; stage: number }
export interface FromFlesh { key: string; attributes: Record<string, { array: Float32Array; size: number }>; index: Uint32Array; low: number; hide: number; centre: [number, number, number]; radius: number; error?: string }

const post = postMessage as (m: FromFlesh, transfer: Transferable[]) => void;
onmessage = (e: MessageEvent<ToFlesh>) => {
  const { key, genome, stage } = e.data;
  try {
    const g = fleshGeometry(genome, stage), attributes: FromFlesh['attributes'] = {};
    for (const [name, a] of Object.entries(g.attributes)) attributes[name] = { array: a.array as Float32Array, size: a.itemSize };
    const index = Uint32Array.from(g.index!.array), ball = g.boundingSphere!;
    post({ key, attributes, index, low: g.userData.low as number, hide: g.userData.hide as number, centre: ball.center.toArray(), radius: ball.radius }, [index.buffer, ...Object.values(attributes).map((a) => a.array.buffer as ArrayBuffer)]);
  } catch (err) {
    post({ key, attributes: {}, index: new Uint32Array(), low: 0, hide: 0, centre: [0, 0, 0], radius: 0, error: String(err) }, []);
  }
};
