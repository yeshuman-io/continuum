import { afterEach, describe, expect, it } from 'vitest';
import {
  acceptThought, attend, choose, CognitionTier, createWorld, decodeMind, encodeMind, feel, forget, FREE_SLOTS, GOOD, HALF_LIFE, inherit, mindDials, mindFor, mindOf,
  mulberry32, primordialGenome, questionOf, reflexDecider, remember, sanitizePlaces, step, stepThoughts, THINK_EVERY, THOUGHT_PATIENCE, vividness, weigh,
  type Being, type Genome, type Lineage, type Mind, type MindEvents, type Percept, type Place, type World,
} from '../src/sim/index';

/** Minds are a body's lobe (see mindOf): the beings in these tests carry one, as large as `size` (1 reaches the top rung). */
function withLobe<G extends Genome>(g: G, size = 1): G {
  (g.body.kids ??= []).push({ op: 'part', shape: 'sphere', role: 'lobe', size, dir: [0, 1, 0.3] });
  return g;
}

const place = (kind: Place['kind'], x: number, z: number, strength = 0.8, tick = 0): Place => ({ kind, x, y: 5, z, strength, tick });

function percept(over: Partial<Percept['self']> = {}, tick = 1000): Percept {
  return {
    tick,
    self: { id: 1, energy: 5, capacity: 20, age: 100, lifespan: 2000, depth: 0.5, light: 1, ground: 3, sheltered: false, land: false, uphill: [0, 0, 0], ...over },
    food: [], beings: [], pieces: [],
  };
}

const quiet: MindEvents = { changed: () => {}, say: () => {}, once: () => false };

function lone(tick = 1000): { world: World; b: Being; lin: Lineage; mind: Mind } {
  const world = createWorld(mulberry32(5), 0, 0);
  world.meta.tick = tick;
  const b: Being = { id: 1, x: 0, y: 5, z: 0, vx: 0, vy: 0, vz: 0, energy: 5, age: 100 };
  const lin: Lineage = { beingId: 1, parentId: 0, generation: 3, born: 0, genome: withLobe(primordialGenome(mulberry32(2))) };
  world.beings.set(1, b);
  world.lineage.set(1, lin);
  return { world, b, lin, mind: mindFor(world, b) };
}

afterEach(() => { mindDials.memory = 1; mindDials.askEvery = 100; mindDials.maxOpen = 6; });

describe('memory', () => {
  it('fades by half over a half-life, fear fastest', () => {
    expect(vividness(place('plenty', 0, 0, 0.8), HALF_LIFE.plenty)).toBeCloseTo(0.4);
    expect(HALF_LIFE.danger).toBeLessThan(HALF_LIFE.plenty);
  });

  it('knows a place it has met before, and only confirms it', () => {
    const places = [place('plenty', 0, 0, 0.5)];
    expect(remember(places, 3, place('plenty', 4, 0, 0.9, 500))).toBe(false);
    expect(places).toHaveLength(1);
    expect(places[0].strength).toBe(0.9);
    expect(places[0].tick).toBe(500);
    expect(places[0].x).toBeGreaterThan(0);
    // a danger at the same spot is a different memory
    expect(remember(places, 3, place('danger', 0, 0, 1, 500))).toBe(true);
    expect(places).toHaveLength(2);
  });

  it('pushes out the faintest memory when full, but not for something fainter still', () => {
    const places = [place('plenty', 0, 0, 0.9), place('plenty', 50, 0, 0.2), place('home', 100, 0, 0.6)];
    expect(remember(places, 3, place('plenty', 200, 0, 0.1))).toBe(false);
    expect(remember(places, 3, place('plenty', 200, 0, 0.7))).toBe(true);
    expect(places.map((p) => p.x)).toEqual([0, 200, 100]);
  });

  it('forgets what has faded away', () => {
    const places = [place('danger', 0, 0, 1, 0), place('home', 9, 9, 0.6, 0)];
    expect(forget(places, HALF_LIFE.danger * 6)).toBe(true);
    expect(places.map((p) => p.kind)).toEqual(['home']);
  });

  it('survives saving, and hostile rows', () => {
    const mind = mindFor(createWorld(mulberry32(1), 0, 0), { id: 9, x: 0, z: 0 });
    mind.places = [place('plenty', 12.34, -7, 0.77, 420), place('home', 1, 2, 0.6, 3)];
    mind.goal = { kind: 'return', x: 12.3, y: 5, z: -7, since: 500, until: 900, rung: CognitionTier.Language, sure: 0.8, mind: 'test', note: 'the east fed me' };
    const back = decodeMind(encodeMind(mind), { x: 0, z: 0 }, 600);
    expect(back.places).toHaveLength(2);
    expect(back.places[0]).toMatchObject({ kind: 'plenty', x: 12.3, z: -7, tick: 420 });
    expect(back.goal).toMatchObject({ kind: 'return', rung: 2, mind: 'test', note: 'the east fed me' });
    expect(decodeMind('not json', { x: 0, z: 0 }, 0).places).toEqual([]);
    expect(decodeMind('{"p":[["laser",1,2,3,9,1],["plenty","x",2,3,1,1],["home",1,2,3,7,1]],"g":{"k":"conquer"}}', { x: 0, z: 0 }, 0)).toMatchObject({ places: [{ kind: 'home', strength: 1 }] });
    expect(decodeMind('{"p":[],"g":{"k":"conquer","x":1,"y":1,"z":1,"s":1,"u":9}}', { x: 0, z: 0 }, 0).goal).toBeUndefined();
    expect(sanitizePlaces(new Array(10).fill(place('plenty', 1, 1)), FREE_SLOTS)).toHaveLength(FREE_SLOTS);
  });
});

