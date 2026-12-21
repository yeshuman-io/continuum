/**
 * Voices and news: what beings say to each other, and what a few of them say to the world.
 *
 *  - Songs (song.ts): every call carries its caller's phrase. A being that trusts songs tells
 *    kin by song as well as colour, so a stranger that has come to wear its colour is turned
 *    away when it sings wrong, and kin that have drifted to another colour are still known.
 *  - More meaning in calls. Besides plenty and alarm (organs.ts), a being with a voice calls
 *    its kin's builders to the structure it is working on (`work`), calls for a mate while it
 *    looks for one (`mate`), and, if it has a lobe, names a place of plenty it remembers
 *    (`place`, off by default: too rare to matter yet): its kin with lobes that hear it remember
 *    the place, fainter, as if they had fed there. Each call costs energy, as a call of plenty does.
 *  - The dusk chorus. At dusk a being with a voice or a lantern sings on the beats of its
 *    lineage's rhythm (song.ts). A kin's song draws a listener, more if it is looking for a
 *    mate and more if it is young: at dusk kin find each other, partners meet, the young
 *    rejoin their lineage. Strangers with ears overhear, and a hunter goes where prey sings.
 *  - Identity. A being remembers a few individuals: who fed it (brought it food, or called it
 *    to plenty it came to) and who ate one of its kin before its eyes. It never takes one that
 *    bit its kin for kin again, whatever its colour or song, keeps away from it and cries out
 *    at it; it takes one that fed it for kin, keeps near it, and feeds it back when it can.
 *  - Speakers. A very few beings speak (`isSpeaker`: a voice or a lantern, and a lobe or the
 *    years of an elder). When a speaker sees something worth telling (a find, a death, a
 *    stranger among its kin, a finished structure, a crossing, a gift, a chorus) it says so
 *    in its own words, and they go to the chronicle as a `voice` entry: news from the inside.
 *    The words are the rules' own, written from what really happened. Now and then a speaker's
 *    words wait a few seconds for a language model (worker/thinker.mjs, through the `speech`
 *    table and the `utter` reducer) to put them better; if none answers, its own words go in.
 *
 * What is stored: the open and recent speeches (`speech`, a new table: added, never changed).
 * Who knows whom, who spoke when and the counts live in memory (`World.voices`) and start
 * empty after a restart: a few forgotten faces.
 */
import { bloomAt, compass, type Bloom } from './climate';
import type { Percept } from './decide';
import { hueDistance, KIN_DISTANCE, type Genome, type Phenotype, type Song } from './genome';
import { remember, SAME_PLACE, vividness } from './memory';
import { mindOf } from './mind';
import { callRangeOf, organRules, type Cry, type OrganTick } from './organs';
import { describeRecipe } from './recipe';
import { audible, canSing, duskAt, hearsSilence, isSpeaker, judgesBySong, kinship, singsAt, songDistance, songOf, voiceRules } from './song';
import type { Being, ChronicleEntry, Lineage, Site, World } from './world';

// ------------------------------------------------------------ memory

/** What one being knows of another: it fed me, or it bit (ate) one of my kin. */
export type KnownKind = 'fed' | 'bit';
export interface Known { id: number; kind: KnownKind; tick: number }

/** What speakers tell of. */
export const SPEECH_KINDS = ['find', 'death', 'stranger', 'built', 'crossing', 'fed', 'chorus'] as const;
export type SpeechKind = (typeof SPEECH_KINDS)[number];

/** The newer calls (see organs.ts for plenty and alarm). */
export const VOICE_CALLS = ['song', 'work', 'mate', 'place'] as const;

