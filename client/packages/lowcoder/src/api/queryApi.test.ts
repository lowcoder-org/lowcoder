import { QueryApi } from "api/queryApi";
import { DEFAULT_EXECUTE_ACTION_TIMEOUT_MS } from "constants/apiConstants";
import { stubApi } from "test/httpBoundary.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";

const EXECUTE_URL = "query/execute";
const QUERY_ID = "q-1";
const OTHER_QUERY_ID = "q-2";
const LIBRARY_QUERY_ID = "lib-1";
const TIMEOUT_BUFFER_MS = 5000;
const REQUEST = { queryId: QUERY_ID, path: ["app-1"], viewMode: false };
const ANSWER = { success: true, data: [1] };

beforeEach(() => {
  // the registry is a static of the unit: start each test with an empty one and put the original object back afterwards
  const originalRegistry = QueryApi.queryExecuteCancelTokenSource;
  const originalEntries = { ...originalRegistry };
  QueryApi.queryExecuteCancelTokenSource = {};
  registerRestorer(() => {
    QueryApi.queryExecuteCancelTokenSource = originalRegistry;
    Object.keys(originalRegistry).forEach((key) => delete originalRegistry[key]);
    Object.assign(originalRegistry, originalEntries);
  });
});

describe("QueryApi.executeQuery", () => {
  it("posts the request body to the execute URL, without query parameters", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    const response = await QueryApi.executeQuery(REQUEST);
    const [call] = api.calls();
    expect(response.data).toBe(ANSWER);
    expect(api.calls()).toHaveLength(1);
    expect(call.body).toBe(REQUEST);
    expect(call.params).toBeUndefined();
  });

  it("uses the default execution timeout when the caller names none", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    await QueryApi.executeQuery(REQUEST);
    expect(api.calls()[0].config?.timeout).toBe(DEFAULT_EXECUTE_ACTION_TIMEOUT_MS);
  });

  it("gives the transport the caller's timeout plus a 5 s buffer, so the server's own timeout answers first", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    await QueryApi.executeQuery(REQUEST, 20000);
    expect(api.calls()[0].config?.timeout).toBe(20000 + TIMEOUT_BUFFER_MS);
  });

  it("a timeout of 0 is no timeout given: the default applies", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    await QueryApi.executeQuery(REQUEST, 0);
    expect(api.calls()[0].config?.timeout).toBe(DEFAULT_EXECUTE_ACTION_TIMEOUT_MS);
  });

  it("executions of one query share one cancel token, other queries get their own", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    await QueryApi.executeQuery(REQUEST);
    await QueryApi.executeQuery(REQUEST);
    await QueryApi.executeQuery({ ...REQUEST, queryId: OTHER_QUERY_ID });
    const tokens = api.calls().map((call) => call.config?.cancelToken);
    expect(tokens[0]).toBeDefined();
    expect(tokens[1]).toBe(tokens[0]);
    expect(tokens[2]).toBeDefined();
    expect(tokens[2]).not.toBe(tokens[0]);
    expect(Object.keys(QueryApi.queryExecuteCancelTokenSource).sort()).toEqual([QUERY_ID, OTHER_QUERY_ID]);
  });

  it("a library query without a query id is keyed by its library query id", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    await QueryApi.executeQuery({ path: [], viewMode: true, libraryQueryId: LIBRARY_QUERY_ID });
    expect(Object.keys(QueryApi.queryExecuteCancelTokenSource)).toEqual([LIBRARY_QUERY_ID]);
    expect(api.calls()[0].config?.cancelToken).toBe(QueryApi.queryExecuteCancelTokenSource[LIBRARY_QUERY_ID].token);
  });

  it("the query id wins over the library query id", async () => {
    stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    await QueryApi.executeQuery({ ...REQUEST, libraryQueryId: LIBRARY_QUERY_ID });
    expect(Object.keys(QueryApi.queryExecuteCancelTokenSource)).toEqual([QUERY_ID]);
  });
});

describe("QueryApi.cancelAllQuery", () => {
  it("cancels the token of every running query and forgets them", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    await QueryApi.executeQuery(REQUEST);
    await QueryApi.executeQuery({ ...REQUEST, queryId: OTHER_QUERY_ID });
    const [first, second] = api.calls().map((call) => call.config!.cancelToken!);
    expect(first.reason).toBeUndefined();
    QueryApi.cancelAllQuery();
    expect(first.reason).toBeDefined();
    expect(second.reason).toBeDefined();
    expect(QueryApi.queryExecuteCancelTokenSource).toEqual({});
  });

  it("the next execution of a cancelled query gets a fresh token that is not cancelled", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    await QueryApi.executeQuery(REQUEST);
    QueryApi.cancelAllQuery();
    await QueryApi.executeQuery(REQUEST);
    const [before, after] = api.calls().map((call) => call.config!.cancelToken!);
    expect(after).not.toBe(before);
    expect(before.reason).toBeDefined();
    expect(after.reason).toBeUndefined();
  });

  it("does nothing when no query has run", () => {
    expect(() => QueryApi.cancelAllQuery()).not.toThrow();
    expect(QueryApi.queryExecuteCancelTokenSource).toEqual({});
  });
});
