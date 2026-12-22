import { fromValue } from "../simpleNode";
import { Node } from "../node";
import { addDepend, addDepends } from "./dependMap";

describe("addDepend", () => {
  it("creates the entry for a new node with the given paths (array or set)", () => {
    const target = new Map<Node<unknown>, Set<string>>();
    const a = fromValue(1);
    const b = fromValue(2);
    addDepend(target, a, ["x", "y"]);
    addDepend(target, b, new Set(["z"]));
    expect(Array.from(target.get(a) ?? [])).toEqual(["x", "y"]);
    expect(Array.from(target.get(b) ?? [])).toEqual(["z"]);
  });

  it("adds to the existing entry without duplicating paths", () => {
    const target = new Map<Node<unknown>, Set<string>>();
    const a = fromValue(1);
    addDepend(target, a, ["x"]);
    addDepend(target, a, ["x", "y"]);
    expect(target.size).toBe(1);
    expect(Array.from(target.get(a) ?? [])).toEqual(["x", "y"]);
  });

  it("ignores an undefined node and creates no entry", () => {
    const target = new Map<Node<unknown>, Set<string>>();
    addDepend(target, undefined, ["x"]);
    expect(target.size).toBe(0);
  });
});

describe("addDepends", () => {
  it("merges all entries of the source into the target and returns the target", () => {
    const a = fromValue(1);
    const b = fromValue(2);
    const target = new Map<Node<unknown>, Set<string>>([[a, new Set(["p"])]]);
    const source = new Map<Node<unknown>, Set<string>>([
      [a, new Set(["q"])],
      [b, new Set(["r"])],
    ]);
    expect(addDepends(target, source)).toBe(target);
    expect(Array.from(target.get(a) ?? []).sort()).toEqual(["p", "q"]);
    expect(Array.from(target.get(b) ?? [])).toEqual(["r"]);
    // the source is only read
    expect(Array.from(source.get(a) ?? [])).toEqual(["q"]);
  });

  it("returns the untouched target when there is no source", () => {
    const target = new Map<Node<unknown>, Set<string>>();
    expect(addDepends(target)).toBe(target);
    expect(target.size).toBe(0);
  });
});
