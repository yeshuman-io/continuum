/**
 * Rafts: a bud that does not let go.
 *
 * When a being divides, its newborn may stay bonded to it (the `adhesion`
 * gene). Bonded cells are held side by side, share energy through the bond and
 * move as one. Offspring of offspring stay on too, so a raft grows: a chain, a
 * ring or a sheet, depending on a few heritable numbers (`Genome.raft`).
 *
 * How it grows: a cell with a bond to spare buds outward, at the turn its genes
 * give from the line of its oldest bond. A cell whose bonds are all taken buds
 * into one of them: the newborn takes its place between the parent and a
 * neighbour, so a chain lengthens from the middle as well as at its ends.
 *
 * Everything a raft does is a rule here, and each rule has a price:
 *
 *  - Held together: a bond keeps two cells one rest length apart, and passes
 *    their push along it, so a raft goes where its members together push it.
 *    A bond stretched too far tears, and a cell that dies lets go of its
 *    neighbours: the pieces carry on as rafts of their own.
 *  - Shared energy: energy flows across each bond from the fuller cell to the
 *    emptier, so a raft starves or thrives together. Each bond costs a little upkeep.
 *  - Position: a cell with bonds on every side has no side open to the world.
 *    It is harder to bite out of the raft, it leaks less (its upkeep is
 *    lower), and on land it hardly dries. A cell
 *    at the rim is as exposed as ever. (Light-eaters in a raft also shade each
 *    other like any neighbours do: that is the price of the meadow.)
 *  - The seed of tissues: with the `tissue` gene, one genome is read differently
 *    by position. Armour counts for more at the rim, stores and light organs at the heart.
 *
 * The bonds are world state (`World.bonds`, the `bond` table). Nothing else is
 * stored: how exposed a cell is, what shape its raft has and which way it is
 * curling are all worked out from the bonds and from where the cells are.
 */
import { MAX_BONDS, type Genome, type Phenotype } from './genome';
import type { Rng } from './rng';
import { groundAt, WORLD_RADIUS } from './terrain';
import { onLand, phenotype, phenotypeAt, type Being, type ChronicleEntry, type StepDelta, type World } from './world';

export interface Bond {
  id: number;
  a: number; // the older of the two cells (for a bud's bond, the parent)
  b: number;
  made: number; // tick
}

/** The dials. All tunable (`setRaftRules`); `adhesion: 0` is the world before rafts. */
export const raftRules = {
  /** Scales every cell's adhesion gene. 0 = no bud ever stays bonded. */
  adhesion: 1,
  /** Bonded cells are held this far apart, as a share of the sum of their radii. */
  rest: 1,
  /** How much of a bond's stretch each pass takes out, and how many passes a tick. */
  stiffness: 0.8,
  passes: 4,
  /** How firmly a raft holds the shape its genes describe. 0 = a limp string. */
  shape: 0.4,
  /** A bond stretched past this many rest lengths tears. */
  tear: 2,
  /** Two cells of one raft closer than this many rest lengths, each with a bond to spare, join: a loop closes. */
  touch: 1.25,
  /** The share of the difference in fullness that flows across a bond each second. */
  share: 0.5,
  /** Energy a second each bond costs each of the two cells it joins. */
  bondCost: 0.01,
  /** Each bond covers this much of a cell's horizon: with three, no side is left open. */
  cover: 1 / 3,
  /** How much harder a cell with no open side is to eat (2 = three times the defence). */
  guard: 2,
  /** The share of its upkeep a cell with no open side saves: less of it leaks away. */
  thrift: 0.3,
  /** What a cell with no open side still loses to drying on land, compared with a lone cell. */
  crust: 0.1,
  /** How far position swings an organ's worth, for a cell whose tissue gene is 1. */
  tissue: 0.5,
  /** Cells in one raft at most. Past this a bud drifts free. */
  maxRaft: 24,
};
export type RaftRules = typeof raftRules;
const defaults: RaftRules = { ...raftRules };

