/**
 * The music. It is written here as notes and played by instruments made from
 * oscillators and noise: there are no recordings.
 *
 * One eight-bar theme runs through everything. Each cue is that theme (or its
 * mirror, or its first three notes) dressed for one kind of moment, and all of
 * them sit on the same low D, so one can become another on the next bar line
 * without a jolt. A cue has layers that come in one by one as its intensity
 * rises: the same music goes from a single held note to the whole orchestra.
 */

export type CueName = 'explore' | 'dawn' | 'night' | 'deep' | 'flight' | 'danger' | 'kin' | 'monument';
export type StingName = 'found' | 'born' | 'lost' | 'blow';

/** When it starts (beats into the bar), which key (MIDI), how long (beats), how hard (0..1). */
type Note = [at: number, key: number, beats: number, hard: number];
type Instrument = 'organ' | 'pipes' | 'strings' | 'short' | 'horns' | 'brass' | 'felt' | 'glass' | 'choir' | 'sub' | 'pulse' | 'tick' | 'drum' | 'ping';
interface Chord { root: number; tones: readonly number[] }
interface Bar {
  /** Counted from the cue's start. */
  n: number;
  chord: Chord;
  /** The same number for the same bar, layer and `k`: 0..1. */
  chance(k: number): number;
  /** The song of the Emergent this cue is about: four notes, each 0..1. */
  song: readonly number[];
}
interface Layer {
  plays: Instrument;
  /** The intensity at which it starts to be heard; it is at full strength 0.2 later. */
  from: number;
  loud: number;
  /** How much of it goes to the hall. */
  hall: number;
  /** -1 left .. 1 right. */
  side?: number;
  write(b: Bar): Note[];
}
interface Cue {
  /** Beats a minute, and beats in a bar. */
  pace: number;
  beats: number;
  chords: readonly Chord[];
  /** How the intensity moves over the cue when nobody sets it, a value every four bars, round and round. */
  arc: readonly number[];
  layers: readonly Layer[];
}

// ------------------------------------------------------------ harmony

const MINOR = [0, 3, 7], MAJOR = [0, 4, 7];
const Dm: Chord = { root: 2, tones: MINOR }, C: Chord = { root: 0, tones: MAJOR }, F: Chord = { root: 5, tones: MAJOR }, G: Chord = { root: 7, tones: MAJOR };
const Bb: Chord = { root: 10, tones: MAJOR }, Am: Chord = { root: 9, tones: MINOR }, Gm: Chord = { root: 7, tones: MINOR }, Eb: Chord = { root: 3, tones: MAJOR };
const Dopen: Chord = { root: 2, tones: [0, 5, 7] };
/** The keys of a chord from `low` up, as many as asked for. */
function spread(c: Chord, low: number, count: number): number[] {
  const out: number[] = [];
  for (let k = low; out.length < count; k++) if (c.tones.includes((((k - c.root) % 12) + 12) % 12)) out.push(k);
  return out;
}
/** The chord's root at or above `low`. */
const rootFrom = (c: Chord, low: number) => low + ((((c.root - low) % 12) + 12) % 12);

// ------------------------------------------------------------ the theme

/** Eight bars of four beats: a step, then a reach; the fourth bar's B natural is where it opens. */
const THEME: readonly (readonly [bar: number, at: number, key: number, beats: number])[] = [
  [0, 0, 62, 1.5], [0, 1.5, 64, 0.5], [0, 2, 69, 2],
  [1, 0, 67, 1.5], [1, 1.5, 65, 0.5], [1, 2, 64, 2],
  [2, 0, 62, 1.5], [2, 1.5, 64, 0.5], [2, 2, 72, 2],
  [3, 0, 71, 1.5], [3, 1.5, 69, 0.5], [3, 2, 71, 2],
  [4, 0, 69, 1.5], [4, 1.5, 72, 0.5], [4, 2, 74, 2],
  [5, 0, 77, 1.5], [5, 1.5, 76, 0.5], [5, 2, 74, 2],
  [6, 0, 72, 1.5], [6, 1.5, 69, 0.5], [6, 2, 72, 2],
  [7, 0, 76, 4],
];
/** The theme's own harmony. */
const HOME = [Dm, C, F, G, Dm, Bb, F, C];
/** The theme turned upside down, for under the sea: where it stepped up it sinks. */
const MIRROR: typeof THEME = [
  [0, 0, 62, 1.5], [0, 1.5, 60, 0.5], [0, 2, 55, 2], [1, 0, 57, 1.5], [1, 1.5, 59, 0.5], [1, 2, 60, 2],
  [2, 0, 62, 1.5], [2, 1.5, 60, 0.5], [2, 2, 52, 2], [3, 0, 53, 1.5], [3, 1.5, 55, 0.5], [3, 2, 50, 2],
];
/** One bar of a melody, `up` semitones higher and `slow` times as long. */
function melody(tune: typeof THEME, bar: number, up: number, hard: number, slow = 1, beats = 4): Note[] {
  const from = bar * beats, out: Note[] = [];
  for (const [b, at, key, len] of tune) {
    const start = (b * 4 + at) * slow;
    if (start >= from && start < from + beats) out.push([start - from, key + up, len * slow, hard]);
  }
  return out;
}
/** Which bar of the eight this is, and which time round. */
const round = (n: number) => ({ bar: n % 8, turn: Math.floor(n / 8) });
/** A figure over the chord: `shape` picks tones, one every `each` beats. */
const figure = (c: Chord, low: number, shape: readonly number[], each: number, len: number, hard: (i: number) => number): Note[] => {
  const keys = spread(c, low, Math.max(...shape) + 1);
  return shape.map((s, i) => [i * each, keys[s]!, len, hard(i)]);
};
const held = (keys: readonly number[], beats: number, hard: number): Note[] => keys.map((k) => [0, k, beats, hard]);

