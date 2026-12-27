/**
 * What an Emergent is covered in, and what colours it: its skin genes made
 * into pigments. Animals are coloured by a few pigments laid over each other,
 * not painted one bright colour: a dark back, a pale belly, marks of dark or
 * pale pigment, and strong colour kept for what is meant to be seen. The
 * lineage's hue leans the whole skin its way, and shows in full in the
 * accents (light organs, display marks, the rim of an eye).
 */
import * as THREE from 'three';
import { coverOf, kindOf, layout, phenotypeAt, sanitize, sanitizeDisplay, SKIN_GENES, songOf, type Genome, type SkinGenes } from '@sim';
import { kinPigment, kinTint } from '../look/kin';
import { HIDES } from './hide';

function hash(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}

/** The genes as they are worn: kept to steps, so that close kin of one plan wear the very same skin and share one grown shape (see wardrobe.ts). */
const STEPS: Record<Exclude<keyof SkinGenes, 'cover'>, number> = { grain: 5, tone: 7, warm: 7, rich: 4, figure: 5, gloss: 4, fuzz: 4 };
function worn(genome: Genome): SkinGenes {
  const g = genome.skin ?? sanitize(structuredClone(genome)).skin!;
  return Object.fromEntries(SKIN_GENES.map((k) => [k, k === 'cover' ? g.cover : step(g[k], STEPS[k])])) as unknown as SkinGenes;
}

/** Earth pigments, cold to warm, as painters and animals both have them. */
const EARTHS = ['#39444c', '#4d5a50', '#5a5c37', '#77703f', '#927040', '#8c5a2f', '#743b24', '#4e2a22'].map((c) => new THREE.Color(c));

export interface Pigments {
  back: THREE.Color; belly: THREE.Color; mark: THREE.Color; accent: THREE.Color; lip: THREE.Color; horn: THREE.Color; hornTip: THREE.Color; iris: THREE.Color; irisRim: THREE.Color; flesh: THREE.Color; leaf: THREE.Color; leafBack: THREE.Color;
}

export interface Skin {
  genes: SkinGenes; hide: number; pigments: Pigments;
  /** How often the covering's square repeats in a metre of body. */
  scale: number;
  /** How strongly the covering's relief stands out. */
  relief: number;
  wet: number;
  /** 0 none .. 1 long hair. */
  hair: number;
  /** How many lights it carries in its skin for the dark, 0..1. */
  lights: number;
  /** Relief worked into the body's shape: 0..1 each. */
  folds: number; crest: number; ribs: number;
}

const mix = (a: THREE.Color, b: THREE.Color, k: number) => a.clone().lerp(b, k);
const hsl = (h: number, s: number, l: number) => new THREE.Color().setHSL(((h % 1) + 1) % 1, Math.min(1, s), Math.min(1, l));

const step = (v: number, n: number) => Math.round(v * n) / n;

export function skin(genome: Genome): Skin {
  const g = worn(genome), display = genome.display ?? sanitizeDisplay(undefined, genome.hue), song = songOf(genome).phrase.map((v) => step(v, 3)), kinHue = kinTint(step(genome.hue, 48));
  const at = g.warm * (EARTHS.length - 1), i = Math.min(EARTHS.length - 2, Math.floor(at));
  const earth = mix(EARTHS[i]!, EARTHS[i + 1]!, at - i), kin = kinPigment(step(genome.hue, 48));
  const back = mix(earth, kin, 0.3 + 0.45 * g.rich).multiplyScalar(1.35 - 1.0 * g.tone);
  // the belly: the same skin with most of its pigment left out
  const belly = mix(mix(back, new THREE.Color('#cdb894'), 0.62), new THREE.Color('#d8c9b4'), 0.25);
  const pale = display.pattern[3] > 0.5;
  const mark = pale ? mix(new THREE.Color('#d9c79a'), kin, 0.2) : mix(new THREE.Color('#16100c'), kin, 0.08);
  const accent = mix(hsl(kinHue + 0.02 * (g.warm - 0.5), 0.7, 0.42), kin, 0.35);
  const horn = mix(new THREE.Color('#3a2e24'), new THREE.Color('#a08a68'), g.grain);
  const leafHue = 0.2 + 0.05 * (g.figure - 0.5) + 0.12 * Math.sin(kinHue * Math.PI * 2);
  const irises = ['#c98a1e', '#b9571a', '#8f9a3a', '#5f8f8a', '#d8b45a', '#7a4a22'];
  const iris = mix(new THREE.Color(irises[Math.floor(display.pattern[1] * 5.99)]!), accent, 0.2);
  const small = 1 / Math.min(1, Math.max(0.45, phenotypeAt(genome, Infinity).span / 3)); // a small body wears finer scales
  const cover = coverOf(g);
  return {
    genes: g, hide: HIDES.indexOf(cover),
    pigments: {
      back, belly, mark, accent, horn, iris,
      hornTip: mix(horn, new THREE.Color('#d8c8a4'), 0.55), irisRim: iris.clone().multiplyScalar(0.28),
      lip: mix(mix(back, new THREE.Color('#5a2a26'), 0.45), belly, 0.15), flesh: new THREE.Color('#7a2a28'),
      // what feeds on light is green, or gold, or wine: never quite the lineage's own colour
      leaf: mix(hsl(leafHue, 0.5, 0.2), earth, 0.2), leafBack: mix(hsl(leafHue - 0.03, 0.4, 0.23), earth, 0.25),
    },
    scale: small * (cover === 'plates' ? 0.8 : cover === 'fibre' ? 1.5 : cover === 'pores' ? 1.6 : 0.95) * (1.6 - g.grain),
    relief: cover === 'pores' ? 0.35 : cover === 'chitin' ? 0.5 : cover === 'fibre' ? 0.6 : 1,
    wet: cover === 'pores' || cover === 'warts' ? 0.35 + 0.65 * g.gloss : cover === 'chitin' ? 0.5 + 0.4 * g.gloss : 0.35 * g.gloss,
    hair: cover === 'fibre' ? 0.25 + 0.75 * g.fuzz : 0,
    lights: 0.25 + 0.75 * display.ornament,
    folds: 0.25 + 0.75 * song[2], crest: Math.max(0, step(display.ornament, 4) * 1.2 - 0.1), ribs: 0.25 + 0.75 * song[3],
  };
}

const keys = new WeakMap<Genome, (string | undefined)[]>();
/** What a genome's body at a stage is known by: two that grow the same parts in the same skin have the same key, and one grown shape does for both. */
export function shapeKey(genome: Genome, stage: number): string {
  let known = keys.get(genome);
  if (!known) keys.set(genome, known = []);
  if (known[stage]) return known[stage]!;
  const k = skin(genome), near = (v: unknown) => (typeof v === 'number' ? Math.round(v * 50) : v), color = (c: THREE.Color) => c.getHexString();
  const parts = layout(genome, stage), text = JSON.stringify([parts, parts.map((p) => kindOf(p.role)?.look), Object.values(k.pigments).map(color), k.folds, k.crest, k.ribs, k.genes.figure, k.genes.grain, k.genes.warm, k.genes.tone, k.hide], (_, v) => near(v));
  const r = hash(text);
  return (known[stage] = `${stage}-${Math.floor(r() * 2 ** 32).toString(36)}${Math.floor(r() * 2 ** 32).toString(36)}`);
}