export function setRaftRules(patch: Partial<RaftRules>): void {
  Object.assign(raftRules, patch);
}
export function resetRaftRules(): void {
  setRaftRules(defaults);
}

/** Loops are looked for this often (ticks). */
const CLOSE_EVERY = 5;
/** A new bond starts at half its length and grows to full over this many ticks: a bud swells out of its parent's side. */
export const BOND_GROW_TICKS = 20;
/** The turns a cell's buds take, in the order they are tried, as multiples of its `bend` gene: one side, the other, straight on. */
const TURNS = [1, -1, 0];

/** How much of a cell faces the open: 1 for a lone cell, less for each bond, 0 when it is surrounded. */
export const exposureOf = (bonds: number) => Math.max(0, 1 - bonds * raftRules.cover);

/**
 * What position does to a cell's organs. At the rim (exposure over a half)
 * armour counts for more and stores and light organs for less; at the heart it
 * is the other way round. A lone cell is unchanged.
 */
export function tissueOf(g: Genome, bonds: number): { armour: number; heart: number } {
  if (!bonds) return { armour: 1, heart: 1 };
  const swing = (g.raft?.tissue ?? 0) * raftRules.tissue * (2 * exposureOf(bonds) - 1);
  return { armour: 1 + swing, heart: 1 - swing };
}

/** Bonds this cell may hold. */
export const slotsOf = (g: Genome) => Math.min(MAX_BONDS, Math.max(1, g.raft?.slots ?? 2));

/** How far apart a full-grown bond holds two bodies. */
export const restLength = (a: Phenotype, b: Phenotype) => (a.radius + b.radius) * raftRules.rest;
/** How much of its full length a bond of this age has. */
const grown = (age: number) => Math.min(1, 0.5 + (0.5 * age) / BOND_GROW_TICKS);

/** Where a bud that stays on goes: beside its parent, or (`into`) between the parent and a neighbour, in place of the bond that joined them. */
export interface Hold {
  x: number;
  z: number;
  into?: Bond;
}

/** A bonded cell as the rules see it this tick. */
export interface RaftCell {
  bonds: number;
  exposure: number;
  /** Multipliers from the tissue gene: what its armour, and its stores and light organs, are worth where it sits. */
  armour: number;
  heart: number;
}

export type RaftShape = 'chain' | 'ring' | 'sheet';

export interface Raft {
  ids: number[];
  bonds: number;
  shape: RaftShape;
}

/**
 * The shape of a group: a sheet if any cell holds three bonds or more (it
 * branches or tiles); otherwise a ring if it closes on itself, or a chain.
 */
function shapeOf(cells: number, bonds: number, most: number): RaftShape {
  return most >= 3 ? 'sheet' : bonds >= cells ? 'ring' : 'chain';
}

/** Every group of bonded cells, pairs included. */
export function groupsOf(bonds: Iterable<Pick<Bond, 'a' | 'b'>>): Raft[] {
  const links = new Map<number, number[]>();
  const link = (x: number, y: number) => {
    const l = links.get(x);
    if (l) l.push(y);
    else links.set(x, [y]);
  };
  for (const bond of bonds) { link(bond.a, bond.b); link(bond.b, bond.a); }
  const seen = new Set<number>();
  const out: Raft[] = [];
  for (const start of links.keys()) {
    if (seen.has(start)) continue;
    const ids = [start];
    seen.add(start);
    let ends = 0, most = 0;
    for (let i = 0; i < ids.length; i++) {
      const l = links.get(ids[i])!;
      ends += l.length;
      most = Math.max(most, l.length);
      for (const o of l) if (!seen.has(o)) { seen.add(o); ids.push(o); }
    }
    out.push({ ids, bonds: ends / 2, shape: shapeOf(ids.length, ends / 2, most) });
  }
  return out;
}

export interface RaftCensus {
  /** Cells holding at least one bond. */
  bonded: number;
  /** Two cells still joined: a bud that has not let go yet, not a raft. */
  pairs: number;
  /** Groups of three or more. */
  rafts: number;
  largest: number;
  meanSize: number;
  shapes: Record<RaftShape, number>;
}

