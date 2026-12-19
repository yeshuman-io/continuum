/** What the renderer and HUD need, whether the world lives in SpacetimeDB or in this tab. */
import type { Census, Genome, Piece } from '@sim';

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

export interface ChronicleView { tick: number; kind: string; text: string; beingId: number }

export interface StatView extends Census { tick: number }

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
  chronicle(): ChronicleView[]; // oldest first
  stats(): StatView[]; // oldest first
  reset(): void;
  setPaused(p: boolean): void;
  /** Offline mode only: simulation steps per real tick. */
  speed?: number;
}
