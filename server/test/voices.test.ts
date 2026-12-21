/**
 * Voices and news: songs that tell kin from strangers, the dusk chorus, the newer calls,
 * who knows whom, and the few that speak. One small scene for each rule, and the dials.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  acceptSpeech, beatOf, callKin, chorusPhase, cleanWords, createWorld, crossover, decodeGenome, duskAt, encodeGenome, isKin, isSpeaker, kinship, knownSlots, lastSang,
  mindFor, mulberry32, mutate, OrganTick, organRules, phenotypeAt, primordialGenome, reflexDecider, rememberOne, resetOrganRules, resetVoiceRules, sanitize, sayLine,
  setClimate, setVoiceRules, singsAt, songDistance, songOf, step, stepSpeeches, VoiceTick, voicesOf, voiceRules, wordsFor, WAVE_SPEED,
  type BodyNode, type Genome, type Known, type Percept, type Pulls, type Role, type Song, type World,
} from '../src/sim/index';

afterEach(() => { resetVoiceRules(); resetOrganRules(); });

const quiet = () => {};
const never = () => false;

const part = (role: Role, size = 0.5, dir: [number, number, number] = [0, 1, 0], shape: 'sphere' | 'capsule' | 'disc' = 'sphere'): BodyNode =>
  ({ op: 'part', shape, role, size, dir });
const EAR = part('ear', 0.5, [1, 0.2, 0], 'disc');
const VOICE = part('voice', 0.5);
const MOUTH = part('mouth', 1, [0, 0, 1]);

/** A first cell with these parts on its core, this colour, this song and these urges, long-lived and settled. */
function body(kids: BodyNode[], hue = 0.3, song: Partial<Song> = {}, behaviour: Partial<Genome['behaviour']> = {}, size = 0.9): Genome {
  const g = primordialGenome(mulberry32(9));
  g.hue = hue;
  g.body = { op: 'part', shape: 'sphere', role: 'core', size, dir: [0, 0, 0], kids };
  Object.assign(g.behaviour, { adhesion: 0, wander: 0, climb: 0, ashore: 0, roam: 0, mate: 0, splitAt: 0.95 }, behaviour);
  g.song = { phrase: [0.2, 0.8, 0.2, 0.8], tempo: 0.5, trust: 0, chorus: 0, ...song };
  g.lifespan = 6000;
  return sanitize(g);
}
const STRANGE: Song['phrase'] = [0.8, 0.2, 0.9, 0.1];

function empty(): { world: World; rng: () => number } {
  setClimate({ foodRate: 0, bloomFood: 0 });
  const rng = mulberry32(3);
  return { world: createWorld(rng, 0, 0), rng };
}
function put(world: World, g: Genome, x: number, y: number, z: number, energy?: number, age = 500): number {
  const id = world.meta.nextId++;
  world.beings.set(id, { id, x, y, z, vx: 0, vy: 0, vz: 0, energy: energy ?? phenotypeAt(g, age).capacity * 0.8, age });
  world.lineage.set(id, { beingId: id, parentId: 0, generation: 1, born: 0, genome: g });
  return id;
}
/** The organs' and the voices' views of the world this tick, as `step()` makes them. */
function ticks(world: World, said: string[] = []) {
  const bodies = new Map([...world.beings.values()].map((b) => {
    const genome = world.lineage.get(b.id)!.genome;
    return [b.id, { genome, pheno: phenotypeAt(genome, b.age) }] as const;
  }));
  const organ = new OrganTick(world, bodies, world.meta.tick, quiet, never);
  const voice = new VoiceTick(world, bodies, world.meta.tick, organ, (_k, t) => said.push(t), () => true, quiet);
  return { organ, voice, bodies };
}
/** What `listener` makes of `other` this tick: kin or not, and whether it knows it. */
function judge(world: World, listener: number, other: number) {
  const { voice, bodies } = ticks(world);
  const b = world.beings.get(listener)!, lin = world.lineage.get(listener)!;
  voice.begin(b, lin, bodies.get(listener)!.pheno);
  const o = bodies.get(other)!;
  const gap = Math.min(Math.abs(lin.genome.hue - o.genome.hue), 1 - Math.abs(lin.genome.hue - o.genome.hue));
  return { kin: voice.judge(other, o.genome, o.pheno, gap), known: voice.lastKnown };
}
function percept(id: number, patch: Partial<Percept> = {}, self: Partial<Percept['self']> = {}): Percept {
  return { tick: 1, self: { id, energy: 30, capacity: 40, age: 500, lifespan: 6000, depth: 0.5, light: 1, ground: 3, sheltered: false, land: false, uphill: [0, 0, 0], ...self }, food: [], beings: [], pieces: [], ...patch };
}
/** The first tick of the evening at which it is fully dusk. */
function duskTick(): number {
  for (let t = 600; t < 1200; t++) if (duskAt(t) >= 1) return t;
  throw new Error('no dusk');
}