export function raftCensus(bonds: Iterable<Pick<Bond, 'a' | 'b'>>): RaftCensus {
  const c: RaftCensus = { bonded: 0, pairs: 0, rafts: 0, largest: 0, meanSize: 0, shapes: { chain: 0, ring: 0, sheet: 0 } };
  let inRafts = 0;
  for (const r of groupsOf(bonds)) {
    c.bonded += r.ids.length;
    if (r.ids.length < 3) { c.pairs++; continue; }
    c.rafts++;
    inRafts += r.ids.length;
    c.largest = Math.max(c.largest, r.ids.length);
    c.shapes[r.shape]++;
  }
  c.meanSize = c.rafts ? inRafts / c.rafts : 0;
  return c;
}

const CHAIN_MARKS = [5, 8, 12, 16];
const SIZE_MARKS = [10, 16, 24];

type Say = (kind: ChronicleEntry['kind'], text: string, beingId?: number) => void;
type Once = (key: string) => boolean;

interface Node {
  b: Being;
  g: Genome;
  ph: Phenotype;
  /** 1 / mass: a light cell gives way to a heavy one. */
  w: number;
}

/**
 * The world's bonds, indexed for one tick. `step()` makes one, asks it about
 * each cell as the cell takes its turn, and calls `settle()` once all have moved.
 */
export class Rafts {
  private links = new Map<number, Bond[]>();
  private cells = new Map<number, RaftCell>();
  private heads = new Map<number, number>();
  private nodes = new Map<number, Node>();

  constructor(private world: World, private delta?: Pick<StepDelta, 'bondsAdded' | 'bondsRemoved'>) {
    for (const bond of world.bonds.values()) {
      // a bond to a cell that is gone holds nothing
      if (world.beings.has(bond.a) && world.beings.has(bond.b)) this.link(bond);
      else this.forget(bond);
    }
  }

  private link(bond: Bond) {
    for (const id of [bond.a, bond.b]) {
      const l = this.links.get(id);
      if (l) l.push(bond);
      else this.links.set(id, [bond]);
      this.cells.delete(id);
    }
  }

  private forget(bond: Bond) {
    this.world.bonds.delete(bond.id);
    this.delta?.bondsRemoved.push(bond.id);
  }

  private node(id: number): Node {
    let n = this.nodes.get(id);
    if (!n) {
      // (the body it has grown so far: a young cell is a smaller, lighter one)
      const g = this.world.lineage.get(id)!.genome, b = this.world.beings.get(id)!, ph = phenotypeAt(g, b.age);
      this.nodes.set(id, (n = { b, g, ph, w: 1 / Math.max(ph.mass, 0.05) }));
    }
    return n;
  }

  /** How many bonds a cell holds. */
  bondsOf(id: number): number {
    return this.links.get(id)?.length ?? 0;
  }

  /** A bonded cell's place in its raft; undefined for a lone cell (the usual case, and the cheap one). */
  cell(id: number, g: Genome): RaftCell | undefined {
    const bonds = this.links.get(id)?.length;
    if (!bonds) return undefined;
    let c = this.cells.get(id);
    if (!c) this.cells.set(id, (c = { bonds, exposure: exposureOf(bonds), ...tissueOf(g, bonds) }));
    return c;
  }

  /**
   * How many times its plain defence a predator must beat to take this cell.
   * 1 for a lone cell. In a raft there is less of it to get at, the heart least
   * of all, and its armour counts for what its position makes of it.
   */
  guard(id: number, g: Genome, ph: Phenotype): number {
    const c = this.cell(id, g);
    if (!c) return 1;
    return (1 + raftRules.guard * (1 - c.exposure)) * ((1 + 3 * ph.armor * c.armour) / (1 + 3 * ph.armor));
  }

