/**
 * How varied is life right now? A census counts heads; this asks how many
 * different ways of living there are. Used by the headless runs to compare
 * rule changes, and by anything that wants to show the world's variety.
 */
import { ADULT, bodyPlan, hueDistance, KIN_DISTANCE, layout, NEW_ORGANS, ROLES, type BaseRole, type Genome, type Role } from './genome';
import { matesOf, type MateTally } from './mate';
import { mindOf } from './mind';
import { aloft, canRoot, organsOf, type OrganTally } from './organs';
import { flightCounts, flightOf, flightRules, loading, type FlightState, type FlightTally } from './flight';
import { raftCensus, type RaftCensus } from './raft';
import { isSpeaker, songDistance, songOf, voiceRules } from './song';
import { voicesOf, type VoiceTally } from './voices';
import { shapeOf, type ShapeTally } from './shape';
import { grantBearers, petitionOf, type PetitionTally } from './petition';
import { groundAt, SEA_LEVEL } from './terrain';
import { ashore, canEat, phenotype, phenotypeAt, type World } from './world';

export type Home = 'land' | 'surface' | 'midwater' | 'floor';
export type Diet = 'light' | 'graze' | 'hunt' | 'light+hunt';
export type Gait = 'drifts' | 'swims' | 'walks';

export interface Variety {
  /** Ways of living (home, diet, gait) held by at least 3% of all beings. */
  guilds: number;
  /** The same, counted so that one dominant guild and a few stragglers scores near 1 (exp of Shannon entropy). */
  guildsEffective: number;
  /** Colours: kin groups, counted the same way. */
  coloursEffective: number;
  /** How different two bodies picked at random are, 0..1 (by what share of the body each kind of organ takes). */
  disparity: number;
  /** Share of beings that could eat at least one in ten of the others. */
  hunters: number;
  /** The guilds, most common first. */
  top: { guild: string; share: number }[];
  homes: Record<Home, number>;
  /** How much of the world is lived in: squares of `RANGE_SQUARE` units a side with at least one being in them. */
  squares: number;
  /** How bunched life is: the fewest squares that hold half of all beings (more = more spread out). */
  halfSquares: number;
  /** How crowded a typical being is: the median number of others within `CROWD_RANGE` units of it across the ground. */
  crowd: number;
  /** How full beings are on average, 0..1 of what each can hold. */
  fed: number;
  /** The mean urge to roam in the genes, -1..1. */
  roam: number;
  /** Share of beings with a strong urge to roam (above `ROAMER`): temperaments can coexist, so the mean hides them. */
  roamers: number;
  /** Beings ashore that can walk somewhere (legs worth the name): the ones that can go to where rain has fallen. */
  landWalkers: number;
  /**
   * Rafts (see raft.ts): groups of three or more bonded cells, by size and shape.
   * `share` is the share of all beings that hold at least one bond; `adhesion`
   * is the mean of the gene across everything alive, and `tissue` the mean of
   * that gene among bonded cells and among free ones.
   */
  rafts: RaftCensus & { share: number; adhesion: number; tissue: { bonded: number; free: number } };
  /** Grown bodies (see grow.ts): how big bodies are, how they are grown and how many body plans there are. */
  bodies: BodyCensus;
  /** The later organs (see organs.ts): who carries each, where they live, and what the organs have done. */
  organs: OrganCensus;
  flight: FlightCensus;
  /** Mates and taste (see mate.ts). */
  mates: MateCensus;
  /** Voices and news (see voices.ts). */
  voices: VoiceCensus;
  /** Self-shaping (see shape.ts): castes, designed young, grafts. */
  shape: ShapeCensus;
  /** Petitions (see petition.ts): who asks, what is waiting, and how far each granted kind has spread. */
  petitions: PetitionCensus;
}

export interface PetitionCensus {
  /** The petition gene: its mean, the share of the silent (under 0.02) and of keen petitioners (over 0.5). */
  gene: number;
  silent: number;
  keen: number;
  open: number;
  /** Asks beyond the grammar kept in the queue, and how many times they were asked in all. */
  beyond: number;
  beyondTimes: number;
  /** Each grant: its kind, whether it lives, the share of beings that carry it now, of how many peoples, the most there were, and whether its first bearer was born. */
  grants: { name: string; primitive: string; status: string; share: number; peoples: number; peak: number; first: boolean; tick: number }[];
  tally: PetitionTally;
}

