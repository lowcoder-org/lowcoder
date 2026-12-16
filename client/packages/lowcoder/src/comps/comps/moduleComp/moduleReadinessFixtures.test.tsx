import { loadComps } from "comps/index-test";
import { registerRestorer } from "test/teardown.test.helpers";
import { PAGE_LOAD_QUERY_DELAY_MS } from "comps/queries/queryComp";
import { PLAIN_SCRIPT, openHost, pageLoadQuery, waitUntil } from "./moduleReadinessFixtures";

const PLAIN_RESULT = 5;
const NO_APP_ID = "";
/** Room for the run that is due at the page-load delay: the deferred action and the re-render that follow. */
const RUN_ALLOWANCE_MS = 3000;
/** The fixture polls for the module for MODULE_LOAD_TIMEOUT_MS (5 s) before it gives up. */
const GIVE_UP_TEST_TIMEOUT_MS = 15000;

beforeAll(async () => {
  await loadComps();
});

// These cover the fixture the module-readiness and page-load tests build on: a fixture that silently did nothing would
// make those tests pass for the wrong reason.
describe("openHost fixture", () => {
  it(
    "runs the page-load queries once their views are mounted, and stops following the app when unmounted",
    async () => {
      const host = await openHost([pageLoadQuery("plain", PLAIN_SCRIPT)]);
      expect(host.stateOf("plain").data).toBeNull();
      const views = host.mountQueryViews();
      const removeListener = jest.spyOn(host.container, "removeChangeListener");
      registerRestorer(() => removeListener.mockRestore());
      try {
        const ran = await waitUntil(() => host.stateOf("plain").data === PLAIN_RESULT, PAGE_LOAD_QUERY_DELAY_MS + RUN_ALLOWANCE_MS);
        expect(ran).toBe(true);
      } finally {
        views.unmount();
      }

      expect(removeListener).toHaveBeenCalledTimes(1);
    },
    GIVE_UP_TEST_TIMEOUT_MS
  );

  it(
    "reports that the module did not become ready when it never loads",
    async () => {
      const host = await openHost([], { moduleAppId: NO_APP_ID });

      await expect(host.loadModule()).rejects.toThrow("the module did not become ready");
    },
    GIVE_UP_TEST_TIMEOUT_MS
  );
});
