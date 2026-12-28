/** Live mode: subscribe to the authoritative world in SpacetimeDB. The client only renders. */
import { asPieceShape, decodeGenome, decodeMind, MADE_KINDS, sanitizeRecipe, setGrantKinds, type ActKind, type MadeData, type MadeKind, type Brief, type Genome, type Grant, type Look, type Need, type PetitionStatus, type Primitive, type Question, type Recipe } from '@sim';
import { DbConnection, tables, type Being } from './module_bindings';
import { report } from './telemetry';
import type { BeingView, ChronicleView, DesignView, GrantView, LineageView, MadeView, MindView, PetitionView, PieceView, SiteView, StatView, ThoughtView, WayfarerReport, WayfarerView, WorldSource } from './source';

export class LiveSource implements WorldSource {
  readonly kind = 'live' as const;
  readonly label: string;
  private genomes = new Map<number, Genome>();
  /** A site's recipe never changes, so it is parsed once (and its expanded plan is cached on it). */
  private recipes = new Map<number, Recipe | undefined>();
  /** Velocity per being, derived from how far it moved between updates (the server doesn't send it). */
  private motion = new Map<number, { vx: number; vy: number; vz: number; at: number }>();

  private constructor(private conn: DbConnection, uri: string, db: string, private me: string) {
    this.label = `Live: SpacetimeDB ${db} @ ${uri.replace(/^wss?:\/\//, '')}`;
    conn.db.genome.onDelete((_ctx, row) => this.genomes.delete(row.beingId));
    // (a genome row is written again when its being grafts: see sim/shape.ts)
    conn.db.genome.onUpdate((_ctx, _old, row) => this.genomes.delete(row.beingId));
    conn.db.being.onUpdate((_ctx, a, b) => {
      const now = performance.now();
      const prev = this.motion.get(b.id);
      const dt = prev ? Math.min(Math.max((now - prev.at) / 1000, 0.05), 1) : 0.3;
      this.motion.set(b.id, { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt, vz: (b.z - a.z) / dt, at: now });
    });
    conn.db.being.onDelete((_ctx, row) => this.motion.delete(row.id));
    conn.db.site.onDelete((_ctx, row) => this.recipes.delete(row.id));
    // Granted kinds are the world's rules: when they change, the client's copy of the rules follows, and every
    // genome is read again under them (a cached body would miss what its granted parts do). See sim/petition.ts.
    // A grant's row also counts who bears it, and is written every few seconds: that changes no body, and reading
    // the genomes again makes the page rebuild every body in the world, so only do it when the kinds themselves differ.
    let kinds = '[]';
    const regrant = () => {
      this.grantList = undefined;
      const live = this.grants().filter((g) => g.status === 'live');
      const now = JSON.stringify(live.map((g) => [g.id, g.slot, g.primitive, g.power, g.upkeep, g.look]));
      if (now === kinds) return;
      kinds = now;
      setGrantKinds(live);
      this.genomes.clear();
    };
    conn.db.grant.onInsert(regrant);
    conn.db.grant.onUpdate(regrant);
    conn.db.grant.onDelete(regrant);
  }

  /**
   * Resolves once the initial subscription has arrived; rejects if the server is unreachable.
   * `connectMs` bounds the WebSocket handshake. Once connected, the first snapshot of the world
   * gets `subscribeMs` more, since it can take a few seconds over a long-distance link.
   */
  static connect(uri: string, db: string, connectMs = 8000, subscribeMs = 20000): Promise<LiveSource> {
    const start = performance.now();
    const ms = () => Math.round(performance.now() - start);
    report('live_connect', { uri, db });
    return new Promise((resolve, reject) => {
      const fail = (stage: string, err: Error) => {
        report('live_fail', { stage, ms: ms(), msg: String(err?.message ?? err).slice(0, 300) });
        reject(err);
      };
      let timer = setTimeout(() => fail('connect_timeout', new Error(`no answer from ${uri} within ${connectMs} ms`)), connectMs);
      const token = localStorage.getItem('continuum.token') ?? undefined;
      DbConnection.builder()
        .withUri(uri)
        .withDatabaseName(db)
        .withToken(token)
        .onConnect((conn, identity, tok) => {
          localStorage.setItem('continuum.token', tok);
          clearTimeout(timer);
          report('live_connected', { ms: ms() });
          timer = setTimeout(() => fail('subscribe_timeout', new Error(`world snapshot from ${uri} took over ${subscribeMs} ms`)), subscribeMs);
          conn
            .subscriptionBuilder()
            .onApplied(() => {
              clearTimeout(timer);
              resolve(new LiveSource(conn, uri, db, identity.toHexString()));
              report('live_ready', { ms: ms(), beings: Number(conn.db.being.count()) });
            })
            .onError((_ctx) => {
              clearTimeout(timer);
              fail('subscribe_error', new Error('subscription failed'));
            })
            .subscribe([tables.world, tables.being, tables.genome, tables.food, tables.piece, tables.site, tables.design, tables.bond, tables.memory, tables.thought, tables.chronicle, tables.stat, tables.wayfarer]);
          // petitions and grants on their own subscription: a world from before them has no such tables, and that must not stop the rest
          conn.subscriptionBuilder().onError(() => console.warn('[continuum] this world has no petitions yet')).subscribe([tables.petition, tables.grant]);
          // and the Made on theirs, for the same reason
          conn.subscriptionBuilder().onError(() => console.warn('[continuum] this world has no Made yet')).subscribe([tables.made]);
        })
        .onConnectError((_ctx, err) => {
          clearTimeout(timer);
          localStorage.removeItem('continuum.token');
          fail('connect_error', err as Error);
        })
        .build();
    });
  }

