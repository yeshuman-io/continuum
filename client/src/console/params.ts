/**
 * The dials the console can show and turn (`params`, `get`, `set`, `reset`, and
 * the Parameters tab). Each has a dotted name; the part before the dot is its
 * group.
 *
 *   ui.*       how the panels look                       kept in this browser
 *   render.*   how the world is drawn                    kept in this browser
 *   look.*     how strongly each part of the look shows  kept in this browser
 *   input.*, camera.*   the Settings panel's own values  kept in this browser (by the wayfarer)
 *   sim.*      the offline simulation's pace
 *   climate.*  the world's rules (sim/climate.ts): turned freely offline; in the live
 *              world they are the server's, so they can only be read
 *   raft.*     the rafts' rules (sim/raft.ts): the same
 *   organ.*    the later organs' rules (sim/organs.ts): the same
 *   mate.*     mating's rules (sim/mate.ts): the same
 *   voice.*    voices' rules (sim/song.ts): the same
 *   flight.*   flight's rules (sim/flight.ts): the same
 *   shape.*    self-shaping's rules (sim/shape.ts): castes, designed young, grafts: the same
 *   petition.* petitions' rules (sim/petition.ts): who may ask, the offering, the hidden judge's rate: the same
 *   made.*     the Made's rules (sim/made.ts): wrights, power, upkeep, wear, work and foundries: the same
 */
import { climate, flightRules, madeRules, mateRules, organRules, petitionRules, setMadeRules, raftRules, setClimate, setFlightRules, setMateRules, setOrganRules, setPetitionRules, setRaftRules, setShapeRules, setVoiceRules, shapeRules, voiceRules } from '@sim';
import { PART_HELP, wanted, type Part } from '../look/look';
import type { DishView } from '../render';
import type { WorldSource } from '../source';
import type { WayfarerControl } from '../wayfarer';
import { DEFAULTS, FRAMINGS, PANELS, type Settings } from '../wayfarer/settings';

export type Value = number | boolean | string;

/** Something the person at the console got wrong: said to them in words, not thrown at the browser. */
export class Oops extends Error {}

export interface Param {
  name: string;
  help: string;
  type: 'number' | 'bool' | 'choice';
  min?: number;
  max?: number;
  step?: number;
  choices?: readonly string[];
  /** `max` is only where the slider ends: a typed value may go past it. */
  soft?: boolean;
  def: Value;
  get(): Value;
  set(v: Value): void;
  /** Why it can't be changed right now, if it can't. */
  locked?(): string | undefined;
}

export const GROUP_WORDS: Record<string, string> = {
  ui: 'Panels',
  render: 'Drawing',
  look: 'The look',
  input: 'Controls',
  camera: 'Camera',
  sim: 'Simulation',
  climate: 'World rules',
  raft: 'Raft rules',
  organ: 'Organ rules',
  mate: 'Mating rules',
  voice: 'Voice rules',
  flight: 'Flight rules',
  shape: 'Shaping rules',
  made: 'Made rules',
};

const STORE = 'continuum.console.params';

