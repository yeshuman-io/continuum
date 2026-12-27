/**
 * Frame-rate telemetry, for working out how the game runs on other people's
 * machines (docs/world/TELEMETRY.md).
 *
 * - The beacon: once a minute each open page sends one `frames` event to /t
 *   (telemetry.ts) with its frame rate, frame-time percentiles, this page's own
 *   work, draw calls, resolution and graphics card.
 * - `profile`: the console command records every frame for a while (30 s unless
 *   told otherwise) and sends it all, in parts, as `profile` and `profile_frames`
 *   events under one short id. scripts/telemetry.mjs puts the parts back together.
 *
 * Only technical numbers: no names, no input, nothing typed.
 */
import type { DishView } from '../render';
import type { WorldSource } from '../source';
import { report, telemetryOn } from '../telemetry';
import type { WayfarerControl } from '../wayfarer';
import { bodyWork } from '../bodies';
import { perf } from './perf';

export interface FrameWorld {
  view: DishView;
  source: WorldSource;
  wayfarer: WayfarerControl;
}

/** The graphics card and screen, as the browser tells them. Asked once. */
let device: Record<string, string | number> | undefined;
export function deviceInfo(view: DishView): Record<string, string | number> {
  if (device) return device;
  const gl = view.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const nav = navigator as Navigator & { deviceMemory?: number };
  device = {
    gpu: String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).slice(0, 160),
    vendor: String(dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)).slice(0, 60),
    screen: `${screen.width}x${screen.height}`,
    dpr: round(devicePixelRatio, 2),
    cores: navigator.hardwareConcurrency ?? 0,
    mem: nav.deviceMemory ?? 0,
  };
  return device;
}

export interface FrameSummary {
  frames: number;
  /** Seconds of frames counted (the sum of the gaps). */
  secs: number;
  fps: number;
  /** Gap between frames, ms: middle, 95th and 99th hundredth, and the worst. */
  p50: number;
  p95: number;
  p99: number;
  worst: number;
  /** This page's own work in a frame, ms: on average and the 95th hundredth. */
  work: number;
  work95: number;
  /** Share of frames slower than 33 ms (under 30 a second). */
  slow: number;
  /** Frames longer than 100 ms: hitches a player feels. */
  hitches: number;
}

export function summarise(gaps: ArrayLike<number>, works: ArrayLike<number>): FrameSummary {
  const n = gaps.length;
  if (!n) return { frames: 0, secs: 0, fps: 0, p50: 0, p95: 0, p99: 0, worst: 0, work: 0, work95: 0, slow: 0, hitches: 0 };
  const g = Float64Array.from(gaps).sort();
  const w = Float64Array.from(works).sort();
  let sum = 0, wsum = 0, slow = 0, hitches = 0;
  for (let i = 0; i < n; i++) {
    sum += g[i];
    wsum += w[i];
    if (g[i] > 33.4) slow++;
    if (g[i] > 100) hitches++;
  }
  const at = (a: Float64Array, q: number) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
  return {
    frames: n, secs: round(sum / 1000, 1), fps: round((n / sum) * 1000, 1),
    p50: round(at(g, 0.5), 1), p95: round(at(g, 0.95), 1), p99: round(at(g, 0.99), 1), worst: round(g[n - 1], 1),
    work: round(wsum / n, 2), work95: round(at(w, 0.95), 2), slow: round(slow / n, 3), hitches,
  };
}

/** What the page is drawing right now: the cost of a frame and how many pixels. */
function scene(w: FrameWorld) {
  const d = w.view.drawStats();
  let beings = 0;
  for (const _b of w.source.beings()) beings++;
  return { calls: d.calls, tris: d.triangles, w: d.width, h: d.height, pr: round(w.view.drawnPixelRatio, 2), prMax: round(w.view.pixelRatio, 2), beings, cam: w.wayfarer.mode };
}

const BEACON_FIRST_MS = 20_000;
const BEACON_EVERY_MS = 60_000;

