import { JSLibraryApi } from "api/jsLibraryApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

const CONTRACTS: ApiContract[] = [
  {
    name: "fetchMetas joins the library names with commas into one query parameter",
    call: () => JSLibraryApi.fetchMetas({ names: ["lodash", "dayjs", "@scope/pkg"] }),
    method: "get",
    url: "/misc/js-library/metas",
    params: { name: "lodash,dayjs,@scope/pkg" },
  },
  {
    name: "fetchMetas with no names sends an empty name",
    call: () => JSLibraryApi.fetchMetas({ names: [] }),
    method: "get",
    url: "/misc/js-library/metas",
    params: { name: "" },
  },
  {
    name: "fetchRecommends",
    call: () => JSLibraryApi.fetchRecommends(),
    method: "get",
    url: "/misc/js-library/recommendations",
  },
];

describe("JSLibraryApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
