/** The 2D overlay: numbers, chart, chronicle and the genome inspector. */
import { describeRecipe, expandRecipe, express, PLAN_HEIGHT, planOf, type Plan, type Recipe } from '@sim';
import type { StatView, WorldSource } from './source';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });

export class Hud {
  private lastChronicleKey = '';
  onPickBeing: (id: number) => void = () => {};
  onPickSite: (id: number | null) => void = () => {};
  private pickedSite: number | null = null;
  private shownSite: number | null = null;

  constructor(private source: WorldSource) {
    $('events').addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest('li[data-being]') as HTMLElement | null;
      if (li) this.onPickBeing(Number(li.dataset.being));
    });
    $('planList').addEventListener('click', (e) => {
      const structure = (e.target as HTMLElement).closest('li[data-site]') as HTMLElement | null;
      if (structure) {
        // click a rising or built structure to highlight it in the dish; click it again to clear
        const id = Number(structure.dataset.site);
        return this.pickSite(id === this.pickedSite ? null : id);
      }
      const li = (e.target as HTMLElement).closest('li[data-plan]') as HTMLElement | null;
      if (!li) return;
      // any living being that carries this plan (the one listed may have died since)
      for (const b of this.source.beings()) {
        const r = this.source.lineage(b.id)?.genome.recipe;
        if (r && describeRecipe(r) === li.dataset.plan) return this.onPickBeing(b.id);
      }
    });
  }

  setSource(source: WorldSource, note?: string) {
    this.source = source;
    this.lastChronicleKey = '';
    const badge = $('mode');
    badge.textContent = note ? `${source.label} (${note})` : source.label;
    badge.className = `badge ${source.kind}`;
    $('speedWrap').style.display = source.kind === 'local' ? '' : 'none';
  }

  update(selected: number | null) {
    const s = this.source;
    const stats = s.stats();
    const last: StatView | undefined = stats[stats.length - 1];
    let pop = 0;
    for (const _ of s.beings()) pop++;
    let food = 0;
    for (const _ of s.food()) food++;
    let pieces = 0, tallest = 0;
    for (const p of s.pieces()) {
      pieces++;
      tallest = Math.max(tallest, p.y + p.sy / 2);
    }
    let standing = 0, underWay = 0;
    for (const site of s.sites()) site.done ? standing++ : underWay++;
    $('numbers').innerHTML = [
      ['Tick', fmt(s.tick())],
      ['Beings', fmt(pop)],
      ['Nutrients', fmt(food)],
      ['Highest generation', last ? fmt(last.maxGeneration) : '–'],
      ['Mean body parts', last ? fmt(last.meanParts, 2) : '–'],
      ['Lineages (by colour)', last ? fmt(last.species) : '–'],
      ['With mouths', last ? fmt(last.predators) : '–'],
      ['With light organs', last ? fmt(last.producers) : '–'],
      ['Building pieces', fmt(pieces)],
      ['Tallest structure', pieces ? fmt(tallest, 1) : '–'],
      ['Planned structures', `${fmt(standing)} built, ${fmt(underWay)} rising`],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('pause').textContent = s.paused() ? 'Resume' : 'Pause';
    this.drawChart(stats);
    this.drawChronicle();
    this.drawInspector(selected);
    this.drawPlans();
  }

  private lastPlansAt = 0;
  private lastPlansKey = '';

  /**
   * What is being planned: structures rising now, then the plans living beings
   * carry, most common first. Each has a small picture of the finished thing.
   */
  private drawPlans() {
    const now = performance.now();
    if (now - this.lastPlansAt < 1000 && this.shownSite === this.pickedSite) return;
    this.lastPlansAt = now;
    const s = this.source;
    interface Row { group: string; key: string; hue: number; plan: Plan; text: string; who: string; site: number; built: number }
    const rows: Row[] = [];
    const sites = [...s.sites()];
    if (this.pickedSite !== null && !sites.some((x) => x.id === this.pickedSite)) this.pickSite(null); // it weathered away
    for (const site of sites.filter((x) => !x.done).sort((a, b) => b.founded - a.founded)) {
      const plan = planOf(site);
      rows.push({
        group: 'Rising now', key: `site${site.id}:${site.progress}`, hue: site.hue, plan, text: describeRecipe(site.recipe),
        who: `${site.progress} of ${plan.pieces.length} pieces laid`, site: site.id, built: site.progress,
      });
    }
    for (const site of sites.filter((x) => x.done).sort((a, b) => b.done - a.done)) {
      const plan = planOf(site);
      rows.push({
        group: 'Built', key: `site${site.id}:done`, hue: site.hue, plan, text: describeRecipe(site.recipe),
        who: `finished at tick ${fmt(site.done)} · ${plan.pieces.length} pieces, ${plan.height.toFixed(1)} tall`, site: site.id, built: plan.pieces.length,
      });
    }
    const carried = new Map<string, { n: number; hue: number; recipe: Recipe }>();
    for (const b of s.beings()) {
      const g = s.lineage(b.id)?.genome;
      if (!g?.recipe) continue;
      const text = describeRecipe(g.recipe);
      const c = carried.get(text);
      if (c) c.n++;
      else carried.set(text, { n: 1, hue: g.hue, recipe: g.recipe });
    }
    for (const [text, c] of [...carried].sort((a, b) => b[1].n - a[1].n).slice(0, 8)) {
      const plan = expandRecipe(c.recipe, PLAN_HEIGHT);
      rows.push({
        group: 'Carried by living beings', key: `gene:${text}:${c.n}`, hue: c.hue, plan, text,
        who: `${c.n} ${c.n === 1 ? 'being' : 'beings'} · ${plan.pieces.length} pieces, ${plan.height.toFixed(1)} tall`, site: 0, built: plan.pieces.length,
      });
    }
    const key = `${this.pickedSite}|` + rows.map((r) => r.key).join('|');
    this.shownSite = this.pickedSite;
    if (key === this.lastPlansKey) return;
    this.lastPlansKey = key;
    const list = $('planList');
    let group = '';
    list.innerHTML = rows.length
      ? rows.map((r) => {
          const head = r.group !== group ? `<li class="head">${(group = r.group)}</li>` : '';
          const attr = r.site ? `data-site="${r.site}"${r.site === this.pickedSite ? ' class="on"' : ''}` : `data-plan="${escapeHtml(r.text)}"`;
          return `${head}<li ${attr}><canvas width="88" height="88"></canvas><div>${escapeHtml(r.text)}<div class="who">${r.who}</div></div></li>`;
        }).join('')
      : '<li class="empty">Nothing is planned or built right now.</li>';
    list.querySelectorAll('canvas').forEach((c, i) => drawPlan(c, rows[i].plan, rows[i].hue, rows[i].built));
  }

  /** Highlight a structure in the dish (null clears it). */
  private pickSite(id: number | null) {
    this.pickedSite = id;
    this.onPickSite(id);
  }

  private drawChart(stats: StatView[]) {
    const c = $<HTMLCanvasElement>('chart');
    const g = c.getContext('2d')!;
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(140,190,255,0.06)';
    g.fillRect(0, 0, w, h);
    if (stats.length < 2) {
      g.fillStyle = '#6f8aa6';
      g.font = '11px sans-serif';
      g.fillText('population chart fills in every 5 s…', 8, h / 2 + 4);
      return;
    }
    const series: [keyof StatView, string][] = [['population', '#4ea3ff'], ['predators', '#ff7a6b'], ['producers', '#7ee07e']];
    const max = Math.max(10, ...stats.map((s) => s.population));
    for (const [key, color] of series) {
      g.strokeStyle = color;
      g.lineWidth = 1.5;
      g.beginPath();
      stats.forEach((s, i) => {
        const x = (i / (stats.length - 1)) * (w - 4) + 2;
        const y = h - 3 - ((s[key] as number) / max) * (h - 8);
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      });
      g.stroke();
    }
    g.fillStyle = '#6f8aa6';
    g.font = '10px sans-serif';
    g.fillText(`max ${max}`, 4, 11);
  }

  private drawChronicle() {
    const log = this.source.chronicle();
    const key = `${log.length}:${log[log.length - 1]?.tick ?? 0}:${log[log.length - 1]?.text ?? ''}`;
    if (key === this.lastChronicleKey) return;
    this.lastChronicleKey = key;
    $('events').innerHTML = log
      .slice(-60)
      .reverse()
      .map((e) => `<li class="${e.kind}" ${e.beingId ? `data-being="${e.beingId}"` : ''}><span class="t">t${e.tick}</span>${escapeHtml(e.text)}</li>`)
      .join('');
  }

  private drawInspector(id: number | null) {
    const panel = $('inspector');
    const b = id !== null ? this.source.being(id) : undefined;
    const lin = id !== null ? this.source.lineage(id) : undefined;
    if (!b || !lin) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    const g = lin.genome;
    const ph = express(g);
    $('insTitle').textContent = `Being #${b.id}`;
    $('insStats').innerHTML = [
      ['Generation', fmt(lin.generation)],
      ['Parent', lin.parentId ? `#${lin.parentId}` : 'arose spontaneously'],
      ['Age', `${fmt(b.age)} / ${fmt(g.lifespan)} ticks`],
      ['Energy', `${fmt(b.energy, 1)} / ${fmt(ph.capacity, 1)}`],
      ['Upkeep', `${fmt(ph.upkeep, 2)} per s`],
      ['Mass', fmt(ph.mass, 2)],
      ['Sight', fmt(ph.sight, 1)],
      ['Builds', `${g.style.shape}s ${fmt(g.style.w, 1)} × ${fmt(g.style.h, 1)} × ${fmt(g.style.d, 1)}, turn ${fmt((g.style.turn * 180) / Math.PI)}°, align ${fmt(g.style.align, 2)}`],
      ['Plan', g.recipe ? `${describeRecipe(g.recipe)} (${expandRecipe(g.recipe, PLAN_HEIGHT).pieces.length} pieces)` : 'none'],
      ['Cognition', `Tier ${g.cognition.tier} (reflex)`],
      ['Mutation rate', fmt(g.mutationRate, 2)],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('insParts').innerHTML = g.body.map((p) => `<li>${p.role} · ${p.shape} · ${p.size.toFixed(2)}</li>`).join('');
    const beh = g.behaviour as unknown as Record<string, number>;
    $('insBehaviour').innerHTML = Object.entries(beh)
      .map(([k, v]) => `<div class="bar ${v < 0 ? 'neg' : ''}"><span>${k}</span><i style="width:${Math.min(100, Math.abs(v) * 66)}%"></i><span>${v.toFixed(2)}</span></div>`)
      .join('');
    const raw = JSON.stringify(g, null, 1);
    const pre = $('insRaw');
    if (pre.textContent !== raw) pre.textContent = raw;
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** A small picture of a plan, seen from above and to one side. Pieces not yet laid are drawn faint. */
function drawPlan(c: HTMLCanvasElement, plan: Plan, hue: number, built: number) {
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  if (!plan.pieces.length) return;
  const sx = (x: number, z: number) => (x - z) * 0.8;
  const sy = (x: number, y: number, z: number) => -y - (x + z) * 0.4;
  // each piece is a box: corners of its footprint, turned, at its underside and top
  const boxes = plan.pieces.map((p, i) => {
    const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw);
    const corners = ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([u, v]) => {
      const lx = (u * p.sx) / 2, lz = (v * p.sz) / 2;
      return [p.x + cs * lx + sn * lz, p.z - sn * lx + cs * lz] as const;
    });
    return { p, i, corners };
  });
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const b of boxes) for (const [x, z] of b.corners) for (const y of [b.p.y, b.p.y + b.p.sy]) {
    x0 = Math.min(x0, sx(x, z)); x1 = Math.max(x1, sx(x, z));
    y0 = Math.min(y0, sy(x, y, z)); y1 = Math.max(y1, sy(x, y, z));
  }
  const k = Math.min((c.width - 12) / Math.max(x1 - x0, 0.5), (c.height - 12) / Math.max(y1 - y0, 0.5));
  const px = (x: number, z: number) => c.width / 2 + (sx(x, z) - (x0 + x1) / 2) * k;
  const py = (x: number, y: number, z: number) => c.height / 2 + (sy(x, y, z) - (y0 + y1) / 2) * k;
  // far and low pieces first
  boxes.sort((a, b) => a.p.y - b.p.y || a.p.x + a.p.z - (b.p.x + b.p.z));
  for (const { p, i, corners } of boxes) {
    g.globalAlpha = i < built ? 1 : 0.35;
    const top = p.y + p.sy;
    const face = (pts: (readonly [number, number, number])[], light: number) => {
      g.beginPath();
      pts.forEach(([x, y, z], n) => (n ? g.lineTo(px(x, z), py(x, y, z)) : g.moveTo(px(x, z), py(x, y, z))));
      g.closePath();
      g.fillStyle = `hsl(${hue * 360} 30% ${light}%)`;
      g.fill();
    };
    // the two sides facing the viewer, then the top
    for (let n = 0; n < 4; n++) {
      const a = corners[n], b = corners[(n + 1) % 4];
      const facing = (a[0] + b[0]) / 2 - p.x + ((a[1] + b[1]) / 2 - p.z);
      if (facing <= 0) continue;
      face([[a[0], p.y, a[1]], [b[0], p.y, b[1]], [b[0], top, b[1]], [a[0], top, a[1]]], 38 + 8 * n % 16);
    }
    face(corners.map(([x, z]) => [x, top, z] as const), 68);
  }
  g.globalAlpha = 1;
}