function petitionCensus(world: World): PetitionCensus {
  const n = Math.max(1, world.lineage.size);
  let gene = 0, silent = 0, keen = 0;
  for (const lin of world.lineage.values()) {
    const p = lin.genome.behaviour.petition ?? 0;
    gene += p;
    if (p < 0.02) silent++;
    if (p > 0.5) keen++;
  }
  const { bearers, peoples } = world.grants?.length ? grantBearers(world) : { bearers: [] as number[], peoples: [] as Set<number>[] };
  let open = 0, beyond = 0, beyondTimes = 0;
  for (const p of world.petitions?.values() ?? []) {
    if (p.status === 'open') open++;
    if (p.status === 'beyond') { beyond++; beyondTimes += p.times; }
  }
  return {
    gene: gene / n, silent: silent / n, keen: keen / n, open, beyond, beyondTimes,
    grants: (world.grants ?? []).map((g) => ({
      name: g.name, primitive: g.primitive, status: g.status, tick: g.tick,
      share: g.status === 'live' ? (bearers[g.slot] ?? 0) / n : 0, peoples: g.status === 'live' ? peoples[g.slot]?.size ?? 0 : 0, peak: g.peak, first: g.firstBearer > 0,
    })),
    tally: JSON.parse(JSON.stringify(petitionOf(world).tally)) as PetitionTally,
  };
}

export interface ShapeCensus {
  /** Share of beings whose genome carries castes, and share grown as one (not the main body). */
  withCastes: number;
  asCaste: number;
  /** Lineages (by colour, at least `LINEAGE_MIN` beings) living in more than one body right now, and in three or more. */
  multiBody: number;
  threeBody: number;
  /** The lineages living in the most bodies: colour, size, and how many grew each body (index 0 the main one). */
  lineages: { hue: number; n: number; bodies: number[]; castes: number }[];
  /** Designed young alive, and beings alive that grafted (and their mean grafts). */
  designed: number;
  grafted: number;
  graftsEach: number;
  /** The graft gene: its mean, the share of purists (under 0.05) and of keen grafters (over 0.5). */
  graft: number;
  purists: number;
  keen: number;
  /** Carcasses whose organs can still be taken. */
  carcasses: number;
  tally: ShapeTally;
}

function shapeCensus(world: World): ShapeCensus {
  const n = Math.max(1, world.lineage.size);
  let withCastes = 0, asCaste = 0, designed = 0, grafted = 0, grafts = 0, graft = 0, purists = 0, keen = 0;
  const by = new Map<number, { hue: number; n: number; bodies: number[]; castes: number }>();
  for (const lin of world.lineage.values()) {
    const g = lin.genome, gr = g.behaviour.graft ?? 0;
    graft += gr;
    if (gr < 0.05) purists++;
    if (gr > 0.5) keen++;
    if (g.birth?.designed) designed++;
    if (g.grafts?.length) { grafted++; grafts += g.grafts.length; }
    const k = Math.floor(g.hue / KIN_DISTANCE);
    const c = by.get(k) ?? { hue: k * KIN_DISTANCE, n: 0, bodies: [0, 0, 0, 0], castes: 0 };
    c.n++;
    if (g.castes) { withCastes++; c.castes++; }
    if (g.caste) asCaste++;
    c.bodies[g.caste ?? 0]++;
    by.set(k, c);
  }
  const lines = [...by.values()].filter((c) => c.n >= LINEAGE_MIN);
  const bodiesOf = (c: { bodies: number[] }) => c.bodies.filter((x) => x > 0).length;
  return {
    withCastes: withCastes / n, asCaste: asCaste / n,
    multiBody: lines.filter((c) => bodiesOf(c) > 1).length, threeBody: lines.filter((c) => bodiesOf(c) >= 3).length,
    lineages: lines.filter((c) => c.castes).sort((a, c) => bodiesOf(c) - bodiesOf(a) || c.n - a.n).slice(0, 3).map((c) => ({ ...c, hue: +c.hue.toFixed(2) })),
    designed, grafted, graftsEach: grafted ? grafts / grafted : 0,
    graft: graft / n, purists: purists / n, keen: keen / n,
    carcasses: world.shape?.carcasses.length ?? 0,
    tally: JSON.parse(JSON.stringify(shapeOf(world).tally)) as ShapeTally,
  };
}

