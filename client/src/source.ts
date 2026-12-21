/** What the renderer and HUD need, whether the world lives in SpacetimeDB or in this tab. */
import type { ActKind, Bond, Census, Cry, Design, FlightState, Genome, Goal, Grant, Known, Made, Need, PetitionStatus, Piece, Place, Site, Thought } from '@sim';

export interface BeingView {
  id: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  energy: number;
  age: number;
}

export interface LineageView {
  beingId: number;
  parentId: number;
  generation: number;
  born: number;
  genome: Genome;
}

export interface FoodView { id: number; x: number; y: number; z: number }

/** A building piece: free-form position, rotation and size (see sim/build.ts). */
export type PieceView = Piece;

/** A planned structure: a recipe, where it stands and how far along it is (see sim/recipe.ts). */
export type SiteView = Site;

/** A plan a being worked out on purpose, or is still thinking about (see sim/design.ts). */
export type DesignView = Design;

/** A bond between two beings: offspring that stayed joined to its parent (see sim/raft.ts). */
export type BondView = Bond;

/** What a being remembers and has set out to do (see sim/mind.ts). In live mode it can lag the being by some seconds. */
export interface MindView { places: Place[]; goal?: Goal }

/** A question a being put to a mind outside the tick, and the answer that stands (see sim/mind.ts). */
export type ThoughtView = Thought;

/** A kind of organ the world was granted (see sim/petition.ts). */
export type GrantView = Grant;

/** A petition to the higher system, as the world keeps it (see sim/petition.ts): where it was made, what for, and how it was answered. */
export interface PetitionView {
  id: number; tick: number; beingId: number; hue: number; generation: number;
  siteId: number; x: number; z: number;
  need: Need; status: PetitionStatus; answer: string; mind: string; grantId: number; times: number;
}

/** A Made: a structure that walks (see sim/made.ts). In live mode it is where its row last said; the renderer smooths it. */
export type MadeView = Made;

export interface ChronicleView { tick: number; kind: string; text: string; beingId: number }

export interface StatView extends Census { tick: number }

/** A player's body in the world (see sim/wayfarer.ts). */
export interface WayfarerView {
  id: string;
  x: number; y: number; z: number;
  yaw: number;
  hue: number;
  /** Index into FORMS: stride, swim, glide, fall. */
  form: number;
  shine: boolean;
  /** This client's own. */
  mine: boolean;
}

/** Where this client's wayfarer is, as reported to the world. */
export type WayfarerReport = Omit<WayfarerView, 'id' | 'mine'>;

export interface WorldSource {
  readonly kind: 'live' | 'local';
  readonly label: string;
  tick(): number;
  ventPhase(): number;
  paused(): boolean;
  beings(): Iterable<BeingView>;
  being(id: number): BeingView | undefined;
  lineage(id: number): LineageView | undefined;
  food(): Iterable<FoodView>;
  pieces(): Iterable<PieceView>;
  sites(): Iterable<SiteView>;
  designs(): Iterable<DesignView>;
  bonds(): Iterable<BondView>;
  /** What this being remembers and wants, if anything is known of it. */
  mind(id: number): MindView | undefined;
  /** This being's latest question to a mind outside the tick, if it is still on record. */
  thought(id: number): ThoughtView | undefined;
  /** The kinds the world was granted, live and faded, oldest first. */
  grants(): readonly GrantView[];
  /** Petitions on record: open, lately answered, and the asks beyond the grammar. */
  petitions(): Iterable<PetitionView>;
  /** The Made standing in the world. */
  made(): Iterable<MadeView>;
  chronicle(): ChronicleView[]; // oldest first
  stats(): StatView[]; // oldest first
  reset(): void;
  setPaused(p: boolean): void;
  /** Players' bodies in the world, this client's own included once it has reported. */
  wayfarers(): Iterable<WayfarerView>;
  /** Tell the world where this client's wayfarer is. */
  wander(at: WayfarerReport): void;
  /** Ask the world to carry out one of the wayfarer's acts at a place (`target`: a being, or a stone shape). */
  act(kind: ActKind, x: number, y: number, z: number, target: number): void;
  /** Offline mode only: the calls ringing now (see sim/organs.ts). The live world keeps them in memory on the server, so it has none to show. */
  calls?(): Iterable<Cry>;
  /** Offline mode only: the individuals this being knows, who fed it and who it saw eat its kin (see sim/voices.ts). The live world keeps them in memory on the server. */
  known?(id: number): readonly Known[];
  /** Offline mode only: the energy in the nutrient this being's grip holds, if it holds one. */
  held?(id: number): number | undefined;
  /** Offline mode only: what this being is doing in the air, if it is up there, and how it is banked (see sim/flight.ts). The live world works it out from where beings are. */
  flight?(id: number): { state: FlightState; roll: number } | undefined;
  /** Offline mode only: simulation steps per real tick. */
  speed?: number;
  /** Offline mode only: what the simulation has cost this tab so far: the total time spent stepping it (ms), over how many real ticks. */
  cost?(): { ms: number; steps: number };
}
