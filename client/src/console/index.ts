/**
 * The console: an overlay over the top of the window, opened and closed with
 * F5 or the ` key. It has four parts:
 *
 *   the strip    frame rate and the world's vital signs, with the last frames drawn as bars
 *   the log      what this client, the world and your wayfarer have been doing (log.ts)
 *   the line     a command line (commands.ts): type help
 *   the side     the dials (params.ts) as sliders and switches, live readouts, and how hard the
 *                world's server is working (server.ts)
 *
 * The world keeps running underneath, and a click on it gives the keys back to
 * your wayfarer with the console still open, so it can be watched while playing.
 */
import { climate, LIGHT_MAX, raftCensus, SEA_LEVEL, WAYFARER_RADIUS } from '@sim';
import { skyWords } from '../hud';
import type { DishView } from '../render';
import type { WorldSource } from '../source';
import type { WayfarerControl } from '../wayfarer';
import { COMMANDS, complete, run, type Ctx } from './commands';
import { clearLog, log, logLines, onLog, type Channel, type Line } from './log';
import { GROUP_WORDS, Oops, Params, show, type Param } from './params';
import { Profiler, startBeacon } from './frames';
import { bodyWork } from '../bodies';
import { perf } from './perf';
import { counts, loadLine, loadRows, loadShare, ServerWatch, TICK_BUDGET, type Load } from './server';

/** Draw calls a frame may take (docs/world/PERFORMANCE.md): all the bodies are one batch, so this is room for the rest of the world. */
export const DRAW_CALL_BUDGET = 400;

export { log } from './log';
export { perf } from './perf';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const STORE = 'continuum.console';
const CHANNELS: Channel[] = ['system', 'world', 'you'];
const n0 = (v: number) => Math.round(v).toLocaleString();
const n1 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 });

type Tab = 'params' | 'watch' | 'server';
interface Kept { open?: boolean; tab?: Tab; off?: string[]; history?: string[]; closedGroups?: string[] }

export class GameConsole {
  readonly params: Params;
  private root = $('console');
  private list = $('conLog');
  private input = $<HTMLInputElement>('conInput');
  private hint = $('conHint');
  private filter = $<HTMLInputElement>('conFilter');
  private isOpen = false;
  private kept: Kept = {};
  private off = new Set<string>();
  private history: string[] = [];
  private at = -1; // place in the history while browsing it with the arrows
  private draft = '';
  private stale = true; // the log's list no longer matches the log
  private seen = new Set<string>(); // chronicle entries already logged
  private chronicleKey = '';
  private ctx: Ctx;
  private rows = new Map<string, { p: Param; row: HTMLElement; main: HTMLInputElement | HTMLSelectElement; exact?: HTMLInputElement }>();
  private watch = new Map<string, HTMLElement>();
  private nextFast = 0;
  private nextSlow = 0;
  private nextWorld = 0;
  private nextServer = 0;
  private server: ServerWatch;
  private strained = false; // the log has said the server is near its limit
  private overDrawn = false; // the log has said the frame is over its draw-call budget
  private srv = new Map<string, HTMLElement>();

  constructor(private source: WorldSource, private view: DishView, private wayfarer: WayfarerControl, select: (id: number | null) => void, live?: { base: string; db: string }) {
    try { this.kept = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Kept; } catch { /* private mode, or nonsense */ }
    this.off = new Set(this.kept.off ?? []);
    this.history = (this.kept.history ?? []).filter((h) => typeof h === 'string').slice(-100);
    this.params = new Params(view, wayfarer, source);
    this.server = new ServerWatch(source, live);
    this.server.onLoad = (load) => this.heed(load);
    this.ctx = {
      source, view, wayfarer, params: this.params, server: this.server, select, profiler: new Profiler({ source, view, wayfarer }),
      sqlUrl: live ? `${live.base}/v1/database/${live.db}/sql` : undefined,
      out: (text, extra) => { log('console', text, extra); },
      clear: () => clearLog(),
      close: () => this.close(),
      logText: () => this.shown().map((l) => `${clock(l.at)} ${l.channel.padEnd(7)} ${l.text}`).join('\n'),
    };

    wayfarer.onSay = (text) => log('you', text);
    onLog((line) => {
      if (!this.isOpen || line === null) { this.stale = true; if (this.isOpen) this.drawLog(); return; }
      if (this.passes(line)) this.append(line, true);
    });

    this.buildFilters();
    this.buildParams();
    this.buildWatch();
    this.params.onChange((p) => this.showParam(p.name));
    this.wire();
    // once a minute, this page's frame rate goes to the logs (frames.ts, docs/world/TELEMETRY.md)
    startBeacon({ source, view, wayfarer });
    this.tab(this.kept.tab === 'watch' || this.kept.tab === 'server' ? this.kept.tab : 'params');
    log('system', 'Console ready: F5 or ` opens and closes it. Type help for what it can do.');
    if (this.kept.open) this.open(false);
  }

