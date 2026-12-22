// The fixtures import comes first on purpose: it loads the comp harness, whose hoisted mock of `redux/store/store`
// must be in place before `appConfiguration` imports the production store.
import {
  APPLICATION_ID,
  APP_DSL,
  executeParams,
  mountEditor,
  preloadedEditorState,
  PRELOAD_ID,
  MessageSpies,
  spyOnConsole,
  spyOnMessages,
} from "../preLoadFixtures.test.helpers";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { reduxStore } from "redux/store/store";
import { getAppPermissionInfo } from "redux/selectors/applicationSelector";
import { failure, axiosError, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { MountedAppRoot } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { act } from "@testing-library/react";
import {
  applyCSSAction,
  applyGlobalJSAction,
  applyThemeAction,
  configureAppMetaAction,
  publishAppAction,
  setCanvasSettingsAction,
  setCustomShortcutsAction,
  shareAppAction,
  testAllDatasourcesAction,
} from "./appConfiguration";

const PUBLISH_URL = `/applications/${APPLICATION_ID}/publish`;
const PUBLIC_TO_ALL_URL = `/applications/${APPLICATION_ID}/public-to-all`;
const PUBLIC_TO_MARKETPLACE_URL = `/applications/${APPLICATION_ID}/public-to-marketplace`;
const SUCCESS = { success: true };
const REJECTED = { success: false };
const MAX_CLOCK_STEPS = 20;
const NO_APP_ID_ERROR = "Application ID not found";
const FIRST_QUERY = "okQuery";
const SECOND_QUERY = "badQuery";
const SECOND_QUERY_ERROR = "boom";
const QUERY_SETTLE_STEP_MS = 500;
const GLOBAL_JS_MARKER = "p7-global-js-ran";

let messages: MessageSpies;
let consoleError: jest.SpyInstance;
let consoleLog: jest.SpyInstance;
let app: MountedAppRoot;

function jsQuery(id: string, name: string, script: string) {
  return { id, name, datasourceId: "#JS_CODE", compType: "js", triggerType: "manual", comp: { script }, onEvent: [], variables: [] };
}

function settings() {
  return app.editorState().getAppSettings() as any;
}

function permissionInfo(overrides: Record<string, unknown> = {}) {
  return {
    orgName: "org",
    creatorId: "u1",
    permissions: [],
    invitationCodes: [],
    publicToAll: false,
    publicToMarketplace: true,
    ...overrides,
  };
}

function seedPermissionInfo(overrides: Record<string, unknown> = {}) {
  reduxStore.dispatch({ type: ReduxActionTypes.FETCH_APP_PERMISSIONS_SUCCESS, payload: permissionInfo(overrides) });
}

/** The state of the singleton store the share action writes to. */
const storedPermissions = () => getAppPermissionInfo(reduxStore.getState());

beforeEach(async () => {
  messages = spyOnMessages();
  [consoleError, consoleLog] = spyOnConsole("error", "log");
  spyOnConsole("group", "groupEnd");
  app = await mountEditor();
});

describe("configureAppMetaAction", () => {
  it("writes the title, description and category into the app settings", async () => {
    await configureAppMetaAction.execute(
      executeParams(app.editorState(), { actionPayload: { action_parameters: { title: "My app", description: "A tracker", category: "Education" } } })
    );
    expect(settings()).toMatchObject({ title: "My app", description: "A tracker", category: "Education" });
  });

  it("changes only the fields it is given", async () => {
    await configureAppMetaAction.execute(executeParams(app.editorState(), { actionPayload: { action_parameters: { title: "Only title" } } }));
    expect(settings()).toMatchObject({ title: "Only title", description: "", category: "Business" });
    expect(messages.info).not.toHaveBeenCalled();
  });

  it("reports a handled failure when writing a field throws", async () => {
    const failureCause = new Error("write failed");
    const comp = app.editorState().getAppSettingsComp();
    const spy = jest.spyOn(comp.children.title, "dispatchChangeValueAction").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = executeParams(app.editorState(), { actionPayload: { action_parameters: { title: "x" } } });
    await configureAppMetaAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error updating app settings:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to update app configuration");
  });

  // COV-DEF-178: an app-metadata action that carries nothing to apply is reported as an info message, not as a handled error (plans/coverage-defects.md)
  describe("an action without title, description or category", () => {
    let params: ReturnType<typeof executeParams>;
    beforeEach(async () => {
      params = executeParams(app.editorState(), { actionPayload: { action_parameters: {} } });
      await configureAppMetaAction.execute(params);
    });

    it("carries no field to apply and changes nothing (fix-agnostic precondition of COV-DEF-178)", () => {
      expect(params.actionPayload).toEqual({ action_parameters: {} });
      expect(settings()).toMatchObject({ title: "", description: "", category: "Business" });
    });

    it.failing("COV-DEF-178 reports it to the batch runner, so the step is not counted as done", () => {
      expect(params.onError).toHaveBeenCalled();
    });
  });
});

describe("publishAppAction", () => {
  let windowOpen: jest.SpyInstance;
  beforeEach(() => {
    windowOpen = jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => windowOpen.mockRestore());
  });

  it("reports a missing application id (an unpreloaded root) and sends nothing", async () => {
    const api = stubApi();
    const params = executeParams(app.editorState());
    await publishAppAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(NO_APP_ID_ERROR);
    expect(api.calls()).toEqual([]);
    expect(windowOpen).not.toHaveBeenCalled();
  });

  it("publishes the application behind the preload id as tag 1.0.0, tells the user and opens the published view", async () => {
    const api = stubApi({ post: { [PUBLISH_URL]: SUCCESS } });
    const params = executeParams(await preloadedEditorState(app));
    await publishAppAction.execute(params);
    expect(api.callsTo("post", PUBLISH_URL)).toHaveLength(1);
    expect(api.callsTo("post", PUBLISH_URL)[0].body).toEqual({ tag: "1.0.0" });
    expect(messages.success).toHaveBeenCalledWith("Application published successfully");
    expect(windowOpen).toHaveBeenCalledWith(`/applications/${APPLICATION_ID}/view`, "_blank");
    expect(params.onError).not.toHaveBeenCalled();
  });

  it("opens the published view even when success notifications are suppressed", async () => {
    stubApi({ post: { [PUBLISH_URL]: SUCCESS } });
    await publishAppAction.execute(executeParams(await preloadedEditorState(app), { suppressSuccessNotifications: true }));
    expect(messages.success).not.toHaveBeenCalled();
    expect(windowOpen).toHaveBeenCalledWith(`/applications/${APPLICATION_ID}/view`, "_blank");
  });

  it("reports a refusal of the server and does not open anything", async () => {
    stubApi({ post: { [PUBLISH_URL]: REJECTED } });
    const params = executeParams(await preloadedEditorState(app));
    await publishAppAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Failed to publish application");
    expect(windowOpen).not.toHaveBeenCalled();
  });

  it("reports a failed request", async () => {
    stubApi({ post: { [PUBLISH_URL]: rejection(new Error("network down")) } });
    const params = executeParams(await preloadedEditorState(app));
    await publishAppAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error publishing application:", expect.objectContaining({ message: "network down" }));
    expect(params.onError).toHaveBeenCalledWith("Failed to publish application");
    expect(windowOpen).not.toHaveBeenCalled();
  });
});

