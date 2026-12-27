/**
 * How strongly each part of the look is drawn, and the few values that every
 * part shares. Each is a uniform: the shaders hold these very objects, so a
 * dial turned in the console shows on the next frame.
 *
 * At 0 a part draws nothing and costs next to nothing.
 */
import * as THREE from 'three';

const part = (value: number) => ({ value });

/** The parts, as drawn on this frame: what the dials ask for, less whatever the graphics card can't keep up with. */
export const look = {
  /** A lower, warmer sun with deeper shade. */
  light: part(1),
  /** Beams through gaps: trees and rocks by day, moving curtains under the sea. */
  shafts: part(1),
  /** Air that thickens with distance and lies in the valleys; under the sea, water that takes the light. */
  haze: part(1),
  /** Clouds with body, and the milky way. */
  sky: part(1),
  /** Shade where things meet. */
  contact: part(1),
  /** Rock, cracks, pebbles and lichen on the land. */
  ground: part(1),
  /** Long swells, light through the crests, foam. */
  water: part(1),
  /** Living light in the sea at night. */
  glowSea: part(1),
  /** Grass, kelp and stones. */
  cover: part(1),
  /** Dust in the sun, fireflies, specks falling through the sea. */
  motes: part(1),
  /** Far-off flocks and shoals. */
  flocks: part(1),
  /** Full detail on the Emergents nearest you (creature/wardrobe.ts). */
  flesh: part(1),
  /** Skin that light gets into. */
  skin: part(1),
  /** What is behind an Emergent you have picked goes soft. */
  lens: part(1),
  /** Colour, contrast and a little shade at the edges, like film. */
  film: part(1),
};
export type Part = keyof typeof look;

/** What the dials ask for. */
export const wanted: Record<Part, number> = Object.fromEntries(Object.keys(look).map((k) => [k, 1])) as Record<Part, number>;

export const PART_HELP: Record<Part, string> = {
  light: 'A lower, warmer sun with deeper shade. 0 is the high, even sun.',
  shafts: 'Beams of light through gaps, and curtains of it under the sea.',
  haze: 'Air that thickens with distance and lies in the valleys.',
  sky: 'Clouds with body, and the milky way. 0 is flat clouds.',
  contact: 'Soft shade where things meet the ground and each other.',
  ground: 'Rock, cracks, pebbles and lichen on the land.',
  water: 'Long swells with light through their crests. 0 is a flat sea.',
  glowSea: 'Living light in the sea at night.',
  cover: 'Grass, kelp and stones near you.',
  motes: 'Dust in the sun, fireflies at night, specks falling through the sea.',
  flocks: 'Far-off flocks and shoals. They are scenery, not Emergents.',
  flesh: 'Full detail on the few Emergents nearest you: scales, folds, eyes, claws. Lower is fewer of them.',
  skin: 'Emergents\' skin lets light in, shifts colour at its edges and has a grain.',
  lens: 'What is behind an Emergent you have picked goes soft when you are close to it.',
  film: 'Colour and contrast like film.',
};

/**
 * What is given up, dearest first, when frames still come slowly at the lowest
 * resolution: a part is drawn while `detail` is at least its number here.
 */
const NEEDS: Record<Part, number> = { light: 0, haze: 0, film: 0, sky: 0, motes: 0, flocks: 0, flesh: 1, skin: 1, cover: 1, glowSea: 1, shafts: 1, water: 1, ground: 1, contact: 2, lens: 2 };
export const MAX_DETAIL = 2;

/** Bring what is drawn toward what is asked for, so that nothing pops. */
export function settleLook(detail: number, dt: number) {
  const k = 1 - Math.exp(-dt * 3);
  for (const p of Object.keys(look) as Part[]) {
    const goal = detail >= NEEDS[p] ? wanted[p] : 0, now = look[p];
    now.value = Math.abs(goal - now.value) < 0.004 ? goal : now.value + (goal - now.value) * k;
  }
}

/** The state of the world the shaders share, set once a frame. */
export const world = {
  time: { value: 0 },
  sun: { value: new THREE.Vector3(-0.55, 0.4, -0.73).normalize() },
  glow: { value: new THREE.Color(1.0, 0.86, 0.62) },
  haze: { value: new THREE.Color(0.62, 0.66, 0.74) },
  day: { value: 1 },
  warm: { value: 0 },
  /** The eye, from above (x, z), and whoever is walking through the grass. */
  eye: { value: new THREE.Vector2() },
  walker: { value: new THREE.Vector3(0, -1000, 0) },
  /** 1 with the eye in the air, less under the sea: how much a body shines at its edges. */
  dry: { value: 1 },
  /** Where the fine part of the sea's surface is centred (x, z). */
  centre: { value: new THREE.Vector2() },
  /** A ring of light crossing the sea: centre x, z, radius, strength. */
  wave: { value: new THREE.Vector4(0, 0, 0, 0) },
};
