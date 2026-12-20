/**
 * How hard the world's server is working.
 *
 * In the live world the numbers are the server's own: SpacetimeDB publishes
 * its measurements as text at /v1/metrics (how long each reducer took, how
 * late scheduled ones started, bytes sent and written, memory), and any
 * browser may read them. Most are running totals since the server started, so
 * two readings a few seconds apart give what happened in between.
 *
 * Offline the "server" is this tab, and the only cost is the simulation's own
 * steps, which LocalSource times (all the steps of one real tick together, so
 * a faster speed shows as a dearer tick).
 *
 * The figure that matters most is the tick's time against its budget. The
 * world is meant to tick every TICK_SECONDS, and one tick must finish before
 * the next can start: while a tick takes less than that the world keeps its
 * pace, and once it takes more, ticks start late and the whole world slows.
 */
import { MAX_BEINGS, MAX_FOOD, MAX_LAND_BEINGS, MAX_MONUMENTS, MAX_PIECES, MAX_SITES, onLand, TICK_SECONDS } from '@sim';
import type { WorldSource } from '../source';

/** What a tick may cost, in ms, before the world can no longer keep its pace. */
export const TICK_BUDGET = TICK_SECONDS * 1000;

export interface Load {
  /** When it was read (wall clock, ms). */
  at: number;
  /** The seconds these figures are averaged over; 0 means since the server started. */
  span: number;
  /** Mean time to carry out one tick, ms (with sending the changes to players, on the live server). */
  tickMs: number;
  /** Ticks carried out a second (0 until there are two readings). */
  pace: number;
  /** Ticks since the server started (or since this tab did). */
  ticks: number;
  // ---- the live server only
  /** No tick in the span took longer than this, ms. */
  underMs?: number;
  /** How long after it was due a tick started, ms. */
  lateMs?: number;
  /** Players connected. */
  clients?: number;
  /** Bytes a second sent to players, and written to the database. */
  sent?: number;
  written?: number;
  /** Size of the commit log on disk, bytes. */
  log?: number;
  /** Memory the server holds, and the module's own script heap against its limit, bytes. */
  memory?: number;
  heap?: number;
  heapLimit?: number;
  /** Messages waiting to go out to players. */
  queue?: number;
}

/** Running totals, as read. */
interface Raw {
  at: number;
  tickSum: number; tickCount: number;
  buckets: [number, number][];
  lateSum: number; lateCount: number;
  /** Bytes sent to players and written to the database so far (the live server only). */
  sent?: number; written?: number;
  clients?: number; log?: number; memory?: number; heap?: number; heapLimit?: number; queue?: number;
}

/** Pick the figures we use out of the server's metrics text. `identity` is the database's, in hex. */
export function readMetrics(text: string, identity: string, at: number): Raw {
  const raw: Raw = { at, tickSum: 0, tickCount: 0, buckets: [], lateSum: 0, lateCount: 0 };
  for (const line of text.split('\n')) {
    if (!line || line.charCodeAt(0) === 35) continue; // a comment
    const brace = line.indexOf('{');
    if (brace < 0) continue;
    const name = line.slice(0, brace);
    if (!WANTED.has(name)) continue;
    const labels = line.slice(brace + 1, line.lastIndexOf('}'));
    const value = Number(line.slice(line.lastIndexOf(' ') + 1));
    if (!Number.isFinite(value)) continue;
    if (name === 'jemalloc_resident_bytes') { raw.memory = value; continue; } // the whole server, not one database
    if (!labels.includes(identity)) continue;
    const tick = labels.includes('reducer="tick"') || labels.includes('function="tick"');
    switch (name) {
      case 'spacetime_reducer_plus_query_duration_sec_sum': if (tick) raw.tickSum = value; break;
      case 'spacetime_reducer_plus_query_duration_sec_count': if (tick) raw.tickCount = value; break;
      case 'spacetime_reducer_plus_query_duration_sec_bucket': {
        const le = /le="([^"]+)"/.exec(labels)?.[1];
        if (tick && le) raw.buckets.push([le === '+Inf' ? Infinity : Number(le), value]);
        break;
      }
      case 'spacetime_scheduled_function_delay_seconds_sum': if (tick) raw.lateSum = value; break;
      case 'spacetime_scheduled_function_delay_seconds_count': if (tick) raw.lateCount = value; break;
      case 'spacetime_num_bytes_sent_to_clients_total': raw.sent = (raw.sent ?? 0) + value; break;
      case 'spacetime_num_bytes_written_total': raw.written = (raw.written ?? 0) + value; break;
      case 'spacetime_worker_connected_clients': raw.clients = value; break;
      case 'spacetime_message_log_size_bytes': raw.log = value; break;
      case 'spacetime_worker_v8_used_heap_size_bytes': raw.heap = value; break;
      case 'spacetime_worker_v8_heap_size_limit_bytes': raw.heapLimit = value; break;
      case 'spacetime_total_outgoing_queue_length': raw.queue = value; break;
    }
  }
  raw.buckets.sort((a, b) => a[0] - b[0]);
  return raw;
}

