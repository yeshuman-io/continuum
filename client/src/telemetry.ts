/**
 * Tiny client telemetry. Each event is a GET to /t on the web service with the
 * details in the query string. Caddy logs only those requests to stdout as JSON,
 * so they show up in the web service's Railway logs (request.uri). No cookies,
 * no third party. Disable with ?telemetry=off.
 */
const enabled = new URLSearchParams(location.search).get('telemetry') !== 'off' && !import.meta.env.DEV;
const session = Math.random().toString(36).slice(2, 10);
const t0 = performance.now();

export function report(event: string, data: Record<string, unknown> = {}) {
  if (!enabled) return;
  const q = new URLSearchParams({ e: event, s: session, t: String(Math.round(performance.now() - t0)) });
  for (const [k, v] of Object.entries(data)) q.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  fetch(`/t?${q}`, { keepalive: true, cache: 'no-store' }).catch(() => {});
}

export function watchErrors() {
  addEventListener('error', (e) => report('error', { msg: String(e.message).slice(0, 300), src: `${e.filename}:${e.lineno}` }));
  addEventListener('unhandledrejection', (e) => report('rejection', { msg: String(e.reason).slice(0, 300) }));
}
