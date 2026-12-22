import { CodeNode } from "../codeNode";
import { Node } from "../node";
import { fromRecord, RecordNode } from "../recordNode";
import { fromValue } from "../simpleNode";
import {
  dependsErrorMessage,
  getErrorMessage,
  mergeNode,
  mergeNodesWithSameName,
  nodeIsRecord,
} from "./nodeUtils";

const asRecord = (node: Node<unknown>) => {
  expect(nodeIsRecord(node)).toBe(true);
  return (node as RecordNode<Record<string, Node<unknown>>>).children;
};

describe("dependsErrorMessage", () => {
  it("names the code of the node that caused the cycle", () => {
    expect(dependsErrorMessage(new CodeNode("{{a + b}}"))).toBe(
      'DependencyError: "{{a + b}}" caused a cyclic dependency.'
    );
  });
});

describe("getErrorMessage", () => {
  it("formats an Error as name and message", () => {
    expect(getErrorMessage(new RangeError("out of range"))).toBe("RangeError: out of range");
  });

  it("puts the hint of a TypeError in front", () => {
    const err = Object.assign(new TypeError("x is not a function"), { hint: "Did you mean y?" });
    expect(getErrorMessage(err)).toBe("Did you mean y?\nTypeError: x is not a function");
  });

  it("a TypeError without hint is formatted like any Error", () => {
    expect(getErrorMessage(new TypeError("bad"))).toBe("TypeError: bad");
  });

  it("a hint on a non-TypeError is ignored", () => {
    const err = Object.assign(new Error("boom"), { hint: "ignored" });
    expect(getErrorMessage(err)).toBe("Error: boom");
  });

  it("an empty hint on a TypeError is treated as no hint", () => {
    const err = Object.assign(new TypeError("bad"), { hint: "" });
    expect(getErrorMessage(err)).toBe("TypeError: bad");
  });

  it.each([["a string", "text"], ["a number", 3], ["null", null], ["undefined", undefined], ["an object", { message: "m" }]])(
    "reports %s that was thrown instead of an Error as unknown",
    (_name, thrown) => {
      expect(getErrorMessage(thrown)).toBe("UnknownError: unknown exception during eval");
    }
  );
});

describe("nodeIsRecord", () => {
  it("is true only for record nodes", () => {
    expect(nodeIsRecord(fromRecord({}))).toBe(true);
    expect(nodeIsRecord(fromValue(1))).toBe(false);
    expect(nodeIsRecord(new CodeNode("{{1}}"))).toBe(false);
  });
});

describe("mergeNode", () => {
  it("returns the second node when there is no first one or both are the same node", () => {
    const n = fromRecord({ a: fromValue(1) });
    expect(mergeNode(undefined, n)).toBe(n);
    expect(mergeNode(n, n)).toBe(n);
  });

  it("merges the children of two record nodes, keeping the others", () => {
    const x = fromValue("x");
    const y = fromValue("y");
    const merged = asRecord(mergeNode(fromRecord({ a: x }), fromRecord({ b: y })));
    expect(Object.keys(merged)).toEqual(["a", "b"]);
    expect(merged.a).toBe(x);
    expect(merged.b).toBe(y);
  });

  it("merges nested records recursively", () => {
    const x = fromValue("x");
    const y = fromValue("y");
    const merged = asRecord(
      mergeNode(fromRecord({ a: fromRecord({ p: x }) }), fromRecord({ a: fromRecord({ q: y }) }))
    );
    const inner = asRecord(merged.a);
    expect(inner.p).toBe(x);
    expect(inner.q).toBe(y);
  });

  it("does not modify its inputs", () => {
    const left = fromRecord({ a: fromValue(1) });
    mergeNode(left, fromRecord({ b: fromValue(2) }));
    expect(Object.keys(left.children)).toEqual(["a"]);
  });

  it("throws when two different nodes meet where one of them is no record", () => {
    expect(() => mergeNode(fromValue(1), fromValue(2))).toThrow("unevaledNode should be type of RecordNode");
    expect(() => mergeNode(fromRecord({}), fromValue(2))).toThrow("unevaledNode should be type of RecordNode");
    expect(() => mergeNode(fromValue(1), fromRecord({}))).toThrow("unevaledNode should be type of RecordNode");
  });
});

describe("mergeNodesWithSameName", () => {
  it("returns an empty map for no dependencies", () => {
    expect(mergeNodesWithSameName(new Map())).toEqual({});
  });

  it("maps a plain name to the node itself", () => {
    const n = fromValue(1);
    const result = mergeNodesWithSameName(new Map([[n, new Set(["input1"])]]));
    expect(Object.keys(result)).toEqual(["input1"]);
    expect(result.input1).toBe(n);
  });

  it("nests the node under a record per path segment", () => {
    const n = fromValue(1);
    const result = mergeNodesWithSameName(new Map([[n, new Set(["a.b.c"])]]));
    expect(Object.keys(result)).toEqual(["a"]);
    const b = asRecord(result.a);
    expect(Object.keys(b)).toEqual(["b"]);
    const c = asRecord(b.b);
    expect(c.c).toBe(n);
  });

  it("merges paths that share the first segment into one record", () => {
    const n1 = fromValue(1);
    const n2 = fromValue(2);
    const result = mergeNodesWithSameName(
      new Map([
        [n1, new Set(["a.b"])],
        [n2, new Set(["a.c"])],
      ])
    );
    const a = asRecord(result.a);
    expect(a.b).toBe(n1);
    expect(a.c).toBe(n2);
  });

  it("handles several paths of one node and several names", () => {
    const n1 = fromValue(1);
    const n2 = fromValue(2);
    const result = mergeNodesWithSameName(
      new Map([
        [n1, new Set(["x.p", "x.q"])],
        [n2, new Set(["y"])],
      ])
    );
    expect(Object.keys(result).sort()).toEqual(["x", "y"]);
    const x = asRecord(result.x);
    expect(x.p).toBe(n1);
    expect(x.q).toBe(n1);
    expect(result.y).toBe(n2);
  });

  it("throws when a name is bound to a plain node and to a different node", () => {
    const n1 = fromValue(1);
    const n2 = fromValue(2);
    expect(() =>
      mergeNodesWithSameName(
        new Map([
          [n1, new Set(["a"])],
          [n2, new Set(["a"])],
        ])
      )
    ).toThrow("unevaledNode should be type of RecordNode");
  });

  it("a plain binding and a nested path under the same name cannot be merged", () => {
    const plain = fromValue(1);
    const nested = fromValue(2);
    expect(() =>
      mergeNodesWithSameName(
        new Map([
          [plain, new Set(["a"])],
          [nested, new Set(["a.b"])],
        ])
      )
    ).toThrow("unevaledNode should be type of RecordNode");
  });
});
