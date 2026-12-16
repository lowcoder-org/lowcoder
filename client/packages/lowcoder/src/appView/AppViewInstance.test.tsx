import { act, screen, waitFor, within } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { triggerModuleEventAction } from "lowcoder-core";
import { AUTH_LOGIN_URL } from "constants/routesURL";
import { JsPluginQueryMap } from "constants/queryConstants";
import { sdkConfig } from "constants/sdkConfig";
import { getGlobalSettings } from "comps/utils/globalSettings";
import { AppViewInstance, AppViewInstanceOptions } from "appView/AppViewInstance";
import { loadAuthSearchParams } from "pages/userAuth/authUtils";
import { axiosError, failure, rejection, stubApi, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import {
  APP_DSL,
  APP_ID,
  EVENT_NAME,
  INPUT_COMP_VALUE,
  INPUT_DEFAULT,
  INPUT_GIVEN,
  INPUT_NAME,
  MODULE_DSL,
  OUTPUT_NAME,
  METHOD_ARGUMENT,
  METHOD_NAME,
  MODULE_WITH_METHOD_DSL,
  PLUGINS_URL,
  pluginsResponse,
  prepareAppRendering,
  preserveSdkState,
  SDK_BASE_URL,
  SDK_ORG_ID,
  SDK_WEB_URL,
  VIEW_URL,
  viewResponse,
} from "test/appShell/appView.test.helpers";
import { APP_SHELL_TEST_TIMEOUT_MS, appShellFailing, appShellTest, removeAfterTest, stubWindowLocation, stubWindowOpen } from "test/appShell/appShell.test.helpers";

// the app view renders inside the production store; the singleton of the test store keeps sagas away
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

const OPTIONS: AppViewInstanceOptions = { baseUrl: SDK_BASE_URL, webUrl: SDK_WEB_URL };
const AUTH_TEXT = "This resource needs authentication.";
const PLUGIN_ID = "ds-duck";
const PLUGIN_TYPE = "duck";
const PLUGIN_KEY = `${PLUGIN_TYPE}:${PLUGIN_ID}`;
const STATIC_PLUGIN = {
  id: PLUGIN_ID,
  type: PLUGIN_TYPE,
  pluginDefinition: {
    queryConfig: { type: "query", label: "Action", actions: [{ actionName: "ping", label: "Ping", params: [{ type: "textInput", key: "msg", label: "Message" }] }] },
  },
};
beforeEach(() => {
  prepareAppRendering();
  // the instance writes the SDK config, the global settings and the auth search params: all are put back
  preserveSdkState();
});

/** An instance on a fresh node, destroyed after the test; `ready` is awaited inside act so the render is flushed. */
async function startInstance(options: AppViewInstanceOptions = OPTIONS, appId: string = APP_ID) {
  const node = document.createElement("div");
  document.body.appendChild(node);
  removeAfterTest(node);
  const root = createRoot(node);
  const instance = new AppViewInstance(appId, node, root, options);
  registerRestorer(() => {
    act(() => instance.destroy());
  });
  await act(async () => {
    await instance.ready;
  });
  return { instance, node, root };
}

const routedApp = (applicationDSL: unknown, extra: Parameters<typeof viewResponse>[1] = {}, plugins: unknown[] = []) => {
  const http = stubAxios({ get: { [VIEW_URL(APP_ID)]: viewResponse(applicationDSL, extra) } });
  const api = stubApi({ get: { [PLUGINS_URL(APP_ID)]: pluginsResponse(plugins) } });
  return { http, api };
};

describe("AppViewInstance loading the application over HTTP", () => {
  appShellTest("asks the API at the base URL, with credentials, and renders the application", async () => {
    const { http, api } = routedApp(APP_DSL);

    await startInstance();

    expect(await screen.findByDisplayValue(INPUT_COMP_VALUE)).toBeInTheDocument();
    const [request] = http.callsTo("get", VIEW_URL(APP_ID));
    console.log("[AppViewInstance] view request", JSON.stringify({ baseURL: request.config?.baseURL, withCredentials: request.config?.withCredentials }));
    expect(request.config).toMatchObject({ baseURL: SDK_BASE_URL, withCredentials: true });
    expect(api.callsTo("get", PLUGINS_URL(APP_ID))).toHaveLength(1);
  });

  appShellTest("publishes the base and web URLs to the SDK config, and the application to the global settings", async () => {
    routedApp(APP_DSL, { orgCommonSettings: { themeId: "theme-9" } });

    await startInstance();

    expect(sdkConfig).toMatchObject({ baseURL: SDK_BASE_URL, webUrl: SDK_WEB_URL });
    expect(getGlobalSettings()).toMatchObject({
      isViewMode: true,
      applicationId: APP_ID,
      orgCommonSettings: { themeId: "theme-9" },
    });
  });

  appShellTest("uses the cloud defaults for the SDK config and for the request when no URL is given", async () => {
    sdkConfig.baseURL = "kept-base";
    sdkConfig.webUrl = "kept-web";
    const { http } = routedApp(APP_DSL);

    await startInstance({});

    expect(sdkConfig).toMatchObject({ baseURL: "https://api-service.lowcoder.cloud", webUrl: "https://app.lowcoder.cloud" });
    expect(http.callsTo("get", VIEW_URL(APP_ID))[0].config?.baseURL).toBe("https://api-service.lowcoder.cloud");
  });

  appShellTest("does not touch the SDK config for an empty URL", async () => {
    sdkConfig.baseURL = "kept-base";
    sdkConfig.webUrl = "kept-web";
    stubAxios({ get: { [VIEW_URL(APP_ID)]: viewResponse(APP_DSL) } });
    stubApi({ get: { [PLUGINS_URL(APP_ID)]: pluginsResponse() } });

    await startInstance({ baseUrl: "", webUrl: "" });

    expect(sdkConfig).toMatchObject({ baseURL: "kept-base", webUrl: "kept-web" });
  });

  appShellTest("registers the query comps of the static datasource plugins the application uses", async () => {
    registerRestorer(() => delete JsPluginQueryMap[PLUGIN_KEY]);
    routedApp(APP_DSL, {}, [STATIC_PLUGIN]);

    await startInstance();

    expect(typeof JsPluginQueryMap[PLUGIN_KEY]).toBe("function");
  });

  appShellTest("renders an empty application when the answer holds no DSL", async () => {
    routedApp(undefined);

    const { node } = await startInstance();

    expect(node.querySelector(".lowcoder-app-canvas")).not.toBeNull();
    expect(screen.queryByText(AUTH_TEXT)).toBeNull();
  });

  appShellTest("an answer with no data at all renders an empty application", async () => {
    stubAxios({ get: { [VIEW_URL(APP_ID)]: {} } });
    stubApi({ get: { [PLUGINS_URL(APP_ID)]: {} } });

    const { node } = await startInstance();

    expect(node.querySelector(".lowcoder-app-canvas")).not.toBeNull();
  });

  appShellTest("fails `ready` when the server answers with an error other than 401", async () => {
    stubAxios({ get: { [VIEW_URL(APP_ID)]: failure(axiosError(500)) } });
    const node = document.createElement("div");
    removeAfterTest(node);
    const instance = new AppViewInstance(APP_ID, node, createRoot(node), OPTIONS);
    registerRestorer(() => act(() => instance.destroy()));

    await expect(instance.ready).rejects.toMatchObject({ response: { status: 500 } });
  });

  appShellTest("fails `ready` when the datasource plugin list cannot be read", async () => {
    stubAxios({ get: { [VIEW_URL(APP_ID)]: viewResponse(APP_DSL) } });
    stubApi({ get: { [PLUGINS_URL(APP_ID)]: rejection(new Error("plugins down")) } });
    const node = document.createElement("div");
    removeAfterTest(node);
    const instance = new AppViewInstance(APP_ID, node, createRoot(node), OPTIONS);
    registerRestorer(() => act(() => instance.destroy()));

    await expect(instance.ready).rejects.toThrow("plugins down");
  });
});

describe("AppViewInstance with the application given", () => {
  appShellTest("renders the given DSL without any request", async () => {
    // no route is registered: any request would fail the test in the shared teardown
    stubAxios();
    stubApi();

    await startInstance({ ...OPTIONS, appDsl: APP_DSL, moduleDslMap: {} });

    expect(await screen.findByDisplayValue(INPUT_COMP_VALUE)).toBeInTheDocument();
    expect(getGlobalSettings()).toMatchObject({ isViewMode: true, applicationId: APP_ID });
  });

  appShellTest("bakes the module inputs into a given module DSL without changing the DSL it was given", async () => {
    stubAxios();
    stubApi();
    const given = JSON.parse(JSON.stringify(MODULE_DSL));
    const { instance } = await startInstance({ ...OPTIONS, appDsl: given, moduleDslMap: {}, moduleInputs: { [INPUT_NAME]: INPUT_GIVEN } });
    const outputs = jest.fn();
    instance.on("moduleOutputChange", outputs);

    // the output follows the given input, and the caller's object still holds the default
    await waitFor(() => expect(instance["prevOutputs"]).toEqual({ [OUTPUT_NAME]: INPUT_GIVEN }));
    expect(given).toEqual(MODULE_DSL);
  });

  appShellTest("leaves an input the module inputs do not name at its default", async () => {
    stubAxios();
    stubApi();
    const { instance } = await startInstance({ ...OPTIONS, appDsl: MODULE_DSL, moduleDslMap: {}, moduleInputs: { other: "x" } });

    await waitFor(() => expect(instance["prevOutputs"]).toEqual({ [OUTPUT_NAME]: INPUT_DEFAULT }));
  });

  appShellTest("ignores module inputs for a DSL that is not a module", async () => {
    stubAxios();
    stubApi();
    const { instance } = await startInstance({ ...OPTIONS, appDsl: APP_DSL, moduleDslMap: {}, moduleInputs: { [INPUT_NAME]: INPUT_GIVEN } });

    expect(await screen.findByDisplayValue(INPUT_COMP_VALUE)).toBeInTheDocument();
    expect(instance["prevOutputs"]).toBeNull();
  });
});

describe("AppViewInstance events and methods", () => {
  async function moduleInstance(options: Partial<AppViewInstanceOptions> = {}) {
    stubAxios();
    stubApi();
    const started = await startInstance({ ...OPTIONS, appDsl: MODULE_DSL, moduleDslMap: {}, ...options });
    await waitFor(() => expect(started.instance["comp"]).not.toBeNull());
    return started;
  }

  appShellTest("emits the module outputs as soon as they are known, and again only when they change", async () => {
    stubAxios();
    stubApi();
    const node = document.createElement("div");
    removeAfterTest(node);
    const instance = new AppViewInstance(APP_ID, node, createRoot(node), { ...OPTIONS, appDsl: MODULE_DSL, moduleDslMap: {} });
    registerRestorer(() => act(() => instance.destroy()));
    // subscribed before the first render: the initial outputs are an event too
    const handler = jest.fn();
    instance.on("moduleOutputChange", handler);
    await act(async () => {
      await instance.ready;
    });
    await waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    expect(handler).toHaveBeenLastCalledWith({ [OUTPUT_NAME]: INPUT_DEFAULT });

    await act(async () => {
      instance.setModuleInputs({ [INPUT_NAME]: INPUT_GIVEN });
    });
    await waitFor(() => expect(handler).toHaveBeenCalledTimes(2));
    expect(handler).toHaveBeenLastCalledWith({ [OUTPUT_NAME]: INPUT_GIVEN });

    // the same inputs again change nothing, so there is no third event
    await act(async () => {
      instance.setModuleInputs({ [INPUT_NAME]: INPUT_GIVEN });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(handler.mock.calls.map(([outputs]) => outputs)).toEqual([{ [OUTPUT_NAME]: INPUT_DEFAULT }, { [OUTPUT_NAME]: INPUT_GIVEN }]);
  });

  appShellTest("emits the module event a trigger action names", async () => {
    const { instance } = await moduleInstance();
    const handler = jest.fn();
    instance.on("moduleEventTriggered", handler);

    act(() => {
      instance["comp"]!.dispatch(triggerModuleEventAction(EVENT_NAME));
    });

    expect(handler).toHaveBeenCalledWith(EVENT_NAME);
  });

  appShellTest("replaces the handler of an event, and the returned function removes only its own handler", async () => {
    const { instance } = await moduleInstance();
    const first = jest.fn();
    const second = jest.fn();
    const offFirst = instance.on("moduleEventTriggered", first);
    const offSecond = instance.on("moduleEventTriggered", second);
    const trigger = () =>
      act(() => {
        instance["comp"]!.dispatch(triggerModuleEventAction(EVENT_NAME));
      });

    trigger();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    offFirst(); // the handler of that call was replaced: removing it does nothing
    trigger();
    expect(second).toHaveBeenCalledTimes(2);

    offSecond();
    trigger();
    expect(second).toHaveBeenCalledTimes(2);
  });

  appShellTest("on() without a handler registers nothing and returns a harmless function", async () => {
    const { instance } = await moduleInstance();

    const off = instance.on("moduleEventTriggered", undefined);

    expect(() => off()).not.toThrow();
    expect(instance["events"].size).toBe(0);
  });

  appShellTest("does nothing when an event has no handler", async () => {
    const { instance } = await moduleInstance();

    expect(() =>
      act(() => {
        instance["comp"]!.dispatch(triggerModuleEventAction(EVENT_NAME));
      })
    ).not.toThrow();
  });

  appShellTest("invokeMethod does nothing before a comp exists", async () => {
    stubAxios();
    stubApi();
    const node = document.createElement("div");
    removeAfterTest(node);
    const pending = new AppViewInstance(APP_ID, node, createRoot(node), { ...OPTIONS, appDsl: APP_DSL, moduleDslMap: {} });
    registerRestorer(() => act(() => pending.destroy()));

    // no render has finished: there is no comp, so the call is a no-op
    expect(pending.invokeMethod("anything", [])).toBeUndefined();
    await act(async () => {
      await pending.ready;
    });
  });

  appShellTest("invokeMethod runs a method of the module by name with the given arguments", async () => {
    const { instance } = await moduleInstance({ appDsl: MODULE_WITH_METHOD_DSL });
    expect(await screen.findByDisplayValue(INPUT_COMP_VALUE)).toBeInTheDocument();

    act(() => {
      instance.invokeMethod(METHOD_NAME, [METHOD_ARGUMENT]);
    });

    expect(await screen.findByDisplayValue(METHOD_ARGUMENT)).toBeInTheDocument();
    expect(screen.queryByDisplayValue(INPUT_COMP_VALUE)).toBeNull();
  });

  appShellTest("invokeMethod does nothing for an application that is not a module", async () => {
    stubAxios();
    stubApi();
    const { instance } = await startInstance({ ...OPTIONS, appDsl: APP_DSL, moduleDslMap: {} });
    await screen.findByDisplayValue(INPUT_COMP_VALUE);
    await waitFor(() => expect(instance["comp"]).not.toBeNull());

    expect(instance.invokeMethod("setValue", ["x"])).toBeUndefined();
    expect(screen.getByDisplayValue(INPUT_COMP_VALUE)).toBeInTheDocument();
  });
});

describe("AppViewInstance destroy", () => {
  appShellTest("unmounts the view, drops the handlers and ignores later calls", async () => {
    stubAxios();
    stubApi();
    const { instance, node } = await startInstance({ ...OPTIONS, appDsl: APP_DSL, moduleDslMap: {} });
    await screen.findByDisplayValue(INPUT_COMP_VALUE);
    instance.on("moduleOutputChange", jest.fn());

    act(() => instance.destroy());

    expect(node.querySelector("input")).toBeNull();
    expect(instance["events"].size).toBe(0);
    expect(instance["comp"]).toBeNull();
    // a second destroy, and a late input change, are ignored
    expect(() => act(() => instance.destroy())).not.toThrow();
    act(() => instance.setModuleInputs({ x: 1 }));
    expect(node.querySelector("input")).toBeNull();
  });

  appShellTest("destroyed before its data arrived, it never renders", async () => {
    stubAxios();
    stubApi();
    const node = document.createElement("div");
    removeAfterTest(node);
    const root = createRoot(node);
    const render = jest.spyOn(root, "render");
    registerRestorer(() => render.mockRestore());
    const instance = new AppViewInstance(APP_ID, node, root, { ...OPTIONS, appDsl: APP_DSL, moduleDslMap: {} });
    act(() => instance.destroy());

    await instance.ready;

    expect(render).not.toHaveBeenCalled();
    expect(node.childElementCount).toBe(0);
  });
});

// The next block is order dependent on purpose: `isAuthButtonClicked` is a module-level flag of AppViewInstance that the
// first click on "Login" sets for good, and the module cannot be reloaded without loading React twice.
describe("AppViewInstance for a resource that needs authentication", () => {
  const unauthorized = () => {
    const http = stubAxios({ get: { [VIEW_URL(APP_ID)]: failure(axiosError(401)) } });
    // no datasource route: the plugin list is not requested for an unauthorized user (the teardown fails otherwise)
    const api = stubApi();
    return { http, api };
  };

  appShellTest("shows the authentication message and a Login button, and remembers where to return to", async () => {
    const { api } = unauthorized();
    stubWindowLocation({ href: "https://host.example/page?x=1" });

    await startInstance();

    expect(await screen.findByText(AUTH_TEXT)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Login" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    expect(loadAuthSearchParams()).toEqual({
      redirectUrl: encodeURIComponent("https://host.example/page?x=1"),
      loginType: null,
    });
    expect(api.calls()).toEqual([]);
  });

  appShellTest("renders the same message for an instance with a workspace id", async () => {
    unauthorized();

    await startInstance({ ...OPTIONS, orgId: SDK_ORG_ID });

    expect(await screen.findByText(AUTH_TEXT)).toBeInTheDocument();
  });

  appShellTest("opens the workspace login page in a new tab, then offers Refresh, which reloads the page", async () => {
    unauthorized();
    const user = setupUser();
    const open = stubWindowOpen();
    const reload = jest.fn();
    stubWindowLocation({ reload });
    await startInstance({ ...OPTIONS, orgId: SDK_ORG_ID });

    await user.click(await screen.findByRole("button", { name: "Login" }));

    expect(open).toHaveBeenCalledWith(`${SDK_WEB_URL}/org/${SDK_ORG_ID}/auth/login`, "_blank");
    const refresh = await screen.findByRole("button", { name: "Refresh" });
    expect(screen.queryByRole("button", { name: "Login" })).toBeNull();

    await user.click(refresh);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  describe("another view on the same page after one has used its Login button", () => {
    let secondNode: HTMLElement;

    beforeEach(async () => {
      unauthorized();
      stubWindowOpen();
      // the first view: its Login click sets the flag every view of the page reads (set for the rest of the file; a test of
      // this file that ran earlier may have set it already, which is why the click is optional)
      await startInstance();
      const login = screen.queryByRole("button", { name: "Login" });
      if (login) {
        await setupUser().click(login);
      }
      await screen.findByRole("button", { name: "Refresh" });
      // the second view, started after that click
      ({ node: secondNode } = await startInstance());
      await within(secondNode).findByText(AUTH_TEXT);
    });

    // fix-agnostic: both views report that they need authentication
    test("both views need authentication, each with one button", () => {
      expect(screen.getAllByText(AUTH_TEXT)).toHaveLength(2);
      expect(screen.getAllByRole("button")).toHaveLength(2);
      expect(within(secondNode).getAllByRole("button")).toHaveLength(1);
      expect(AUTH_LOGIN_URL).toBe("/user/auth/login");
    });

    // COV-DEF-727: the Login/Refresh choice is shared by every view of the page (plans/coverage-defects.md)
    appShellFailing("COV-DEF-727 a new view that has not opened the login page yet offers Login", () => {
      expect(within(secondNode).getByRole("button", { name: "Login" })).toBeInTheDocument();
    });
  });
});
