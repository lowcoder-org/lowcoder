import * as apiConstants from "constants/apiConstants";
import { AppTypeEnum, AppUILayoutType } from "constants/applicationConstants";
import { AuthRoutes, ServerAuthTypeInfo, isRouteLink } from "constants/authConstants";
import { ModuleLayoutCompName, inputFieldComps } from "constants/compConstants";
import { compPluginsList } from "constants/compPluginConstants";
import { databasePlugins, apiPlugins, apiPluginsForQueryLibrary, OUTBOUND_HEADERS_UNSUPPORTED, QUICK_REST_API_ID } from "constants/datasourceConstants";
import { CanvasContainerID, CodeEditorTooltipContainerID, PreviewContainerID } from "constants/domLocators";
import { featureSwitch } from "constants/featureSwitch";
import { IconDictionary, resetIconDictionary } from "constants/iconConstants";
import { Layers } from "constants/Layers";
import { libNames } from "constants/libConstants";
import { createMessage, ERROR_0, ERROR_401, ERROR_403, ERROR_500, SERVER_API_TIMEOUT_ERROR, WindowMessageTypes } from "constants/messages";
import { ASSETS_BASE_URL, NPM_PLUGIN_ASSETS_BASE_URL, NPM_REGISTRY_URL } from "constants/npmPlugins";
import { ADMIN_ROLE, GroupRoleInfo, MEMBER_ROLE, OrgRoleInfo, SUPER_ADMIN_ROLE, TacoRoles } from "constants/orgConstants";
import { CLEAR_ACTION_QUEUE_TIMEOUT, ENABLE_ACTION_PRIORITY, INPUT_DEFAULT_ONCHANGE_DEBOUNCE, ROOT_VIEW_UPDATE_DEBOUNCE } from "constants/perf";
import { PUBLIC_APP_ID, PUBLIC_APP_ORG_ID, publicAppResponse } from "constants/publicApp";
import { QUERY_EXECUTION_ERROR, QUERY_EXECUTION_OK, JsPluginQueryMap, QueryMap, manualTriggerResource, registryDataSourcePlugin } from "constants/queryConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { sdkConfig } from "constants/sdkConfig";
import { CNMainContent, CNRootContainer, CNSidebar, CNSidebarItem, CNSidebarSection, CNSiteHeader } from "constants/styleSelectors";
import * as style from "constants/style";
import { InitSubscriptionProducts, SubscriptionProductsEnum } from "constants/subscriptionConstants";
import { defaultTheme } from "constants/themeConstants";
import { screen, waitFor } from "@testing-library/react";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { trans } from "i18n";

const PLUGIN_NAME = "duck";
const PLUGIN_DATASOURCE_ID = "ds-duck";
const PLUGIN_KEY = `${PLUGIN_NAME}:${PLUGIN_DATASOURCE_ID}`;
const STATIC_QUERY_CONFIG = {
  type: "query",
  label: "Action",
  actions: [{ actionName: "ping", label: "Ping", params: [{ type: "textInput", key: "msg", label: "Message" }] }],
};

describe("registryDataSourcePlugin", () => {
  const registerPlugin = (meta: unknown) => {
    registerRestorer(() => delete JsPluginQueryMap[PLUGIN_KEY]);
    registryDataSourcePlugin(PLUGIN_NAME, PLUGIN_DATASOURCE_ID, meta as never);
  };

  test("a plugin with a static query config registers a query comp under name:id", () => {
    expect(JsPluginQueryMap[PLUGIN_KEY]).toBeUndefined();
    registerPlugin({ queryConfig: STATIC_QUERY_CONFIG });
    expect(typeof JsPluginQueryMap[PLUGIN_KEY]).toBe("function");
  });

  test.each([
    ["a plugin whose client can carry headers offers the headers field", undefined, true],
    ["a plugin whose client cannot carry headers offers none", OUTBOUND_HEADERS_UNSUPPORTED, false],
  ])("%s", async (_name, outboundHeaders, offered) => {
    registerPlugin({ queryConfig: STATIC_QUERY_CONFIG, outboundHeaders });
    const { view } = await renderPropertyView(JsPluginQueryMap[PLUGIN_KEY] as any, {});

    await waitFor(() => expect(view.container.textContent).toContain("Ping"));
    expect(screen.queryByText("Headers") !== null).toBe(offered);
  }, 20000);

  test("a plugin with a dynamic query config registers nothing", () => {
    registerPlugin({ queryConfig: { type: "dynamic" } });
    expect(JsPluginQueryMap[PLUGIN_KEY]).toBeUndefined();
  });

  test("a plugin without a query config registers nothing", () => {
    registerPlugin({});
    expect(JsPluginQueryMap[PLUGIN_KEY]).toBeUndefined();
  });

  test("a missing plugin definition registers nothing and does not throw", () => {
    registerPlugin(undefined);
    expect(JsPluginQueryMap[PLUGIN_KEY]).toBeUndefined();
  });
});

