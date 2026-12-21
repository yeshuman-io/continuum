/**
 * Granted kinds of organ (see petition.ts): the world's rules as data.
 *
 * When the higher system grants a petition, it adds a new kind of organ to the world. The kind is
 * not new code: it is a name, a look (hints for the renderer) and an effect built from a small menu
 * of primitives, each of which hooks into a rule that already exists (the cold of the heights, the
 * drying of the land, the dark of the deep, the light, the structures, a bite...). A kind lives in
 * one of `MAX_GRANTS` slots, and a part whose role is a slot's role (`g0`..`g11`) is an organ of
 * that kind. Any lineage's mutation may turn a part into a granted kind (selection decides what
 * becomes of it). A slot with no kind in it is inert: its parts are flesh and nothing more.
 *
 * This file has no imports, so the body grammar (grow.ts) and the phenotype (genome.ts) can read
 * the registry without a cycle. The registry is the module's: one world per module (the server's,
 * the browser's offline world, one test file's), set from the world's grants by `setGrantKinds`.
 */

/** The menu: what a granted organ can do. Each hooks into a rule the world already has. */
export const PRIMITIVES = ['vent', 'dark', 'shade', 'warm', 'moist', 'stone', 'scent', 'sting', 'buoy'] as const;
export type Primitive = (typeof PRIMITIVES)[number];

/** How many kinds can be granted and live at once: one slot each. */
export const MAX_GRANTS = 12;
export const GRANT_ROLES = ['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9', 'g10', 'g11'] as const;
export type GrantRole = (typeof GRANT_ROLES)[number];
const SLOT_OF: Record<string, number> = Object.fromEntries(GRANT_ROLES.map((r, i) => [r, i]));
/** The slot a role names, or -1 if it is not a granted role. */
export const slotOf = (role: string): number => SLOT_OF[role] ?? -1;
export const isGrantRole = (role: unknown): role is GrantRole => typeof role === 'string' && role in SLOT_OF;

/** What a granted organ looks like: hints for the renderer (client/src/bodies.ts). */
export const GRANT_FORMS = ['spike', 'frond', 'bulb', 'ridge', 'whorl', 'veil'] as const;
export type GrantForm = (typeof GRANT_FORMS)[number];
export interface Look {
  /** Its colour, 0..1 on the hue circle: its own, not the bearer's lineage's. */
  hue: number;
  form: GrantForm;
  /** How brightly it glows, 0..1. */
  glow: number;
}

/** A kind of organ the world was granted. */
export interface GrantKind {
  /** The grant's id (the `grant` table's key) and the slot it lives in. */
  id: number;
  slot: number;
  primitive: Primitive;
  /** How strong it is per unit of part area (0.5..1.5). */
  power: number;
  /** What it costs to keep, a second, per unit of its strength. */
  upkeep: number;
  name: string;
  look: Look;
}

/** For each primitive: what it does in a few words, what it costs to keep at power 1 (energy a second per unit of strength), and the look the rules give it. */
export const PRIMITIVE_INFO: Record<Primitive, { does: string; upkeep: number; form: GrantForm; hue: number }> = {
  vent: { does: 'draws energy from the minerals of a living vent\'s plume, in the dark water', upkeep: 0.4, form: 'whorl', hue: 0.04 },
  dark: { does: 'sees in the dark as eyes see in the light', upkeep: 0.12, form: 'bulb', hue: 0.6 },
  shade: { does: 'lets light organs work in dim water and in a neighbour\'s shade', upkeep: 0.3, form: 'frond', hue: 0.22 },
  warm: { does: 'keeps out the cold of the heights', upkeep: 0.2, form: 'ridge', hue: 0.08 },
  moist: { does: 'keeps a body from drying out on land and in the air', upkeep: 0.2, form: 'veil', hue: 0.5 },
  stone: { does: 'draws energy from the stone of the structures it touches', upkeep: 0.3, form: 'ridge', hue: 0.12 },
  scent: { does: 'smells food far beyond sight', upkeep: 0.15, form: 'frond', hue: 0.8 },
  sting: { does: 'stings what bites it, and makes it harder to take', upkeep: 0.3, form: 'spike', hue: 0.95 },
  buoy: { does: 'holds a body up in the water without gas', upkeep: 0.1, form: 'bulb', hue: 0.55 },
};

/**
 * The effects of the primitives, per unit of strength (the sum over a body's parts of the kind's
 * power × the part's size²; a part of size 0.5 at power 1 gives 0.25). Shared by the phenotype,
 * the tick and the tests.
 */
export const PERK = {
  /** vent: energy a second at the heart of a living plume, in the dark. */
  ventGain: 1.2,
  /** dark, warm, moist, shade: this much strength gives the full effect... */
  full: 0.3,
  /** ...and warm, moist hold back at most this share of the cold and the drying. */
  most: 0.9,
  /** stone: energy a second while touching a structure. */
  stoneGain: 1,
  /** scent: how much further than sight the full strength smells food. */
  scentRange: 16,
  /** sting: each unit of strength makes a body this many times harder to take... */
  stingGuard: 2,
  /** ...and takes this much energy from a hunter that bites it all the same. */
  stingHurt: 30,
  /** buoy: each unit of strength takes this much off a body's density, down to `buoyFloor` (never light enough to fly). */
  buoyLift: 1.2,
  buoyFloor: 0.6,
};

/** A body's strength in each primitive (only those it has). */
export type Perks = Partial<Record<Primitive, number>>;

/** The world's granted kinds, by slot. */
export const grantKinds: (GrantKind | undefined)[] = new Array(MAX_GRANTS).fill(undefined);
/** Roles of the slots that hold a kind: what a mutation may turn a part into. */
export const liveGrantRoles: GrantRole[] = [];
/** Set by `setPetitionRules` (petition.ts): whether petitions are on, and how often a mutation picks each granted kind. */
export const grantDials = { on: 1, spread: 0.15 };

/** Set the world's granted kinds (all of them: slots not named are emptied). */
export function setGrantKinds(kinds: readonly GrantKind[]): void {
  grantKinds.fill(undefined);
  for (const k of kinds) if (k.slot >= 0 && k.slot < MAX_GRANTS) grantKinds[k.slot] = k;
  liveGrantRoles.length = 0;
  grantKinds.forEach((k, i) => { if (k) liveGrantRoles.push(GRANT_ROLES[i]); });
}

/** The kind a role names, if it is a granted role whose slot holds one. */
export const kindOf = (role: string): GrantKind | undefined => {
  const i = SLOT_OF[role];
  return i === undefined ? undefined : grantKinds[i];
};