describe("shareAppAction", () => {
  beforeEach(() => seedPermissionInfo());

  it("reports a missing application id and sends nothing", async () => {
    const api = stubApi();
    const params = executeParams(app.editorState());
    await shareAppAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(NO_APP_ID_ERROR);
    expect(api.calls()).toEqual([]);
    expect(storedPermissions()).toMatchObject({ publicToAll: false, publicToMarketplace: true });
  });

  it("makes the app public, then takes it off the marketplace, in that order, and mirrors both in the store", async () => {
    const api = stubApi({ put: { [PUBLIC_TO_ALL_URL]: SUCCESS, [PUBLIC_TO_MARKETPLACE_URL]: SUCCESS } });
    const params = executeParams(await preloadedEditorState(app));
    await shareAppAction.execute(params);
    expect(api.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`put ${PUBLIC_TO_ALL_URL}`, `put ${PUBLIC_TO_MARKETPLACE_URL}`]);
    expect(api.callsTo("put", PUBLIC_TO_ALL_URL)[0].body).toEqual({ publicToAll: true });
    expect(api.callsTo("put", PUBLIC_TO_MARKETPLACE_URL)[0].body).toEqual({ publicToMarketplace: false });
    expect(storedPermissions()).toMatchObject({ publicToAll: true, publicToMarketplace: false });
    expect(messages.success.mock.calls.map((call) => call[0])).toEqual([
      "Application is now public!",
      "Application unpublished from marketplace successfully!",
    ]);
    expect(params.onError).not.toHaveBeenCalled();
  });

  it("changes the store but stays quiet when success notifications are suppressed", async () => {
    stubApi({ put: { [PUBLIC_TO_ALL_URL]: SUCCESS, [PUBLIC_TO_MARKETPLACE_URL]: SUCCESS } });
    await shareAppAction.execute(executeParams(await preloadedEditorState(app), { suppressSuccessNotifications: true }));
    expect(messages.success).not.toHaveBeenCalled();
    expect(storedPermissions()).toMatchObject({ publicToAll: true, publicToMarketplace: false });
  });

  it("stops at a refusal of the first request: no marketplace request, the store is untouched", async () => {
    const api = stubApi({ put: { [PUBLIC_TO_ALL_URL]: REJECTED } });
    const params = executeParams(await preloadedEditorState(app));
    await shareAppAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Failed to make application public");
    expect(api.calls()).toHaveLength(1);
    expect(storedPermissions()).toMatchObject({ publicToAll: false, publicToMarketplace: true });
  });

  it.each([
    ["a request that fails", rejection(new Error("network down"))],
    ["a server error that the interceptor resolves", failure(axiosError(500))],
  ])("reports %s as a failure to make the app public", async (_label, answer) => {
    stubApi({ put: { [PUBLIC_TO_ALL_URL]: answer } });
    const params = executeParams(await preloadedEditorState(app));
    await shareAppAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("Failed to make application public");
    expect(storedPermissions()?.publicToAll).toBe(false);
  });

  it("keeps the public flag and only warns when the marketplace request fails", async () => {
    stubApi({ put: { [PUBLIC_TO_ALL_URL]: SUCCESS, [PUBLIC_TO_MARKETPLACE_URL]: rejection(new Error("marketplace down")) } });
    const params = executeParams(await preloadedEditorState(app));
    await shareAppAction.execute(params);
    expect(messages.warning).toHaveBeenCalledWith("Application is public but unpublishing from marketplace failed");
    expect(storedPermissions()).toMatchObject({ publicToAll: true, publicToMarketplace: true });
    expect(params.onError).not.toHaveBeenCalled();
  });

  // COV-DEF-179: a marketplace response with success:false is dropped silently, unlike a failed request (plans/coverage-defects.md)
  describe("a marketplace request that answers success:false", () => {
    let params: ReturnType<typeof executeParams>;
    let api: ReturnType<typeof stubApi>;
    beforeEach(async () => {
      api = stubApi({ put: { [PUBLIC_TO_ALL_URL]: SUCCESS, [PUBLIC_TO_MARKETPLACE_URL]: REJECTED } });
      params = executeParams(await preloadedEditorState(app));
      await shareAppAction.execute(params);
    });

    it("sent the request, got the rejection, and left the marketplace flag as it was while the app became public (fix-agnostic precondition of COV-DEF-179)", () => {
      expect(api.callsTo("put", PUBLIC_TO_MARKETPLACE_URL).map((call) => call.body)).toEqual([{ publicToMarketplace: false }]);
      expect(storedPermissions()).toMatchObject({ publicToAll: true, publicToMarketplace: true });
    });

    it.failing("COV-DEF-179 tells the user about the marketplace, as it does when the request itself fails", () => {
      expect(messages.warning).toHaveBeenCalledWith(expect.stringMatching(/(?=.*unpublish)(?=.*marketplace)/i));
    });
  });
});