describe("query constants", () => {
  test("every built in datasource type has a query comp, and js and smtp are run by hand", () => {
    expect(Object.keys(QueryMap)).toEqual(
      expect.arrayContaining(["js", "mysql", "restApi", "postgres", "mongodb", "redis", "graphql", "view", "libraryQuery"])
    );
    Object.values(QueryMap).forEach((comp) => expect(typeof comp).toBe("function"));
    expect(manualTriggerResource).toEqual(["js", "smtp"]);
    expect([QUERY_EXECUTION_OK, QUERY_EXECUTION_ERROR]).toEqual(["OK", "QUERY_EXECUTION_ERROR"]);
  });

  test("datasource plugin lists", () => {
    expect(databasePlugins).toContain("mysql");
    expect(databasePlugins).not.toContain("restApi");
    expect(apiPlugins).toEqual(apiPluginsForQueryLibrary);
    expect(QUICK_REST_API_ID).toBe("#QUICK_REST_API");
  });
});

describe("auth constants", () => {
  test("only the OAuth2 server types are marked as such, and FORM has the email logo only", () => {
    expect(ServerAuthTypeInfo.GOOGLE?.isOAuth2).toBe(true);
    expect(ServerAuthTypeInfo.GENERIC?.isOAuth2).toBe(true);
    expect(ServerAuthTypeInfo.FORM?.isOAuth2).toBeUndefined();
    expect(ServerAuthTypeInfo.FORM?.logo).toBeDefined();
    expect(isRouteLink("GOOGLE")).toBe(false);
  });

  test("every auth route path is unique and starts with a slash", () => {
    const paths = AuthRoutes.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
    paths.forEach((p) => expect(p.startsWith("/")).toBe(true));
    AuthRoutes.forEach((r) => expect(r.component).toBeDefined());
  });
});

describe("api constants", () => {
  test("status codes, timeouts and upload URLs", () => {
    expect(apiConstants.API_STATUS_CODES.REQUEST_NOT_AUTHORISED).toBe(401);
    expect(apiConstants.API_STATUS_CODES.SERVER_FORBIDDEN).toBe(403);
    expect(apiConstants.REQUEST_TIMEOUT_MS).toBe(20000);
    expect(apiConstants.ASSETS_URI("a1")).toBe(`${apiConstants.SERVER_HOST}/api/v1/assets/a1`);
    expect(apiConstants.ORG_ICON_UPLOAD_URL("o1")).toBe(`${apiConstants.SERVER_HOST}/api/v1/organizations/o1/logo`);
    expect(apiConstants.USER_HEAD_UPLOAD_URL).toBe(`${apiConstants.SERVER_HOST}/api/v1/users/photo`);
    expect(apiConstants.SHARE_TITLE).toBe(trans("share.title"));
    expect(apiConstants.API_REQUEST_HEADERS).toEqual({ "Content-Type": "application/json" });
  });

  test("npm plugin URLs hang off the API host", () => {
    expect(NPM_REGISTRY_URL).toBe(`${apiConstants.SERVER_HOST}/api/npm/registry`);
    expect(NPM_PLUGIN_ASSETS_BASE_URL).toBe(`${apiConstants.SERVER_HOST}/api/npm/package`);
    expect(ASSETS_BASE_URL).toBe("api/npm/package");
  });
});

describe("messages", () => {
  test("network messages are translated and createMessage applies its formatter", () => {
    expect(ERROR_500()).toBe(trans("networkMessage.500"));
    expect(ERROR_0()).toBe(trans("networkMessage.0"));
    expect(ERROR_401()).toBe(trans("networkMessage.401"));
    expect(ERROR_403()).toBe(trans("networkMessage.403"));
    expect(SERVER_API_TIMEOUT_ERROR()).toBe(trans("networkMessage.timeout"));
    expect(createMessage((a: string, b: string) => `${a}-${b}`, "x", "y")).toBe("x-y");
    expect(WindowMessageTypes.THIRD_PARTY_BIND).toBe("THIRD_PARTY_BIND");
  });
});

