/**
 * Every sound the world makes, built from oscillators and noise as it plays:
 * there are no recordings. Wind, surf and the deep; the Emergents' voices,
 * each singing its own inherited song from where it is; and the score, in a
 * hall of its own.
 */
import type { Song } from '@sim';
import { Score } from './score';

/** How loud each part is, 0..1. */
export interface Levels { volume: number; music: number; voices: number; nature: number }
export interface Ear { x: number; y: number; z: number; /** Which way is right, level. */ rx: number; rz: number }
export interface Singer { x: number; y: number; z: number; /** How big its body is, as drawn. */ size: number; hue: number; song: Pick<Song, 'phrase' | 'tempo'> }

const hertz = (key: number) => 440 * 2 ** ((key - 69) / 12);
/** Five notes of D dorian, the score's scale: whatever is sung sits on any of its chords. */
const FIVE = [0, 3, 5, 7, 10];
const note = (step: number) => 38 + 12 * Math.floor(step / 5) + FIVE[((step % 5) + 5) % 5]!;

/** More voices than this at once is a smear, and work for nothing. */
const MAX_VOICES = 7;
/** How far a voice carries, in metres. */
export const EARSHOT = 90;

export class Soundscape {
  readonly score: Score;
  /** What is coming out, for measuring. */
  readonly meter: AnalyserNode;
  private readonly master: GainNode;
  /** The world's own sounds go through this: it closes when the ear is under the sea. The score does not. */
  private readonly water: BiquadFilterNode;
  private readonly music: GainNode;
  private readonly voices: GainNode;
  private readonly nature: GainNode;
  private readonly far: GainNode;
  private readonly noise: AudioBuffer;
  private readonly wind: { gain: GainNode; filter: BiquadFilterNode };
  private readonly deep: GainNode;
  private readonly surf: { gain: GainNode; next: number }[] = [];
  private singing: number[] = [];

  constructor(readonly ctx: BaseAudioContext) {
    const c = ctx;
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -12; limit.ratio.value = 5; limit.attack.value = 0.004; limit.release.value = 0.25;
    this.meter = c.createAnalyser();
    limit.connect(this.meter);
    this.meter.connect(c.destination);
    this.master = this.gain(0, limit);
    this.water = this.filter('lowpass', 18000, 0.5, this.master);
    this.music = this.gain(1, this.master);
    this.voices = this.gain(1, this.water);
    this.nature = this.gain(1, this.water);

    // two very large rooms of the same shape, one for the world and one for the score
    const room = this.room(5.2), world = c.createConvolver(), hall = c.createConvolver();
    world.buffer = hall.buffer = room;
    this.far = this.gain(1, world);
    world.connect(this.gain(0.75, this.voices));
    const send = this.gain(0.8, hall);
    hall.connect(this.gain(0.5, this.music));
    this.score = new Score(c, this.music, send);

    this.noise = this.softNoise(7);
    const windBand = c.createBiquadFilter();
    windBand.type = 'bandpass'; windBand.frequency.value = 420; windBand.Q.value = 0.6;
    this.wind = { gain: this.gain(0, this.nature), filter: windBand };
    windBand.connect(this.wind.gain);
    this.loop(1, windBand);
    this.deep = this.gain(0, this.nature);
    this.loop(0.5, this.filter('lowpass', 150, 0.7, this.deep));
    // three stretches of shore, left, middle and right, each with waves in its own time
    [-0.55, 0.05, 0.6].forEach((side, i) => {
      const pan = c.createStereoPanner();
      pan.pan.value = side;
      pan.connect(this.nature);
      const gain = this.gain(0, pan);
      this.loop(0.8 + i * 0.17, this.filter('lowpass', 900 + 700 * i, 0.7, gain));
      this.surf.push({ gain, next: 0 });
    });
  }

  setLevels(l: Levels, t = this.ctx.currentTime) {
    this.master.gain.setTargetAtTime(1.5 * l.volume, t, 0.2);
    this.music.gain.setTargetAtTime(0.9 * l.music, t, 0.3);
    this.voices.gain.setTargetAtTime(3 * l.voices, t, 0.3);
    this.nature.gain.setTargetAtTime(0.9 * l.nature, t, 0.3);
  }

  /** Call often: writes the next little while of sound. `shore` is how near the sea's edge is, 0..1; `high` how far up in the wind. */
  step(t: number, { under, shore, high }: { under: boolean; shore: number; high: number }, ahead = 0.5) {
    const air = under ? 0 : 1, gust = 0.5 + 0.5 * Math.sin(t * 0.43 + 1.7 * Math.sin(t * 0.17));
    this.water.frequency.setTargetAtTime(under ? 520 : 18000, t, 0.25);
    this.wind.gain.gain.setTargetAtTime((0.08 + 0.14 * gust + 0.22 * high) * air, t, 0.4);
    this.wind.filter.frequency.setTargetAtTime(280 + 420 * gust + 260 * high, t, 0.5);
    this.deep.gain.setTargetAtTime(under ? 0.7 : 0.3 * (1 - high), t, 0.5);
    for (const s of this.surf) {
      if (t + ahead < s.next) continue;
      const at = Math.max(t, s.next), size = (0.18 + 0.16 * Math.random()) * shore * (air * 0.9 + 0.1);
      s.gain.gain.setTargetAtTime(size, at, 0.55);
      s.gain.gain.setTargetAtTime(size * 0.12, at + 1.3 + Math.random() * 0.6, 1.1);
      s.next = at + 4.2 + 3.4 * Math.random();
    }
    this.score.step(t, ahead + 0.3);
  }