// ------------------------------------------------------------ the cues

const CUES: Record<CueName, Cue> = {
  /** Walking somewhere nobody has been. An organ turning over, and the theme when it is ready. */
  explore: {
    pace: 66, beats: 4, chords: HOME, arc: [0.12, 0.3, 0.42, 0.6, 0.78, 1, 0.5, 0.22],
    layers: [
      { plays: 'sub', from: -0.2, loud: 0.8, hall: 0.05, write: () => [[0, 38, 4, 0.8]] },
      { plays: 'organ', from: 0, loud: 0.62, hall: 0.55, side: -0.2, write: ({ chord, n }) => figure(chord, 62, n % 2 ? [0, 2, 1, 3, 2, 4, 3, 1] : [0, 1, 2, 3, 4, 3, 2, 1], 0.5, 0.75, (i) => (i % 4 ? 0.55 : 0.8)) },
      { plays: 'felt', from: 0.2, loud: 1, hall: 0.6, side: 0.1, write: ({ n }) => { const { bar, turn } = round(n); return turn % 2 ? melody(THEME, bar, 12, 0.8) : bar % 4 === 0 ? melody(THEME, 0, 12, 0.6) : []; } },
      { plays: 'strings', from: 0.3, loud: 0.75, hall: 0.5, write: ({ chord }) => held(spread(chord, 50, 4), 4.2, 0.7) },
      { plays: 'short', from: 0.5, loud: 0.8, hall: 0.3, side: 0.35, write: ({ chord }) => { const r = rootFrom(chord, 38); return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i / 2, i % 4 === 3 ? r + 7 : r, 0.4, i % 2 ? 0.55 : 0.9]); } },
      { plays: 'strings', from: 0.62, loud: 0.9, hall: 0.6, write: ({ n }) => melody(THEME, n % 8, 12, 0.85) },
      { plays: 'horns', from: 0.72, loud: 0.9, hall: 0.55, side: -0.3, write: ({ n }) => melody(THEME, n % 8, 0, 0.9) },
      { plays: 'drum', from: 0.78, loud: 0.8, hall: 0.4, write: ({ n }) => [[0, 38, 1, 0.9], [2.5, 38, 1, 0.45], ...(n % 4 === 3 ? [[3, 41, 1, 0.6], [3.5, 38, 1, 0.8]] as Note[] : [])] },
    ],
  },
  /** The sun coming up: the same tune, over brighter chords. */
  dawn: {
    pace: 66, beats: 4, chords: [F, C, Am, G, F, Bb, F, C], arc: [0.1, 0.4, 0.7, 1, 0.7, 0.3],
    layers: [
      { plays: 'sub', from: -0.2, loud: 0.65, hall: 0.05, write: ({ chord }) => [[0, rootFrom(chord, 36), 4, 0.8]] },
      { plays: 'strings', from: 0, loud: 0.8, hall: 0.65, write: ({ chord }) => held(spread(chord, 57, 4), 4.3, 0.7) },
      { plays: 'glass', from: 0.05, loud: 0.7, hall: 0.8, side: 0.3, write: ({ chord, chance }) => { const k = spread(chord, 77, 5); return [0, 1, 2, 3].filter((i) => chance(i) < 0.6).map((i) => [i + 0.5 * Math.round(chance(i + 9)), k[Math.floor(chance(i + 4) * 5)]!, 2, 0.5]); } },
      { plays: 'horns', from: 0.25, loud: 1, hall: 0.65, side: -0.25, write: ({ n }) => melody(THEME, n % 8, 0, 0.8) },
      { plays: 'organ', from: 0.45, loud: 0.5, hall: 0.6, write: ({ chord }) => figure(chord, 65, [0, 1, 2, 3, 4, 3, 2, 1], 0.5, 0.75, () => 0.6) },
      { plays: 'strings', from: 0.6, loud: 1, hall: 0.6, write: ({ n }) => melody(THEME, n % 8, 12, 0.9) },
      { plays: 'pipes', from: 0.75, loud: 0.7, hall: 0.6, write: ({ chord }) => held([rootFrom(chord, 41), ...spread(chord, 53, 3)], 4, 0.7) },
    ],
  },
  /** Night: the theme at half speed, one note at a time, with a lot of dark round it. */
  night: {
    pace: 54, beats: 4, chords: HOME.flatMap((c) => [c, c]), arc: [0.15, 0.35, 0.55, 0.75, 0.45, 0.2],
    layers: [
      { plays: 'sub', from: -0.2, loud: 0.9, hall: 0.1, write: () => [[0, 38, 4, 0.7]] },
      { plays: 'glass', from: 0, loud: 0.95, hall: 0.95, side: 0.2, write: ({ n }) => melody(THEME, n % 16, 12, 0.7, 2) },
      { plays: 'choir', from: 0.3, loud: 0.65, hall: 0.8, write: ({ n, chord }) => (n % 2 ? [] : held(spread(chord, 50, 3), 8.2, 0.6)) },
      { plays: 'felt', from: 0.4, loud: 0.75, hall: 0.7, side: -0.35, write: ({ n, chord }) => (n % 2 ? [[2.5, spread(chord, 57, 2)[1]!, 2, 0.35]] : [[0, rootFrom(chord, 45), 3, 0.45], [1.5, spread(chord, 57, 1)[0]!, 2, 0.35]]) },
      { plays: 'strings', from: 0.55, loud: 0.6, hall: 0.7, write: ({ n }) => (n % 2 ? [] : [[0, 81, 8.2, 0.5], [0, 74, 8.2, 0.4]]) },
    ],
  },
  /** Under the sea: a slow pulse, something calling a long way off, and the theme sinking. */
  deep: {
    pace: 50, beats: 4, chords: [Dopen, Am, C, Dm], arc: [0.2, 0.45, 0.7, 1, 0.6, 0.3],
    layers: [
      { plays: 'sub', from: -0.2, loud: 1, hall: 0.1, write: () => [[0, 38, 1.7, 0.95], [2, 38, 1.7, 0.6]] },
      { plays: 'ping', from: 0, loud: 0.8, hall: 1, side: 0.45, write: ({ n }) => (n % 2 ? [] : [[1, 86, 1, 0.8], [1.75, 86, 1, 0.3]]) },
      { plays: 'choir', from: 0.1, loud: 0.75, hall: 0.8, write: ({ chord }) => held(spread(chord, 45, 3), 4.5, 0.7) },
      { plays: 'strings', from: 0.3, loud: 1.6, hall: 0.7, side: -0.2, write: ({ n }) => melody(MIRROR, n % 4, 0, 0.85) },
      { plays: 'brass', from: 0.65, loud: 0.8, hall: 0.7, write: ({ n }) => (n % 4 ? [] : [[0, 26, 3.6, 0.8], [0, 33, 3.6, 0.6]]) },
      { plays: 'drum', from: 0.75, loud: 0.8, hall: 0.8, write: () => [[0, 33, 1, 0.8], [0.5, 33, 1, 0.4]] },
    ],
  },
  /** In the air: six quick beats to a bar, always climbing. */
  flight: {
    pace: 174, beats: 6, chords: [F, F, C, C, G, G, Dm, Dm, Bb, Bb, F, F, C, C, G, G], arc: [0.35, 0.6, 0.85, 1, 0.7, 0.45],
    layers: [
      { plays: 'sub', from: -0.2, loud: 0.65, hall: 0.05, write: ({ n, chord }) => (n % 2 ? [] : [[0, rootFrom(chord, 36), 11.5, 0.8]]) },
      { plays: 'organ', from: 0, loud: 0.62, hall: 0.5, side: -0.2, write: ({ n, chord }) => figure(chord, n % 2 ? 69 : 62, [0, 1, 2, 3, 2, 1], 1, 1.4, (i) => (i % 3 ? 0.5 : 0.85)) },
      { plays: 'short', from: 0.25, loud: 0.8, hall: 0.35, side: 0.35, write: ({ chord }) => { const r = rootFrom(chord, 41); return [0, 1, 2, 3, 4, 5].map((i) => [i, i % 3 === 2 ? r + 7 : r, 0.8, i % 3 ? 0.5 : 0.95]); } },
      { plays: 'strings', from: 0.4, loud: 1.3, hall: 0.55, write: ({ n }) => {
        // the theme's step and reach, once for each chord, landing on a tone of it
        const tops = [[69, 72, 77], [67, 72, 76], [71, 74, 79], [74, 77, 81], [74, 77, 82], [72, 77, 81], [72, 76, 79], [71, 74, 79]][Math.floor((n % 16) / 2)]!;
        return n % 2 ? [[0, tops[2]!, 6.3, 0.8]] : [[0, tops[0]!, 4, 0.8], [4, tops[1]!, 2, 0.85]];
      } },
      { plays: 'horns', from: 0.65, loud: 0.55, hall: 0.55, side: -0.3, write: ({ n, chord }) => (n % 2 ? [] : held(spread(chord, 53, 3), 11.5, 0.8)) },
      { plays: 'drum', from: 0.6, loud: 0.8, hall: 0.35, write: ({ n }) => (n % 2 ? [[0, 38, 1, 0.6], [3, 38, 1, 0.45], [5, 41, 1, 0.4]] : [[0, 36, 1, 1], [3, 38, 1, 0.5]]) },
    ],
  },
  /** Something is hunting. A clock, low strings that won't sit still, and the great low horns. */
  danger: {
    pace: 126, beats: 4, chords: [Dm, Dm, Dm, Dm, Eb, Eb, Dm, Dm, Bb, Bb, Gm, Gm, Eb, Eb, Dm, Dm], arc: [0.4, 0.65, 0.85, 1, 0.8, 1],
    layers: [
      { plays: 'tick', from: -0.2, loud: 0.7, hall: 0.15, side: 0.3, write: () => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i / 2, i % 2 ? 90 : 84, 0.1, i % 2 ? 0.45 : 0.9]) },
      { plays: 'pulse', from: 0, loud: 0.8, hall: 0.15, write: ({ chord }) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i / 2, rootFrom(chord, 26), 0.42, [0, 3, 6].includes(i) ? 1 : 0.5]) },
      { plays: 'short', from: 0.2, loud: 1, hall: 0.3, side: -0.3, write: ({ chord }) => { const r = rootFrom(chord, 38); return Array.from({ length: 16 }, (_, i) => [i / 4, [0, 0, 12, 0, 0, 3, 0, 0, 12, 0, 0, 7, 0, 0, 3, 1][i]! + r, 0.2, i % 6 === 0 || i === 14 ? 1 : 0.5] as Note); } },
      { plays: 'drum', from: 0.45, loud: 1, hall: 0.4, write: ({ n }) => [[0, 36, 1, 1], [1.5, 36, 1, 0.7], [3, 38, 1, 0.8], ...(n % 4 === 3 ? [[2, 43, 1, 0.6], [2.5, 41, 1, 0.7], [3.5, 36, 1, 1]] as Note[] : [])] },
      { plays: 'brass', from: 0.5, loud: 1.1, hall: 0.6, write: ({ n, chord }) => (n % 4 ? [] : [[0, rootFrom(chord, 26), 6, 1], [0, rootFrom(chord, 26) + 7, 6, 0.8], [0, rootFrom(chord, 38), 6, 0.8]]) },
      { plays: 'strings', from: 0.65, loud: 0.85, hall: 0.5, side: 0.2, write: ({ n }) => (n % 2 ? [] : [[0, [74, 75, 76, 77, 79, 80, 81, 82][Math.floor(n / 2) % 8]!, 8.2, 0.7]]) },
      { plays: 'horns', from: 0.8, loud: 1, hall: 0.5, write: ({ n }) => (n % 8 < 2 ? melody(THEME, n % 8, 0, 1) : []) },
    ],
  },
  /** Close to an Emergent. Its own inherited four notes are the tune, so no two lineages sound the same. */
  kin: {
    pace: 60, beats: 4, chords: [F, C, Dm, Bb], arc: [0.35, 0.6, 0.85, 0.6],
    layers: [
      { plays: 'sub', from: -0.2, loud: 0.68, hall: 0.05, write: ({ chord }) => [[0, rootFrom(chord, 36), 4, 0.7]] },
      { plays: 'felt', from: 0, loud: 1, hall: 0.55, side: -0.2, write: ({ chord }) => figure(chord, 57, [0, 2, 3, 1], 1, 1.6, (i) => (i ? 0.4 : 0.55)) },
      { plays: 'glass', from: 0.1, loud: 1.4, hall: 0.75, side: 0.2, write: ({ n, song }) => (n % 2 ? [] : song.map((p, i) => [i, songKey(p) + 12, i === 3 ? 3 : 1.2, 0.8])) },
      { plays: 'strings', from: 0.3, loud: 0.94, hall: 0.6, write: ({ chord }) => held(spread(chord, 53, 3), 4.3, 0.6) },
      { plays: 'choir', from: 0.55, loud: 1.1, hall: 0.8, write: ({ n, song }) => (n % 2 ? song.map((p, i) => [i, songKey(p), i === 3 ? 2 : 1.1, 0.7]) : []) },
    ],
  },
  /** Standing under something enormous: everything at once, and slowly. */
  monument: {
    pace: 60, beats: 4, chords: HOME, arc: [0.75, 1, 1, 0.6],
    layers: [
      { plays: 'sub', from: -0.2, loud: 1, hall: 0.1, write: () => [[0, 38, 4, 1], [0, 26, 4, 0.8]] },
      { plays: 'pipes', from: 0.1, loud: 1, hall: 0.7, write: ({ chord }) => held([rootFrom(chord, 38), ...spread(chord, 50, 5)], 4.1, 0.9) },
      { plays: 'choir', from: 0.25, loud: 1, hall: 0.8, write: ({ chord }) => held(spread(chord, 57, 4), 4.4, 0.85) },
      { plays: 'horns', from: 0.35, loud: 1.2, hall: 0.6, side: -0.25, write: ({ n }) => melody(THEME, n % 8, 0, 1) },
      { plays: 'strings', from: 0.45, loud: 1.4, hall: 0.6, side: 0.2, write: ({ n }) => [...melody(THEME, n % 8, 12, 1), ...melody(THEME, n % 8, 24, 0.5)] },
      { plays: 'short', from: 0.55, loud: 0.8, hall: 0.35, side: 0.3, write: ({ chord }) => { const r = rootFrom(chord, 38); return Array.from({ length: 16 }, (_, i) => [i / 4, i % 4 === 2 ? r + 12 : i % 8 === 5 ? r + 7 : r, 0.2, i % 4 ? 0.45 : 0.85] as Note); } },
      { plays: 'brass', from: 0.6, loud: 1, hall: 0.6, write: ({ chord }) => [[0, rootFrom(chord, 26), 3.4, 0.9], [0, rootFrom(chord, 38), 3.4, 0.7]] },
      { plays: 'drum', from: 0.65, loud: 1.1, hall: 0.6, write: ({ n }) => [[0, 33, 1, 1], [2, 36, 1, 0.6], [3.5, 36, 1, 0.5], ...(n % 4 === 3 ? [[2.5, 38, 1, 0.6], [3, 41, 1, 0.8], [3.25, 41, 1, 0.6]] as Note[] : [])] },
    ],
  },
};
export const CUE_NAMES = Object.keys(CUES) as CueName[];