const WANTED = new Set([
  'spacetime_reducer_plus_query_duration_sec_sum', 'spacetime_reducer_plus_query_duration_sec_count', 'spacetime_reducer_plus_query_duration_sec_bucket',
  'spacetime_scheduled_function_delay_seconds_sum', 'spacetime_scheduled_function_delay_seconds_count',
  'spacetime_num_bytes_sent_to_clients_total', 'spacetime_num_bytes_written_total', 'spacetime_worker_connected_clients',
  'spacetime_message_log_size_bytes', 'jemalloc_resident_bytes', 'spacetime_worker_v8_used_heap_size_bytes',
  'spacetime_worker_v8_heap_size_limit_bytes', 'spacetime_total_outgoing_queue_length',
]);

/** What happened between two readings (or, with no earlier one, the averages since the server started). */
export function loadBetween(before: Raw | undefined, now: Raw): Load {
  // totals that went backwards mean the server restarted in between
  const prev = before && before.tickCount <= now.tickCount && now.at > before.at ? before : undefined;
  const span = prev ? (now.at - prev.at) / 1000 : 0;
  const ticks = now.tickCount - (prev?.tickCount ?? 0);
  const late = now.lateCount - (prev?.lateCount ?? 0);
  let underMs: number | undefined;
  for (const [le, count] of now.buckets) {
    const was = prev?.buckets.find((b) => b[0] === le)?.[1] ?? 0;
    if (ticks > 0 && count - was >= ticks) { underMs = le * 1000; break; }
  }
  return {
    at: now.at, span, ticks: now.tickCount,
    tickMs: ticks > 0 ? ((now.tickSum - (prev?.tickSum ?? 0)) / ticks) * 1000 : 0,
    pace: prev ? ticks / span : 0,
    underMs,
    lateMs: late > 0 ? ((now.lateSum - (prev?.lateSum ?? 0)) / late) * 1000 : undefined,
    sent: rate(prev?.sent, now.sent, span),
    written: rate(prev?.written, now.written, span),
    clients: now.clients, log: now.log, memory: now.memory, heap: now.heap, heapLimit: now.heapLimit, queue: now.queue,
  };
}

/** How fast a running total grew, per second, if it is known at both ends. */
function rate(before: number | undefined, now: number | undefined, span: number): number | undefined {
  return before === undefined || now === undefined || span <= 0 ? undefined : Math.max(0, now - before) / span;
}

/** Reads the server's load now and then, and remembers the last few minutes of it. */
export class ServerWatch {
  latest?: Load;
  /** Oldest first. */
  readonly history: Load[] = [];
  /** Why the last reading failed, if it did. */
  error?: string;
  /** Called with each new reading. */
  onLoad: (load: Load) => void = () => {};
  private raw?: Raw;
  private identity?: string;
  private busy = false;

  /** `live`: where the live server answers over HTTP, and the database's name. Without it the source's own step times are used. */
  constructor(private source: WorldSource, private live?: { base: string; db: string }) {}

  get remote() {
    return !!this.live;
  }

