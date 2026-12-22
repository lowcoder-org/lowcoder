import { act, waitFor } from "@testing-library/react";
import { bootstrap } from "app";
import { reduxStore } from "redux/store/store";
import SubscriptionApi from "api/subscriptionApi";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { UI_LANGUAGE_KEY } from "util/uiLanguageStorage";
import { axiosError, failure, stubAxios } from "test/httpBoundary.test.helpers";
import { loadTestComps } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import {
  HOME_APP_ID,
  navigateTo,
  ORG_ID,
  prepareRootElement,
  setBuildGlobal,
  shownPage,
  signIn,
  memberUser,
} from "test/appShell/app.test.helpers";
import { appShellFailing, appShellTest, restoreSessionStorage, stubWindowLocation } from "test/appShell/appShell.test.helpers";

// the app uses the production store: the singleton of the test store keeps the sagas away, and the test plays their part
jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());
// the lazily loaded pages belong to other phases: stubs name the page a route chose
jest.mock("pages/userAuth", () => require("test/appShell/app.test.helpers").pageStub("userAuth"));
jest.mock("pages/common/inviteLanding", () => require("test/appShell/app.test.helpers").pageStub("inviteLanding"));
jest.mock("pages/ComponentDoc", () => require("test/appShell/app.test.helpers").pageStub("componentDoc"));
jest.mock("pages/ComponentPlayground", () => require("test/appShell/app.test.helpers").pageStub("componentPlayground"));
jest.mock("pages/editor/AppEditor", () => require("test/appShell/app.test.helpers").pageStub("appEditor"));
jest.mock("pages/editor/AppEditorPublic", () => require("test/appShell/app.test.helpers").pageStub("publicAppEditor"));
jest.mock("pages/ApplicationV2/AppFromTemplate", () => require("test/appShell/app.test.helpers").pageStub("appFromTemplate"));
jest.mock("pages/ApplicationV2", () => require("test/appShell/app.test.helpers").pageStub("applicationHome"));
jest.mock("./debug", () => require("test/appShell/app.test.helpers").pageStub("debug"));
jest.mock("./debugNew", () => require("test/appShell/app.test.helpers").pageStub("debugNew"));

const NPM_COMPS_URL = "/none/lowcoder-comps";

let dispatched: Array<{ type: string; payload?: any }> = [];

beforeEach(() => {
  loadTestComps();
  stubMatchMedia(false);
  restoreLocalStorageItem(UI_LANGUAGE_KEY);
  restoreSessionStorage();
  // every signed-in user makes the app read the package list of the component library
  stubAxios({ get: { [NPM_COMPS_URL]: {} } });
  // the pages under the subscription provider read the product list through the secure flow request
  const secureRequest = jest.spyOn(SubscriptionApi, "secureRequest").mockResolvedValue({ data: { data: [] } } as never);
  registerRestorer(() => secureRequest.mockRestore());
  dispatched = [];
  const original = reduxStore.dispatch.bind(reduxStore);
  const spy = jest.spyOn(reduxStore, "dispatch").mockImplementation(((action: any) => {
    dispatched.push(action);
    return original(action);
  }) as any);
  registerRestorer(() => spy.mockRestore());
  prepareRootElement();
});

const typesOf = () => dispatched.map((a) => a.type);
const start = () => act(() => bootstrap());

const pageIs = async (name: string, path: string) =>
  waitFor(() => expect(shownPage()).toEqual({ name, path }), { timeout: 5000 });

describe("bootstrap", () => {
  appShellTest("mounts into #root and asks for the user and the server settings", async () => {
    navigateTo("/apps");
    start();

    expect(typesOf()).toEqual(expect.arrayContaining([ReduxActionTypes.FETCH_USER_INIT, ReduxActionTypes.FETCH_SERVER_SETTINGS]));
    expect(document.querySelector("#root")!.childElementCount).toBeGreaterThan(0);
    // no page until the user is known
    expect(shownPage()).toBeUndefined();
  });

  appShellTest("keeps showing the loading skeleton while the current user of a signed-in user has no home data", async () => {
    // a route outside the subscription provider, which would read the product list over the secure flow
    navigateTo("/user/auth/login");
    start();

    signIn(reduxStore, { homeData: false });

    await act(async () => undefined);
    expect(shownPage()).toBeUndefined();

    // the home data arrives: the page of the route replaces the skeleton
    act(() => {
      reduxStore.dispatch({
        type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS,
        payload: { organization: { id: ORG_ID, name: "Org", commonSettings: {} } },
      });
    });
    await pageIs("userAuth", "/user/auth/login");
  });
});