describe("organization roles", () => {
  test("every role has a name and a description, and the taco roles are admin and member", () => {
    expect([...TacoRoles]).toEqual([ADMIN_ROLE, MEMBER_ROLE]);
    [GroupRoleInfo, OrgRoleInfo].forEach((info) => {
      [SUPER_ADMIN_ROLE, ADMIN_ROLE, MEMBER_ROLE].forEach((role) => {
        expect(info[role as keyof typeof info].name).not.toBe("");
        expect(info[role as keyof typeof info].desc).not.toBe("");
      });
    });
  });
});

describe("static value tables", () => {
  test("Layers: the tutorials sit above every other layer and overlays above the canvas selection", () => {
    const max = Math.max(...Object.values(Layers));
    expect(Layers.tutorials).toBe(max);
    expect(Layers.modal).toBeGreaterThan(Layers.compSelected);
    expect(Layers.rightPanel).toBeGreaterThan(Layers.bottomPanel);
  });

  test("perf constants", () => {
    expect(ENABLE_ACTION_PRIORITY).toBe(true);
    expect(CLEAR_ACTION_QUEUE_TIMEOUT).toBeGreaterThan(ROOT_VIEW_UPDATE_DEBOUNCE);
    expect(INPUT_DEFAULT_ONCHANGE_DEBOUNCE).toBeGreaterThan(0);
  });

  test("redux action types are non-empty and no two keys share one type string, which would trigger both sagas", () => {
    const values = Object.values(ReduxActionTypes);
    values.forEach((value) => expect(value).not.toBe(""));
    expect(new Set(values).size).toBe(values.length);
  });

  test("dom locators and style selectors are distinct ids", () => {
    const ids = [CanvasContainerID, CodeEditorTooltipContainerID, PreviewContainerID];
    expect(new Set(ids).size).toBe(ids.length);
    const selectors = [CNSiteHeader, CNSidebar, CNSidebarItem, CNSidebarSection, CNMainContent, CNRootContainer];
    expect(new Set(selectors).size).toBe(selectors.length);
  });

  test("the icon dictionary is emptied by resetIconDictionary", () => {
    const before = { ...IconDictionary };
    registerRestorer(() => {
      Object.assign(jest.requireActual("constants/iconConstants").IconDictionary, before);
    });
    IconDictionary.probe = "x";
    expect(IconDictionary.probe).toBe("x");
    resetIconDictionary();
    // the export is a live binding to the new object
    const { IconDictionary: after } = jest.requireActual("constants/iconConstants");
    expect(after).toEqual({});
  });

  test("component, library and plugin name lists", () => {
    expect(ModuleLayoutCompName).toBe("@module_layout_comp");
    expect(inputFieldComps).toContain("input");
    expect(libNames.has("uuid")).toBe(true);
    expect(compPluginsList.every((n) => n.startsWith("lowcoder-comp-"))).toBe(true);
  });

  test("feature switches and the SDK config", () => {
    expect(featureSwitch.ModuleEnabled).toBe(true);
    expect(sdkConfig).toEqual(expect.objectContaining({ baseURL: expect.any(String), webUrl: expect.any(String) }));
  });

  test("application layouts and the public app answer", () => {
    expect(AppUILayoutType[AppTypeEnum.Application]).toBe("normal");
    expect(AppUILayoutType[AppTypeEnum.Module]).toBe("module");
    expect(PUBLIC_APP_ID).toBe("public_app");
    expect(PUBLIC_APP_ORG_ID).not.toBe("");
    expect(publicAppResponse.data.data.applicationDSL.ui.compType).toBe("normal");
  });

  test("subscription products", () => {
    expect(InitSubscriptionProducts.every((p) => p.activeSubscription === false)).toBe(true);
    expect(InitSubscriptionProducts[0].product).toBe(SubscriptionProductsEnum.SUPPORT);
  });

  test("style colors and the default theme", () => {
    expect(style.PrimaryColor).toMatch(/^#[0-9a-f]{6}$/i);
    expect(style.BottomShadow).toContain("rgba");
    expect(defaultTheme.primary).toMatch(/^#[0-9a-f]{6}$/i);
    expect(defaultTheme.components?.input).toBeDefined();
    expect(defaultTheme.components?.password).toBe(defaultTheme.components?.input);
  });
});
