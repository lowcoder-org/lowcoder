import { act } from "@testing-library/react";
import { loadComps } from "comps/index-test";
import {
  CALL_MODULE_SCRIPT,
  PLAIN_SCRIPT,
  READ_QUERY_SCRIPT,
  openHost,
  pageLoadQuery,
  sleep,
  waitUntil,
} from "comps/comps/moduleComp/moduleReadinessFixtures";
import { CLEAR_ACTION_QUEUE_TIMEOUT } from "constants/perf";
import { PAGE_LOAD_DEPENDENCY_WAIT_MS, PAGE_LOAD_QUERY_DELAY_MS } from "./queryComp";

const NOT_RUN = -1;
/** Room for a run that is due: the query's own promise and the re-render that follows. */
const RUN_MARGIN_MS = 400;
/**
 * When a run that is due at the page-load delay has surely started: the delay, then the deferred action waits at most
 * CLEAR_ACTION_QUEUE_TIMEOUT for the queue to be cleared (util/useCompInstance).
 */
const PAGE_LOAD_SETTLE_MS = PAGE_LOAD_QUERY_DELAY_MS + CLEAR_ACTION_QUEUE_TIMEOUT + RUN_MARGIN_MS;
const NOT_A_FUNCTION = "is not a function";
const UNMOUNT_AFTER_MS = 300;
const LONG_TEST_TIMEOUT_MS = PAGE_LOAD_DEPENDENCY_WAIT_MS + 15 * 1000;

const wait = (ms: number) => act(async () => void (await sleep(ms)));

beforeAll(async () => {
  await loadComps();
});

describe("a query that runs on page load", () => {
  test("calling a module runs once the module is ready, and once", async () => {
    const host = await openHost([pageLoadQuery("jsCallsModule", CALL_MODULE_SCRIPT)]);
    const views = host.mountQueryViews();

    await wait(PAGE_LOAD_SETTLE_MS);
    const beforeModule = host.stateOf("jsCallsModule");
    console.log("[pageLoad] module still loading:", JSON.stringify(beforeModule));
    expect(beforeModule.lastQueryStartTime).toBe(NOT_RUN);

    await host.loadModule();
    await wait(PAGE_LOAD_SETTLE_MS);
    const afterModule = host.stateOf("jsCallsModule");
    console.log("[pageLoad] module ready:", JSON.stringify(afterModule));
    expect(afterModule.data).toBe("called");

    await wait(PAGE_LOAD_SETTLE_MS);
    expect(host.stateOf("jsCallsModule").lastQueryStartTime).toBe(afterModule.lastQueryStartTime);
    views.unmount();
  });

  test("reading another page-load query runs after that query", async () => {
    const host = await openHost([
      pageLoadQuery("depq", PLAIN_SCRIPT),
      pageLoadQuery("jsUsesQuery", READ_QUERY_SCRIPT),
    ]);
    const views = host.mountQueryViews();

    const ran = await waitUntil(() => host.stateOf("jsUsesQuery").data === 5, 3 * PAGE_LOAD_QUERY_DELAY_MS + 2000);

    console.log("[pageLoad] depq", JSON.stringify(host.stateOf("depq")), "jsUsesQuery", JSON.stringify(host.stateOf("jsUsesQuery")));
    expect(host.stateOf("depq").data).toBe(5);
    expect(ran).toBe(true);
    views.unmount();
  });

  test("with ready dependencies runs at the page-load delay", async () => {
    const host = await openHost([pageLoadQuery("depq", PLAIN_SCRIPT)]);
    const views = host.mountQueryViews();
    expect(host.stateOf("depq").lastQueryStartTime).toBe(NOT_RUN);

    const ran = await waitUntil(() => host.stateOf("depq").data === 5, PAGE_LOAD_SETTLE_MS);

    console.log("[pageLoad] depq", JSON.stringify(host.stateOf("depq")));
    expect(ran).toBe(true);
    views.unmount();
  });

  test(
    "whose module never loads runs after the longest wait, not before",
    async () => {
      const host = await openHost([pageLoadQuery("jsCallsModule", CALL_MODULE_SCRIPT)]);
      const views = host.mountQueryViews();

      await wait(PAGE_LOAD_SETTLE_MS);
      console.log("[pageLoad] at the page-load delay:", JSON.stringify(host.stateOf("jsCallsModule")));
      expect(host.stateOf("jsCallsModule").lastQueryStartTime).toBe(NOT_RUN);

      await wait(PAGE_LOAD_DEPENDENCY_WAIT_MS);
      const afterWait = host.stateOf("jsCallsModule");
      console.log("[pageLoad] after the longest wait:", JSON.stringify(afterWait));
      expect(String(afterWait.data)).toContain(NOT_A_FUNCTION);
      views.unmount();
    },
    LONG_TEST_TIMEOUT_MS
  );

  test(
    "does not run when the view is unmounted first",
    async () => {
      const host = await openHost([pageLoadQuery("jsCallsModule", CALL_MODULE_SCRIPT)]);
      const views = host.mountQueryViews();

      await wait(UNMOUNT_AFTER_MS);
      views.unmount();
      await wait(PAGE_LOAD_DEPENDENCY_WAIT_MS + RUN_MARGIN_MS);

      console.log("[pageLoad] after the unmount and the longest wait:", JSON.stringify(host.stateOf("jsCallsModule")));
      expect(host.stateOf("jsCallsModule").lastQueryStartTime).toBe(NOT_RUN);
    },
    LONG_TEST_TIMEOUT_MS
  );

  test("with ready dependencies does not run when the view is unmounted before the page-load delay", async () => {
    const host = await openHost([pageLoadQuery("depq", PLAIN_SCRIPT)]);
    const views = host.mountQueryViews();
    expect(host.stateOf("depq").isDepReady).toBe(true);

    await wait(UNMOUNT_AFTER_MS);
    views.unmount();
    await wait(PAGE_LOAD_SETTLE_MS);
    // a run that is only queued counts too: clear the container's action queue before looking
    await act(async () => host.container.dispatch());

    console.log("[pageLoad] after the unmount and the page-load delay:", JSON.stringify(host.stateOf("depq")));
    expect(host.stateOf("depq").lastQueryStartTime).toBe(NOT_RUN);
  });
});