  /**
   * The oldest cell of this cell's raft: one id that all its cells agree on.
   * As the bonds stood when the tick began (it is asked while the beings take their turns).
   */
  head(id: number): number {
    let head = this.heads.get(id);
    if (head === undefined) {
      const ids = this.members(id);
      head = Math.min(...ids);
      for (const m of ids) this.heads.set(m, head);
    }
    return head;
  }

  /** Every cell joined to this one, itself first. */
  members(id: number): number[] {
    const ids = [id];
    const seen = new Set(ids);
    for (let i = 0; i < ids.length; i++) {
      for (const bond of this.links.get(ids[i]) ?? []) {
        const o = bond.a === ids[i] ? bond.b : bond.a;
        if (!seen.has(o)) { seen.add(o); ids.push(o); }
      }
    }
    return ids;
  }

  /** The cells this one is bonded to, oldest first. */
  private neighbours(id: number): number[] {
    const out: number[] = [];
    for (const bond of this.links.get(id) ?? []) out.push(bond.a === id ? bond.b : bond.a);
    return out.sort((x, y) => x - y); // ids only ever go up, so the lowest is the oldest
  }

  /**
   * How far apart this bond holds its cells right now. A new bond is still
   * growing: it pushes its cells out to the length it has reached, and pulls
   * them in to its full length, but leaves them be anywhere in between (so a
   * bud swells out of its parent, and two cells that close a loop are not yanked together).
   */
  private restOf(bond: Bond, A: Node, B: Node): number {
    const full = restLength(A.ph, B.ph), age = this.world.meta.tick - bond.made;
    if (age >= BOND_GROW_TICKS) return full;
    const d = Math.hypot(B.b.x - A.b.x, B.b.y - A.b.y, B.b.z - A.b.z);
    return Math.min(full, Math.max(d, full * grown(age)));
  }

  /**
   * Which way round the raft is already curling where it reaches this cell: +1
   * or -1, or 0 if it runs straight or is too short to tell. Read off the
   * places of the cells themselves (`ref`, and the cell beyond it), so a piece
   * torn from a raft goes on curling the way it did.
   */
  private curl(at: Being, ref: number): number {
    const m = this.world.beings.get(this.neighbours(ref).find((k) => k !== at.id) ?? -1);
    if (!m) return 0;
    const n = this.world.beings.get(ref)!;
    const vx = n.x - m.x, vz = n.z - m.z, wx = at.x - n.x, wz = at.z - n.z;
    const cross = vx * wz - vz * wx;
    return Math.abs(cross) < 0.05 * Math.hypot(vx, vz) * Math.hypot(wx, wz) ? 0 : Math.sign(cross);
  }

  /**
   * A parent is dividing: does the bud stay on, and where? Returns the place
   * for the newborn, or undefined if it drifts free: most do, unless adhesion
   * is high, and so does any bud of a raft that is full.
   *
   * A parent with a bond to spare buds outward: beside it, turned by its raft
   * genes from the line of its oldest bond, the same way round as the raft is
   * already curling. A parent whose bonds are all taken (or whose places are
   * all filled) buds into one of its bonds instead, if `splice` allows.
   */
  hold(parent: Being, pg: Genome, cg: Genome, rng: Rng, sure = false, splice = true): Hold | undefined {
    if (!sure) {
      const want = pg.behaviour.adhesion * raftRules.adhesion;
      if (!(want > 0) || rng() >= want) return undefined;
    }
    const mates = this.members(parent.id);
    if (mates.length >= raftRules.maxRaft) return undefined;
    const mine = this.links.get(parent.id) ?? [];
    if (mine.length < slotsOf(pg)) {
      const at = this.outward(parent, pg, cg, mates, rng);
      if (at) return at;
    }
    // between the parent and one of its neighbours: the newborn needs a bond for each
    if (!splice || !mine.length || slotsOf(cg) < 2) return undefined;
    const into = mine[Math.floor(rng() * mine.length)];
    const o = this.world.beings.get(into.a === parent.id ? into.b : into.a)!;
    return { x: (parent.x + o.x) / 2, z: (parent.z + o.z) / 2, into };
  }

