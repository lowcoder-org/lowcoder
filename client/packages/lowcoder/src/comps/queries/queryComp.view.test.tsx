import { StrictMode } from "react";
import { act, render, waitFor } from "@testing-library/react";
import { createMemoryHistory, MemoryHistory } from "history";
import { Route, Router } from "react-router-dom";
import { mountComp } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { resetQueryApiTokens, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
import { PAGE_LOAD_QUERY_DELAY_MS, QueryComp } from "./queryComp";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const LOG = "[queryComp.view]";
const EXECUTE_URL = "query/execute";
const QUERY_ID = "id-view";
const FIRST_PAGE = "page1";
const SECOND_PAGE = "page2";
const SERVER_ANSWER = { success: true, code: 1, message: "", data: "served", runTime: 1, queryCode: QUERY_EXECUTION_OK };
/** The query's own debounce and the deferred queue are not on the path of these timers: only the view's. */
const PERIOD_MS = 1000;
const TIMEOUT_TRIGGER_MS = 2500;

const restQuery = (extra: Record<string, unknown> = {}) => ({
  id: QUERY_ID,
  name: "viewQuery",
  compType: "restApi",
  comp: { httpMethod: "GET", path: "https://api.example.test/items" },
  triggerType: "automatic",
  ...extra,
});

/** A query's view, as the app mounts it (a router that gives the page id), over a query in a real container. */
async function mountView(value: Record<string, unknown>, options: { strict?: boolean } = {}) {
  withGlobalSettings({ applicationId: "app-1" });
  const api = stubApi({ post: { [EXECUTE_URL]: SERVER_ANSWER } });
  const mounted = await mountComp(QueryComp, value as any);
  const history: MemoryHistory = createMemoryHistory({ initialEntries: [`/${FIRST_PAGE}`] });
  const element = () => {
    const router = (
      <Router history={history}>
        <Route path="/:appPageId">{mounted.comp().getView()}</Route>
      </Router>
    );
    return options.strict ? <StrictMode>{router}</StrictMode> : router;
  };
  const view = render(element());
  return {
    mounted,
    history,
    view,
    /** Renders the newest instance of the query again, as the app does after a change. */
    refresh: () => view.rerender(element()),
    /** Mounts the view again after it was unmounted. */
    remount: () => render(element()),
    runs: () => api.callsTo("post", EXECUTE_URL).length,
    /** Moves the timers and applies what the view deferred. */
    elapse: async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
      await act(async () => {
        mounted.flush();
      });
    },
  };
}

beforeEach(() => {
  resetQueryApiTokens();
  jest.useFakeTimers();
  registerRestorer(() => jest.useRealTimers());
});

describe("a query that runs when the page loads", () => {
  test.each(["automatic", "onPageLoad"])("a %s query runs once, after the page-load delay and not before", async (triggerType) => {
    const query = await mountView(restQuery({ triggerType }));

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS - 1);
    expect(query.runs()).toBe(0);
    await query.elapse(1);

    // the run starts at the boundary itself, not a later tick
    expect(query.runs()).toBe(1);
    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS * 5);
    console.log(LOG, triggerType, "runs", query.runs());
    expect(query.runs()).toBe(1);
  });

  test.each(["automatic", "onPageLoad"])("a %s query does not run once its view is unmounted", async (triggerType) => {
    const query = await mountView(restQuery({ triggerType }));

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS - 1);
    query.view.unmount();
    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS * 5);

    console.log(LOG, triggerType, "runs after the unmount", query.runs());
    expect(query.runs()).toBe(0);
  });

  test("a view that is unmounted and mounted again within the delay runs the query once, a full delay after the second mount", async () => {
    const query = await mountView(restQuery());

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS - 1);
    query.view.unmount();
    query.remount();
    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS - 1);
    console.log(LOG, "runs before the second delay has passed", query.runs());
    expect(query.runs()).toBe(0);
    await query.elapse(1);
    expect(query.runs()).toBe(1);

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS * 5);
    expect(query.runs()).toBe(1);
  });

  test("under StrictMode, which mounts every effect twice, the query runs once", async () => {
    const query = await mountView(restQuery(), { strict: true });

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS * 5);

    console.log(LOG, "runs under StrictMode", query.runs());
    expect(query.runs()).toBe(1);
  });

  test("a query that was just created does not run", async () => {
    const query = await mountView(restQuery({ isNewCreate: true }));

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS * 3);

    expect(query.runs()).toBe(0);
  });

  test("a manual query does not run on its own", async () => {
    const query = await mountView(restQuery({ triggerType: "manual" }));

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS * 3);

    expect(query.runs()).toBe(0);
  });
});