const CLIMATE_HELP: Record<keyof typeof climate, string> = {
  dayTicks: 'Length of a day in ticks. 0 is an endless noon.',
  yearDays: 'Days in a year.',
  tilt: 'How far the seasons swing at the far north and south. 0 is no seasons.',
  seaVents: 'Vents on the sea floor.',
  lakeSeeps: 'Seeps in lakes.',
  ventCycle: 'How long a vent lives and rests, in ticks. 0 is the three old vents that never die.',
  ventRest: 'The share of each cycle a vent lies quiet.',
  plumeRadius: 'How far a living vent\'s mineral plume reaches.',
  openSea: 'What a light organ earns in open water, away from any plume (1 is as much as in a plume).',
  shelf: 'What the shallows add to that.',
  shareWater: 'How much light each neighbour in the water takes from a light-eater. 0 is no sharing.',
  shareRange: 'How near a neighbour must be to share light.',
  otherColour: 'How much a neighbour of another colour counts, beside one of its own kin.',
  dryWithHeight: 'How much drier the land gets with height.',
  seaMinerals: 'Light-eating each living vent can feed across the sea, in energy a second. 0 is no limit.',
  rain: 'Light-eating the rain can feed across the land, in energy a second. 0 is no limit.',
  sky: 'Light-eating the open sky can feed, in energy a second. Whoever hangs highest is served first. 0 is no limit.',
  blight: 'What a kind pays for being common: this many times its upkeep more for each whole share of life it is, by build and (half) by colour. 0 is nothing.',
  blightFree: 'The share of life a kind may be before that begins.',
  soak: 'How much of a mouthful a body with no mouth gets. One with a mouth gets half as much again as food is worth. 0 is food the same to all.',
  graze: 'Energy a second that a whole mouth bites off a plant it is too small to kill. 0 is none.',
  grazers: 'How many small grazers arise where plants stand thick and no animal lives. 0 is none.',
  landfall: 'How many small crawlers arise where a shower has fed the ground and nothing that walks comes. 0 is none.',
  hides: 'Whether what a body is covered in bears on drying, cold and drag (1), or is only looks (0).',
  seaBeings: 'Beings the water can hold.',
  landBeings: 'Beings the land can hold, on top of those in the water.',
  foodRate: 'Nutrients welling up from all the living vents together, a second.',
  foodMax: 'The most nutrients that lie uneaten at once. Past it the oldest dissolve.',
  ventFood: 'A vent stops welling up while this many uneaten nutrients lie around it.',
  monumentFood: 'A finished structure stops catching nutrients while this many lie uneaten around it, for each of its pieces. 0 is no limit.',
  nightRest: 'How much slower a body burns at midnight than at noon. 1 is no rest.',
  leastShare: 'The share of light even the last-served place gets.',
  ventSmell: 'How far off a body can smell a living vent, in plume radii.',
  genesis: 'Simple cells that arise when a vent opens with nothing living near it. 0 is never.',
  blooms: 'Blooms at sea: patches of open water that turn rich for a while. 0 is none.',
  showers: 'Showers on land: patches of low ground that fruit for a while. 0 is none.',
  bloomCycle: 'How long a bloom or shower lasts and rests, in ticks.',
  bloomRadius: 'How wide a bloom or shower is.',
  bloomFood: 'Nutrients that appear in each one at full strength, a second.',
  bloomHold: 'The most uneaten nutrients a bloom or shower holds. One that nobody finds stops filling.',
  bloomSmell: 'How far off a body can smell a bloom (in the water) or rain (ashore). 0 is not at all.',
  bloomReach: 'How far from the middle of the world blooms and showers appear.',
  carcass: 'The share of the energy a body still held that it leaves behind as food when it dies.',
  room: 'A young one that comes to rest among this many others of its realm has an even chance of taking. A thicker crowd shades it out. 0 is no such rule.',
  roomRange: 'How far around a young one its neighbours are counted.',
  carry: 'How far, on average, a young one cast off by its parent is carried: downwind on land, with the current in the water. 0 is none carried.',
  carryCost: 'The share of its energy a carried young loses on the way.',
  respawn: 'When the sea is nearly empty, new cells arise in it (1), or it is left empty (0, as in the bench\'s trial tanks).',
};

const RAFT_HELP: Record<keyof typeof raftRules, string> = {
  adhesion: 'Scales every cell\'s adhesion gene. 0 is a world where no bud ever stays bonded.',
  rest: 'How far apart a bond holds two cells, as a share of the sum of their radii.',
  stiffness: 'How much of a bond\'s stretch each pass takes out.',
  passes: 'Passes over the bonds each tick.',
  shape: 'How firmly a raft holds the shape its genes describe. 0 is a limp string.',
  tear: 'A bond stretched past this many rest lengths tears.',
  touch: 'How near two cells of one raft must come to join and close a loop, in rest lengths.',
  share: 'The share of the difference in fullness that flows across a bond each second.',
  bondCost: 'Energy a second each bond costs each of its two cells.',
  cover: 'How much of a cell\'s horizon each bond covers.',
  guard: 'How much harder a cell with no open side is to eat.',
  crust: 'What a cell with no open side still loses to drying on land, beside a lone cell.',
  tissue: 'How far position swings an organ\'s worth, for a cell whose tissue gene is 1.',
  thrift: 'The share of its upkeep a cell with no open side saves.',
  maxRaft: 'Cells in one raft at most.',
};

