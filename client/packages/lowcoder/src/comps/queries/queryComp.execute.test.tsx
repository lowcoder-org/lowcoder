import "@testing-library/jest-dom";
import axios from "axios";
import { Modal } from "antd";
import { act, screen, waitFor } from "@testing-library/react";
import { executeQueryAction, customAction, multiChangeAction } from "lowcoder-core";
import type { ExecuteAction } from "comps/controls/actionSelector/executeCompTypes";
import { trans } from "i18n";
import { reduceInContext } from "comps/utils/reduceContext";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { getPromiseAfterDispatch } from "util/promiseUtils";
import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK } from "constants/queryConstants";
import { BottomResTypeEnum } from "types/bottomRes";
import { mountComp } from "test/compHarness.test.helpers";
import { stubApi, rejection } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { resetQueryApiTokens, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QueryComp } from "./queryComp";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  // the confirmation dialog of a query is antd's own static modal
  modalInstance: jest.requireActual("antd/es/modal").default,
}));

const LOG = "[queryComp.execute]";
const COLD_RENDER_TIMEOUT_MS = 20000;

// the confirmation dialog is a static modal that outlives the test that opened it
afterEach(() => {
  act(() => Modal.destroyAll());
});
const QUERY_NAME = "q1";
const QUERY_ID = "id-1";
const NOT_RUN = -1;
const START_TIME = 1700000000000;
const NOTIFICATION_SECONDS = 3;

type QueryValue = Record<string, unknown>;

/** A query comp in a real comp container (nested dispatches queue as in the app), with its state read from the live instance. */
async function createQuery(value: QueryValue) {
  const mounted = await mountComp(QueryComp, { id: QUERY_ID, name: QUERY_NAME, ...value } as any);
  const comp = () => mounted.comp();
  return {
    comp,
    dispatch: mounted.dispatch,
    state: () => {
      const c = comp().children;
      return {
        data: c.data.getView(),
        success: c.success.getView(),
        code: c.code.getView(),
        message: c.message.getView(),
        isFetching: c.isFetching.getView(),
        lastQueryStartTime: c.lastQueryStartTime.getView(),
        runTime: c.runTime.getView(),
        extra: c.extra.getView(),
      };
    },
    run: (args?: Record<string, unknown>) => getPromiseAfterDispatch(mounted.dispatch, executeQueryAction({ args })),
  };
}

const jsQuery = (script: string, extra: QueryValue = {}) => ({
  compType: "js",
  comp: { script },
  triggerType: "manual",
  ...extra,
});
const restQuery = (extra: QueryValue = {}) => ({
  compType: "restApi",
  comp: { httpMethod: "GET", path: "https://api.example.test/items" },
  triggerType: "manual",
  ...extra,
});

const successNotice = () => (messageInstance.success as jest.Mock).mock.calls;
const errorNotice = () => (messageInstance.error as jest.Mock).mock.calls;

beforeEach(() => {
  resetQueryApiTokens();
});

