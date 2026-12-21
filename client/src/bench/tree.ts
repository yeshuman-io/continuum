/**
 * Editing a body program by hand (the grammar is in server/src/sim/grow.ts). A node is found by its path
 * from the core: a number steps into a part's `kids`, 'of' steps into an operator's sub-body. Every edit
 * returns a fresh copy of the body; the bench then puts it through `sanitize()`, the same guard every
 * genome passes, and says so when the guard had to change something.
 */
import { AXES, MAX_REPEAT, MAX_RING, ROLES, SHAPES, type Axis, type BodyNode, type PartNode, type Role, type Shape, type Vec3 } from '@sim';

export type Step = number | 'of';
export type Path = Step[];

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function nodeAt(root: BodyNode, path: Path): BodyNode | undefined {
  let n: BodyNode | undefined = root;
  for (const s of path) {
    if (!n) return undefined;
    n = s === 'of' ? (n.op === 'part' ? undefined : n.of) : n.op === 'part' ? n.kids?.[s] : undefined;
  }
  return n;
}

/** The node's sub-bodies with the step that reaches each. */
export function childrenOf(n: BodyNode): { step: Step; node: BodyNode }[] {
  if (n.op === 'part') return (n.kids ?? []).map((node, i) => ({ step: i, node }));
  return [{ step: 'of', node: n.of }];
}

/** Put `next` where `path` points (or take the node away, with `undefined`). The core cannot be taken away. */
export function setAt(root: PartNode, path: Path, next: BodyNode | undefined): PartNode {
  if (!path.length) return next && next.op === 'part' ? copy(next) : copy(root);
  const out = copy(root);
  const parent = nodeAt(out, path.slice(0, -1));
  const last = path[path.length - 1];
  if (!parent) return out;
  if (last === 'of') {
    if (parent.op === 'part') return out;
    if (next) (parent as { of: BodyNode }).of = copy(next);
    else return setAt(out, path.slice(0, -1), undefined); // an operator with nothing in it goes too
  } else if (parent.op === 'part' && parent.kids) {
    if (next) parent.kids[last] = copy(next);
    else parent.kids.splice(last, 1);
  }
  return out;
}

export type Wrapper = 'repeat' | 'mirror' | 'ring';

/** Set the node in an operator: a chain (parts only), a pair, or a ring. */
export function wrap(root: PartNode, path: Path, how: Wrapper): PartNode {
  const n = nodeAt(root, path);
  if (!n || !path.length) return root;
  if (how === 'repeat') {
    if (n.op !== 'part') return root;
    return setAt(root, path, { op: 'repeat', n: 3, taper: 0.85, bend: 0, twist: 0, of: copy(n) });
  }
  if (how === 'mirror') return setAt(root, path, { op: 'mirror', of: copy(n) });
  return setAt(root, path, { op: 'ring', n: 4, axis: 'z', of: copy(n) });
}

/** Take an operator away and keep what it grew, once. */
export function unwrap(root: PartNode, path: Path): PartNode {
  const n = nodeAt(root, path);
  if (!n || n.op === 'part') return root;
  return setAt(root, path, n.of);
}

/** A new bud on a part: a small sphere of the given role. */
export function bud(root: PartNode, path: Path, role: Role = 'eye'): PartNode {
  const out = copy(root);
  const n = nodeAt(out, path);
  if (!n || n.op !== 'part') return root;
  (n.kids ??= []).push({ op: 'part', shape: 'sphere', role, size: 0.35, dir: [0, 1, 0] });
  return out;
}

/** A copy of the sub-body beside it, on the same parent. */
export function duplicate(root: PartNode, path: Path): PartNode {
  const last = path[path.length - 1];
  if (typeof last !== 'number') return root;
  const out = copy(root);
  const parent = nodeAt(out, path.slice(0, -1));
  if (!parent || parent.op !== 'part' || !parent.kids) return root;
  parent.kids.splice(last + 1, 0, copy(parent.kids[last]));
  return out;
}

/** Change one field of the node at `path`. */
export function setField(root: PartNode, path: Path, field: string, value: number | string | Vec3): PartNode {
  const out = copy(root);
  const n = nodeAt(out, path) as unknown as Record<string, unknown> | undefined;
  if (!n) return root;
  n[field] = value;
  return out;
}

/** The controls a node offers: what can be set, and in what range. */
export type Field =
  | { key: string; label: string; kind: 'range'; min: number; max: number; step: number }
  | { key: string; label: string; kind: 'choice'; options: readonly string[] }
  | { key: 'dir'; label: string; kind: 'dir' };

export function fieldsOf(n: BodyNode, isCore: boolean): Field[] {
  switch (n.op) {
    case 'part':
      return [
        { key: 'shape', label: 'Shape', kind: 'choice', options: SHAPES as readonly Shape[] },
        ...(isCore ? [] : [{ key: 'role', label: 'Organ', kind: 'choice', options: ROLES.filter((r) => r !== 'core') } as Field]),
        { key: 'size', label: 'Size', kind: 'range', min: 0.15, max: 2.2, step: 0.01 },
        ...(isCore ? [] : [{ key: 'dir', label: 'Direction', kind: 'dir' } as Field]),
      ];
    case 'repeat':
      return [
        { key: 'n', label: 'Segments', kind: 'range', min: 2, max: MAX_REPEAT, step: 1 },
        { key: 'taper', label: 'Taper', kind: 'range', min: 0.6, max: 1.15, step: 0.01 },
        { key: 'bend', label: 'Bend', kind: 'range', min: -1.2, max: 1.2, step: 0.01 },
        { key: 'twist', label: 'Twist', kind: 'range', min: -1.6, max: 1.6, step: 0.01 },
      ];
    case 'ring':
      return [
        { key: 'n', label: 'Copies', kind: 'range', min: 2, max: MAX_RING, step: 1 },
        { key: 'axis', label: 'Around', kind: 'choice', options: AXES as readonly Axis[] },
      ];
    case 'mirror':
      return [];
  }
}

/** A short name for a node in the tree. */
export function labelOf(n: BodyNode, isCore: boolean): string {
  switch (n.op) {
    case 'part': return isCore ? `core · ${n.shape} · ${n.size.toFixed(2)}` : `${n.role} · ${n.shape} · ${n.size.toFixed(2)}`;
    case 'repeat': return `chain ×${n.n} · taper ${n.taper.toFixed(2)}${Math.abs(n.bend) > 0.01 ? ` · bend ${n.bend.toFixed(2)}` : ''}${Math.abs(n.twist) > 0.01 ? ` · twist ${n.twist.toFixed(2)}` : ''}`;
    case 'mirror': return 'pair (mirrored)';
    case 'ring': return `ring ×${n.n} around ${n.axis}`;
  }
}

export const samePath = (a: Path | undefined, b: Path | undefined) => !!a && !!b && a.length === b.length && a.every((s, i) => s === b[i]);