export interface VoiceCensus {
  /** Distinct songs: phrases grouped so that two within `voiceRules.songKin` of a group's first are one song; how many groups, how many with at least `LINEAGE_MIN` singers, and the effective number. */
  songs: number;
  songsCommon: number;
  songsEffective: number;
  /** Colour lineages (by colour bucket, `LINEAGE_MIN` or more) whose members sing two or more songs, and songs (common) worn by two or more colours. */
  coloursOfManySongs: number;
  songsOfManyColours: number;
  /** The means of the song genes: trust in songs, keenness for the chorus, and the most trusting lineage's mean trust. */
  trust: number;
  chorus: number;
  trustLineageMax: number;
  /** Share of beings whose body can sing (a voice or a lantern), and who are speakers now. */
  singers: number;
  speakers: number;
  /** Beings that know someone, and the mean number known by those. */
  knowers: number;
  known: number;
  /** What voices have done (see `VoiceTally`). */
  tally: VoiceTally;
}

function voicesCensus(world: World): VoiceCensus {
  const n = world.beings.size;
  const songs: { phrase: number[]; n: number; colours: Set<number> }[] = [];
  const byColour = new Map<number, { n: number; songs: Set<number>; trust: number }>();
  let trust = 0, chorus = 0, singers = 0, speakers = 0;
  for (const b of world.beings.values()) {
    const g = world.lineage.get(b.id)!.genome, song = songOf(g), ph = phenotypeAt(g, b.age);
    trust += song.trust;
    chorus += song.chorus;
    const grown = phenotype(g);
    if (grown.voice > 0 || grown.lantern > 0) singers++;
    if (isSpeaker(ph, b.age, g.lifespan)) speakers++;
    let k = songs.findIndex((s) => songDistance(s.phrase as typeof song.phrase, song.phrase) < voiceRules.songKin);
    if (k < 0) { songs.push({ phrase: [...song.phrase], n: 0, colours: new Set() }); k = songs.length - 1; }
    const colour = Math.floor(g.hue / KIN_DISTANCE);
    songs[k].n++;
    songs[k].colours.add(colour);
    const c = byColour.get(colour) ?? { n: 0, songs: new Set<number>(), trust: 0 };
    c.n++;
    c.songs.add(k);
    c.trust += song.trust;
    byColour.set(colour, c);
  }
  let knowers = 0, known = 0;
  for (const list of voicesOf(world).known.values()) { if (list.length) { knowers++; known += list.length; } }
  const common = songs.filter((s) => s.n >= LINEAGE_MIN);
  let manySongs = 0, trustMax = 0;
  for (const c of byColour.values()) {
    if (c.n < LINEAGE_MIN) continue;
    // (counting only the songs a few of them share: a lone mutant does not make a second song)
    if ([...c.songs].filter((k) => songs[k].n >= LINEAGE_MIN).length >= 2) manySongs++;
    trustMax = Math.max(trustMax, c.trust / c.n);
  }
  return {
    songs: songs.length, songsCommon: common.length, songsEffective: effective(songs.map((s) => s.n), n),
    coloursOfManySongs: manySongs, songsOfManyColours: common.filter((s) => s.colours.size >= 2).length,
    trust: trust / Math.max(1, n), chorus: chorus / Math.max(1, n), trustLineageMax: trustMax,
    singers: singers / Math.max(1, n), speakers, knowers, known: known / Math.max(1, knowers),
    tally: JSON.parse(JSON.stringify(voicesOf(world).tally)) as VoiceTally,
  };
}