describe("testAllDatasourcesAction", () => {
  const withQueries = async (queries: unknown[]) => {
    app = await mountEditor({ ...APP_DSL, queries } as any);
    jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate", "clearImmediate"] });
    registerRestorer(() => jest.useRealTimers());
  };

  /** Runs the action to its end, moving the fake clock past the pause the action takes between two queries. */
  async function run(params: ReturnType<typeof executeParams>) {
    let settled = false;
    const finished = testAllDatasourcesAction.execute(params).finally(() => {
      settled = true;
    });
    for (let step = 0; step < MAX_CLOCK_STEPS && !settled; step++) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(QUERY_SETTLE_STEP_MS);
      });
    }
    if (!settled) {
      throw new Error(`testAllDatasourcesAction was still pending after ${MAX_CLOCK_STEPS} clock steps of ${QUERY_SETTLE_STEP_MS} ms`);
    }
    await finished;
  }

  it("tells the user when the app has no queries", async () => {
    await withQueries([]);
    await run(executeParams(app.editorState()));
    expect(messages.info).toHaveBeenCalledWith("No queries found in the application");
    expect(messages.loading).not.toHaveBeenCalled();
  });

  it("runs every query and announces success when all of them pass", async () => {
    await withQueries([jsQuery("q1", FIRST_QUERY, "return 1"), jsQuery("q2", "secondOk", "return 2")]);
    const params = executeParams(app.editorState());
    await run(params);
    expect(messages.loading).toHaveBeenCalledWith("Testing 2 queries...", 0);
    expect(messages.destroy).toHaveBeenCalled();
    expect(messages.success).toHaveBeenCalledWith("All 2 queries executed successfully!");
    expect(params.onError).not.toHaveBeenCalled();
  });

  it("stays quiet about success when asked to", async () => {
    await withQueries([jsQuery("q1", FIRST_QUERY, "return 1")]);
    await run(executeParams(app.editorState(), { suppressSuccessNotifications: true }));
    expect(messages.success).not.toHaveBeenCalled();
    expect(messages.destroy).toHaveBeenCalled();
  });

  it("warns with the counts when some queries fail, and logs the failed query", async () => {
    await withQueries([jsQuery("q1", FIRST_QUERY, "return 1"), jsQuery("q2", SECOND_QUERY, `throw new Error('${SECOND_QUERY_ERROR}')`)]);
    const params = executeParams(app.editorState());
    await run(params);
    expect(messages.warning).toHaveBeenCalledWith("Query test completed: 1 successful, 1 failed");
    expect(consoleError).toHaveBeenCalledWith(`Query ${SECOND_QUERY} failed:`, expect.objectContaining({ message: SECOND_QUERY_ERROR }));
    expect(params.onError).not.toHaveBeenCalled();
  });

  // COV-DEF-181: the summary of failed queries prints 'Unknown error' because a failed query rejects with a plain { message } object, not an Error (plans/coverage-defects.md)
  describe("the failure summary of a query that throws", () => {
    beforeEach(async () => {
      await withQueries([jsQuery("q1", SECOND_QUERY, `throw new Error('${SECOND_QUERY_ERROR}')`)]);
      await run(executeParams(app.editorState()));
    });

    it("lists the failed query by name (fix-agnostic precondition of COV-DEF-181)", () => {
      expect(consoleError).toHaveBeenCalledWith(`Query ${SECOND_QUERY} failed:`, expect.objectContaining({ message: SECOND_QUERY_ERROR }));
      expect(consoleError.mock.calls.some((call) => String(call[0]).startsWith(`${SECOND_QUERY}: `))).toBe(true);
    });

    it.failing("COV-DEF-181 prints the message of the failure, not 'Unknown error'", () => {
      expect(consoleError).toHaveBeenCalledWith(`${SECOND_QUERY}: ${SECOND_QUERY_ERROR}`);
    });
  });

  it("reports an error when every query fails", async () => {
    await withQueries([jsQuery("q1", SECOND_QUERY, `throw new Error('${SECOND_QUERY_ERROR}')`)]);
    const params = executeParams(app.editorState());
    await run(params);
    expect(params.onError).toHaveBeenCalledWith("All 1 queries failed. Check console for details.");
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("reports a generic failure and clears the loading message when the queries cannot be read", async () => {
    await withQueries([]);
    const params = executeParams({ getQueriesComp: () => { throw new Error("no queries comp"); } });
    await run(params);
    expect(messages.destroy).toHaveBeenCalled();
    expect(params.onError).toHaveBeenCalledWith("Failed to test application. Check console for details.");
  });
});

