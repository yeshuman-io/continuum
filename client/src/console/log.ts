/**
 * The client's own log: a short memory of what happened in this tab, kept
 * whether or not the console is open. Anything may write to it; the console
 * (console/index.ts) shows it.
 *
 *   system   this client: how it connected, warnings, errors
 *   world    the world's chronicle, as it arrives
 *   you      what your wayfarer did and was told
 *   console  commands typed into the console, and their answers
 */
export type Channel = 'system' | 'world' | 'you' | 'console';
export type Level = 'info' | 'warn' | 'error' | 'echo';

export interface Line {
  n: number;
  /** Wall-clock time, ms. */
  at: number;
  channel: Channel;
  level: Level;
  text: string;
  /** A being this line is about: clicking the line picks it. */
  being?: number;
  /** A lineage colour (0..1) to mark the line with. */
  hue?: number;
  /** The chronicle's kind (organ, predation, building…), for colouring. */
  kind?: string;
}

const KEEP = 600;
const lines: Line[] = [];
const listeners = new Set<(line: Line | null) => void>();
let count = 0;

export function log(channel: Channel, text: string, extra: Partial<Pick<Line, 'level' | 'being' | 'hue' | 'kind'>> = {}): Line {
  const line: Line = { n: ++count, at: Date.now(), channel, level: 'info', text, ...extra };
  lines.push(line);
  if (lines.length > KEEP) lines.splice(0, lines.length - KEEP);
  for (const f of listeners) f(line);
  return line;
}

export const logLines = (): readonly Line[] => lines;

export function clearLog() {
  lines.length = 0;
  for (const f of listeners) f(null);
}

/** Called with each new line, and with null when the log is cleared. */
export function onLog(f: (line: Line | null) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

function words(args: unknown[]): string {
  return args.map((a) => {
    if (typeof a === 'string') return a;
    if (a instanceof Error) return a.message;
    try { return JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) ?? String(a); } catch { return String(a); }
  }).join(' ').slice(0, 600);
}

/** Copy the browser console's warnings and errors, and anything uncaught, into the log. */
export function watchBrowserConsole() {
  for (const level of ['warn', 'error'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      try { log('system', words(args), { level }); } catch { /* the log must never break the caller */ }
    };
  }
  addEventListener('error', (e) => log('system', `${e.message}${e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : ''}`, { level: 'error' }));
  addEventListener('unhandledrejection', (e) => log('system', `Unhandled: ${words([e.reason])}`, { level: 'error' }));
}
