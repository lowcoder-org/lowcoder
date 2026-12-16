import { calculateFlowCode } from "api/apiUtils";
import { defineSecureRequestSuite } from "api/secureRequest.suite.test.helpers";
import { loadSecureFlowModule, SecureFlowHarness } from "api/secureFlow.test.helpers";

type NewsModule = typeof import("api/newsApi");

defineSecureRequestSuite({
  title: "NewsApi.secureRequest",
  modulePath: "api/newsApi",
  firstTimeoutMs: 6000,
  retryTimeoutMs: 10000,
  acceptsTimeout: true,
  errorLog: "warn",
  retryFailureLog: "warn",
  logsCancellation: false,
  retryTimerDefectId: "COV-DEF-427",
});

const ITEMS = [{ id: 1 }, { id: 2 }];

/** function -> webhook path, and the key of the first entry of the answer that holds its list. */
const FEEDS: Array<[string, (api: NewsModule) => Promise<unknown[]>, string, string]> = [
  ["getReleases", (api) => api.getReleases(), "webhook/secure/get-github-releases", "github"],
  ["getYoutubeVideos", (api) => api.getYoutubeVideos(), "webhook/secure/get-youtube-videos", "youtube"],
  ["getHubspotContent", (api) => api.getHubspotContent(), "webhook/secure/get-hubspot-content", "results"],
];

describe("newsApi feeds", () => {
  let harness: SecureFlowHarness<NewsModule>;
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    harness = loadSecureFlowModule<NewsModule>("api/newsApi");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(FEEDS)("%s sends an empty request to its webhook, signed with the flow token", async (_name, call, path) => {
    harness.answer({ data: [{}] });
    await call(harness.api);
    expect(harness.requests[0].config.data).toEqual({
      path,
      data: {},
      method: "post",
      headers: { "Lowcoder-Token": calculateFlowCode(), "Content-Type": "application/json" },
    });
  });

  it.each(FEEDS)("%s returns the list of the first entry", async (_name, call, _path, key) => {
    harness.answer({ data: [{ [key]: ITEMS }, { [key]: [{ id: "ignored" }] }] });
    await expect(call(harness.api)).resolves.toEqual(ITEMS);
  });

  it.each(
    FEEDS.flatMap(([name, call, , key]) => [
      [name, call, "an empty list", { data: [{ [key]: [] }] }],
      [name, call, "no list in the entry", { data: [{}] }],
      [name, call, "no entries", { data: [] }],
      [name, call, "an empty body", { data: "" }],
    ] as const)
  )("%s returns an empty list for %s", async (_name, call, _case, response) => {
    harness.answer(response);
    await expect(call(harness.api)).resolves.toEqual([]);
  });

  it.each(FEEDS)("%s logs and rethrows a failure", async (_name, call) => {
    const failure = new Error("boom");
    harness.fail(failure);
    await expect(call(harness.api)).rejects.toBe(failure);
    expect(consoleError).toHaveBeenCalledWith("Error getting news:", failure);
  });

  // COV-DEF-428: a feed whose answer has no body crashes instead of giving the empty list (plans/coverage-defects.md)
  // `result?.data[0]` reads index 0 of `data` unguarded (api/newsApi.ts:103, :119, :135) although the line is written to fall back
  // to `[]` ("? ... : []") and guards `result` and every later step with `?.`. An answer whose body is null, or a response with no
  // `data` at all, throws a TypeError out of the three functions.
  for (const [name, call] of FEEDS) {
    it.failing(`COV-DEF-428 ${name} gives an empty list when the answer has no body`, async () => {
      harness.answer({ data: null });
      await expect(call(harness.api)).resolves.toEqual([]);
    });
  }
});