describe("applyGlobalJSAction", () => {
  it("validates the code before it is applied", () => {
    const validate = applyGlobalJSAction.validation!;
    expect(validate("  ")).toBe("JavaScript code is required");
    expect(validate("const x = 1;")).toBeNull();
    expect(validate("const = ;")).toBe("Invalid JavaScript syntax");
  });

  it("stores the code in the preload script and runs it", async () => {
    const code = `console.log("${GLOBAL_JS_MARKER}");`;
    await applyGlobalJSAction.execute(executeParams(app.editorState(), { actionValue: `  ${code}  ` }));
    expect(app.editorState().rootComp.children.preload.children.script.getView()).toBe(code);
    expect(consoleLog).toHaveBeenCalledWith(GLOBAL_JS_MARKER);
    expect(messages.success).toHaveBeenCalledWith("JavaScript applied successfully!");
  });

  it("falls back to a default script for blank code and can stay quiet", async () => {
    await applyGlobalJSAction.execute(executeParams(app.editorState(), { actionValue: "   ", suppressSuccessNotifications: true }));
    expect(app.editorState().rootComp.children.preload.children.script.getView()).toBe("console.log('Please provide a valid JavaScript code');");
    expect(messages.success).not.toHaveBeenCalled();
  });

  it.each([
    ["no preload comp", { rootComp: { children: {} } }, "Preload component not found"],
    ["no script comp", { rootComp: { children: { preload: { children: {} } } } }, "Script component not found"],
  ])("reports %s", async (_label, editorState, expected) => {
    const params = executeParams(editorState, { actionValue: "1" });
    await applyGlobalJSAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(expected);
  });

  it("reports a generic failure when storing the script throws", async () => {
    const failureCause = new Error("store failed");
    const script = app.editorState().rootComp.children.preload.children.script;
    const spy = jest.spyOn(script, "dispatchChangeValueAction").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = executeParams(app.editorState(), { actionValue: "1" });
    await applyGlobalJSAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error applying global JavaScript:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to apply global JavaScript. Check console for details.");
  });
});

