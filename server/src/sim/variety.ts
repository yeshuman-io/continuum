/**
 * How varied is life right now? A census counts heads; this asks how many
 * different ways of living there are. Used by the headless runs to compare
 * rule changes, and by anything that wants to show the world's variety.
 */
import { hueDistance, KIN_DISTANCE, ROLES } from './genome';
import { raftCensus, type RaftCensus } from './raft';
import { groundAt, SEA_LEVEL } from './terrain';
import { ashore, canEat, phenotype, type World } from './world';

export type Home = 'land' | 'surface' | 'midwater' | 'floor';
export type Diet = 'light' | 'graze' | 'hunt' | 'light+hunt';
export type Gait = 'drifts' | 'swims' | 'walks';

export interface Variety {
  /** Ways of living (home, diet, gait) held by at least 3% of all beings. */
  guilds: number;
  /** The same, counted so that one dominant guild and a few stragglers scores near 1 (exp of Shannon entropy). */
  guildsEffective: number;
  /** Colours: kin groups, counted the same way. */
  coloursEffective: number;
  /** How different two bodies picked at random are, 0..1 (by what share of the body each kind of organ takes). */
  disparity: number;
  /** Share of beings that could eat at least one in ten of the others. */
  hunters: number;
  /** The guilds, most common first. */
  top: { guild: string; share: number }[];
  homes: Record<Home, number>;
  /**
   * Rafts (see raft.ts): groups of three or more bonded cells, by size and shape.
   * `share` is the share of all beings that hold at least one bond; `adhesion`
   * is the mean of the gene across everything alive, and `tissue` the mean of
   * that gene among bonded cells and among free ones.
   */
  rafts: RaftCensus & { share: number; adhesion: number; tissue: { bonded: number; free: number } };
}

function raftsOf(world: World): Variety['rafts'] {
  const c = raftCensus(world.bonds.values());
  const bonded = new Set<number>();
  for (const bond of world.bonds.values()) { bonded.add(bond.a); bonded.add(bond.b); }
  let adhesion = 0, tb = 0, tf = 0;
  for (const lin of world.lineage.values()) {
    adhesion += lin.genome.behaviour.adhesion;
    if (bonded.has(lin.beingId)) tb += lin.genome.raft?.tissue ?? 0;
    else tf += lin.genome.raft?.tissue ?? 0;
  }
  const n = world.lineage.size, free = n - bonded.size;
  return { ...c, share: n ? c.bonded / n : 0, adhesion: n ? adhesion / n : 0, tissue: { bonded: bonded.size ? tb / bonded.size : 0, free: free ? tf / free : 0 } };
}

const effective = (counts: Iterable<number>, n: number) => {
  let h = 0;
  for (const c of counts) if (c > 0) h -= (c / n) * Math.log(c / n);
  return Math.exp(h);
};

export function variety(world: World, sample = 60): Variety {
  const beings = [...world.beings.values()];
  const n = beings.length;
  const homes: Record<Home, number> = { land: 0, surface: 0, midwater: 0, floor: 0 };
  if (!n) return { guilds: 0, guildsEffective: 0, coloursEffective: 0, disparity: 0, hunters: 0, top: [], homes, rafts: raftsOf(world) };
  const phs = beings.map((b) => phenotype(world.lineage.get(b.id)!.genome));
  // a fixed spread of the population to test bites against and to compare bodies with
  const stride = Math.max(1, Math.floor(n / sample));
  const probe: number[] = [];
  for (let i = 0; i < n; i += stride) probe.push(i);
  const shares = phs.map((ph, i) => {
    const g = world.lineage.get(beings[i].id)!.genome;
    const v = ROLES.map(() => 0);
    let total = 0;
    for (const p of g.body) {
      const w = p.size * p.size * p.size;
      v[ROLES.indexOf(p.role)] += w;
      total += w;
    }
    return v.map((x) => x / Math.max(total, 1e-9));
  });
  const guildCount = new Map<string, number>();
  const hues: number[] = [];
  let hunters = 0;
  beings.forEach((b, i) => {
    const ph = phs[i], g = world.lineage.get(b.id)!.genome;
    hues.push(g.hue);
    const ground = groundAt(b.x, b.z);
    const home: Home = ashore(ground, ph.radius) ? 'land'
      : b.y - ph.radius - ground < 2.5 ? 'floor'
      : b.y > SEA_LEVEL - 3.5 ? 'surface' : 'midwater';
    homes[home]++;
    let prey = 0;
    if (ph.bite > 0) for (const j of probe) if (j !== i && hueDistance(g.hue, hues[j] ?? world.lineage.get(beings[j].id)!.genome.hue) >= KIN_DISTANCE && canEat(ph, phs[j])) prey++;
    const hunts = prey >= probe.length / 10;
    if (hunts) hunters++;
    // a light-eater is one whose light organs could pay for its body at noon in good water
    const lit = ph.photo * 1.6 >= ph.upkeep;
    const diet: Diet = lit ? (hunts ? 'light+hunt' : 'light') : hunts ? 'hunt' : 'graze';
    const gait: Gait = home === 'land' ? (ph.walk > 0.05 ? 'walks' : 'drifts') : ph.thrust > 0.05 ? 'swims' : 'drifts';
    const key = `${home} ${diet} ${gait}`;
    guildCount.set(key, (guildCount.get(key) ?? 0) + 1);
  });
  const colours = new Map<number, number>();
  for (const h of hues) {
    const k = Math.floor(h / KIN_DISTANCE);
    colours.set(k, (colours.get(k) ?? 0) + 1);
  }
  let dist = 0, pairs = 0;
  for (let a = 0; a < probe.length; a++) {
    for (let c = a + 1; c < probe.length; c++) {
      const va = shares[probe[a]], vc = shares[probe[c]];
      let d = 0;
      for (let k = 0; k < va.length; k++) d += Math.abs(va[k] - vc[k]);
      dist += d / 2;
      pairs++;
    }
  }
  const top = [...guildCount.entries()].sort((a, c) => c[1] - a[1]).map(([guild, c]) => ({ guild, share: c / n }));
  return {
    guilds: top.filter((t) => t.share >= 0.03).length,
    guildsEffective: effective(guildCount.values(), n),
    coloursEffective: effective(colours.values(), n),
    disparity: pairs ? dist / pairs : 0,
    hunters: hunters / n,
    top: top.slice(0, 6),
    homes,
    rafts: raftsOf(world),
  };
}