/** An inherited note (0..1) as a key: five notes to the octave, so that any song sits well on any chord here. */
function songKey(p: number): number {
  const d = Math.round(p * 7), five = [0, 3, 5, 7, 10];
  return 62 + 12 * Math.floor(d / 5) + five[d % 5]!;
}

// ------------------------------------------------------------ playing it

interface Playing { name: CueName; cue: Cue; bar: number; next: number; ends: number; dry: GainNode; hall: GainNode; layers: { gain: GainNode; dry: AudioNode; level: number }[]; song: readonly number[]; fixed?: number }

const hertz = (key: number) => 440 * 2 ** ((key - 69) / 12);
const chanceOf = (a: number, b: number, c: number) => { const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return x - Math.floor(x); };

export class Score {
  private playing: Playing[] = [];
  private readonly dry: GainNode;
  private readonly hall: GainNode;
  private readonly noise: AudioBuffer;
  private readonly organ: PeriodicWave;
  private readonly pipes: PeriodicWave;

  /** `out` hears the music itself; `hall` is the reverberation it is sent to. */
  constructor(private readonly ctx: BaseAudioContext, out: AudioNode, hall: AudioNode) {
    this.dry = ctx.createGain();
    this.hall = ctx.createGain();
    this.dry.connect(out);
    this.hall.connect(hall);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // which pipes are drawn: a soft flute stop, and the full organ
    const stops = (levels: Record<number, number>) => {
      const im = new Float32Array(17);
      for (const [k, v] of Object.entries(levels)) im[Number(k)] = v;
      return ctx.createPeriodicWave(new Float32Array(17), im);
    };
    this.organ = stops({ 1: 1, 2: 0.5, 3: 0.16, 4: 0.2, 8: 0.05 });
    this.pipes = stops({ 1: 1, 2: 0.8, 3: 0.45, 4: 0.55, 6: 0.3, 8: 0.28, 12: 0.1, 16: 0.09 });
  }