describe('the song in the genome', () => {
  it('old genomes read forward: a phrase from the hue (kin share one), no trust in it, a quiet chorus', () => {
    const old = JSON.parse(encodeGenome(primordialGenome(mulberry32(4))));
    delete old.song;
    old.hue = 0.42;
    const a = decodeGenome(JSON.stringify(old)), b = decodeGenome(JSON.stringify({ ...old, hue: 0.42 }));
    expect(a.song!.trust).toBe(0);
    expect(a.song!.chorus).toBeCloseTo(0.1);
    expect(a.song!.phrase).toEqual(b.song!.phrase);
    expect(decodeGenome(JSON.stringify({ ...old, hue: 0.7 })).song!.phrase).not.toEqual(a.song!.phrase);
    // and a clean genome survives saving unchanged
    expect(decodeGenome(encodeGenome(a))).toEqual(a);
  });

  it('drifts slowly, so kin keep one song for many generations; and comes whole from one parent', () => {
    const rng = mulberry32(5);
    let g = primordialGenome(rng);
    const first = songOf(g).phrase;
    for (let i = 0; i < 10; i++) g = mutate(g, rng);
    expect(songDistance(first, songOf(g).phrase)).toBeLessThan(voiceRules.songKin);
    for (const x of songOf(g).phrase) expect(x >= 0 && x <= 1).toBe(true);
    const a = body([], 0.3, { phrase: [0.1, 0.1, 0.1, 0.1], trust: 0.9 }), b = body([], 0.3, { phrase: [0.9, 0.9, 0.9, 0.9], trust: 0.1 });
    for (let i = 0; i < 20; i++) {
      const s = songOf(crossover(a, b, rng));
      expect([JSON.stringify(songOf(a)), JSON.stringify(songOf(b))]).toContain(JSON.stringify(s));
    }
  });
});

