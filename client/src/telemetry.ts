/**
 * Tiny client telemetry. Each event is a GET to /t on the web service with the
 * details in the query string. Caddy logs only those requests to stdout as JSON,
 * so they show up in the web service's Railway logs (request.uri). No cookies,
 * no third party. Disable with ?telemetry=off.
 */
import { log } from './console/log';

const enabled = new URLSearchParams(location.search).get('telemetry') !== 'off' && !import.meta.env.DEV && !('CONTINUUM_OFFLINE' in window);
/** Whether events leave this page (not in `npm run dev`, nor with ?telemetry=off). */
export const telemetryOn = enabled;
const session = Math.random().toString(36).slice(2, 10);
const t0 = performance.now();

/** What each event means, for the client's own log (see console/log.ts). */
const WORDS: Record<string, (d: Record<string, unknown>) => string> = {
  live_connect: (d) => `Connecting to the live world at ${d.uri} (${d.db})…`,
  live_connected: (d) => `Connected in ${d.ms} ms. Waiting for the world…`,
  live_ready: (d) => `The world arrived in ${d.ms} ms: ${d.beings} beings.`,
  live_fail: (d) => `Could not reach the live world (${d.stage}, ${d.ms} ms): ${d.msg}`,
  mode: (d) => (d.kind === 'live' ? 'Watching the live world.' : `Running offline: the world is simulated in this tab${d.note ? ` (${d.note})` : ''}.`),
};

export function report(event: string, data: Record<string, unknown> = {}) {
  // errors reach the log through watchBrowserConsole
  try {
    const words = WORDS[event];
    if (words) log('system', words(data), { level: event === 'live_fail' ? 'warn' : 'info' });
  } catch { /* ignore */ }
  if (!enabled) return;
  // Telemetry must never break the caller, so nothing in here may throw.
  try {
    const q = new URLSearchParams({ e: event, s: session, t: String(Math.round(performance.now() - t0)) });
    for (const [k, v] of Object.entries(data)) q.set(k, typeof v === 'string' ? v : stringify(v));
    fetch(`/t?${q}`, { keepalive: true, cache: 'no-store' }).catch(() => {});
  } catch {
    /* ignore */
  }
}

function stringify(v: unknown): string {
  // SpacetimeDB returns u64 values such as row counts as BigInt, which JSON.stringify rejects.
  return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x)) ?? String(v);
}

export function watchErrors() {
  addEventListener('error', (e) => report('error', { msg: String(e.message).slice(0, 300), src: `${e.filename}:${e.lineno}` }));
  addEventListener('unhandledrejection', (e) => report('rejection', { msg: String(e.reason).slice(0, 300) }));
}