  /** The cue being played, or the one about to take over. */
  get now(): CueName | undefined {
    return this.playing.find((p) => p.ends === Infinity)?.name;
  }

  /**
   * Play a cue. It takes over on the next bar line of whatever is playing, or
   * at `at` exactly. `intensity` holds it at one strength; without it the cue
   * rises and falls on its own.
   */
  play(name: CueName, { at, intensity, song }: { at?: number; intensity?: number; song?: readonly number[] } = {}) {
    const c = this.ctx, was = this.playing.find((p) => p.ends === Infinity);
    if (was?.name === name && at === undefined) {
      was.fixed = intensity;
      if (song) was.song = song;
      return;
    }
    const start = at ?? Math.max(c.currentTime + 0.1, was ? Math.min(was.next, c.currentTime + 4) : 0);
    if (was) this.end(was, start, 2.2);
    const cue = CUES[name], dry = c.createGain(), hall = c.createGain();
    dry.connect(this.dry);
    hall.connect(this.hall);
    const first = intensity ?? cue.arc[0]!;
    const layers = cue.layers.map((l) => {
      const gain = c.createGain(), side = c.createStereoPanner(), send = c.createGain();
      side.pan.value = l.side ?? 0;
      send.gain.value = l.hall;
      const level = strength(l, first);
      gain.gain.value = level;
      gain.connect(side);
      side.connect(dry);
      side.connect(send);
      send.connect(hall);
      return { gain, dry: gain, level };
    });
    this.playing.push({ name, cue, bar: 0, next: start, ends: Infinity, dry, hall, layers, song: song ?? [0.2, 0.6, 0.4, 0.8], fixed: intensity });
  }