  /**
   * An Emergent sings its inherited phrase, once. Big bodies are low and slow,
   * and a lineage's hue sets the colour of the voice, so kin sound alike.
   * False if it is too far to hear, or too many are singing.
   */
  sing(who: Singer, ear: Ear, loud = 1, t = this.ctx.currentTime + 0.02): boolean {
    const dx = who.x - ear.x, dy = who.y - ear.y, dz = who.z - ear.z, dist = Math.hypot(dx, dy, dz);
    this.singing = this.singing.filter((end) => end > t);
    if (dist > EARSHOT || this.singing.length >= MAX_VOICES) return false;
    const c = this.ctx, big = Math.min(1, who.size / 4), root = Math.round(12 - 8 * big), beat = 0.52 - 0.24 * who.song.tempo + 0.25 * big;
    const colour = (who.hue % 1 + 1) % 1, ratio = [0.5, 1, 1.5, 2, 3][Math.floor(colour * 4.99)]!;

    // a tone bent by a second one, with breath in it, through one strong resonance
    const mouth = c.createBiquadFilter(), body = this.gain(0, mouth), breath = this.gain(0, mouth), bend = c.createGain(), wobble = c.createGain();
    mouth.type = 'peaking'; mouth.Q.value = 2.4; mouth.gain.value = 11; mouth.frequency.value = 500 + 1700 * ((colour * 3.7) % 1);
    const tone = c.createOscillator(), second = c.createOscillator(), quaver = c.createOscillator(), air = c.createBufferSource(), airBand = c.createBiquadFilter();
    tone.type = colour > 0.5 ? 'sine' : 'triangle';
    quaver.frequency.value = 4.6 + who.song.tempo * 2;
    wobble.gain.value = 5;
    bend.gain.value = 0;
    air.buffer = this.noise; air.loop = true;
    airBand.type = 'bandpass'; airBand.Q.value = 5;
    quaver.connect(wobble); wobble.connect(tone.detune);
    second.connect(bend); bend.connect(tone.frequency);
    tone.connect(body);
    air.connect(airBand); airBand.connect(breath);

    let at = t;
    who.song.phrase.forEach((p, i) => {
      const f = hertz(note(root + Math.round(p * 6))), len = beat * (i === 3 ? 2.4 : 1);
      if (i === 0) {
        tone.frequency.setValueAtTime(f * 0.94, at);
        second.frequency.setValueAtTime(f * ratio, at);
        airBand.frequency.setValueAtTime(f * 2, at);
      }
      tone.frequency.setTargetAtTime(f, at, 0.045);
      second.frequency.setTargetAtTime(f * ratio, at, 0.045);
      airBand.frequency.setTargetAtTime(f * 2, at, 0.05);
      bend.gain.setValueAtTime(f * 1.5, at);
      bend.gain.setTargetAtTime(f * 0.25, at + 0.03, len * 0.35);
      body.gain.setTargetAtTime(0.17 * loud, at, 0.035);
      body.gain.setTargetAtTime(0.045 * loud, at + len * 0.45, len * 0.2);
      breath.gain.setTargetAtTime(0.1 * loud, at, 0.02);
      breath.gain.setTargetAtTime(0.012 * loud, at + 0.12, 0.08);
      at += len;
    });
    body.gain.setTargetAtTime(0, at - 0.2, 0.22);
    breath.gain.setTargetAtTime(0, at - 0.2, 0.1);

    // where it is: to one side, duller and fainter with distance, and more of the room in it
    const pan = c.createStereoPanner(), dull = this.filter('lowpass', Math.max(700, 9000 * Math.exp(-dist / 60)), 0.7, pan);
    pan.pan.value = Math.max(-1, Math.min(1, ((dx * ear.rx + dz * ear.rz) / Math.max(dist, 1)) * 0.95));
    mouth.connect(this.gain(Math.min(1.25, 9 / Math.max(5, dist)), dull));
    pan.connect(this.voices);
    pan.connect(this.gain(0.25 + 0.35 * Math.min(1, dist / 40), this.far));
    for (const n of [tone, second, quaver, air]) { n.start(t); n.stop(at + 1.6); }
    tone.onended = () => pan.disconnect();
    this.singing.push(at);
    return true;
  }

  private gain(v: number, to: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  }

  private filter(type: BiquadFilterType, hz: number, q: number, to: AudioNode): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = hz; f.Q.value = q;
    f.connect(to);
    return f;
  }

  private loop(rate: number, to: AudioNode) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate;
    s.connect(to);
    s.start(0, Math.random() * 5);
  }

  /** The echo of a very large room: noise dying away, the high end first. */
  private room(seconds: number): AudioBuffer {
    const rate = this.ctx.sampleRate, n = Math.floor(rate * seconds), b = this.ctx.createBuffer(2, n, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const t = i / rate, open = 0.65 * Math.exp(-t * 0.9) + 0.04;
        low += open * (Math.random() * 2 - 1 - low);
        d[i] = low * Math.exp(-t * 1.05) * Math.min(1, t / 0.03);
      }
    }
    return b;
  }

  /** Noise with more low than high in it, as wind and water have. */
  private softNoise(seconds: number): AudioBuffer {
    const rate = this.ctx.sampleRate, b = this.ctx.createBuffer(1, rate * seconds, rate), d = b.getChannelData(0);
    let low = 0, mid = 0, high = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      low = 0.997 * low + 0.03 * w; mid = 0.963 * mid + 0.08 * w; high = 0.57 * high + 0.25 * w;
      d[i] = (low + mid + high + 0.05 * w) * 0.5;
    }
    return b;
  }
}