const MATE_HELP: Record<keyof typeof mateRules, string> = {
  on: 'Beings may mate (1), or every young is a division (0).',
  reach: 'How far apart two bodies may be, beyond touching, and still mate.',
  wait: 'Ticks a being that is not choosy waits for a partner before it divides alone.',
  choosyWait: 'How many times as long again a fully choosy being waits.',
  bar: 'The appeal a partner must have for the choosiest being.',
  floor: 'The appeal a partner must have for anyone.',
  stranger: 'How much a partner of another colour appeals, against 1 for kin.',
  hybridStart: 'The share of its energy a hybrid larva starts with.',
  lure: 'How much harder a hunter is drawn to prey with a bold display.',
  court: 'How much harder kin draw a being that is looking for a mate, and how hard it swims to the one in sight it likes best (0: off, the default).',
};

const VOICE_HELP: Record<keyof typeof voiceRules, string> = {
  on: 'Voices work (1), or the world is as it was before them (0): kin by colour, calls of plenty and alarm only, no chorus, no one known, no speakers.',
  songs: 'Kin are told by song as well as colour, by beings whose trust gene leans on songs (1), or by colour alone (0).',
  songKin: 'Two phrases this far apart (the mean gap between their four notes) are half a kin\'s; twice as far, a stranger\'s.',
  silent: 'What a trusting listener with ears makes of a being it hears no song from: this much of a kin\'s song.',
  chorus: 'Beings with a voice or a lantern sing at dusk in their lineage\'s rhythm (1), or nobody does (0).',
  chorusCost: 'Energy each song of the chorus costs, times (0.5 + voice + lantern).',
  songTicks: 'Ticks a song of the chorus rings.',
  chorusPull: 'How hard a kin\'s song draws a listener (more when it is looking for a mate, or young).',
  work: 'A being with a voice working on its kin\'s structure calls other builders to it (1), or not (0).',
  mate: 'A being with a voice looking for a mate calls for one (1), or not (0).',
  place: 'A being with a voice and a lobe names a place of plenty it remembers, and kin with lobes remember it (1), or not (0, the default: a voice and a lobe together are too rare for it to matter yet).',
  known: 'The most individuals one being remembers (who fed it, who ate its kin); a being with no lobe remembers one.',
  knownTicks: 'Ticks an individual is remembered for.',
  speakers: 'A few beings speak, and their words go into the chronicle (1), or none do (0).',
  speakerVoice: 'The voice (or lantern) a speaker needs at least.',
  speakerLobe: 'The lobe a speaker needs, unless it is an elder.',
  elder: 'The share of its life after which a being with a voice is an elder, and may speak without a lobe.',
  speakEvery: 'A speaker speaks at most once in this many ticks.',
  newsGap: 'The world hears a being\'s words at most once in this many ticks.',
  listen: 'A speaker\'s words may wait for a language model in the live world (1), or the rules\' words go in at once (0).',
  speechWait: 'Ticks a speaker waits for a language model before its own words go in.',
};

const FLIGHT_HELP: Record<keyof typeof flightRules, string> = {
  on: 'Beings with wings fly (1), or nothing flies and only floaters leave the water (0): the world as before flight.',
  lift: 'How much a wing lifts for its area, compared with the wayfarer\'s wing for its size. More flies slower.',
  least: 'A wing smaller than this for its body\'s mass (wing a unit of mass) does nothing.',
  body: 'A body\'s own drag in flight, through the air, as a share of the air\'s drag on a falling body.',
  beat: 'How hard a wing beat pushes, per unit of wing.',
  tail: 'How hard a tail pushes in the air, per unit of its thrust.',
  beatCost: 'Energy a second a beating wing (and tail) costs at full effort, per unit of push.',
  wingCost: 'Energy a second to hold out each unit of wing while in the air.',
  gas: 'A part-filled float bladder takes weight off a winged body in the air (1), or only a body light enough to float is held up by gas (0).',
  seek: 'How hard a glider is drawn to rising air it feels (0: not at all).',
  feel: 'How far off a glider feels rising air.',
  stall: 'A wing flown too slowly to hold its body up keeps this share of its lift.',
};