  /** Let the music die away over about `seconds`. */
  stop(seconds = 4) {
    const was = this.playing.find((p) => p.ends === Infinity);
    if (was) this.end(was, this.ctx.currentTime, seconds);
  }

  private end(p: Playing, at: number, seconds: number) {
    p.ends = at;
    for (const g of [p.dry, p.hall]) g.gain.setTargetAtTime(0, at, seconds / 3);
  }

  /** Call often: writes the bars that begin before `t + ahead`. */
  step(t: number, ahead = 0.5) {
    for (const p of this.playing) {
      const beat = 60 / p.cue.pace;
      // the page was asleep: pick the music up from here
      if (p.next < t - 1) p.next = t + 0.05;
      while (p.next < Math.min(t + ahead, p.ends)) {
        const arc = p.cue.arc, k = p.bar / 4, i = Math.floor(k), f = k - i;
        const drive = p.fixed ?? arc[i % arc.length]! * (1 - f) + arc[(i + 1) % arc.length]! * f;
        p.cue.layers.forEach((layer, li) => {
          const out = p.layers[li]!, level = strength(layer, drive);
          out.gain.gain.setTargetAtTime(level, p.next, 0.8);
          if (level < 0.01 && out.level < 0.01) return;
          out.level = level;
          const bar: Bar = { n: p.bar, chord: p.cue.chords[p.bar % p.cue.chords.length]!, song: p.song, chance: (x) => chanceOf(p.bar, li, x) };
          for (const [at, key, beats, hard] of layer.write(bar)) this.note(layer.plays, p.next + at * beat, key, beats * beat, hard, out.dry);
        });
        p.bar++;
        p.next += beat * p.cue.beats;
      }
    }
    for (const p of this.playing) if (t > p.ends + 14) { p.dry.disconnect(); p.hall.disconnect(); }
    this.playing = this.playing.filter((p) => t <= p.ends + 14);
  }

