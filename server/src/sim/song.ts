/**
 * Songs: the small, pure rules of voices and news (see voices.ts for what beings do with them).
 *
 *  - A song is a heritable phrase of four notes (`Song` in genome.ts). Every call a being makes
 *    carries it, and a being with a voice is heard singing it as it goes; a lantern flashes it.
 *  - Kin were told by colour alone. A being that trusts songs (`Song.trust`) tells kin by song
 *    as well, as far as it trusts them: a stranger that has drifted to the same colour is found
 *    out by its song, and a silent being is a little suspect. Colour is one number on a circle,
 *    a phrase is four, so a phrase is much harder to come by by chance: passwords become names.
 *  - At dusk, beings with a voice or a lantern sing on the beats of their lineage's rhythm. The
 *    beat runs across the world in a direction the phrase sets, so kin that sing together make
 *    bands of light and sound that travel across the sea. Worked out from the being's song, where
 *    it is and the tick, so the client draws the same chorus the world hears.
 *  - A very few beings speak: those with a voice and a lobe, and elders with a voice.
 *
 * The dials for all of it live here, in `voiceRules`, so the pure rules need nothing else.
 */
import { climate, sunAt } from './climate';
import { ADULT, hueDistance, KIN_DISTANCE, sanitizeSong, type Genome, type Phenotype, type Song } from './genome';

/** The dials. */
export const voiceRules = {
  /** 0: none of this, the world as before voices: kin by colour, calls of plenty and alarm only, no chorus, no one known, no speakers. */
  on: 1,
  /** Kin told by song as well as colour, by those that trust songs. 0: colour alone. */
  songs: 1,
  /** Two phrases this far apart (the mean gap between their notes) are half kin's; twice as far, a stranger's. */
  songKin: 0.12,
  /** What a trusting listener with ears makes of a being it hears no song from: this much of a kin's song. */
  silent: 0.35,
  /** The dusk chorus. 0: nobody sings at dusk. */
  chorus: 1,
  /** Energy each song of the chorus costs, times (0.5 + voice + lantern). */
  chorusCost: 0.1,
  /** Ticks a song rings. */
  songTicks: 8,
  /** How hard a kin's song draws a listener (by its `flock` gene, more when it is looking for a mate or young). */
  chorusPull: 1,
  /** A being with a voice working on its kin's structure calls other builders to it. */
  work: 1,
  /** A being with a voice looking for a mate calls for one. */
  mate: 1,
  /**
   * A being with a voice and a lobe names a place of plenty it remembers, and its kin with lobes remember it.
   * Off by default: tried, and in three 15,000-tick runs it was made 3 times and never remembered (a voice and
   * a lobe together are too rare). Left as a dial for worlds where minds are common (see docs/world/VOICES.md).
   */
  place: 0,
  /** The most individuals one being remembers (who fed it, who bit its kin); a being with no lobe remembers one. */
  known: 4,
  /** Ticks an individual is remembered for. */
  knownTicks: 3000,
  /** Speakers: their words go to the chronicle. 0: no one speaks. */
  speakers: 1,
  /** A speaker has at least this much voice (or lantern)... */
  speakerVoice: 0.04,
  /** ...and this much lobe, or is an elder: past this share of its life. */
  speakerLobe: 0.04,
  elder: 0.6,
  /** A speaker speaks at most once in this many ticks, and the world hears words at most once in `newsGap`. */
  speakEvery: 600,
  newsGap: 100,
  /** A speaker's words may wait for a language model (worker/thinker.mjs): 1 yes, 0 the rules' words go in at once. */
  listen: 1,
  /** Ticks a speaker waits for a language model before its own words go in. */
  speechWait: 150,
};
export type VoiceRules = typeof voiceRules;
const defaults: VoiceRules = { ...voiceRules };
export function setVoiceRules(patch: Partial<VoiceRules>): void {
  Object.assign(voiceRules, patch);
}
export function resetVoiceRules(): void {
  Object.assign(voiceRules, defaults);
}

/** A being's song (a genome from before songs is given one from its hue). */
export const songOf = (g: Genome): Song => g.song ?? sanitizeSong(undefined, g.hue);

// ------------------------------------------------------------ telling kin

