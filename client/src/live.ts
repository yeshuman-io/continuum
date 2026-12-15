/** Live mode: subscribe to the authoritative world in SpacetimeDB. The client only renders. */
import { decodeGenome, type Genome } from '@sim';
import { DbConnection, tables } from './module_bindings';
import { report } from './telemetry';
import type { BeingView, ChronicleView, LineageView, StatView, WorldSource } from './source';

export class LiveSource implements WorldSource {
  readonly kind = 'live' as const;
  readonly label: string;
  private genomes = new Map<number, Genome>();

  private constructor(private conn: DbConnection, uri: string, db: string) {
    this.label = `Live: SpacetimeDB ${db} @ ${uri.replace(/^wss?:\/\//, '')}`;
    conn.db.genome.onDelete((_ctx, row) => this.genomes.delete(row.beingId));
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
        .onConnect((conn, _identity, tok) => {
          localStorage.setItem('continuum.token', tok);
          clearTimeout(timer);
          report('live_connected', { ms: ms() });
          timer = setTimeout(() => fail('subscribe_timeout', new Error(`world snapshot from ${uri} took over ${subscribeMs} ms`)), subscribeMs);
          conn
            .subscriptionBuilder()
            .onApplied(() => {
              clearTimeout(timer);
              resolve(new LiveSource(conn, uri, db));
              report('live_ready', { ms: ms(), beings: Number(conn.db.being.count()) });
            })
            .onError((_ctx) => {
              clearTimeout(timer);
              fail('subscribe_error', new Error('subscription failed'));
            })
            .subscribe([tables.world, tables.being, tables.genome, tables.food, tables.chronicle, tables.stat]);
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
  beings(): Iterable<BeingView> { return this.conn.db.being.iter(); }
  being(id: number) { return this.conn.db.being.id.find(id) ?? undefined; }

  lineage(id: number): LineageView | undefined {
    const row = this.conn.db.genome.beingId.find(id);
    if (!row) return undefined;
    let g = this.genomes.get(id);
    if (!g) this.genomes.set(id, (g = decodeGenome(row.dna)));
    return { beingId: row.beingId, parentId: row.parentId, generation: row.generation, born: row.born, genome: g };
  }

  food() { return this.conn.db.food.iter(); }

  chronicle(): ChronicleView[] {
    return [...this.conn.db.chronicle.iter()].sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  stats(): StatView[] {
    return [...this.conn.db.stat.iter()].sort((a, b) => a.tick - b.tick);
  }

  reset() { void this.conn.reducers.reset({}); }
  setPaused(p: boolean) { void this.conn.reducers.pause({ paused: p }); }
}