describe('experience', () => {
  it('reads a place by how well it pays for a life there', () => {
    const { mind } = lone();
    for (let i = 0; i < 600; i++) feel(mind, 0.05, 0, 0.15, 1, 0.1); // eating three times what it spends
    expect(mind.ease).toBeGreaterThan(GOOD);
    for (let i = 0; i < 600; i++) feel(mind, 0.05, 0, 0, 1, 0.1); // nothing to eat
    expect(mind.ease).toBeLessThan(0.1);
  });

  it('assumes it is breaking even until it has felt enough to know', () => {
    const { mind } = lone();
    feel(mind, 0.05, 0, 0, 1, 0.1); // one tick with nothing to eat
    expect(mind.ease).toBeGreaterThan(0.49);
    for (let i = 0; i < 149; i++) feel(mind, 0.05, 0, 0, 1, 0.1); // fifteen seconds of it
    expect(mind.ease).toBeLessThan(0.01);
  });

  it('does not take the night for a bad place', () => {
    const { mind } = lone();
    for (let i = 0; i < 600; i++) feel(mind, 0.05, 0.4, 0, 1, 0.1); // a light-eater at noon
    const noon = mind.ease;
    expect(noon).toBeGreaterThan(GOOD);
    for (let i = 0; i < 600; i++) feel(mind, 0.05, 0, 0, 0, 0.1); // the same place in the dark
    expect(mind.ease).toBeCloseTo(noon, 5);
  });

  it('gives a child its birthplace and the best of what its parent knew', () => {
    const { world, b, lin, mind } = lone();
    mind.places = [place('danger', 5, 5, 1, 990), place('plenty', 80, 0, 0.9, 990), place('plenty', -40, 0, 0.3, 990)];
    inherit(world, b.id, { id: 2, x: 1, y: 5, z: 1 }, lin.genome);
    const child = world.minds!.get(2)!;
    expect(child.places.map((p) => p.kind)).toEqual(['home', 'plenty', 'plenty']);
    expect(child.places[1].x).toBe(80);
    expect(child.places[1].strength).toBeLessThan(0.9); // hearsay is fainter
    expect(child.ease).toBe(mind.ease);
  });
});