describe("applyCSSAction", () => {
  it("validates that the CSS has braces", () => {
    const validate = applyCSSAction.validation!;
    expect(validate(" ")).toBe("CSS code is required");
    expect(validate("color: red")).toBe("Invalid CSS syntax - missing braces");
    expect(validate("a { color: red; }")).toBeNull();
  });

  it("stores the CSS in the preload comp and injects it into the page under the css scope", async () => {
    await applyCSSAction.execute(executeParams(app.editorState(), { actionValue: "  body { color: red; }  " }));
    expect(app.editorState().rootComp.children.preload.children.css.getView()).toBe("body { color: red; }");
    expect(document.querySelector("#style-for-css")?.textContent).toBe(".css body{color:red;}");
    expect(messages.success).toHaveBeenCalledWith("CSS applied successfully!");
  });

  it("falls back to a default stylesheet for blank CSS and can stay quiet", async () => {
    await applyCSSAction.execute(executeParams(app.editorState(), { actionValue: " ", suppressSuccessNotifications: true }));
    expect(app.editorState().rootComp.children.preload.children.css.getView()).toContain("font-family: Arial, sans-serif;");
    expect(messages.success).not.toHaveBeenCalled();
  });

  it.each([
    ["no preload comp", { rootComp: { children: {} } }, "Preload component not found"],
    ["no css comp", { rootComp: { children: { preload: { children: {} } } } }, "CSS component not found"],
  ])("reports %s", async (_label, editorState, expected) => {
    const params = executeParams(editorState, { actionValue: "a {}" });
    await applyCSSAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(expected);
  });

  it("reports a generic failure when applying throws", async () => {
    const failureCause = new Error("style failed");
    const css = app.editorState().rootComp.children.preload.children.css;
    const spy = jest.spyOn(css, "run").mockRejectedValue(failureCause);
    registerRestorer(() => spy.mockRestore());
    const params = executeParams(app.editorState(), { actionValue: "a {}" });
    await applyCSSAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error applying CSS:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to apply CSS. Check console for details.");
  });
});

