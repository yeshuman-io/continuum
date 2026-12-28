/**
 * How an animal carries itself. The rules grow every part straight off one
 * round core, which on legs reads as a face painted on an egg. What walks has
 * its weight slung between shoulders and hips, and a head held clear of its
 * chest, so here a two-sided walker's parts are moved to where such a body has
 * them. Only the look moves: what the parts do, and what the rules see, does not.
 */
import type { Genome, PlacedPart, Vec3 } from '@sim';

export interface Carriage {
  parts: PlacedPart[];
  /** How far each part has been moved from where the rules put it. */
  moved: Vec3[];
  /** A walker's build, in sizes of its core: how far its shoulders and hips are from its middle, how long its tail is (0 where a tail has grown already). */
  build?: { chest: number; hips: number; neck: number; tail: number };
  /** The heads it carries on a neck. */
  heads: Set<number>;
}

const level = (d: Vec3, k: number): Vec3 => {
  const v: Vec3 = [d[0] * (1 - k), d[1] * (1 - k), d[2] * (1 - k) + k], l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export function carriage(genome: Genome, grown: PlacedPart[], genes: { warm: number; figure: number; grain: number }): Carriage {
  const core = grown[0], stays: Carriage = { parts: grown, moved: grown.map((): Vec3 => [0, 0, 0]), heads: new Set() };
  const legs = grown.map((_, i) => i).filter((i) => grown[i]!.role === 'leg' && grown[i]!.parent === 0 && grown[i]!.dir[1] < 0.25);
  if (!core || genome.body.sides !== 2 || !legs.length) return stays;

  const S = core.size, parts = grown.map((p) => ({ ...p })), moved = stays.moved, heads = new Set<number>(), stalks = new Set<number>();
  // legs that stand level with each other are one pair; the pairs are shared out from the shoulders to the hips
  const row = (i: number) => Math.round((grown[i]!.pos[2] / S) * 8), rows = [...new Set(legs.map(row))].sort((a, b) => b - a);
  const long = rows.length > 1 ? 0.5 + 0.16 * genes.figure : 0.34 + 0.12 * genes.figure;
  const build = { chest: long * 0.82, hips: long, neck: 0.16 + 0.5 * genes.warm ** 1.5, tail: grown.some((p) => p.role === 'flagellum') ? 0 : 0.55 + 1.1 * (1 - genes.grain) };

  /** The head an eye of the trunk goes to: the nearest that is carried. */
  const near = (p: PlacedPart) => grown.map((_, i) => i).filter((i) => grown[i]!.role === 'mouth' && grown[i]!.parent === 0 && grown[i]!.dir[2] > 0.2)
    .sort((a, b) => Math.hypot(...grown[a]!.pos.map((x, k) => x - p.pos[k]!)) - Math.hypot(...grown[b]!.pos.map((x, k) => x - p.pos[k]!)))[0];

  // heads first, since eyes go to them
  const order = grown.map((_, i) => i).sort((a, b) => Number(grown[b]!.role === 'mouth' && grown[b]!.parent === 0) - Number(grown[a]!.role === 'mouth' && grown[a]!.parent === 0) || a - b);
  for (const i of order) {
    const p = grown[i]!, head = p.role === 'eye' && p.parent === 0 ? near(p) : undefined;
    if (i === 0) continue;
    if (p.parent !== 0) {
      moved[i] = [...moved[p.parent]!]; // what hangs off a part goes where it goes
      const on = grown[p.parent]!;
      if (p.role === 'eye' && on.role === 'eye' && p.chain === on.chain && stalks.has(p.parent)) {
        // a chain of eyes stands up from the head as a stalk, and the eye at its end looks out to its side
        stalks.add(i);
        const out = Math.sign(p.side) || 0, k = 0.42 * p.size, at = parts[p.parent]!.pos;
        parts[i]!.dir = p.seg === p.len - 1 ? level([out * 0.95, 0.3, 0], 0.3) : level([out * 0.35, 0.93, 0], 0.05);
        moved[i] = [at[0] + out * 0.35 * k - p.pos[0], at[1] + 0.9 * k - p.pos[1], at[2] - p.pos[2]];
      }
    }
    else if (head !== undefined) {
      const h = parts[head]!;
      if (p.chain >= 0) stalks.add(i);
      moved[i] = [h.pos[0] - p.pos[0] + Math.sign(Math.round(p.dir[0] * 5)) * 0.2 * h.size, h.pos[1] - p.pos[1] + 0.15 * h.size, h.pos[2] - p.pos[2] - 0.12 * h.size];
    }
    else if (p.role === 'leg' && legs.includes(i)) {
      const k = rows.indexOf(row(i)), z = rows.length > 1 ? build.chest * 0.9 - (k / (rows.length - 1)) * (build.chest * 0.9 + build.hips * 0.86) : -0.08;
      moved[i] = [-0.1 * p.pos[0], 0.04 * S, z * S - p.pos[2]];
    } else if (p.role === 'mouth' && p.dir[2] > 0.2) {
      heads.add(i);
      moved[i] = [-0.25 * p.pos[0], (0.3 + 0.75 * build.neck) * S - 0.55 * p.pos[1], (build.chest + 0.12 + 0.6 * build.neck) * S];
      parts[i]!.dir = level(p.dir, 0.7);
      if (p.size > 0.62 * S) parts[i]!.size = (0.62 + 0.3 * (1 - Math.exp(-(p.size / S - 0.62)))) * S; // no head outgrows the chest that carries it
    } else {
      const ahead = p.pos[2] > 0 ? build.chest : build.hips;
      moved[i] = [-0.12 * p.pos[0], 0, 0.8 * ahead * p.pos[2]];
    }
    const m = moved[i]!;
    parts[i]!.pos = [p.pos[0] + m[0], p.pos[1] + m[1], p.pos[2] + m[2]];
  }
  return { parts, moved, build, heads };
}
