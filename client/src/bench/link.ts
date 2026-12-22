/**
 * Bench links: everything needed to show someone else exactly what is on the bench, packed into the
 * part of the address after `#`. A genome is JSON, squeezed with deflate and written in URL-safe base64:
 * a 64-part body comes to about a kilobyte.
 *
 *   /bench.html#g=<packed genome>&stage=all&light=day&seed=7
 *   /bench.html#bestiary=Crawler
 *   /bench.html#being=1234          (read from the live world's database)
 */
import type { Genome } from '@sim';

export type StageView = 'all' | '0' | '1' | '2' | '3';
export type LightView = 'day' | 'night' | 'deep';

export interface BenchState {
  genome?: Genome;
  bestiary?: string;
  being?: number;
  stage: StageView;
  light: LightView;
  /** Seeds the litter, so the same link shows the same twelve children. */
  seed: number;
  /** Which room is open. */
  room?: 'studio' | 'tanks' | 'lab' | 'pool' | 'walk';
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function squeeze(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return b64(new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function unsqueeze(packed: string): Promise<string> {
  const stream = new Blob([unb64(packed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

/** A genome packed for a link: also used by the game's inspector to open a being on the bench. */
export const packGenome = (g: Genome) => squeeze(JSON.stringify(g));

export async function writeHash(s: BenchState): Promise<string> {
  const parts: string[] = [];
  if (s.genome) parts.push(`g=${await packGenome(s.genome)}`);
  parts.push(`stage=${s.stage}`, `light=${s.light}`, `seed=${s.seed}`);
  if (s.room && s.room !== 'studio') parts.push(`room=${s.room}`);
  return `#${parts.join('&')}`;
}

export async function readHash(hash: string): Promise<Partial<BenchState>> {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const out: Partial<BenchState> = {};
  const g = p.get('g');
  if (g) {
    try { out.genome = JSON.parse(await unsqueeze(g)) as Genome; } catch { /* a broken link: start from the default */ }
  }
  const bestiary = p.get('bestiary');
  if (bestiary) out.bestiary = bestiary;
  const being = Number(p.get('being'));
  if (Number.isInteger(being) && being > 0) out.being = being;
  const stage = p.get('stage');
  if (stage && ['all', '0', '1', '2', '3'].includes(stage)) out.stage = stage as StageView;
  const light = p.get('light');
  if (light && ['day', 'night', 'deep'].includes(light)) out.light = light as LightView;
  const room = p.get('room');
  if (room && ['tanks', 'lab', 'pool', 'walk'].includes(room)) out.room = room as BenchState['room'];
  const seed = Number(p.get('seed'));
  if (Number.isInteger(seed)) out.seed = seed;
  return out;
}
