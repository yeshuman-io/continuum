/**
 * Randomness is injected everywhere so the same simulation code runs inside
 * SpacetimeDB (which supplies a deterministic `ctx.random`) and in the
 * browser's offline mode (which uses a seeded mulberry32).
 */
export type Rng = () => number; // uniform in [0, 1)

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const uniform = (rng: Rng, lo: number, hi: number) => lo + (hi - lo) * rng();

export function gauss(rng: Rng): number {
  // Box-Muller; avoid log(0).
  const u = Math.max(rng(), 1e-12);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

export function chance(rng: Rng, p: number): boolean {
  return rng() < p;
}

/** A seeded mulberry32 whose place in its stream can be read and set again (for rewinding a run). */
export interface ResumableRng extends Rng {
  state(): number;
  restore(state: number): void;
}

/** The same stream as `mulberry32(seed)`, resumable. */
export function resumable(seed: number): ResumableRng {
  let a = seed >>> 0;
  const rng = (() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as ResumableRng;
  rng.state = () => a;
  rng.restore = (s: number) => { a = s >>> 0; };
  return rng;
}