describe("a query that runs after a timeout", () => {
  test("starts once the configured delay has passed", async () => {
    const query = await mountView(restQuery({ triggerType: "onTimeout", delayTime: String(TIMEOUT_TRIGGER_MS) }));

    await query.elapse(TIMEOUT_TRIGGER_MS - 1);
    expect(query.runs()).toBe(0);
    await query.elapse(1);

    expect(query.runs()).toBe(1);
  });

  test("does not start once its view is unmounted", async () => {
    const query = await mountView(restQuery({ triggerType: "onTimeout", delayTime: String(TIMEOUT_TRIGGER_MS) }));

    await query.elapse(TIMEOUT_TRIGGER_MS - 1);
    query.view.unmount();
    await query.elapse(TIMEOUT_TRIGGER_MS * 2);

    console.log(LOG, "onTimeout runs after the unmount", query.runs());
    expect(query.runs()).toBe(0);
  });
});

describe("a periodic query", () => {
  test("runs again exactly a period after the view was mounted and after each run, and stops when it is unmounted", async () => {
    const query = await mountView(restQuery({ periodic: true, periodicTime: String(PERIOD_MS), triggerType: "automatic" }));
    query.refresh();

    // the page-load run comes first (the period is counted from the mount, the page-load run waits for its own delay)
    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS);
    expect(query.runs()).toBe(1);
    await query.elapse(PERIOD_MS - PAGE_LOAD_QUERY_DELAY_MS - 1);
    expect(query.runs()).toBe(1);
    await query.elapse(1);
    expect(query.runs()).toBe(2);
    await query.elapse(PERIOD_MS - 1);
    expect(query.runs()).toBe(2);
    await query.elapse(1);
    expect(query.runs()).toBe(3);
    query.view.unmount();
    await query.elapse(PERIOD_MS * 3);

    console.log(LOG, "runs at the end", query.runs());
    expect(query.runs()).toBe(3);
  });

  test("a period below 100 ms is not used", async () => {
    const query = await mountView(restQuery({ periodic: true, periodicTime: "50", triggerType: "automatic" }));
    query.refresh();

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS);
    await waitFor(() => expect(query.runs()).toBe(1));
    await query.elapse(PERIOD_MS * 3);

    expect(query.runs()).toBe(1);
  });
});

describe("a query that runs when the page is left", () => {
  test("runs once when the page is hidden, however often that is announced", async () => {
    const query = await mountView(restQuery({ triggerType: "onBeforeUnload" }));

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
      window.dispatchEvent(new Event("pagehide"));
    });
    await query.elapse(0);

    await waitFor(() => expect(query.runs()).toBe(1));
    expect(query.runs()).toBe(1);
  });

  test("does not run on load, and not when unmounted on the page it was mounted on", async () => {
    const query = await mountView(restQuery({ triggerType: "onBeforeUnload" }));

    await query.elapse(PAGE_LOAD_QUERY_DELAY_MS * 2);
    expect(query.runs()).toBe(0);
    query.view.unmount();
    await query.elapse(0);

    expect(query.runs()).toBe(0);
    // the page-hide listener went with the view
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await query.elapse(0);
    expect(query.runs()).toBe(0);
  });

  test("runs once when the user moves to another page of the app", async () => {
    const query = await mountView(restQuery({ triggerType: "onBeforeUnload" }));

    act(() => {
      query.history.push(`/${SECOND_PAGE}`);
    });
    await query.elapse(0);

    await waitFor(() => expect(query.runs()).toBe(1));
    expect(query.runs()).toBe(1);
  });

  test("a query that was just created does not listen", async () => {
    const query = await mountView(restQuery({ triggerType: "onBeforeUnload", isNewCreate: true }));

    act(() => {
      window.dispatchEvent(new Event("pagehide"));
      query.history.push(`/${SECOND_PAGE}`);
    });
    await query.elapse(0);

    expect(query.runs()).toBe(0);
  });
});