/** Counters for measuring what voices do (not saved). */
export interface VoiceTally {
  /** Songs sung in the dusk chorus, and calls made of each newer kind. */
  sung: number;
  calls: Record<'work' | 'mate' | 'place', number>;
  /** Calls answered: a listener that heard from some way off came to where the call rang. */
  answers: Record<'food' | 'song' | 'work' | 'mate', number>;
  /** Places named by one being and remembered by another. */
  told: number;
  /**
   * Telling kin, counted each tick a listener sees another (so a stranger seen for ten seconds counts a hundred times):
   * colour said kin and the song said stranger, and the listener turned it away, or let it in anyway;
   * colour said kin, it could not be heard, and the listener turned it away; colour said stranger, the song said kin, and it was let in.
   */
  turnedAway: number;
  letIn: number;
  silentAway: number;
  bySong: number;
  /** Individuals learned, and how often one was in sight and acted on: kept near (fed), kept away from (bit). */
  learnedFed: number;
  learnedBit: number;
  fedSeen: number;
  bitSeen: number;
  /** A known biter that wore the watcher's colour (memory beat colour); a feeder of another colour taken in (a friend across lineages). */
  bitUnmasked: number;
  fedFriend: number;
  /** Food given back to one that once fed the giver, though it was not kin by colour. */
  repaid: number;
  /** Words spoken: by the rules at once, by a language model, by the rules after waiting for one; and what each told of. */
  spoken: number;
  rulesWords: number;
  modelWords: number;
  waited: number;
  told_of: Record<SpeechKind, number>;
}

export interface VoiceMemory {
  /** Who each being knows, newest last. */
  known: Map<number, Known[]>;
  /** When each speaker last spoke, and when the world last heard words. */
  spoke: Map<number, number>;
  lastNews: number;
  /** When a speech last waited for a language model. */
  lastAsked: number;
  /** Where each speaker was last tick: 0 in the water, 1 on land, 2 in the air (for telling of a crossing). */
  where: Map<number, number>;
  /** Songs sung this dusk, by lineage (hue bucket), for the chorus news and milestones. */
  chorus: Map<number, number>;
  tally: VoiceTally;
}

const emptyTally = (): VoiceTally => ({
  sung: 0, calls: { work: 0, mate: 0, place: 0 }, answers: { food: 0, song: 0, work: 0, mate: 0 }, told: 0,
  turnedAway: 0, letIn: 0, silentAway: 0, bySong: 0,
  learnedFed: 0, learnedBit: 0, fedSeen: 0, bitSeen: 0, bitUnmasked: 0, fedFriend: 0, repaid: 0,
  spoken: 0, rulesWords: 0, modelWords: 0, waited: 0,
  told_of: { find: 0, death: 0, stranger: 0, built: 0, crossing: 0, fed: 0, chorus: 0 },
});

export const voicesOf = (world: World): VoiceMemory => (world.voices ??= {
  known: new Map(), spoke: new Map(), lastNews: -Infinity, lastAsked: -Infinity, where: new Map(), chorus: new Map(), tally: emptyTally(),
});

/** How many individuals this being can keep in mind: one without a lobe, more with one. */
export const knownSlots = (g: Genome) => Math.min(voiceRules.known, mindOf(g).slots);

/** Commit an individual to a being's memory: a newer meeting replaces an older one; past what it can hold, the oldest goes. Returns true if it is new. */
export function rememberOne(list: Known[], slots: number, k: Known): boolean {
  const i = list.findIndex((x) => x.id === k.id);
  if (i >= 0) { list.splice(i, 1); list.push(k); return false; }
  if (slots <= 0) return false;
  list.push(k);
  while (list.length > slots) list.shift();
  return true;
}

// ------------------------------------------------------------ speeches

export interface SpeechEvent {
  kind: SpeechKind;
  /** The rules' own words for it, first person. */
  words: string;
  /** What happened, plainly, for a language model to put in words. */
  facts: Record<string, string | number>;
}

/** A speaker's words, while they wait for a language model and a little after. */
export interface Speech {
  beingId: number;
  hue: number;
  asked: number;
  generation: number;
  event: SpeechEvent;
  /** The words that stand: '' while it waits. */
  said: string;
  /** 'rules', or the model's name. */
  mind: string;
  answered: number;
}

