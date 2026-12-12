import _ from "lodash";
import {
  compareLeftPanelNames,
  filterInfosBySearch,
  filterTreeBySearch,
  getExpandableKeys,
  isLeafInFullTree,
  LeftPanelTreeNode,
  nextSearchCollapsedKeys,
  sortBottomResInfos,
  sortTreeByTitle,
} from "./leftContentSearch";

const LOG_TAG = "[leftContentSearch]";

const node = (title: string, children: LeftPanelTreeNode[] = [], key: string = title): LeftPanelTreeNode => ({
  key,
  title,
  children,
});
const titles = (nodes: LeftPanelTreeNode[]): string[] => nodes.map((n) => n.title);
const names = (items: { name: string }[]): string[] => items.map((i) => i.name);

const QUERY_TYPE = "query";
const STATE_TYPE = "tempState";
const TRANSFORMER_TYPE = "transformer";
const RESPONDER_TYPE = "dataResponder";
const info = (name: string, type: string) => ({ name, type });

/** The tree of the planning probe: a container holding unsorted children, three levels deep. */
const buildTree = (): LeftPanelTreeNode[] => [
  node("Zeta"),
  node("alpha"),
  node("beta", [
    node("yInner"),
    node("bInner", [node("z3"), node("a3"), node("M3")]),
  ]),
];

describe("compareLeftPanelNames", () => {
  test.each([
    [["Zeta", "alpha", "beta"], ["alpha", "beta", "Zeta"]],
    [["button10", "button2"], ["button2", "button10"]],
    [["alpha", "Alpha"], ["Alpha", "alpha"]],
    [["Alpha", "alpha"], ["Alpha", "alpha"]],
  ])("sorts %j -> %j", (input, expected) => {
    const output = [...input].sort(compareLeftPanelNames);
    console.log(LOG_TAG, "compareLeftPanelNames", input, "->", output);
    expect(output).toEqual(expected);
  });
});

describe("sortTreeByTitle", () => {
  test("sorts nested children at depth 2 and 3, ignoring case", () => {
    const output = sortTreeByTitle(buildTree());
    console.log(LOG_TAG, "sortTreeByTitle", JSON.stringify(output));
    expect(titles(output)).toEqual(["alpha", "beta", "Zeta"]);
    const beta = output[1];
    expect(titles(beta.children)).toEqual(["bInner", "yInner"]);
    expect(titles(beta.children[0].children)).toEqual(["a3", "M3", "z3"]);
  });

  test("does not mutate its input", () => {
    const input = buildTree();
    const before = _.cloneDeep(input);
    sortTreeByTitle(input);
    expect(input).toEqual(before);
  });

  test("orders equal titles by key", () => {
    const output = sortTreeByTitle([node("same", [], "k2"), node("same", [], "k1")]);
    console.log(LOG_TAG, "equal titles", output.map((n) => n.key));
    expect(output.map((n) => n.key)).toEqual(["k1", "k2"]);
  });
});

describe("filterTreeBySearch", () => {
  test.each([[""], ["   "]])("returns the same reference for the empty search %j", (text) => {
    const input = buildTree();
    expect(filterTreeBySearch(input, text)).toBe(input);
  });

  test("matches case-insensitively", () => {
    const output = filterTreeBySearch(buildTree(), "ZET");
    console.log(LOG_TAG, "ZET ->", titles(output));
    expect(titles(output)).toEqual(["Zeta"]);
  });

  test("a descendant-only match keeps its ancestors and drops non-matching siblings", () => {
    const output = filterTreeBySearch(buildTree(), "yinner");
    console.log(LOG_TAG, "yinner ->", JSON.stringify(output));
    expect(titles(output)).toEqual(["beta"]);
    expect(titles(output[0].children)).toEqual(["yInner"]);
  });

  test("a matching container keeps only its matching children", () => {
    const output = filterTreeBySearch(buildTree(), "bet");
    console.log(LOG_TAG, "bet ->", JSON.stringify(output));
    expect(titles(output)).toEqual(["beta"]);
    expect(output[0].children).toEqual([]);
    const withChild = filterTreeBySearch(buildTree(), "b");
    expect(titles(withChild)).toEqual(["beta"]);
    expect(titles(withChild[0].children)).toEqual(["bInner"]);
  });

  test("returns [] without a match", () => {
    expect(filterTreeBySearch(buildTree(), "zzz")).toEqual([]);
  });

  test("does not mutate its input", () => {
    const input = buildTree();
    const before = _.cloneDeep(input);
    filterTreeBySearch(input, "inner");
    expect(input).toEqual(before);
  });
});

