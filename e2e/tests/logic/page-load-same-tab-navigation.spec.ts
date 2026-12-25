import type { Page } from "@playwright/test";
import { createApp, createPostgresDatasource, publishApp } from "../../src/api/client";
import { boundText, boundTextTestId } from "../../src/components/scenario";
import { API_PATHS, APP_PAGE, TAGS } from "../../src/constants";
import { appDsl, button, eventHandler, postgresQuery, runScript, stackItems } from "../../src/dsl/builders";
import { watchRequests, type RequestWatch } from "../../src/datasource/request-watch";
import { expect, test } from "../../src/fixtures";
import { expectTextStays } from "../../src/logic/helpers";
import { postgresConnection } from "../../src/postgres";
import { AppViewPage } from "../../src/pages/AppViewPage";

/** A plain SELECT answers at once and needs no table; the answer is shown in a text so a test sees that the query ran. */
const LOAD_SQL = (marker: string): string => `SELECT '${marker}' AS v`;
/** `onTimeout` delay of the second query of app A, ms as the string the DSL takes. */
const TIMEOUT_DELAY_MS = "10000";
/** How far the page clock runs after the app was left: past the delay above, so a timer that is still armed fires. */
const TIMEOUT_CLOCK_RUN_MS = 11_000;
/**
 * How long a test watches app B after the switch for a late run of app A: the page-load delay of a query (600 ms,
 * `PAGE_LOAD_QUERY_DELAY_MS` in `comps/queries/queryComp.tsx`) plus the wait of the container's action queue (500 ms,
 * `CLEAR_ACTION_QUEUE_TIMEOUT` in `constants/perf.ts`) plus a margin.
 */
const STALE_RUN_WINDOW_MS = 2_000;
const MARKER_ATTRIBUTE = "data-e2e-same-tab-marker";
const MARKER_VALUE = "kept";
const APP_A_LOAD_QUERY = "loadA";
const APP_A_TIMEOUT_QUERY = "laterA";
const APP_B_LOAD_QUERY = "loadB";
/** Names of the bound texts that show each app's page-load result (test id `boundTextTestId(name)`). */
const A_TEXT = "resultA";
const B_TEXT = "resultB";

/** The ids the client sends with each run (`comps/queries/queryCompUtils.tsx`: `applicationId` and `queryId`). */
interface QueryRun {
  applicationId: string;
  queryId: string;
}

/** How often `queryId` of `applicationId` was run so far, as the page sent it. */
function runsOf(watch: RequestWatch, applicationId: string, queryId: string): number {
  return watch
    .bodies()
    .map((body) => JSON.parse(body) as QueryRun)
    .filter((run) => run.applicationId === applicationId && run.queryId === queryId).length;
}

/** Seeds app B, then app A whose button opens B in the same tab (`utils.openApp`, `newTab: false`). Returns both ids. */
async function seedPair(page: Page, orgId: string, datasourceId: string): Promise<{ appA: string; appB: string }> {
  const dslB = appDsl(stackItems([boundText({ id: "b", name: B_TEXT, expression: "{{loadB.data && loadB.data[0] ? loadB.data[0].v : ''}}" })]), {
    queries: [
      postgresQuery({ id: "qb", name: APP_B_LOAD_QUERY, datasourceId, sql: LOAD_SQL("b-loaded"), trigger: "automatic", notification: { showSuccess: false } }),
    ],
  });
  const { appId: appB } = await createApp(page.request, { orgId, name: "e2e-same-tab-b", dsl: dslB });
  await publishApp(page.request, appB);

  const dslA = appDsl(
    stackItems([
      boundText({ id: "a", name: A_TEXT, expression: "{{loadA.data && loadA.data[0] ? loadA.data[0].v : ''}}" }),
      button({
        id: "ba",
        name: "bGo",
        text: "GoToB",
        testId: "e2e-go",
        onEvent: [eventHandler("click", runScript(`utils.openApp('${appB}', { newTab: false })`))],
      }),
    ]),
    {
      queries: [
        postgresQuery({ id: "qa", name: APP_A_LOAD_QUERY, datasourceId, sql: LOAD_SQL("a-loaded"), trigger: "automatic", notification: { showSuccess: false } }),
        postgresQuery({
          id: "qt",
          name: APP_A_TIMEOUT_QUERY,
          datasourceId,
          sql: LOAD_SQL("a-later"),
          trigger: "onTimeout",
          delayTime: TIMEOUT_DELAY_MS,
          notification: { showSuccess: false },
        }),
      ],
    },
  );
  const { appId: appA } = await createApp(page.request, { orgId, name: "e2e-same-tab-a", dsl: dslA });
  await publishApp(page.request, appA);
  return { appA, appB };
}