describe("routes of an anonymous visitor", () => {
  const ROUTES: Array<[string, string, string]> = [
    ["the login page", "/user/auth/login", "userAuth"],
    ["the admin login page", "/admin/login", "userAuth"],
    ["the login page of a workspace", `/org/${ORG_ID}/auth/login`, "userAuth"],
    ["the register page of a workspace", `/org/${ORG_ID}/auth/register`, "userAuth"],
    ["the forgot password page of a workspace", `/org/${ORG_ID}/auth/forgot-password`, "userAuth"],
    ["the reset password page of a workspace", `/org/${ORG_ID}/auth/lost-password`, "userAuth"],
    ["an invitation", "/invite/inv-1", "inviteLanding"],
    ["a component documentation page", "/components/button", "componentDoc"],
    ["the component playground", "/playground/button/dsl-1", "componentPlayground"],
    ["an application of the editor, view mode", `/apps/${HOME_APP_ID}/view`, "appEditor"],
    ["an application page of the editor", `/apps/${HOME_APP_ID}/view/page-2`, "appEditor"],
    ["the public application editor", "/editor/public", "publicAppEditor"],
    ["the template import", "/apps/template-import/tpl-1", "appFromTemplate"],
    ["the application list", "/apps", "applicationHome"],
    ["the user profile", "/user/profile", "applicationHome"],
    ["the settings", "/setting", "applicationHome"],
    ["the marketplace", "/marketplace", "applicationHome"],
  ];

  test.each(ROUTES)("%s: %s", async (_description, path, page) => {
    navigateTo(path);
    start();
    signIn(reduxStore, { anonymous: true });

    await pageIs(page, path);
  }, 20000);

  appShellTest("sends the root address to the application list", async () => {
    navigateTo("/");
    start();
    signIn(reduxStore, { anonymous: true });

    await pageIs("applicationHome", "/apps");
  });

  appShellTest("sends the components address to the first component", async () => {
    navigateTo("/components");
    start();
    signIn(reduxStore, { anonymous: true });

    await pageIs("componentDoc", "/components/input");
  });

  appShellTest("shows no page for an unknown address", async () => {
    navigateTo("/no/such/page");
    start();
    signIn(reduxStore, { anonymous: true });

    await act(async () => undefined);
    expect(shownPage()).toBeUndefined();
  });

  appShellTest("the debug routes exist only in a development build", async () => {
    navigateTo("/debug_comp");
    start();
    signIn(reduxStore, { anonymous: true });
    await act(async () => undefined);

    expect(shownPage()).toBeUndefined();
  });
});

describe("debug routes of a development build", () => {
  beforeEach(() => setBuildGlobal("REACT_APP_ENV", "development"));

  test.each([
    ["/debug_comp", "debug"],
    ["/debug_comp/button", "debug"],
    ["/debug_editor", "appEditor"],
    ["/debug_new", "debugNew"],
  ])("%s shows the %s page", async (path, page) => {
    navigateTo(path);
    start();
    signIn(reduxStore, { anonymous: true });

    await pageIs(page, path);
  }, 20000);
});

