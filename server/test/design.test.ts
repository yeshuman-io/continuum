import { describe, expect, it } from 'vitest';
import {
  acceptDesign, createWorld, groundAt, makeBrief, onLand, phenotype, roomOnFloor, SEA_LEVEL, DESIGN_EVERY, DESIGN_MIN_PIECES, DESIGN_PATIENCE, designByRules, DesignTier, expandRecipe, MAX_PLAN_PIECES,
  MAX_PLAN_RADIUS, mulberry32, mutateRecipe, PLAN_HEIGHT, sanitizeRecipe, step, type Brief, type Design, type Recipe, type Wish,
} from '../src/sim/index';

const post = { op: 'piece', shape: 'column', w: 0.6, h: 2, d: 0.6 } as const;
const gate: Recipe = { v: 1, root: { op: 'stack', of: [{ op: 'row', n: 2, gap: 1.4, of: post }, { op: 'piece', shape: 'block', w: 1, h: 0.4, d: 1, fit: true }] } };

const brief = (wish: Wish): Brief => ({
  v: 1, being: 7, generation: 3, wish, land: wish === 'land', life: 'lives somewhere', want: 'something',
  style: { shape: 'block', w: 1, h: 0.7, d: 1 }, inherited: { words: 'a gate', recipe: gate, pieces: 3 },
  kinBuilders: 8, pieces: [8, 26],
  standing: [{ words: 'a ring of 6 columns', recipe: { v: 1, root: { op: 'ring', n: 6, r: 2.5, of: post } }, pieces: 6, height: 2, kin: true }],
  rising: [], limits: { pieces: 140, radius: 10, height: 13, nodes: 24, depth: 6 },
});

describe('designing by rules', () => {
  it('always produces a valid, named plan of a size worth building, for every wish', () => {
    for (const wish of ['light', 'shelter', 'gathering', 'wonder', 'land'] as const) {
      for (let seed = 1; seed <= 25; seed++) {
        const { recipe, note } = designByRules(brief(wish), mulberry32(seed));
        expect(sanitizeRecipe(recipe)).toEqual(recipe);
        const plan = expandRecipe(recipe, PLAN_HEIGHT);
        expect(plan.pieces.length).toBeGreaterThanOrEqual(DESIGN_MIN_PIECES);
        expect(plan.pieces.length).toBeLessThan(MAX_PLAN_PIECES);
        expect(plan.radius).toBeLessThanOrEqual(MAX_PLAN_RADIUS * 1.5);
        expect(plan.height).toBeLessThanOrEqual(PLAN_HEIGHT + 1e-6);
        expect(recipe.name).toMatch(/^\w+ \w+$/);
        expect(note).toContain('wanted');
      }
    }
  });

  it('keeps inside the room left on the floor', () => {
    for (const wish of ['shelter', 'gathering', 'wonder'] as const) {
      let fits = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const tight = brief(wish);
        tight.limits.radius = 4;
        if (expandRecipe(designByRules(tight, mulberry32(seed)).recipe, PLAN_HEIGHT).radius <= 4) fits++;
      }
      expect(fits).toBeGreaterThanOrEqual(17);
    }
  });

  it('suits the wish: designs for the light are taller than designs for gathering, which are wider', () => {
    const mean = (wish: Wish, of: 'height' | 'radius') => {
      let sum = 0;
      for (let seed = 1; seed <= 30; seed++) sum += expandRecipe(designByRules(brief(wish), mulberry32(seed)).recipe, PLAN_HEIGHT)[of];
      return sum / 30;
    };
    expect(mean('light', 'height')).toBeGreaterThan(mean('gathering', 'height') * 1.5);
    expect(mean('gathering', 'radius')).toBeGreaterThan(mean('light', 'radius') * 1.3);
  });
});

