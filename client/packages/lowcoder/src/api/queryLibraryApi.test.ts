import { QueryLibraryApi } from "api/queryLibraryApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

const LIBRARY_QUERY = { id: "lq-1", name: "q", libraryQueryDSL: { sql: "select 1" } };

const CONTRACTS: ApiContract[] = [
  { name: "fetchQueryLibraryByOrg", call: () => QueryLibraryApi.fetchQueryLibraryByOrg(), method: "get", url: "/library-queries/listByOrg" },
  {
    name: "fetchQueryLibraryPaginationByOrg copies the request into the query",
    call: () => QueryLibraryApi.fetchQueryLibraryPaginationByOrg({ pageNum: 2, pageSize: 5, name: "q" } as any),
    method: "get",
    url: "/library-queries/listByOrg",
    params: { pageNum: 2, pageSize: 5, name: "q" },
  },
  { name: "fetchQueryLibraryDropdown", call: () => QueryLibraryApi.fetchQueryLibraryDropdown(), method: "get", url: "/library-queries/dropDownList" },
  {
    name: "fetchQueryLibraryRecordDSL puts query and record ids into the URL",
    call: () => QueryLibraryApi.fetchQueryLibraryRecordDSL("lq-1", "latest"),
    method: "get",
    url: "/library-query-records?libraryQueryId=lq-1&libraryQueryRecordId=latest",
  },
  {
    name: "fetchQueryLibraryRecords lists the records of one library query",
    call: () => QueryLibraryApi.fetchQueryLibraryRecords("lq-1"),
    method: "get",
    url: "/library-query-records/listByLibraryQueryId?libraryQueryId=lq-1",
  },
  {
    name: "publishQueryLibrary posts the tag and commit message to the publish URL",
    call: () => QueryLibraryApi.publishQueryLibrary("lq-1", { tag: "v1", commitMessage: "first" }),
    method: "post",
    url: "/library-queries/lq-1/publish",
    body: { tag: "v1", commitMessage: "first" },
  },
  {
    name: "createQueryLibrary posts the library query",
    call: () => QueryLibraryApi.createQueryLibrary(LIBRARY_QUERY),
    method: "post",
    url: "/library-queries",
    body: LIBRARY_QUERY,
  },
  {
    name: "updateQueryLibrary puts the library query to its URL",
    call: () => QueryLibraryApi.updateQueryLibrary("lq-1", LIBRARY_QUERY),
    method: "put",
    url: "/library-queries/lq-1",
    body: LIBRARY_QUERY,
  },
  {
    name: "deleteQueryLibrary deletes the library query",
    call: () => QueryLibraryApi.deleteQueryLibrary("lq-1"),
    method: "delete",
    url: "/library-queries/lq-1",
  },
];

describe("QueryLibraryApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
