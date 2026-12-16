import { calculateFlowCode } from "api/apiUtils";
import { defineSecureRequestSuite } from "api/secureRequest.suite.test.helpers";
import { loadSecureFlowModule, SecureFlowHarness } from "api/secureFlow.test.helpers";

type IconFlowModule = typeof import("api/iconFlowApi");

defineSecureRequestSuite({
  title: "IconFlowApi.secureRequest",
  modulePath: "api/iconFlowApi",
  firstTimeoutMs: 6000,
  retryTimeoutMs: 20000,
  acceptsTimeout: true,
  errorLog: "warn",
  retryFailureLog: "warn",
  logsCancellation: false,
  retryTimerDefectId: "COV-DEF-427",
});

const SEARCH = { query: "star", asset: "icon", per_page: 20, page: 1, sort: "relevant" };
const ITEMS = { total: 2, items: [{ uuid: "a" }, { uuid: "b" }] };
const DOWNLOAD = { url: "https://cdn.example/a.svg", format: "svg" };

describe("iconFlowApi functions", () => {
  let harness: SecureFlowHarness<IconFlowModule>;
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    harness = loadSecureFlowModule<IconFlowModule>("api/iconFlowApi");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("searchAssets", () => {
    it("sends the search parameters to the search-asset webhook, signed with the flow token", async () => {
      harness.answer({ data: { response: { items: ITEMS } } });
      await harness.api.searchAssets(SEARCH);
      expect(harness.requests[0].config.data).toEqual({
        path: "webhook/scout/search-asset",
        data: SEARCH,
        method: "post",
        headers: { "Lowcoder-Token": calculateFlowCode(), "Content-Type": "application/json" },
      });
    });

    it("returns the items when there is at least one", async () => {
      harness.answer({ data: { response: { items: ITEMS } } });
      await expect(harness.api.searchAssets(SEARCH)).resolves.toBe(ITEMS);
    });

    it.each([
      ["a total of zero", { data: { response: { items: { total: 0, items: [] } } } }],
      ["no total", { data: { response: { items: {} } } }],
      ["no items", { data: { response: {} } }],
      ["no response field", { data: {} }],
      ["no body", { data: undefined }],
      ["no response", undefined],
    ])("returns null for %s", async (_name, response) => {
      harness.answer(response);
      await expect(harness.api.searchAssets(SEARCH)).resolves.toBeNull();
    });

    it("logs and rethrows a failure", async () => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(harness.api.searchAssets(SEARCH)).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error searching Design Assets:", failure);
    });
  });

  describe("getAssetLinks", () => {
    it("sends the asset uuid and the parameters to the get-asset-links webhook", async () => {
      harness.answer({ data: { response: { download: DOWNLOAD } } });
      await harness.api.getAssetLinks("uuid-1", { format: "svg" });
      expect(harness.requests[0].config.data).toMatchObject({
        path: "webhook/scout/get-asset-links",
        data: { uuid: "uuid-1", params: { format: "svg" } },
        method: "post",
      });
    });

    it("returns the download when it has a URL", async () => {
      harness.answer({ data: { response: { download: DOWNLOAD } } });
      await expect(harness.api.getAssetLinks("uuid-1", {})).resolves.toBe(DOWNLOAD);
    });

    it.each([
      ["an empty URL", { data: { response: { download: { url: "" } } } }],
      ["no download", { data: { response: {} } }],
      ["no response field", { data: {} }],
      ["no body", { data: undefined }],
      ["no response", undefined],
    ])("returns null for %s", async (_name, response) => {
      harness.answer(response);
      await expect(harness.api.getAssetLinks("uuid-1", {})).resolves.toBeNull();
    });

    // COV-DEF-429: a download without a URL crashes instead of giving null (plans/coverage-defects.md)
    // `result?.data?.response?.download?.url.length` (api/iconFlowApi.ts:125) guards `download` but not `url`: when the answer
    // holds a download object without a `url`, `undefined.length` throws a TypeError, while every other missing part
    // (no download, empty URL, no body) gives the `null` of the same line.
    it.failing("COV-DEF-429 a download object without a URL gives null", async () => {
      harness.answer({ data: { response: { download: { format: "svg" } } } });
      await expect(harness.api.getAssetLinks("uuid-1", {})).resolves.toBeNull();
    });

    it("logs and rethrows a failure", async () => {
      const failure = new Error("boom");
      harness.fail(failure);
      await expect(harness.api.getAssetLinks("uuid-1", {})).rejects.toBe(failure);
      expect(consoleError).toHaveBeenCalledWith("Error searching Design Assets:", failure);
    });
  });
});