/** At most this many speeches wait at once, and a new one waits at most once in `SPEECH_ASK_EVERY` ticks (a minute: the worker's own gap). */
export const MAX_OPEN_SPEECHES = 1;
export const SPEECH_ASK_EVERY = 600;
/** Answered speeches are kept this long, and only so many. */
export const SPEECH_KEEP = 600;
export const MAX_SPEECHES = 12;

/** The chronicle's line for a being's words. */
export const sayLine = (id: number, generation: number, words: string) => `#${id} (generation ${generation}) said: “${words}”`;

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;
type Once = (key: string) => boolean;
type Bodies = Map<number, { genome: Genome; pheno: Phenotype }>;

const pickOf = (seed: number, xs: string[]) => xs[Math.abs(Math.floor(seed)) % xs.length];

/** The rules' words for what a speaker saw: first person, plain, about what really happened. */
export function wordsFor(kind: SpeechKind, f: Record<string, string | number>, seed: number): string {
  switch (kind) {
    case 'find':
      return f.land
        ? pickOf(seed, [`Rain has fallen on the low ground in ${f.where}, and the ground is fruiting. I fed there.`, `There is food on dry land in ${f.where}, where the rain came down. I have eaten.`])
        : pickOf(seed, [`I found a bloom in ${f.where} and fed there.`, `The water has turned green in ${f.where}. There is food there; I have eaten.`]);
    case 'death':
      return f.mimic
        ? pickOf(seed, [`#${f.hunter} wore our colour, and it ate #${f.victim} in front of me. Colour is not enough.`, `One that looked like us ate #${f.victim}. I will know #${f.hunter} again.`])
        : pickOf(seed, [`I saw #${f.victim} eaten by #${f.hunter}, a stranger, in ${f.where}. I will know it again.`, `#${f.hunter} took #${f.victim}, one of mine, in ${f.where}. I keep away from it now.`]);
    case 'stranger':
      return pickOf(seed, [`A stranger came among us wearing our colour, but its song was wrong. I kept away from #${f.other}.`, `#${f.other} looks like one of us but does not sing like us.`]);
    case 'built':
      return pickOf(seed, [`We finished it: ${f.what} in ${f.where}, ${f.pieces} pieces.`, `What my kin were raising in ${f.where} is done: ${f.what}.`]);
    case 'crossing':
      return f.to === 'land' ? pickOf(seed, ['I came up out of the sea onto dry land. It is hard to move here, and the light is strong.', 'I have left the water. The ground is under me now.'])
        : f.to === 'air' ? 'I have risen out of the water into the air. The wind carries me.'
        : pickOf(seed, ['I went back down into the sea.', 'I am back in the water, where it is easier to move.']);
    case 'fed':
      return f.stranger
        ? `#${f.giver}, who is not of my kin, brought me food when I was hungry. I will remember it.`
        : pickOf(seed, [`#${f.giver} brought me food when I was hungry.`, `I was hungry, and #${f.giver} fed me.`]);
    case 'chorus':
      return pickOf(seed, [`At dusk I sang with ${f.n} of my kin in ${f.where}.`, `The light went, and ${f.n} of us sang together in ${f.where}.`]);
  }
}

// ------------------------------------------------------------ the tick

/** A being that saw one of its kin eaten this close remembers who did it. */
export const WITNESS = 8;
/** Songs of one lineage in one dusk that make a chorus worth telling of. */
const CHORUS = 6;

/**
 * Voices' part of one tick. Made once a tick after the organs' (it rides on their calls), then asked
 * by each being in turn: how it tells kin from strangers, what it sings and calls, what it heard and
 * whom it met; and by the world when a speaker sees something worth telling.
 */
interface Turn { b: Being; lin: Lineage; ph: Phenotype; song: Song; judges: boolean; speaker: boolean }

export class VoiceTick {
  readonly mem: VoiceMemory;
  private readonly on: boolean;
  // the being whose turn it is
  private me?: Turn;
  private turn?: Turn;
  private knows?: Known[];
  /** What the last `judge` found: whether the listener knows that one, and how. */
  lastKnown?: KnownKind;

