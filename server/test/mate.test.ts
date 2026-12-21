/**
 * Mates and taste: crossover, who pairs with whom, what each pays, and the dial.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  appeal, blendHue, courting, courtTarget, createWorld, crossBody, crossover, decodeGenome, encodeGenome, express, grow, hueDistance, MATE_DEFAULT, MAX_BODY_NODES, MAX_PARTS,
  matesOf, mateRules, mulberry32, mutate, nodesOf, partsOf, phenotypeAt, primordialGenome, resetMateRules, sanitize, setClimate, setMateRules, shareOf, step,
  waitOf, type Display, type Genome, type PartNode, type World,
} from '../src/sim/index';

afterEach(() => resetMateRules());

const bestiary = JSON.parse(readFileSync(new URL('../../docs/world/bestiary.json', import.meta.url), 'utf8')).bodies as { name: string; body: PartNode }[];

/** A plain display: this pattern worn this boldly, this pattern and boldness liked, this choosy. */
const display = (pattern: number, ornament: number, taste: number, bold: number, choosy = 0): Display => ({
  pattern: [pattern, pattern, pattern, pattern], ornament, taste: [taste, taste, taste, taste], bold, choosy,
});

/** A grown, long-lived first cell that is ready to divide, with these genes. */
function genome(seed: number, patch: { hue?: number; mate?: number; display?: Display } = {}): Genome {
  const g = primordialGenome(mulberry32(seed));
  g.lifespan = 6000;
  g.behaviour.splitAt = 0.35;
  g.behaviour.mate = patch.mate ?? 1;
  g.behaviour.adhesion = 0; // (the young drift free, so nothing but mating is in play)
  if (patch.hue !== undefined) g.hue = patch.hue;
  if (patch.display) g.display = patch.display;
  return sanitize(g);
}

/** An empty sea with no food coming, and these beings in it (each full, grown up, at the given x). */
function sea(cells: { g: Genome; x: number; age?: number }[]): { world: World; ids: number[]; rng: () => number } {
  setClimate({ foodRate: 0, bloomFood: 0 });
  const rng = mulberry32(3);
  const world = createWorld(rng, 0, 0);
  const ids = cells.map(({ g, x, age }) => {
    const id = world.meta.nextId++;
    const energy = phenotypeAt(g, 1000).capacity;
    world.beings.set(id, { id, x, y: 8, z: 0, vx: 0, vy: 0, vz: 0, energy, age: age ?? 100 });
    world.lineage.set(id, { beingId: id, parentId: 0, generation: 0, born: 0, genome: g });
    return id;
  });
  return { world, ids, rng };
}

/** Step until something is born (or `limit` ticks pass); the newborns' ids, and the chronicle. */
function untilBorn(world: World, rng: () => number, limit = 1000) {
  const said: string[] = [];
  for (let t = 0; t < limit; t++) {
    const d = step(world, rng);
    said.push(...d.chronicle.map((c) => c.text));
    // (an empty sea brings forth new cells of its own: those are not anyone's young)
    const born = d.born.filter((id) => world.lineage.get(id)?.parentId);
    if (born.length) return { born, ticks: t + 1, said };
  }
  return { born: [] as number[], ticks: limit, said };
}

