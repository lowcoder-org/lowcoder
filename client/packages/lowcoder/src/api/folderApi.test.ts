import { FolderApi } from "api/folderApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

// Note on fetchFolderElementsPagination (folderApi.ts:52): the two branches of the ternary send the same query VALUES for every
// request the three rows below can express ({id, ...rest} against {...request}); they differ only in property order, which an
// object comparison (and the server) does not see. Mutating the condition is therefore an equivalent mutant and is not listed in
// the mutation table; what the rows pin is the forwarding itself (URL, every field of the request reaches the query, id included).
const CONTRACTS: ApiContract[] = [
  {
    name: "createFolder posts the folder",
    call: () => FolderApi.createFolder({ name: "F", orgId: "org-1", parentFolderId: "p" }),
    method: "post",
    url: "/folders",
    body: { name: "F", orgId: "org-1", parentFolderId: "p" },
  },
  {
    name: "updateFolder puts the folder to the collection URL (the id travels in the body)",
    call: () => FolderApi.updateFolder({ id: "f-1", name: "G" }),
    method: "put",
    url: "/folders",
    body: { id: "f-1", name: "G" },
  },
  {
    name: "deleteFolder deletes by folder id",
    call: () => FolderApi.deleteFolder({ folderId: "f-1", parentFolderId: "p" }),
    method: "delete",
    url: "/folders/f-1",
  },
  {
    name: "moveToFolder puts an empty body to the source's move URL and names the target in the query",
    call: () => FolderApi.moveToFolder({ sourceId: "app-1", sourceFolderId: "f-0", folderId: "f-2" }),
    method: "put",
    url: "/folders/move/app-1",
    body: {},
    params: { targetFolderId: "f-2" },
  },
  {
    name: "fetchFolderElements names the folder in the query",
    call: () => FolderApi.fetchFolderElements({ folderId: "f-1" } as any),
    method: "get",
    url: "/folders/elements",
    params: { id: "f-1" },
  },
  {
    name: "fetchFolderElementsPagination with a folder id forwards the id and the paging",
    call: () => FolderApi.fetchFolderElementsPagination({ id: "f-1", pageNum: 2, pageSize: 10 } as any),
    method: "get",
    url: "/folders/elements",
    params: { id: "f-1", pageNum: 2, pageSize: 10 },
  },
  {
    name: "fetchFolderElementsPagination without a folder id sends the request as it is",
    call: () => FolderApi.fetchFolderElementsPagination({ pageNum: 1, pageSize: 20, name: "x" } as any),
    method: "get",
    url: "/folders/elements",
    params: { pageNum: 1, pageSize: 20, name: "x" },
  },
  {
    name: "fetchFolderElementsPagination with an empty folder id keeps the empty id in the query",
    call: () => FolderApi.fetchFolderElementsPagination({ id: "", pageNum: 1 } as any),
    method: "get",
    url: "/folders/elements",
    params: { id: "", pageNum: 1 },
  },
];

describe("FolderApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