describe("a query run", () => {
  test("a manual JavaScript query stores its result, reports the success once and keeps the run state", async () => {
    const query = await createQuery(jsQuery("return x * 2"));
    expect(query.state().lastQueryStartTime).toBe(NOT_RUN);

    const data = await query.run({ x: 21 });

    await waitFor(() => expect(successNotice()).toHaveLength(1));
    console.log(LOG, "state", JSON.stringify(query.state()));
    expect(data).toBe(42);
    expect(query.state()).toMatchObject({ data: 42, success: true, code: QUERY_EXECUTION_OK, message: "", isFetching: false });
    expect(query.state().lastQueryStartTime).toBeGreaterThan(0);
    expect(typeof query.state().runTime).toBe("number");
    expect(successNotice()[0]).toEqual([trans("query.successMessageWithName", { name: QUERY_NAME }), NOTIFICATION_SECONDS]);
    expect(errorNotice()).toHaveLength(0);
  });

  test("the query name is handed to the script as $queryName", async () => {
    const query = await createQuery(jsQuery("return $queryName"));

    expect(await query.run()).toBe(QUERY_NAME);
  });

  test("a failing script rejects the caller with its message, stores the failure and notifies it", async () => {
    const query = await createQuery(jsQuery("throw new Error('script failed')"));

    await expect(query.run()).rejects.toEqual({ message: "script failed" });

    await waitFor(() => expect(errorNotice()).toHaveLength(1));
    expect(query.state()).toMatchObject({ success: false, code: QUERY_EXECUTION_ERROR, message: "script failed", data: "", isFetching: false });
    expect(errorNotice()[0][0]).toBe(
      trans("query.failMessageWithName", { name: QUERY_NAME, result: JSON.stringify({ code: QUERY_EXECUTION_ERROR, message: "script failed" }) })
    );
    expect(successNotice()).toHaveLength(0);
  });

  test("a query that runs on its own (automatic) does not announce a success", async () => {
    const query = await createQuery(jsQuery("return 1", { triggerType: "automatic" }));

    await query.run();
    await waitFor(() => expect(query.state().data).toBe(1));

    expect(successNotice()).toHaveLength(0);
  });

  test("the execute action is ignored while the state is not to be updated", async () => {
    const query = await createQuery(jsQuery("return 1"));
    const before = query.comp();

    const after = reduceInContext({ disableUpdateState: true }, () => before.reduce(executeQueryAction({})));

    expect(after).toBe(before);
    expect(query.state().lastQueryStartTime).toBe(NOT_RUN);
  });

  test("the run method of the query, exposed to the app's code, runs it with the given arguments", async () => {
    const query = await createQuery(jsQuery("return who + '!'"));
    const [method] = (query.comp() as any).getMethodConfig();
    expect(method).toMatchObject({ name: "run", params: [{ name: "args", type: "JSON" }] });

    const result = await getPromiseAfterDispatch(
      query.dispatch,
      customAction<ExecuteAction>({ type: "execute", methodName: "run", params: [{ who: "app" }] }, false),
      { notHandledError: "not handled" }
    );

    expect(result).toBe("app!");
    expect(query.state().data).toBe("app!");
  });

  test("the run method without arguments runs the query too", async () => {
    const query = await createQuery(jsQuery("return typeof who"));

    const result = await getPromiseAfterDispatch(
      query.dispatch,
      customAction<ExecuteAction>({ type: "execute", methodName: "run", params: [] }, false)
    );

    expect(result).toBe("undefined");
  });
});

describe("a query that calls a server (REST API)", () => {
  test("a run reports the response of the server and the HTTP request it sent", async () => {
    withGlobalSettings({ applicationId: "app-1" });
    const api = stubApi({
      post: { "query/execute": { success: true, code: 1, message: "", data: { rows: 3 }, runTime: 11, queryCode: QUERY_EXECUTION_OK, extraInfo: "e" } },
    });
    const query = await createQuery(restQuery());

    const data = await query.run();

    expect(data).toEqual({ rows: 3 });
    expect(api.callsTo("post", "query/execute")).toHaveLength(1);
    expect(query.state()).toMatchObject({ data: { rows: 3 }, success: true, runTime: 11, extra: { extraInfo: "e" } });
  });

  test("a network failure is stored as a failed run and rejects the caller with the error", async () => {
    stubApi({ post: { "query/execute": rejection(new Error("network down")) } });
    const query = await createQuery(restQuery());

    await expect(query.run()).rejects.toThrow("network down");

    await waitFor(() => expect(query.state().isFetching).toBe(false));
    expect(query.state()).toMatchObject({ success: false, code: QUERY_EXECUTION_ERROR, message: "network down", data: {} });
  });

  test("a cancelled request is dropped without a stored result and without a rejection", async () => {
    stubApi({ post: { "query/execute": rejection(new axios.Cancel("cancelled by the user")) } });
    const query = await createQuery(restQuery());
    const settled = jest.fn();

    query.run().then(settled, settled);
    await waitFor(() => expect(query.state().isFetching).toBe(true));
    await act(async () => {
      await Promise.resolve();
    });

    expect(settled).not.toHaveBeenCalled();
    expect(query.state().message).toBe("");
    expect(errorNotice()).toHaveLength(0);
  });
});