  constructor(
    private world: World, private bodies: Bodies, private tick: number, private organ: OrganTick,
    private say: Say, private once: Once, private changed: (id: number) => void,
  ) {
    this.mem = voicesOf(world);
    this.on = voiceRules.on > 0;
    organ.onArrive = (b, a) => this.arrived(b, a);
    organ.onGive = (giver, receiver, repaid) => this.gave(giver, receiver, repaid);
    // the chorus counts start again each dusk
    if (this.mem.chorus.size && duskAt(tick) <= 0) this.mem.chorus.clear();
  }

  /** A being's turn begins: whom it knows, and whether it judges by song. */
  begin(b: Being, lin: Lineage, ph: Phenotype) {
    if (!this.on) { this.me = undefined; this.knows = undefined; return; }
    // (one record, filled in again for each being: this runs for every being every tick)
    const me = (this.me = this.turn ??= { b, lin, ph, song: songOf(lin.genome), judges: false, speaker: false });
    me.b = b; me.lin = lin; me.ph = ph; me.song = songOf(lin.genome);
    me.judges = judgesBySong(lin.genome, ph);
    me.speaker = isSpeaker(ph, b.age, lin.genome.lifespan);
    const list = this.mem.known.size ? this.mem.known.get(b.id) : undefined;
    if (list) {
      // what is long past is forgotten
      const cut = this.tick - voiceRules.knownTicks;
      while (list.length && list[0].tick < cut) list.shift();
      if (!list.length) this.mem.known.delete(b.id);
    }
    this.knows = list?.length ? list : undefined;
  }

  /** Is this one kin to the being whose turn it is? By colour, by song as far as it trusts songs, and by what it knows of it. */
  judge(oid: number, og: Genome, op: Phenotype, hueGap: number): boolean {
    this.lastKnown = undefined;
    const colour = hueGap < KIN_DISTANCE, me = this.me;
    if (!me) return colour;
    const t = this.mem.tally;
    if (this.knows) {
      for (const k of this.knows) {
        if (k.id !== oid) continue;
        this.lastKnown = k.kind;
        if (k.kind === 'bit') {
          t.bitSeen++;
          if (colour) {
            t.bitUnmasked++;
            if (this.once('first-unmasked')) this.say('organ', `#${me.b.id} (generation ${me.lin.generation}) saw #${oid}, which wears its colour, and kept away: it had seen #${oid} eat one of its kin. A face remembered beats a colour.`, me.b.id);
          }
          return false;
        }
        t.fedSeen++;
        if (!colour) {
          t.fedFriend++;
          if (this.once('first-friend')) this.say('organ', `#${me.b.id} (generation ${me.lin.generation}) keeps close to #${oid}, which is not of its colour: #${oid} once fed it. The first friend across lineages.`, me.b.id);
        }
        return true;
      }
    }
    const hears = audible(me.ph, op);
    if (!me.judges) {
      // it does not listen for songs: colour decides, and a stranger singing wrong in its colour walks in
      if (colour && hears && songDistance(me.song.phrase, songOf(og).phrase) >= voiceRules.songKin) t.letIn++;
      return colour;
    }
    // (eyes alone that see no flashes go by colour: only an ear can tell that another is silent)
    if (!hears && !hearsSilence(me.ph)) return colour;
    const gap = hears ? songDistance(me.song.phrase, songOf(og).phrase) : undefined;
    const kin = kinship(hueGap, me.song.trust, gap) > 0.5;
    if (colour && !kin) {
      if (gap === undefined) t.silentAway++;
      else {
        t.turnedAway++;
        if (this.once('first-turned-away')) {
          this.say('organ', `#${me.b.id} (generation ${me.lin.generation}) turned away #${oid}: it wore the same colour, but it sang a stranger's song. Passwords have become names.`, me.b.id);
        }
        if (me.speaker) this.tell(me.b, me.lin, me.ph, 'stranger', { other: oid, where: compass(me.b.x, me.b.z) });
      }
    } else if (colour && gap !== undefined && gap >= voiceRules.songKin) t.letIn++;
    else if (!colour && kin) t.bySong++;
    return kin;
  }