export interface MateCensus {
  /** The mean of the `mate` gene, and the share of the living that were born of two parents. */
  mate: number;
  bornOfTwo: number;
  /** The lineage (by colour, `LINEAGE_MIN` or more) with the highest mean `mate` gene: its mean; and how many lineages have a mean over `KEEN`. */
  mateLineageMax: number;
  keenLineages: number;
  /** Beings alive that were born of two colours; beings of a hybrid line (descended from such a cross); the longest such line alive, in generations since the cross. */
  hybrids: number;
  hybridLine: number;
  longestLine: number;
  /** The mean ornament; the boldest lineage's mean (lineages by colour, `LINEAGE_MIN` or more beings); how many lineages have a mean over `BOLD`. */
  ornament: number;
  boldestLineage: number;
  boldLineages: number;
  /** The mean choosiness and the mean boldness liked. */
  choosy: number;
  bold: number;
  /**
   * Do taste and pattern go together? Across lineages: each lineage's mean taste against its
   * mean pattern, the four numbers pooled (Pearson r). Within lineages: each being's taste
   * against its own pattern, both measured from its lineage's means. And across lineages, the
   * boldness liked against the ornament worn. Near 0 when taste and display have nothing to do
   * with each other; positive when choosers and the chosen have drifted together.
   */
  tastePatternAcross: number;
  tastePatternWithin: number;
  boldOrnamentAcross: number;
  /** Lineages counted for the above. */
  lineages: number;
  /** Patterns, coarsely (each of the four numbers in thirds, 81 kinds): how many are worn by at least 1% of the living, and the effective number. */
  patterns: number;
  patternsEffective: number;
  /** How young have been born since the counters started (see `MateTally`). */
  tally: MateTally;
}

/** A lineage (by colour) this big or bigger is counted when lineages' displays are compared; and a mean ornament over `BOLD` makes it bold. */
export const LINEAGE_MIN = 8;
export const BOLD = 0.4;
export const KEEN = 0.3;

const pearson = (xs: number[], ys: number[]) => {
  const n = xs.length;
  if (n < 3) return 0;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
};