  private outward(parent: Being, pg: Genome, cg: Genome, mates: number[], rng: Rng): Hold | undefined {
    const rest = restLength(phenotypeAt(pg, parent.age), phenotypeAt(cg, 0)); // the newborn is a larva
    // the bud swells out of the parent's side: it starts half a bond away, bound for a full one
    const place = (dx: number, dz: number): Hold | undefined =>
      this.free(mates, parent.x + dx * rest, parent.z + dz * rest, parent, rest)
        ? { x: parent.x + dx * rest * grown(0), z: parent.z + dz * rest * grown(0) } : undefined;
    const ref = this.neighbours(parent.id)[0];
    let ux = 0, uz = 0;
    if (ref !== undefined) {
      const r = this.world.beings.get(ref)!;
      ux = parent.x - r.x; uz = parent.z - r.z;
    }
    const len = Math.hypot(ux, uz);
    if (len < 1e-6) {
      // the first bud of a lone cell (or one hanging straight below its neighbour) may go any way
      const a = rng() * Math.PI * 2;
      return place(Math.cos(a), Math.sin(a));
    }
    ux /= len; uz /= len;
    // the gene's own sign only decides the first turn of a raft; after that it follows the curve that is there
    const gene = pg.raft?.bend ?? 0;
    const bend = Math.abs(gene) * (this.curl(parent, ref) || Math.sign(gene) || 1);
    // the first of its places that none of its own neighbours fills; if another cell of the raft is in the way there, it can't bud outward
    const held = this.neighbours(parent.id);
    for (const turn of TURNS.slice(0, slotsOf(pg) - 1)) {
      const a = turn * bend, c = Math.cos(a), s = Math.sin(a);
      const dx = ux * c - uz * s, dz = ux * s + uz * c;
      if (this.free(held, parent.x + dx * rest, parent.z + dz * rest, parent, rest)) return place(dx, dz);
    }
    return undefined;
  }

  /** Is there room for a bud here, or does a raft-mate already sit in the place? */
  private free(mates: number[], x: number, z: number, parent: Being, rest: number): boolean {
    for (const id of mates) {
      if (id === parent.id) continue;
      const o = this.world.beings.get(id)!;
      if (Math.hypot(o.x - x, o.y - parent.y, o.z - z) < rest * 0.7) return false;
    }
    return true;
  }

  /** The newborn stays on, where `hold()` said: a new bond to its parent, and if it went between two cells, one to the other in place of theirs. */
  attach(parent: number, child: number, at: Hold): Bond {
    if (at.into) {
      this.bond(at.into.a === parent ? at.into.b : at.into.a, child);
      this.cut(at.into);
    }
    return this.bond(parent, child);
  }

  /** Join two cells. */
  bond(x: number, y: number): Bond {
    const bond: Bond = { id: this.world.meta.nextId++, a: Math.min(x, y), b: Math.max(x, y), made: this.world.meta.tick };
    this.world.bonds.set(bond.id, bond);
    this.delta?.bondsAdded.push(bond.id);
    this.link(bond);
    return bond;
  }

  private cut(bond: Bond) {
    for (const id of [bond.a, bond.b]) {
      const l = this.links.get(id);
      if (!l) continue;
      const i = l.indexOf(bond);
      if (i >= 0) l.splice(i, 1);
      if (!l.length) this.links.delete(id);
      this.cells.delete(id);
    }
    this.forget(bond);
  }