/**
 * Opens A, checks that the watch sees A's page-load run and that the timeout query has not run, marks the document, and
 * clicks to B in the same tab. After it returns B is on screen and its own query has run.
 */
async function openAThenSwitchToB(page: Page, view: AppViewPage, watch: RequestWatch, ids: { appA: string; appB: string }): Promise<void> {
  await view.open(ids.appA);
  await expect(view.byTestId(boundTextTestId(A_TEXT)), "app A's page-load query ran").toHaveText("a-loaded");
  expect(runsOf(watch, ids.appA, "qa"), "the watch sees app A's page-load run once").toBe(1);
  expect(runsOf(watch, ids.appA, "qt"), "the timeout query has not run yet").toBe(0);

  // A full page load would drop A's timers and the test would pass without the fix: the marker shows there was none.
  await page.evaluate(({ attribute, value }) => document.documentElement.setAttribute(attribute, value), {
    attribute: MARKER_ATTRIBUTE,
    value: MARKER_VALUE,
  });
  await view.buttonByTestId("e2e-go").click();

  await expect.poll(() => new URL(page.url()).pathname, "the same tab shows app B's view").toBe(APP_PAGE.VIEW(ids.appB));
  await expect(view.byTestId(boundTextTestId(B_TEXT)), "app B's page-load query ran").toHaveText("b-loaded");
  expect(await page.evaluate((attribute) => document.documentElement.getAttribute(attribute), MARKER_ATTRIBUTE), "no full page load happened").toBe(
    MARKER_VALUE,
  );
}

test.describe("queries of an app that was left in the same tab", () => {
  // A retry would hide a failed control (A not seen, B not shown) behind a later pass.
  test.describe.configure({ retries: 0 });

  test("a page-load query of an app that was left does not run again", { tag: [TAGS.CORE, TAGS.SLOW] }, async ({ page, apiUser }) => {
    const datasourceId = await createPostgresDatasource(page.request, { orgId: apiUser.orgId, name: "e2e-same-tab-shop", connection: postgresConnection() });
    const ids = await seedPair(page, apiUser.orgId, datasourceId);
    const view = new AppViewPage(page);
    const watch = watchRequests(page, "POST", API_PATHS.QUERY_EXECUTE);

    await openAThenSwitchToB(page, view, watch, ids);
    await expectTextStays(page, view.byTestId(boundTextTestId(B_TEXT)), "b-loaded", "app B stays on screen", { windowMs: STALE_RUN_WINDOW_MS });

    expect(runsOf(watch, ids.appA, "qa"), "app A's page-load query ran exactly once, not again after the switch").toBe(1);
    watch.stop();
  });

  test("an onTimeout query of an app that was left does not run", { tag: [TAGS.CORE, TAGS.SLOW] }, async ({ page, apiUser }) => {
    const datasourceId = await createPostgresDatasource(page.request, { orgId: apiUser.orgId, name: "e2e-same-tab-shop", connection: postgresConnection() });
    const ids = await seedPair(page, apiUser.orgId, datasourceId);
    const view = new AppViewPage(page);
    const watch = watchRequests(page, "POST", API_PATHS.QUERY_EXECUTE);

    await page.clock.install();
    await openAThenSwitchToB(page, view, watch, ids);
    expect(runsOf(watch, ids.appA, "qt"), "the timeout query has not run before the clock jumps").toBe(0);

    await page.clock.runFor(TIMEOUT_CLOCK_RUN_MS);
    await expectTextStays(page, view.byTestId(boundTextTestId(B_TEXT)), "b-loaded", "app B stays on screen", { windowMs: STALE_RUN_WINDOW_MS });

    expect(runsOf(watch, ids.appA, "qt"), "app A's timeout query never ran after the app was left").toBe(0);
    watch.stop();
  });
});
