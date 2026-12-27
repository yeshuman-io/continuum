/**
 * How fast the client is drawing. `begin` and `end` bracket one frame's work
 * (main.ts); everything else reads the numbers.
 */
const KEEP = 240;

export class Perf {
  /** The gap between the last frames, ms, oldest first (a ring: read with `gaps()`). */
  private gap = new Float32Array(KEEP);
  private work = new Float32Array(KEEP);
  private head = 0;
  private filled = 0;
  private last = 0;
  private started = 0;
  private tickAt = 0;
  private tickWas = -1;
  /** World ticks per second, measured over the last couple of seconds. */
  tickRate = 0;
  /** The gap before the frame being drawn now, or 0 when there is none to count (the first frame, or one after the tab was away). */
  private gapNow = 0;
  /** Who else wants every frame's gap and work (the telemetry beacon and `profile`, see frames.ts). */
  private sinks = new Set<(gap: number, work: number) => void>();

  /** Hear about every counted frame: its gap since the last one and this page's work in it, both ms. Returns a function that stops it. */
  watch(sink: (gap: number, work: number) => void): () => void {
    this.sinks.add(sink);
    return () => this.sinks.delete(sink);
  }

  constructor() {
    // a tab left in the background comes back with one enormous gap: not a slow frame
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { this.last = 0; });
  }

  /** Start of a frame, with the time the browser gave it. */
  begin(now: number) {
    this.gapNow = 0;
    if (this.last) {
      const gap = now - this.last;
      // (longer than this the machine slept, or the page was stopped)
      if (gap < 10_000) {
        this.gap[this.head] = gap;
        this.work[this.head] = 0;
        this.head = (this.head + 1) % KEEP;
        this.filled = Math.min(KEEP, this.filled + 1);
        this.gapNow = gap;
      }
    }
    this.last = now;
    this.started = performance.now();
  }

  /** End of the frame's own work (the script and the draw calls; not what the graphics card does afterwards). */
  end() {
    const work = performance.now() - this.started;
    if (this.filled) this.work[(this.head + KEEP - 1) % KEEP] = work;
    if (this.gapNow) for (const sink of this.sinks) sink(this.gapNow, work);
  }

  /** Call now and then with the world's tick, to measure how fast it advances. */
  sampleTick(tick: number, now: number) {
    if (this.tickWas < 0 || tick < this.tickWas) { this.tickWas = tick; this.tickAt = now; return; }
    const dt = now - this.tickAt;
    if (dt < 2000) return;
    this.tickRate = ((tick - this.tickWas) / dt) * 1000;
    this.tickWas = tick;
    this.tickAt = now;
  }

  /** The last frames' gaps in ms, oldest first. */
  gaps(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.filled; i++) out.push(this.gap[(this.head + KEEP - this.filled + i) % KEEP]);
    return out;
  }

  /** Over about the last second: frames a second, the usual and the worst gap between frames, and the work in a frame. */
  now(): { fps: number; ms: number; worst: number; work: number; frames: number } {
    let n = 0, sum = 0, worst = 0, work = 0;
    for (let i = 1; i <= this.filled && sum < 1000; i++) {
      const k = (this.head + KEEP - i) % KEEP;
      sum += this.gap[k];
      worst = Math.max(worst, this.gap[k]);
      work += this.work[k];
      n++;
    }
    if (!n) return { fps: 0, ms: 0, worst: 0, work: 0, frames: 0 };
    return { fps: (n / sum) * 1000, ms: sum / n, worst, work: work / n, frames: n };
  }

  /** Over everything remembered (a few seconds): the slowest hundredth of frames, as frames a second. */
  low(): number {
    const g = this.gaps().sort((a, b) => b - a);
    if (g.length < 20) return 0;
    const n = Math.max(1, Math.round(g.length / 100));
    let sum = 0;
    for (let i = 0; i < n; i++) sum += g[i];
    return 1000 / (sum / n);
  }
}

export const perf = new Perf();
