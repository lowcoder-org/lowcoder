import { CachedNode } from "./cachedNode";
import { CodeNode } from "./codeNode";
import { FetchCheckNode } from "./fetchCheckNode";
import { FunctionNode } from "./functionNode";
import { fromRecord } from "./recordNode";
import { fromValue } from "./simpleNode";
import { wrapContext } from "./wrapContextNode";
import { WrapContextNodeV2 } from "./wrapContextNodeV2";
import { WrapNode } from "./wrapNode";

// the wrapper nodes mostly delegate to their child: these tests pin what is delegated and with which
// exposing nodes, using a query-like dependency that is still fetching

const RUNNING_QUERY = { isFetching: true, latestEndTime: 0 };
const runningQueryFields = () => ({
  isFetching: fromValue(RUNNING_QUERY.isFetching),
  latestEndTime: fromValue(RUNNING_QUERY.latestEndTime),
});
const runningQuery = () => fromRecord(runningQueryFields());
const BUSY = { isFetching: true, ready: false };
const IDLE = { isFetching: false, ready: true };

describe("FunctionNode", () => {
  it("delegates children, dependency values and fetch info to its child", () => {
    const code = new CodeNode("{{n}} {{q.isFetching}}");
    const node = new FunctionNode(code, (v) => v.value);
    const exposing = { n: fromValue(1), q: runningQuery() };
    expect(node.evaluate(exposing)).toBe("1 true");
    expect(node.getChildren()).toEqual([code]);
    expect(node.getChildren()[0]).toBe(code);
    expect(node.dependValues()).toEqual({ n: 1, "q.isFetching": true });
    expect(node.fetchInfo(exposing)).toEqual(BUSY);
  });
});

describe("CachedNode", () => {
  it("delegates dependency values and fetch info to the wrapped node", () => {
    const code = new CodeNode("{{n}} {{q}}");
    const node = new CachedNode(code);
    const exposing = { n: fromValue(1), q: runningQuery() };
    node.evaluate(exposing);
    expect(node.getChildren()).toHaveLength(1);
    expect(node.fetchInfo(exposing)).toEqual(BUSY);
    expect(node.dependValues()).toEqual({ n: 1, q: RUNNING_QUERY });
  });

  it("reports idle when nothing is being fetched", () => {
    expect(new CachedNode(new CodeNode("{{n}}")).fetchInfo({ n: fromValue(1) })).toEqual(IDLE);
  });
});

describe("wrapContext", () => {
  it("delegates children, dependency values and fetch info; the evaluated function can add context", () => {
    const code = new CodeNode("{{n}} {{extra}}");
    const node = wrapContext(code);
    const exposing = { n: fromValue(1), q: runningQuery() };
    const fn = node.evaluate(exposing);
    expect(fn().value).toBe("1 ");
    expect(fn({ extra: "E" }).value).toBe("1 E");
    expect(node.fetchInfo(exposing)).toEqual(IDLE);
    expect(wrapContext(new CodeNode("{{q}}")).fetchInfo(exposing)).toEqual(BUSY);
    // the dependencies of the last call, which had the extra context
    expect(node.dependValues()).toEqual({ n: 1, extra: "E" });
    expect((node as unknown as { getChildren(): unknown[] }).getChildren()).toEqual([code]);
  });
});

describe("WrapContextNodeV2", () => {
  it("asks the child for fetch info with the param nodes added to the exposing nodes", () => {
    const child = new CodeNode("{{q}}");
    const node = new WrapContextNodeV2(child, { q: runningQuery() });
    expect(node.fetchInfo({})).toEqual(BUSY);
    // without the param node the child sees no query
    expect(new CodeNode("{{q}}").fetchInfo({})).toEqual(IDLE);
  });

  it("param nodes shadow exposing nodes of the same name", () => {
    const child = new CodeNode("{{q}}");
    const node = new WrapContextNodeV2(child, { q: fromValue("shadow") });
    expect(node.fetchInfo({ q: runningQuery() })).toEqual(IDLE);
  });

  it("delegates children and dependency values", () => {
    const child = new CodeNode("{{n}}");
    const node = new WrapContextNodeV2(child, { n: fromValue(2) });
    expect((node.evaluate({}) as { value: unknown }).value).toBe(2);
    expect(node.getChildren()).toEqual([child]);
    expect(node.dependValues()).toEqual({ n: 2 });
  });
});