  /**
   * Once every being has moved: the dead let go, stretched bonds tear, energy
   * evens out across the bonds that are left, and the bonds pull their cells
   * back into place. Now and then two cells of one raft that have come to touch
   * close a loop.
   */
  settle(dead: ReadonlySet<number>, dt: number, say: Say, once: Once): void {
    const world = this.world;
    if (!world.bonds.size) return;

    // --- the dead let go of their neighbours
    for (const id of dead) {
      const mine = this.links.get(id);
      if (!mine) continue;
      const freed = mine.map((bond) => (bond.a === id ? bond.b : bond.a));
      for (const bond of [...mine]) this.cut(bond);
      if (freed.length > 1) this.noticeTear(freed, `when #${id} died`, say, once);
    }

    // --- a bond stretched too far by this tick's pushing and shoving tears
    for (const bond of [...world.bonds.values()]) {
      const A = this.node(bond.a), B = this.node(bond.b);
      const d = Math.hypot(B.b.x - A.b.x, B.b.y - A.b.y, B.b.z - A.b.z);
      if (d <= this.restOf(bond, A, B) * raftRules.tear) continue;
      this.cut(bond);
      this.noticeTear([bond.a, bond.b], 'when a bond was stretched too far', say, once);
    }
    if (!world.bonds.size) return;

    // --- energy flows from the fuller cell to the emptier, toward equal fullness
    const k = Math.min(0.5, raftRules.share * dt);
    for (const bond of world.bonds.values()) {
      const A = this.node(bond.a), B = this.node(bond.b);
      const ca = A.ph.capacity * this.cell(bond.a, A.g)!.heart, cb = B.ph.capacity * this.cell(bond.b, B.g)!.heart;
      const flow = (k * (A.b.energy / ca - B.b.energy / cb) * (ca * cb)) / (ca + cb);
      A.b.energy -= flow;
      B.b.energy += flow;
    }

    // --- the bonds pull their cells back to one rest length apart (and the raft toward its shape)
    const pulls: { A: Node; B: Node; rest: number; k: number }[] = [];
    for (const bond of world.bonds.values()) {
      const A = this.node(bond.a), B = this.node(bond.b);
      pulls.push({ A, B, rest: this.restOf(bond, A, B), k: raftRules.stiffness });
    }
    const firm = pulls.length;
    if (raftRules.shape > 0) {
      // A cell keeps its neighbours at the turns its genes give, measured from its oldest bond (as its
      // buds were placed), by holding each of the others the right distance from that oldest neighbour.
      for (const [id, mine] of this.links) {
        if (mine.length < 2) continue;
        const P = this.node(id), bend = P.g.raft?.bend ?? 0;
        const reach = (o: number) => {
          const bond = mine.find((l) => l.a === o || l.b === o)!;
          return this.restOf(bond, P, this.node(o));
        };
        const [ref, ...others] = this.neighbours(id);
        const R = this.node(ref), r1 = reach(ref);
        others.forEach((o, j) => {
          const r2 = reach(o), turn = (TURNS[j] ?? 0) * bend;
          pulls.push({ A: R, B: this.node(o), rest: Math.sqrt(Math.max(0, r1 * r1 + r2 * r2 + 2 * r1 * r2 * Math.cos(turn))), k: raftRules.shape });
        });
      }
    }
    for (let pass = 0; pass < raftRules.passes; pass++) {
      for (const p of pulls) {
        const a = p.A.b, b = p.B.b;
        let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        let d = Math.hypot(dx, dy, dz);
        if (d < 1e-6) { dx = 1; dy = 0; dz = 0; d = 1e-6; } // exactly on top of each other: any way out will do
        const move = (p.k * (d - p.rest)) / (d * (p.A.w + p.B.w));
        a.x += dx * move * p.A.w; a.y += dy * move * p.A.w; a.z += dz * move * p.A.w;
        b.x -= dx * move * p.B.w; b.y -= dy * move * p.B.w; b.z -= dz * move * p.B.w;
      }
    }
    // a bond passes its cells' push along it: what one end gains in speed along the bond the other loses,
    // so the raft moves by the sum of its members' pushes
    for (let i = 0; i < firm; i++) {
      const a = pulls[i].A.b, b = pulls[i].B.b, wa = pulls[i].A.w, wb = pulls[i].B.w;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 1e-6) continue;
      const apart = ((b.vx - a.vx) * dx + (b.vy - a.vy) * dy + (b.vz - a.vz) * dz) / (d * d * (wa + wb));
      a.vx += dx * apart * wa; a.vy += dy * apart * wa; a.vz += dz * apart * wa;
      b.vx -= dx * apart * wb; b.vy -= dy * apart * wb; b.vz -= dz * apart * wb;
    }
    // no bond pulls a cell into the ground or out of the world
    for (const n of this.nodes.values()) {
      if (!this.links.has(n.b.id)) continue;
      const r = Math.hypot(n.b.x, n.b.z), lim = WORLD_RADIUS - n.ph.radius;
      if (r > lim) { n.b.x *= lim / r; n.b.z *= lim / r; }
      const floor = groundAt(n.b.x, n.b.z) + n.ph.radius;
      if (n.b.y < floor) n.b.y = floor;
    }