function matesCensus(world: World): MateCensus {
  const n = world.lineage.size;
  const c: MateCensus = { mate: 0, bornOfTwo: 0, mateLineageMax: 0, keenLineages: 0, hybrids: 0, hybridLine: 0, longestLine: 0, ornament: 0, boldestLineage: 0, boldLineages: 0, choosy: 0, bold: 0, tastePatternAcross: 0, tastePatternWithin: 0, boldOrnamentAcross: 0, lineages: 0, patterns: 0, patternsEffective: 0, tally: { ...matesOf(world).tally } };
  if (!n) return c;
  const groups = new Map<number, Genome[]>();
  const kinds = new Map<number, number>();
  for (const lin of world.lineage.values()) {
    const g = lin.genome, d = g.display!;
    c.mate += g.behaviour.mate;
    if (g.birth?.of) c.bornOfTwo++;
    if (g.birth?.cross === 0) c.hybrids++;
    if (g.birth?.cross !== undefined) { c.hybridLine++; c.longestLine = Math.max(c.longestLine, g.birth.cross); }
    c.ornament += d.ornament;
    c.choosy += d.choosy;
    c.bold += d.bold;
    const k = Math.floor(g.hue / KIN_DISTANCE);
    let grp = groups.get(k);
    if (!grp) groups.set(k, (grp = []));
    grp.push(g);
    const kind = d.pattern.reduce((a, x) => a * 3 + Math.min(2, Math.floor(x * 3)), 0);
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  for (const k of ['mate', 'bornOfTwo', 'ornament', 'choosy', 'bold'] as const) c[k] /= n;
  const tx: number[] = [], py: number[] = [], wx: number[] = [], wy: number[] = [], bx: number[] = [], oy: number[] = [];
  for (const grp of groups.values()) {
    if (grp.length < LINEAGE_MIN) continue;
    c.lineages++;
    const taste = [0, 0, 0, 0], pattern = [0, 0, 0, 0];
    let bold = 0, orn = 0, keen = 0;
    for (const g of grp) {
      const d = g.display!;
      keen += g.behaviour.mate / grp.length;
      for (let i = 0; i < 4; i++) { taste[i] += d.taste[i] / grp.length; pattern[i] += d.pattern[i] / grp.length; }
      bold += d.bold / grp.length;
      orn += d.ornament / grp.length;
    }
    for (let i = 0; i < 4; i++) { tx.push(taste[i]); py.push(pattern[i]); }
    bx.push(bold); oy.push(orn);
    c.boldestLineage = Math.max(c.boldestLineage, orn);
    c.mateLineageMax = Math.max(c.mateLineageMax, keen);
    if (keen > KEEN) c.keenLineages++;
    if (orn > BOLD) c.boldLineages++;
    for (const g of grp) for (let i = 0; i < 4; i++) { wx.push(g.display!.taste[i] - taste[i]); wy.push(g.display!.pattern[i] - pattern[i]); }
  }
  c.tastePatternAcross = pearson(tx, py);
  c.tastePatternWithin = pearson(wx, wy);
  c.boldOrnamentAcross = pearson(bx, oy);
  c.patterns = [...kinds.values()].filter((k) => k / n >= 0.01).length;
  c.patternsEffective = effective(kinds.values(), n);
  return c;
}

/** Where a being is, for counting where each organ lives: as `Home`, and the air above it all. */
export type Where = Home | 'air';

export interface OrganCensus {
  /** For each later organ: the share of beings whose grown body carries one, and where those beings are. */
  carriers: Record<string, { share: number; at: Record<Where, number> }>;
  /** Beings up in the air, and beings rooted now. */
  aloft: number;
  rooted: number;
  /** What the organs have done since the world began (or since the counters started): calls made, heard and answered, nutrients carried and given. */
  tally: OrganTally;
  /** The share of beings with any lobe, the mean number of places a mind can hold and does hold, and how many could ask each rung. */
  lobes: number;
  slots: number;
  remembered: number;
  rungs: number[];
  /** Questions put to outside minds so far, and answered. */
  asked: number;
}

function organsCensus(world: World): OrganCensus {
  const n = world.beings.size;
  const at = (): Record<Where, number> => ({ floor: 0, midwater: 0, surface: 0, land: 0, air: 0 });
  const carriers: OrganCensus['carriers'] = Object.fromEntries(NEW_ORGANS.map((r) => [r, { share: 0, at: at() }]));
  let up = 0, rooted = 0, lobes = 0, slots = 0, remembered = 0;
  const rungs = [0, 0, 0, 0];
  const loose = organsOf(world).loose;
  for (const b of world.beings.values()) {
    const g = world.lineage.get(b.id)!.genome, grown = phenotype(g), ph = phenotypeAt(g, b.age);
    const ground = groundAt(b.x, b.z);
    const high = aloft(b, ph);
    const place: Where = high ? 'air' : ashore(ground, ph.radius) ? 'land' : b.y - ph.radius - ground < 2.5 ? 'floor' : b.y > SEA_LEVEL - 3.5 ? 'surface' : 'midwater';
    if (high) up++;
    if (canRoot(ph, b.y - ph.radius - ground < 0.1) && !loose.has(b.id)) rooted++;
    for (const r of NEW_ORGANS) {
      if (grown.roles[r] > 0) { carriers[r].share++; carriers[r].at[place]++; }
    }
    if (grown.lobe > 0) lobes++;
    const mind = mindOf(g);
    slots += mind.slots;
    rungs[mind.rung]++;
    remembered += world.minds?.get(b.id)?.places.length ?? 0;
  }
  for (const r of NEW_ORGANS) carriers[r].share /= Math.max(1, n);
  return {
    carriers, aloft: up, rooted, tally: { ...organsOf(world).tally }, lobes: lobes / Math.max(1, n), slots: slots / Math.max(1, n), remembered: remembered / Math.max(1, n),
    rungs, asked: world.mindTally?.asked ?? 0,
  };
}

export interface FlightCensus {
  /** Beings in the air now, by what they are doing (see flight.ts): drifting on gas, gliding, climbing on rising air, on their wing beats, stalled. */
  states: Record<FlightState, number>;
  /** The share of beings with wing enough to fly, their mean wing and wing a unit of mass, and the mean wing of everyone. */
  winged: number;
  wing: number;
  wingedLoading: number;
  /** The colour lineages (3 or more beings) with the most wing: their mean wing, wing a unit of mass, and how many they are. */
  lineages: { hue: number; n: number; wing: number; loading: number }[];
  /** What flight has done since the world began (or the counters started). */
  tally: FlightTally;
}

function flightCensus(world: World): FlightCensus {
  let win = 0, wing = 0, load = 0;
  const by = new Map<number, { hue: number; n: number; wing: number; loading: number }>();
  for (const b of world.beings.values()) {
    const g = world.lineage.get(b.id)!.genome, ph = phenotype(g);
    wing += ph.wing;
    // (counted whether flight is on or not, to compare the two)
    if (ph.wing > 0 && loading(ph) >= flightRules.least) { win++; load += loading(ph); }
    const k = Math.floor(g.hue / KIN_DISTANCE);
    const c = by.get(k) ?? { hue: k * KIN_DISTANCE, n: 0, wing: 0, loading: 0 };
    c.n++; c.wing += ph.wing; c.loading += loading(ph);
    by.set(k, c);
  }
  const n = Math.max(1, world.beings.size);
  const lineages = [...by.values()].filter((c) => c.n >= 3).map((c) => ({ hue: +c.hue.toFixed(2), n: c.n, wing: +(c.wing / c.n).toFixed(3), loading: +(c.loading / c.n).toFixed(3) }))
    .sort((a, c) => c.wing - a.wing).slice(0, 4);
  return { states: flightCounts(world), winged: win / n, wing: wing / n, wingedLoading: win ? load / win : 0, lineages, tally: { ...flightOf(world).tally } };
}

export interface BodyCensus {
  /** Parts in the grown body each genome describes: the mean over everything alive, and the most. */
  meanParts: number;
  maxParts: number;
  /** How far the grown body reaches from its core (half its width), and the sphere the world treats it as. */
  meanSpan: number;
  maxSpan: number;
  meanRadius: number;
  /** Share of beings whose body repeats a part in a chain, mirrors one left and right, or rings one around itself. */
  repeat: number;
  mirror: number;
  ring: number;
  /** Share with any of the three, and share that wind a chain into a spiral. */
  grown: number;
  spiral: number;
  /** Share of beings still growing up, and share that are larvae (the first stage). */
  young: number;
  larvae: number;
  /** Body plans (the shape of the program, numbers left out): how many there are at all, how many are held by at least 3% of beings, and the effective number. */
  plans: number;
  plansCommon: number;
  plansEffective: number;
  /** The plans, most common first. */
  topPlans: { plan: string; share: number }[];
  /** Beings of at least 15 parts that reach 3 units or more from their core, and how many of them are grown up. */
  big: number;
  bigGrown: number;
  /** The mean ticks a part takes to grow, in the genes. */
  growth: number;
}

function bodiesOf(world: World): BodyCensus {
  const n = world.lineage.size;
  const c: BodyCensus = { meanParts: 0, maxParts: 0, meanSpan: 0, maxSpan: 0, meanRadius: 0, repeat: 0, mirror: 0, ring: 0, grown: 0, spiral: 0, young: 0, larvae: 0, plans: 0, plansCommon: 0, plansEffective: 0, topPlans: [], big: 0, bigGrown: 0, growth: 0 };
  if (!n) return c;
  const plans = new Map<string, number>();
  for (const lin of world.lineage.values()) {
    const g = lin.genome, ph = phenotype(g), plan = bodyPlan(g.body), b = world.beings.get(lin.beingId);
    c.meanParts += ph.parts; c.maxParts = Math.max(c.maxParts, ph.parts);
    c.meanSpan += ph.span; c.maxSpan = Math.max(c.maxSpan, ph.span);
    c.meanRadius += ph.radius;
    if (plan.repeat) c.repeat++;
    if (plan.mirror) c.mirror++;
    if (plan.ring) c.ring++;
    if (plan.repeat || plan.mirror || plan.ring) c.grown++;
    if (plan.spiral) c.spiral++;
    const stage = b ? phenotypeAt(g, b.age).stage : ADULT;
    if (stage < ADULT) c.young++;
    if (stage === 0) c.larvae++;
    if (ph.parts >= 15 && ph.span >= 3) { c.big++; if (stage === ADULT) c.bigGrown++; }
    c.growth += g.growth ?? 0;
    plans.set(plan.signature, (plans.get(plan.signature) ?? 0) + 1);
  }
  for (const k of ['meanParts', 'meanSpan', 'meanRadius', 'repeat', 'mirror', 'ring', 'grown', 'spiral', 'young', 'larvae', 'growth'] as const) c[k] /= n;
  const top = [...plans.entries()].sort((a, z) => z[1] - a[1]);
  c.plans = top.length;
  c.plansCommon = top.filter(([, k]) => k / n >= 0.03).length;
  c.plansEffective = effective(plans.values(), n);
  c.topPlans = top.slice(0, 6).map(([plan, k]) => ({ plan, share: k / n }));
  return c;
}

function raftsOf(world: World): Variety['rafts'] {
  const c = raftCensus(world.bonds.values());
  const bonded = new Set<number>();
  for (const bond of world.bonds.values()) { bonded.add(bond.a); bonded.add(bond.b); }
  let adhesion = 0, tb = 0, tf = 0;
  for (const lin of world.lineage.values()) {
    adhesion += lin.genome.behaviour.adhesion;
    if (bonded.has(lin.beingId)) tb += lin.genome.raft?.tissue ?? 0;
    else tf += lin.genome.raft?.tissue ?? 0;
  }
  const n = world.lineage.size, free = n - bonded.size;
  return { ...c, share: n ? c.bonded / n : 0, adhesion: n ? adhesion / n : 0, tissue: { bonded: bonded.size ? tb / bonded.size : 0, free: free ? tf / free : 0 } };
}

/** The side of a square when counting how much of the world is in use. */
export const RANGE_SQUARE = 20;
/** How far around a being its neighbours are counted for `crowd`. */
export const CROWD_RANGE = 10;

/** The fewest squares that together hold half of all beings. */
function halfSquaresOf(perSquare: Map<number, number>, n: number): number {
  const counts = [...perSquare.values()].sort((a, b) => b - a);
  let held = 0, i = 0;
  while (i < counts.length && held < n / 2) held += counts[i++];
  return i;
}

/** The median number of other beings within `CROWD_RANGE` of a being, across the ground. */
function crowdOf(beings: { x: number; z: number }[]): number {
  if (!beings.length) return 0;
  const cells = new Map<number, { x: number; z: number }[]>();
  const key = (cx: number, cz: number) => cx * 4096 + cz;
  for (const b of beings) {
    const k = key(Math.floor(b.x / CROWD_RANGE), Math.floor(b.z / CROWD_RANGE));
    const list = cells.get(k);
    if (list) list.push(b);
    else cells.set(k, [b]);
  }
  const counts = beings.map((b) => {
    const cx = Math.floor(b.x / CROWD_RANGE), cz = Math.floor(b.z / CROWD_RANGE);
    let c = -1; // (itself)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of cells.get(key(cx + i, cz + j)) ?? []) if ((o.x - b.x) ** 2 + (o.z - b.z) ** 2 <= CROWD_RANGE * CROWD_RANGE) c++;
    return c;
  });
  counts.sort((a, b) => a - b);
  return counts[counts.length >> 1];
}
/** An urge to roam above this makes a being a roamer when temperaments are counted. */
export const ROAMER = 0.4;

const effective = (counts: Iterable<number>, n: number) => {
  let h = 0;
  for (const c of counts) if (c > 0) h -= (c / n) * Math.log(c / n);
  return Math.exp(h);
};

export function variety(world: World, sample = 60): Variety {
  const beings = [...world.beings.values()];
  const n = beings.length;
  const homes: Record<Home, number> = { land: 0, surface: 0, midwater: 0, floor: 0 };
  if (!n) return { guilds: 0, guildsEffective: 0, coloursEffective: 0, disparity: 0, hunters: 0, top: [], homes, squares: 0, halfSquares: 0, crowd: 0, fed: 0, roam: 0, roamers: 0, landWalkers: 0, rafts: raftsOf(world), bodies: bodiesOf(world), organs: organsCensus(world), flight: flightCensus(world), mates: matesCensus(world), voices: voicesCensus(world), shape: shapeCensus(world), petitions: petitionCensus(world) };
  const phs = beings.map((b) => phenotype(world.lineage.get(b.id)!.genome));
  // a fixed spread of the population to test bites against and to compare bodies with
  const stride = Math.max(1, Math.floor(n / sample));
  const probe: number[] = [];
  for (let i = 0; i < n; i += stride) probe.push(i);
  const shares = phs.map((ph, i) => {
    const g = world.lineage.get(beings[i].id)!.genome;
    const v = ROLES.map(() => 0);
    let total = 0;
    for (const p of layout(g)) {
      const i = ROLES.indexOf(p.role as BaseRole);
      if (i < 0) continue; // (a granted kind: counted by the petitions' census)
      const w = p.size * p.size * p.size;
      v[i] += w;
      total += w;
    }
    return v.map((x) => x / Math.max(total, 1e-9));
  });
  const guildCount = new Map<string, number>();
  const hues: number[] = [];
  let hunters = 0, fed = 0, roam = 0, roamers = 0, landWalkers = 0;
  const squares = new Set<number>();
  const perSquare = new Map<number, number>();
  beings.forEach((b, i) => {
    const ph = phs[i], g = world.lineage.get(b.id)!.genome;
    hues.push(g.hue);
    const sq = Math.floor(b.x / RANGE_SQUARE) * 4096 + Math.floor(b.z / RANGE_SQUARE);
    squares.add(sq);
    perSquare.set(sq, (perSquare.get(sq) ?? 0) + 1);
    fed += Math.max(0, b.energy) / ph.capacity;
    roam += g.behaviour.roam ?? 0;
    if ((g.behaviour.roam ?? 0) > ROAMER) roamers++;
    const ground = groundAt(b.x, b.z);
    const home: Home = ashore(ground, ph.radius) ? 'land'
      : b.y - ph.radius - ground < 2.5 ? 'floor'
      : b.y > SEA_LEVEL - 3.5 ? 'surface' : 'midwater';
    homes[home]++;
    if (home === 'land' && ph.walk / ph.mass > 0.15) landWalkers++;
    let prey = 0;
    if (ph.bite > 0) for (const j of probe) if (j !== i && hueDistance(g.hue, hues[j] ?? world.lineage.get(beings[j].id)!.genome.hue) >= KIN_DISTANCE && canEat(ph, phs[j])) prey++;
    const hunts = prey >= probe.length / 10;
    if (hunts) hunters++;
    // a light-eater is one whose light organs could pay for its body at noon in good water
    const lit = ph.photo * 1.6 >= ph.upkeep;
    const diet: Diet = lit ? (hunts ? 'light+hunt' : 'light') : hunts ? 'hunt' : 'graze';
    const gait: Gait = home === 'land' ? (ph.walk > 0.05 ? 'walks' : 'drifts') : ph.thrust > 0.05 ? 'swims' : 'drifts';
    const key = `${home} ${diet} ${gait}`;
    guildCount.set(key, (guildCount.get(key) ?? 0) + 1);
  });
  const colours = new Map<number, number>();
  for (const h of hues) {
    const k = Math.floor(h / KIN_DISTANCE);
    colours.set(k, (colours.get(k) ?? 0) + 1);
  }
  let dist = 0, pairs = 0;
  for (let a = 0; a < probe.length; a++) {
    for (let c = a + 1; c < probe.length; c++) {
      const va = shares[probe[a]], vc = shares[probe[c]];
      let d = 0;
      for (let k = 0; k < va.length; k++) d += Math.abs(va[k] - vc[k]);
      dist += d / 2;
      pairs++;
    }
  }
  const top = [...guildCount.entries()].sort((a, c) => c[1] - a[1]).map(([guild, c]) => ({ guild, share: c / n }));
  return {
    guilds: top.filter((t) => t.share >= 0.03).length,
    guildsEffective: effective(guildCount.values(), n),
    coloursEffective: effective(colours.values(), n),
    disparity: pairs ? dist / pairs : 0,
    hunters: hunters / n,
    top: top.slice(0, 6),
    homes,
    rafts: raftsOf(world),
    bodies: bodiesOf(world),
    organs: organsCensus(world),
    flight: flightCensus(world),
    mates: matesCensus(world),
    voices: voicesCensus(world),
    shape: shapeCensus(world),
    petitions: petitionCensus(world),
    squares: squares.size, halfSquares: halfSquaresOf(perSquare, n), crowd: crowdOf(beings), fed: fed / n, roam: roam / n, roamers: roamers / n, landWalkers,
  };
}