const SHAPE_HELP: Record<keyof typeof shapeRules, string> = {
  on: 'Castes, designed young and grafts (1), or none of them (0): the world as before self-shaping.',
  castes: 'Young may grow one of their genome\'s other bodies, and castes can arise (1); or every young grows the main body (0).',
  gain: 'How often a genome gains (or loses) a caste by mutation, per unit of its mutation rate.',
  mixRange: 'How far a parent looks for its kin\'s bodies, when its young is steered toward the bodies they lack.',
  design: 'The share of all births designed by a parent with a lobe rather than copied (about one in a hundred).',
  designLobe: 'The lobe a parent needs to design its young.',
  designCost: 'What designing costs the parent, in energy.',
  ask: 'A parent with a lobe for language may put its design to a language model in the live world (1), or its own rules design (0).',
  wait: 'Ticks a parent that asked waits for an answer before its own design goes in.',
  grafts: 'The most grafts one life may make (0: nobody grafts).',
  graftEvery: 'Ticks between one being\'s looks at its own body.',
  graftFee: 'What any graft costs, in energy.',
  graftCost: 'What growing a part costs per unit of flesh, as a share of what growing it up from a larva costs.',
  graftAt: 'A being grafts only while it keeps this share of what it can hold after paying.',
  carcass: 'Ticks a dead body\'s organs can be taken.',
};

const PETITION_HELP: Record<keyof typeof petitionRules, string> = {
  on: 'Petitions and grants (1), or none (0): the world as before petitions. Kinds already granted stay drawn but nothing new comes.',
  lobe: 'The lobe a petitioner needs, unless it has a voice (0: any adult may ask).',
  look: 'Ticks between a petitioner\'s looks at its troubles.',
  persist: 'How many recent looks a trouble must have come up at (they fade) before a being petitions about it.',
  offering: 'What a petition costs the petitioner, in energy.',
  keep: 'A being petitions only while it keeps this share of what it can hold after the offering.',
  reach: 'How far beyond a finished structure of its people a being may stand and still petition there.',
  gap: 'Ticks between any two petitions in the world.',
  open: 'The most petitions waiting for an answer at once.',
  slow: 'Ticks a petition waits, at least, before the hidden rules answer it.',
  ask: 'Petitions are put to a language model in the live world (1), or only the hidden rules answer (0).',
  wait: 'Ticks a petition put to a language model waits for its answer before the hidden rules answer instead.',
  odds: 'The hidden rules\' base chance of granting an ask the grammar can say.',
  grantEvery: 'The fewest ticks between two grants (216,000 is six hours of world time). Turn it down to see grants soon.',
  grants: 'The most granted kinds live at once (at most 12).',
  spread: 'How often a mutation turns a part into each granted kind, against 1 for each of the first organs.',
  fade: 'A granted kind nothing has borne for this many ticks fades, and its slot is free again.',
};

const MADE_HELP: Record<keyof typeof madeRules, string> = {
  on: 'The Made (1), or none (0): the world as before them. Made already standing stay drawn, but nothing is planned, wakes, walks or works.',
  fast: 'Speeds the Made up for short runs: plans come this many times as often, and Made copy themselves this many times sooner and faster.',
  planEvery: 'Ticks between wrights: one being plans a Made at most this often.',
  planCost: 'What planning a Made costs its wright, in energy.',
  cap: 'The most Made in the world at once.',
  frames: 'The most Made frames rising at once.',
  speed: 'How fast a Made walks, units a second.',
  slope: 'The steepest ground a Made will walk, rise per unit.',
  upkeep: 'What a Made costs to keep, energy a second for each piece (half again while it walks).',
  panel: 'What leaf-glass panels earn, energy a second for each unit of panel in full light.',
  furnace: 'What a furnace earns at the heart of a vent in full flow, energy a second.',
  life: 'Ticks of wear before a Made falls, whatever it eats.',
  starve: 'Ticks without energy before a Made falls.',
  haul: 'The share of a hauled piece\'s cost that goes toward its site\'s next planned piece.',
  guard: 'How far from its site a warden goes after a hunter.',
  shove: 'Energy a warden\'s shove costs the hunter (the warden pays a third as much).',
  seats: 'Young an ark carries at once.',
  youth: 'How young (age in ticks) a being must be for an ark to take it aboard.',
  copyAt: 'A Made may begin a copy of itself once it holds this share of what it can hold...',
  copyAge: '...and is this many ticks old.',
  copyRate: 'Energy a second a Made puts into its copy\'s frame while it stands at it.',
  error: 'How much a foundry\'s copy of a plan differs from it.',
};