describe("WrapNode", () => {
  it("uses the module's nodes instead of the outer exposing nodes, also for fetch info", () => {
    const wrapped = new WrapNode(new CodeNode("{{q}}"), { q: runningQuery() });
    expect(wrapped.fetchInfo({ q: fromValue("outer") })).toEqual(BUSY);
    const outerOnly = new WrapNode(new CodeNode("{{q}}"), {});
    expect(outerOnly.fetchInfo({ q: runningQuery() })).toEqual(IDLE);
  });

  it("an empty input list leaves the module nodes alone", () => {
    const wrapped = new WrapNode(new CodeNode("{{n}}"), { n: fromValue(7) }, {}, {});
    expect(wrapped.evaluate({ n: fromValue(1) }).value).toBe(7);
  });

  it("skips an input that names an exposing node that does not exist, without taking the outer node of that name", () => {
    const wrapped = new WrapNode(new CodeNode("[{{n}}, {{input}}]"), { n: fromValue(7) }, {}, { input: "missing" });
    const result = wrapped.evaluate({ input: fromValue("outer-input") });
    expect(result.msg).toBeUndefined();
    // neither the module nor the (unmapped) outer scope provides `input`: it stays empty
    expect(result.value).toBe("[7, ]");
  });

  it("a module node of the same name survives an input that could not be resolved", () => {
    const wrapped = new WrapNode(
      new CodeNode("[{{n}}, {{input}}]"),
      { n: fromValue(7), input: fromValue("module-input") },
      {},
      { input: "missing" }
    );
    expect(wrapped.evaluate({ input: fromValue("outer-input") }).value).toBe("[7, module-input]");
  });

  it("maps an input to the exposing node it names", () => {
    const wrapped = new WrapNode(new CodeNode("{{input}}"), {}, {}, { input: "outer" });
    expect(wrapped.evaluate({ outer: fromValue("from outside") }).value).toBe("from outside");
  });

  it("has the delegate as its only child and reports no dependency values of its own", () => {
    const delegate = new CodeNode("{{n}}");
    const wrapped = new WrapNode(delegate, { n: fromValue(1) });
    wrapped.evaluate({});
    expect(wrapped.getChildren()).toEqual([delegate]);
    expect(wrapped.dependValues()).toEqual({});
  });

  it("a fresh wrapper of the same node does not invalidate the evaluation cache of its dependents", () => {
    const delegate = fromValue("payload");
    const dependent = new CodeNode("{{w}}");
    const first = dependent.evaluate({ w: new WrapNode(delegate, {}) });
    const second = dependent.evaluate({ w: new WrapNode(delegate, {}) });
    expect(second).toBe(first);
    // a different delegate is a real change
    const third = dependent.evaluate({ w: new WrapNode(fromValue("other"), {}) });
    expect(third).not.toBe(first);
    expect(third.value).toBe("other");
  });
});

describe("FetchCheckNode", () => {
  it("delegates children and dependency values and evaluates to the child's fetch info", () => {
    const code = new CodeNode("{{n}} {{q}}");
    const exposing = { n: fromValue(1), q: runningQuery() };
    code.evaluate(exposing);
    const node = new FetchCheckNode(code);
    expect(node.getChildren()).toEqual([code]);
    expect(node.dependValues()).toEqual({ n: 1, q: RUNNING_QUERY });
    expect(node.evaluate(exposing)).toEqual(BUSY);
  });

  it("hands its options to the child's fetch info", () => {
    const manual = fromRecord({ ...runningQueryFields(), triggerType: fromValue("manual") });
    const code = new CodeNode("{{q}}");
    expect(new FetchCheckNode(code, { ignoreManualDepReadyStatus: true }).evaluate({ q: manual })).toEqual(IDLE);
    expect(new FetchCheckNode(new CodeNode("{{q}}")).evaluate({ q: manual })).toEqual(BUSY);
  });
});
