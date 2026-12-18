#!/usr/bin/env node
/**
 * Delete SpacetimeDB history that a snapshot already covers.
 *
 * SpacetimeDB 2.x standalone keeps every commitlog segment and every snapshot
 * forever (no retention setting yet, see clockworklabs/SpacetimeDB#5542 and
 * #5555). The petri dish writes every tick, so the volume fills up.
 *
 * For each replica under <data-dir>/replicas/<id>:
 *   - keep the newest KEEP complete snapshots (a snapshot is complete once its
 *     <offset>.snapshot_bsatn file exists and is older than MIN_AGE_MS);
 *   - delete older snapshots;
 *   - delete commitlog segments (<start>.stdb.log + .stdb.ofs) whose every
 *     transaction is at or before the OLDEST kept snapshot. A segment covers
 *     [its start, next segment's start - 1]. The newest segment is never touched.
 *
 * Per the SpacetimeDB maintainers this is safe while the server runs, as long
 * as the latest snapshot and the commitlog suffix after it are kept. We keep
 * one extra snapshot and its suffix as a safety margin.
 *
 * Also deletes server and module log files older than LOG_KEEP_DAYS, and whole
 * replica directories left behind by `publish --delete-data` (their commitlog
 * has not been written for STALE_REPLICA_HOURS while another replica's was
 * written in the last hour; see clockworklabs/SpacetimeDB#6885).
 *
 * Usage: node prune.mjs <data-dir> [--dry-run]
 */
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const KEEP = Math.max(1, Number(process.env.PRUNE_KEEP_SNAPSHOTS ?? 2));
const MIN_AGE_MS = Number(process.env.PRUNE_MIN_SNAPSHOT_AGE_MS ?? 120_000);
const LOG_KEEP_DAYS = Number(process.env.PRUNE_LOG_KEEP_DAYS ?? 3);
const STALE_REPLICA_HOURS = Number(process.env.PRUNE_STALE_REPLICA_HOURS ?? 24);

const dataDir = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
if (!dataDir) {
  console.error('usage: prune.mjs <data-dir> [--dry-run]');
  process.exit(2);
}

const ls = (dir) => (existsSync(dir) ? readdirSync(dir) : []);
const sizeOf = (p) => {
  const s = statSync(p);
  if (!s.isDirectory()) return s.size;
  return readdirSync(p).reduce((n, f) => n + sizeOf(join(p, f)), 0);
};
const remove = (p) => {
  const n = sizeOf(p);
  if (!dryRun) rmSync(p, { recursive: true, force: true });
  return n;
};
const gb = (n) => (n / 1024 ** 3).toFixed(2) + ' GiB';

/** Returns bytes freed in one replica. */
function pruneReplica(replica, now = Date.now()) {
  const snapDir = join(replica, 'snapshots');
  const clogDir = join(replica, 'clog');

  const snapshots = ls(snapDir)
    .map((name) => /^(\d+)\.snapshot_dir$/.exec(name))
    .filter(Boolean)
    .map((m) => {
      const dir = join(snapDir, m[0]);
      const file = join(dir, `${m[1]}.snapshot_bsatn`);
      const complete = existsSync(file) && now - statSync(file).mtimeMs >= MIN_AGE_MS;
      return { offset: BigInt(m[1]), dir, complete };
    })
    .sort((a, b) => (a.offset < b.offset ? 1 : -1)); // newest first

  const complete = snapshots.filter((s) => s.complete);
  if (complete.length < KEEP) return 0; // not enough history covered yet

  const kept = complete.slice(0, KEEP);
  const floor = kept[kept.length - 1].offset; // oldest kept snapshot
  let freed = 0;

  // Older snapshots, complete or not, below the floor. Anything newer than the
  // floor (including one still being written) is left alone.
  for (const s of snapshots) if (s.offset < floor) freed += remove(s.dir);

  const segments = ls(clogDir)
    .map((name) => /^(\d+)\.stdb\.log$/.exec(name))
    .filter(Boolean)
    .map((m) => ({ start: BigInt(m[1]), name: m[1] }))
    .sort((a, b) => (a.start < b.start ? -1 : 1));

  for (let i = 0; i < segments.length - 1; i++) {
    const lastTx = segments[i + 1].start - 1n;
    if (lastTx > floor) break;
    for (const ext of ['.stdb.log', '.stdb.ofs']) {
      const p = join(clogDir, segments[i].name + ext);
      if (existsSync(p)) freed += remove(p);
    }
  }
  return freed;
}

/** Delete files in `dir` last written more than LOG_KEEP_DAYS ago. */
function pruneOldFiles(dir, now = Date.now()) {
  let freed = 0;
  for (const name of ls(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isFile() && now - s.mtimeMs > LOG_KEEP_DAYS * 86_400_000) freed += remove(p);
  }
  return freed;
}

/** Time of the newest commitlog write in a replica, or 0. */
function lastWrite(replica) {
  const clog = join(replica, 'clog');
  return ls(clog).reduce((t, f) => Math.max(t, statSync(join(clog, f)).mtimeMs), 0);
}

let total = 0;
total += pruneOldFiles(join(dataDir, 'logs'));
const replicas = join(dataDir, 'replicas');
const replicaDirs = ls(replicas)
  .map((id) => ({ id, dir: join(replicas, id) }))
  .filter((r) => statSync(r.dir).isDirectory())
  .map((r) => ({ ...r, last: lastWrite(r.dir) }));
const now = Date.now();
const someoneLive = replicaDirs.some((r) => now - r.last < 3_600_000);
for (const { id, dir, last } of replicaDirs) {
  if (someoneLive && now - last > STALE_REPLICA_HOURS * 3_600_000) {
    try {
      const n = remove(dir);
      console.log(`[prune] replica ${id} unused for ${((now - last) / 3_600_000).toFixed(0)} h: ${dryRun ? 'would free' : 'freed'} ${gb(n)}`);
      total += n;
    } catch (e) {
      console.error(`[prune] replica ${id}: ${e?.message ?? e}`);
    }
    continue;
  }
  try {
    const n = pruneReplica(dir) + pruneOldFiles(join(dir, 'module_logs'));
    if (n) console.log(`[prune] replica ${id}: ${dryRun ? 'would free' : 'freed'} ${gb(n)}`);
    total += n;
  } catch (e) {
    console.error(`[prune] replica ${id}: ${e?.message ?? e}`);
  }
}
if (total) console.log(`[prune] total ${dryRun ? 'would free' : 'freed'} ${gb(total)}`);
