/**
 * Marks the comps whose cached `node()` no longer matches their state because a reduce of `UPDATE_NODES_V2` changed
 * that state after the evaluation had read it.
 *
 * A reduce of `UPDATE_NODES_V2` normally only stores values the evaluation has just produced, so a comp keeps its cached
 * node across it. A comp that replaces a child's state during that reduce (applying a changed default value, for
 * example) makes the node of that child, and so of every ancestor, stale: the next evaluation would still read the old
 * state. The comp that does this marks the instance it returns. A parent that is built from a marked child is marked
 * as well and drops its cached node, and whoever drives the evaluation (see `isNodeInvalidatedByReduce`) evaluates
 * once more.
 *
 * The mark belongs to one instance. A `MultiBaseComp` that changes its children (`setChildren`, so `setChild`) starting
 * from a marked comp stays marked, because a comp that rebuilds the result of `super.reduce` must not lose the mark.
 * Any other copy of a marked comp is not marked. A parent that is not a `MultiBaseComp` does not pass the mark on, and
 * one that keeps a comp outside its `children` (a loaded module, for example) has to mark itself.
 */
const invalidatedByReduce = new WeakSet<object>();

export function markNodeInvalidatedByReduce<T extends object>(comp: T): T {
  invalidatedByReduce.add(comp);
  return comp;
}

export function isNodeInvalidatedByReduce(comp: object): boolean {
  return invalidatedByReduce.has(comp);
}