  /** What only voices add to a percept: whether it is looking for a mate (it calls for one, and a kin's song draws it harder). */
  sense(b: Being, p: Percept) {
    if (this.on && this.world.mates?.seeking.get(b.id)?.seek) p.self.seeking = true;
  }

  /** What it heard this tick that it keeps: a place its kin named. */
  listen(b: Being, g: Genome) {
    if (!this.on || !voiceRules.place) return;
    const heard = this.organ.lastHeard;
    if (!heard) return;
    for (const { call, kin } of heard) {
      if (call.kind !== 'place' || !kin || !call.place) continue;
      const slots = mindOf(g).slots, mind = this.world.minds?.get(b.id);
      if (slots <= 1 || !mind) return; // a place is kept only by a being with room in mind for more than its home
      const pl = call.place;
      if (remember(mind.places, slots, { kind: 'plenty', x: pl.x, y: pl.y, z: pl.z, strength: pl.strength * 0.5, tick: this.tick })) {
        this.mem.tally.told++;
        this.changed(b.id);
        if (this.once('first-place-told')) this.say('organ', `#${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}) heard #${call.caller} name a place of plenty ${compass(pl.x, pl.z)}, and remembered it as if it had fed there itself. A place has a name.`, b.id);
      }
      return;
    }
  }

  /** At dusk, on its rhythm's beats, a being with a voice or a lantern sings its phrase. */
  sing(b: Being, g: Genome, ph: Phenotype) {
    if (!this.on || !voiceRules.chorus) return;
    const song = songOf(g);
    if (!canSing(ph, b.energy) || !singsAt(b.id, b.x, b.z, song, this.tick)) return;
    b.energy -= voiceRules.chorusCost * (0.5 + ph.voice + ph.lantern);
    // a voice carries as its calls do; a lantern's flashes are seen as far as a lantern is
    const range = ph.voice > 0 ? callRangeOf(ph.voice) : organRules.beaconMax * 0.7;
    this.organ.mem.calls.push({
      kind: 'song', strength: Math.max(ph.voice, ph.lantern), hue: g.hue, phrase: song.phrase, x: b.x, y: b.y, z: b.z, range,
      caller: b.id, made: this.tick, until: this.tick + voiceRules.songTicks, seen: ph.voice > 0 ? undefined : true,
    });
    const t = this.mem.tally;
    t.sung++;
    const lineage = Math.floor(g.hue / KIN_DISTANCE), n = (this.mem.chorus.get(lineage) ?? 0) + 1;
    this.mem.chorus.set(lineage, n);
    const lin = this.world.lineage.get(b.id)!;
    if (this.once('first-song')) this.say('organ', `At dusk #${b.id} (generation ${lin.generation}) ${ph.voice > 0 ? 'sang' : 'flashed'} its lineage's phrase on the beat: the first song.`, b.id);
    if (n === CHORUS * 2 && this.once('first-chorus')) {
      this.say('organ', `A dusk chorus: ${n} songs of one lineage in ${compass(b.x, b.z)}, the beat running across the water from one singer to the next.`, b.id);
    }
    if (n >= CHORUS && this.me?.speaker && this.me.b === b) this.tell(b, lin, ph, 'chorus', { n: n - 1, where: compass(b.x, b.z) });
  }

