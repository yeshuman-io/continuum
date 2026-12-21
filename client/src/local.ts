/** Offline mode: the same simulation core, running in this browser tab. */
import { census, createWorld, mulberry32, step, TICK_SECONDS, type ActKind, type World } from '@sim';
import type { ChronicleView, StatView, WayfarerReport, WayfarerView, WorldSource } from './source';

export class LocalSource implements WorldSource {
  readonly kind = 'local' as const;
  readonly label = 'Offline: simulated in this tab';
  speed = 1;
  private world!: World;
  private rng!: () => number;
  private log: ChronicleView[] = [];
  private stat: StatView[] = [];
  private isPaused = false;
  private me?: WayfarerView;
  private spent = { ms: 0, steps: 0 };

  constructor(private seed = Math.floor(Math.random() * 2 ** 31)) {
    this.reset(seed);
    setInterval(() => {
      if (this.isPaused) return;
      // timed as one tick however many steps it holds: at speed 16 the tab must fit sixteen in the same time
      const began = performance.now();
      for (let i = 0; i < this.speed; i++) this.advance();
      this.spent.ms += performance.now() - began;
      this.spent.steps++;
    }, TICK_SECONDS * 1000);
  }

  private advance() {
    this.world.wayfarers = this.me ? [this.me] : [];
    const d = step(this.world, this.rng);
    this.log.push(...d.chronicle);
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    if (this.world.meta.tick % 50 === 0) {
      this.stat.push({ tick: this.world.meta.tick, ...census(this.world) });
      if (this.stat.length > 720) this.stat.shift();
    }
  }

  tick() { return this.world.meta.tick; }
  ventPhase() { return this.world.meta.ventPhase; }
  paused() { return this.isPaused; }
  beings() { return this.world.beings.values(); }
  being(id: number) { return this.world.beings.get(id); }
  lineage(id: number) { return this.world.lineage.get(id); }
  food() { return this.world.food.values(); }
  pieces() { return this.world.pieces.values(); }
  sites() { return this.world.sites.values(); }
  designs() { return this.world.designs.values(); }
  bonds() { return this.world.bonds.values(); }
  mind(id: number) { return this.world.minds?.get(id); }
  thought(id: number) { return this.world.thoughts?.get(id); }
  calls() { return this.world.organs?.calls ?? []; }
  held(id: number) { return this.world.organs?.held.get(id); }
  flight(id: number) {
    const f = this.world.flight, state = f?.state.get(id);
    return state ? { state, roll: f!.roll.get(id) ?? 0 } : undefined;
  }
  known(id: number) { return this.world.voices?.known.get(id) ?? []; }
  grants() { return this.world.grants ?? []; }
  petitions() { return this.world.petitions?.values() ?? []; }
  made() { return this.world.made?.values() ?? []; }
  chronicle() { return this.log; }
  stats() { return this.stat; }
  setPaused(p: boolean) { this.isPaused = p; }
  cost() { return this.spent; }

  wayfarers() { return this.me ? [this.me] : []; }
  wander(at: WayfarerReport) { this.me = { ...at, id: 'me', mine: true }; }
  act(kind: ActKind, x: number, y: number, z: number, target: number) {
    (this.world.acts ??= []).push({ wayfarer: 'me', kind, x, y, z, target, hue: this.me?.hue ?? 0 });
  }

  reset(seed = Math.floor(Math.random() * 2 ** 31)) {
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.world = createWorld(this.rng);
    this.log = [{ tick: 0, kind: 'genesis', text: `A new world formed (seed ${seed}). ${this.world.beings.size} simple cells drift in its sea.`, beingId: 0 }];
    this.stat = [];
  }
}
