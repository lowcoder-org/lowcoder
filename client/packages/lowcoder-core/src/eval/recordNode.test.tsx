import { CodeNode } from "./codeNode";
import { Node } from "./node";
import { fromRecord, RecordNode } from "./recordNode";
import { fromValue } from "./simpleNode";

// an exposed query-like record: what CodeNode.fetchInfo reads from its dependencies
const query = (isFetching: boolean, latestEndTime: number): Node<unknown> =>
  fromRecord({ isFetching: fromValue(isFetching), latestEndTime: fromValue(latestEndTime) });

describe("RecordNode evaluation", () => {
  it("evaluates every child and returns the record of the values", () => {
    const node = fromRecord({ a: fromValue(1), b: fromValue("x") });
    expect(node.type).toBe("record");
    expect(node.evaluate()).toEqual({ a: 1, b: "x" });
  });

  it("evaluates nested records", () => {
    const node = fromRecord({ outer: fromRecord({ inner: fromValue(true) }) });
    expect(node.evaluate()).toEqual({ outer: { inner: true } });
  });

  it("an empty record evaluates to an empty object", () => {
    expect(fromRecord({}).evaluate()).toEqual({});
  });

  it("passes the exposing nodes to code children", () => {
    const node = fromRecord({ sum: new CodeNode("{{n1 + n2}}"), name: new CodeNode("hi {{s}}") });
    const result = node.evaluate({ n1: fromValue(1), n2: fromValue(2), s: fromValue("there") }) as any;
    expect(result.sum.value).toBe(3);
    expect(result.name.value).toBe("hi there");
  });

  it("returns the cached value for an unchanged dependency set", () => {
    const node = fromRecord({ a: fromValue(1) });
    const first = node.evaluate();
    expect(node.evaluate()).toBe(first);
  });

  it("reevaluates when the exposed dependency is replaced", () => {
    const node = fromRecord({ c: new CodeNode("{{n}}") });
    expect((node.evaluate({ n: fromValue(1) }) as any).c.value).toBe(1);
    expect((node.evaluate({ n: fromValue(2) }) as any).c.value).toBe(2);
  });

  it("exposes its children", () => {
    const a = fromValue(1);
    const b = fromValue(2);
    const node = fromRecord({ a, b });
    expect(node.getChildren()).toEqual([a, b]);
    expect(node.getChildren()[0]).toBe(a);
    expect(fromRecord({}).getChildren()).toEqual([]);
  });
});

describe("RecordNode.filterNodes", () => {
  it("collects the nodes the children depend on, with their paths", () => {
    const n1 = fromValue(1);
    const n2 = fromValue(2);
    const node = fromRecord({ x: new CodeNode("{{n1}}"), y: new CodeNode("{{n1}} {{n2}}") });
    const filtered = node.filterNodes({ n1, n2, unused: fromValue(3) });
    expect(filtered.size).toBe(2);
    expect(Array.from(filtered.get(n1) ?? [])).toEqual(["n1"]);
    expect(Array.from(filtered.get(n2) ?? [])).toEqual(["n2"]);
  });

  it("is empty when no child depends on an exposed node", () => {
    const node = fromRecord({ x: new CodeNode("{{ 1 }}"), y: fromValue(2) });
    expect(node.filterNodes({ n1: fromValue(1) }).size).toBe(0);
  });
});