  // ------------------------------------------------------------------ opening and closing

  get opened() {
    return this.isOpen;
  }

  toggle() {
    this.isOpen ? this.close() : this.open();
  }

  open(focus = true) {
    this.isOpen = true;
    this.root.classList.add('open');
    this.root.removeAttribute('inert');
    document.body.classList.add('console-open');
    this.wayfarer.releasePointer(); // the console needs the pointer
    if (this.stale) this.drawLog();
    this.list.scrollTop = this.list.scrollHeight;
    this.nextFast = this.nextSlow = 0;
    this.nextServer = Math.min(this.nextServer, performance.now() + 300); // a fresh reading soon, not in half a minute
    if (focus) this.input.focus({ preventScroll: true });
    this.keep({ open: true });
  }

  close() {
    this.isOpen = false;
    this.root.classList.remove('open');
    this.root.setAttribute('inert', '');
    document.body.classList.remove('console-open');
    const el = document.activeElement;
    if (el instanceof HTMLElement && this.root.contains(el)) el.blur();
    this.keep({ open: false });
  }

  private keep(patch: Kept) {
    Object.assign(this.kept, patch);
    try { localStorage.setItem(STORE, JSON.stringify(this.kept)); } catch { /* private mode */ }
  }

  private wire() {
    // Capture phase: these keys are the console's whatever else is listening.
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement;
      const typingElsewhere = (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !this.root.contains(el);
      if (e.code === 'F5' || (e.code === 'Backquote' && !typingElsewhere)) {
        e.preventDefault(); // F5 would reload the page
        e.stopPropagation();
        if (!e.repeat) this.toggle();
      } else if (e.code === 'Escape' && this.isOpen && el instanceof HTMLElement && this.root.contains(el)) {
        e.preventDefault();
        this.close();
      }
    }, { capture: true });
    // keys pressed in the console are not the wayfarer's (key releases still reach it, so nothing sticks down)
    this.root.addEventListener('keydown', (e) => e.stopPropagation());