/** Send a `frames` event once a minute while the page is open (none for a minute the tab spent hidden). */
export function startBeacon(w: FrameWorld): void {
  let gaps: number[] = [], works: number[] = [];
  let n = 0, draw = 0, since = performance.now(), was = { ...bodyWork };
  perf.watch((gap, work) => {
    if (gaps.length < 20_000) { gaps.push(gap); works.push(work); draw += w.view.drawMs; }
  });
  const send = () => {
    const s = summarise(gaps, works);
    // what went on bodies since the last beacon, and what they hold now
    const now = performance.now(), b = w.view.bodyStats(), per = 1000 / Math.max(1, now - since);
    const extra = {
      draw: round(draw / Math.max(1, gaps.length), 2), built: round((bodyWork.built - was.built) * per, 2), buildMs: round((bodyWork.ms - was.ms) * per, 1),
      repacks: bodyWork.repacks - was.repacks, fine: b.fine, bodyMb: round(b.mb, 0),
      heap: round(((performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1e6, 0),
    };
    gaps = []; works = []; draw = 0; since = now; was = { ...bodyWork };
    if (s.frames < 2) return; // hidden, or not drawing
    try {
      report('frames', { n: n++, mode: w.source.kind, ...s, ...extra, ...scene(w), ...deviceInfo(w.view) });
    } catch { /* telemetry must never break the game */ }
  };
  setTimeout(() => { send(); setInterval(send, BEACON_EVERY_MS); }, BEACON_FIRST_MS);
}

/** One second of a profile: what was being drawn and where the wayfarer was. */
export interface ProfileSecond {
  t: number;
  frames: number;
  calls: number;
  tris: number;
  pr: number;
  beings: number;
  cam: string;
  x: number;
  y: number;
  z: number;
}

export interface Profile {
  id: string;
  at: string;
  mode: string;
  summary: FrameSummary;
  device: Record<string, string | number>;
  start: ReturnType<typeof scene>;
  seconds: ProfileSecond[];
  /** Every frame's gap and this page's work in it, ms. */
  gaps: number[];
  works: number[];
}

/** Frames sent in one `profile_frames` event: keeps each request a few KB. */
const FRAMES_PER_PART = 400;

export class Profiler {
  running: { stop: () => void; until: number } | null = null;
  last: Profile | null = null;

  constructor(private w: FrameWorld) {}

  /** Record every frame for `secs` seconds (or until `stop`), then hand back the profile. */
  record(secs: number): Promise<Profile> {
    if (this.running) return Promise.reject(new Error('A profile is already being recorded.'));
    const w = this.w;
    const gaps: number[] = [], works: number[] = [];
    const seconds: ProfileSecond[] = [];
    const start = scene(w);
    const t0 = performance.now();
    let framesThisSecond = 0;
    const unwatch = perf.watch((gap, work) => { gaps.push(round(gap, 1)); works.push(round(work, 1)); framesThisSecond++; });
    const sample = () => {
      const s = scene(w), b = w.wayfarer.body;
      seconds.push({ t: Math.round((performance.now() - t0) / 1000), frames: framesThisSecond, calls: s.calls, tris: s.tris, pr: s.pr, beings: s.beings, cam: s.cam, x: Math.round(b.x), y: Math.round(b.y), z: Math.round(b.z) });
      framesThisSecond = 0;
    };
    return new Promise((resolve) => {
      const tick = setInterval(sample, 1000);
      const finish = () => {
        clearInterval(tick);
        clearTimeout(timer);
        unwatch();
        this.running = null;
        const profile: Profile = {
          id: Math.random().toString(36).slice(2, 8), at: new Date().toISOString(), mode: w.source.kind,
          summary: summarise(gaps, works), device: deviceInfo(w.view), start, seconds, gaps, works,
        };
        this.last = profile;
        resolve(profile);
      };
      const timer = setTimeout(finish, secs * 1000);
      this.running = { stop: finish, until: t0 + secs * 1000 };
    });
  }

  /** Send a profile to the logs, in parts. Resolves with how many parts were sent (0 when telemetry is off here). */
  async upload(p: Profile): Promise<number> {
    if (!telemetryOn) return 0;
    const parts = Math.ceil(p.gaps.length / FRAMES_PER_PART);
    report('profile', {
      id: p.id, at: p.at, mode: p.mode, parts, ...p.summary, ...p.device,
      start: p.start, sec: p.seconds.map((s) => [s.t, s.frames, s.calls, s.tris, s.pr, s.beings, s.cam, s.x, s.y, s.z].join(':')).join(' '),
    });
    for (let i = 0; i < parts; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const from = i * FRAMES_PER_PART, to = from + FRAMES_PER_PART;
      report('profile_frames', { id: p.id, part: i, of: parts, g: p.gaps.slice(from, to).join('_'), w: p.works.slice(from, to).join('_') });
    }
    return parts;
  }
}

function round(v: number, places: number): number {
  const k = 10 ** places;
  return Math.round(v * k) / k;
}