  private meta() { return this.conn.db.world.id.find(0); }
  tick() { return this.meta()?.tick ?? 0; }
  ventPhase() { return this.meta()?.ventPhase ?? 0; }
  paused() { return this.meta()?.paused ?? false; }
  private view(row: Being, tick = this.tick(), now = performance.now()): BeingView {
    const m = this.motion.get(row.id);
    const born = this.conn.db.genome.beingId.find(row.id)?.born ?? tick;
    const age = Math.max(0, tick - born);
    if (!m) return { ...row, vx: 0, vy: 0, vz: 0, age };
    // Updates arrive a few times a second: carry each being along its velocity in between.
    const ahead = Math.min((now - m.at) / 1000, 0.8); // (rows are written about twice a second: see SAVE_EVERY)
    // no word of it for a while: it has stopped, whatever it was doing when it was last heard of
    if (now - m.at > 2000) return { ...row, x: row.x + m.vx * ahead, y: row.y + m.vy * ahead, z: row.z + m.vz * ahead, vx: 0, vy: 0, vz: 0, age };
    return { ...row, x: row.x + m.vx * ahead, y: row.y + m.vy * ahead, z: row.z + m.vz * ahead, vx: m.vx, vy: m.vy, vz: m.vz, age };
  }
  *beings(): Iterable<BeingView> {
    const tick = this.tick(), now = performance.now();
    for (const row of this.conn.db.being.iter()) yield this.view(row, tick, now);
  }
  being(id: number) {
    const row = this.conn.db.being.id.find(id);
    return row ? this.view(row) : undefined;
  }

  lineage(id: number): LineageView | undefined {
    const row = this.conn.db.genome.beingId.find(id);
    if (!row) return undefined;
    let g = this.genomes.get(id);
    if (!g) this.genomes.set(id, (g = decodeGenome(row.dna)));
    return { beingId: row.beingId, parentId: row.parentId, generation: row.generation, born: row.born, genome: g };
  }

  food() { return this.conn.db.food.iter(); }

  *pieces(): Iterable<PieceView> {
    for (const p of this.conn.db.piece.iter()) yield { ...p, shape: asPieceShape(p.shape) };
  }

  *sites(): Iterable<SiteView> {
    for (const s of this.conn.db.site.iter()) {
      if (!this.recipes.has(s.id)) this.recipes.set(s.id, sanitizeRecipe(JSON.parse(s.recipe)));
      const recipe = this.recipes.get(s.id);
      if (recipe) yield { ...s, recipe, pieceIds: this.idsOf(s.pieceIds) };
    }
  }

  /** A design row is written two or three times; parse each version once. */
  private parsedDesigns = new Map<string, DesignView>();
  *designs(): Iterable<DesignView> {
    for (const d of this.conn.db.design.iter()) {
      const key = `${d.beingId}:${d.asked}:${d.answered}:${d.site}`;
      let view = this.parsedDesigns.get(key);
      if (!view) {
        if (this.parsedDesigns.size > 100) this.parsedDesigns.clear();
        try {
          view = {
            beingId: d.beingId, hue: d.hue, asked: d.asked, brief: JSON.parse(d.brief) as Brief,
            recipe: d.recipe ? sanitizeRecipe(JSON.parse(d.recipe)) : undefined,
            tier: d.tier, mind: d.mind, note: d.note, answered: d.answered, site: d.site,
          };
        } catch { continue; }
        this.parsedDesigns.set(key, view);
      }
      yield view;
    }
  }

  /** Bonds are written once and never change; a row can outlast its cell by a moment, and the renderer skips those. */
  bonds() { return this.conn.db.bond.iter(); }

  /** The inspector asks for one being's mind many times a second; parse each version of its row once. */
  private parsedMind?: { id: number; text: string; view: MindView };
  mind(id: number): MindView | undefined {
    const row = this.conn.db.memory.beingId.find(id);
    if (!row) return undefined;
    if (this.parsedMind?.id !== id || this.parsedMind.text !== row.mind) {
      this.parsedMind = { id, text: row.mind, view: decodeMind(row.mind, { x: 0, z: 0 }, this.tick()) };
    }
    return this.parsedMind.view;
  }