  /** One short gesture over whatever is playing. */
  sting(name: StingName, at = this.ctx.currentTime + 0.02) {
    const c = this.ctx, bus = c.createGain(), send = c.createGain();
    send.gain.value = 0.8;
    bus.connect(this.dry);
    bus.connect(send);
    send.connect(this.hall);
    const say = (plays: Instrument, notes: Note[]) => { for (const [t, key, len, hard] of notes) this.note(plays, at + t, key, len, hard, bus); };
    if (name === 'found') { // the theme's first three notes, high and bright, and what they stand on
      say('glass', [[0, 86, 1, 0.8], [0.22, 88, 1, 0.8], [0.44, 93, 3, 1]]);
      say('strings', [[0.3, 62, 2.6, 0.7], [0.3, 69, 2.6, 0.7], [0.3, 76, 2.6, 0.6]]);
    } else if (name === 'born') {
      say('glass', [[0, 81, 0.5, 0.5], [0.16, 84, 0.5, 0.6], [0.32, 89, 2.5, 0.8]]);
    } else if (name === 'lost') { // the same three notes, falling
      say('felt', [[0, 69, 2, 0.6], [0.7, 64, 2, 0.5], [1.4, 62, 4, 0.6]]);
      say('choir', [[0.4, 50, 3.4, 0.6], [0.4, 57, 3.4, 0.5]]);
    } else {
      say('drum', [[0, 29, 2, 1]]);
      say('brass', [[0, 26, 3.6, 1], [0, 33, 3.6, 0.9], [0, 38, 3.6, 0.8]]);
    }
  }