describe('telling kin by song', () => {
  it('at no trust it is the colour rule exactly; trust weighs the song in, and silence a little against', () => {
    for (const gap of [0, 0.02, 0.049, 0.051, 0.2]) expect(kinship(gap, 0) > 0.5).toBe(gap < 0.05);
    // same colour, a stranger's song: let in by the trusting little, turned away by the trusting much
    expect(kinship(0, 0.3, 0.5)).toBeGreaterThan(0.5);
    expect(kinship(0, 0.7, 0.5)).toBeLessThan(0.5);
    // another colour, kin's song: known by those that trust songs
    expect(kinship(0.3, 0.7, 0)).toBeGreaterThan(0.5);
    expect(kinship(0.3, 0.3, 0)).toBeLessThan(0.5);
    // same colour and silent: still kin to all but the most trusting
    expect(kinship(0, 0.7)).toBeGreaterThan(0.5);
    expect(kinship(0, 0.9)).toBeLessThan(0.5);
  });

  it('a listener with ears turns away a stranger in its colour that sings wrong, and lets in kin of another colour that sing right', () => {
    const { world } = empty();
    const me = put(world, body([EAR], 0.3, { trust: 0.8 }), 0, 8, 0);
    const mimic = put(world, body([VOICE], 0.31, { phrase: STRANGE }), 3, 8, 0);
    const cousin = put(world, body([VOICE], 0.5), -3, 8, 0);
    expect(judge(world, me, mimic).kin).toBe(false);
    expect(judge(world, me, cousin).kin).toBe(true);
    expect(voicesOf(world).tally.turnedAway).toBeGreaterThan(0);
    expect(voicesOf(world).tally.bySong).toBeGreaterThan(0);
    // one that does not trust songs goes by colour, and the mimic walks in
    world.lineage.get(me)!.genome.song!.trust = 0;
    expect(judge(world, me, mimic).kin).toBe(true);
    expect(judge(world, me, cousin).kin).toBe(false);
    expect(voicesOf(world).tally.letIn).toBeGreaterThan(0);
    // and with the dial off, colour alone
    world.lineage.get(me)!.genome.song!.trust = 0.8;
    setVoiceRules({ songs: 0 });
    expect(judge(world, me, mimic).kin).toBe(true);
  });

  it('a listener that cannot hear goes by colour, whatever it trusts; a lantern is seen to sing', () => {
    const { world } = empty();
    const deaf = put(world, body([part('store', 0.4)], 0.3, { trust: 1 }), 0, 8, 0);
    const mimic = put(world, body([VOICE], 0.31, { phrase: STRANGE }), 3, 8, 0);
    expect(judge(world, deaf, mimic).kin).toBe(true);
    const eyes = put(world, body([part('eye', 0.5, [0.5, 0.3, 0.8])], 0.3, { trust: 0.8 }), 0, 8, 2);
    const lamp = put(world, body([part('lantern', 0.4)], 0.31, { phrase: STRANGE }), 3, 8, 2);
    expect(judge(world, eyes, lamp).kin).toBe(false);
    const lg = world.lineage.get(eyes)!.genome, b = world.lineage.get(lamp)!.genome;
    expect(isKin(lg, phenotypeAt(lg, 500), b, phenotypeAt(b, 500))).toBe(false);
  });

  it('a call carries its caller’s song: one that trusts songs knows its kin’s call by it', () => {
    const g = body([EAR], 0.3, { trust: 0.8 });
    expect(callKin(g, 0, STRANGE)).toBe(false);
    expect(callKin(g, 0.3, songOf(g).phrase)).toBe(true);
    expect(callKin(g, 0, undefined)).toBe(true); // (a call from before songs: by colour)
  });

  it('a hunter that trusts songs eats a stranger in its own colour; one that goes by colour holds back', () => {
    const run = (trust: number) => {
      const { world, rng } = empty();
      const hunter = put(world, body([MOUTH, EAR], 0.3, { trust }, { hunt: 1 }, 1.1), 0, 8, 0);
      const prey = put(world, body([VOICE], 0.31, { phrase: STRANGE }, {}, 0.5), 1.2, 8, 0);
      for (let i = 0; i < 5; i++) step(world, rng);
      return { eaten: !world.beings.has(prey), hunter };
    };
    expect(run(0.9).eaten).toBe(true);
    expect(run(0).eaten).toBe(false);
  });
});

