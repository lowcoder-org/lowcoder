import type { APIRequestContext } from "@playwright/test";
import { createApp, createModule, publishApp } from "../../src/api/client";
import {
  appDsl,
  eventHandler,
  executeComp,
  input,
  moduleApp,
  moduleInstance,
  setTempState,
  stackItems,
  tempState,
  text,
  type DslItem,
} from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import {
  holdBackLibrary,
  MODULE_SCENARIO as M,
  moduleWithPreloadLibrary,
  scenarioModuleDsl,
} from "../../src/modules/moduleScenario";
import { AppViewPage } from "../../src/pages/AppViewPage";

/**
 * The built-in "Module loaded" event of a module instance (#483). The module lists a preload library whose answer the test
 * holds back (`holdBackLibrary`), so the page is shown while the module is still loading and the "before" state can be read.
 */

/** The saved name of the event's handlers: `MODULE_LOADED_EVENT_NAME` in `comps/comps/moduleComp/moduleComp.tsx`. */
const MODULE_LOADED_EVENT = "_moduleLoaded";
const MODULE_INPUT_VALUE = "alpha";
/** The default value of the inner input of the second test's module, which its output reads. */
const MODULE_DEFAULT_VALUE = "from-default";
const READ_STATE = "readState";
const HOST_READ_ID = "t-read";
const DEFECT = { annotation: { type: "defect", description: "D-124" } };

/** Publishes the module `moduleDsl` and a host with `items` and `parts` around it; returns the host's id. */
async function seedHost(
  request: APIRequestContext,
  orgId: string,
  moduleDsl: object,
  items: (moduleId: string) => DslItem[],
  parts: Parameters<typeof appDsl>[1] = {},
): Promise<string> {
  const { appId: moduleId } = await createModule(request, {
    orgId,
    name: "e2e-loaded-event-module",
    dsl: moduleWithPreloadLibrary(moduleDsl),
  });
  await publishApp(request, moduleId);
  const { appId } = await createApp(request, {
    orgId,
    name: "e2e-loaded-event-host",
    dsl: appDsl(stackItems(items(moduleId)), parts),
  });
  await publishApp(request, appId);
  return appId;
}

test.describe("the module loaded event", () => {
  test("the module loaded event runs a handler that calls the module's method", DEFECT, async ({ page, apiUser }) => {
    const appId = await seedHost(page.request, apiUser.orgId, scenarioModuleDsl(), (moduleId) => [
      moduleInstance({
        id: "m1",
        name: M.FIRST_INSTANCE,
        moduleId,
        inputs: { [M.INPUT]: MODULE_INPUT_VALUE },
        events: [eventHandler(MODULE_LOADED_EVENT, executeComp(M.FIRST_INSTANCE, M.METHOD))],
      }),
      text({ id: "x1", name: "tOut", testId: M.HOST_OUT_ID, text: `out={{${M.FIRST_INSTANCE}.${M.OUTPUT}}}` }),
    ]);
    await holdBackLibrary(page);
    const view = new AppViewPage(page);
    const moduleText = view.inModule(M.FIRST_INSTANCE).getByTestId(M.INNER_TEXT_ID);

    await view.open(appId);
    await expect(view.byTestId(M.HOST_OUT_ID), "before: the module has no output yet").toHaveText("out=");
    await expect(moduleText, "before: the module is still loading").not.toBeVisible();

    await expect(moduleText, "the module is ready").toHaveText(`in=${MODULE_INPUT_VALUE}`);
    await expect(view.byTestId(M.HOST_OUT_ID), "the handler called the method").toHaveText(`out=${M.METHOD_VALUE}`);
  });

  test("a handler of the module loaded event reads the module's output", DEFECT, async ({ page, apiUser }) => {
    const moduleDsl = moduleApp({
      outputs: [{ name: M.OUTPUT, value: `{{${M.INNER_INPUT_NAME}.value}}` }],
      items: stackItems([
        input({ id: "i1", name: M.INNER_INPUT_NAME, testId: M.INNER_INPUT_ID, value: MODULE_DEFAULT_VALUE }),
      ]),
    });
    const appId = await seedHost(
      page.request,
      apiUser.orgId,
      moduleDsl,
      (moduleId) => [
        moduleInstance({
          id: "m1",
          name: M.FIRST_INSTANCE,
          moduleId,
          events: [eventHandler(MODULE_LOADED_EVENT, setTempState(READ_STATE, `{{${M.FIRST_INSTANCE}.${M.OUTPUT}}}`))],
        }),
        text({ id: "x1", name: "tRead", testId: HOST_READ_ID, text: `read={{${READ_STATE}.value}}` }),
      ],
      { tempStates: [tempState({ id: "s1", name: READ_STATE, value: "" })] },
    );
    await holdBackLibrary(page);
    const view = new AppViewPage(page);
    const moduleInput = view.inModule(M.FIRST_INSTANCE).getByTestId(M.INNER_INPUT_ID).getByRole("textbox");

    await view.open(appId);
    await expect(view.byTestId(HOST_READ_ID), "before: no handler has run").toHaveText("read=");
    await expect(moduleInput, "before: the module is still loading").not.toBeVisible();

    await expect(moduleInput, "the module is ready").toHaveValue(MODULE_DEFAULT_VALUE);
    await expect(view.byTestId(HOST_READ_ID), "the handler read the output").toHaveText(`read=${MODULE_DEFAULT_VALUE}`);
  });
});