const ORGAN_HELP: Partial<Record<keyof typeof organRules, string>> = {
  lantern: 'Lanterns work (1) or do nothing (0).',
  beacon: 'How many times as far as a body a lantern is seen.',
  beaconMax: 'The furthest a lantern is seen from.',
  glow: 'How far a lantern lights the water around it.',
  burn: 'Energy a second a lantern burns while it shines in the dark.',
  darkSight: 'The share of its sight an eye keeps in total darkness. 1 lets sight ignore the dark.',
  ear: 'Ears work (1) or do nothing (0).',
  voice: 'Voices work (1) or do nothing (0).',
  callRange: 'How far a call carries.',
  callTicks: 'Ticks a call rings.',
  callCost: 'Energy a call costs.',
  grip: 'Grips work (1) or do nothing (0).',
  gripDiscount: 'How much less a builder with a grip pays for a piece.',
  gripReach: 'How much further off a builder with a grip can work.',
  carryCost: 'Energy a second it costs to hold a nutrient.',
  float: 'Floats work (1) or do nothing (0).',
  airRise: 'How high above the surface the lightest body settles.',
  airCarry: 'How much of the wind a body in the air takes on.',
  airLight: 'Light in the open air, against 1 at the water\'s surface.',
  airDrying: 'How much faster than on land the air dries a body.',
  root: 'Roots work (1) or do nothing (0).',
  rootGain: 'Energy a second a root of strength 1 draws from wet ground or a vent\'s plume.',
  rootRange: 'Roots this close share their ground.',
  rootDrink: 'How much a rooted body dries, against one standing loose.',
  rootHunger: 'How hungry a rooted body must be to start thinking of letting go.',
  rootPatience: 'Ticks of hunger before a rooted body lets go.',
  uprootTicks: 'Ticks a body that let go stays loose.',
  rootScatter: 'How many times as far a rooted parent casts its young.',
  lobe: 'Lobes work (1) or every being has the least mind (0).',
};

export class Params {
  readonly list: Param[] = [];
  private byName = new Map<string, Param>();
  private listeners = new Set<(p: Param) => void>();
  private saved: Record<string, Value> = {};
  private kept = new Set<string>();