describe("overlapping runs with cancelPrevious", () => {
  /** A script that waits for the promise a test passes in: its run is as long as the test wants. */
  const waitForGate = "return await gate";
  const deferred = () => {
    let resolve!: (value: unknown) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  test("with cancelPrevious, the result of an older run is ignored and its caller rejected", async () => {
    const query = await createQuery(jsQuery(waitForGate, { cancelPrevious: true }));
    const first = deferred();
    const second = deferred();

    const firstRun = query.run({ gate: first.promise });
    const secondRun = query.run({ gate: second.promise });
    second.resolve("second");
    await expect(secondRun).resolves.toBe("second");
    first.resolve("first");

    await expect(firstRun).rejects.toThrow("The result of this query was ignored.");
    expect(query.state().data).toBe("second");
  });

  test("with cancelPrevious, a run of an older query that fails after the newer one succeeded is ignored and does not replace its state", async () => {
    const query = await createQuery(jsQuery(waitForGate, { cancelPrevious: true }));
    const older = deferred();
    const newer = deferred();

    const olderRun = query.run({ gate: older.promise });
    const newerRun = query.run({ gate: newer.promise });
    newer.resolve("newer ok");
    await expect(newerRun).resolves.toBe("newer ok");
    // the newer success is in the state before the older run fails
    expect(query.state()).toMatchObject({ data: "newer ok", success: true, message: "" });
    older.reject(new Error("older failed"));

    await expect(olderRun).rejects.toThrow("The result of this query was ignored.");
    expect(query.state()).toMatchObject({ data: "newer ok", success: true, message: "" });
  });

  test("with cancelPrevious, the failure of an older request is not stored, but its caller still sees it", async () => {
    let calls = 0;
    stubApi({
      post: {
        "query/execute": () => {
          calls += 1;
          if (calls === 1) {
            throw new Error("older failed");
          }
          return { success: true, code: 1, message: "", data: "newer ok", runTime: 1, queryCode: QUERY_EXECUTION_OK };
        },
      },
    });
    const query = await createQuery(restQuery({ cancelPrevious: true }));

    const olderRun = query.run();
    const newerRun = query.run();

    await expect(olderRun).rejects.toThrow("older failed");
    await expect(newerRun).resolves.toBe("newer ok");
    expect(query.state()).toMatchObject({ data: "newer ok", success: true, message: "" });
  });
});

describe("overlapping runs of a query that does not cancel the previous one", () => {
  const OLDER_START = START_TIME;
  const NEWER_START = START_TIME + 50;
  let query: Awaited<ReturnType<typeof createQuery>>;
  let results: unknown[];
  let dataAfterNewer: unknown;

  beforeEach(async () => {
    jest.useFakeTimers({ now: OLDER_START, doNotFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval", "nextTick", "queueMicrotask", "setImmediate", "clearImmediate", "performance"] });
    registerRestorer(() => jest.useRealTimers());
    query = await createQuery(jsQuery("return await gate"));
    let releaseOlder!: (value: unknown) => void;
    let releaseNewer!: (value: unknown) => void;
    const older = query.run({ gate: new Promise((resolve) => (releaseOlder = resolve)) });
    jest.setSystemTime(NEWER_START);
    const newer = query.run({ gate: new Promise((resolve) => (releaseNewer = resolve)) });
    // the newer run answers first, the older one afterwards
    releaseNewer("newer");
    const newerResult = await newer;
    dataAfterNewer = query.state().data;
    // the baseline of the defect test below: the newer result is published before the older run finishes
    expect(dataAfterNewer).toBe("newer");
    releaseOlder("older");
    results = [await older, newerResult];
  });

  test("each caller gets the result of its own run and the query remembers the start of the newer run", () => {
    console.log(LOG, "results", JSON.stringify(results), "state", JSON.stringify(query.state()));
    expect(results).toEqual(["older", "newer"]);
    // the newer result was published before the older run finished: the defect test below starts from that
    expect(dataAfterNewer).toBe("newer");
    expect(query.state().lastQueryStartTime).toBe(NEWER_START);
    expect(query.state().isFetching).toBe(false);
  });

  // COV-DEF-451: the result of an older run overwrites the newer one (plans/coverage-defects.md)
  it.failing("COV-DEF-451 the late result of the older run does not replace the result of the newer run", () => {
    // `processResult` (queryComp.tsx:508-514) compares `startTime` with `lastQueryStartTime` of the instance it was started
    // from, which is as old as that run: the guard "ignore this result, there are more new requests" never holds.
    expect(query.state().data).toBe("newer");
  });
});

describe("the trigger type", () => {
  test("switching to the manual trigger turns the failure notification on", async () => {
    const query = await createQuery(
      jsQuery("return 1", { triggerType: "automatic", notification: { showSuccess: false, showFail: false } })
    );
    expect(query.comp().children.notification.toJsonValue()).toMatchObject({ showFail: false });

    query.comp().children.triggerType.dispatchChangeValueAction("manual");

    expect(query.comp().children.triggerType.getView()).toBe("manual");
    expect(query.comp().children.notification.toJsonValue()).toMatchObject({ showFail: true });
  });

  test("an edit that makes an automatic query write to the server turns it manual; a read does not", async () => {
    const query = await createQuery(restQuery({ triggerType: "automatic" }));
    const http = () => query.comp().children.comp as any;

    http().children.path.dispatchChangeValueAction("https://other.example.test");
    expect(query.comp().children.triggerType.getView()).toBe("automatic");

    http().children.httpMethod.dispatchChangeValueAction("GET");
    expect(query.comp().children.triggerType.getView()).toBe("automatic");

    http().children.httpMethod.dispatchChangeValueAction("POST");
    expect(query.comp().children.triggerType.getView()).toBe("manual");
  });

  test("an edit of a query that is not automatic is applied as it is", async () => {
    const query = await createQuery(restQuery({ triggerType: "onPageLoad" }));

    (query.comp().children.comp as any).children.httpMethod.dispatchChangeValueAction("DELETE");

    expect(query.comp().children.triggerType.getView()).toBe("onPageLoad");
    expect((query.comp().children.comp as any).children.httpMethod.getView()).toBe("DELETE");
  });
});

describe("a confirmation before a manual run", () => {
  test("the query runs only after the user confirms", async () => {
    const query = await createQuery(
      jsQuery("return 'ran'", { confirmationModal: { showConfirmationModal: true, confirmationMessage: "Really run it?" } })
    );
    const user = setupUser();

    const run = query.run();
    expect(await screen.findByText("Really run it?")).toBeInTheDocument();
    expect(query.state().lastQueryStartTime).toBe(NOT_RUN);
    expect(query.state().data).toBeNull();

    await user.click(screen.getByRole("button", { name: trans("ok") }));

    await expect(run).resolves.toBe("ran");
    expect(query.state().data).toBe("ran");
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("the query as an item of the bottom panel", () => {
  test("describes itself for the panel and the result list", async () => {
    const query = await createQuery(jsQuery("return [1]", { order: 5 }));
    const comp = () => query.comp() as any;

    expect(comp().type()).toBe(BottomResTypeEnum.Query);
    expect(comp().id()).toBe(QUERY_NAME);
    expect(comp().name()).toBe(QUERY_NAME);
    expect(comp().order()).toBe(5);
    expect(comp().icon().props).toMatchObject({ dataSourceType: "js" });

    await query.run();
    await waitFor(() => expect(comp().result()).not.toBeNull());
    expect(comp().result()).toMatchObject({
      success: true,
      errorMessage: "",
      title: `${QUERY_NAME} ${trans("query.execSuccess")}`,
      dataType: "json",
      data: [1],
    });
  });

  test("a failed run names its message and a query that is still running has no result yet", async () => {
    const query = await createQuery(jsQuery("throw new Error('nope')"));
    const comp = () => query.comp() as any;

    await query.run().catch(() => undefined);
    await waitFor(() => expect(comp().result()?.success).toBe(false));
    expect(comp().result()).toMatchObject({ errorMessage: "nope", title: `${QUERY_NAME} ${trans("query.execFail")}` });

    query.dispatch(multiChangeAction({ isFetching: comp().children.isFetching.changeValueAction(true) }));
    expect(comp().result()).toBeNull();
  });

  test.each([
    ["js", "json"],
    ["restApi", "json"],
    ["streamApi", "json"],
    ["mongodb", "json"],
    ["redis", "json"],
    ["es", "json"],
    ["smtp", "json"],
    ["mysql", "default"],
    ["postgres", "default"],
    ["graphql", "default"],
  ])("a %s query shows its data as %s", async (compType, dataType) => {
    const query = await createQuery({ compType, triggerType: "manual" });

    expect((query.comp() as any).result()).toMatchObject({ dataType });
  });

  test("a REST API query's icon carries its HTTP method", async () => {
    const query = await createQuery(restQuery({ comp: { httpMethod: "PUT", path: "/x" } }));

    expect((query.comp() as any).icon().props).toMatchObject({ dataSourceType: "restApi", httpMethod: "PUT" });
  });
});

describe("a query saved by an older version", () => {
  test("the old success and fail handlers become events named success and fail", async () => {
    const handler = { name: "after", handler: { compType: "empty", comp: {}, condition: "", slowdown: "debounce", delay: "" } };
    const query = await createQuery({ compType: "js", onEvent: [{ ...handler, name: "existing" }], onSuccess: [handler], onFail: [handler, handler] });

    const names = (query.comp().children.onEvent.toJsonValue() as any[]).map((event) => event.name);

    expect(names).toEqual(["existing", "success", "fail", "fail"]);
  });

  test("a query without notification settings and with events keeps its notifications off", async () => {
    const query = await createQuery({ compType: "js", onEvent: [] });

    expect(query.comp().children.notification.toJsonValue()).toMatchObject({ showSuccess: false, showFail: false });
  });

  test("the variables that were stored one level deeper are lifted", async () => {
    const query = await createQuery({ compType: "js", variables: { variables: [{ key: "v1", value: "1" }] } });

    expect(query.comp().children.variables.toJsonValue()).toEqual([{ key: "v1", value: "1" }]);
  });
});