  // ---------------------------------------------------------- the instruments

  private note(plays: Instrument, t: number, key: number, len: number, hard: number, to: AudioNode) {
    const f = hertz(key);
    switch (plays) {
      case 'organ': return this.pipe(this.organ, t, f, len, 0.05 * hard, 0.03, 0.35, to);
      case 'pipes': return this.pipe(this.pipes, t, f, len, 0.027 * hard, 0.12, 0.7, to);
      case 'sub': return this.sub(t, f, len, 0.15 * hard, to);
      case 'strings': return this.bowed(t, f, len, 0.034 * hard, Math.min(1.1, len * 0.3), 900 + 2400 * hard, to);
      case 'short': return this.plucked(t, f, len, 0.14 * hard, 500 + 2600 * hard, to);
      case 'pulse': return this.plucked(t, f, len, 0.13 * hard, 160 + 700 * hard, to);
      case 'horns': return this.blown(t, f, len, 0.06 * hard, 350 + 1100 * hard, 0.14, to);
      case 'brass': return this.blown(t, f, len, 0.11 * hard, 220 + 1500 * hard, 0.09, to);
      case 'felt': return this.struck(t, f, 0.2 * hard, [[1, 1, 2.6], [2.002, 0.32, 1.5], [3.01, 0.1, 0.7], [4.03, 0.05, 0.4]], to, 0.007);
      case 'glass': return this.struck(t, f, 0.085 * hard, [[1, 1, 4.2], [2.76, 0.22, 1.6], [5.4, 0.07, 0.6]], to, 0.012);
      case 'ping': return this.struck(t, f, 0.13 * hard, [[1, 1, 2.2], [0.5, 0.5, 2.8]], to, 0.02);
      case 'choir': return this.voices(t, f, len, 0.13 * hard, to);
      case 'tick': return this.tap(t, f * 3, 1.3 * hard, to);
      case 'drum': return this.drum(t, f, 0.6 * hard, to);
    }
  }

