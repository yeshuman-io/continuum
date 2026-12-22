/**
 * Entry point. Tries the live, server-authoritative world in SpacetimeDB first
 * and falls back to running the same simulation in this tab.
 *
 * URL options:
 *   ?mode=local                      skip SpacetimeDB, simulate in the tab (a page can also set window.CONTINUUM_OFFLINE)
 *   ?server=ws://localhost:3000      SpacetimeDB address (default: VITE_SPACETIME_URL at build time)
 *   ?db=continuum                    database name (default: VITE_SPACETIME_DB)
 */
import * as sim from '@sim';
import { GameConsole, perf } from './console';
import { watchBrowserConsole } from './console/log';
import { Hud } from './hud';
import { LiveSource } from './live';
import { LocalSource } from './local';
import { DishView } from './render';
import { Sound } from './sound';
import type { WorldSource } from './source';

import { report, watchErrors } from './telemetry';
import { WayfarerControl } from './wayfarer';

watchErrors();
watchBrowserConsole();
const params = new URLSearchParams(location.search);
const server = params.get('server') ?? import.meta.env.VITE_SPACETIME_URL ?? 'ws://localhost:3000';
const db = params.get('db') ?? import.meta.env.VITE_SPACETIME_DB ?? 'continuum';

async function chooseSource(): Promise<{ source: WorldSource; note?: string }> {
  if (params.get('mode') === 'local' || 'CONTINUUM_OFFLINE' in window) return { source: new LocalSource(seedParam()) };
  try {
    return { source: await LiveSource.connect(server, db) };
  } catch (err) {
    console.warn('[continuum] SpacetimeDB unavailable, running offline:', err);
    return { source: new LocalSource(seedParam()), note: 'SpacetimeDB not reachable' };
  }
}

function seedParam() {
  const s = params.get('seed');
  return s ? Number(s) : undefined;
}

const { source, note } = await chooseSource();
report('mode', { kind: source.kind, note: note ?? '', ua: navigator.userAgent });
const view = new DishView(document.getElementById('dish') as HTMLCanvasElement, source);
const hud = new Hud(source);
hud.setSource(source, note);
// the player's own body in the world
const wayfarer = new WayfarerControl(view, source);
const sound = new Sound(view, wayfarer, source);

hud.onPickBeing = (id) => {
  view.selected = id;
};
// The console: a log, the frame rate, dials and a command line, over the top of the window (F5 or `).
// The live server also answers over HTTP at the same address: plain questions (the console's `sql`)
// and its own measurements of how hard it is working.
const live = source.kind === 'live' ? { base: server.replace(/^ws/, 'http').replace(/\/$/, ''), db } : undefined;
const gameConsole = new GameConsole(source, view, wayfarer, (id) => { view.selected = id; }, live);
hud.onPickSite = (id) => {
  // in the overview the camera turns to the structure; in the body, the player turns to face it
  const embodied = wayfarer.mode !== 'overview';
  const target = view.controls.target.clone();
  view.focusSite(id);
  if (!embodied || id === null) return;
  view.controls.target.copy(target);
  for (const site of source.sites()) if (site.id === id) wayfarer.lookToward(site.x, site.z);
};
hud.onPeekSite = (id) => view.peekSite(id);

document.getElementById('pause')!.addEventListener('click', () => source.setPaused(!source.paused()));
document.getElementById('reset')!.addEventListener('click', () => {
  view.selected = null;
  source.reset();
});
document.getElementById('speed')!.addEventListener('change', (e) => {
  source.speed = Number((e.target as HTMLSelectElement).value);
});

let lastHud = 0;
let lastFrame = performance.now();
function loop(now: number) {
  perf.begin(now);
  wayfarer.update((now - lastFrame) / 1000);
  lastFrame = now;
  view.frame();
  sound.update();
  if (now - lastHud > 200) {
    hud.update(view.selected);
    lastHud = now;
  }
  gameConsole.update(now);
  perf.end();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Handy for poking at the world from the devtools console.
Object.assign(window, { continuum: { source, view, wayfarer, sound, sim, console: gameConsole, perf } });