    $('conClose').addEventListener('click', () => this.close());
    $('conOpen').addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.toggle();
    });
    $('conClear').addEventListener('click', () => clearLog());
    $('conCopy').addEventListener('click', () => void run('copy', this.ctx));
    this.filter.addEventListener('input', () => this.drawLog());
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-contab]')) b.addEventListener('click', () => {
      this.tab(b.dataset.contab as Tab);
      this.input.focus({ preventScroll: true }); // typing carries on where it was
    });

    this.list.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const link = t.closest('[data-being]') as HTMLElement | null;
      if (link && !getSelection()?.toString()) this.ctx.select(Number(link.dataset.being));
    });
    // a click on empty space in the log panel goes to the line, as in a terminal
    $('conMain').addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (!t.closest('button, input, a, [data-being]') && !getSelection()?.toString()) this.input.focus({ preventScroll: true });
    });

    $('conForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const line = this.input.value.trim();
      this.input.value = '';
      this.hint.textContent = '';
      this.at = -1;
      if (!line) return;
      if (this.history[this.history.length - 1] !== line) this.history.push(line);
      this.history = this.history.slice(-100);
      this.keep({ history: this.history });
      log('console', line, { level: 'echo' });
      void run(line, this.ctx);
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!this.history.length) return;
        if (this.at < 0) { if (e.key === 'ArrowDown') return; this.draft = this.input.value; this.at = this.history.length; }
        this.at = Math.max(0, this.at + (e.key === 'ArrowUp' ? -1 : 1));
        if (this.at >= this.history.length) { this.at = -1; this.input.value = this.draft; } else this.input.value = this.history[this.at];
        this.input.setSelectionRange(this.input.value.length, this.input.value.length);
        this.usage();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const done = complete(this.input.value, this.ctx);
        this.input.value = done.line;
        if (done.options.length) this.hint.textContent = done.options.join('   ');
        else this.usage();
      } else if (e.key === 'l' && e.ctrlKey) {
        e.preventDefault();
        clearLog();
      }
    });
    this.input.addEventListener('input', () => { this.at = -1; this.usage(); });
  }

  /** Under the line: how the command being typed is used. */
  private usage() {
    const name = this.input.value.trim().split(/\s+/)[0]?.toLowerCase();
    const c = name ? COMMANDS.find((x) => x.name === name) : undefined;
    this.hint.textContent = c ? `${c.usage ?? c.name}   ${c.help}` : '';
  }

  // ------------------------------------------------------------------ the log

  private buildFilters() {
    const nav = $('conChannels');
    for (const ch of CHANNELS) {
      const b = document.createElement('button');
      b.textContent = ch === 'you' ? 'You' : ch === 'world' ? 'World' : 'System';
      b.className = `ch-${ch}`;
      b.title = ch === 'you' ? 'What your wayfarer did and was told' : ch === 'world' ? 'The world\'s chronicle, as it happens' : 'This client: connecting, warnings, errors';
      b.setAttribute('aria-pressed', String(!this.off.has(ch)));
      b.addEventListener('click', () => {
        this.off.has(ch) ? this.off.delete(ch) : this.off.add(ch);
        b.setAttribute('aria-pressed', String(!this.off.has(ch)));
        this.keep({ off: [...this.off] });
        this.drawLog();
      });
      nav.append(b);
    }
  }

  private passes(l: Line): boolean {
    if (this.off.has(l.channel)) return false;
    const want = this.filter.value.trim().toLowerCase();
    return !want || l.text.toLowerCase().includes(want) || l.channel === 'console';
  }

  private shown(): Line[] {
    return logLines().filter((l) => this.passes(l));
  }

  private drawLog() {
    this.stale = false;
    this.list.textContent = '';
    for (const l of this.shown().slice(-400)) this.append(l, false);
    this.list.scrollTop = this.list.scrollHeight;
  }

  private append(l: Line, follow: boolean) {
    // stay at the bottom if the reader is there; leave them be if they have scrolled up to read
    const atEnd = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40;
    const li = document.createElement('li');
    li.className = `ch-${l.channel} lv-${l.level}${l.kind ? ` k-${l.kind}` : ''}`;
    if (l.being) li.dataset.being = String(l.being);
    const time = document.createElement('time');
    time.textContent = clock(l.at);
    const tag = document.createElement('b');
    tag.textContent = l.level === 'echo' ? '›' : l.channel === 'console' ? '' : l.channel;
    const text = document.createElement('span');
    if (l.hue !== undefined) {
      const dot = document.createElement('i');
      dot.className = 'dot';
      dot.style.background = `hsl(${l.hue * 360} 70% 60%)`;
      text.append(dot);
    }
    // a #number is a being: click to pick it
    l.text.split(/(#\d+)/).forEach((piece, i) => {
      if (i % 2 === 0) return text.append(piece);
      const a = document.createElement('a');
      a.textContent = piece;
      a.dataset.being = piece.slice(1);
      text.append(a);
    });
    li.append(time, tag, text);
    this.list.append(li);
    while (this.list.childElementCount > 400) this.list.firstElementChild!.remove();
    if (follow && atEnd) this.list.scrollTop = this.list.scrollHeight;
  }

  /** New entries in the world's chronicle go into the log (the last few, the first time). */
  private readWorld() {
    const entries = this.source.chronicle();
    const last = entries[entries.length - 1];
    const key = `${entries.length}:${last?.tick ?? 0}:${last?.text ?? ''}`;
    if (key === this.chronicleKey) return;
    const first = this.chronicleKey === '';
    this.chronicleKey = key;
    const fresh = entries.filter((e) => !this.seen.has(`${e.tick}|${e.text}`));
    if (this.seen.size > 3000) this.seen.clear();
    for (const e of entries) this.seen.add(`${e.tick}|${e.text}`);
    for (const e of first ? fresh.slice(-30) : fresh) log('world', `t${e.tick} ${e.text}`, { kind: e.kind, being: e.beingId || undefined });
  }

  // ------------------------------------------------------------------ the side: dials and readouts

  private tab(which: Tab) {
    for (const b of this.root.querySelectorAll<HTMLElement>('[data-contab]')) b.setAttribute('aria-selected', String(b.dataset.contab === which));
    $('conParams').hidden = which !== 'params';
    $('conWatch').hidden = which !== 'watch';
    $('conServer').hidden = which !== 'server';
    this.nextFast = this.nextSlow = 0;
    this.keep({ tab: which });
  }

  private buildParams() {
    const host = $('conParams');
    const closed = new Set(this.kept.closedGroups ?? ['input', 'camera', 'sim', 'climate']);
    for (const [group, list] of this.params.groups()) {
      const box = document.createElement('details');
      box.open = !closed.has(group);
      box.addEventListener('toggle', () => {
        box.open ? closed.delete(group) : closed.add(group);
        this.keep({ closedGroups: [...closed] });
      });
      const head = document.createElement('summary');
      head.innerHTML = `${GROUP_WORDS[group] ?? group}<small>${group}.*</small>`;
      box.append(head);
      const note = document.createElement('p');
      note.className = 'note';
      note.dataset.group = group;
      note.hidden = true;
      box.append(note);
      for (const p of list) {
        const row = document.createElement('label');
        row.title = `${p.name}\n${p.help}`;
        const name = document.createElement('span');
        name.textContent = p.name.slice(group.length + 1);
        let main: HTMLInputElement | HTMLSelectElement, exact: HTMLInputElement | undefined;
        if (p.type === 'bool') {
          main = document.createElement('input');
          main.type = 'checkbox';
        } else if (p.type === 'choice') {
          main = document.createElement('select');
          for (const c of p.choices ?? []) main.append(new Option(c, c));
        } else {
          main = document.createElement('input');
          main.type = 'range';
          Object.assign(main, { min: String(p.min ?? 0), max: String(p.max ?? 1), step: String(p.step ?? 0.01) });
          exact = document.createElement('input');
          exact.type = 'number';
          exact.step = String(p.step ?? 0.01);
        }
        const back = document.createElement('button');
        back.type = 'button';
        back.textContent = '↺';
        back.title = `Back to ${show(p.def)}`;
        const change = (v: string | boolean) => {
          try { this.params.set(p, v); } catch (err) {
            if (err instanceof Oops) log('console', err.message, { level: 'error' });
            else throw err;
          }
          this.showParam(p.name);
        };
        main.addEventListener('input', () => change(main instanceof HTMLInputElement && main.type === 'checkbox' ? main.checked : main.value));
        exact?.addEventListener('change', () => change(exact.value));
        back.addEventListener('click', (e) => {
          e.preventDefault();
          change(p.def as string | boolean);
        });
        row.append(name, main, ...(exact ? [exact] : [document.createElement('i')]), back);
        box.append(row);
        this.rows.set(p.name, { p, row, main, exact });
      }
      host.append(box);
    }
  }

  private showParam(name: string) {
    const r = this.rows.get(name);
    if (!r) return;
    const v = r.p.get();
    const active = document.activeElement;
    if (r.main instanceof HTMLInputElement && r.main.type === 'checkbox') r.main.checked = v as boolean;
    else if (r.main !== active || r.main instanceof HTMLSelectElement) r.main.value = String(v);
    if (r.exact && r.exact !== active) r.exact.value = show(v);
    const why = r.p.locked?.();
    r.main.disabled = !!why;
    if (r.exact) r.exact.disabled = !!why;
    r.row.classList.toggle('changed', this.params.changed(r.p));
    r.row.classList.toggle('locked', !!why);
  }

  private showParams() {
    const reasons = new Map<string, string>();
    for (const [name, r] of this.rows) {
      this.showParam(name);
      const why = r.p.locked?.();
      if (why) reasons.set(name.split('.')[0], why);
    }
    for (const note of $('conParams').querySelectorAll<HTMLElement>('.note')) {
      const why = reasons.get(note.dataset.group!);
      note.hidden = !why;
      if (why) note.textContent = `Shown, not changed here: ${why}.`;
    }
  }

  private buildWatch() {
    const host = $('conWatch');
    const sections: [string, string[]][] = [
      ['Frame', ['Frame rate', 'Frame time', 'This page\'s work', 'Slowest hundredth', 'Draw calls', 'Triangles', 'Bodies drawn', 'On the graphics card', 'Canvas', 'Memory']],
      ['World', ['Source', 'Tick', 'Pace', 'Sky', 'Beings', 'Nutrients', 'Building', 'Wayfarers']],
      ['You', ['Place', 'Height', 'Speed', 'Light', 'Air', 'Camera', 'Picked']],
    ];
    for (const [title, keys] of sections) {
      const h = document.createElement('h3');
      h.textContent = title;
      const dl = document.createElement('dl');
      for (const k of keys) {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = k;
        dl.append(dt, dd);
        this.watch.set(k, dd);
      }
      host.append(h, dl);
    }
  }

  private put(key: string, text: string) {
    const el = this.watch.get(key);
    if (el && el.textContent !== text) el.textContent = text;
  }

  private showWatch() {
    const s = this.source, p = perf.now(), d = this.view.drawStats(), w = this.wayfarer, b = w.body;
    const low = perf.low();
    this.put('Frame rate', p.frames ? `${n0(p.fps)} a second` : '–');
    this.put('Frame time', `${n1(p.ms)} ms, slowest ${n0(p.worst)} ms`);
    this.put('This page\'s work', `${n1(p.work)} ms a frame`);
    this.put('Slowest hundredth', low ? `${n0(low)} a second` : '–');
    this.put('Draw calls', d.multiDraw ? `${n0(d.calls)} of a budget of ${n0(DRAW_CALL_BUDGET)}` : `${n0(d.calls)} (this browser draws batches one body at a time)`);
    if (d.multiDraw && !this.overDrawn && d.calls > DRAW_CALL_BUDGET) {
      this.overDrawn = true;
      log('system', `A frame takes ${n0(d.calls)} draw calls, over the budget of ${n0(DRAW_CALL_BUDGET)} (docs/world/PERFORMANCE.md). Something is drawn one at a time that should be batched.`, { level: 'warn' });
    } else if (this.overDrawn && d.calls < DRAW_CALL_BUDGET * 0.8) this.overDrawn = false;
    this.put('Triangles', n0(d.triangles));
    const bodies = this.view.bodyStats();
    this.put('Bodies', `${n0(bodies.near)} in full detail, ${n0(bodies.fine)} in middling · ${n0(bodies.shapes)} shapes, ${n0(bodies.mb)} MB${bodies.waiting ? ` · ${n0(bodies.waiting)} still growing` : ''} · repacked ${n0(bodyWork.repacks)} times`);
    this.put('Bodies drawn', n0(d.bodies));
    this.put('On the graphics card', `${n0(d.geometries)} shapes, ${n0(d.textures)} textures`);
    this.put('Canvas', `${d.width} × ${d.height} (× ${show(this.view.drawnPixelRatio)}${this.view.drawnPixelRatio < this.view.pixelRatio ? ` of ${show(this.view.pixelRatio)}, lowered while frames are slow` : ''})`);
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    this.put('Memory', heap ? `${n0(heap / 1048576)} MB` : 'not told by this browser');

    let beings = 0, food = 0, pieces = 0, built = 0, rising = 0, wayfarers = 0;
    for (const _ of s.beings()) beings++;
    for (const _ of s.food()) food++;
    for (const _ of s.pieces()) pieces++;
    for (const site of s.sites()) site.done ? built++ : rising++;
    for (const _ of s.wayfarers()) wayfarers++;
    this.put('Source', s.kind === 'live' ? 'the live world' : 'this tab (offline)');
    this.put('Tick', `${n0(s.tick())}${s.paused() ? ' (paused)' : ''}`);
    this.put('Pace', perf.tickRate ? `${n1(perf.tickRate)} ticks a second` : '–');
    this.put('Sky', climate.dayTicks ? skyWords(s.tick()) : 'endless noon');
    this.put('Beings', n0(beings));
    const rafts = raftCensus(s.bonds());
    this.put('Rafts', rafts.rafts ? `${rafts.rafts} (${rafts.shapes.chain} chains, ${rafts.shapes.ring} rings, ${rafts.shapes.sheet} sheets), ${n0(rafts.bonded)} cells bonded` : 'none');
    this.put('Nutrients', n0(food));
    this.put('Building', `${n0(pieces)} pieces, ${built} built, ${rising} rising`);
    this.put('Wayfarers', n0(wayfarers));

    const height = b.y - WAYFARER_RADIUS - SEA_LEVEL;
    const [ax, ay, az] = w.airHere;
    this.put('Place', `${n1(b.x)}, ${n1(b.z)}`);
    this.put('Height', height >= 0 ? `${n1(height)} above the sea` : `${n1(-height)} under the surface`);
    this.put('Speed', `${n1(Math.hypot(b.vx, b.vy, b.vz))} (${b.form})`);
    this.put('Light', `${n0(w.light)} of ${LIGHT_MAX}`);
    this.put('Air', `${n1(Math.hypot(ax, az))} across, ${n1(ay)} up`);
    this.put('Camera', w.mode === 'embodied' ? w.settings.framing : w.mode);
    this.put('Picked', this.view.selected !== null ? `#${this.view.selected}` : 'nothing');
  }

  // ------------------------------------------------------------------ the server's load

  /** A new reading: say so in the log when the server nears its limit, and when it has room again. */
  private heed(load: Load) {
    const share = loadShare(load);
    if (!load.span) return; // an average since the server started says little about now
    if (!this.strained && share >= 0.8) {
      this.strained = true;
      log('system', `The ${this.server.remote ? 'server' : 'simulation'} is near its limit: ${loadLine(load)}. Past ${TICK_BUDGET} ms the world slows down.`, { level: 'warn' });
    } else if (this.strained && share < 0.6) {
      this.strained = false;
      log('system', `The ${this.server.remote ? 'server' : 'simulation'} has room again: ${loadLine(load)}.`);
    }
  }

  private showServer() {
    const load = this.server.latest;
    const head = $('srvLoad'), words = $('srvWords'), note = $('srvNote');
    if (load) {
      const share = loadShare(load);
      head.textContent = `${Math.round(share * 100)}%`;
      head.className = share < 0.5 ? 'good' : share < 0.8 ? 'fair' : 'poor';
      words.textContent = share < 0.5 ? 'of what a tick allows: plenty of room' : share < 0.8 ? 'of what a tick allows: getting busy' : share < 1 ? 'of what a tick allows: near the limit' : 'of what a tick allows: the world is running slow';
    } else {
      head.textContent = '–';
      head.className = '';
      words.textContent = this.server.error ? '' : 'reading…';
    }
    const rows: [string, string, number?][] = load ? loadRows(load, this.server.remote) : [];
    for (const c of counts(this.source)) rows.push([c.label, `${n0(c.n)} of ${n0(c.cap)}`, c.cap ? c.n / c.cap : 0]);
    // rows come and go with what the server tells us: rebuild the list only when the labels change
    const list = $('srvList');
    const shape = rows.map((r) => r[0]).join('|');
    if (list.dataset.shape !== shape) {
      list.dataset.shape = shape;
      list.textContent = '';
      this.srv.clear();
      for (const [label, , fill] of rows) {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = label;
        if (fill !== undefined) dd.className = 'cap';
        list.append(dt, dd);
        this.srv.set(label, dd);
      }
    }
    for (const [label, value, fill] of rows) {
      const dd = this.srv.get(label)!;
      if (dd.textContent !== value) dd.textContent = value;
      if (fill !== undefined) {
        dd.style.setProperty('--fill', `${Math.round(Math.min(1, fill) * 100)}%`);
        dd.classList.toggle('full', fill >= 1);
      }
    }
    note.textContent = this.server.error
      ? `The server's measurements can't be read just now: ${this.server.error}.`
      : this.server.remote
        ? 'The server\'s own measurements, read every few seconds. A tick must fit in its time or the world slows down.'
        : 'Offline, this tab is the server: the time is what the simulation\'s steps take here.';
    this.drawLoad();
  }

  /** Tick time over the last readings, against the budget. */
  private drawLoad() {
    const c = $<HTMLCanvasElement>('srvChart');
    const g = c.getContext('2d')!;
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    const hist = this.server.history.filter((l) => l.span > 0);
    const top = Math.max(TICK_BUDGET * 1.25, ...hist.map((l) => l.tickMs * 1.15));
    const y = (ms: number) => h - 4 - (ms / top) * (h - 8);
    g.fillStyle = 'rgba(255, 208, 120, 0.7)';
    g.fillRect(0, Math.round(y(TICK_BUDGET)), w, 2);
    g.font = '20px ui-monospace, monospace';
    g.fillText(`${TICK_BUDGET} ms`, 8, y(TICK_BUDGET) - 6);
    if (hist.length < 2) {
      g.fillStyle = 'rgba(185, 207, 230, 0.8)';
      g.fillText(hist.length ? 'the line fills in as readings arrive' : 'waiting for a second reading…', 8, h - 12);
      return;
    }
    const span = Math.min(120, Math.max(24, hist.length)); // readings across the chart: two minutes at first, up to ten
    const x = (i: number) => w - 6 - (hist.length - 1 - i) * ((w - 12) / (span - 1));
    const shown = hist.slice(-span), from = hist.length - shown.length;
    g.beginPath();
    shown.forEach((l, i) => (i ? g.lineTo(x(from + i), y(l.tickMs)) : g.moveTo(x(from + i), y(l.tickMs))));
    g.strokeStyle = '#7ee0a8';
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.stroke();
    g.lineTo(x(hist.length - 1), h);
    g.lineTo(x(from), h);
    g.closePath();
    g.fillStyle = 'rgba(126, 224, 168, 0.16)';
    g.fill();
  }

  // ------------------------------------------------------------------ each frame

  /** Call every frame: it does its own pacing, and almost nothing while closed. */
  update(now: number) {
    if (now >= this.nextWorld) {
      this.nextWorld = now + 500;
      perf.sampleTick(this.source.tick(), now);
      this.readWorld();
      const chip = $('fps');
      const want = this.wayfarer.settings.showFps;
      if (chip.hidden === want) chip.hidden = !want;
      if (want) {
        const p = perf.now();
        chip.textContent = p.frames ? `${n0(p.fps)} fps` : '';
        chip.title = `${n1(p.ms)} ms a frame, slowest ${n0(p.worst)} ms in the last second`;
      }
    }
    // the server's load: every few seconds while the console is open, now and then otherwise, so there is a history to open onto
    if (now >= this.nextServer) {
      this.nextServer = now + (this.isOpen ? 5000 : 30000);
      void this.server.poll();
    }
    if (!this.isOpen) return;
    if (now >= this.nextFast) {
      this.nextFast = now + 120;
      this.drawGraph();
    }
    if (now >= this.nextSlow) {
      this.nextSlow = now + 300;
      const p = perf.now(), d = this.view.drawStats(), s = this.source;
      let beings = 0;
      for (const _ of s.beings()) beings++;
      $('conFps').textContent = p.frames ? `${n0(p.fps)} fps` : '– fps';
      $('conFps').className = p.fps >= 50 ? 'good' : p.fps >= 28 ? 'fair' : 'poor';
      const load = this.server.latest;
      $('conStats').textContent = `${n1(p.ms)} ms · slowest ${n0(p.worst)} · tick ${n0(s.tick())}${perf.tickRate ? ` at ${n1(perf.tickRate)}/s` : ''}${load ? ` · ${this.server.remote ? 'server' : 'sim'} ${Math.round(loadShare(load) * 100)}%` : ''} · ${n0(beings)} beings · ${n0(d.calls)} draws · ${compact(d.triangles)} triangles`;
      if (!$('conParams').hidden) this.showParams();
      else if (!$('conWatch').hidden) this.showWatch();
      else this.showServer();
    }
  }

  /** The last frames as bars: taller is slower. The lines mark 60 and 30 frames a second. */
  private drawGraph() {
    const c = $<HTMLCanvasElement>('conGraph');
    const g = c.getContext('2d')!;
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    const gaps = perf.gaps().slice(-Math.floor(w / 2));
    const top = 50; // ms at the top of the graph
    const y = (ms: number) => h - Math.min(1, ms / top) * h;
    gaps.forEach((ms, i) => {
      g.fillStyle = ms <= 20 ? '#7ee0a8' : ms <= 36 ? '#ffd678' : '#ff8a7a';
      g.fillRect(w - (gaps.length - i) * 2, y(ms), 1.5, h - y(ms));
    });
    g.fillStyle = 'rgba(220, 232, 245, 0.35)';
    g.fillRect(0, Math.round(y(1000 / 60)), w, 1);
    g.fillRect(0, Math.round(y(1000 / 30)), w, 1);
  }
}

function clock(at: number): string {
  const d = new Date(at);
  const two = (v: number) => String(v).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

function compact(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e4 ? `${Math.round(n / 1e3)} k` : n0(n);
}