describe('the dusk chorus', () => {
  it('is sung only at dusk, on the beats of the rhythm, by a share of the beats set by the chorus gene', () => {
    const song: Song = { phrase: [0.25, 0.5, 0.5, 0.5], tempo: 0.5, trust: 0, chorus: 1 };
    const t = duskTick();
    let sung = 0, beats = 0;
    for (let k = t; k < t + 80; k++) if (singsAt(7, 0, 0, song, k)) sung++;
    beats = Math.floor(80 / beatOf(song));
    expect(sung).toBeGreaterThanOrEqual(beats);
    expect(sung).toBeLessThanOrEqual(beats + 1);
    // never at noon, nor at dawn
    for (let k = 0; k < 1200; k++) if (singsAt(7, 0, 0, song, k)) expect(duskAt(k)).toBeGreaterThan(0);
    expect(duskAt(300)).toBe(0);
    // a quiet singer sings fewer beats; none at all with the gene at 0 or the dial off
    let quiet = 0;
    for (let k = t; k < t + 600 && duskAt(k) > 0; k++) if (singsAt(7, 0, 0, { ...song, chorus: 0.3 }, k)) quiet++;
    expect(quiet).toBeLessThan(sung * 3);
    setVoiceRules({ chorus: 0 });
    expect(singsAt(7, 0, 0, song, t)).toBe(false);
  });

  it('the beat travels across the world the way the phrase points, so kin make bands', () => {
    const song: Song = { phrase: [0, 0.5, 0.5, 0.5], tempo: 0.5, trust: 0, chorus: 1 }; // heading east
    const t = duskTick();
    // a singer further east is behind by the time the beat takes to get there
    expect(chorusPhase(0, 0, song, t) - chorusPhase(WAVE_SPEED * 10, 0, song, t)).toBeCloseTo(10 / beatOf(song));
    // and across the beat (north-south) all sing together
    expect(chorusPhase(0, 0, song, t)).toBeCloseTo(chorusPhase(0, 30, song, t));
    // the client finds the same beats
    for (let k = t; k < t + 60; k++) {
      if (!singsAt(3, 5, 5, song, k)) continue;
      const since = lastSang(3, 5, 5, song, k + 0.2)!;
      expect(since * beatOf(song)).toBeGreaterThanOrEqual(0.2);
      expect(since * beatOf(song)).toBeLessThan(1.2);
    }
  });

  it('a being with a voice sings at dusk at a price; its kin are drawn to the song, the more when looking for a mate', () => {
    const { world, rng } = empty();
    const singer = put(world, body([VOICE], 0.3, { chorus: 1 }), 0, 8, 0);
    const listener = put(world, body([EAR], 0.31), 25, 8, 0);
    world.meta.tick = duskTick() - 1;
    let sung = 0, before = 0;
    for (let i = 0; i < 60 && !sung; i++) {
      before = world.beings.get(singer)!.energy;
      step(world, rng);
      sung = world.organs!.calls.filter((c) => c.kind === 'song').length;
    }
    expect(sung).toBe(1);
    const song = world.organs!.calls.find((c) => c.kind === 'song')!;
    expect(song.phrase).toEqual(songOf(world.lineage.get(singer)!.genome).phrase);
    expect(voicesOf(world).tally.sung).toBe(1);
    expect(world.beings.get(singer)!.energy).toBeLessThan(before);
    // the listener hears it as kin, and is drawn to it (by its flock gene, more if it is looking for a mate)
    const { organ } = ticks(world);
    const p = percept(listener, {}, { age: 5000 }); // (grown: the young are drawn to their kin's song anyway)
    const b = world.beings.get(listener)!, g = world.lineage.get(listener)!.genome;
    organ.sense(b, g, phenotypeAt(g, b.age), p, 10);
    expect(p.calls?.find((c) => c.kind === 'song')).toMatchObject({ kin: true });
    g.behaviour.flock = 0;
    const pulls: Pulls = {};
    reflexDecider.decide(p, g, mulberry32(1), pulls);
    expect(pulls['the chorus']).toBeUndefined();
    const seeking: Pulls = {};
    reflexDecider.decide({ ...p, self: { ...p.self, seeking: true } }, g, mulberry32(1), seeking);
    expect(seeking['the chorus']![0]).toBeLessThan(-0.5);
  });
});