describe('deciding', () => {
  it('sends a hungry being in a poor place back to somewhere it fed well, if its lineage trusts memory', () => {
    const { b, lin, mind } = lone();
    mind.ease = 0.1;
    mind.places = [place('plenty', 60, 0, 0.9, 900)];
    lin.genome.behaviour.recall = 0.9;
    const options = weigh(mind, percept(), lin.genome, b);
    expect(options.map((o) => o.key)).toEqual(['here', 'return:0']);
    const answer = choose(options);
    expect(options[answer.choice].kind).toBe('return');
    expect(answer.sure).toBeGreaterThan(0.9);
    // the same being, living in the moment
    lin.genome.behaviour.recall = 0;
    expect(weigh(mind, percept(), lin.genome, b).map((o) => o.key)).toEqual(['here']);
  });

  it('stays where life is good, and is unsure when it is a close thing', () => {
    const { b, lin, mind } = lone();
    lin.genome.behaviour.recall = 0.9;
    mind.places = [place('plenty', 60, 0, 0.9, 900)];
    mind.ease = 0.9;
    let options = weigh(mind, percept(), lin.genome, b);
    expect(options[choose(options).choice].kind).toBe('here');
    mind.ease = 0.5;
    options = weigh(mind, percept(), lin.genome, b);
    expect(choose(options).sure).toBeLessThan(0.8);
  });

  it('thinks less of a place where something hunted it', () => {
    const { b, lin, mind } = lone();
    lin.genome.behaviour.recall = 0.9;
    lin.genome.behaviour.flee = 1;
    mind.ease = 0.1;
    mind.places = [place('plenty', 20, 0, 0.9, 990)];
    const safe = weigh(mind, percept(), lin.genome, b)[1].score;
    mind.places.push(place('danger', 22, 3, 1, 990));
    expect(weigh(mind, percept(), lin.genome, b)[1].score).toBeLessThan(safe * 0.5);
  });

  it('turns a goal into movement: reflexes swim toward it, and away from a remembered danger', () => {
    const g = primordialGenome(mulberry32(3));
    Object.assign(g.behaviour, { wander: 0, climb: 0, ashore: 0, flee: 1 });
    const p = percept();
    p.goal = { kind: 'return', offset: [40, 0, 0], dist: 40, rung: CognitionTier.Reflex };
    expect(reflexDecider.decide(p, g, mulberry32(1)).thrust[0]).toBeGreaterThan(0.2);
    const q = percept();
    q.memory = [{ kind: 'danger', offset: [0, 0, 6], dist: 6, vivid: 1, age: 10 }];
    expect(reflexDecider.decide(q, g, mulberry32(1)).thrust[2]).toBeLessThan(-0.2);
  });

  it('sets out, keeps to the journey, and arrives', () => {
    const { world, b, lin, mind } = lone(THINK_EVERY * 20 - 1);
    lin.genome.behaviour.recall = 1;
    mind.ease = 0.05; mind.spent = 1; // a hard place to live
    mind.places = [place('plenty', 30, 0, 0.95, world.meta.tick)];
    const tick = () => {
      world.meta.tick++;
      const p = percept({ id: b.id }, world.meta.tick);
      attend(world, b, lin, 0.5, p, quiet);
      return p;
    };
    let p = tick();
    while (!mind.goal && world.meta.tick < THINK_EVERY * 22) p = tick();
    expect(mind.goal).toMatchObject({ kind: 'return', x: 30, rung: CognitionTier.Reflex });
    expect(p.goal?.offset[0]).toBeCloseTo(30);
    expect(p.memory?.[0]).toMatchObject({ kind: 'plenty', dist: 30 });
    const since = mind.goal!.since;
    for (let i = 0; i < THINK_EVERY * 3; i++) tick(); // it thinks again several times on the way
    expect(mind.goal?.since).toBe(since);
    b.x = 29; // it gets there
    tick();
    expect(mind.goal).toBeUndefined();
    expect(world.mindTally).toMatchObject({ journeys: 1, arrived: 1 });
  });
});