    // --- loops: two cells of one raft that touch, each with a bond to spare, join
    if (world.meta.tick % CLOSE_EVERY === 0) this.closeLoops(say, once);
    if (world.meta.tick % 50 === 0 && !world.meta.milestones.includes('raft-ashore')) this.noticeAshore(say, once);
  }

  private closeLoops(say: Say, once: Once) {
    const seen = new Set<number>();
    for (const start of [...this.links.keys()]) {
      if (seen.has(start)) continue;
      const ids = this.members(start);
      for (const id of ids) seen.add(id);
      if (ids.length < 4) continue;
      const open = ids.filter((id) => this.bondsOf(id) < slotsOf(this.node(id).g));
      for (let i = 0; i < open.length; i++) {
        for (let j = i + 1; j < open.length; j++) {
          const A = this.node(open[i]), B = this.node(open[j]);
          if (Math.hypot(B.b.x - A.b.x, B.b.y - A.b.y, B.b.z - A.b.z) > restLength(A.ph, B.ph) * raftRules.touch) continue;
          if (this.bondsOf(open[i]) >= slotsOf(A.g) || this.bondsOf(open[j]) >= slotsOf(B.g)) continue;
          if (this.near(open[i], open[j])) continue;
          this.noticeBond(this.bond(open[i], open[j]), say, once);
        }
      }
    }
  }

  /** Are two cells already joined, or joined to the same cell? Such neighbours touch all the time; that closes nothing. */
  private near(x: number, y: number): boolean {
    const mine = this.links.get(x) ?? [];
    const theirs = new Set<number>();
    for (const bond of this.links.get(y) ?? []) theirs.add(bond.a === y ? bond.b : bond.a);
    for (const bond of mine) {
      const o = bond.a === x ? bond.b : bond.a;
      if (o === y || theirs.has(o)) return true;
    }
    return false;
  }

  // ------------------------------------------------------------ the chronicle

  /** A bond was made: is the raft it belongs to a first of its kind? */
  noticeBond(bond: Bond, say: Say, once: Once): void {
    const child = bond.b, parent = bond.a;
    const lin = this.world.lineage.get(child);
    if (once('first-bond')) say('raft', `A bud did not let go: #${child} (generation ${lin?.generation ?? 0}) stayed joined to its parent #${parent}. Energy flows between them through the bond.`, child);
    const ids = this.members(child), n = ids.length;
    if (n < 3) return;
    let ends = 0, most = 0;
    for (const id of ids) { ends += this.bondsOf(id); most = Math.max(most, this.bondsOf(id)); }
    const shape = shapeOf(n, ends / 2, most);
    if (once('first-raft')) say('raft', `The first raft: ${n} cells of one lineage joined together, sharing what they eat.`, child);
    if (shape === 'ring' && once('first-ring')) say('raft', `A chain curled round until its ends met and joined: the first ring, ${n} cells in a wreath.`, child);
    if (shape === 'sheet' && once('first-sheet')) say('raft', `A raft has begun to spread sideways: one of its ${n} cells holds three bonds, and has no side left open to the world.`, child);
    for (const mark of CHAIN_MARKS) {
      if (shape === 'chain' && n >= mark && once(`chain-${mark}`)) say('raft', `A chain of ${n} cells moves as one string of beads.`, child);
    }
    for (const mark of SIZE_MARKS) {
      if (n >= mark && once(`raft-${mark}`)) say('raft', `A raft has grown to ${n} cells (a ${shape}).`, child);
    }
  }

  /** Cells that were joined through a bond or a cell now gone: did the raft come apart into pieces that are still rafts? */
  private noticeTear(freed: number[], how: string, say: Say, once: Once) {
    if (this.world.meta.milestones.includes('raft-torn')) return;
    const first = this.members(freed[0]);
    if (first.length < 2) return;
    const other = freed.find((id) => !first.includes(id) && this.bondsOf(id) > 0);
    if (other === undefined) return;
    const second = this.members(other).length;
    // two pairs are not much of a story: at least one piece must still be a raft
    if (Math.max(first.length, second) < 3 || !once('raft-torn')) return;
    say('raft', `A raft was torn in two ${how}. The pieces carry on by themselves: ${first.length} cells and ${second}.`, freed[0]);
  }

  private noticeAshore(say: Say, once: Once) {
    const seen = new Set<number>();
    for (const start of this.links.keys()) {
      if (seen.has(start)) continue;
      const ids = this.members(start);
      for (const id of ids) seen.add(id);
      if (ids.length < 3) continue;
      let settled = 0;
      for (const id of ids) {
        const n = this.node(id);
        if (!onLand(n.b, n.g)) { settled = 0; break; }
        if (n.b.age >= 100) settled++; // washed up is not the same as living there
      }
      if (settled >= 3 && once('raft-ashore')) {
        say('raft', `A raft is living on the shore: ${ids.length} cells joined in a crust. Only the cells at its edge dry out.`, start);
        return;
      }
    }
  }
}

