/** The 2D overlay: numbers, chart, chronicle and the genome inspector. */
import { kinTint } from './look/kin';
import { GRANT_ROLES, isGrantRole, kindOf, PRIMITIVE_INFO, NEED_WORDS, roleWord, bodyOf, describeCaste, describeGraft, FLIGHT_WORDS, wingWords, ADULT, aloft, beatOf, canSing, describeDisplay, describeSong, describeTaste, duskAt, isSpeaker, lastSang, songOf, MATE_WINDOW, callRangeOf, glowRange, mindOf, bloomsAt, BUILD_FED, climate, seasonName, sunAt, ventsAt, describeBody, describeSkin, describeRecipe, DESIGN_PATIENCE, DesignTier, expandRecipe, exposureOf, groundAt, groupsOf, layout, onLand, phenotypeAt, stageName, PLAN_HEIGHT, planOf, planStateOf, raftCensus, SEA_LEVEL, TICK_SECONDS, toward, vividness, describeMade, KIND_JOBS, KIND_NAMES, madeBody, madeRules, madeUpkeep, type Genome, type Plan, type Recipe, type Site } from '@sim';
import { packGenome } from './bench/link';
import { perf } from './console/perf';
import type { BeingView, MadeView, StatView, WorldSource } from './source';
import { airborne } from './airborne';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });

export class Hud {
  private lastChronicleKey = '';
  onPickBeing: (id: number) => void = () => {};
  onPickSite: (id: number | null) => void = () => {};
  /** Called while the pointer is over a structure in the panel (null when it leaves). */
  onPeekSite: (id: number | null) => void = () => {};
  private pickedSite: number | null = null;
  private tab: Tab = 'rising';
  private tabChosen = false; // until a tab is picked, the panel shows whichever has something in it

  /** The genome in the inspector, for "Open on the bench". */
  private inspected?: Genome;
  private inspectedId = 0;