describe("the root address for a signed-in user", () => {
  appShellTest("goes to the default homepage application of a member", async () => {
    navigateTo("/");
    start();
    signIn(reduxStore, { orgDev: false, homeSettings: { defaultHomePage: HOME_APP_ID } });

    await pageIs("appEditor", `/apps/${HOME_APP_ID}/view`);
  });

  appShellTest("goes to the organisation home of a developer, even with a default homepage", async () => {
    navigateTo("/");
    start();
    signIn(reduxStore, { orgDev: true, homeSettings: { defaultHomePage: HOME_APP_ID } });

    await pageIs("applicationHome", "/org/home");
  });

  appShellTest("goes to the application list when the workspace has no default homepage", async () => {
    navigateTo("/");
    start();
    signIn(reduxStore, { orgDev: false, homeSettings: {} });

    await pageIs("applicationHome", "/apps");
  });

  appShellTest("keeps a restricted member on the homepage when the workspace restricts non developers", async () => {
    navigateTo("/setting");
    start();
    signIn(reduxStore, { orgDev: false, homeSettings: { defaultHomePage: HOME_APP_ID, restrictNonDevelopersToHomePage: true } });

    await pageIs("appEditor", `/apps/${HOME_APP_ID}/view`);
  });

  appShellTest("does not restrict a developer", async () => {
    navigateTo("/setting");
    start();
    signIn(reduxStore, { orgDev: true, homeSettings: { defaultHomePage: HOME_APP_ID, restrictNonDevelopersToHomePage: true } });

    await pageIs("applicationHome", "/setting");
  });
});