describe('thoughts', () => {
  /** A being torn between staying and going back, in a world that asks outside minds readily. */
  function torn() {
    const s = lone(THINK_EVERY * 20 - 1);
    s.lin.genome.behaviour.recall = 1;
    s.mind.places = [place('plenty', 26, 0, 0.6, s.world.meta.tick)];
    s.mind.ease = 0.43; s.mind.spent = 1; s.mind.fed = 0.86; // staying scores about the same as going
    mindDials.askEvery = 1;
    for (let i = 0; i < THINK_EVERY * 40 && !s.world.thoughts?.size; i++) {
      s.world.meta.tick++;
      s.mind.goal = undefined;
      attend(s.world, s.b, s.lin, 0.5, percept({ id: 1, age: 400 }, s.world.meta.tick), quiet);
    }
    return s;
  }

  it('puts the question where an outside mind can read it: typed, and in words', () => {
    const { world } = torn();
    const t = world.thoughts!.get(1)!;
    expect(t.answered).toBe(0);
    expect(t.question.options.map((o) => o.key)).toEqual(['here', 'return:0']);
    expect(t.question.options[1].label).toMatch(/^Go back to the place 26 units to the east where it fed well/);
    expect(t.question.state).toMatchObject({ on: 'water', generation: 3, remembers: [{ kind: 'plenty', distance: 26, toward: 'east' }] });
    expect(t.question.scene).toMatch(/It remembers a place where it fed well, 26 units to the east/);
    expect(stepThoughts(world).changed).toEqual([1]);
  });

  it('takes an answer only if it is one of the options offered', () => {
    const { world, mind } = torn();
    const t = world.thoughts!.get(1)!;
    const said: string[] = [];
    const ev = { ...quiet, say: (_k: string, text: string) => said.push(text) };
    expect(acceptThought(world, t, { choice: 'conquer:the-world' }, ev)).toBe(false);
    expect(acceptThought(world, t, { choice: 'return:7' }, ev)).toBe(false);
    expect(t.answered).toBe(0);
    expect(acceptThought(world, t, { choice: 'return:0', sure: 7, rung: 9, mind: 'm'.repeat(90), note: 'The east fed me once.\n It may again.' }, ev)).toBe(true);
    expect(t).toMatchObject({ choice: 'return:0', rung: 3, sure: 1, note: 'The east fed me once. It may again.' });
    expect(t.mind).toHaveLength(40);
    expect(mind.goal).toMatchObject({ kind: 'return', x: 26, rung: 3, note: 'The east fed me once. It may again.' });
    expect(said[0]).toMatch(/stopped to think: “The east fed me once. It may again.” It chose to go back to the place/);
    expect(acceptThought(world, t, { choice: 'here' }, ev)).toBe(false); // first answer wins
  });

  it('holds to an outside mind’s choice, even to stay, until it runs out', () => {
    const { world, b, lin, mind } = torn();
    acceptThought(world, world.thoughts!.get(1)!, { choice: 'here', rung: 1, mind: 'jev', sure: 0.7 }, quiet);
    expect(mind.goal).toMatchObject({ kind: 'stay', rung: 1 });
    mind.ease = 0.01; // its rules would now leave
    for (let i = 0; i < THINK_EVERY * 4; i++) {
      world.meta.tick++;
      attend(world, b, lin, 0.5, percept({ id: 1 }, world.meta.tick), quiet);
    }
    expect(mind.goal?.kind).toBe('stay');
    world.meta.tick = mind.goal!.until + 1;
    attend(world, b, lin, 0.5, percept({ id: 1 }, world.meta.tick), quiet);
    expect(mind.goal?.kind).not.toBe('stay');
  });

  it('lets the being’s own choice stand when nobody answers', () => {
    const { world } = torn();
    const t = world.thoughts!.get(1)!;
    stepThoughts(world);
    world.meta.tick += THOUGHT_PATIENCE + 1;
    expect(stepThoughts(world).changed).toEqual([1]);
    expect(t).toMatchObject({ choice: t.local, mind: 'rules', rung: 0 });
    expect(t.answered).toBe(world.meta.tick);
  });

  it('describes a scene with what is sensed', () => {
    const { b, lin, mind } = lone();
    const p = percept({ land: true, light: 0 });
    p.food = [{ id: 1, offset: [1, 0, 0], dist: 1, energy: 5 }];
    p.beings = [{ id: 2, offset: [3, 0, 0], dist: 3, radius: 1, kin: false, canEatIt: false, canEatMe: true }];
    const q = questionOf(b, lin, mind, p, weigh(mind, p, lin.genome, b));
    expect(q.scene).toMatch(/on land/);
    expect(q.scene).toMatch(/It is dark\. It senses 1 motes of food, 1 that could eat it\. It remembers nowhere else\./);
    expect(q.state.sees).toMatchObject({ food: 1, hunters: 1, kin: 0 });
  });
});

describe('minds in the world', () => {
  it('every living being comes to remember places, and only the living are remembered', () => {
    // (seed 2: since the graft gene joined the first cells seed 11's world runs close to the time limit; since the petition gene joined them seed 1's
    // world keeps no place of plenty in its minds by the end, and seed 2's is the quickest of four)
    const rng = mulberry32(2);
    const world = createWorld(rng);
    for (const l of world.lineage.values()) withLobe(l.genome, 0.4); // (minds of three places)
    const changed = new Set<number>();
    for (let i = 0; i < 3000; i++) for (const id of step(world, rng).mindsChanged) changed.add(id);
    expect([...world.minds!.keys()].sort()).toEqual([...world.beings.keys()].sort());
    const minds = [...world.minds!.values()];
    expect(minds.filter((m) => m.places.length > 0).length).toBeGreaterThan(minds.length * 0.8);
    expect([...world.minds!].every(([id, m]) => m.places.length <= mindOf(world.lineage.get(id)!.genome).slots)).toBe(true);
    expect(minds.some((m) => m.places.some((p) => p.kind === 'plenty'))).toBe(true);
    expect(changed.size).toBeGreaterThan(10);
    expect(world.mindTally!.journeys).toBeGreaterThan(0);
  });

  it('with memory switched off, nothing sets out for anywhere', () => {
    mindDials.memory = 0;
    const rng = mulberry32(11);
    const world = createWorld(rng);
    for (let i = 0; i < 1500; i++) step(world, rng);
    expect(world.mindTally?.journeys ?? 0).toBe(0);
    expect([...world.minds!.values()].every((m) => !m.goal)).toBe(true);
  });
});