  /**
   * The newer calls, for a being with a voice: for a mate while it looks for one, to its kin's builders while it works on
   * their structure, and (with a lobe) the name of a place of plenty it remembers. Each costs what a call of plenty does.
   */
  call(b: Being, g: Genome, ph: Phenotype, p: Percept, working: boolean) {
    if (!this.on || !organRules.voice || !(ph.voice > 0)) return;
    const beat = this.tick + b.id;
    let kind: Cry['kind'] | undefined, place: Cry['place'];
    if (voiceRules.mate && beat % 30 === 15 && p.self.seeking) kind = 'mate';
    else if (voiceRules.work && beat % 30 === 5 && working) kind = 'work';
    else if (voiceRules.place && beat % 100 === 50 && b.energy > 0.5 * ph.capacity) {
      place = this.placeToName(b, g);
      if (place) kind = 'place';
    }
    if (!kind) return;
    b.energy -= organRules.callCost * (0.5 + ph.voice);
    this.organ.mem.calls.push({
      kind, strength: ph.voice, hue: g.hue, phrase: songOf(g).phrase, x: b.x, y: b.y, z: b.z, range: callRangeOf(ph.voice),
      caller: b.id, made: this.tick, until: this.tick + organRules.callTicks, place,
    });
    this.mem.tally.calls[kind as 'work' | 'mate' | 'place']++;
    const who = `#${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0})`;
    if (kind === 'work' && this.once('first-work-call')) this.say('organ', `${who} called out from its kin's unfinished structure: the first call to work.`, b.id);
    if (kind === 'mate' && this.once('first-mate-call')) this.say('organ', `${who}, ready to have young, called for a mate.`, b.id);
    if (kind === 'place' && this.once('first-place-call')) this.say('organ', `${who} called out the way to a place of plenty ${compass(place!.x, place!.z)}, far from where it was.`, b.id);
  }

  /** The most vivid place of plenty this being remembers that is well away from here, if its mind holds one worth naming. */
  private placeToName(b: Being, g: Genome): Cry['place'] {
    if (mindOf(g).slots <= 1) return undefined;
    const mind = this.world.minds?.get(b.id);
    if (!mind) return undefined;
    let best: Cry['place'], bestV = 0.4;
    for (const pl of mind.places) {
      if (pl.kind !== 'plenty' || Math.hypot(pl.x - b.x, pl.z - b.z) < SAME_PLACE * 2) continue;
      const v = vividness(pl, this.tick);
      if (v > bestV) { bestV = v; best = { x: pl.x, y: pl.y, z: pl.z, strength: v }; }
    }
    return best;
  }

  /** A being came to a call it heard from some way off (see organs.ts). Coming to a call of plenty, it knows the caller fed it. */
  private arrived(b: Being, a: { kind: Cry['kind']; caller: number }) {
    if (a.kind === 'food' || a.kind === 'song' || a.kind === 'work' || a.kind === 'mate') this.mem.tally.answers[a.kind]++;
    if (a.kind === 'food' && this.on) this.learn(b.id, a.caller, 'fed');
    if (a.kind === 'song' && this.once('first-song-answered')) {
      this.say('organ', `#${b.id} (generation ${this.world.lineage.get(b.id)?.generation ?? 0}) heard its kin's song at dusk and came to it.`, b.id);
    }
  }

  /** A gift (see organs.ts): the one fed remembers who fed it, and a speaker says so. */
  private gave(giver: Being, receiver: Being, repaid: boolean) {
    if (!this.on) return;
    if (repaid) {
      this.mem.tally.repaid++;
      if (this.once('first-repaid')) this.say('organ', `#${giver.id} fed #${receiver.id}, which is not of its colour, because #${receiver.id} once fed it. The first debt repaid.`, giver.id);
    }
    this.learn(receiver.id, giver.id, 'fed');
    const lin = this.world.lineage.get(receiver.id), body = this.bodies.get(receiver.id);
    if (lin && body) {
      const gl = this.world.lineage.get(giver.id);
      const stranger = !gl || hueDistance(gl.genome.hue, lin.genome.hue) >= KIN_DISTANCE;
      this.tell(receiver, lin, body.pheno, 'fed', { giver: giver.id, stranger: stranger ? 1 : 0 });
    }
  }