describe("applyThemeAction", () => {
  const theme = (value: unknown) => ({ action_parameters: { theme: value } });

  it("sets the theme id of the app", async () => {
    await applyThemeAction.execute(executeParams(app.editorState(), { actionPayload: theme("dark-theme-id") }));
    expect(settings().themeId).toBe("dark-theme-id");
    expect(messages.success).toHaveBeenCalledWith("Theme applied successfully: dark-theme-id");
  });

  it("can switch back to the default theme and stay quiet", async () => {
    await applyThemeAction.execute(executeParams(app.editorState(), { actionPayload: theme("dark-theme-id"), suppressSuccessNotifications: true }));
    await applyThemeAction.execute(executeParams(app.editorState(), { actionPayload: theme("default"), suppressSuccessNotifications: true }));
    expect(settings().themeId).toBe("default");
    expect(messages.success).not.toHaveBeenCalled();
  });

  it.each([
    ["no theme", theme(undefined), app, "No theme selected"],
  ])("reports %s", async (_label, payload, _unused, expected) => {
    const params = executeParams(app.editorState(), { actionPayload: payload });
    await applyThemeAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(expected);
    expect(settings().themeId).toBe("default");
  });

  it.each([
    ["no settings comp", { getAppSettingsComp: () => undefined }, "App settings component not found"],
    ["no theme id comp", { getAppSettingsComp: () => ({ children: {} }) }, "Theme ID component not found"],
  ])("reports %s", async (_label, editorState, expected) => {
    const params = executeParams(editorState, { actionPayload: theme("x") });
    await applyThemeAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(expected);
  });

  it("reports a generic failure when setting the theme throws", async () => {
    const failureCause = new Error("theme failed");
    const spy = jest.spyOn(app.editorState().getAppSettingsComp().children.themeId, "dispatchChangeValueAction").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = executeParams(app.editorState(), { actionPayload: theme("x") });
    await applyThemeAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error applying theme:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to apply theme. Check console for details.");
  });
});

