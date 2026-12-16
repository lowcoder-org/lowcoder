import { indexKeyToRecord, toDisplayIndex } from "./selectionUtils";

const TREE = [
  { name: "root", children: [{ name: "a" }, { name: "b", children: [{ name: "deep" }] }] },
  { name: "other" },
];

describe("indexKeyToRecord", () => {
  test("a plain key is the row at that position", () => {
    expect(indexKeyToRecord(TREE, "1")).toEqual({ name: "other" });
    expect(indexKeyToRecord(TREE, "0")).toBe(TREE[0]);
  });

  test("a dashed key walks down the children, level by level", () => {
    expect(indexKeyToRecord(TREE, "0-1")).toBe(TREE[0].children![1]);
    expect(indexKeyToRecord(TREE, "0-1-0")).toEqual({ name: "deep" });
  });

  test("a key outside the data finds nothing, whatever the level", () => {
    expect(indexKeyToRecord(TREE, "2")).toBeUndefined();
    expect(indexKeyToRecord(TREE, "abc")).toBeUndefined();
    expect(indexKeyToRecord([], "0")).toBeUndefined();
  });

  test("a path that leaves the tree ends at the last row it reached", () => {
    // "1" has no children: the second step finds no array, so the walk keeps the row of the first step
    expect(indexKeyToRecord(TREE, "1-0")).toEqual({ name: "other" });
  });
});

describe("toDisplayIndex", () => {
  const DISPLAY = [{ __ob_origin_index: "3" }, { __ob_origin_index: "1" }, { __ob_origin_index: "0" }];

  test("is the position of the row with that original index in the displayed rows", () => {
    expect(toDisplayIndex(DISPLAY, "1")).toBe(1);
    expect(toDisplayIndex(DISPLAY, "3")).toBe(0);
    expect(toDisplayIndex(DISPLAY, "0")).toBe(2);
  });

  test("a child key keeps its path after the displayed position of the parent", () => {
    expect(toDisplayIndex(DISPLAY, "0-2-1")).toBe("2-2-1");
  });

  test("a key of a row that is not displayed has no index", () => {
    expect(toDisplayIndex(DISPLAY, "9")).toBeUndefined();
    expect(toDisplayIndex(DISPLAY, "9-1")).toBeUndefined();
  });

  test("an empty key has an empty index", () => {
    expect(toDisplayIndex(DISPLAY, "")).toBe("");
  });
});