describe('the newer calls', () => {
  it('a voiced builder at its kin’s structure calls to work; a fed kin builder with no work in sight comes', () => {
    const p = percept(1, { calls: [{ kind: 'work', offset: [20, 0, 0], dist: 20, kin: true }] });
    const g = body([], 0.3, {}, { build: 1 });
    const pulls: Pulls = {};
    reflexDecider.decide(p, g, mulberry32(1), pulls);
    expect(pulls['a call to work']![0]).toBeGreaterThan(0.3);
    const hungry: Pulls = {};
    reflexDecider.decide(percept(1, { calls: p.calls }, { energy: 5 }), g, mulberry32(1), hungry);
    expect(hungry['a call to work']).toBeUndefined();
  });

  it('a voiced being looking for a mate calls for one, and kin looking too are drawn', () => {
    const { world } = empty();
    const caller = put(world, body([VOICE], 0.3), 0, 8, 0);
    const b = world.beings.get(caller)!, g = world.lineage.get(caller)!.genome;
    const { voice } = ticks(world);
    voice.begin(b, world.lineage.get(caller)!, phenotypeAt(g, 500));
    let tries = 0;
    while (!world.organs!.calls.length && tries++ < 40) {
      world.meta.tick++;
      const t = ticks(world).voice;
      t.call(b, g, phenotypeAt(g, 500), percept(caller, {}, { seeking: true }), false);
    }
    expect(world.organs!.calls[0]).toMatchObject({ kind: 'mate', caller });
    expect(voice.mem.tally.calls.mate).toBe(1);
    const pulls: Pulls = {};
    reflexDecider.decide(percept(2, { calls: [{ kind: 'mate', offset: [-10, 0, 0], dist: 10, kin: true }] }, { seeking: true }), g, mulberry32(1), pulls);
    expect(pulls['a call for a mate']![0]).toBeLessThan(-1);
  });

  it('a voiced being with a lobe names a place of plenty it remembers (when the dial is on); kin with lobes that hear it remember it', () => {
    setVoiceRules({ place: 1 });
    const { world } = empty();
    const LOBE = part('lobe', 0.6);
    const caller = put(world, body([VOICE, LOBE], 0.3), 0, 8, 0);
    const listener = put(world, body([EAR, LOBE], 0.31), 10, 8, 0);
    const simple = put(world, body([EAR], 0.31), -10, 8, 0);
    const tick = world.meta.tick;
    mindFor(world, world.beings.get(caller)!).places.push({ kind: 'plenty', x: 80, y: 8, z: 0, strength: 0.9, tick });
    mindFor(world, world.beings.get(listener)!);
    mindFor(world, world.beings.get(simple)!);
    const cb = world.beings.get(caller)!, cg = world.lineage.get(caller)!.genome;
    for (let i = 0; i < 120 && !world.organs?.calls.length; i++) {
      world.meta.tick++;
      ticks(world).voice.call(cb, cg, phenotypeAt(cg, 500), percept(caller), false);
    }
    expect(world.organs!.calls[0]).toMatchObject({ kind: 'place', place: { x: 80, z: 0 } });
    for (const id of [listener, simple]) {
      const { organ, voice } = ticks(world);
      const b = world.beings.get(id)!, g = world.lineage.get(id)!.genome;
      organ.sense(b, g, phenotypeAt(g, 500), percept(id), 10);
      voice.listen(b, g);
    }
    expect(world.minds!.get(listener)!.places.some((p) => p.kind === 'plenty' && p.x === 80)).toBe(true);
    expect(world.minds!.get(simple)!.places.some((p) => p.kind === 'plenty')).toBe(false);
    expect(voicesOf(world).tally.told).toBe(1);
  });

  it('with voices off, no newer call is made', () => {
    setVoiceRules({ on: 0 });
    const { world } = empty();
    const caller = put(world, body([VOICE], 0.3), 0, 8, 0);
    const b = world.beings.get(caller)!, g = world.lineage.get(caller)!.genome;
    for (let i = 0; i < 40; i++) { world.meta.tick++; ticks(world).voice.call(b, g, phenotypeAt(g, 500), percept(caller, {}, { seeking: true }), false); }
    expect(world.organs?.calls.length ?? 0).toBe(0);
    expect(organRules.voice).toBe(1);
  });
});