/** How far apart two phrases are: the mean gap between their notes, 0..1. */
export function songDistance(a: Song['phrase'], b: Song['phrase']): number {
  return (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs(a[3] - b[3])) / 4;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * How far a listener takes another for kin, 0..1 (over a half: kin). By colour, from the gap
 * between their hues, and, as far as it trusts songs, by song: `song` is the gap between the
 * two phrases, or undefined if it hears the other is silent (that counts as `voiceRules.silent`).
 * At trust 0 it is the colour rule exactly as it was.
 */
export function kinship(hueGap: number, trust: number, song?: number): number {
  const colour = clamp01(1 - hueGap / (2 * KIN_DISTANCE));
  if (trust <= 0) return colour;
  const heard = song === undefined ? voiceRules.silent : clamp01(1 - song / (2 * voiceRules.songKin));
  return (1 - trust) * colour + trust * heard;
}

type Ears = Pick<Phenotype, 'hearing' | 'voice' | 'roles'>;
type Sings = Pick<Phenotype, 'voice' | 'lantern'>;
/** Can a listener make anything of songs at all: ears, a voice of its own, or eyes for a lantern's flashes. */
export const listens = (l: Ears) => l.hearing > 0 || l.voice > 0 || l.roles.eye > 0;
/** Can it hear that another is silent? Only by ear (or a voice of its own): eyes that see no flashes know nothing by it. */
export const hearsSilence = (l: Ears) => l.hearing > 0 || l.voice > 0;
/** Can this listener make out that one's song: a voice by ear (or by a voice of its own), a lantern's flashes by eye. */
export const audible = (l: Ears, o: Sings) => (o.voice > 0 && (l.hearing > 0 || l.voice > 0)) || (o.lantern > 0 && l.roles.eye > 0);
/** Does this listener judge by song at all? */
export const judgesBySong = (lg: Genome, l: Ears) => voiceRules.on > 0 && voiceRules.songs > 0 && songOf(lg).trust > 0 && listens(l);

/** What a listener makes of another it can sense: kin or a stranger, by colour and, as far as it trusts it, by song. */
export function isKin(lg: Genome, l: Ears, og: Genome, o: Sings, hueGap = hueDistance(lg.hue, og.hue)): boolean {
  if (!judgesBySong(lg, l)) return hueGap < KIN_DISTANCE;
  const mine = songOf(lg);
  if (audible(l, o)) return kinship(hueGap, mine.trust, songDistance(mine.phrase, songOf(og).phrase)) > 0.5;
  return hearsSilence(l) ? kinship(hueGap, mine.trust) > 0.5 : hueGap < KIN_DISTANCE;
}

/** What a listener makes of a call it hears: a call always carries its caller's song. */
export function callKin(lg: Genome, hueGap: number, phrase: Song['phrase'] | undefined): boolean {
  const mine = songOf(lg);
  if (!voiceRules.on || !voiceRules.songs || mine.trust <= 0 || !phrase) return hueGap < KIN_DISTANCE;
  return kinship(hueGap, mine.trust, songDistance(mine.phrase, phrase)) > 0.5;
}

// ------------------------------------------------------------ the dusk chorus

/** How fast the chorus's beat runs across the world, in units a tick (12 a second). */
export const WAVE_SPEED = 1.2;

/** How much it is dusk here now, 0..1: in the evening, while the sun goes down through the last of its light into the first of the dark. */
export function duskAt(tick: number, z = 0): number {
  if (!climate.dayTicks) return 0;
  const sun = sunAt(tick, z);
  if (sun.day < 0.5) return 0;
  const h = sun.height;
  if (h > 0.5 || h < -0.45) return 0;
  return Math.min(1, (0.5 - h) / 0.2, (h + 0.45) / 0.2);
}

/** Ticks between the beats of a song's rhythm: 40 (4 s) for the slowest, 15 for the quickest. */
export const beatOf = (song: Pick<Song, 'tempo'>) => Math.round(40 - 25 * song.tempo);

/** The way a lineage's beat travels: a heading set by its phrase, so kin share it. */
export const waveHeading = (song: Pick<Song, 'phrase'>) => song.phrase[0] * Math.PI * 2;

/** Beats of this song's rhythm gone by at this place and time (fractional; `t` in ticks, which may be fractional too). */
export function chorusPhase(x: number, z: number, song: Pick<Song, 'phrase' | 'tempo'>, t: number): number {
  const a = waveHeading(song);
  return (t - (x * Math.cos(a) + z * Math.sin(a)) / WAVE_SPEED) / beatOf(song);
}

/** A number 0..1 that depends only on a being and a beat: which beats it sings. */
const beatHash = (id: number, beat: number) => { const s = Math.sin(id * 12.9898 + beat * 78.233) * 43758.5453; return s - Math.floor(s); };

/**
 * Does this being sing on this tick? At dusk, on the beats of its rhythm (the first tick of each),
 * on a share of them set by its `chorus` gene and by how deep into dusk it is. Whether its body can
 * sing (a voice or a lantern, and the energy to spare) is for the caller to ask.
 */
export function singsAt(id: number, x: number, z: number, song: Song, tick: number): boolean {
  if (song.chorus <= 0 || !voiceRules.on || !voiceRules.chorus) return false;
  const dusk = duskAt(tick, z);
  if (dusk <= 0) return false;
  // (counted in ticks, so exactly one tick of each beat is its first)
  const a = waveHeading(song), period = beatOf(song);
  const local = tick - (x * Math.cos(a) + z * Math.sin(a)) / WAVE_SPEED, beat = Math.floor(local / period);
  if (local - beat * period >= 1) return false;
  return beatHash(id, beat) < song.chorus * dusk;
}

/** How long ago (in beats, 0..1) this being last sang, if it sang on the latest beat; undefined if it did not. For drawing the chorus. */
export function lastSang(id: number, x: number, z: number, song: Song, t: number): number | undefined {
  if (song.chorus <= 0 || !voiceRules.on || !voiceRules.chorus) return undefined;
  const phase = chorusPhase(x, z, song, t), beat = Math.floor(phase);
  const at = t - (phase - beat) * beatOf(song); // the tick that beat fell on here
  const dusk = duskAt(Math.floor(at), z);
  if (dusk <= 0 || beatHash(id, beat) >= song.chorus * dusk) return undefined;
  return phase - beat;
}

/** A body that can join the chorus: a voice or a lantern, and the energy to spare. */
export const canSing = (ph: Pick<Phenotype, 'voice' | 'lantern' | 'capacity'>, energy: number) => (ph.voice > 0 || ph.lantern > 0) && energy > 0.3 * ph.capacity;

// ------------------------------------------------------------ speakers

/**
 * Is this one of the few that speak? A grown body with a voice (or a lantern, which speaks in light),
 * and a lobe or the years of an elder.
 */
export function isSpeaker(ph: Pick<Phenotype, 'voice' | 'lantern' | 'lobe' | 'stage'>, age: number, lifespan: number): boolean {
  if (!voiceRules.on || !voiceRules.speakers || ph.stage !== ADULT || Math.max(ph.voice, ph.lantern) < voiceRules.speakerVoice) return false;
  return ph.lobe >= voiceRules.speakerLobe || age >= voiceRules.elder * lifespan;
}

// ------------------------------------------------------------ in words

const note = (x: number) => (x > 0.66 ? 'high' : x < 0.33 ? 'low' : 'mid');

/** A song in plain words: "a quick phrase, high-low-mid-high; tells kin by song more than colour; sings at dusk often". */
export function describeSong(s: Song): string {
  const pace = s.tempo > 0.66 ? 'a quick' : s.tempo < 0.33 ? 'a slow' : 'a steady';
  const trust = s.trust < 0.05 ? 'tells kin by colour alone' : s.trust < 0.5 ? 'tells kin by colour more than by song'
    : s.trust < 0.77 ? 'tells kin by song more than by colour' : 'tells kin by song alone, wary even of silent kin';
  const chorus = s.chorus < 0.05 ? 'never sings at dusk' : s.chorus < 0.3 ? 'sings at dusk now and then' : s.chorus < 0.7 ? 'sings at dusk often' : 'sings at nearly every beat of the dusk chorus';
  return `${pace} phrase, ${s.phrase.map(note).join('-')}; ${trust}; ${chorus}`;
}
