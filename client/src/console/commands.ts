/**
 * What can be typed into the console. Each command is a name, a line of help
 * and a function; `help` lists them. They only read the world (and move your
 * own body about): nothing here can change the live world's rules.
 */
import {
  arrivalPoint, bloomsAt, climate, describeBody, describeRecipe, express, groundAt, KIN_DISTANCE, LIGHT_MAX, onLand, phenotypeAt, planOf, SEA_LEVEL, stageName, siteBase, sunAt, TICK_SECONDS, ventsAt, WAYFARER_RADIUS,
  NEED_WORDS, PRIMITIVE_INFO, roleWord, describeMade, KIND_NAMES, madeBody, type BaseRole, type Role,
} from '@sim';
import { bloomWords, skyWords, ventWords } from '../hud';
import type { DishView } from '../render';
import type { BeingView, WorldSource } from '../source';
import type { WayfarerControl } from '../wayfarer';
import { PANELS } from '../wayfarer/settings';
import type { Line } from './log';
import { Oops, show, type Param, type Params } from './params';
import type { Profile, Profiler } from './frames';
import { perf } from './perf';
import { counts, loadLine, loadRows, type ServerWatch } from './server';

export interface Ctx {
  source: WorldSource;
  view: DishView;
  wayfarer: WayfarerControl;
  params: Params;
  /** How hard the world's server is working (server.ts). */
  server: ServerWatch;
  /** Records every frame for a while and sends it to the logs (`profile`, frames.ts). */
  profiler: Profiler;
  /** Where the live world's database answers plain questions (`sql`), if there is one. */
  sqlUrl?: string;
  /** Write a line of answer. */
  out(text: string, extra?: Partial<Pick<Line, 'level' | 'being' | 'hue'>>): void;
  select(id: number | null): void;
  clear(): void;
  close(): void;
  /** The log as it is shown now, as text. */
  logText(): string;
}

export interface Command {
  name: string;
  usage?: string;
  help: string;
  run(args: string[], ctx: Ctx, rest: string): void | Promise<void>;
  /** Words that could come next, given the arguments typed so far (the last may be half-typed). */
  complete?(args: string[], ctx: Ctx): string[];
}