describe('who knows whom', () => {
  it('holds one individual without a lobe, more with one; a newer meeting replaces an older', () => {
    expect(knownSlots(body([]))).toBe(1);
    expect(knownSlots(body([part('lobe', 0.6)]))).toBeGreaterThan(1);
    const list: Known[] = [];
    expect(rememberOne(list, 2, { id: 1, kind: 'fed', tick: 0 })).toBe(true);
    expect(rememberOne(list, 2, { id: 2, kind: 'bit', tick: 1 })).toBe(true);
    expect(rememberOne(list, 2, { id: 3, kind: 'bit', tick: 2 })).toBe(true);
    expect(list.map((k) => k.id)).toEqual([2, 3]);
    expect(rememberOne(list, 2, { id: 2, kind: 'fed', tick: 3 })).toBe(false);
    expect(list.map((k) => `${k.id}${k.kind}`)).toEqual(['3bit', '2fed']);
  });

  it('a being that sees a hunter eat its kin knows it again: never kin, kept away from, cried out at, whatever its colour', () => {
    const { world, rng } = empty();
    const hunter = put(world, body([MOUTH, EAR], 0.3, { trust: 0.9 }, { hunt: 1 }, 1.1), 0, 8, 0);
    const prey = put(world, body([VOICE], 0.31, { phrase: STRANGE }, {}, 0.5), 1.2, 8, 0);
    const witness = put(world, body([VOICE], 0.305, { phrase: STRANGE }, { flee: 1 }), 5, 8, 0);
    for (let i = 0; i < 5 && world.beings.has(prey); i++) step(world, rng);
    expect(world.beings.has(prey)).toBe(false);
    expect(voicesOf(world).known.get(witness)).toEqual([expect.objectContaining({ id: hunter, kind: 'bit' })]);
    const seen = judge(world, witness, hunter);
    expect(seen).toEqual({ kin: false, known: 'bit' });
    expect(voicesOf(world).tally.bitUnmasked).toBeGreaterThan(0);
    const g = world.lineage.get(witness)!.genome;
    const pulls: Pulls = {};
    reflexDecider.decide(percept(witness, { beings: [{ id: hunter, offset: [4, 0, 0], dist: 4, radius: 1, kin: false, canEatIt: false, canEatMe: false, known: 'bit' }] }), g, mulberry32(1), pulls);
    expect(pulls['one that ate its kin']![0]).toBeLessThan(-0.5);
  });

  it('one fed by another of a different colour takes it for kin, keeps near it, and feeds it back', () => {
    const { world, rng } = empty();
    const GRIP = part('grip', 0.5, [1, 0, 0], 'capsule');
    const giver = put(world, body([GRIP], 0.3), 0, 8, 0);
    const fed = put(world, body([GRIP], 0.7), 1.8, 8, 0, 5);
    world.organs = undefined;
    const { organ } = ticks(world);
    organ.mem.held.set(giver, 6);
    world.lineage.get(giver)!.genome.hue = 0.705; // (kin for this one gift, so it is given)
    step(world, rng);
    world.lineage.get(giver)!.genome.hue = 0.3;
    expect(voicesOf(world).known.get(fed)).toEqual([expect.objectContaining({ id: giver, kind: 'fed' })]);
    expect(judge(world, fed, giver)).toEqual({ kin: true, known: 'fed' });
    // now the one fed carries food, and the giver is hungry: it is fed back, though they are not of one colour
    world.organs!.held.set(fed, 6);
    world.beings.get(giver)!.energy = 3;
    world.beings.get(fed)!.energy = 30;
    const before = world.beings.get(giver)!.energy;
    for (let i = 0; i < 3 && world.organs!.held.has(fed); i++) step(world, rng);
    expect(world.organs!.held.has(fed)).toBe(false);
    expect(world.beings.get(giver)!.energy).toBeGreaterThan(before);
    expect(voicesOf(world).tally.repaid).toBe(1);
  });
});