describe("RecordNode.dependValues", () => {
  const exposing = () => ({ n1: fromValue(1), n2: fromValue(2) });

  it("is empty for an empty record and for children without dependencies", () => {
    expect(fromRecord({}).dependValues()).toEqual({});
    const node = fromRecord({ a: fromValue(1) });
    node.evaluate();
    expect(node.dependValues()).toEqual({});
  });

  it("with a single child returns that child's dependency values", () => {
    const node = fromRecord({ x: new CodeNode("{{n1}}") });
    node.evaluate(exposing());
    expect(node.dependValues()).toEqual({ n1: 1 });
    expect(node.dependNames()).toEqual(["n1"]);
  });

  it("with several children merges all dependency values by path", () => {
    const node = fromRecord({ x: new CodeNode("{{n1}}"), y: new CodeNode("{{n2}}") });
    node.evaluate(exposing());
    expect(node.dependValues()).toEqual({ n1: 1, n2: 2 });
    expect(node.dependNames().sort()).toEqual(["n1", "n2"]);
  });

  it("children that depend on the same path contribute one entry", () => {
    const shared = { n1: fromValue("first") };
    const node = fromRecord({ x: new CodeNode("{{n1}}"), y: new CodeNode("{{n1}}") });
    node.evaluate(shared);
    expect(node.dependValues()).toEqual({ n1: "first" });
  });

  it("one node exposed under two names keeps both paths, whichever child names which", () => {
    const shared = fromValue("first");
    const exposing = { n1: shared, alias: shared };
    const node = fromRecord({ x: new CodeNode("{{n1}}"), y: new CodeNode("{{alias}}") });
    node.evaluate(exposing);
    expect(node.dependValues()).toEqual({ n1: "first", alias: "first" });
    const filtered = node.filterNodes(exposing);
    expect(filtered.size).toBe(1);
    expect(Array.from(filtered.get(shared) ?? []).sort()).toEqual(["alias", "n1"]);
  });
});

describe("RecordNode.fetchInfo", () => {
  it("an empty record is idle and ready", () => {
    expect(fromRecord({}).fetchInfo({})).toEqual({ isFetching: false, ready: true });
  });

  it("is idle and ready when no child depends on a query", () => {
    const node: RecordNode<Record<string, Node<unknown>>> = fromRecord({ a: fromValue(1), b: new CodeNode("{{n}}") });
    expect(node.fetchInfo({ n: fromValue(1) })).toEqual({ isFetching: false, ready: true });
  });

  it("is fetching, not ready, when a child depends on a running query that never finished", () => {
    const node = fromRecord({ a: new CodeNode("{{q}}") });
    expect(node.fetchInfo({ q: query(true, 0) })).toEqual({ isFetching: true, ready: false });
  });

  it("is ready once every dependency query has finished at least once", () => {
    const node = fromRecord({ a: new CodeNode("{{q1}}"), b: new CodeNode("{{q2}}") });
    expect(node.fetchInfo({ q1: query(false, 10), q2: query(false, 20) })).toEqual({
      isFetching: false,
      ready: true,
    });
  });

  it("is fetching when any child is fetching, and not ready when any child is not ready", () => {
    const fetching = fromRecord({ a: new CodeNode("{{q1}}"), b: new CodeNode("{{q2}}") });
    expect(fetching.fetchInfo({ q1: query(false, 10), q2: query(true, 20) })).toEqual({
      isFetching: true,
      ready: true,
    });
    const notReady = fromRecord({ a: new CodeNode("{{q1}}"), b: new CodeNode("{{q2}}") });
    expect(notReady.fetchInfo({ q1: query(false, 10), q2: query(false, 0) })).toEqual({
      isFetching: false,
      ready: false,
    });
  });

  it("a later ready child cannot undo an earlier not-ready one, nor an idle one an earlier fetching one", () => {
    const node = fromRecord({ a: new CodeNode("{{q1}}"), b: new CodeNode("{{q2}}") });
    expect(node.fetchInfo({ q1: query(true, 0), q2: query(false, 5) })).toEqual({
      isFetching: true,
      ready: false,
    });
  });

  it("passes the options through to the children (a manual query can be ignored)", () => {
    const manual = fromRecord({
      isFetching: fromValue(true),
      latestEndTime: fromValue(0),
      triggerType: fromValue("manual"),
    });
    const node = fromRecord({ a: new CodeNode("{{q}}") });
    expect(node.fetchInfo({ q: manual }, { ignoreManualDepReadyStatus: true })).toEqual({
      isFetching: false,
      ready: true,
    });
    const counted = fromRecord({ a: new CodeNode("{{q}}") });
    expect(counted.fetchInfo({ q: manual })).toEqual({ isFetching: true, ready: false });
  });
});