  constructor(view: DishView, wayfarer: WayfarerControl, source: WorldSource) {
    try { this.saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, Value>; } catch { /* private mode, or nonsense */ }
    const root = document.documentElement;
    const css = (name: string, def: number, unit = '') => ({
      def,
      get: () => { const v = parseFloat(root.style.getPropertyValue(name)); return Number.isFinite(v) ? v : def; },
      set: (v: Value) => root.style.setProperty(name, `${v}${unit}`),
    });

    // ---- the panels
    this.add({ name: 'ui.opacity', type: 'number', min: 0.15, max: 1, step: 0.01, help: 'How solid the panels are. Lower lets more of the world show through.', ...css('--glass', 0.6) }, true);
    this.add({ name: 'ui.blur', type: 'number', min: 0, max: 24, step: 1, help: 'How much the world is blurred behind a panel, in pixels.', ...css('--glass-blur', 10, 'px') }, true);
    this.add({ name: 'ui.consoleHeight', type: 'number', min: 30, max: 92, step: 1, help: 'How much of the window the console takes, in hundredths of its height.', ...css('--console-height', 58, 'vh') }, true);

    // ---- drawing
    const r = view.renderer;
    this.add({ name: 'render.pixelRatio', type: 'number', min: 0.5, max: Math.max(2, Math.min(devicePixelRatio, 3)), step: 0.05, def: Math.min(devicePixelRatio, 2), help: 'Pixels drawn for each pixel of the page. Lower is faster and softer.', get: () => view.pixelRatio, set: (v) => { view.pixelRatio = v as number; } }, true);
    this.add({ name: 'render.autoResolution', type: 'bool', def: true, help: 'Draw fewer pixels while frames come slowly (under 50 a second), and more again when they are quick, never more than render.pixelRatio.', get: () => view.autoResolution, set: (v) => { view.autoResolution = v as boolean; } }, true);
    this.add({ name: 'render.shadows', type: 'bool', def: true, help: 'The sun casts shadows. Off is faster.', get: () => view.shadows, set: (v) => { view.shadows = v as boolean; } }, true);
    this.add({ name: 'render.exposure', type: 'number', min: 0.3, max: 2.5, step: 0.01, def: 1.05, help: 'How bright the whole picture is.', get: () => r.toneMappingExposure, set: (v) => { r.toneMappingExposure = v as number; } }, true);
    this.add({ name: 'render.bloom', type: 'number', min: 0, max: 2, step: 0.01, def: 0.42, help: 'How strongly bright things glow. 0 is no glow.', get: () => view.bloom.strength, set: (v) => { view.bloom.strength = v as number; } }, true);
    this.add({ name: 'render.bloomRadius', type: 'number', min: 0, max: 1.5, step: 0.01, def: 0.7, help: 'How far the glow spreads.', get: () => view.bloom.radius, set: (v) => { view.bloom.radius = v as number; } }, true);
    this.add({ name: 'render.bloomThreshold', type: 'number', min: 0, max: 1.5, step: 0.01, def: 0.92, help: 'How bright something must be before it glows.', get: () => view.bloom.threshold, set: (v) => { view.bloom.threshold = v as number; } }, true);

    // the parts of the look (look/look.ts), each from 0 (not drawn) to 1
    for (const p of Object.keys(wanted) as Part[]) {
      this.add({ name: `look.${p}`, type: 'number', min: 0, max: 1, step: 0.05, def: 1, help: PART_HELP[p], get: () => wanted[p], set: (v) => { wanted[p] = v as number; } }, true);
    }

    // ---- the Settings panel's values (the wayfarer keeps them itself)
    const s = wayfarer.settings;
    const setting = <K extends keyof Settings>(name: string, key: K, help: string, extra: Partial<Param> = {}) => {
      const def = DEFAULTS[key];
      this.add({
        name, help, def, type: typeof def === 'boolean' ? 'bool' : typeof def === 'number' ? 'number' : 'choice',
        get: () => s[key], set: (v) => { s[key] = v as Settings[K]; wayfarer.settingsChanged(); }, ...extra,
      });
    };
    setting('input.capture', 'capture', 'Look with the mouse without holding a button (click the world to capture it, Esc to free it).');
    setting('input.mouse', 'mouse', 'Mouse sensitivity.', { min: 0.2, max: 3, step: 0.1 });
    setting('input.stick', 'stick', 'Controller sensitivity.', { min: 0.2, max: 3, step: 0.1 });
    setting('input.invertY', 'invertY', 'Push forward to look down, pull back to look up.');
    setting('input.invertX', 'invertX', 'Swap looking left and right.');
    setting('input.sprintToggle', 'sprintToggle', 'Shift switches sprint on and off, instead of being held.');
    setting('sound.on', 'sound', 'Play the world\'s sound. It starts when you first click or press a key.');
    setting('sound.volume', 'volume', 'How loud everything is.', { min: 0, max: 1, step: 0.05 });
    setting('sound.music', 'music', 'How loud the score is.', { min: 0, max: 1, step: 0.05 });
    setting('sound.voices', 'voices', 'How loud the Emergents sing.', { min: 0, max: 1, step: 0.05 });
    setting('sound.nature', 'nature', 'How loud the wind and the sea are.', { min: 0, max: 1, step: 0.05 });
    setting('camera.framing', 'framing', 'Where the camera sits behind your body.', { choices: FRAMINGS });
    setting('camera.fov', 'fov', 'Field of view, in degrees.', { min: 35, max: 100, step: 1 });
    setting('camera.showAir', 'showAir', 'Draw the wind and rising air as streaks.');
    setting('ui.fps', 'showFps', 'Always show the frame rate, at the top of the window.');
    setting('ui.hud', 'hud', 'Show everything laid over the world: the panels, the frame rate, the aiming dot. Off leaves the world alone, for looking or for pictures. The H key switches it.');
    for (const p of PANELS) setting(`ui.${p.word}`, p.key, `Show the ${p.label}.`);

    // ---- the simulation
    const offline = () => (source.kind === 'local' ? undefined : 'the live world keeps its own pace');
    this.add({ name: 'sim.speed', type: 'number', min: 1, max: 64, step: 1, def: 1, help: 'Offline only: steps of the world for each real tick.', get: () => source.speed ?? 1, locked: offline,
      set: (v) => {
        source.speed = Math.round(v as number);
        (document.getElementById('speed') as HTMLSelectElement).value = String(source.speed); // the main panel's own choice, when it has that one
      },
    });
    const rules = () => (source.kind === 'local' ? undefined : 'the live world\'s rules are set on the server');
    for (const key of Object.keys(climate) as (keyof typeof climate)[]) {
      const def = climate[key];
      const whole = Number.isInteger(def) && def >= 5;
      this.add({
        name: `climate.${key}`, type: 'number', def, min: 0, max: def === 0 ? 1 : whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: CLIMATE_HELP[key] ?? '', get: () => climate[key], set: (v) => setClimate({ [key]: v as number }), locked: rules,
      });
    }
    for (const key of Object.keys(raftRules) as (keyof typeof raftRules)[]) {
      const def = raftRules[key];
      const whole = Number.isInteger(def) && def >= 4;
      this.add({
        name: `raft.${key}`, type: 'number', def, min: 0, max: whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: RAFT_HELP[key] ?? '', get: () => raftRules[key], set: (v) => setRaftRules({ [key]: v as number }), locked: rules,
      });
    }
    for (const key of Object.keys(organRules) as (keyof typeof organRules)[]) {
      const def = organRules[key];
      const whole = Number.isInteger(def) && def >= 4;
      this.add({
        name: `organ.${key}`, type: 'number', def, min: 0, max: whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: ORGAN_HELP[key] ?? '', get: () => organRules[key], set: (v) => setOrganRules({ [key]: v as number }), locked: rules,
      });
    }
    for (const key of Object.keys(mateRules) as (keyof typeof mateRules)[]) {
      const def = mateRules[key];
      const whole = Number.isInteger(def) && def >= 4;
      this.add({
        name: `mate.${key}`, type: 'number', def, min: 0, max: whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: MATE_HELP[key], get: () => mateRules[key], set: (v) => setMateRules({ [key]: v as number }), locked: rules,
      });
    }
    for (const key of Object.keys(voiceRules) as (keyof typeof voiceRules)[]) {
      const def = voiceRules[key];
      const whole = Number.isInteger(def) && def >= 4;
      this.add({
        name: `voice.${key}`, type: 'number', def, min: 0, max: whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: VOICE_HELP[key], get: () => voiceRules[key], set: (v) => setVoiceRules({ [key]: v as number }), locked: rules,
      });
    }
    for (const key of Object.keys(flightRules) as (keyof typeof flightRules)[]) {
      const def = flightRules[key];
      const whole = Number.isInteger(def) && def >= 4;
      this.add({
        name: `flight.${key}`, type: 'number', def, min: 0, max: whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: FLIGHT_HELP[key], get: () => flightRules[key], set: (v) => setFlightRules({ [key]: v as number }), locked: rules,
      });
    }
    for (const key of Object.keys(shapeRules) as (keyof typeof shapeRules)[]) {
      const def = shapeRules[key];
      const whole = Number.isInteger(def) && def >= 4;
      this.add({
        name: `shape.${key}`, type: 'number', def, min: 0, max: whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: SHAPE_HELP[key], get: () => shapeRules[key], set: (v) => setShapeRules({ [key]: v as number }), locked: rules,
      });
    }
    for (const key of Object.keys(petitionRules) as (keyof typeof petitionRules)[]) {
      const def = petitionRules[key];
      const whole = Number.isInteger(def) && def >= 4;
      this.add({
        name: `petition.${key}`, type: 'number', def, min: 0, max: whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: PETITION_HELP[key], get: () => petitionRules[key], set: (v) => setPetitionRules({ [key]: v as number }), locked: rules,
      });
    }
    for (const key of Object.keys(madeRules) as (keyof typeof madeRules)[]) {
      const def = madeRules[key];
      const whole = Number.isInteger(def) && def >= 4;
      this.add({
        name: `made.${key}`, type: 'number', def, min: 0, max: whole ? def * 4 : Math.max(1, def * 4), step: whole ? 1 : 0.01, soft: true,
        help: MADE_HELP[key], get: () => madeRules[key], set: (v) => setMadeRules({ [key]: v as number }), locked: rules,
      });
    }
  }

