/** The 2D overlay: numbers, chart, chronicle and the genome inspector. */
import { describeRecipe, expandRecipe, express, PLAN_HEIGHT } from '@sim';
import type { StatView, WorldSource } from './source';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });

export class Hud {
  private lastChronicleKey = '';
  onPickBeing: (id: number) => void = () => {};

  constructor(private source: WorldSource) {
    $('events').addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest('li[data-being]') as HTMLElement | null;
      if (li) this.onPickBeing(Number(li.dataset.being));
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