describe('crossover', () => {
  it('always gives a valid genome within budget, whatever the two bodies', () => {
    const rng = mulberry32(7);
    const bodies = bestiary.map((b) => b.body);
    for (let i = 0; i < 400; i++) {
      const a = genome(i), b = genome(i + 1000);
      a.body = sanitize({ ...a, body: bodies[i % bodies.length] }).body;
      b.body = sanitize({ ...b, body: bodies[(i * 7 + 3) % bodies.length] }).body;
      let child = crossover(a, b, rng);
      if (i % 2) child = mutate(child, rng);
      expect(nodesOf(child.body)).toBeLessThanOrEqual(MAX_BODY_NODES);
      expect(partsOf(child.body)).toBeLessThanOrEqual(MAX_PARTS);
      expect(grow(child.body).length).toBeLessThanOrEqual(MAX_PARTS);
      // already clean: the guard changes nothing
      expect(sanitize(JSON.parse(encodeGenome(child)))).toEqual(child);
      // and the raw recombination of the bodies never needs cutting down
      const body = crossBody(a.body, b.body, rng);
      expect(nodesOf(body) <= MAX_BODY_NODES && partsOf(body) <= MAX_PARTS).toBe(true);
    }
  });

  it('takes material from both parents: organs from each in one body, genes from each', () => {
    const rng = mulberry32(9);
    const a = genome(1), b = genome(2);
    a.body = sanitize({ ...a, body: { op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0], kids: [
      { op: 'repeat', n: 5, taper: 0.85, bend: 0, twist: 0, of: { op: 'part', shape: 'capsule', role: 'flagellum', size: 0.6, dir: [0, 0, -1] } }] } }).body;
    b.body = sanitize({ ...b, body: { op: 'part', shape: 'sphere', role: 'core', size: 1, dir: [0, 0, 0], kids: [
      { op: 'mirror', of: { op: 'part', shape: 'sphere', role: 'eye', size: 0.3, dir: [0.6, 0.3, 0.7] } },
      { op: 'part', shape: 'cone', role: 'mouth', size: 0.4, dir: [0, 0, 1] }] } }).body;
    for (const k of Object.keys(a.behaviour) as (keyof Genome['behaviour'])[]) { a.behaviour[k] = 0.11; b.behaviour[k] = 0.77; }
    let both = 0, mixed = 0;
    for (let i = 0; i < 200; i++) {
      const c = crossover(a, b, rng);
      const roles = new Set(grow(c.body).map((p) => p.role));
      if (roles.has('flagellum') && (roles.has('eye') || roles.has('mouth'))) both++;
      const genes = Object.values(c.behaviour);
      if (genes.includes(0.11) && genes.includes(0.77)) mixed++;
      // each gene whole from one parent, never a blend
      for (const v of genes) expect([0.11, 0.77]).toContain(v);
    }
    expect(both).toBeGreaterThan(30);
    expect(mixed).toBeGreaterThan(190);
  });

  it('blends the hue half way, the short way round the circle', () => {
    expect(blendHue(0.2, 0.4)).toBeCloseTo(0.3, 10);
    expect(hueDistance(blendHue(0.95, 0.05), 0)).toBeLessThan(1e-9); // red and red: not green
    expect(blendHue(0.9, 0.2)).toBeCloseTo(0.05, 10);
    const c = crossover(genome(1, { hue: 0.9 }), genome(2, { hue: 0.1 }), mulberry32(1));
    expect(hueDistance(c.hue, 0)).toBeLessThan(1e-9);
  });
});

describe('the display', () => {
  it('reads genomes from before mates: few look for a mate, and kin share a display made from their hue', () => {
    const old = JSON.parse(encodeGenome(primordialGenome(mulberry32(4))));
    delete old.behaviour.mate;
    delete old.display;
    delete old.birth;
    const g = decodeGenome(JSON.stringify(old));
    expect(g.behaviour.mate).toBe(MATE_DEFAULT);
    expect(g.birth).toBeUndefined();
    for (const x of [...g.display!.pattern, ...g.display!.taste, g.display!.ornament, g.display!.bold, g.display!.choosy]) expect(x >= 0 && x <= 1).toBe(true);
    expect(g.display!.ornament).toBeLessThan(0.2);
    expect(decodeGenome(JSON.stringify(old)).display).toEqual(g.display);
    expect(decodeGenome(encodeGenome(g))).toEqual(g);
    // another colour, another pattern
    expect(decodeGenome(JSON.stringify({ ...old, hue: (old.hue + 0.37) % 1 })).display!.pattern).not.toEqual(g.display!.pattern);
  });

  it('cleans hostile displays and birth notes', () => {
    const g = primordialGenome(mulberry32(5)) as unknown as Record<string, unknown>;
    g.display = { pattern: [9, -1, 'x'], ornament: NaN, taste: 'banded', bold: 3, choosy: -2 };
    g.birth = { of: -4, cross: 2.5 };
    const s = sanitize(g as unknown as Genome);
    expect(s.display!.pattern.length).toBe(4);
    expect(s.display!.pattern[0]).toBe(1);
    expect(s.display!.pattern[1]).toBe(0);
    expect(s.display!.bold).toBe(1);
    expect(s.display!.choosy).toBe(0);
    expect(s.birth).toBeUndefined();
  });

  it('costs upkeep to wear boldly', () => {
    const plain = genome(1, { display: display(0.5, 0, 0.5, 0) }), bold = genome(1, { display: display(0.5, 1, 0.5, 0) });
    expect(express(bold).upkeep).toBeGreaterThan(express(plain).upkeep * 1.1);
  });

  it('appeals by how well pattern and boldness suit the taste, and a bold display shows its pattern better', () => {
    const chooser = display(0, 0, 1, 1);
    expect(appeal(chooser, display(1, 1, 0, 0))).toBeCloseTo(1, 10);
    expect(appeal(chooser, display(1, 1, 0, 0))).toBeGreaterThan(appeal(chooser, display(0.5, 0.5, 0, 0)));
    expect(appeal(chooser, display(0, 1, 0, 0))).toBeLessThan(appeal(chooser, display(0, 0, 0, 0)) + 0.4);
    // the same fitting pattern appeals more shown boldly than dully, to one who likes neither more
    expect(appeal(display(0, 0, 1, 0.5), display(1, 0.6, 0, 0))).toBeGreaterThan(appeal(display(0, 0, 1, 0.5), display(1, 0.4, 0, 0)));
  });
});

