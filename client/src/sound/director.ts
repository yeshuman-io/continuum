/**
 * Which music plays when. The director looks at where you are and what is
 * near, and picks a cue; it knows nothing about sound. Its rules:
 *
 * - What is happening beats where you are, and where you are beats the hour.
 * - A cue about something (a structure, an Emergent, the dawn) is spent after
 *   a while, and does not come back for that thing until much later.
 * - Music that never stops is not heard, so the wandering music rests, and
 *   the world is left to its own sounds.
 */
import type { CueName } from './cues';

export interface Scene {
  /** Metres to the nearest Made, and which it is. */
  made?: { id: number; far: number };
  /** The nearest finished structure worth stopping for, and how grand it is, 0..1. */
  great?: { id: number; grand: number };
  /** The Emergent being watched, ridden with, or stood beside. */
  kin?: { id: number; song: readonly number[] };
  /** Metres under the surface; 0 in the air. */
  deep: number;
  flying: boolean;
  /** The time of day, 0..1 from midnight. */
  hour: number;
  night: boolean;
}

export interface Wish { cue: CueName; /** What it is about. */ about: string; intensity?: number; song?: readonly number[] }

/** How long a cue may play for one thing, and how long before that thing may have it again, in seconds. */
const LASTS: Record<CueName, [long: number, again: number]> = {
  danger: [70, 120], monument: [80, 900], kin: [90, 240], deep: [140, 80], flight: [120, 60], dawn: [50, 420], night: [80, 300], explore: [150, 85],
};
/** After a cue has had its time, the same kind of cue waits this long even for something new, in seconds. */
const KIND_RESTS = 150;
/** A cue is not cut short before this many seconds, except by danger. */
const SETTLED = 24;

/** Everything the scene could call for, the most pressing first. */
export function wishes(s: Scene): Wish[] {
  const w: Wish[] = [];
  if (s.made && s.made.far < 26) w.push({ cue: 'danger', about: `made ${s.made.id}`, intensity: 0.45 + 0.55 * Math.min(1, Math.max(0, (26 - s.made.far) / 18)) });
  if (s.great) w.push({ cue: 'monument', about: `site ${s.great.id}`, intensity: 0.45 + 0.55 * s.great.grand });
  if (s.kin) w.push({ cue: 'kin', about: `being ${s.kin.id}`, song: s.kin.song });
  if (s.deep > 2) w.push({ cue: 'deep', about: 'deep' });
  if (s.flying) w.push({ cue: 'flight', about: 'flight' });
  if (s.hour > 0.21 && s.hour < 0.33) w.push({ cue: 'dawn', about: 'dawn' });
  if (s.night) w.push({ cue: 'night', about: 'night' });
  w.push({ cue: 'explore', about: 'explore' });
  return w;
}

export class Director {
  playing: Wish | undefined;
  private since = -Infinity;
  /** Until when each thing has had its music. */
  private readonly spent = new Map<string, number>();

  /** What should be playing at `t` seconds: a cue, or nothing. */
  choose(s: Scene, t: number): Wish | undefined {
    const now = this.playing, held = t - this.since;
    for (const [k, until] of this.spent) if (until <= t) this.spent.delete(k);
    if (now && held > LASTS[now.cue][0] && !this.spent.has(now.about)) {
      this.spent.set(now.about, t + LASTS[now.cue][1]);
      // where structures stand side by side, one must not hand its music straight to the next
      this.spent.set(now.cue, t + Math.min(KIND_RESTS, LASTS[now.cue][1]));
    }
    const want = wishes(s).find((w) => !this.spent.has(w.about) && !this.spent.has(w.cue));
    if (want?.about === now?.about) return (this.playing = want); // the same, perhaps stronger
    if (now && !this.spent.has(now.about) && held < SETTLED && want?.cue !== 'danger') return now;
    this.since = t;
    return (this.playing = want);
  }
}