  private parsedThought?: { key: string; view: ThoughtView };
  thought(id: number): ThoughtView | undefined {
    const t = this.conn.db.thought.beingId.find(id);
    if (!t) return undefined;
    const key = `${id}:${t.asked}:${t.answered}`;
    if (this.parsedThought?.key !== key) {
      try {
        this.parsedThought = { key, view: {
          beingId: t.beingId, hue: t.hue, asked: t.asked, question: JSON.parse(t.question) as Question, local: t.local, localSure: t.localSure,
          choice: t.choice, rung: t.rung, mind: t.mind, sure: t.sure, note: t.note, answered: t.answered,
        } };
      } catch { return undefined; }
    }
    return this.parsedThought.view;
  }

  /** A site's list of piece ids grows as it is built; parse it once per version. */
  private parsedIds = new Map<string, number[]>();
  private idsOf(json: string): number[] {
    let ids = this.parsedIds.get(json);
    if (!ids) {
      if (this.parsedIds.size > 200) this.parsedIds.clear();
      this.parsedIds.set(json, (ids = JSON.parse(json) as number[]));
    }
    return ids;
  }

  private grantList?: GrantView[];
  grants(): readonly GrantView[] {
    if (this.grantList) return this.grantList;
    const out: Grant[] = [];
    for (const r of this.conn.db.grant.iter()) {
      try {
        const spec = JSON.parse(r.spec) as { power: number; upkeep: number; look: Look; need: Need; why: string };
        out.push({
          id: r.id, slot: r.slot, primitive: r.primitive as Primitive, power: spec.power, upkeep: spec.upkeep, name: r.name, look: spec.look,
          tick: r.tick, petitionId: r.petitionId, petitioner: r.petitioner, hue: r.hue, x: r.x, z: r.z, need: spec.need, mind: r.mind, why: spec.why,
          status: r.status === 'live' ? 'live' : 'faded', bearers: r.bearers, peak: r.peak, lineages: r.lineages, firstBearer: r.firstBearer, lastBorne: r.lastBorne,
        });
      } catch { /* a row that can't be read grants nothing */ }
    }
    return (this.grantList = out.sort((a, b) => a.id - b.id));
  }

  /** Each Made's plan is parsed once; what it carries and has done, each time its row changes. */
  private madeRows = new Map<number, { plan: string; data: string; recipe: Recipe; parsed: MadeData }>();
  *made(): Iterable<MadeView> {
    for (const r of this.conn.db.made.iter()) {
      let c = this.madeRows.get(r.id);
      try {
        if (!c || c.plan !== r.plan) {
          const recipe = sanitizeRecipe(JSON.parse(r.plan));
          if (!recipe?.made || !MADE_KINDS.includes(r.kind as MadeKind)) continue;
          this.madeRows.set(r.id, (c = { plan: r.plan, data: '', recipe, parsed: { hx: r.x, hz: r.z, starving: 0, walked: 0, hauls: 0, drove: 0, carried: 0, trips: 0, copies: 0, wright: 0 } }));
        }
        if (c.data !== r.data) { c.parsed = JSON.parse(r.data) as MadeData; c.data = r.data; }
      } catch { continue; }
      yield { id: r.id, kind: r.kind as MadeKind, recipe: c.recipe, x: r.x, y: r.y, z: r.z, heading: r.heading, energy: r.energy, wear: r.wear, hue: r.hue, lamp: r.lamp, born: r.born, state: r.state, gen: r.gen, parent: r.parent, data: c.parsed };
    }
    if (this.madeRows.size > 64) for (const id of [...this.madeRows.keys()]) if (!this.conn.db.made.id.find(id)) this.madeRows.delete(id);
  }

  *petitions(): Iterable<PetitionView> {
    for (const p of this.conn.db.petition.iter()) {
      yield { id: p.id, tick: p.tick, beingId: p.beingId, hue: p.hue, generation: p.generation, siteId: p.siteId, x: p.x, z: p.z, need: p.need as Need, status: p.status as PetitionStatus, answer: p.answer, mind: p.mind, grantId: p.grantId, times: p.times };
    }
  }

  chronicle(): ChronicleView[] {
    return [...this.conn.db.chronicle.iter()].sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  stats(): StatView[] {
    return [...this.conn.db.stat.iter()].sort((a, b) => a.tick - b.tick);
  }

  *wayfarers(): Iterable<WayfarerView> {
    for (const w of this.conn.db.wayfarer.iter()) {
      const id = w.identity.toHexString();
      yield { id, x: w.x, y: w.y, z: w.z, yaw: w.yaw, hue: w.hue, form: w.form, shine: w.shine, mine: id === this.me };
    }
  }
  // A refused report or act (the world was reset under us, not enough light by the server's count) is not an error worth a crash.
  wander(at: WayfarerReport) { this.conn.reducers.wander(at).catch(() => {}); }
  act(kind: ActKind, x: number, y: number, z: number, target: number) {
    this.conn.reducers.act({ kind, x, y, z, target }).catch((err: unknown) => console.warn('[continuum] act refused:', err));
  }

  reset() { void this.conn.reducers.reset({}); }
  setPaused(p: boolean) { void this.conn.reducers.pause({ paused: p }); }
}
