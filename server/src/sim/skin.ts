/**
 * Skin genes: what a body is covered in, and what a covering is good for.
 *
 * Until these, a body's skin was made up by the client from its body plan, so hides changed
 * by accident and could not be inherited, chosen or lost. Now a lineage's skin drifts, crosses
 * and is selected like the rest of it.
 *
 * What a hide does (all of it slight, on top of what armour and shape do):
 *  - on dry land and in the air, a scaly, plated or hairy skin holds its water; a wet one loses it;
 *  - on the cold heights hair keeps a body warm, the longer the better, and so does a dark skin a little;
 *  - in the water hair drags and holds damp, so it costs; a smooth or slick skin costs nothing.
 */
import { gauss, mulberry32 } from './rng';

/** Heritable, each 0..1. */
export interface SkinGenes {
  /** Which kind of covering (see COVERS). */
  cover: number;
  /** How large its scales, beads or plates are. */
  grain: number;
  /** Pale to dark. */
  tone: number;
  /** Cold greys and olives to warm ochres and rusts. */
  warm: number;
  /** How rich its colour is. */
  rich: number;
  /** Which figure its marks make: blotches, spots, rings, stripes, bands. */
  figure: number;
  /** Dry to wet. */
  gloss: number;
  /** How long its hair is, if it has any. */
  fuzz: number;
}

/** The coverings, in the order the gene runs through them: a lineage passes through the ones between. */
export const COVERS = ['pores', 'leather', 'warts', 'beads', 'scales', 'plates', 'chitin', 'fibre'] as const;
export type Cover = (typeof COVERS)[number];
export const coverOf = (s: Pick<SkinGenes, 'cover'>): Cover => COVERS[Math.min(COVERS.length - 1, Math.max(0, Math.floor(s.cover * COVERS.length)))]!;

export const SKIN_GENES = ['cover', 'grain', 'tone', 'warm', 'rich', 'figure', 'gloss', 'fuzz'] as const satisfies readonly (keyof SkinGenes)[];
/** How far each gene drifts at a birth, for a mutation rate of a half. The covering itself is the slowest to change. */
const DRIFT: SkinGenes = { cover: 0.05, grain: 0.09, tone: 0.09, warm: 0.07, rich: 0.09, figure: 0.09, gloss: 0.09, fuzz: 0.1 };

const reflect = (x: number) => { const y = Math.abs(x) % 2; return y > 1 ? 2 - y : y; };
/** Three places are more than an eye can tell, and keep the genome short. */
const short = (x: number) => Math.round(x * 1000) / 1000;

/** A skin made up from a word, for a genome from before skins had genes: the same word always makes the same skin. */
export function skinFrom(word: string): SkinGenes {
  let h = 2166136261;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 16777619);
  const rng = mulberry32(h >>> 0);
  return Object.fromEntries(SKIN_GENES.map((k) => [k, short(rng())])) as unknown as SkinGenes;
}

/** A skin from any source, clamped; what is missing is filled in from `word`. */
export function sanitizeSkin(s: Partial<SkinGenes> | undefined, word: () => string): SkinGenes {
  if (s && SKIN_GENES.every((k) => typeof s[k] === 'number' && s[k]! >= 0 && s[k]! <= 1)) {
    return Object.fromEntries(SKIN_GENES.map((k) => [k, s[k]])) as unknown as SkinGenes;
  }
  const made = skinFrom(word());
  for (const k of SKIN_GENES) {
    const v = Number(s?.[k] ?? NaN);
    if (Number.isFinite(v)) made[k] = short(Math.min(1, Math.max(0, v)));
  }
  return made;
}

/** The skin of a young one. `rate` is the genome's mutation rate; `seed` any number of its own (it draws from its own stream, so the world's does not shift). */
export function mutateSkin(s: SkinGenes, rate: number, seed: number): SkinGenes {
  const rng = mulberry32(Math.floor(seed * 4294967296) >>> 0);
  const out = { ...s };
  for (const k of SKIN_GENES) out[k] = short(reflect(s[k] + gauss(rng) * DRIFT[k] * rate * 2));
  return out;
}

/** What each covering does to how fast a body dries out... */
const DRIES: Record<Cover, number> = { pores: 1.2, leather: 0.9, warts: 1.1, beads: 0.85, scales: 0.72, plates: 0.75, chitin: 0.75, fibre: 0.85 };

/** How fast this skin loses water on land, against a bare one (1). */
export const skinDries = (s: SkinGenes) => DRIES[coverOf(s)] * (0.9 + 0.2 * s.gloss);
/** How much of the cold of the heights gets through this skin, 0..1. */
export const skinChills = (s: SkinGenes) => (coverOf(s) === 'fibre' ? 0.75 - 0.4 * s.fuzz : 1) * (1.05 - 0.1 * s.tone);
/** How many times its usual upkeep a body pays in the water for the skin it wears. */
export const skinDrags = (s: SkinGenes) => (coverOf(s) === 'fibre' ? 1 + 0.12 * s.fuzz : 1);

const COVER_WORDS: Record<Cover, string> = {
  pores: 'bare, smooth skin', leather: 'creased leather', warts: 'warty skin', beads: 'beaded skin', scales: 'scales', plates: 'horny plates', chitin: 'a hard shell', fibre: 'hair',
};
/** A hide in a few words, for the inspector. */
export function describeSkin(s: SkinGenes): string {
  const cover = coverOf(s), size = cover === 'fibre' ? (s.fuzz > 0.66 ? 'long ' : s.fuzz < 0.33 ? 'short ' : '') : cover === 'scales' || cover === 'plates' || cover === 'beads' ? (s.grain > 0.66 ? 'large ' : s.grain < 0.33 ? 'fine ' : '') : '';
  const tone = s.tone > 0.66 ? 'dark' : s.tone < 0.33 ? 'pale' : 'mid-toned', hue = s.warm > 0.66 ? 'rust' : s.warm > 0.4 ? 'ochre' : s.warm > 0.2 ? 'olive' : 'slate';
  return `${size}${COVER_WORDS[cover]}, ${tone} ${hue}${s.gloss > 0.66 ? ', slick' : ''}`;
}
