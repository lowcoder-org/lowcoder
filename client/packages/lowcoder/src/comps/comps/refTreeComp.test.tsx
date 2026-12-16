import { renameAction } from "lowcoder-core";
import RefTreeComp from "comps/comps/refTreeComp";
import { buildComp, mountComp } from "test/compHarness.test.helpers";

// root -> a (-> a1), b: three levels, which `getAllValuesInTree` can walk (see the COV-DEF-102 test for a fourth level)
const TREE = {
  value: "root",
  items: [{ value: "a", items: [{ value: "a1" }] }, { value: "b" }],
};
const TREE_WITH_LEAF = { value: "root", items: [{ value: "a", items: [{ value: "a1", items: [{ value: "a1x" }] }] }] };

describe("RefTreeComp lookup", () => {
  const tree = () => buildComp(RefTreeComp, TREE);

  it("lists every name in the tree, parents before their children", () => {
    expect(tree().getAllValuesInTree()).toEqual(["root", "a", "a1", "b"]);
  });

  it("skips entries with an empty value (and so their subtrees) when reading the data", () => {
    const comp = buildComp(RefTreeComp, { value: "root", items: [{ value: "", items: [{ value: "hidden" }] }, { value: "kept" }] });
    expect(comp.getAllValuesInTree()).toEqual(["root", "kept"]);
  });

  it("finds a node at any depth by its name", () => {
    expect(tree().getParent("a1")?.children.value.getView()).toBe("a1");
    expect(tree().getParent("b")?.children.value.getView()).toBe("b");
  });

  it("answers the root for an empty parent name or the root's own name", () => {
    expect(tree().getParent("")?.children.value.getView()).toBe("root");
    expect(tree().getParent("root")?.children.value.getView()).toBe("root");
  });

  it("answers null for a name that is not in the tree", () => {
    expect(tree().getParent("nope")).toBeNull();
  });

  it("tells whether a node has children", () => {
    expect(tree().hasChildren("a")).toBe(true);
    expect(tree().hasChildren("a1")).toBe(false);
    expect(tree().hasChildren("b")).toBe(false);
    expect(tree().hasChildren("")).toBe(true);
    expect(tree().hasChildren("nope")).toBe(false);
  });
});

// COV-DEF-102: getAllValuesInTree tests `this.children.items` instead of the visited node's (plans/coverage-defects.md)
describe("RefTreeComp with a leaf below the third level", () => {
  const deepTree = buildComp(RefTreeComp, TREE_WITH_LEAF);

  it("still lists the names of a tree without such a leaf (fix-agnostic precondition)", () => {
    expect(buildComp(RefTreeComp, TREE).getAllValuesInTree()).toEqual(["root", "a", "a1", "b"]);
  });

  it("holds the leaf in the tree that is built from the data (fix-agnostic precondition)", () => {
    expect(JSON.stringify(deepTree.toJsonValue())).toContain('"value":"a1x"');
  });

  it.failing("COV-DEF-102 lists every name of a tree whose deepest level has leaf nodes", () => {
    expect(deepTree.getAllValuesInTree()).toEqual(["root", "a", "a1", "a1x"]);
  });
});

describe("RefTreeComp changes", () => {
  it("appends a reference as the last child of the named parent", async () => {
    const mounted = await mountComp(RefTreeComp, TREE);

    mounted.comp().appendRef("a", "a2");

    expect(mounted.comp().getAllValuesInTree()).toEqual(["root", "a", "a1", "a2", "b"]);
  });

  it("inserts a reference at the given index among the children", async () => {
    const mounted = await mountComp(RefTreeComp, TREE);

    mounted.comp().appendRef("root", "first", 0);

    expect(mounted.comp().getAllValuesInTree()).toEqual(["root", "first", "a", "a1", "b"]);
  });

  it("appends to the root for an empty parent name", async () => {
    const mounted = await mountComp(RefTreeComp, TREE);

    mounted.comp().appendRef("", "last");

    expect(mounted.comp().getAllValuesInTree().slice(-1)).toEqual(["last"]);
  });

  it("does nothing for a parent that does not exist", async () => {
    const mounted = await mountComp(RefTreeComp, TREE);
    const before = mounted.comp().getAllValuesInTree();

    mounted.comp().appendRef("nope", "x");

    expect(mounted.comp().getAllValuesInTree()).toEqual(before);
  });

  it("follows a component rename at any depth and leaves the other names alone", async () => {
    const mounted = await mountComp(RefTreeComp, TREE);

    mounted.dispatch(renameAction("a1", "renamed"));

    expect(mounted.comp().getAllValuesInTree()).toEqual(["root", "a", "renamed", "b"]);
  });

  it("ignores a rename of a name that is not in the tree", async () => {
    const mounted = await mountComp(RefTreeComp, TREE);
    const before = mounted.comp();

    mounted.dispatch(renameAction("ghost", "other"));

    expect(mounted.comp().getAllValuesInTree()).toEqual(before.getAllValuesInTree());
  });
});