  async poll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const raw = this.live ? await this.readServer(this.live) : this.readTab();
      if (!raw) return;
      const load = loadBetween(this.raw, raw);
      // two readings too close together say nothing new
      if (this.raw && load.span > 0 && load.span < 1) return;
      this.raw = raw;
      this.error = undefined;
      if (!load.ticks) return;
      this.latest = load;
      this.history.push(load);
      if (this.history.length > 240) this.history.shift();
      this.onLoad(load);
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
    }
  }

  private async readServer(live: { base: string; db: string }): Promise<Raw> {
    if (!this.identity) {
      const res = await fetch(`${live.base}/v1/database/${live.db}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`the server answered ${res.status} when asked about the database`);
      const info = (await res.json()) as { database_identity?: { __identity__?: string } };
      const id = info.database_identity?.__identity__?.replace(/^0x/, '');
      if (!id) throw new Error('the server did not say which database this is');
      this.identity = id;
    }
    const res = await fetch(`${live.base}/v1/metrics`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`the server answered ${res.status} when asked for its measurements`);
    return readMetrics(await res.text(), this.identity, Date.now());
  }

  private readTab(): Raw | undefined {
    const cost = this.source.cost?.();
    if (!cost) return undefined;
    return { at: Date.now(), tickSum: cost.ms / 1000, tickCount: cost.steps, buckets: [], lateSum: 0, lateCount: 0 };
  }
}

// ------------------------------------------------------------------ in words

const n0 = (v: number) => Math.round(v).toLocaleString();
const n1 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export function bytes(v: number): string {
  return v >= 1073741824 ? `${(v / 1073741824).toFixed(2)} GB` : v >= 1048576 ? `${n1(v / 1048576)} MB` : v >= 1024 ? `${n1(v / 1024)} KB` : `${n0(v)} bytes`;
}

/** The share of its budget a tick takes, 0..1 and beyond. */
export const loadShare = (load: Load) => load.tickMs / TICK_BUDGET;

/** A reading as rows of label and value, for the Server tab and the `server` command. */
export function loadRows(load: Load, remote: boolean): [string, string][] {
  const rows: [string, string][] = [];
  rows.push(['Tick time', `${n1(load.tickMs)} of ${n0(TICK_BUDGET)} ms`]);
  if (load.underMs !== undefined) rows.push(['Slowest tick', Number.isFinite(load.underMs) ? `under ${n0(load.underMs)} ms` : 'over 10 s']);
  rows.push(['Pace', load.pace ? `${n1(load.pace)} of ${n0(1 / TICK_SECONDS)} a second` : 'measuring…']);
  if (load.lateMs !== undefined) rows.push(['Ticks start', `${n1(load.lateMs)} ms late`]);
  if (load.clients !== undefined) rows.push(['Players connected', n0(load.clients)]);
  if (load.sent !== undefined) rows.push(['Sent to players', `${bytes(load.sent)} a second${load.queue ? `, ${n0(load.queue)} messages waiting` : ''}`]);
  if (load.written !== undefined) rows.push(['Written to disk', `${bytes(load.written)} a second`]);
  if (load.log !== undefined) rows.push(['Log on disk', bytes(load.log)]);
  if (load.memory !== undefined) rows.push(['Memory', bytes(load.memory)]);
  if (load.heap !== undefined && load.heapLimit) rows.push(['Script memory', `${bytes(load.heap)} of ${bytes(load.heapLimit)}`]);
  rows.push(['Measured', load.span ? `over the last ${n0(load.span)} s` : `over ${n0(load.ticks)} ticks, since ${remote ? 'the server' : 'this tab'} started`]);
  return rows;
}

/** One line about the load, for the strip and the log. */
export function loadLine(load: Load): string {
  return `a tick takes ${n1(load.tickMs)} of the ${n0(TICK_BUDGET)} ms it may (${Math.round(loadShare(load) * 100)}%)`;
}

export interface Count { label: string; n: number; cap: number }

/** How full the world is: each count against the most the rules allow. */
export function counts(s: WorldSource): Count[] {
  let swimmers = 0, ashore = 0, food = 0, pieces = 0, rising = 0, standing = 0;
  for (const b of s.beings()) {
    const g = s.lineage(b.id)?.genome;
    g && onLand(b, g) ? ashore++ : swimmers++;
  }
  for (const _ of s.food()) food++;
  for (const _ of s.pieces()) pieces++;
  for (const site of s.sites()) site.done ? standing++ : rising++;
  return [
    { label: 'Beings in the water', n: swimmers, cap: MAX_BEINGS },
    { label: 'Beings on land', n: ashore, cap: MAX_LAND_BEINGS },
    { label: 'Nutrients', n: food, cap: MAX_FOOD },
    { label: 'Building pieces', n: pieces, cap: MAX_PIECES },
    { label: 'Structures rising', n: rising, cap: MAX_SITES },
    { label: 'Structures kept', n: standing, cap: MAX_MONUMENTS },
  ];
}