  /** One being comes to know another. */
  learn(id: number, other: number, kind: KnownKind) {
    if (!this.on || id === other) return;
    const lin = this.world.lineage.get(id);
    if (!lin) return;
    let list = this.mem.known.get(id);
    if (!list) this.mem.known.set(id, (list = []));
    if (rememberOne(list, knownSlots(lin.genome), { id: other, kind, tick: this.tick })) {
      if (kind === 'fed') this.mem.tally.learnedFed++;
      else this.mem.tally.learnedBit++;
    }
    if (!list.length) this.mem.known.delete(id);
  }

  /**
   * A hunter ate one of its prey's kin: whoever of the prey's colour saw it, close by, will know the hunter again.
   * `near` lists the beings about a place (as they stood at the start of the tick).
   */
  bitten(hunter: Being, prey: Being, preyHue: number, near: (x: number, z: number, r: number) => Iterable<Being>) {
    if (!this.on) return;
    const hl = this.world.lineage.get(hunter.id);
    const mimic = !!hl && hueDistance(hl.genome.hue, preyHue) < KIN_DISTANCE;
    for (const o of near(prey.x, prey.z, WITNESS)) {
      if (o.id === hunter.id || o.id === prey.id || !this.world.beings.has(o.id)) continue;
      if (Math.hypot(o.x - prey.x, o.y - prey.y, o.z - prey.z) > WITNESS) continue;
      const ol = this.world.lineage.get(o.id), body = this.bodies.get(o.id);
      if (!ol || !body || hueDistance(ol.genome.hue, preyHue) >= KIN_DISTANCE) continue;
      this.learn(o.id, hunter.id, 'bit');
      this.tell(o, ol, body.pheno, 'death', { victim: prey.id, hunter: hunter.id, mimic: mimic ? 1 : 0, where: compass(prey.x, prey.z) });
    }
  }

  /** A speaker that ate in a bloom (or a shower ashore) tells of the find. */
  found(b: Being, lin: Lineage, ph: Phenotype, ashore: boolean, blooms: readonly Bloom[]) {
    if (!this.on || !this.me?.speaker || this.me.b !== b) return;
    if (bloomAt(b.x, b.z, blooms as Bloom[], ashore) > 0) this.tell(b, lin, ph, 'find', { where: compass(b.x, b.z), land: ashore ? 1 : 0 });
  }

  /** A speaker that has gone from the water onto land, back, or up into the air, tells of the crossing. */
  crossed(b: Being, lin: Lineage, ph: Phenotype, ashore: boolean, high: boolean) {
    if (!this.on || !this.me?.speaker || this.me.b !== b) return;
    const now = high ? 2 : ashore ? 1 : 0, was = this.mem.where.get(b.id);
    this.mem.where.set(b.id, now);
    if (was !== undefined && was !== now) this.tell(b, lin, ph, 'crossing', { to: now === 2 ? 'air' : now === 1 ? 'land' : 'sea' });
  }

  /** A structure was finished: the speakers of its people close by tell of it. */
  built(site: Site, near: (x: number, z: number, r: number) => Iterable<Being>) {
    if (!this.on || !voiceRules.speakers) return;
    for (const o of near(site.x, site.z, 30)) {
      const lin = this.world.lineage.get(o.id), body = this.bodies.get(o.id);
      if (!lin || !body || !this.world.beings.has(o.id) || hueDistance(lin.genome.hue, site.hue) >= KIN_DISTANCE) continue;
      this.tell(o, lin, body.pheno, 'built', { what: describeRecipe(site.recipe), where: compass(site.x, site.z), pieces: site.pieceIds.length });
    }
  }

