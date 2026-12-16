import { FolderMeta } from "constants/applicationConstants";
import { buildFolderHierarchy, flattenFolderTree, getFolderDisplayPath, getFolderPath } from "util/folderUtils";

const folder = (folderId: string, name: string, parentFolderId?: string, subFolders?: FolderMeta[]) =>
  ({ folderId, name, parentFolderId, subFolders }) as unknown as FolderMeta;

describe("getFolderPath", () => {
  const flat = [folder("a", "A"), folder("b", "B", "a"), folder("c", "C", "b"), folder("x", "X")];

  it("is empty without a folder id", () => {
    expect(getFolderPath(undefined, flat)).toEqual([]);
    expect(getFolderPath("", flat)).toEqual([]);
  });

  it("is empty for an unknown folder", () => {
    expect(getFolderPath("nope", flat)).toEqual([]);
  });

  it("lists the folders from the root to the folder, the folder included", () => {
    expect(getFolderPath("c", flat).map((f) => f.folderId)).toEqual(["a", "b", "c"]);
    expect(getFolderPath("a", flat).map((f) => f.folderId)).toEqual(["a"]);
  });

  it("works on nested folders as the server sends them", () => {
    const nested = [folder("a", "A", undefined, [folder("b", "B", "a", [folder("c", "C", "b")])])];
    expect(getFolderPath("c", nested).map((f) => f.folderId)).toEqual(["a", "b", "c"]);
  });

  it("stops at a folder whose parent is not in the list", () => {
    expect(getFolderPath("y", [folder("y", "Y", "missing")]).map((f) => f.folderId)).toEqual(["y"]);
  });

  it("does not loop forever on a cycle of parents", () => {
    const cyclic = [folder("p", "P", "q"), folder("q", "Q", "p")];
    expect(getFolderPath("p", cyclic).map((f) => f.folderId)).toEqual(["q", "p"]);
  });
});

describe("getFolderDisplayPath", () => {
  it("joins the names with ' / '", () => {
    const folders = [folder("a", "Sales"), folder("b", "2026", "a"), folder("c", "Q1", "b")];
    expect(getFolderDisplayPath("c", folders)).toBe("Sales / 2026 / Q1");
  });

  it("is the name of a root folder and empty for an unknown one", () => {
    const folders = [folder("a", "Sales")];
    expect(getFolderDisplayPath("a", folders)).toBe("Sales");
    expect(getFolderDisplayPath("zzz", folders)).toBe("");
  });
});

describe("flattenFolderTree", () => {
  it("lists every folder once, parents before their children", () => {
    const tree = [folder("a", "A", undefined, [folder("b", "B", "a"), folder("c", "C", "a", [folder("d", "D", "c")])]), folder("e", "E")];
    expect(flattenFolderTree(tree).map((f) => f.folderId)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("skips a folder that appears twice and entries without an id", () => {
    const dup = folder("a", "A");
    const result = flattenFolderTree([dup, folder("", "no id"), dup, undefined as unknown as FolderMeta]);
    expect(result.map((f) => f.folderId)).toEqual(["a"]);
  });

  it("is empty for no folders", () => {
    expect(flattenFolderTree([])).toEqual([]);
  });
});

describe("buildFolderHierarchy", () => {
  it("nests folders by their parent id, children and roots sorted by name", () => {
    const folders = [folder("z", "Zeta"), folder("a", "Alpha"), folder("c2", "Cc", "a"), folder("c1", "Bb", "a")];
    const roots = buildFolderHierarchy(folders);
    expect(roots.map((node) => node.folder.name)).toEqual(["Alpha", "Zeta"]);
    expect(roots[0].children.map((node) => node.folder.name)).toEqual(["Bb", "Cc"]);
    expect(roots[1].children).toEqual([]);
  });

  it("makes a folder whose parent is missing a root", () => {
    const roots = buildFolderHierarchy([folder("o", "Orphan", "gone")]);
    expect(roots.map((node) => node.folder.folderId)).toEqual(["o"]);
  });

  it("a folder that names itself as its parent is a root, not its own child", () => {
    const roots = buildFolderHierarchy([folder("s", "Self", "s")]);
    expect(roots).toHaveLength(1);
    expect(roots[0].children).toEqual([]);
  });

  it("accepts nested input the same as a flat list", () => {
    const nested = [folder("a", "A", undefined, [folder("b", "B", "a")])];
    const flat = [folder("a", "A"), folder("b", "B", "a")];
    expect(buildFolderHierarchy(nested).map((n) => [n.folder.folderId, n.children.map((c) => c.folder.folderId)])).toEqual(
      buildFolderHierarchy(flat).map((n) => [n.folder.folderId, n.children.map((c) => c.folder.folderId)])
    );
  });

  it("sorts names with locale rules, not by code unit", () => {
    const roots = buildFolderHierarchy([folder("1", "b"), folder("2", "A"), folder("3", "a")]);
    expect(roots.map((node) => node.folder.name)).toEqual(["a", "A", "b"]);
  });
});