const n0 = (v: number) => Math.round(v).toLocaleString();
const n1 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const ROLE_WORDS: Record<BaseRole, string> = {
  core: 'core', flagellum: 'tail', mouth: 'mouth', eye: 'eye', photo: 'light organ', armor: 'armour', store: 'store', leg: 'leg',
  lantern: 'lantern', ear: 'ear', voice: 'voice', grip: 'grip', float: 'float', root: 'root', lobe: 'lobe',
};
/** A part's word: a granted organ goes by its kind's name (sim/kinds.ts). */
const roleWords = (r: Role): string => (r in ROLE_WORDS ? ROLE_WORDS[r as BaseRole] : roleWord(r));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A being's id, written 12 or #12. */
function idOf(word: string | undefined): number {
  const id = Number((word ?? '').replace(/^#/, ''));
  if (!word || !Number.isInteger(id) || id <= 0) throw new Oops(`"${word ?? ''}" is not a being's number. Try: beings`);
  return id;
}

function away(ctx: Ctx, x: number, z: number): number {
  const b = ctx.wayfarer.body;
  return Math.hypot(x - b.x, z - b.z);
}

const place = (x: number, z: number) => `${n0(x)}, ${n0(z)}`;

/** What a body is made of, in words: "2 tails, 1 mouth". */
function organs(ctx: Ctx, id: number): string {
  const g = ctx.source.lineage(id)?.genome;
  if (!g) return 'unknown body';
  const roles = express(g).roles;
  const parts = (Object.keys(roles) as Role[]).filter((r) => r !== 'core' && (roles[r] ?? 0) > 0).map((r) => plural(roles[r] ?? 0, roleWords(r)));
  return parts.length ? parts.join(', ') : 'a bare cell';
}

/** How many parts a being's grown body has. */
function partsOf(ctx: Ctx, id: number): number {
  const g = ctx.source.lineage(id)?.genome;
  return g ? phenotypeAt(g, Infinity).parts : 0;
}

function beingLine(ctx: Ctx, b: BeingView): void {
  const lin = ctx.source.lineage(b.id);
  const g = lin?.genome;
  const ashore = g && onLand(b, g) ? ' · on land' : '';
  ctx.out(`#${b.id} · generation ${lin?.generation ?? '?'} · ${organs(ctx, b.id)} · energy ${n1(b.energy)} · ${n0(away(ctx, b.x, b.z))} away${ashore}`, { being: b.id, hue: g?.hue });
}

const SORTS: Record<string, (ctx: Ctx) => (a: BeingView, b: BeingView) => number> = {
  near: (ctx) => (a, b) => away(ctx, a.x, a.z) - away(ctx, b.x, b.z),
  far: (ctx) => (a, b) => away(ctx, b.x, b.z) - away(ctx, a.x, a.z),
  oldest: () => (a, b) => b.age - a.age,
  youngest: () => (a, b) => a.age - b.age,
  energy: () => (a, b) => b.energy - a.energy,
  generation: (ctx) => (a, b) => (ctx.source.lineage(b.id)?.generation ?? 0) - (ctx.source.lineage(a.id)?.generation ?? 0),
  parts: (ctx) => (a, b) => partsOf(ctx, b.id) - partsOf(ctx, a.id),
  highest: () => (a, b) => b.y - a.y,
};

function paramLine(ctx: Ctx, p: Param): void {
  const why = p.locked?.();
  const range = p.type === 'number' ? ` (${p.min ?? ''} to ${p.max ?? ''}${p.soft ? ' or more' : ''})` : p.type === 'choice' ? ` (${p.choices?.join(', ')})` : '';
  ctx.out(`${p.name} = ${show(p.get())}${ctx.params.changed(p) ? `  [default ${show(p.def)}]` : ''}${why ? '  [read only]' : ''}  ${p.help}${range}`);
}

const paramNames = (ctx: Ctx) => ctx.params.list.map((p) => p.name);

export const COMMANDS: Command[] = [
  {
    name: 'help', usage: 'help [command]', help: 'What can be typed here.',
    run(args, ctx) {
      if (args[0]) {
        const c = find(args[0]);
        if (!c) throw new Oops(`No command "${args[0]}". Type help for the list.`);
        ctx.out(`${c.usage ?? c.name}`);
        return ctx.out(`  ${c.help}`);
      }
      const wide = Math.max(...COMMANDS.map((c) => (c.usage ?? c.name).length));
      for (const c of COMMANDS) ctx.out(`${(c.usage ?? c.name).padEnd(wide + 2)}${c.help.split(/(?<=[.:]) /)[0].replace(/:$/, '.')}`);
      ctx.out('help <command> says more about one.');
      ctx.out('Tab finishes a word, the up and down arrows bring back earlier lines, F5 or ` closes the console. Click a #number in the log to pick that being.');
    },
    complete: () => COMMANDS.map((c) => c.name),
  },
  {
    name: 'status', help: 'The world and the frame rate, in a few lines.',
    run(_a, ctx) {
      const s = ctx.source, p = perf.now(), d = ctx.view.drawStats();
      let beings = 0, ashore = 0;
      const hues = new Map<number, number>();
      for (const b of s.beings()) {
        beings++;
        const g = s.lineage(b.id)?.genome;
        if (!g) continue;
        if (onLand(b, g)) ashore++;
        const k = Math.floor(g.hue / KIN_DISTANCE);
        hues.set(k, (hues.get(k) ?? 0) + 1);
      }
      let food = 0, pieces = 0, built = 0, rising = 0, others = 0;
      for (const _ of s.food()) food++;
      for (const _ of s.pieces()) pieces++;
      for (const site of s.sites()) site.done ? built++ : rising++;
      for (const w of s.wayfarers()) if (!w.mine) others++;
      ctx.out(s.label);
      ctx.out(`Tick ${n0(s.tick())}${perf.tickRate ? `, ${n1(perf.tickRate)} a second` : ''}${s.paused() ? ' (paused)' : ''} · ${climate.dayTicks ? skyWords(s.tick()) : 'endless noon'}`);
      ctx.out(`${plural(beings, 'being')}, ${ashore} on land · ${plural([...hues.values()].filter((c) => c >= 3).length, 'lineage')} · ${n0(food)} nutrients · ${plural(pieces, 'building piece')} · ${built} built, ${rising} rising · ${plural(others, 'other wayfarer')}`);
      const load = ctx.server.latest;
      if (load) ctx.out(`${ctx.server.remote ? 'Server' : 'Simulation'}: ${loadLine(load)}${load.pace ? `, ${n1(load.pace)} ticks a second` : ''}${load.clients !== undefined ? ` · ${plural(load.clients, 'player')} connected` : ''}`);
      ctx.out(`${n0(p.fps)} frames a second · ${n1(p.ms)} ms a frame, slowest ${n0(p.worst)} ms, ${n1(p.work)} ms of it this page's own work · ${n0(d.calls)} draw calls · ${n0(d.triangles)} triangles · ${d.width} × ${d.height}`);
    },
  },
  {
    name: 'fps', help: 'The frame rate over the last few seconds.',
    run(_a, ctx) {
      const p = perf.now(), low = perf.low(), d = ctx.view.drawStats();
      if (!p.frames) return ctx.out('No frames drawn yet.');
      ctx.out(`${n0(p.fps)} frames a second (${n1(p.ms)} ms each). Slowest in the last second: ${n0(p.worst)} ms.${low ? ` Slowest hundredth of recent frames: ${n0(low)} a second.` : ''}`);
      ctx.out(`This page's own work takes ${n1(p.work)} ms of each frame; the rest is the graphics card and waiting for the screen. ${n0(d.calls)} draw calls, ${n0(d.triangles)} triangles, ${d.width} × ${d.height} pixels.`);
      ctx.out('If it is slow: set render.pixelRatio 1, set render.shadows off, set render.bloom 0.');
    },
  },
  {
    name: 'profile', usage: 'profile [seconds] | stop | last | copy',
    help: 'Record every frame for a while (30 seconds unless you say, up to 300) and send it to the logs, so Claude can see exactly how the game runs on this machine. Play as usual while it records. It sends only frame times, draw counts, resolution, the graphics card and where your wayfarer was.',
    complete: (args) => (args.length <= 1 ? ['stop', 'last', 'copy', '10', '30', '60', '120'] : []),
    async run(args, ctx) {
      const pr = ctx.profiler, word = args[0];
      if (word === 'stop') {
        if (!pr.running) return ctx.out('No profile is being recorded.');
        return pr.running.stop();
      }
      if (word === 'last' || word === 'copy') {
        if (!pr.last) throw new Oops('No profile recorded yet. Try: profile 30');
        if (word === 'last') return profileLines(ctx, pr.last);
        try {
          await navigator.clipboard.writeText(JSON.stringify(pr.last));
          return ctx.out(`Profile ${pr.last.id} copied (${n0(pr.last.gaps.length)} frames, as JSON).`);
        } catch {
          throw new Oops('The browser would not let the page use the clipboard.');
        }
      }
      if (pr.running) throw new Oops(`A profile is already recording: ${Math.ceil((pr.running.until - performance.now()) / 1000)} s left. Type profile stop to end it early.`);
      const secs = word === undefined ? 30 : Number(word);
      if (!Number.isFinite(secs) || secs < 2 || secs > 300) throw new Oops('Give a number of seconds from 2 to 300, such as: profile 30');
      ctx.out(`Recording every frame for ${n0(secs)} s. Play as usual (close the console if you like); profile stop ends it early.`);
      const p = await pr.record(secs);
      profileLines(ctx, p);
      const parts = await pr.upload(p);
      ctx.out(parts
        ? `Sent as profile ${p.id} (${plural(parts + 1, 'part')}). Tell Claude: profile ${p.id}.`
        : `Not sent: telemetry is off on this page (a local build, or ?telemetry=off). profile copy puts it on the clipboard instead.`,
      { level: parts ? 'info' : 'warn' });
    },
  },
  {
    name: 'server', help: 'How hard the world\'s server is working: tick time against its budget, pace, and how full the world is.',
    async run(_a, ctx) {
      await ctx.server.poll();
      const load = ctx.server.latest;
      if (ctx.server.error) ctx.out(`The server's measurements can't be read just now: ${ctx.server.error}.`, { level: 'error' });
      if (load) {
        ctx.out(`${ctx.server.remote ? 'The server' : 'This tab (offline)'}: ${loadLine(load)}.`);
        for (const [k, v] of loadRows(load, ctx.server.remote)) ctx.out(`  ${k.padEnd(20)} ${v}`);
      }
      for (const c of counts(ctx.source)) ctx.out(`  ${c.label.padEnd(20)} ${n0(c.n)} of ${n0(c.cap)}${c.n >= c.cap ? '  (full)' : ''}`);
    },
  },
  {
    name: 'where', help: 'Where your wayfarer is.',
    run(_a, ctx) {
      const w = ctx.wayfarer, b = w.body;
      const height = b.y - WAYFARER_RADIUS - SEA_LEVEL;
      const [ax, ay, az] = w.airHere;
      ctx.out(`You are at ${n1(b.x)}, ${n1(b.z)} (east, south), ${height >= 0 ? `${n1(height)} above the sea` : `${n1(-height)} under the surface`}, ${b.form === 'glide' ? 'flying' : b.form === 'swim' ? 'swimming' : b.form === 'stride' ? 'on your feet' : 'falling'}${w.mode === 'embodied' ? '' : ` (camera: ${w.mode})`}.`);
      ctx.out(`Speed ${n1(Math.hypot(b.vx, b.vy, b.vz))} · light ${n0(w.light)} of ${LIGHT_MAX} · the ground here is ${groundAt(b.x, b.z) >= SEA_LEVEL ? `${n1(groundAt(b.x, b.z) - SEA_LEVEL)} above` : `${n1(SEA_LEVEL - groundAt(b.x, b.z))} below`} sea level · air moving ${n1(Math.hypot(ax, az))} across, ${n1(ay)} up.`);
    },
  },
  {
    name: 'goto', usage: 'goto <place>', help: 'Put your wayfarer somewhere else at once: goto 40 -120 (east, south; a third number is a height above the sea), goto shore, goto #12, goto site 3, goto vent 1.',
    run(args, ctx) {
      const w = ctx.wayfarer, s = ctx.source;
      const [a, b, c] = args;
      if (!a) throw new Oops('Where to? goto 40 -120, goto shore, goto #12, goto site 3, goto vent 1');
      if (a === 'shore') {
        const [x, z] = arrivalPoint(0.32);
        w.teleport(x, z);
        return ctx.out('Back on the shore where you arrived.');
      }
      if (a === 'site') {
        const site = [...s.sites()].find((x) => x.id === Number(b));
        if (!site) throw new Oops(`No structure numbered ${b ?? ''}. Try: sites`);
        const r = planOf(site).radius + 4, far = Math.hypot(site.x, site.z) || 1;
        // stand just outside it, on the side away from the middle of the world
        w.teleport(site.x + (site.x / far) * r, site.z + (site.z / far) * r, siteBase(site) + WAYFARER_RADIUS);
        return ctx.out(`Beside structure ${site.id}${site.recipe.name ? `, "${site.recipe.name}"` : ''}: ${describeRecipe(site.recipe)}.`);
      }
      if (a === 'vent') {
        const vents = ventsAt(s.tick(), s.ventPhase());
        const v = vents[Number(b) - 1];
        if (!v) throw new Oops(`Vents are numbered 1 to ${vents.length}. Try: vents`);
        w.teleport(v.x, v.z);
        return ctx.out(`Over vent ${b} (${v.vigour > 0 ? 'flowing' : 'quiet'}). It is ${n0(Math.max(SEA_LEVEL, groundAt(v.x, v.z)) - groundAt(v.x, v.z))} down.`);
      }
      if (a === 'bloom') {
        const blooms = bloomsAt(s.tick(), s.ventPhase());
        const bl = blooms[Number(b) - 1];
        if (!bl) throw new Oops(`Blooms and showers are numbered 1 to ${blooms.length}. Try: blooms`);
        if (bl.vigour <= 0) throw new Oops(`Number ${b} is away just now. Try: blooms`);
        w.teleport(bl.x, bl.z);
        return ctx.out(bl.land ? `Under shower ${b}: the ground here is fruiting.` : `Over bloom ${b}: the water here is rich for a while.`);
      }
      if (a === 'being' || a.startsWith('#') || a === 'picked') {
        const id = a === 'picked' ? ctx.view.selected : idOf(a === 'being' ? b : a);
        const being = id !== null ? s.being(id) : undefined;
        if (!being) throw new Oops(a === 'picked' ? 'No being is picked.' : `No living being #${id}.`);
        w.teleport(being.x + 1.6, being.z, being.y + 0.5);
        ctx.select(being.id);
        return ctx.out(`Beside #${being.id}.`, { being: being.id });
      }
      const x = Number(a), z = Number(b);
      if (!Number.isFinite(x) || !Number.isFinite(z) || b === undefined) throw new Oops('goto needs two numbers (east, south), or: shore, #being, site <n>, vent <n>, bloom <n>');
      const h = c === undefined ? undefined : Number(c);
      if (h !== undefined && !Number.isFinite(h)) throw new Oops('The height is a number above the sea.');
      w.teleport(x, z, h === undefined ? undefined : SEA_LEVEL + h + WAYFARER_RADIUS);
      const body = w.body;
      ctx.out(`At ${place(body.x, body.z)}${h !== undefined ? `, ${n0(body.y - WAYFARER_RADIUS - SEA_LEVEL)} above the sea` : ''}.`);
    },
    complete: (args) => (args.length <= 1 ? ['shore', 'site', 'vent', 'bloom', 'being', 'picked'] : []),
  },
  {
    name: 'pick', usage: 'pick <#being> | none', help: 'Pick a being, as if you had clicked it: its genome shows in the inspector.',
    run(args, ctx) {
      if (!args[0] || args[0] === 'none') {
        ctx.select(null);
        return ctx.out('Nothing picked.');
      }
      const id = idOf(args[0]);
      if (!ctx.source.being(id)) throw new Oops(`No living being #${id}.`);
      ctx.select(id);
      beingLine(ctx, ctx.source.being(id)!);
    },
    complete: () => ['none'],
  },
  {
    name: 'being', usage: 'being [#being]', help: 'What a being is: its line, body, plan and state. With no number, the picked one.',
    run(args, ctx) {
      const s = ctx.source;
      const id = args[0] ? idOf(args[0]) : ctx.view.selected;
      if (id === null) throw new Oops('No being is picked. Try: being #12, or beings');
      const b = s.being(id), lin = s.lineage(id);
      if (!b || !lin) throw new Oops(`No living being #${id}.`);
      const g = lin.genome, ph = phenotypeAt(g, b.age), grown = express(g);
      ctx.out(`Being #${id}: generation ${lin.generation}, ${lin.parentId ? `child of #${lin.parentId}` : 'arose spontaneously'}, ${n0(b.age)} of ${n0(g.lifespan)} ticks old.`, { being: id, hue: g.hue });
      ctx.out(`  Grows as: ${describeBody(g.body)}. ${ph.stage === grown.stage ? `Adult: ${grown.parts} parts` : `A ${stageName(ph.stage)}: ${ph.parts} of ${grown.parts} parts so far, grown at ${n0(grown.grownAt)} ticks`}, reaching ${n1(grown.span)} from its core when grown.`);
      ctx.out(`  Body: ${organs(ctx, id)}. Mass ${n1(ph.mass)}, sight ${n1(ph.sight)}, upkeep ${ph.upkeep.toFixed(2)} a second, energy ${n1(b.energy)} of ${n1(ph.capacity)}.`);
      ctx.out(`  At ${place(b.x, b.z)}, ${b.y >= SEA_LEVEL ? `${n1(b.y - SEA_LEVEL)} above the sea` : `${n1(SEA_LEVEL - b.y)} under the surface`}${onLand(b, g) ? ', on land' : ''}, moving ${n1(Math.hypot(b.vx, b.vy, b.vz))}. ${n0(away(ctx, b.x, b.z))} from you.`);
      ctx.out(`  Plan: ${g.recipe ? `${g.recipe.name ? `"${g.recipe.name}", ` : ''}${describeRecipe(g.recipe)}` : 'none'}. Mutation rate ${g.mutationRate.toFixed(2)}.`);
      const drives = Object.entries(g.behaviour as unknown as Record<string, number>).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 6);
      ctx.out(`  Strongest drives: ${drives.map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}.`);
    },
  },
  {
    name: 'beings', usage: 'beings [order] [how many]', help: `List beings: the nearest ten, unless you say otherwise. Orders: ${Object.keys(SORTS).join(', ')}.`,
    run(args, ctx) {
      const by = args.find((a) => SORTS[a]) ?? 'near';
      const count = Number(args.find((a) => /^\d+$/.test(a)) ?? 10);
      const unknown = args.find((a) => !SORTS[a] && !/^\d+$/.test(a));
      if (unknown) throw new Oops(`beings can be listed by: ${Object.keys(SORTS).join(', ')}`);
      const all = [...ctx.source.beings()];
      if (!all.length) return ctx.out('Nothing is alive.');
      const shown = all.sort(SORTS[by](ctx)).slice(0, Math.min(count, 100));
      ctx.out(`${shown.length} of ${plural(all.length, 'being')}, ${by} first:`);
      for (const b of shown) beingLine(ctx, b);
    },
    complete: () => Object.keys(SORTS),
  },
  {
    name: 'lineages', help: 'The colours of life: how many of each, what their bodies are, where they live.',
    run(_a, ctx) {
      const s = ctx.source;
      interface Kin { n: number; hue: number; parts: number; gen: number; ashore: number; x: number; z: number; roles: Record<string, number>; plans: number }
      const kins = new Map<number, Kin>();
      for (const b of s.beings()) {
        const lin = s.lineage(b.id);
        if (!lin) continue;
        const g = lin.genome, k = Math.floor(g.hue / KIN_DISTANCE);
        let kin = kins.get(k);
        if (!kin) kins.set(k, (kin = { n: 0, hue: (k + 0.5) * KIN_DISTANCE, parts: 0, gen: 0, ashore: 0, x: 0, z: 0, roles: {}, plans: 0 }));
        kin.n++;
        const roles = phenotypeAt(g, Infinity).roles;
        kin.parts += phenotypeAt(g, Infinity).parts;
        kin.gen = Math.max(kin.gen, lin.generation);
        if (onLand(b, g)) kin.ashore++;
        if (g.recipe) kin.plans++;
        kin.x += b.x; kin.z += b.z;
        for (const r of Object.keys(roles) as Role[]) if (r !== 'core' && roles[r]) kin.roles[r] = (kin.roles[r] ?? 0) + roles[r];
      }
      const list = [...kins.values()].sort((a, b) => b.n - a.n);
      if (!list.length) return ctx.out('Nothing is alive.');
      ctx.out(`${plural(list.length, 'colour')} of life (a lineage is three or more of one colour):`);
      for (const k of list) {
        const organsOf = Object.entries(k.roles).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([r, c]) => `${(c / k.n).toFixed(1)} ${roleWords(r as Role)}s`).join(', ');
        ctx.out(`${plural(k.n, 'being').padStart(10)} · up to generation ${k.gen} · ${(k.parts / k.n).toFixed(1)} parts each${organsOf ? ` (${organsOf})` : ''} · ${Math.round((k.ashore / k.n) * 100)}% on land · ${k.plans} carry a plan · around ${place(k.x / k.n, k.z / k.n)}`, { hue: k.hue });
      }
    },
  },
  {
    name: 'sites', help: 'Planned structures, rising and built, and where they stand.',
    run(_a, ctx) {
      const s = ctx.source;
      const sites = [...s.sites()].sort((a, b) => away(ctx, a.x, a.z) - away(ctx, b.x, b.z));
      if (!sites.length) return ctx.out('No planned structures stand or are rising.');
      for (const site of sites) {
        const plan = planOf(site);
        const state = site.done ? `built ${n0(((s.tick() - site.done) * TICK_SECONDS) / 60)} min ago` : `rising, ${site.progress} of ${plan.pieces.length} pieces`;
        ctx.out(`site ${site.id} · ${site.recipe.name ? `"${site.recipe.name}", ` : ''}${describeRecipe(site.recipe)} · ${state} · ${n1(plan.height)} tall · at ${place(site.x, site.z)}${groundAt(site.x, site.z) >= SEA_LEVEL ? ' on land' : ' on the seabed'} · ${n0(away(ctx, site.x, site.z))} away`, { hue: site.hue });
      }
      ctx.out('goto site <n> takes you to one.');
    },
  },
  {
    name: 'designs', help: 'Plans beings worked out on purpose, newest first.',
    run(_a, ctx) {
      const s = ctx.source;
      const designs = [...s.designs()].sort((a, b) => b.asked - a.asked);
      if (!designs.length) return ctx.out('Nobody has designed anything yet.');
      for (const d of designs.slice(0, 20)) {
        const alive = s.being(d.beingId) !== undefined;
        if (!d.recipe) ctx.out(`#${d.beingId} is thinking: it wants ${d.brief.want}.`, { being: alive ? d.beingId : undefined, hue: d.hue });
        else ctx.out(`#${d.beingId}${alive ? '' : ' (dead)'} · ${d.recipe.name ? `"${d.recipe.name}", ` : ''}${describeRecipe(d.recipe)} · by ${d.mind} · ${d.site ? `site ${d.site}` : 'no site yet'}${d.note ? ` · ${d.note}` : ''}`, { being: alive ? d.beingId : undefined, hue: d.hue });
      }
    },
  },
  {
    name: 'petitions', help: 'Petitions to the higher system and its grants: what was asked, where, and how it was answered (see docs/world/PETITIONS.md).',
    run(_a, ctx) {
      const s = ctx.source;
      const grants = s.grants();
      for (const g of grants) {
        ctx.out(`grant ${g.id} · ${g.name} · ${PRIMITIVE_INFO[g.primitive].does} · upkeep ${n1(g.upkeep)} a part · ${g.status === 'faded' ? 'faded' : `${n0(g.bearers)} bear it (at most ${n0(g.peak)}), of ${n0(g.lineages)} ${g.lineages === 1 ? 'people' : 'peoples'}`} · asked about ${NEED_WORDS[g.need]} at ${place(g.x, g.z)} · ${n0(away(ctx, g.x, g.z))} away`, { hue: g.look.hue });
      }
      const asked = [...s.petitions()].sort((a, b) => b.tick - a.tick);
      if (!asked.length && !grants.length) return ctx.out('Nobody has petitioned the higher system yet.');
      for (const p of asked.slice(0, 20)) {
        const alive = s.being(p.beingId) !== undefined;
        const answer = p.status === 'open' ? 'waiting' : p.status === 'beyond' ? `beyond the grammar${p.times > 1 ? ` (asked ${p.times} times)` : ''}` : p.status;
        ctx.out(`#${p.beingId}${alive ? '' : ' (dead)'} asked about ${NEED_WORDS[p.need]} · ${answer}${p.answer ? `: ${p.answer}` : ''} · at ${p.siteId ? `site ${p.siteId}` : place(p.x, p.z)} · ${n0(away(ctx, p.x, p.z))} away`, { being: alive ? p.beingId : undefined, hue: p.hue });
      }
    },
  },
  {
    name: 'made', help: 'The Made: structures that walk, and the frames rising for them (see docs/world/MADE.md). Click one to inspect it.',
    run(_a, ctx) {
      const s = ctx.source;
      const all = [...s.made()];
      const frames = [...s.sites()].filter((x) => x.recipe.made && !x.done);
      if (!all.length && !frames.length) return ctx.out('No Made walk yet, and no frame is rising.');
      for (const m of all) {
        const b = madeBody(m.recipe);
        ctx.out(`Made ${m.id} · ${KIND_NAMES[m.kind]} · ${m.state} · energy ${n0(m.energy)} of ${n0(b.capacity)} · worn ${n0(m.wear * 100)}% · ${m.recipe.made!.power === 'panel' ? 'panels' : 'furnace'} · lamp ${m.lamp ? 'with a core' : 'blank'} · gen ${m.gen}${m.data.wild ? ' · gone wild' : ''} · at ${place(m.x, m.z)} · ${n0(away(ctx, m.x, m.z))} away`, { being: m.id, hue: m.hue });
      }
      for (const f of frames) ctx.out(`frame ${f.id} · ${describeMade(f.recipe)} · ${f.progress} of ${planOf(f).pieces.length} pieces laid · at ${place(f.x, f.z)} · ${n0(away(ctx, f.x, f.z))} away`, { hue: f.hue });
    },
  },
  {
    name: 'vents', help: 'The vents on the sea floor: which are flowing, and where.',
    run(_a, ctx) {
      const s = ctx.source;
      ctx.out(`${ventWords(s.tick(), s.ventPhase())}:`);
      ventsAt(s.tick(), s.ventPhase()).forEach((v, i) => {
        ctx.out(`vent ${i + 1} · ${v.lake ? 'a lake seep' : 'sea floor'} · ${v.vigour > 0 ? `flowing at ${Math.round(v.vigour * 100)}%` : 'quiet'} · at ${place(v.x, v.z)} · ${n0(away(ctx, v.x, v.z))} away`);
      });
    },
  },
  {
    name: 'blooms', help: 'Blooms at sea and showers on land: food for a while, in places that have to be found.',
    run(_a, ctx) {
      const s = ctx.source;
      ctx.out(`${bloomWords(s.tick(), s.ventPhase())}:`);
      bloomsAt(s.tick(), s.ventPhase()).forEach((bl, i) => {
        const what = bl.land ? 'shower' : 'bloom';
        ctx.out(bl.vigour > 0
          ? `${what} ${i + 1} · at ${Math.round(bl.vigour * 100)}% · at ${place(bl.x, bl.z)} · ${n0(away(ctx, bl.x, bl.z))} away`
          : `${what} ${i + 1} · away`);
      });
    },
  },
  {
    name: 'sky', help: 'The hour, the season and how much light there is.',
    run(_a, ctx) {
      const tick = ctx.source.tick();
      if (!climate.dayTicks) return ctx.out('Endless noon: this world has no night.');
      const sun = sunAt(tick, ctx.wayfarer.body.z);
      const left = climate.dayTicks - (tick % climate.dayTicks);
      ctx.out(`${skyWords(tick)}. Light where you are: ${Math.round(sun.light * 100)}%. The day turns over in ${n0((left * TICK_SECONDS) / (perf.tickRate ? perf.tickRate * TICK_SECONDS : 1))} s.`);
    },
  },
  {
    name: 'params', usage: 'params [word]', help: 'List the dials (all of them, or those whose name has the word in it).',
    run(args, ctx) {
      const list = args[0] ? ctx.params.match(args[0]) : ctx.params.list;
      if (!list.length) throw new Oops(`No dial has "${args[0]}" in its name.`);
      for (const p of list) paramLine(ctx, p);
    },
    complete: (_a, ctx) => [...new Set(ctx.params.list.map((p) => p.name.split('.')[0]))],
  },
  {
    name: 'get', usage: 'get <dial>', help: 'Show one dial.',
    run(args, ctx) {
      paramLine(ctx, dial(ctx, args[0]));
    },
    complete: (args, ctx) => (args.length <= 1 ? paramNames(ctx) : []),
  },
  {
    name: 'set', usage: 'set <dial> <value>', help: 'Turn a dial. Changes to ui.* and render.* are kept in this browser.',
    run(args, ctx) {
      const p = dial(ctx, args[0]);
      if (args[1] === undefined) throw new Oops(`set ${p.name} to what? It is ${show(p.get())}.`);
      const v = ctx.params.set(p, args[1]);
      ctx.out(`${p.name} = ${show(v)}`);
    },
    complete(args, ctx) {
      if (args.length <= 1) return paramNames(ctx);
      const p = ctx.params.find(args[0]);
      return !p || args.length > 2 ? [] : p.type === 'bool' ? ['on', 'off'] : p.type === 'choice' ? [...(p.choices ?? [])] : [];
    },
  },
  {
    name: 'toggle', usage: 'toggle <dial>', help: 'Switch an on-or-off dial over.',
    run(args, ctx) {
      const p = dial(ctx, args[0]);
      if (p.type !== 'bool') throw new Oops(`${p.name} is not on-or-off. Use: set ${p.name} <value>`);
      ctx.out(`${p.name} = ${show(ctx.params.set(p, !p.get()))}`);
    },
    complete: (args, ctx) => (args.length <= 1 ? ctx.params.list.filter((p) => p.type === 'bool').map((p) => p.name) : []),
  },
  {
    name: 'reset', usage: 'reset <dial> | <group> | all', help: 'Put a dial, a group of them (ui, render…) or all of them back as they were made.',
    run(args, ctx) {
      if (!args[0]) throw new Oops('reset what? A dial, a group such as render, or all.');
      const exact = ctx.params.find(args[0]);
      const list = exact ? [exact] : ctx.params.list.filter((p) => args[0] === 'all' || p.name.startsWith(`${args[0]}.`));
      if (!list.length) throw new Oops(`No dial or group called "${args[0]}".`);
      let n = 0;
      for (const p of list) {
        if (p.locked?.() || !ctx.params.changed(p)) continue;
        ctx.params.reset(p);
        n++;
      }
      ctx.out(n ? `${plural(n, 'dial')} put back.` : 'Nothing there had been changed.');
    },
    complete: (args, ctx) => (args.length <= 1 ? ['all', ...new Set(ctx.params.list.map((p) => p.name.split('.')[0])), ...paramNames(ctx)] : []),
  },
  {
    name: 'hud', usage: 'hud [panel] [on|off]',
    help: `Show or hide everything laid over the world, as the H key does, or one panel: ${PANELS.map((p) => p.word).join(', ')}. The console stays.`,
    run(args, ctx) {
      const one = PANELS.find((p) => p.word === args[0]?.toLowerCase());
      const p = ctx.params.find(one ? `ui.${one.word}` : 'ui.hud')!;
      const want = one ? args[1] : args[0];
      const now = ctx.params.set(p, want ?? !p.get());
      if (!one) return ctx.out(now ? 'Everything is shown.' : 'Everything is hidden. H, or hud on, shows it again.');
      ctx.out(`The ${one.label} is ${show(now)}.${now && !ctx.params.find('ui.hud')!.get() ? ' Everything is hidden just now: H, or hud on, shows it.' : ''}`);
    },
    complete: (args) => (args.length <= 1 ? [...PANELS.map((p) => p.word), 'on', 'off'] : args.length === 2 && PANELS.some((p) => p.word === args[0]) ? ['on', 'off'] : []),
  },
  {
    name: 'pause', help: 'Stop the world. In the live world this stops it for everyone, like the Pause button.',
    run(_a, ctx) {
      ctx.source.setPaused(true);
      ctx.out('The world is paused. resume starts it again.');
    },
  },
  {
    name: 'resume', help: 'Start the world again.',
    run(_a, ctx) {
      ctx.source.setPaused(false);
      ctx.out('The world runs.');
    },
  },
  {
    name: 'light', usage: 'light [amount]', help: 'Your wayfarer\'s light: show it, or fill it for trying things out.',
    run(args, ctx) {
      const w = ctx.wayfarer;
      if (args[0] !== undefined) {
        const v = Number(args[0]);
        if (!Number.isFinite(v)) throw new Oops('light takes a number from 0 to 100.');
        w.light = Math.min(LIGHT_MAX, Math.max(0, v));
      }
      ctx.out(`Light ${n0(w.light)} of ${LIGHT_MAX}.`);
    },
  },
  {
    name: 'sql', usage: 'sql <select…>', help: 'Ask the live world\'s database a question, such as: sql select * from world',
    async run(_a, ctx, rest) {
      if (!ctx.sqlUrl) throw new Oops('There is no database to ask: this world is simulated in this tab.');
      if (!/^select\b/i.test(rest)) throw new Oops('Only questions can be asked here: start with select. Tables: world, being, genome, food, piece, site, design, chronicle, stat, wayfarer.');
      const res = await fetch(ctx.sqlUrl, { method: 'POST', body: rest });
      const text = await res.text();
      if (!res.ok) throw new Oops(`The database said no: ${text.slice(0, 300)}`);
      const [table] = JSON.parse(text, (_k, v) => v) as [{ schema: { elements: { name: { some?: string } }[] }; rows: unknown[][] }];
      const names = table.schema.elements.map((e, i) => e.name.some ?? `column${i}`);
      const cell = (v: unknown) => {
        const t = typeof v === 'string' ? v : typeof v === 'number' ? String(Number.isInteger(v) ? v : Math.round(v * 100) / 100) : JSON.stringify(v);
        return t.length > 28 ? `${t.slice(0, 27)}…` : t;
      };
      const rows = table.rows.slice(0, 30).map((r) => r.map(cell));
      const wide = names.map((n, i) => Math.max(n.length, ...rows.map((r) => r[i]?.length ?? 0)));
      ctx.out(names.map((n, i) => n.padEnd(wide[i])).join('  '));
      for (const r of rows) ctx.out(r.map((c, i) => c.padEnd(wide[i])).join('  '));
      ctx.out(`${plural(table.rows.length, 'row')}${table.rows.length > rows.length ? `, the first ${rows.length} shown` : ''}.`);
    },
  },
  {
    name: 'shot', help: 'Save a picture of the world as it is drawn now (without the panels).',
    run(_a, ctx) {
      const canvas = ctx.view.renderer.domElement;
      canvas.toBlob((blob) => {
        if (!blob) return ctx.out('The picture could not be made.', { level: 'error' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `continuum-tick-${ctx.source.tick()}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        ctx.out(`Saved ${a.download} (${canvas.width} × ${canvas.height}).`);
      }, 'image/png');
    },
  },
  {
    name: 'copy', help: 'Copy the log, as it is shown now, to the clipboard.',
    async run(_a, ctx) {
      const text = ctx.logText();
      try {
        await navigator.clipboard.writeText(text);
        ctx.out(`${text.split('\n').length} lines copied.`);
      } catch {
        throw new Oops('The browser would not let the page use the clipboard.');
      }
    },
  },
  { name: 'clear', help: 'Empty the log.', run: (_a, ctx) => ctx.clear() },
  { name: 'close', help: 'Close the console (so do F5, ` and Esc).', run: (_a, ctx) => ctx.close() },
  { name: 'reload', help: 'Load the page again.', run: () => location.reload() },
];

/** A recorded profile in a few lines: the frame rate, the bad seconds and what was on screen in them. */
function profileLines(ctx: Ctx, p: Profile): void {
  const s = p.summary;
  if (!s.frames) return ctx.out('No frames were drawn while recording (was the tab hidden?).', { level: 'warn' });
  ctx.out(`Profile ${p.id}: ${n0(s.frames)} frames in ${n1(s.secs)} s, ${n1(s.fps)} a second. Frame time ${n1(s.p50)} ms in the middle, ${n1(s.p95)} at the 95th hundredth, ${n1(s.p99)} at the 99th, worst ${n0(s.worst)}.`);
  ctx.out(`${Math.round(s.slow * 100)}% of frames under 30 a second; ${n0(s.hitches)} ${s.hitches === 1 ? 'hitch' : 'hitches'} over 100 ms. This page's own work: ${n1(s.work)} ms a frame (95th hundredth ${n1(s.work95)}); the rest is the graphics card and waiting for the screen.`);
  const worst = [...p.seconds].filter((x) => x.frames).sort((a, b) => a.frames - b.frames).slice(0, 3);
  for (const x of worst) ctx.out(`  second ${x.t}: ${x.frames} frames · ${n0(x.calls)} draws · ${n0(x.tris)} triangles · pixels × ${x.pr} · ${n0(x.beings)} beings · ${x.cam} at ${x.x}, ${x.z}`);
  ctx.out(`${p.device.gpu} · ${p.start.w} × ${p.start.h}`);
}

function find(name: string): Command | undefined {
  const n = name.toLowerCase();
  return COMMANDS.find((c) => c.name === n);
}

function dial(ctx: Ctx, name: string | undefined): Param {
  if (!name) throw new Oops('Which dial? params lists them.');
  const exact = ctx.params.find(name);
  if (exact) return exact;
  const near = ctx.params.match(name);
  if (near.length === 1) return near[0];
  throw new Oops(near.length ? `"${name}" could be: ${near.map((p) => p.name).join(', ')}` : `No dial called "${name}". params lists them.`);
}

/** Carry out a typed line. Problems come back as a line of the answer, never as a throw. */
export async function run(line: string, ctx: Ctx): Promise<void> {
  const text = line.trim();
  if (!text) return;
  const [name, ...args] = text.split(/\s+/);
  const c = find(name);
  if (!c) {
    const like = COMMANDS.filter((x) => x.name.startsWith(name.toLowerCase())).map((x) => x.name);
    return ctx.out(`No command "${name}".${like.length ? ` Did you mean ${like.join(' or ')}?` : ''} Type help for the list.`, { level: 'error' });
  }
  try {
    await c.run(args, ctx, text.slice(name.length).trim());
  } catch (err) {
    if (err instanceof Oops) ctx.out(err.message, { level: 'error' });
    else {
      ctx.out(`${c.name} failed: ${err instanceof Error ? err.message : String(err)}`, { level: 'error' });
      console.error(err);
    }
  }
}

/**
 * Finish the word being typed. Returns the line with as much of it completed
 * as is certain, and the candidates if there is more than one.
 */
export function complete(line: string, ctx: Ctx): { line: string; options: string[] } {
  const parts = line.replace(/^\s+/, '').split(/\s+/);
  const word = parts[parts.length - 1] ?? '';
  let pool: string[];
  if (parts.length <= 1) pool = COMMANDS.map((c) => c.name);
  else pool = find(parts[0])?.complete?.(parts.slice(1), ctx) ?? [];
  const lower = word.toLowerCase();
  const options = pool.filter((o) => o.toLowerCase().startsWith(lower));
  if (!options.length) return { line, options: [] };
  let common = options[0];
  for (const o of options) while (!o.toLowerCase().startsWith(common.toLowerCase())) common = common.slice(0, -1);
  const done = options.length === 1 ? `${options[0]} ` : common.length > word.length ? common : word;
  return { line: [...parts.slice(0, -1), done].join(' '), options: options.length > 1 ? options : [] };
}