/**
 * Grow a raft of up to `cells` cells from one cell, by the rules a living raft
 * follows (same places, same bonds), without waiting for it to eat: every bud
 * stays on and is a copy of its parent. The oldest cell that can bud outward
 * goes first; with `splice`, once none can, cells bud into their bonds. For
 * tests, and for trying shapes out. Returns the ids of the raft's cells.
 */
export function growRaft(world: World, founder: number, cells: number, rng: Rng, splice = false): number[] {
  const say: Say = () => {}, once: Once = () => false;
  const ids = [founder];
  while (ids.length < cells) {
    const rafts = new Rafts(world);
    let at: Hold | undefined, pid = founder;
    for (const within of splice ? [false, true] : [false]) {
      for (const id of ids) {
        const lin = world.lineage.get(id)!;
        at = rafts.hold(world.beings.get(id)!, lin.genome, lin.genome, rng, true, within);
        if (at) { pid = id; break; }
      }
      if (at) break;
    }
    if (!at) break;
    const parent = world.beings.get(pid)!, lin = world.lineage.get(pid)!;
    const id = world.meta.nextId++;
    // an outward bud is put straight where it is bound for, its bond full-grown, so the shape comes out exact;
    // and it is put there grown up, at a grown cell's distance (a newborn in the world is a larva, held closer)
    const adult = phenotype(lin.genome);
    const k = at.into ? 1 : restLength(adult, adult) / restLength(phenotypeAt(lin.genome, parent.age), phenotypeAt(lin.genome, 0)) / grown(0);
    world.beings.set(id, { id, x: parent.x + (at.x - parent.x) * k, y: parent.y, z: parent.z + (at.z - parent.z) * k, vx: 0, vy: 0, vz: 0, energy: parent.energy, age: adult.grownAt });
    world.lineage.set(id, { beingId: id, parentId: pid, generation: lin.generation + 1, born: world.meta.tick, genome: lin.genome });
    const bond = rafts.attach(pid, id, at);
    if (!at.into) bond.made -= BOND_GROW_TICKS;
    ids.push(id);
    // let the bonds settle (a bud that went between two cells has to push them apart), and any loop close, before the next bud
    for (let i = 0; i < (at.into ? BOND_GROW_TICKS + 20 : CLOSE_EVERY); i++) {
      world.meta.tick++;
      new Rafts(world).settle(new Set(), 0.1, say, once);
    }
  }
  return ids;
}