describe("what the app asks for after the user is known", () => {
  appShellTest("fetches the config, the home data and the component versions for a signed-in user, once per workspace", async () => {
    const http = stubAxios({
      get: { [NPM_COMPS_URL]: { versions: { "1.0.0": {} }, "dist-tags": { latest: "1.0.0" } } },
    });
    const count = (type: string) => typesOf().filter((t) => t === type).length;
    navigateTo("/apps");
    start();
    dispatched.length = 0;

    signIn(reduxStore);

    await waitFor(() => expect(typesOf()).toContain(ReduxActionTypes.LOWCODER_COMPS_LOADING));
    expect(typesOf()).toEqual(expect.arrayContaining([ReduxActionTypes.FETCH_SYS_CONFIG_INIT, ReduxActionTypes.FETCH_HOME_DATA]));
    expect(dispatched.find((a) => a.type === ReduxActionTypes.FETCH_SYS_CONFIG_INIT)!.payload).toEqual({ orgId: ORG_ID });
    await waitFor(() => expect(typesOf()).toContain(ReduxActionTypes.PACKAGE_META_READY));
    expect(http.callsTo("get", NPM_COMPS_URL)).toHaveLength(1);
    // the loading flag is switched on, then off again
    const loading = dispatched.filter((a) => a.type === ReduxActionTypes.LOWCODER_COMPS_LOADING).map((a) => a.payload.loading);
    expect(loading).toEqual([true, false]);

    // the same workspace again (the user changed): nothing is fetched again
    act(() => {
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: memberUser({ username: "alice-renamed" }) });
    });
    await act(async () => undefined);
    expect(count(ReduxActionTypes.FETCH_SYS_CONFIG_INIT)).toBe(1);
    expect(count(ReduxActionTypes.FETCH_HOME_DATA)).toBe(1);
    expect(http.callsTo("get", NPM_COMPS_URL)).toHaveLength(1);

    // another workspace: everything is fetched for it
    const OTHER_ORG = "org-2";
    act(() => {
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: memberUser({ currentOrgId: OTHER_ORG }) });
    });
    await waitFor(() => expect(count(ReduxActionTypes.FETCH_SYS_CONFIG_INIT)).toBe(2));
    expect(dispatched.filter((a) => a.type === ReduxActionTypes.FETCH_SYS_CONFIG_INIT).map((a) => a.payload)).toEqual([
      { orgId: ORG_ID },
      { orgId: OTHER_ORG },
    ]);
    expect(count(ReduxActionTypes.FETCH_HOME_DATA)).toBe(2);
    await waitFor(() => expect(http.callsTo("get", NPM_COMPS_URL)).toHaveLength(2));
  });

  appShellTest("does not fetch the home data or the component versions for an anonymous visitor", async () => {
    stubAxios();
    navigateTo("/apps");
    start();
    dispatched.length = 0;

    // an anonymous user that belongs to a workspace
    act(() => {
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: memberUser({ isAnonymous: true }) });
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS, payload: { id: "", name: "" } });
    });

    await waitFor(() => expect(typesOf()).toContain(ReduxActionTypes.FETCH_SYS_CONFIG_INIT));
    expect(typesOf()).not.toContain(ReduxActionTypes.FETCH_HOME_DATA);
    expect(typesOf()).not.toContain(ReduxActionTypes.LOWCODER_COMPS_LOADING);
  });

  appShellTest("ends the loading state when the component versions cannot be read", async () => {
    const http = stubAxios({ get: { [NPM_COMPS_URL]: failure(axiosError(500)) } });
    navigateTo("/apps");
    start();
    dispatched.length = 0;

    signIn(reduxStore);

    await waitFor(() => {
      const loading = dispatched.filter((a) => a.type === ReduxActionTypes.LOWCODER_COMPS_LOADING).map((a) => a.payload.loading);
      expect(loading).toEqual([true, false]);
    });
    expect(http.callsTo("get", NPM_COMPS_URL)).toHaveLength(1);
    expect(typesOf()).not.toContain(ReduxActionTypes.PACKAGE_META_READY);
  });

  appShellTest("does not mark the packages ready for an answer without versions", async () => {
    const http = stubAxios({ get: { [NPM_COMPS_URL]: {} } });
    navigateTo("/apps");
    start();
    dispatched.length = 0;

    signIn(reduxStore);

    await waitFor(() => {
      const loading = dispatched.filter((a) => a.type === ReduxActionTypes.LOWCODER_COMPS_LOADING).map((a) => a.payload.loading);
      expect(loading).toEqual([true, false]);
    });
    expect(http.callsTo("get", NPM_COMPS_URL)).toHaveLength(1);
    expect(typesOf()).not.toContain(ReduxActionTypes.PACKAGE_META_READY);
  });

  appShellTest("asks for the deployment id once the user belongs to a workspace, and for the subscriptions when it is known", async () => {
    stubAxios({ get: { [NPM_COMPS_URL]: {} } });
    navigateTo("/apps");
    start();
    dispatched.length = 0;
    signIn(reduxStore);
    await waitFor(() => expect(typesOf()).toContain(ReduxActionTypes.FETCH_DEPLOYMENT_ID_INIT));
    expect(typesOf()).not.toContain(ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT);

    act(() => {
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_DEPLOYMENT_ID_SUCCESS, payload: "deployment-1" });
    });

    await waitFor(() => expect(typesOf()).toContain(ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT));
    const before = typesOf().filter((t) => t === ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT).length;
    // the subscriptions are fetched again whenever the window gets the focus back
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(typesOf().filter((t) => t === ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT).length).toBe(before + 1);
  });

  appShellTest("does not ask for subscriptions for an anonymous visitor of a workspace", async () => {
    navigateTo("/apps");
    start();
    // an anonymous user that belongs to a workspace, with a known deployment: only the anonymous check holds the request back
    act(() => {
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: memberUser({ isAnonymous: true }) });
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS, payload: { id: "", name: "" } });
    });
    await waitFor(() => expect(typesOf()).toContain(ReduxActionTypes.FETCH_DEPLOYMENT_ID_INIT));
    act(() => {
      reduxStore.dispatch({ type: ReduxActionTypes.FETCH_DEPLOYMENT_ID_SUCCESS, payload: "deployment-1" });
    });

    await act(async () => undefined);
    expect(typesOf()).not.toContain(ReduxActionTypes.FETCH_SUBSCRIPTIONS_INIT);
  });
});

