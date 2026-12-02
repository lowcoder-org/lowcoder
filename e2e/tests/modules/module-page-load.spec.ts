import type { APIRequestContext } from "@playwright/test";
import { createApp, createModule, publishApp } from "../../src/api/client";
import { appDsl, button, jsQuery, moduleInstance, stackItems, text } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import {
  holdBackLibrary,
  MODULE_SCENARIO as M,
  moduleWithPreloadLibrary,
  scenarioModuleDsl,
} from "../../src/modules/moduleScenario";
import { AppViewPage } from "../../src/pages/AppViewPage";

/**
 * A page-load query that uses a module while the module is still loading. The module lists a library on the app's own origin
 * (its `preload.libs`) and the test holds the library's answer back (`holdBackLibrary`), so the module is not ready when the
 * query runs (a query view mounts, then runs a page-load query after 600 ms: `comps/queries/queryComp.tsx`; a module becomes
 * ready only after its library is loaded: `comps/comps/moduleComp/moduleComp.tsx`, `comps/rootComp.tsx`).
 */

/** The query that calls the module's method and returns a marker; the same script runs on page load and from a button. */
const CALL_SCRIPT = `${M.FIRST_INSTANCE}.${M.METHOD}(); return 'called';`;
const CALLED = "called";
const PLAIN_RESULT = "plain-ok";
const HOST_RESULT_ID = "t-res";
const HOST_PLAIN_ID = "t-plain";
const HOST_MANUAL_ID = "t-manual";
const HOST_MANUAL_BUTTON_ID = "b-manual";
const MODULE_INPUT_VALUE = "alpha";
/** The page-load query's text: its result, then the message it reports (empty when it ran without an error). */
const RESULT_TEXT = (query: string) => `res={{${query}.data}} msg={{${query}.message}}`;

/** A module with a held-back preload library, a host with the module and the queries of the tests; returns the host's id. */
async function seedHost(request: APIRequestContext, orgId: string): Promise<string> {
  const { appId: moduleId } = await createModule(request, {
    orgId,
    name: "e2e-page-load-module",
    dsl: moduleWithPreloadLibrary(scenarioModuleDsl()),
  });
  await publishApp(request, moduleId);
  const hostDsl = appDsl(
    stackItems([
      moduleInstance({ id: "m1", name: M.FIRST_INSTANCE, moduleId, inputs: { [M.INPUT]: MODULE_INPUT_VALUE } }),
      text({ id: "x1", name: "tResult", testId: HOST_RESULT_ID, text: RESULT_TEXT("jsCall") }),
      text({ id: "x2", name: "tOut", testId: M.HOST_OUT_ID, text: `out={{${M.FIRST_INSTANCE}.${M.OUTPUT}}}` }),
      text({ id: "x3", name: "tPlain", testId: HOST_PLAIN_ID, text: "plain={{jsPlain.data}}" }),
      text({ id: "x4", name: "tManual", testId: HOST_MANUAL_ID, text: RESULT_TEXT("jsManual") }),
      button({ id: "b1", name: "bManual", text: "RunManual", testId: HOST_MANUAL_BUTTON_ID, onClickQuery: "jsManual" }),
    ]),
    {
      queries: [
        jsQuery({ id: "q1", name: "jsCall", script: CALL_SCRIPT, trigger: "automatic" }),
        jsQuery({ id: "q2", name: "jsPlain", script: `return '${PLAIN_RESULT}';`, trigger: "automatic" }),
        jsQuery({ id: "q3", name: "jsManual", script: CALL_SCRIPT, trigger: "manual" }),
      ],
    },
  );
  const { appId } = await createApp(request, { orgId, name: "e2e-page-load-host", dsl: hostDsl });
  await publishApp(request, appId);
  return appId;
}

test.describe("page-load queries and a module that loads late", () => {
  test(
    "a page-load query that calls a method of the module runs once the module is ready",
    async ({ page, apiUser }) => {
      const appId = await seedHost(page.request, apiUser.orgId);
      await holdBackLibrary(page);
      const view = new AppViewPage(page);
      const moduleText = view.inModule(M.FIRST_INSTANCE).getByTestId(M.INNER_TEXT_ID);

      await view.open(appId);

      await expect(moduleText, "the module is ready").toHaveText(`in=${MODULE_INPUT_VALUE}`);
      await expect(view.byTestId(HOST_RESULT_ID), "the page-load query ran and called the method").toHaveText(`res=${CALLED} msg=`);
      await expect(view.byTestId(M.HOST_OUT_ID), "the method reached the module's output").toHaveText(`out=${M.METHOD_VALUE}`);
    },
  );

  test("a page-load query that does not use the module runs while the module loads (control)", async ({ page, apiUser }) => {
    const appId = await seedHost(page.request, apiUser.orgId);
    await holdBackLibrary(page);
    const view = new AppViewPage(page);
    const moduleText = view.inModule(M.FIRST_INSTANCE).getByTestId(M.INNER_TEXT_ID);

    await view.open(appId);

    await expect(view.byTestId(HOST_PLAIN_ID), "the query that uses no module ran").toHaveText(`plain=${PLAIN_RESULT}`);
    await expect(moduleText, "the module was still loading when it ran").not.toBeVisible();
    await expect(moduleText, "the module loads in the end").toHaveText(`in=${MODULE_INPUT_VALUE}`);
  });

  test("the same script run from a button after the module is ready calls the method (control)", async ({ page, apiUser }) => {
    const appId = await seedHost(page.request, apiUser.orgId);
    await holdBackLibrary(page);
    const view = new AppViewPage(page);
    const moduleText = view.inModule(M.FIRST_INSTANCE).getByTestId(M.INNER_TEXT_ID);
    await view.open(appId);
    await expect(moduleText, "the module is ready").toHaveText(`in=${MODULE_INPUT_VALUE}`);
    await expect(view.byTestId(HOST_MANUAL_ID), "before: the manual query has not run").toHaveText("res= msg=");

    await view.buttonByTestId(HOST_MANUAL_BUTTON_ID).click();

    await expect(view.byTestId(HOST_MANUAL_ID), "the manual query called the method").toHaveText(`res=${CALLED} msg=`);
    await expect(view.byTestId(M.HOST_OUT_ID), "the method reached the module's output").toHaveText(`out=${M.METHOD_VALUE}`);
  });
});
