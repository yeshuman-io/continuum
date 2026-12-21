#!/usr/bin/env node
/**
 * Read the client's telemetry out of the web service's logs (docs/world/TELEMETRY.md).
 *
 * Feed it any text that holds the logged request URIs: Railway log rows as JSON
 * (the Railway MCP's railql-query, or `railway logs --json`), or Caddy's own log.
 * It finds every "/t?..." in the text, so the wrapping does not matter.
 *
 *   node scripts/telemetry.mjs frames  < logs.json        one line per beacon (a page's minute)
 *   node scripts/telemetry.mjs profiles < logs.json       the profiles found, with their ids
 *   node scripts/telemetry.mjs profile <id> [out.json] < logs.json
 *                                                         put one profile back together and summarise it
 *   node scripts/telemetry.mjs events < logs.json         every event, decoded
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [cmd = 'frames', id, out] = process.argv.slice(2);
const text = readFileSync(0, 'utf8');

// "/t?..." up to the end of the JSON string it sits in (escaped or not)
const events = [];
const seen = new Set();
for (const m of text.matchAll(/\/t\?([^"\\\s]+)/g)) {
  const q = new URLSearchParams(m[1].replace(/\\u0026/g, '&'));
  const key = m[1];
  if (seen.has(key)) continue; // the same line can show up twice when pages of rows overlap
  seen.add(key);
  events.push(Object.fromEntries(q));
}
// oldest first, by session and its clock
events.sort((a, b) => String(a.s).localeCompare(String(b.s)) || Number(a.t) - Number(b.t));

const num = (v) => (v === undefined || v === '' ? NaN : Number(v));
const pad = (v, n) => String(v).padStart(n);

if (cmd === 'events') {
  for (const e of events) console.log(JSON.stringify(e));
} else if (cmd === 'frames') {
  const rows = events.filter((e) => e.e === 'frames');
  if (!rows.length) { console.log('No frames events found.'); process.exit(0); }
  console.log('session   min  mode   fps   p50   p95   p99  worst  work  slow%  draws  triangles   canvas      px×  beings  gpu');
  for (const e of rows) {
    console.log([
      e.s.padEnd(8), pad(e.n, 4), (e.mode ?? '').padEnd(5), pad(e.fps, 5), pad(e.p50, 5), pad(e.p95, 5), pad(e.p99, 5), pad(Math.round(num(e.worst)), 6),
      pad(e.work, 5), pad(Math.round(num(e.slow) * 100), 6), pad(e.calls, 6), pad(e.tris, 10), pad(`${e.w}x${e.h}`, 11), pad(`${e.pr}/${e.prMax}`, 8), pad(e.beings, 7), ` ${e.gpu}`,
    ].join(' '));
  }
} else if (cmd === 'profiles') {
  const heads = events.filter((e) => e.e === 'profile');
  if (!heads.length) console.log('No profiles found.');
  for (const h of heads) {
    const got = events.filter((e) => e.e === 'profile_frames' && e.id === h.id).length;
    console.log(`${h.id}  ${h.at}  ${h.fps} fps  p95 ${h.p95} ms  ${h.frames} frames  parts ${got}/${h.parts}  ${h.gpu}`);
  }
} else if (cmd === 'profile') {
  if (!id) { console.error('Which profile? node scripts/telemetry.mjs profile <id>'); process.exit(1); }
  const head = events.find((e) => e.e === 'profile' && e.id === id);
  if (!head) { console.error(`No profile ${id} in the input.`); process.exit(1); }
  const parts = events.filter((e) => e.e === 'profile_frames' && e.id === id).sort((a, b) => a.part - b.part);
  const missing = [];
  for (let i = 0; i < Number(head.parts); i++) if (!parts.some((p) => Number(p.part) === i)) missing.push(i);
  const split = (s) => (s ? s.split('_').map(Number) : []);
  const gaps = parts.flatMap((p) => split(p.g));
  const works = parts.flatMap((p) => split(p.w));
  const seconds = (head.sec ?? '').split(' ').filter(Boolean).map((r) => {
    const [t, frames, calls, tris, pr, beings, cam, x, y, z] = r.split(':');
    return { t: +t, frames: +frames, calls: +calls, tris: +tris, pr: +pr, beings: +beings, cam, x: +x, y: +y, z: +z };
  });
  const start = head.start ? JSON.parse(head.start) : {};
  console.log(`Profile ${id} at ${head.at} (${head.mode}), session ${head.s}`);
  console.log(`  ${head.gpu} · ${head.vendor} · screen ${head.screen} × ${head.dpr} · ${head.cores} cores${Number(head.mem) ? ` · ${head.mem} GB` : ''}`);
  console.log(`  canvas ${start.w} × ${start.h}, pixels × ${start.pr} of ${start.prMax}, ${start.calls} draws, ${start.tris} triangles, ${start.beings} beings, ${start.cam}`);
  console.log(`  ${head.frames} frames in ${head.secs} s: ${head.fps} fps; frame time p50 ${head.p50}, p95 ${head.p95}, p99 ${head.p99}, worst ${head.worst} ms`);
  console.log(`  ${Math.round(num(head.slow) * 100)}% under 30 fps, ${head.hitches} hitches over 100 ms; page work ${head.work} ms a frame (p95 ${head.work95})`);
  if (missing.length) console.log(`  missing parts: ${missing.join(', ')} (only ${gaps.length} of ${head.frames} frames)`);
  // a histogram of frame times
  const edges = [8.4, 12.5, 16.8, 20, 25, 33.4, 50, 100, Infinity];
  const names = ['<8', '8-12', '12-17', '17-20', '20-25', '25-33', '33-50', '50-100', '>100'];
  const counts = edges.map(() => 0);
  for (const g of gaps) counts[edges.findIndex((e) => g < e)]++;
  const most = Math.max(1, ...counts);
  console.log('  frame time (ms)');
  counts.forEach((c, i) => console.log(`    ${names[i].padStart(6)} ${pad(c, 6)} ${'#'.repeat(Math.round((c / most) * 40))}`));
  console.log('  second  frames  draws  triangles  px×  beings  camera      where');
  for (const s of seconds) console.log(`  ${pad(s.t, 6)} ${pad(s.frames, 7)} ${pad(s.calls, 6)} ${pad(s.tris, 10)} ${pad(s.pr, 4)} ${pad(s.beings, 7)}  ${s.cam.padEnd(10)}  ${s.x}, ${s.y}, ${s.z}`);
  if (out) {
    writeFileSync(out, JSON.stringify({ id, head, start, seconds, gaps, works }, null, 1));
    console.log(`Wrote ${out}`);
  }
} else {
  console.error(`Unknown command ${cmd}. Try frames, profiles, profile <id> or events.`);
  process.exit(1);
}