  constructor(private source: WorldSource) {
    // the bench opens in a new tab with this genome packed in its link, so it works offline as well as live
    $('insBench').addEventListener('click', async () => {
      if (!this.inspected) return;
      window.open(`/bench.html#g=${await packGenome(this.inspected)}&stage=all`, '_blank');
    });
    $('insLab').addEventListener('click', () => {
      if (this.inspectedId) window.open(`/bench.html#room=lab&fork=${this.inspectedId}`, '_blank');
    });
    $('events').addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest('li[data-being]') as HTMLElement | null;
      if (li) this.onPickBeing(Number(li.dataset.being));
    });
    const list = $('planList');
    list.addEventListener('click', (e) => {
      const structure = (e.target as HTMLElement).closest('li[data-site]') as HTMLElement | null;
      if (structure) {
        // click a rising or built structure to keep it marked and turn the camera to it; click it again to clear
        const id = Number(structure.dataset.site);
        return this.pickSite(id === this.pickedSite ? null : id);
      }
      const designer = (e.target as HTMLElement).closest('li[data-designer]') as HTMLElement | null;
      if (designer) return this.onPickBeing(Number(designer.dataset.designer)); // still alive and not yet marked out
      const li = (e.target as HTMLElement).closest('li[data-plan]') as HTMLElement | null;
      if (!li) return;
      // any living being that carries this plan (the one listed may have died since)
      for (const b of this.source.beings()) {
        const r = this.source.lineage(b.id)?.genome.recipe;
        if (r && describeRecipe(r) === li.dataset.plan) return this.onPickBeing(b.id);
      }
    });
    // pointing at a structure marks it in the world straight away
    list.addEventListener('pointerover', (e) => {
      const li = (e.target as HTMLElement).closest('li[data-site]') as HTMLElement | null;
      this.onPeekSite(li ? Number(li.dataset.site) : null);
    });
    list.addEventListener('pointerleave', () => this.onPeekSite(null));
    $('planTabs').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button[data-tab]') as HTMLElement | null;
      if (!b) return;
      this.tab = b.dataset.tab as Tab;
      this.tabChosen = true;
      this.drawPlans(true);
    });
    const panel = $('plans'), toggle = $('plansToggle');
    const fold = (yes: boolean) => {
      panel.classList.toggle('collapsed', yes);
      toggle.textContent = yes ? 'Show' : 'Hide';
      toggle.setAttribute('aria-expanded', String(!yes));
      try { localStorage.setItem('continuum.plansCollapsed', yes ? '1' : ''); } catch { /* private mode */ }
    };
    toggle.addEventListener('click', () => fold(!panel.classList.contains('collapsed')));
    try { if (localStorage.getItem('continuum.plansCollapsed')) fold(true); } catch { /* private mode */ }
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
    let pop = 0, ashore = 0, highest = 0, high = 0, rooted = 0;
    // young born lately, how many of them of two parents; hybrids alive, and beings of a hybrid line
    let young = 0, ofTwo = 0, hybrids = 0, crossed = 0;
    const lately = s.tick() - MATE_WINDOW;
    const organs = new Map<string, number>();
    // the voices (see sim/voices.ts): who could sing at dusk, who is singing now, and the few that speak
    let singers = 0, singing = 0, speakers = 0;
    // in the air (see sim/flight.ts): drifting on gas, gliding (or climbing on rising air), on their wing beats
    let drifting = 0, gliding = 0, flying = 0;
    // self-shaping (see sim/shape.ts): genomes with other bodies, beings grown as one, designed young, grafted bodies
    let withCastes = 0, asCaste = 0, designed = 0, grafted = 0;
    const casteLines = new Map<number, Set<number>>();
    // petitions (see sim/petition.ts): how many beings bear each granted kind now
    const bearing = new Map<number, number>();
    const dusk = duskAt(s.tick()) > 0;
    for (const b of s.beings()) {
      pop++;
      const lin = s.lineage(b.id);
      if (!lin) continue;
      // the newer organs, counted by who carries them now (the phenotype is cached per genome and stage)
      const ph = phenotypeAt(lin.genome, b.age);
      const birth = lin.genome.birth;
      if (lin.born >= lately && lin.parentId) { young++; if (birth?.of) ofTwo++; }
      if (birth?.cross === 0) hybrids++;
      if (birth?.cross !== undefined) crossed++;
      if (lin.genome.castes) {
        withCastes++;
        const c = lin.genome.caste ?? 0;
        if (c) asCaste++;
        const hue = Math.round(lin.genome.hue * 20);
        let seen = casteLines.get(hue);
        if (!seen) casteLines.set(hue, (seen = new Set()));
        seen.add(c);
      }
      if (birth?.designed) designed++;
      if (lin.genome.grafts?.length) grafted++;
      for (const [k, v] of NEW_ORGAN_FIELDS) if (ph[v] > 0) organs.set(k, (organs.get(k) ?? 0) + 1);
      if (ph.perks) for (const r of GRANT_ROLES) if ((ph.roles[r] ?? 0) > 0) { const k = kindOf(r); if (k) bearing.set(k.id, (bearing.get(k.id) ?? 0) + 1); }
      if (canSing(ph, b.energy)) {
        singers++;
        if (dusk) { const song = songOf(lin.genome), at = lastSang(b.id, b.x, b.z, song, s.tick()); if (at !== undefined && at * beatOf(song) < 12) singing++; }
        if (isSpeaker(ph, b.age, lin.genome.lifespan)) speakers++;
      }
      const air = airborne(s, b, ph);
      if (air) { high++; if (air.state === 'drift') drifting++; else if (air.state === 'fly') flying++; else if (air.state !== 'stall') gliding++; }
      else if (ph.root > 0 && ph.stage === grownStage(lin.genome) && Math.hypot(b.vx, b.vy, b.vz) < 0.01) rooted++;
      if (!onLand(b, lin.genome)) continue;
      ashore++;
      highest = Math.max(highest, b.y - SEA_LEVEL);
    }
    let food = 0;
    for (const _ of s.food()) food++;
    let manyBodied = 0;
    for (const seen of casteLines.values()) if (seen.size > 1) manyBodied++;
    let pieces = 0, tallest = 0;
    for (const p of s.pieces()) {
      pieces++;
      tallest = Math.max(tallest, p.y + p.sy / 2 - Math.max(0, groundAt(p.x, p.z)));
    }
    let standing = 0, underWay = 0, frames = 0;
    for (const site of s.sites()) site.recipe.made ? (site.done ? 0 : frames++) : site.done ? standing++ : underWay++;
    // the Made (see sim/made.ts): how many of each kind walk, how many outlived their makers, and frames rising
    const madeKinds = new Map<string, number>();
    let madeAll = 0, wildMade = 0;
    for (const m of s.made()) { madeAll++; madeKinds.set(m.kind, (madeKinds.get(m.kind) ?? 0) + 1); if (m.data.wild) wildMade++; }
    const rafts = raftCensus(s.bonds());
    $('numbers').innerHTML = [
      ['Tick', fmt(s.tick())],
      ...(climate.dayTicks ? [['Sky', skyWords(s.tick())]] : []),
      ...(climate.ventCycle ? [['Vents', ventWords(s.tick(), s.ventPhase())]] : []),
      ...(climate.blooms + climate.showers ? [['Finds', bloomWords(s.tick(), s.ventPhase())]] : []),
      ['Beings', fmt(pop)],
      ['On land', ashore ? `${fmt(ashore)}, up to ${fmt(highest, 0)} above the sea` : 'none yet'],
      ['Rafts', rafts.rafts ? `${fmt(rafts.rafts)}, the largest of ${fmt(rafts.largest)} cells` : 'none yet'],
      ['Bonded', rafts.bonded ? `${fmt(rafts.bonded)} cells (${fmt((100 * rafts.bonded) / Math.max(1, pop))}%)` : 'none'],
      ['Young of two', young ? `${fmt((100 * ofTwo) / young)}% of the ${fmt(young)} born in the last ${fmt((MATE_WINDOW * TICK_SECONDS) / 60)} min alive (the rest divided)` : 'none lately'],
      ['Hybrids', hybrids || crossed ? `${fmt(hybrids)} alive, ${fmt(crossed)} of hybrid lines` : 'none'],
      ['Nutrients', fmt(food)],
      ['Highest generation', last ? fmt(last.maxGeneration) : '–'],
      ['Mean body parts', last ? fmt(last.meanParts, 2) : '–'],
      ['Lineages (by colour)', last ? fmt(last.species) : '–'],
      ['With mouths', last ? fmt(last.predators) : '–'],
      ['With light organs', last ? fmt(last.producers) : '–'],
      ['Newer organs', organs.size ? NEW_ORGAN_FIELDS.filter(([k]) => organs.has(k)).map(([k]) => `${k} ${fmt(organs.get(k)!)}`).join(' · ') : 'none yet'],
      ['Voices', singers ? `${fmt(singers)} can sing${dusk ? `, ${fmt(singing)} in the chorus now` : ''}, ${speakers ? `${fmt(speakers)} speak` : 'none speak'}` : 'none yet'],
      ['In the air', high ? `${fmt(high)}: ${[drifting && `${fmt(drifting)} drifting`, gliding && `${fmt(gliding)} gliding`, flying && `${fmt(flying)} flying`].filter(Boolean).join(', ') || 'falling'}` : 'none'],
      ['Rooted', rooted ? fmt(rooted) : 'none'],
      ['Castes', withCastes ? `${fmt(withCastes)} carry other bodies, ${fmt(asCaste)} grown as one${manyBodied ? `; ${fmt(manyBodied)} ${manyBodied === 1 ? 'hue' : 'hues'} of several bodies` : ''}` : 'none yet'],
      ['Shaped', designed + grafted ? `${fmt(designed)} designed by a parent, ${fmt(grafted)} grafted` : 'none yet'],
      ...this.petitionRows(bearing),
      ['Building pieces', fmt(pieces)],
      ['Tallest structure', pieces ? fmt(tallest, 1) : '–'],
      ['Planned structures', `${fmt(standing)} built, ${fmt(underWay)} rising`],
      ['The Made', madeAll || frames ? `${madeAll ? `${fmt(madeAll)} walk: ${[...madeKinds].map(([k, n]) => `${fmt(n)} ${KIND_NAMES[k as keyof typeof KIND_NAMES]}${n === 1 ? '' : 's'}`).join(', ')}${wildMade ? `, ${fmt(wildMade)} gone wild` : ''}` : 'none walk yet'}${frames ? `; ${fmt(frames)} ${frames === 1 ? 'frame' : 'frames'} rising` : ''}` : 'none yet'],
      ['Frame rate', frameWords()],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('pause').textContent = s.paused() ? 'Resume' : 'Pause';
    // the structures panel below keeps clear of this one, however many rows it has (see #plans in style.css)
    const shown = !document.body.classList.contains('off-panel');
    document.documentElement.style.setProperty('--panel-bottom', `${shown ? Math.round($('panel').getBoundingClientRect().bottom) : 0}px`);
    this.drawChart(stats);
    this.drawChronicle();
    this.drawInspector(selected);
    this.drawPlans();
  }

  private lastPlansAt = 0;
  private planOrder: string[] = []; // carried plans keep their place between refreshes
  private planOrderAt = 0;
  private shownRows = '';

  /**
   * The structures panel, one tab at a time: what is rising now, what stands
   * finished, and the plans living beings carry. Rows keep their place and are
   * updated where they are, so the list doesn't jump under the pointer.
   */
  private drawPlans(force = false) {
    const now = performance.now();
    if (!force && now - this.lastPlansAt < 500) return;
    this.lastPlansAt = now;
    const s = this.source;
    const sites = [...s.sites()];
    if (this.pickedSite !== null && !sites.some((x) => x.id === this.pickedSite)) this.pickSite(null); // it weathered away

    const rising: Row[] = sites.filter((x) => !x.done).sort((a, b) => a.founded - b.founded).map((site) => {
      const plan = planOf(site);
      return {
        id: `site${site.id}`, site: site.id, hue: site.hue, plan, text: describeRecipe(site.recipe), title: site.recipe.name, built: site.progress,
        who: `${site.progress} of ${plan.pieces.length} pieces laid`, share: site.progress / Math.max(1, plan.pieces.length),
      };
    });
    const built: Row[] = sites.filter((x) => x.done).sort((a, b) => b.done - a.done).map((site) => {
      const plan = planOf(site);
      return {
        id: `site${site.id}`, site: site.id, hue: site.hue, plan, text: describeRecipe(site.recipe), title: site.recipe.name, built: plan.pieces.length,
        who: `${plan.pieces.length} pieces · ${plan.height.toFixed(1)} tall · ${ago((s.tick() - site.done) * TICK_SECONDS)}`,
      };
    });
    const carried = new Map<string, { n: number; hue: number; recipe: Recipe }>();
    let carriers = 0;
    for (const b of s.beings()) {
      const g = s.lineage(b.id)?.genome;
      if (!g?.recipe) continue;
      carriers++;
      const text = describeRecipe(g.recipe);
      const c = carried.get(text);
      if (c) c.n++;
      else carried.set(text, { n: 1, hue: g.hue, recipe: g.recipe });
    }
    // most common first, but only re-ranked every few seconds
    if (force || now - this.planOrderAt > 5000 || !this.planOrder.length) {
      this.planOrderAt = now;
      this.planOrder = [...carried].sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([text]) => text);
    }
    const plans: Row[] = this.planOrder.filter((text) => carried.has(text)).map((text) => {
      const c = carried.get(text)!;
      const plan = expandRecipe(c.recipe, PLAN_HEIGHT);
      return {
        id: `gene:${text}`, site: 0, hue: c.hue, plan, text, title: c.recipe.name, built: plan.pieces.length,
        who: `${c.recipe.by ? 'designed by #' + c.recipe.by + ' · ' : ''}${c.n} ${c.n === 1 ? 'being carries' : 'beings carry'} it · ${plan.pieces.length} pieces`, share: c.n / Math.max(1, carriers),
      };
    });

    // Plans worked out on purpose, newest first. One still being thought about has no picture yet.
    const siteById = new Map(sites.map((x) => [x.id, x]));
    const designs: Row[] = [...s.designs()].sort((a, b) => b.asked - a.asked).map((d) => {
      const alive = s.being(d.beingId) !== undefined;
      const site = d.site ? siteById.get(d.site) : undefined;
      const mind = d.tier === DesignTier.Language ? `thought through in words (${d.mind})` : 'worked out by rules';
      if (!d.recipe) {
        const waited = s.tick() - d.asked;
        return {
          id: `design${d.beingId}:0`, site: 0, designer: d.beingId, hue: d.hue, plan: NO_PLAN, built: 0,
          text: `Wants ${d.brief.want}`, title: `#${d.beingId} is thinking…`,
          who: `${d.brief.life} · ${waited < DESIGN_PATIENCE ? 'waiting for words, then it works it out itself' : 'working it out'}`,
        };
      }
      const plan = expandRecipe(d.recipe, PLAN_HEIGHT);
      const state = site ? (site.done ? 'built' : `rising, ${site.progress} of ${plan.pieces.length}`) : d.site ? 'its site is gone' : alive ? 'looking for a place to build it' : 'waiting for its kin to mark it out';
      return {
        id: `design${d.beingId}:${d.site}:${site ? 1 : 0}`, site: site ? site.id : 0, designer: !site && alive ? d.beingId : 0, hue: site?.hue ?? d.hue, plan,
        built: site ? site.progress : 0, text: `${describeRecipe(d.recipe)}. ${d.note}`, title: d.recipe.name ?? describeRecipe(d.recipe),
        who: `#${d.beingId} · ${mind} · ${plan.pieces.length} pieces · ${state}`,
      };
    });

    const tabs: Record<Tab, Row[]> = { rising, built, plans, designs };
    if (!this.tabChosen) this.tab = rising.length ? 'rising' : built.length ? 'built' : plans.length ? 'plans' : 'rising';
    for (const b of $('planTabs').querySelectorAll<HTMLElement>('button[data-tab]')) {
      const tab = b.dataset.tab as Tab;
      b.setAttribute('aria-selected', String(tab === this.tab));
      const n = tab === 'plans' ? carried.size : tab === 'designs' ? designs.filter((r) => r.plan.pieces.length).length : tabs[tab].length;
      const count = b.querySelector('b')!;
      if (count.textContent !== String(n)) count.textContent = String(n);
    }
    const hint = HINTS[this.tab];
    if ($('planHint').textContent !== hint) $('planHint').textContent = hint;

    const rows = tabs[this.tab];
    const list = $('planList');
    const shape = `${this.tab}|` + rows.map((r) => r.id).join('|');
    if (shape !== this.shownRows) {
      // the set of rows changed: rebuild, keeping the scroll position
      this.shownRows = shape;
      const top = list.scrollTop;
      list.innerHTML = rows.length
        ? rows.map((r) => {
            const attr = r.site ? `data-site="${r.site}"` : r.designer ? `data-designer="${r.designer}"` : r.designer === undefined ? `data-plan="${escapeHtml(r.text)}"` : '';
            const words = r.text.replace(/^an? /, '').replace(/^./, (ch) => ch.toUpperCase());
            const name = r.title ? `${escapeHtml(r.title)}<small>${escapeHtml(words)}</small>` : escapeHtml(words);
            return `<li ${attr} title="${escapeHtml(r.text)}"><canvas width="112" height="112" data-built="-1"></canvas><div><div class="name"><span class="dot" style="background:hsl(${kinTint(r.hue) * 360} 70% 60%)"></span>${name}</div><div class="who"></div>${r.share === undefined ? '' : '<div class="meter"><i></i></div>'}</div></li>`;
          }).join('')
        : `<li class="empty">${EMPTY[this.tab]}</li>`;
      list.scrollTop = top;
    }
    if (!rows.length) return;
    [...list.children].forEach((li, i) => {
      const r = rows[i];
      li.classList.toggle('on', r.site !== 0 && r.site === this.pickedSite);
      const who = li.querySelector('.who')!;
      if (who.textContent !== r.who) who.textContent = r.who;
      const bar = li.querySelector<HTMLElement>('.meter i');
      if (bar) {
        bar.style.width = `${Math.round((r.share ?? 0) * 100)}%`;
        bar.style.background = `hsl(${kinTint(r.hue) * 360} 70% 60%)`;
      }
      const c = li.querySelector('canvas')!;
      if (c.dataset.built !== String(r.built)) {
        c.dataset.built = String(r.built);
        drawPlan(c, r.plan, r.hue, r.built);
      }
    });
  }

  /** Highlight a structure in the dish (null clears it). */
  private pickSite(id: number | null) {
    this.pickedSite = id;
    this.onPickSite(id);
    this.drawPlans(true);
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

  /** What a being with a plan is doing about it, or what stops it. */
  private buildingRows(b: { x: number; y: number; z: number; energy: number }, g: Genome): [string, string][] {
    const st = planStateOf(b, g, this.source.sites());
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const of = (site: Site) => `${site.progress} of ${planOf(site).pieces.length} pieces laid`;
    switch (st.state) {
      case 'none': return [];
      case 'no-urge': return [['Building', 'not building: it carries the plan but has no urge to build']];
      case 'hungry': return [['Building', `not building: too hungry (${pct(st.fed)} full, and building takes more than ${pct(BUILD_FED)})`]];
      case 'working': return [['Building', `at work on its kin's structure (${of(st.site)})`]];
      case 'heading': return [['Building', `heading for its kin's structure, ${fmt(st.dist, 1)} away (${of(st.site)})`]];
      case 'stranded': return [['Building', `not building: its kin's structure is ${fmt(st.dist, 1)} away and its body can barely move`]];
      case 'no-room': return [['Building', 'waiting: there is no room for another unfinished structure until one is finished or abandoned']];
      case 'looking': return [['Building', g.behaviour.build < 0.1 ? 'fed enough, but its urge to build is slight' : 'fed enough to build: it may mark out its plan here']];
    }
  }

  /** Inspector rows for a being that is designing or has designed. */
  private designRows(id: number): [string, string][] {
    for (const d of this.source.designs()) {
      if (d.beingId !== id) continue;
      if (!d.recipe) return [['Designing', `thinking: it wants ${escapeHtml(d.brief.want)}`]];
      return [['Its design', `${escapeHtml(d.recipe.name ? `“${d.recipe.name}”, ` : '')}${describeRecipe(d.recipe)} (${expandRecipe(d.recipe, PLAN_HEIGHT).pieces.length} pieces). ${escapeHtml(d.note)}`]];
    }
    return [];
  }

  /** Inspector row for a being that is bonded: how big its raft is, what shape, and how much of the cell faces the open. */
  private raftRows(id: number): [string, string][] {
    for (const raft of groupsOf(this.source.bonds())) {
      if (!raft.ids.includes(id)) continue;
      let bonds = 0;
      for (const bond of this.source.bonds()) if (bond.a === id || bond.b === id) bonds++;
      const open = `${fmt(exposureOf(bonds) * 100)}% of it faces the open`;
      if (raft.ids.length < 3) return [['Raft', `joined to one other cell; ${open}`]];
      return [['Raft', `one of ${raft.ids.length} cells in a ${raft.shape}; holds ${bonds} bond${bonds === 1 ? '' : 's'}; ${open}`]];
    }
    return [['Raft', 'on its own']];
  }

  /** Inspector rows for what a being remembers, what it has set out to do and which mind chose it. */
  private mindRows(b: { id: number; x: number; z: number }): [string, string][] {
    const mind = this.source.mind(b.id), thought = this.source.thought(b.id);
    const tick = this.source.tick();
    const far = (x: number, z: number) => `${fmt(Math.hypot(x - b.x, z - b.z))} units ${toward(x - b.x, z - b.z)}`;
    const rows: [string, string][] = [];
    const places = mind?.places ?? [];
    rows.push(['Remembers', places.length ? places.map((p) => {
      const v = vividness(p, tick);
      return `<span class="place ${p.kind}">${PLACE_WORDS[p.kind]}</span>, ${far(p.x, p.z)} (${v > 0.6 ? 'vivid' : v > 0.3 ? 'fading' : 'faint'}, ${ago2((tick - p.tick) * TICK_SECONDS)})`;
    }).join('<br>') : 'nowhere yet']);
    const g = mind?.goal;
    const by = g ? (g.rung === 0 ? 'its own rules' : `${RUNG_WORDS[g.rung] ?? 'a mind'}${g.mind ? ` (${escapeHtml(g.mind)})` : ''}`) : '';
    rows.push(['Set out to', g ? `${GOAL_WORDS[g.kind]}${g.kind === 'stay' ? '' : `, ${far(g.x, g.z)}`}. Chosen by ${by}, ${fmt(g.sure * 100)}% sure.` : 'nothing in particular: it lives in the moment']);
    if (g?.note) rows.push(['Thinking', `“${escapeHtml(g.note)}”`]);
    if (thought && !thought.answered) rows.push(['Wondering', `unsure what to do next: ${thought.question.options.map((o) => escapeHtml(o.label.toLowerCase())).join(', or ')}`]);
    else if (thought && !g?.note && thought.rung > 0) {
      const chose = thought.question.options.find((o) => o.key === thought.choice);
      rows.push(['Last thought', `${escapeHtml(thought.mind)} chose to ${escapeHtml(chose?.label.toLowerCase() ?? thought.choice)} (${fmt(thought.sure * 100)}% sure)${thought.note ? `: “${escapeHtml(thought.note)}”` : ''}`]);
    }
    return rows;
  }

  /** Who it knows (offline only): who fed it, and who it saw eat its kin. */
  private knownRows(id: number): [string, string][] {
    const known = this.source.known?.(id);
    if (!known?.length) return [];
    return [['Knows', known.map((k) => (k.kind === 'fed' ? `#${k.id}, who fed it` : `#${k.id}, who ate its kin`)).join('<br>')]];
  }

  /** What its newer organs do, in words: only the ones it has. */
  private organRows(b: BeingView, ph: ReturnType<typeof phenotypeAt>): [string, string][] {
    const has: string[] = [];
    if (ph.lantern > 0) has.push(`a lantern (glows ${fmt(glowRange(ph.lantern), 1)} around)`);
    if (ph.hearing > 0) has.push(`ears (hear movers ${fmt(ph.hearing)} away)`);
    if (ph.voice > 0) has.push(`a voice (calls ${fmt(callRangeOf(ph.voice))} far)`);
    if (ph.grip > 0) has.push(`a grip${this.source.held?.(b.id) !== undefined ? ', holding a nutrient' : ''}`);
    if (ph.float > 0) has.push(`a float (${fmt(ph.float * 100)}% gas${aloft(b, ph) ? ', aloft' : ''})`);
    // a wing is any flat part held out from the body (see sim/flight.ts)
    if (ph.wing > 0.05) {
      const air = airborne(this.source, b, ph);
      has.push(`wings ${wingWords(ph)}${air ? `; <b>${FLIGHT_WORDS[air.state]}</b>` : ''}`);
    }
    if (ph.root > 0) has.push(`roots${ph.stage === ADULT ? '' : ' (they take hold when it is grown)'}`);
    if (ph.lobe > 0) {
      const m = mindOf(this.source.lineage(b.id)!.genome);
      has.push(`a lobe (${m.slots} places, thinks with ${RUNG_WORDS[m.rung]})`);
    }
    return has.length ? [['Organs', has.join('<br>')]] : [];
  }

  /**
   * Petitions to the higher system (see sim/petition.ts): how many were made and how they were answered,
   * and the kinds it granted, with how many beings bear each now.
   */
  private petitionRows(bearing: Map<number, number>): string[][] {
    let open = 0, granted = 0, denied = 0, beyond = 0;
    for (const p of this.source.petitions()) {
      if (p.status === 'open') open++;
      else if (p.status === 'granted') granted++;
      else if (p.status === 'denied') denied++;
      else if (p.status === 'beyond') beyond += Math.max(1, p.times);
    }
    const grants = this.source.grants();
    if (!open && !granted && !denied && !beyond && !grants.length) return [['Petitions', 'none yet']];
    const answered = [open && `${fmt(open)} waiting`, granted && `${fmt(granted)} granted`, denied && `${fmt(denied)} denied`, beyond && `${fmt(beyond)} asked beyond the grammar`];
    const rows = [['Petitions', answered.filter(Boolean).join(', ') || 'none lately']];
    if (grants.length) {
      rows.push(['Grants', grants.map((g) => {
        const n = bearing.get(g.id) ?? 0;
        const name = `<b style="color:hsl(${Math.round(g.look.hue * 360)},70%,65%)">${escapeHtml(g.name)}</b>`;
        return `${name} (${escapeHtml(PRIMITIVE_INFO[g.primitive].does)}): ${g.status === 'faded' ? 'faded' : n ? `${fmt(n)} bear it` : 'no bearer now'}`;
      }).join('<br>')]);
    }
    return rows;
  }

  /** Its granted organs, whether it was the first to bear one, and its people's will to petition (see sim/petition.ts). */
  private grantRows(g: Genome, ph: ReturnType<typeof phenotypeAt>): string[][] {
    const rows: string[][] = [];
    const has: string[] = [];
    for (const r of GRANT_ROLES) {
      const n = ph.roles[r] ?? 0;
      if (!n) continue;
      const k = kindOf(r);
      has.push(k ? `${escapeHtml(k.name)}${n > 1 ? ` ×${n}` : ''}: ${escapeHtml(PRIMITIVE_INFO[k.primitive].does)} (power ${fmt(k.power, 2)}, upkeep ${fmt(k.upkeep, 2)} each)` : `${n} husk${n > 1 ? 's' : ''} of a grant that has gone`);
    }
    if (has.length) rows.push(['Granted', has.join('<br>')]);
    const first = g.birth?.granted;
    if (first) {
      const grant = this.source.grants().find((x) => x.id === first);
      rows.push(['First bearer', grant ? `the first to bear ${escapeHtml(grant.name)}, granted to its people when they asked about ${escapeHtml(NEED_WORDS[grant.need])}` : 'the first to bear a granted organ']);
    }
    const gene = g.behaviour.petition ?? 0;
    rows.push(['Petitions', gene < 0.02 ? 'its people do not petition the higher system' : `its people petition ${fmt(gene * 100)}% of the times a trouble keeps coming back at a place of theirs`]);
    return rows;
  }

  /** Its caste, who designed it and why, and the grafts of its life (see sim/shape.ts). */
  private shapeRows(g: Genome): string[][] {
    const rows: string[][] = [];
    if (g.castes) {
      const n = g.castes.of.length + 1, c = g.caste ?? 0;
      const which = c ? `body ${c + 1} of ${n}: ${escapeHtml(describeCaste(g.castes.of[c - 1]))}` : `the main body, of ${n}`;
      rows.push(['Caste', `${which}; its kin's mix steers its young ${fmt(g.castes.mix * 100)}%`]);
    }
    const d = g.birth?.designed;
    if (d) rows.push(['Designed by', `its parent #${d.by}${d.mind && d.mind !== 'rules' ? `, asking ${escapeHtml(d.mind)}` : ''}, because ${escapeHtml(d.why)}`]);
    if (g.grafts?.length) rows.push(['Grafts', g.grafts.map((k) => escapeHtml(describeGraft(k))).join('; ')]);
    else rows.push(['Grafts', `none; it grafts ${fmt((g.behaviour.graft ?? 0) * 100)}% of the times its body falls short`]);
    return rows;
  }

  private drawInspector(id: number | null) {
    const panel = $('inspector');
    const b = id !== null ? this.source.being(id) : undefined;
    const lin = id !== null ? this.source.lineage(id) : undefined;
    if (!b || !lin) {
      const m = id !== null ? [...this.source.made()].find((x) => x.id === id) : undefined;
      if (m) return this.drawMadeInspector(m);
      panel.classList.add('hidden');
      return;
    }
    $('insBench').classList.remove('hidden');
    panel.classList.remove('hidden');
    const g = lin.genome;
    this.inspected = g;
    this.inspectedId = b.id;
    // only a being in the live world can be forked into the lab
    $('insLab').classList.toggle('hidden', this.source.kind !== 'live');
    // the body it has grown so far, and the one it is growing into
    const ph = phenotypeAt(g, b.age), grown = phenotypeAt(g, Infinity);
    $('insTitle').textContent = `Being #${b.id}`;
    $('insStats').innerHTML = [
      ['Generation', fmt(lin.generation)],
      ['Parent', lin.parentId ? (g.birth?.of ? `born of #${lin.parentId} and #${g.birth.of}` : `#${lin.parentId}, by dividing`) : 'arose spontaneously'],
      ...(g.birth?.cross !== undefined ? [['Hybrid', g.birth.cross === 0 ? 'a cross between two colours' : `of a hybrid line, crossed ${g.birth.cross} generation${g.birth.cross === 1 ? '' : 's'} back`]] : []),
      ['Age', `${fmt(b.age)} / ${fmt(g.lifespan)} ticks`],
      ['Stage', ph.stage === grown.stage ? 'adult' : `${stageName(ph.stage)}: ${ph.parts} of ${grown.parts} parts, grown at ${fmt(grown.grownAt)} ticks`],
      ['Body', `${escapeHtml(describeBody(bodyOf(g)))} (${grown.parts} parts, reach ${fmt(grown.span, 1)})`],
      ...(g.skin ? [['Hide', describeSkin(g.skin)]] : []),
      ...this.shapeRows(g),
      ...this.grantRows(g, grown),
      ['Energy', `${fmt(b.energy, 1)} / ${fmt(ph.capacity, 1)}`],
      ['Upkeep', `${fmt(ph.upkeep, 2)} per s`],
      ['Mass', fmt(ph.mass, 2)],
      ['Sight', fmt(ph.sight, 1)],
      ...this.organRows(b, ph),
      ['Builds', `${g.style.shape}s ${fmt(g.style.w, 1)} × ${fmt(g.style.h, 1)} × ${fmt(g.style.d, 1)}, turn ${fmt((g.style.turn * 180) / Math.PI)}°, align ${fmt(g.style.align, 2)}`],
      ['Plan', g.recipe ? `${g.recipe.name ? `“${escapeHtml(g.recipe.name)}”, ` : ''}${describeRecipe(g.recipe)} (${expandRecipe(g.recipe, PLAN_HEIGHT).pieces.length} pieces)` : 'none'],
      ...this.buildingRows(b, g),
      ...this.designRows(b.id),
      ...this.raftRows(b.id),
      ['Raft genes', `turn ${fmt(((g.raft?.bend ?? 0) * 180) / Math.PI)}°, up to ${g.raft?.slots ?? 2} bonds, tissue ${fmt(g.raft?.tissue ?? 0, 2)}`],
      ...this.mindRows(b),
      ...(g.display ? [['Display', describeDisplay(g.display)], ['Taste', describeTaste(g.display)]] : []),
      ['Song', describeSong(songOf(g))],
      ...(isSpeaker(ph, b.age, g.lifespan) ? [['Speaker', `one of the few that speak: what it sees goes into the chronicle in its own words${ph.voice > 0 ? '' : ' (it speaks in light)'}`]] : []),
      ...this.knownRows(b.id),
      ['Mates', `looks for a mate ${fmt(g.behaviour.mate * 100)}% of the times it is ready to divide`],
      ['Mutation rate', fmt(g.mutationRate, 2)],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    // the parts it has now, one line for each kind: "leg · capsule · 0.35 ×12"
    const kinds = new Map<string, number>();
    for (const p of layout(g, ph.stage)) {
      const k = `${isGrantRole(p.role) ? escapeHtml(roleWord(p.role)) : p.role} · ${p.shape} · ${p.size.toFixed(2)}`;
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    $('insParts').innerHTML = [...kinds].map(([k, n]) => `<li>${k}${n > 1 ? ` ×${n}` : ''}</li>`).join('');
    const beh = g.behaviour as unknown as Record<string, number>;
    $('insBehaviour').innerHTML = Object.entries(beh)
      .map(([k, v]) => `<div class="bar ${v < 0 ? 'neg' : ''}"><span>${k}</span><i style="width:${Math.min(100, Math.abs(v) * 66)}%"></i><span>${v.toFixed(2)}</span></div>`)
      .join('');
    const raw = JSON.stringify(g, null, 1);
    const pre = $('insRaw');
    if (pre.textContent !== raw) pre.textContent = raw;
  }

  /** A Made in the inspector: its kind and makers, its power and energy, its lamp, its plan and its reflex table (see sim/made.ts). */
  private drawMadeInspector(m: MadeView) {
    $('inspector').classList.remove('hidden');
    this.inspected = undefined;
    this.inspectedId = 0;
    $('insLab').classList.add('hidden');
    $('insBench').classList.add('hidden');
    const spec = m.recipe.made!, body = madeBody(m.recipe), d = m.data, s = this.source;
    const age = s.tick() - m.born;
    let makers = 0;
    for (const b of s.beings()) { const g = s.lineage(b.id)?.genome; if (g && Math.min(Math.abs(g.hue - m.hue), 1 - Math.abs(g.hue - m.hue)) < 0.05) makers++; }
    const work = m.kind === 'hauler' ? `${fmt(d.hauls)} pieces hauled${d.carry ? `; carrying a ${d.carry.shape}` : ''}`
      : m.kind === 'warden' ? `${fmt(d.drove)} hunters driven off`
      : `${fmt(d.carried)} young carried on ${fmt(d.trips)} trips${d.riders?.length ? `; ${d.riders.length} aboard now` : ''}`;
    $('insTitle').textContent = `Made #${m.id}: a ${KIND_NAMES[m.kind]}`;
    $('insStats').innerHTML = [
      ['Kind', `${KIND_NAMES[m.kind]}: it ${KIND_JOBS[m.kind]}`],
      ['Doing', escapeHtml(MADE_STATE_WORDS[m.state] ?? m.state)],
      ['Makers', `<span style="color:hsl(${Math.round(kinTint(m.hue) * 360)} 70% 65%)">●</span> ${d.wild ? `gone: it has outlived them (since ${ago2(((s.tick() - d.wild) * TICK_SECONDS))})` : `${fmt(makers)} of its people alive`}; planned by #${d.wright}`],
      ['Lineage', m.gen ? `generation ${fmt(m.gen)}, copied by the foundry of Made #${m.parent || '?'}` : 'a wright\'s plan, raised by its people'],
      ['Age', `${fmt(age)} ticks (${fmt((age * TICK_SECONDS) / 60, 1)} min), worn ${fmt(m.wear * 100)}%`],
      ['Power', spec.power === 'panel' ? `leaf-glass panels, ${fmt(body.panel, 1)} square units that bask in the light` : 'a furnace, fed at the living vents'],
      ['Energy', `${fmt(m.energy, 1)} / ${fmt(body.capacity, 0)}${d.starving ? `, empty for ${fmt(d.starving)} ticks` : ''}`],
      ['Upkeep', `${fmt(madeUpkeep(m.recipe), 2)} per s standing, half again walking`],
      ['Lamp', m.lamp ? `holds the core of #${escapeHtml(m.lamp.split(':')[1] ?? '?')}, one of its people who died by its frame: it carries their reflexes` : 'blank'],
      ['Plan', escapeHtml(describeMade(m.recipe))],
      ['Legs', `${body.legs.length}, swinging up to ${fmt((Math.max(...body.legs.map((l) => l.swing)) * 180) / Math.PI)}°; it stands ${fmt(body.hip, 1)} high`],
      ['Work', work],
      ['Foundry', d.frame ? 'feeding a frame of its own plan' : d.copies ? `${fmt(d.copies)} copies of itself have woken` : `none yet (it copies itself at ${fmt(madeRules.copyAt * 100)}% full)`],
      ['Walked', `${fmt(d.walked, 0)} units`],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    const shapes = new Map<string, number>();
    body.plan.pieces.forEach((p, i) => { const k = `${body.legOf[i] >= 0 ? 'leg' : 'body'} · ${p.shape} · ${p.sx.toFixed(2)} × ${p.sy.toFixed(2)} × ${p.sz.toFixed(2)}`; shapes.set(k, (shapes.get(k) ?? 0) + 1); });
    $('insParts').innerHTML = [...shapes].map(([k, n]) => `<li>${k}${n > 1 ? ` ×${n}` : ''}</li>`).join('');
    $('insBehaviour').innerHTML = Object.entries(spec.table)
      .map(([k, v]) => `<div class="bar ${v < 0 ? 'neg' : ''}"><span>${k}</span><i style="width:${Math.min(100, Math.abs(v) * 66)}%"></i><span>${v.toFixed(2)}</span></div>`)
      .join('');
    const raw = JSON.stringify(m.recipe, null, 1);
    const pre = $('insRaw');
    if (pre.textContent !== raw) pre.textContent = raw;
  }
}

/** The newer organs and the phenotype field that says how strong each is. */
const MADE_STATE_WORDS: Record<string, string> = { waking: 'just woken', standing: 'standing still' };
const NEW_ORGAN_FIELDS = [['lantern', 'lantern'], ['ear', 'hearing'], ['voice', 'voice'], ['grip', 'grip'], ['float', 'float'], ['root', 'root'], ['lobe', 'lobe']] as const;
const grownStage = (g: Genome) => phenotypeAt(g, Infinity).stage;

const PLACE_WORDS: Record<string, string> = { plenty: 'a place of plenty', danger: 'a place where it was hunted', home: 'where it was born', work: "its kin's building work", beacon: 'a landmark' };
const GOAL_WORDS: Record<string, string> = { return: 'go back to a place of plenty', home: 'go home to where it was born', work: "join its kin's building work", stay: 'stay where it is' };
const RUNG_WORDS = ['its own rules', 'a decision model', 'a language model', 'a reasoning model'];

/** How long ago, briefly, given seconds. */
function ago2(seconds: number) {
  if (seconds < 90) return `${Math.max(0, Math.round(seconds))} s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}

type Tab = 'rising' | 'built' | 'plans' | 'designs';
/** `title` is a designed plan's name; `designer` is set (0 if nothing to select) on rows of the Designs tab. */
interface Row { id: string; site: number; hue: number; plan: Plan; text: string; title?: string; designer?: number; who: string; built: number; share?: number }
const NO_PLAN: Plan = { pieces: [], radius: 0, height: 0 };
const HINTS: Record<Tab, string> = {
  rising: 'Point at a structure to find it in the world. Click to keep it marked and turn the camera to it.',
  built: 'Finished structures glow. Point at one to find it, click to keep it marked.',
  plans: 'Plans are inherited and mutate. A named plan was designed on purpose. Click one to select a being that carries it.',
  designs: 'Every few minutes one being stops to work out a plan of its own, and its offspring inherit it. Click one to find it or its designer.',
};
const EMPTY: Record<Tab, string> = {
  rising: 'Nothing is going up right now. A being that carries a plan marks out a site when it has energy to spare, and its kin help build it.',
  built: 'No finished structures are standing. They last about an hour before they weather away.',
  plans: 'No living being carries a plan. Plans arise by mutation, so one will turn up.',
  designs: 'Nobody has designed anything yet. The first designer is chosen three minutes into a new dish.',
};

/** How long ago, in words, given seconds. */
function ago(seconds: number) {
  if (seconds < 60) return 'just finished';
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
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
      g.fillStyle = `hsl(${kinTint(hue) * 360} 30% ${light}%)`;
      g.fill();
    };
    if (p.shape === 'pyramid') {
      // the two faces toward the viewer, meeting at the apex
      for (let n = 0; n < 4; n++) {
        const a = corners[n], b = corners[(n + 1) % 4];
        if ((a[0] + b[0]) / 2 - p.x + ((a[1] + b[1]) / 2 - p.z) <= 0) continue;
        face([[a[0], p.y, a[1]], [b[0], p.y, b[1]], [p.x, top, p.z]], 44 + 12 * (n % 2));
      }
      continue;
    }
    if (p.shape === 'dome') {
      const rx = (Math.max(p.sx, p.sz) / 2) * 0.8 * Math.SQRT2 * k;
      g.beginPath();
      g.ellipse(px(p.x, p.z), py(p.x, p.y, p.z), rx, p.sy * k, 0, Math.PI, 0);
      g.ellipse(px(p.x, p.z), py(p.x, p.y, p.z), rx, rx * 0.5, 0, 0, Math.PI);
      g.fillStyle = `hsl(${kinTint(hue) * 360} 30% 58%)`;
      g.fill();
      continue;
    }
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

/** Frames a second, and how long a frame takes. */
function frameWords(): string {
  const p = perf.now();
  return p.frames ? `${fmt(p.fps)} fps · ${fmt(p.ms, 1)} ms` : '–';
}

/** The hour and the season, in words. */
export function skyWords(tick: number): string {
  const sun = sunAt(tick);
  const hour = sun.light <= 0 ? 'Night' : sun.day < 0.36 ? 'Dawn' : sun.day > 0.64 ? 'Dusk' : sun.day > 0.44 && sun.day < 0.56 ? 'Noon' : sun.day < 0.5 ? 'Morning' : 'Afternoon';
  const day = Math.floor(tick / climate.dayTicks) % climate.yearDays + 1;
  return `${hour}, day ${day} of ${climate.yearDays}: ${seasonName(tick, -1)} in the north`;
}

/** How many blooms are out in the water and how many showers are falling on the land. */
export function bloomWords(tick: number, seed: number): string {
  const live = bloomsAt(tick, seed).filter((b) => b.vigour > 0);
  const sea = live.filter((b) => !b.land).length, land = live.length - sea;
  return `${sea} bloom${sea === 1 ? '' : 's'} at sea, ${land} shower${land === 1 ? '' : 's'} on land`;
}

/** How many vents are giving, and how many lie quiet. */
export function ventWords(tick: number, seed: number): string {
  const vents = ventsAt(tick, seed);
  const alive = vents.filter((v) => v.vigour > 0).length;
  return `${alive} flowing, ${vents.length - alive} quiet`;
}