describe("page head and language", () => {
  const headContent = (selector: string) => document.head.querySelector(selector)?.getAttribute("content");

  appShellTest("sets the product title and description, and remembers the language of the user", async () => {
    navigateTo("/apps");
    start();

    signIn(reduxStore, { anonymous: true, uiLanguage: "de" });

    await waitFor(() => expect(headContent('meta[property="og:title"]')).toBe("Lowcoder"));
    expect(document.title).toBe("Lowcoder");
    expect(headContent('meta[name="description"]')).toMatch(/\S/);
    expect(localStorage.getItem(UI_LANGUAGE_KEY)).toBe("de");
  });

  appShellTest("uses the branding of the workspace for the title and the font", async () => {
    navigateTo("/apps");
    start();
    signIn(reduxStore, { anonymous: true });

    act(() => {
      reduxStore.dispatch({
        type: ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING,
        payload: { config_set: { standardTitle: "Acme Studio", standardDescription: "Acme desc", font: "Roboto+Mono" } },
      });
    });

    await waitFor(() => expect(document.title).toBe("Acme Studio"));
    expect(headContent('meta[name="description"]')).toBe("Acme desc");
    expect(headContent('meta[name="application-name"]')).toBe("Acme Studio");
    expect(document.head.querySelector('link[href="https://fonts.googleapis.com/css2?family=Roboto+Mono&display=swap"]')).not.toBeNull();
    // the default font is only loaded when the branding does not name one
    expect(document.head.querySelector('link[href*="family=Ubuntu"]')).toBeNull();
  });

  appShellTest("loads the Ubuntu font on localhost without a branding font", async () => {
    navigateTo("/apps");
    start();

    signIn(reduxStore, { anonymous: true });

    await waitFor(() => expect(document.head.querySelector('link[href*="family=Ubuntu"]')).not.toBeNull());
  });

  appShellTest("loads no web font on another host without a branding font", async () => {
    stubWindowLocation({ hostname: "intranet.example" });
    navigateTo("/apps");
    start();

    signIn(reduxStore, { anonymous: true });

    await waitFor(() => expect(headContent('meta[property="og:title"]')).toBe("Lowcoder"));
    expect(document.head.querySelector('link[href*="fonts.googleapis.com"]')).toBeNull();
  });

  appShellTest("uses the favicon of the system branding", async () => {
    navigateTo("/apps");
    start();
    signIn(reduxStore, { anonymous: true });

    act(() => {
      reduxStore.dispatch({
        type: ReduxActionTypes.FETCH_SYS_CONFIG_SUCCESS,
        payload: { branding: { favicon: "fav-id" }, form: {}, authConfigs: [] },
      });
    });

    await waitFor(() => expect(document.head.querySelector('link[rel="icon"]')?.getAttribute("href")).toContain("fav-id"));
  });

  appShellTest("shows the warning of the system configuration", async () => {
    navigateTo("/apps");
    start();
    signIn(reduxStore, { anonymous: true });

    act(() => {
      reduxStore.dispatch({
        type: ReduxActionTypes.FETCH_SYS_CONFIG_SUCCESS,
        payload: { warning: "Maintenance tonight", form: {}, authConfigs: [] },
      });
    });

    await waitFor(() => expect(document.body.textContent).toContain("Maintenance tonight"));
  });

  appShellTest("adds the iframely tags for the documentation embed on localhost", async () => {
    navigateTo("/apps");
    start();

    signIn(reduxStore, { anonymous: true });

    await waitFor(() => expect(document.head.querySelector('link[rel="iframely"]')).not.toBeNull());
    expect(headContent('meta[property="iframely:title"]')).toBe("Lowcoder");
  });
});

describe("the public cloud", () => {
  const headContent = (selector: string) => document.head.querySelector(selector)?.getAttribute("content");

  beforeEach(async () => {
    stubWindowLocation({ hostname: "app.lowcoder.cloud" });
    sessionStorage.setItem("_just_logged_in_", "1");
    navigateTo("/apps");
    start();
    signIn(reduxStore, { anonymous: true });
    await waitFor(() => expect(document.head.querySelector('meta[property="og:title"]')).not.toBeNull());
  });

  // fix-agnostic: holds before and after the defect below is fixed
  test("forgets the just-logged-in mark and loads the Ubuntu font", () => {
    expect(sessionStorage.getItem("_just_logged_in_")).toBeNull();
    expect(document.head.querySelector('link[href*="family=Ubuntu"]')).not.toBeNull();
  });

  // COV-DEF-729: `isLowCoderDomain || isLocalhost && [...]` renders `true` on the public cloud (plans/coverage-defects.md)
  appShellFailing("COV-DEF-729 adds the iframely tags for the documentation embed on the public cloud", () => {
    expect(document.head.querySelector('link[rel="iframely"]')).not.toBeNull();
    expect(headContent('meta[property="iframely:title"]')).toBe("Lowcoder");
    expect(headContent('meta[property="iframely:description"]')).toMatch(/\S/);
  });
});
