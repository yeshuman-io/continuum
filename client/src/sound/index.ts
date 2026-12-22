/**
 * The world's sound: listens to what is going on and tells the soundscape and
 * the score. Browsers keep a page silent until it is clicked or a key is
 * pressed, so everything begins then.
 */
import { climate, groundAt, SEA_LEVEL, songOf } from '@sim';
import type { DishView } from '../render';
import type { WorldSource } from '../source';
import type { WayfarerControl } from '../wayfarer';
import { Director, type Scene } from './director';
import { type Ear, Soundscape } from './soundscape';

/** A structure of this many pieces is worth music of its own; one of `GRAND` gets all of it. */
const WORTHY = 24, GRAND = 160;
const STING_GAP = 15;

export class Sound {
  scape: Soundscape | undefined;
  readonly director = new Director();
  private ctx: AudioContext | undefined;
  private looked = -Infinity;
  private stung = -Infinity;
  private scene: Scene = { deep: 0, flying: false, hour: 0.5, night: false };
  private watched: number | null = null;
  private readonly met = new Set<number>();
  private readonly done = new Set<number>();
  private started = false;

  constructor(private readonly view: DishView, private readonly wayfarer: WayfarerControl, private readonly source: WorldSource) {
    const wake = () => {
      if (!this.wayfarer.settings.sound) return;
      this.ctx ??= new AudioContext({ latencyHint: 'playback' });
      this.scape ??= new Soundscape(this.ctx);
      if (!document.hidden) void this.ctx.resume();
    };
    for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, wake, { capture: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx?.suspend(); else if (this.started && this.wayfarer.settings.sound) void this.ctx?.resume(); });
    view.onSing = (b, song, hue, size, loud) => { if (this.ctx?.state === 'running') this.scape?.sing({ x: b.x, y: b.y, z: b.z, size, hue, song }, this.ear(), loud); };
  }

  update() {
    const { ctx, scape, wayfarer: { settings } } = this;
    if (!ctx || !scape) return;
    if (!settings.sound) { if (ctx.state === 'running') void ctx.suspend(); return; }
    if (ctx.state !== 'running') return;
    this.started = true;
    const t = ctx.currentTime, eye = this.view.camera.position;
    if (t - this.looked > 0.25) {
      this.looked = t;
      scape.setLevels(settings);
      this.look(t);
      const wish = this.director.choose(this.scene, t);
      if (!wish) { if (scape.score.now) scape.score.stop(9); } else if (scape.score.now !== wish.cue || wish.intensity !== undefined || wish.song) scape.score.play(wish.cue, wish);
    }
    const ground = groundAt(eye.x, eye.z), up = eye.y - Math.max(ground, SEA_LEVEL);
    scape.step(t, {
      under: eye.y < SEA_LEVEL,
      shore: Math.max(0, 1 - Math.abs(ground - SEA_LEVEL) / 14) * Math.max(0, 1 - up / 60),
      high: Math.min(1, Math.max(0, up / 70, (ground - SEA_LEVEL - 20) / 60)),
    });
  }

  private ear(): Ear {
    const eye = this.view.camera.position, at = this.view.controls.target, dx = at.x - eye.x, dz = at.z - eye.z, d = Math.hypot(dx, dz) || 1;
    return { x: eye.x, y: eye.y, z: eye.z, rx: -dz / d, rz: dx / d };
  }

  /** What is going on, a few times a second. */
  private look(t: number) {
    const { source, view, wayfarer } = this, eye = view.camera.position, tick = source.tick(), body = wayfarer.body;
    const from = wayfarer.mode === 'embodied' ? body : eye;
    const s: Scene = this.scene = {
      deep: Math.max(0, SEA_LEVEL - eye.y), flying: wayfarer.mode === 'embodied' && body.form === 'glide',
      hour: climate.dayTicks ? (tick % climate.dayTicks) / climate.dayTicks : 0.5, night: view.daylight < 0.12,
    };
    for (const m of source.made()) {
      const far = Math.hypot(m.x - from.x, m.y - from.y, m.z - from.z);
      if (!s.made || far < s.made.far) s.made = { id: m.id, far };
    }

    let best = 45;
    for (const site of source.sites()) {
      if (!site.done) continue;
      const far = Math.hypot(site.x - from.x, site.z - from.z), grand = Math.min(1, site.pieceIds.length / GRAND);
      if (!this.done.has(site.id)) {
        this.done.add(site.id);
        if (tick - site.done < 60 && far < 260) this.sting('blow', t);
      }
      if (site.pieceIds.length < WORTHY || far > best) continue;
      best = far;
      s.great = { id: site.id, grand };
    }
    if (s.great && !this.met.has(s.great.id)) { this.met.add(s.great.id); this.sting('found', t); }

    // the one you have picked or ride with, or the one you are standing beside
    if (this.watched !== null && view.selected === this.watched && !source.being(this.watched)) this.sting('lost', t);
    this.watched = view.selected !== null && source.being(view.selected) ? view.selected : null;
    let kin = this.watched, near = 3.5;
    for (const b of source.beings()) {
      const far = Math.hypot(b.x - from.x, b.y - from.y, b.z - from.z);
      if (this.watched === null && far < near) { near = far; kin = b.id; }
      if (b.age < 6 && far < 18) this.sting('born', t);
    }
    const line = kin === null ? undefined : source.lineage(kin);
    if (kin !== null && line) s.kin = { id: kin, song: songOf(line.genome).phrase };
  }

  /** One short gesture, if there has not just been one. */
  private sting(name: 'found' | 'born' | 'lost' | 'blow', t: number) {
    if (t - this.stung < STING_GAP) return;
    this.stung = t;
    this.scape?.score.sting(name);
  }
}
