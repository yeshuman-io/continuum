/**
 * Memory: the few places a being remembers.
 *
 * A memory is a place with a meaning ("I fed well here", "something hunted me
 * here") and a strength that fades unless the place is confirmed again. A
 * being has only a handful of slots, so a new memory pushes out the faintest
 * one. Nothing here knows about the world: experiences are turned into
 * memories in mind.ts, and other systems may add their own kinds (a beacon
 * seen from afar, say) through `remember`.
 */

/** What a remembered place means to the one who remembers it. */
export const PLACE_KINDS = ['plenty', 'danger', 'home', 'work', 'beacon'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export interface Place {
  kind: PlaceKind;
  x: number; y: number; z: number;
  /** 0..1 when last confirmed: how good (or how bad) the place was. */
  strength: number;
  /** When it was last confirmed. */
  tick: number;
}

/** Places every being can hold without a mind of its own (see `mindOf` in mind.ts). */
export const FREE_SLOTS = 3;
/** Two memories of one kind this close together are the same place. */
export const SAME_PLACE = 10;
/** A memory fainter than this is gone. */
export const FORGOTTEN = 0.06;
/** Ticks for an unconfirmed memory to fade to half. Fear fades fastest; where one was born, slowest. */
export const HALF_LIFE: Record<PlaceKind, number> = { plenty: 6000, danger: 1800, home: 12000, work: 6000, beacon: 12000 };

/** How strongly a place is remembered now: its strength, faded by the time since it was last confirmed. */
export function vividness(p: Place, tick: number): number {
  return p.strength * 0.5 ** (Math.max(0, tick - p.tick) / HALF_LIFE[p.kind]);
}

/** The remembered place of this kind that a point belongs to, if any. */
export function placeNear(places: Place[], kind: PlaceKind, x: number, z: number, within = SAME_PLACE): Place | undefined {
  let best: Place | undefined, bestD = within;
  for (const p of places) {
    if (p.kind !== kind) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bestD) { best = p; bestD = d; }
  }
  return best;
}

/**
 * Commit a place to memory. A place already known is confirmed (and drifts
 * toward where it was met this time); otherwise it takes a free slot, or the
 * slot of the faintest memory if it is more vivid than that one.
 * Returns true when the set of remembered places changed (not for a mere confirmation).
 */
export function remember(places: Place[], slots: number, place: Place): boolean {
  const known = placeNear(places, place.kind, place.x, place.z);
  if (known) {
    known.x += (place.x - known.x) * 0.3;
    known.y += (place.y - known.y) * 0.3;
    known.z += (place.z - known.z) * 0.3;
    known.strength = Math.max(vividness(known, place.tick), place.strength);
    known.tick = place.tick;
    return false;
  }
  if (slots <= 0) return false;
  if (places.length < slots) {
    places.push({ ...place });
    return true;
  }
  let faintest = 0;
  for (let i = 1; i < places.length; i++) if (vividness(places[i], place.tick) < vividness(places[faintest], place.tick)) faintest = i;
  if (vividness(places[faintest], place.tick) >= place.strength) return false;
  places[faintest] = { ...place };
  return true;
}

/** Let go of what has faded away. Returns true if anything was forgotten. */
export function forget(places: Place[], tick: number): boolean {
  let gone = false;
  for (let i = places.length - 1; i >= 0; i--) {
    if (vividness(places[i], tick) >= FORGOTTEN) continue;
    places.splice(i, 1);
    gone = true;
  }
  return gone;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, Number(x) || 0));

/** Memories from any source (a saved row, an outside mind) made safe to use. */
export function sanitizePlaces(raw: unknown, slots: number): Place[] {
  if (!Array.isArray(raw)) return [];
  const out: Place[] = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object' || out.length >= slots) continue;
    const q = p as Partial<Place>;
    if (!(PLACE_KINDS as readonly unknown[]).includes(q.kind)) continue;
    if (![q.x, q.y, q.z, q.tick].every((n) => Number.isFinite(n))) continue;
    out.push({ kind: q.kind!, x: q.x!, y: q.y!, z: q.z!, strength: clamp01(q.strength!), tick: Math.max(0, Math.floor(q.tick!)) });
  }
  return out;
}