  /** A gain that rises over `up`, holds, and falls over `down` after `len`. Returns it with the time it is silent. */
  private swell(t: number, len: number, v: number, up: number, down: number, to: AudioNode): [GainNode, number] {
    const g = this.ctx.createGain(), top = Math.min(up, len * 0.9);
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + top);
    g.gain.setValueAtTime(v, t + len);
    g.gain.setTargetAtTime(0, t + len, down / 4);
    g.connect(to);
    return [g, t + len + down * 1.6];
  }
  private osc(shape: OscillatorType | PeriodicWave, f: number, t: number, end: number, to: AudioNode, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    if (shape instanceof PeriodicWave) o.setPeriodicWave(shape); else o.type = shape;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(to);
    o.start(t);
    o.stop(end);
    return o;
  }
  private filter(type: BiquadFilterType, f: number, q: number, to: AudioNode): BiquadFilterNode {
    const n = this.ctx.createBiquadFilter();
    n.type = type; n.frequency.value = f; n.Q.value = q;
    n.connect(to);
    return n;
  }
  private hiss(t: number, len: number, to: AudioNode) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.start(t, Math.random(), len);
    s.connect(to);
  }

  private pipe(stop: PeriodicWave, t: number, f: number, len: number, v: number, up: number, down: number, to: AudioNode) {
    const [g, end] = this.swell(t, len, v, up, down, to);
    this.osc(stop, f, t, end, g, -3);
    this.osc(stop, f, t, end, g, 4);
  }
  private sub(t: number, f: number, len: number, v: number, to: AudioNode) {
    const [g, end] = this.swell(t, len, v, 0.25, 0.8, to);
    this.osc('sine', f, t, end, g);
    // a little of the octave above, or small speakers would play nothing at all
    const h = this.ctx.createGain();
    h.gain.value = 0.22;
    h.connect(g);
    this.osc('triangle', f * 2, t, end, h, 3);
  }
  /** Many strings: three players a little apart, opening as they lean in. */
  private bowed(t: number, f: number, len: number, v: number, up: number, bright: number, to: AudioNode) {
    const [g, end] = this.swell(t, len, v, up, 1.3, to), lp = this.filter('lowpass', bright * 0.45, 0.4, g);
    lp.frequency.setValueAtTime(bright * 0.45, t);
    lp.frequency.linearRampToValueAtTime(bright, t + Math.max(0.1, len * 0.6));
    const sway = this.ctx.createGain();
    sway.gain.setValueAtTime(0, t);
    sway.gain.linearRampToValueAtTime(7, t + Math.min(len, 1.2));
    this.osc('sine', 5.1, t, end, sway);
    for (const d of [-9, 0, 8]) sway.connect(this.osc('sawtooth', f, t, end, lp, d).detune);
  }
  private plucked(t: number, f: number, len: number, v: number, bright: number, to: AudioNode) {
    const [g, end] = this.swell(t, Math.min(len, 0.09), v, 0.008, Math.max(0.16, len * 0.9), to), lp = this.filter('lowpass', bright, 0.8, g);
    lp.frequency.setValueAtTime(bright, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(90, bright * 0.25), t + 0.25);
    this.osc('sawtooth', f, t, end, lp, -7);
    this.osc('sawtooth', f, t, end, lp, 7);
  }
  /** Horns: the note opens from dark to bright as the breath arrives, then settles. */
  private blown(t: number, f: number, len: number, v: number, bright: number, up: number, to: AudioNode) {
    const [g, end] = this.swell(t, len, v, up, 0.9, to), lp = this.filter('lowpass', 120, 1.1, g);
    lp.frequency.setValueAtTime(Math.max(90, f * 0.8), t);
    lp.frequency.linearRampToValueAtTime(bright, t + up * 2.4);
    lp.frequency.setTargetAtTime(bright * 0.55, t + up * 2.4, Math.max(0.2, len * 0.35));
    for (const d of [-6, 5]) this.osc('sawtooth', f, t, end, lp, d);
    this.osc('square', f, t, end, lp);
  }
  private struck(t: number, f: number, v: number, partials: readonly (readonly [number, number, number])[], to: AudioNode, up: number) {
    for (const [ratio, level, last] of partials) {
      const g = this.ctx.createGain();
      g.gain.value = 0;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v * level, t + up);
      g.gain.exponentialRampToValueAtTime(0.00004, t + last);
      g.connect(to);
      this.osc('sine', f * ratio, t, t + last + 0.05, g);
    }
  }
  /** A choir on "ah": saws through the resonances of a throat. */
  private voices(t: number, f: number, len: number, v: number, to: AudioNode) {
    const [g, end] = this.swell(t, len, v, Math.min(0.9, len * 0.35), 1.4, to), throat = this.ctx.createGain();
    for (const [at, q, level] of [[620, 5, 0.9], [1050, 7, 0.45], [2600, 9, 0.12]] as const) {
      const n = this.ctx.createGain();
      n.gain.value = level;
      n.connect(g);
      throat.connect(this.filter('bandpass', at, q, n));
    }
    throat.connect(this.filter('lowpass', 420, 0.5, g));
    throat.gain.value = 0.5;
    for (const d of [-11, 2, 12]) this.osc('sawtooth', f, t, end, throat, d);
  }
  private tap(t: number, f: number, v: number, to: AudioNode) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    g.connect(to);
    this.hiss(t, 0.05, this.filter('bandpass', f, 6, g));
  }
  private drum(t: number, f: number, v: number, to: AudioNode) {
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0003, t + 1.5);
    g.connect(to);
    const o = this.osc('sine', f, t, t + 1.6, g);
    o.frequency.setValueAtTime(f * 2.6, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.09);
    const skin = this.ctx.createGain();
    skin.gain.setValueAtTime(v * 0.55, t);
    skin.gain.exponentialRampToValueAtTime(0.0003, t + 0.22);
    skin.connect(to);
    this.hiss(t, 0.25, this.filter('lowpass', 900, 0.6, skin));
  }
}

/** How loud a layer is at an intensity. */
function strength(l: Layer, intensity: number): number {
  const k = Math.min(1, Math.max(0, (intensity - l.from) / 0.2));
  return l.loud * k * k * (3 - 2 * k);
}