describe('speakers and news', () => {
  const SPEAKER = [VOICE, part('lobe', 0.4)];

  it('a few speak: a voice (or a lantern) and a lobe, or a voice and the years of an elder; grown up', () => {
    const ph = (kids: BodyNode[], age = 500) => phenotypeAt(body(kids), age);
    expect(isSpeaker(ph(SPEAKER), 500, 6000)).toBe(true);
    expect(isSpeaker(ph([part('lantern', 0.4), part('lobe', 0.4)]), 500, 6000)).toBe(true);
    expect(isSpeaker(ph([VOICE]), 500, 6000)).toBe(false);
    expect(isSpeaker(ph([VOICE]), 4000, 6000)).toBe(true);
    expect(isSpeaker(ph([part('lobe', 0.4)]), 4000, 6000)).toBe(false);
    expect(isSpeaker(ph(SPEAKER, 0), 0, 6000)).toBe(false);
    setVoiceRules({ speakers: 0 });
    expect(isSpeaker(ph(SPEAKER), 500, 6000)).toBe(false);
  });

  it('speaks in its own first person of what really happened, now and then, into the chronicle', () => {
    setVoiceRules({ listen: 0 });
    const { world } = empty();
    const id = put(world, body(SPEAKER, 0.3), 0, 8, 0);
    const said: string[] = [];
    const { voice, bodies } = ticks(world, said);
    const b = world.beings.get(id)!, lin = world.lineage.get(id)!;
    expect(voice.tell(b, lin, bodies.get(id)!.pheno, 'stranger', { other: 77, where: 'the east' })).toBe(true);
    expect(said.at(-1)).toMatch(/^#\d+ \(generation 1\) said: “.*#77.*”$/);
    expect(said.at(-1)).toMatch(/\b(I|us|our)\b/);
    // it does not speak again so soon
    expect(voice.tell(b, lin, bodies.get(id)!.pheno, 'fed', { giver: 3, stranger: 0 })).toBe(false);
    // and one that is not a speaker never does
    const mute = put(world, body([EAR], 0.3), 4, 8, 0);
    world.meta.tick += 10000;
    const later = ticks(world, said);
    expect(later.voice.tell(world.beings.get(mute)!, world.lineage.get(mute)!, later.bodies.get(mute)!.pheno, 'find', { where: 'the east', land: 0 })).toBe(false);
    for (const k of ['find', 'death', 'stranger', 'built', 'crossing', 'fed', 'chorus'] as const) {
      expect(wordsFor(k, { where: 'the north', land: 1, victim: 4, hunter: 5, mimic: 1, other: 6, what: 'tower', pieces: 9, to: 'land', giver: 7, stranger: 1, n: 8 }, 3).length).toBeGreaterThan(10);
    }
  });

  it('a speech waits for a language model; its words are taken cleaned, or its own go in when none comes', () => {
    const { world } = empty();
    const id = put(world, body(SPEAKER, 0.3), 0, 8, 0);
    const said: string[] = [];
    const { voice, bodies } = ticks(world, said);
    voice.tell(world.beings.get(id)!, world.lineage.get(id)!, bodies.get(id)!.pheno, 'find', { where: 'the west', land: 0 });
    expect(said.filter((t) => t.includes('said:'))).toEqual([]);
    const sp = world.speeches!.get(id)!;
    expect(sp).toMatchObject({ answered: 0, said: '', event: { kind: 'find' } });
    expect(world.speechesChanged).toEqual([id]);
    expect(acceptSpeech(world, sp, { words: '  "The water\n is green to the west."  ', mind: 'claude-haiku-5-5' }, (_k, t) => said.push(t))).toBe(true);
    expect(said.at(-1)).toBe(sayLine(id, 1, 'The water is green to the west.'));
    expect(acceptSpeech(world, sp, { words: 'again' }, (_k, t) => said.push(t))).toBe(false);
    expect(cleanWords('x'.repeat(500)).length).toBe(240);
    // a second speaker a minute later is not answered: its own words go in after the wait
    world.meta.tick += 700;
    const other = put(world, body(SPEAKER, 0.6), 30, 8, 0);
    const t2 = ticks(world, said);
    t2.voice.tell(world.beings.get(other)!, world.lineage.get(other)!, t2.bodies.get(other)!.pheno, 'crossing', { to: 'land' });
    world.meta.tick += voiceRules.speechWait + 1;
    const closed = stepSpeeches(world, (_k, t) => said.push(t));
    expect(closed.changed).toContain(other);
    expect(said.at(-1)).toMatch(/said: “I (came up|have left)/);
    expect(world.speeches!.get(other)).toMatchObject({ mind: 'rules' });
  });

  it('in a living world with voices off, nothing is sung, known or said', () => {
    setVoiceRules({ on: 0 });
    const rng = mulberry32(11);
    const world = createWorld(rng);
    const kinds = new Set<string>();
    for (let i = 0; i < 1500; i++) for (const c of step(world, rng).chronicle) kinds.add(c.kind);
    expect(kinds.has('voice')).toBe(false);
    expect(voicesOf(world).tally.sung).toBe(0);
    expect(voicesOf(world).known.size).toBe(0);
    expect(world.organs!.calls.every((c) => c.kind === 'food' || c.kind === 'alarm')).toBe(true);
  });
});