describe("setCanvasSettingsAction", () => {
  const canvas = (settingsToApply: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), { actionPayload: { action_parameters: settingsToApply }, ...extra });

  it("applies every canvas setting it is given", async () => {
    await setCanvasSettingsAction.execute(
      canvas({
        maxWidth: "800",
        gridColumns: 12,
        gridRowHeight: 10,
        gridRowCount: 40,
        gridPaddingX: 4,
        gridPaddingY: 6,
        gridBg: "#336699",
        gridBgImage: "https://example.test/bg.png",
        gridBgImageRepeat: "no-repeat",
        gridBgImageSize: "cover",
        gridBgImagePosition: "center",
        gridBgImageOrigin: "border-box",
      })
    );
    expect(settings()).toMatchObject({
      maxWidth: 800,
      gridColumns: 12,
      gridRowHeight: 10,
      gridRowCount: 40,
      gridPaddingX: 4,
      gridPaddingY: 6,
      gridBg: "#336699",
      gridBgImage: "https://example.test/bg.png",
      gridBgImageRepeat: "no-repeat",
      gridBgImageSize: "cover",
      gridBgImagePosition: "center",
      gridBgImageOrigin: "border-box",
    });
    expect(messages.success).toHaveBeenCalledWith("Canvas settings applied successfully!");
  });

  it("leaves untouched what it is not given and can stay quiet", async () => {
    await setCanvasSettingsAction.execute(canvas({ gridColumns: 30 }, { suppressSuccessNotifications: true }));
    expect(settings()).toMatchObject({ gridColumns: 30, gridRowHeight: 8, gridPaddingX: 0 });
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("reports missing app settings", async () => {
    const params = executeParams({ getAppSettingsComp: () => undefined }, { actionPayload: { action_parameters: {} } });
    await setCanvasSettingsAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("App settings component not found");
  });

  it("reports a generic failure when a setting cannot be applied", async () => {
    const failureCause = new Error("grid failed");
    const spy = jest.spyOn(app.editorState().getAppSettingsComp().children.gridColumns, "dispatchChangeValueAction").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = canvas({ gridColumns: 12 });
    await setCanvasSettingsAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error applying canvas settings:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to apply canvas settings. Check console for details.");
  });

  // COV-DEF-180: a canvas setting of 0 (or an empty string) is skipped because the action tests the value for truthiness (plans/coverage-defects.md)
  describe("resetting a padding to 0", () => {
    let afterFirstApply: Record<string, any>;
    beforeEach(async () => {
      await setCanvasSettingsAction.execute(canvas({ gridPaddingX: 12, gridPaddingY: 12 }, { suppressSuccessNotifications: true }));
      afterFirstApply = settings();
      await setCanvasSettingsAction.execute(canvas({ gridPaddingX: 0, gridPaddingY: 0 }, { suppressSuccessNotifications: true }));
    });

    it("starts from a non-zero padding, and the settings themselves accept 0 (fix-agnostic precondition of COV-DEF-180)", () => {
      expect(afterFirstApply).toMatchObject({ gridPaddingX: 12, gridPaddingY: 12 });
      const comps = app.editorState().getAppSettingsComp().children;
      comps.gridPaddingX.dispatchChangeValueAction(0 as any);
      comps.gridPaddingY.dispatchChangeValueAction(0 as any);
      expect(settings()).toMatchObject({ gridPaddingX: 0, gridPaddingY: 0 });
    });

    it.failing("COV-DEF-180 applies the 0 instead of keeping the previous padding", () => {
      expect(settings()).toMatchObject({ gridPaddingX: 0, gridPaddingY: 0 });
    });
  });
});

describe("setCustomShortcutsAction", () => {
  const shortcut = (actionValue: string, selectedAction: string | null, extra: Record<string, unknown> = {}) =>
    executeParams(app.editorState(), { actionValue, selectedCustomShortcutAction: selectedAction, ...extra });
  const stored = () => app.editorState().getAppSettingsComp().children.customShortcuts.toJsonValue() as any[];

  it("validates that a shortcut is given", () => {
    expect(setCustomShortcutsAction.validation!("  ")).toBe("Shortcut is required");
    expect(setCustomShortcutsAction.validation!("Mod+k")).toBeNull();
  });

  it("adds the shortcut with the selected action to the app settings", async () => {
    await setCustomShortcutsAction.execute(shortcut(" Mod+k ", "message"));
    expect(stored()).toEqual([expect.objectContaining({ shortcut: "Mod+k", action: expect.objectContaining({ compType: "message" }) })]);
    expect(messages.success).toHaveBeenCalledWith(expect.stringMatching(/^Custom shortcut added successfully: .*k -> message$/));
  });

  it("can stay quiet", async () => {
    await setCustomShortcutsAction.execute(shortcut("Mod+j", "message", { suppressSuccessNotifications: true }));
    expect(stored()).toHaveLength(1);
    expect(messages.success).not.toHaveBeenCalled();
  });

  it("reports that no action was selected", async () => {
    const params = shortcut("Mod+k", null);
    await setCustomShortcutsAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith("No custom shortcut action selected");
    expect(stored()).toEqual([]);
  });

  it.each([
    ["no settings comp", { getAppSettingsComp: () => undefined }, "App settings component not found"],
    ["no shortcuts comp", { getAppSettingsComp: () => ({ children: {} }) }, "Custom shortcuts component not found"],
  ])("reports %s", async (_label, editorState, expected) => {
    const params = executeParams(editorState, { actionValue: "Mod+k", selectedCustomShortcutAction: "message" });
    await setCustomShortcutsAction.execute(params);
    expect(params.onError).toHaveBeenCalledWith(expected);
  });

  it("reports a generic failure when the shortcut cannot be added", async () => {
    const failureCause = new Error("shortcut failed");
    const comp = app.editorState().getAppSettingsComp().children.customShortcuts;
    const spy = jest.spyOn(comp, "pushAction").mockImplementation(() => {
      throw failureCause;
    });
    registerRestorer(() => spy.mockRestore());
    const params = shortcut("Mod+k", "message");
    await setCustomShortcutsAction.execute(params);
    expect(consoleError).toHaveBeenCalledWith("Error setting custom shortcut:", failureCause);
    expect(params.onError).toHaveBeenCalledWith("Failed to set custom shortcut. Check console for details.");
  });
});