describe("isLeafInFullTree", () => {
  test("a container whose children were all filtered out is not a leaf; a real leaf is one", () => {
    const fullParentKeys = new Set(getExpandableKeys(buildTree()));
    const filtered = filterTreeBySearch(buildTree(), "bet");
    console.log(LOG_TAG, "filtered beta children", filtered[0].children.length, "parents", [...fullParentKeys]);
    expect(filtered[0].children).toHaveLength(0);
    expect(isLeafInFullTree(fullParentKeys, "beta")).toBe(false);
    expect(isLeafInFullTree(fullParentKeys, "Zeta")).toBe(true);
  });
});

describe("getExpandableKeys", () => {
  test("returns exactly the ancestors of the matches in the filtered tree", () => {
    const filtered = filterTreeBySearch(buildTree(), "a3");
    const output = getExpandableKeys(filtered);
    console.log(LOG_TAG, "expandable for a3", output);
    expect(output.sort()).toEqual(["beta", "bInner"].sort());
  });

  test("a matching leaf-only result has no expandable key", () => {
    expect(getExpandableKeys(filterTreeBySearch(buildTree(), "zet"))).toEqual([]);
  });
});

describe("nextSearchCollapsedKeys", () => {
  const TREE_A = ["a1", "a2"];
  const TREE_B = ["b1"];

  test("folding one key adds it", () => {
    expect(nextSearchCollapsedKeys([], TREE_A, ["a1"])).toEqual(["a2"]);
  });

  test("unfolding it again removes it", () => {
    expect(nextSearchCollapsedKeys(["a2"], TREE_A, ["a1", "a2"])).toEqual([]);
  });

  test("a fold in tree A keeps tree B's collapsed keys", () => {
    const output = nextSearchCollapsedKeys(["b1"], TREE_A, ["a1"]);
    console.log(LOG_TAG, "fold in A", output);
    expect(output.sort()).toEqual(["a2", "b1"]);
    expect(nextSearchCollapsedKeys(output, TREE_B, ["b1"]).sort()).toEqual(["a2"]);
  });
});

describe("sortBottomResInfos", () => {
  const input = () => [
    info("query2", QUERY_TYPE),
    info("Query1", QUERY_TYPE),
    info("stateB", STATE_TYPE),
    info("stateA", STATE_TYPE),
    info("transformer1", TRANSFORMER_TYPE),
    info("responder1", RESPONDER_TYPE),
  ];

  test("sorts by name only, flat across all types", () => {
    const output = names(sortBottomResInfos(input()));
    console.log(LOG_TAG, "sortBottomResInfos", output);
    expect(output).toEqual(["Query1", "query2", "responder1", "stateA", "stateB", "transformer1"]);
  });

  test("interleaves the types and breaks a case-only tie by code-unit order", () => {
    const output = sortBottomResInfos([
      info("same", STATE_TYPE),
      info("Same", QUERY_TYPE),
      info("aTransformer", TRANSFORMER_TYPE),
    ]);
    console.log(LOG_TAG, "flat tie", output);
    expect(output).toEqual([
      info("aTransformer", TRANSFORMER_TYPE),
      info("Same", QUERY_TYPE),
      info("same", STATE_TYPE),
    ]);
  });

  test("does not mutate its input", () => {
    const original = input();
    const before = _.cloneDeep(original);
    sortBottomResInfos(original);
    expect(original).toEqual(before);
  });
});

describe("filterInfosBySearch", () => {
  const infos = [info("Query1", QUERY_TYPE), info("query2", QUERY_TYPE), info("stateA", STATE_TYPE)];

  test("keeps the order and is case-insensitive", () => {
    const output = names(filterInfosBySearch(infos, "QUERY"));
    console.log(LOG_TAG, "filterInfosBySearch", output);
    expect(output).toEqual(["Query1", "query2"]);
  });

  test("returns everything for an empty search", () => {
    expect(names(filterInfosBySearch(infos, "  "))).toEqual(names(infos));
  });
});