describe('courtship', () => {
  it('two ready kin in reach have one young together, born between them, and each pays its share', () => {
    const { world, ids: [a, b], rng } = sea([{ g: genome(1), x: -0.6 }, { g: genome(1), x: 0.6 }]);
    const before = [world.beings.get(a)!.energy, world.beings.get(b)!.energy];
    const { born, ticks, said } = untilBorn(world, rng);
    expect(ticks).toBe(1);
    expect(born.length).toBe(1);
    const child = world.lineage.get(born[0])!;
    expect([child.parentId, child.genome.birth?.of].sort()).toEqual([a, b].sort());
    expect(child.genome.birth?.cross).toBeUndefined();
    expect(Math.abs(world.beings.get(born[0])!.x)).toBeLessThan(1.5);
    expect(said.some((t) => /born of two parents/.test(t))).toBe(true);
    const paidA = before[0] - world.beings.get(a)!.energy, paidB = before[1] - world.beings.get(b)!.energy;
    // the same body, the same upkeep: each paid the same, and together what one division would have cost
    expect(Math.abs(paidA - paidB)).toBeLessThan(0.05);
    const young = world.beings.get(born[0])!.energy;
    expect(paidA + paidB).toBeGreaterThan(young / 0.9);
    expect(paidA + paidB).toBeLessThan(young / 0.9 + 0.2);
    expect(matesOf(world).tally.mated).toBe(1);
  });

  it('a being that looks for a mate and finds none acceptable divides alone once its wait is over', () => {
    // two strangers side by side, each looking for a mate, neither caring for the other's display
    const g = genome(1, { hue: 0.1, display: display(0, 0.1, 1, 1, 0) });
    const { world, ids, rng } = sea([{ g, x: -0.6 }, { g: genome(2, { hue: 0.6, display: display(0.5, 0.1, 0, 0, 0) }), x: 0.6 }]);
    const { born, ticks } = untilBorn(world, rng);
    expect(ticks).toBeGreaterThanOrEqual(waitOf(g.display!) - 1);
    expect(ticks).toBeLessThanOrEqual(waitOf(g.display!) + 2);
    expect(born.length).toBe(2);
    for (const id of born) {
      const child = world.lineage.get(id)!;
      expect(ids).toContain(child.parentId);
      expect(child.genome.birth).toBeUndefined();
    }
    expect(matesOf(world).tally.waitedOut).toBe(2);
    expect(matesOf(world).tally.mated).toBe(0);
  });

  it('a choosy being waits longer', () => {
    const easy = genome(1, { display: display(0.5, 0.1, 0.5, 0.1, 0) }), choosy = genome(1, { display: display(0.5, 0.1, 0.5, 0.1, 1) });
    expect(waitOf(choosy.display!)).toBeGreaterThan(waitOf(easy.display!) * 2.5);
    const { world, rng } = sea([{ g: choosy, x: 0 }]);
    expect(untilBorn(world, rng).ticks).toBeGreaterThanOrEqual(waitOf(choosy.display!) - 1);
  });

  it('a choosy chooser passes over the nearer partner for one that suits it better', () => {
    // A likes bold, light marks; B (nearer) is middling, C (further) is just what A likes. Both like A.
    const likesA = (pattern: number, ornament: number) => display(pattern, ornament, 0.3, 0.3, 0);
    const A = genome(1, { display: display(0.3, 0.3, 1, 1, 0.5) });
    const B = genome(1, { mate: 0, display: likesA(0.5, 0.5) }), C = genome(1, { mate: 0, display: likesA(1, 1) });
    const { world, ids: [a, , c], rng } = sea([{ g: A, x: 0 }, { g: B, x: 1 }, { g: C, x: -1.6 }]);
    const { born, said } = untilBorn(world, rng);
    const young = born.map((id) => world.lineage.get(id)!).find((l) => l.genome.birth?.of);
    expect(young).toBeDefined();
    expect([young!.parentId, young!.genome.birth!.of].sort()).toEqual([a, c].sort());
    expect(said.some((t) => /passed over/.test(t))).toBe(true);
  });

  it('mates across colours only for a display that really suits, and the hybrid starts weaker', () => {
    const A = genome(1, { hue: 0.1, display: display(0.5, 0.5, 1, 1, 0) });
    const suits = display(1, 1, 0.5, 0.5), middling = display(0.6, 0.3, 0.5, 0.5);
    // a stranger with a middling display: refused, where kin with the same display would be taken
    for (const [hue, mates] of [[0.5, false], [0.11, true]] as const) {
      const { world, rng } = sea([{ g: A, x: -0.6 }, { g: genome(2, { hue, mate: 0, display: middling }), x: 0.6 }]);
      const { born } = untilBorn(world, rng, 1);
      expect(born.some((id) => world.lineage.get(id)!.genome.birth?.of !== undefined)).toBe(mates);
    }
    // a stranger whose display suits A exactly: a cross, of a third colour, weaker than kin's young of the same match
    const start = (hue: number) => {
      const { world, rng } = sea([{ g: A, x: -0.6 }, { g: genome(2, { hue, mate: 0, display: suits }), x: 0.6 }]);
      const { born, said } = untilBorn(world, rng, 1);
      const id = born.find((x) => world.lineage.get(x)!.genome.birth?.of !== undefined)!;
      return { lin: world.lineage.get(id)!, energy: world.beings.get(id)!.energy, said };
    };
    const hybrid = start(0.5), kin = start(0.11);
    expect(hybrid.lin.genome.birth?.cross).toBe(0);
    expect(kin.lin.genome.birth?.cross).toBeUndefined();
    expect(hueDistance(hybrid.lin.genome.hue, 0.3)).toBeLessThan(0.02);
    expect(hybrid.said.some((t) => /cross between two colours/.test(t))).toBe(true);
    expect(hybrid.energy / kin.energy).toBeCloseTo(mateRules.hybridStart, 1);
    expect(shareOf({ energy: 20 } as never, { energy: 20 } as never, 100, true).energy).toBeCloseTo(9 * mateRules.hybridStart, 10);
  });

  it('a hybrid line counts its generations, by division and by mating', () => {
    const h = genome(1);
    h.birth = { of: 5, cross: 0 };
    const child = mutate(h, mulberry32(1));
    expect(child.birth).toEqual({ cross: 1 });
    expect(mutate(child, mulberry32(2)).birth).toEqual({ cross: 2 });
    expect(mutate(genome(3), mulberry32(2)).birth).toBeUndefined();
  });

  it('with the court dial up, a looker is drawn to the looker in sight it likes best; by default it is not', () => {
    // A likes bold, light marks; B is just that, C (nearer) is not, D suits but is not looking.
    const A = genome(1, { display: display(0.3, 0.3, 1, 1, 0.5) });
    const B = genome(1, { display: display(1, 1, 0.3, 0.3) }), C = genome(1, { display: display(0, 0.2, 0.3, 0.3) });
    const { world, ids: [a, b, c, d] } = sea([{ g: A, x: 0 }, { g: B, x: -7 }, { g: C, x: 5 }, { g: genome(1, { display: display(1, 1, 0.3, 0.3) }), x: 3 }]);
    const seeking = matesOf(world).seeking;
    for (const id of [a, b, c]) seeking.set(id, { until: 1e9, seen: 0, seek: true });
    seeking.set(d, { until: 1e9, seen: 0, seek: false });
    const seen = [{ id: d, kin: true, dist: 3 }, { id: c, kin: true, dist: 5 }, { id: b, kin: true, dist: 7 }];
    expect(courtTarget(world, A, seen)?.id).toBe(b);
    expect(courtTarget(world, A, seen.slice(0, 2))).toBeUndefined(); // C does not clear its bar
    expect(courting(world, a)).toBe(0);
    setMateRules({ court: 1 });
    expect(courting(world, a)).toBe(1);
    expect(courting(world, d)).toBe(0);
  });

  it('the dial switches mating off: both divide alone at once', () => {
    setMateRules({ on: 0 });
    const { world, rng } = sea([{ g: genome(1), x: -0.6 }, { g: genome(1), x: 0.6 }]);
    const { born, ticks } = untilBorn(world, rng);
    expect(ticks).toBe(1);
    expect(born.length).toBe(2);
    for (const id of born) expect(world.lineage.get(id)!.genome.birth).toBeUndefined();
  });

  it('is deterministic for a given seed, with mating common', () => {
    const run = () => {
      const rng = mulberry32(22);
      const world = createWorld(rng);
      for (const lin of world.lineage.values()) lin.genome.behaviour.mate = 0.9;
      for (let i = 0; i < 1500; i++) step(world, rng);
      return { world, dna: [...world.lineage.values()].map((l) => encodeGenome(l.genome)).join('\n') };
    };
    const one = run(), two = run();
    expect(one.dna).toBe(two.dna);
    expect(matesOf(one.world).tally).toEqual(matesOf(two.world).tally);
    expect(matesOf(one.world).tally.mated).toBeGreaterThan(10);
  });
});