  /**
   * A speaker says what it saw, if it has not spoken lately and the world has not just heard words.
   * Its own words go to the chronicle at once, or wait a few seconds for a language model to put them better.
   */
  tell(b: Being, lin: Lineage, ph: Phenotype, kind: SpeechKind, facts: Record<string, string | number>): boolean {
    if (!this.on || !isSpeaker(ph, b.age, lin.genome.lifespan)) return false;
    const mem = this.mem, tick = this.tick;
    if (tick - (mem.spoke.get(b.id) ?? -Infinity) < voiceRules.speakEvery || tick - mem.lastNews < voiceRules.newsGap) return false;
    const words = wordsFor(kind, facts, tick + b.id);
    mem.spoke.set(b.id, tick);
    mem.lastNews = tick;
    mem.tally.spoken++;
    mem.tally.told_of[kind]++;
    if (this.once('first-words')) {
      this.say('organ', `For the first time a being's words were written down: #${b.id} (generation ${lin.generation}), with a voice and ${ph.lobe >= voiceRules.speakerLobe ? 'a lobe' : 'the years of an elder'}, told of what it saw.`, b.id);
    }
    const speeches = (this.world.speeches ??= new Map());
    let open = 0;
    for (const s of speeches.values()) if (!s.answered) open++;
    if (voiceRules.listen && !speeches.has(b.id) && open < MAX_OPEN_SPEECHES && tick - mem.lastAsked >= SPEECH_ASK_EVERY) {
      mem.lastAsked = tick;
      speeches.set(b.id, { beingId: b.id, hue: lin.genome.hue, asked: tick, generation: lin.generation, event: { kind, words, facts }, said: '', mind: '', answered: 0 });
      (this.world.speechesChanged ??= []).push(b.id);
      return true;
    }
    mem.tally.rulesWords++;
    this.say('voice', sayLine(b.id, lin.generation, words), b.id);
    return true;
  }

  /** A being died: what was kept of it goes. */
  release(id: number) {
    this.mem.known.delete(id);
    this.mem.spoke.delete(id);
    this.mem.where.delete(id);
  }
}

/** Close the speeches no language model answered in time (the rules' words go in), and clear away old ones. Returns the beings whose speech row changed or went. */
export function stepSpeeches(world: World, say: Say): { changed: number[]; removed: number[] } {
  const changed = world.speechesChanged ?? [], removed: number[] = [];
  world.speechesChanged = [];
  const speeches = world.speeches;
  if (!speeches?.size) return { changed, removed };
  const tick = world.meta.tick;
  for (const s of speeches.values()) {
    if (!s.answered && tick - s.asked > voiceRules.speechWait) {
      s.said = s.event.words; s.mind = 'rules'; s.answered = tick;
      changed.push(s.beingId);
      voicesOf(world).tally.waited++;
      say('voice', sayLine(s.beingId, s.generation, s.said), s.beingId);
    } else if (s.answered && tick - s.answered > SPEECH_KEEP) {
      speeches.delete(s.beingId);
      removed.push(s.beingId);
    }
  }
  if (speeches.size > MAX_SPEECHES) {
    const done = [...speeches.values()].filter((s) => s.answered).sort((a, c) => a.answered - c.answered);
    for (const s of done.slice(0, speeches.size - MAX_SPEECHES)) {
      speeches.delete(s.beingId);
      removed.push(s.beingId);
    }
  }
  return { changed, removed: removed.filter((id) => !speeches.has(id)) };
}

/** What a language model may send back for a speech. Anything else in it is ignored. */
export interface Utterance { words?: unknown; mind?: unknown }

/** Words a model sent, made safe: one line, no quotation marks of its own, at most 240 characters. */
export function cleanWords(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, ' ').replace(/[“”"]/g, '').trim().slice(0, 240);
}

/**
 * A language model put a speaker's words better. Taken while the speech waits (the speaker may have
 * died since: its words still go in, as last words). Returns true if they were taken.
 */
export function acceptSpeech(world: World, s: Speech, reply: Utterance, say: Say): boolean {
  if (s.answered) return false;
  const words = cleanWords(reply.words);
  if (words.length < 3) return false;
  s.said = words;
  s.mind = String(reply.mind ?? 'a language model').slice(0, 40);
  s.answered = Math.max(1, world.meta.tick);
  voicesOf(world).tally.modelWords++;
  say('voice', sayLine(s.beingId, s.generation, words), s.beingId);
  return true;
}