describe('designs in the world', () => {
  const thinking = (): Design => ({ beingId: 1, hue: 0.5, asked: 0, brief: brief('light'), tier: DesignTier.Thinking, mind: '', note: '', answered: 0, site: 0 });

  it('take an answer from an outside mind through the same guard as any recipe', () => {
    const world = createWorld(mulberry32(1));
    const said: string[] = [];
    const say = (_k: string, text: string) => said.push(text);
    const d = thinking();
    expect(acceptDesign(world, d, { recipe: 'nonsense' }, DesignTier.Language, say)).toBe(false);
    expect(acceptDesign(world, d, { recipe: { v: 1, root: post } }, DesignTier.Language, say)).toBe(false); // one piece is not a structure
    expect(d.answered).toBe(0);
    const wild = { v: 9, root: { op: 'ring', n: 500, r: 9999, of: { op: 'piece', shape: 'banana', w: -4, h: 99, d: 1 } }, by: 12345 };
    expect(acceptDesign(world, d, { recipe: wild, name: '<b>The   Long\nNeedle</b>' + 'x'.repeat(80), note: 'It wanted to be seen.', mind: 'claude-test' }, DesignTier.Language, say)).toBe(true);
    expect(d.recipe!.root).toMatchObject({ op: 'ring', n: 12, r: 10, of: { shape: 'block', w: 0.3, h: 3 } });
    expect(d.recipe!.name!.length).toBeLessThanOrEqual(40);
    expect(d.recipe!.name).not.toMatch(/[<>\n]/);
    expect(d.recipe).toMatchObject({ by: 1, tier: DesignTier.Language });
    expect(d.mind).toBe('claude-test');
    expect(said[0]).toContain('thought through in words');
    // first answer wins
    expect(acceptDesign(world, d, { recipe: gate }, DesignTier.Rules, say)).toBe(false);
  });

  it('keep their name through small mutations and lose it when their structure changes', () => {
    const named: Recipe = { ...gate, name: 'Quiet Gate', by: 4, tier: 1 };
    const rng = mulberry32(5);
    let kept = 0, lost = 0;
    for (let i = 0; i < 300; i++) {
      const m = mutateRecipe(named, rng, 0.3)!;
      const ops = (r: Recipe) => (JSON.stringify(r.root).match(/"op":"\w+"/g) ?? []).join();
      if (ops(m) === ops(named)) { if (m.name === 'Quiet Gate') kept++; }
      else { expect(m.name).toBeUndefined(); expect(m.by).toBeUndefined(); lost++; }
    }
    expect(kept).toBeGreaterThan(0);
    expect(lost).toBeGreaterThan(0);
  });

  it('are thought up by one being at a time, marked out as sites and inherited by offspring', () => {
    // (the seed is a world whose first designer lives to see its design through and to bud again: in about one world in four
    // it dies first, of age or hunger, or has no more young; seed 7 became one of those when mating shifted the random stream.
    // Seed 3 still is one, but its designer took over 4,000 ticks, close to the time limit; seed 4's saw it through in 2,400
    // until the graft gene joined the first cells, and now never sees its design inherited; seed 3's did in 2,400 again
    // until the pieces' grid was made finer, which changed the order bodies are pushed out of pieces; seed 5's does)
    const rng = mulberry32(5);
    const world = createWorld(rng);
    let designed = 0, sited = false, inherited = false;
    for (let i = 0; i < DESIGN_EVERY * 4 && !(sited && inherited); i++) {
      const d = step(world, rng);
      expect([...world.designs.values()].filter((x) => !x.answered).length).toBeLessThanOrEqual(1);
      for (const c of d.chronicle) if (c.kind === 'design') designed++;
      for (const x of world.designs.values()) {
        if (x.answered) expect(x.answered - x.asked).toBe(DESIGN_PATIENCE); // nobody else answered, so rules did
        if (x.site && world.sites.get(x.site)?.recipe === x.recipe) sited = true;
      }
      for (const l of world.lineage.values()) if (l.genome.recipe?.by && l.genome.recipe.by !== l.beingId) inherited = true;
    }
    expect(world.meta.tick).toBeGreaterThan(DESIGN_EVERY); // the first designer waits for the world to settle
    expect(designed).toBeGreaterThan(0);
    expect(sited).toBe(true);
    expect(inherited).toBe(true);
  });

  it('are taken up by kin when the designer dies before marking them out', () => {
    // (the seed is one where the builder picked below still has living kin a few minutes on; in about one world in four it does not)
    const rng = mulberry32(1);
    const world = createWorld(rng);
    for (let i = 0; i < 600; i++) step(world, rng);
    // a design left behind by a being that no longer lives, in the colour of a living builder
    const heir = [...world.lineage.values()].find((l) => l.genome.behaviour.build > 0)!;
    const orphan: Design = { beingId: 999_999, hue: heir.genome.hue, asked: world.meta.tick, brief: brief('wonder'), recipe: { ...designByRules(brief('wonder'), rng).recipe }, tier: DesignTier.Rules, mind: 'rules', note: '', answered: world.meta.tick, site: 0 };
    world.designs.set(orphan.beingId, orphan);
    for (let i = 0; i < 3000 && !orphan.site; i++) step(world, rng);
    expect(orphan.site).toBeGreaterThan(0);
    expect(world.sites.get(orphan.site)?.recipe).toBe(orphan.recipe);
  });

  it('are made for the land by a being that lives ashore, and marked out on dry ground', () => {
    const rng = mulberry32(6);
    const world = createWorld(rng);
    for (let i = 0; i < 300; i++) step(world, rng);
    // carry a builder ashore, onto level lowland
    let spot: [number, number] | undefined;
    for (let r = 120; r < 190 && !spot; r += 1.5) for (let a = 0; a < 6.28 && !spot; a += 0.2) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r, g = groundAt(x, z);
      if (g > SEA_LEVEL + 1 && [0, 1.6, 3.1, 4.7].every((t) => Math.abs(groundAt(x + Math.cos(t) * 6, z + Math.sin(t) * 6) - g) < 1)) spot = [x, z];
    }
    expect(spot).toBeDefined();
    const lin = [...world.lineage.values()].find((l) => l.genome.behaviour.build > 0)!;
    const b = world.beings.get(lin.beingId)!;
    const ph = phenotype(lin.genome);
    Object.assign(b, { x: spot![0], z: spot![1], y: groundAt(spot![0], spot![1]) + ph.radius, energy: ph.capacity });
    expect(onLand(b, lin.genome)).toBe(true);
    expect(roomOnFloor(world, rng, true)).toBeGreaterThan(4);

    let wishes = 0;
    for (let i = 0; i < 60; i++) if (makeBrief(world, b, lin, rng).wish === 'land') wishes++; // about three in four
    expect(wishes).toBeGreaterThan(30);
    const landBrief = makeBrief(world, b, lin, rng);
    expect(landBrief.land).toBe(true);

    const d: Design = { beingId: b.id, hue: lin.genome.hue, asked: world.meta.tick, brief: landBrief, tier: DesignTier.Thinking, mind: '', note: '', answered: 0, site: 0 };
    world.designs.set(b.id, d);
    expect(acceptDesign(world, d, designByRules({ ...landBrief, wish: 'land' }, rng), DesignTier.Rules, () => {})).toBe(true);
    for (let i = 0; i < 50 && !d.site; i++) { b.energy = ph.capacity; step(world, rng); }
    const site = world.sites.get(d.site)!;
    expect(site).toBeDefined();
    expect(groundAt(site.x, site.z)).toBeGreaterThan(SEA_LEVEL);
  });
});