  /** `keep`: remember the value in this browser, and bring it back now if one was kept. */
  private add(p: Param, keep = false) {
    this.list.push(p);
    this.byName.set(p.name.toLowerCase(), p);
    if (!keep) return;
    this.kept.add(p.name);
    const v = this.saved[p.name];
    if (v === undefined || typeof v !== typeof p.def) return;
    try { p.set(this.clean(p, v)); } catch { /* a value from an older version */ }
  }

  find(name: string): Param | undefined {
    return this.byName.get(name.toLowerCase());
  }

  /** Names that start with, or failing that contain, the given text. */
  match(text: string): Param[] {
    const t = text.toLowerCase();
    const starts = this.list.filter((p) => p.name.toLowerCase().startsWith(t));
    return starts.length ? starts : this.list.filter((p) => p.name.toLowerCase().includes(t));
  }

  groups(): [string, Param[]][] {
    const out = new Map<string, Param[]>();
    for (const p of this.list) {
      const g = p.name.split('.')[0];
      if (!out.has(g)) out.set(g, []);
      out.get(g)!.push(p);
    }
    return [...out];
  }

  private clean(p: Param, v: Value): Value {
    if (p.type === 'number') {
      let n = Number(v);
      if (!Number.isFinite(n)) throw new Oops(`${p.name} needs a number`);
      if (p.min !== undefined) n = Math.max(p.min, n);
      if (p.max !== undefined && !p.soft) n = Math.min(p.max, n);
      return n;
    }
    if (p.type === 'bool') {
      if (typeof v === 'boolean') return v;
      const w = String(v).toLowerCase();
      if (['on', 'true', '1', 'yes'].includes(w)) return true;
      if (['off', 'false', '0', 'no'].includes(w)) return false;
      throw new Oops(`${p.name} is on or off`);
    }
    const choice = p.choices?.find((c) => c.toLowerCase() === String(v).toLowerCase());
    if (!choice) throw new Oops(`${p.name} is one of: ${p.choices?.join(', ')}`);
    return choice;
  }

  /** Change a dial. Throws with the reason if it can't be changed or the value makes no sense. */
  set(p: Param, v: Value): Value {
    const why = p.locked?.();
    if (why) throw new Oops(`${p.name} can't be changed here: ${why}`);
    const value = this.clean(p, v);
    p.set(value);
    if (this.kept.has(p.name)) {
      if (value === p.def) delete this.saved[p.name];
      else this.saved[p.name] = value;
      try { localStorage.setItem(STORE, JSON.stringify(this.saved)); } catch { /* private mode */ }
    }
    for (const f of this.listeners) f(p);
    return value;
  }

  reset(p: Param) {
    return this.set(p, p.def);
  }

  changed(p: Param): boolean {
    const v = p.get();
    return typeof v === 'number' ? Math.abs(v - (p.def as number)) > 1e-9 : v !== p.def;
  }

  onChange(f: (p: Param) => void) {
    this.listeners.add(f);
  }
}

/** A value as the console writes it. */
export function show(v: Value): string {
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
  return v;
}
