import { waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { AuthSessionStoreParams } from "constants/authConstants";
import { AUTH_BIND_URL, AUTH_LOGIN_URL, AUTH_REGISTER_URL, BASE_URL, OAUTH_REDIRECT } from "constants/routesURL";
import { WindowMessageTypes } from "constants/messages";
import { trans } from "i18n";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import {
  authTest,
  cleanSessionStorage,
  renderAuth,
  silenceConsole,
  spyHistory,
  stubLocation,
} from "test/authDatasource/authDatasource.test.helpers";
import { AuthRedirect } from "./authRedirect";

const LOGIN_URL = "/auth/tp/login";
const BIND_URL = "/auth/tp/bind";
const AUTH_PARAMS_KEY = "_temp_oauth_params_";
const ORIGIN = "http://localhost";
const STATE = "st4te";
const CODE = "code-1";
const OK = { success: true, code: 1 };
const REDIRECT_QUERY = `?code=${CODE}&state=${STATE}`;
const DECODED_REDIRECT_URI = `${ORIGIN}${OAUTH_REDIRECT}`;

function seedParams(overrides: Partial<AuthSessionStoreParams> = {}) {
  cleanSessionStorage();
  const params: AuthSessionStoreParams = {
    state: STATE,
    authType: "OAUTH2",
    authGoal: "login",
    afterLoginRedirect: null,
    sourceType: "GITHUB",
    name: "GitHub",
    authId: "cfg-github",
    ...overrides,
  };
  sessionStorage.setItem(AUTH_PARAMS_KEY, JSON.stringify(params));
}

function renderRedirect(search: string = REDIRECT_QUERY) {
  return renderAuth(<AuthRedirect />, { route: `${OAUTH_REDIRECT}${search}` });
}

/** `window.opener`, `window.parent` and `window.close` replaced by recorders for the bind flow; put back after the test. */
function stubWindows() {
  const posted: Array<{ target: string; message: unknown }> = [];
  const target = (name: string) => ({ postMessage: (message: unknown) => posted.push({ target: name, message }) });
  restoreProperty(window, "opener", Object.getOwnPropertyDescriptor(window, "opener"));
  restoreProperty(window, "parent", Object.getOwnPropertyDescriptor(window, "parent"));
  Object.defineProperty(window, "opener", { configurable: true, writable: true, value: target("opener") });
  Object.defineProperty(window, "parent", { configurable: true, writable: true, value: target("parent") });
  const close = jest.spyOn(window, "close").mockImplementation(() => undefined);
  registerRestorer(() => close.mockRestore());
  return { posted, close };
}

describe("AuthRedirect: returning from the provider", () => {
  authTest("without parameters saved in the session the visitor is sent to the sign-in page and no request is made", () => {
    cleanSessionStorage();
    const { push } = spyHistory();
    const api = stubApi();
    renderRedirect();
    expect(push.mock.calls).toEqual([[AUTH_LOGIN_URL]]);
    expect(api.calls()).toEqual([]);
  });

  authTest("a matching state and a code sign the user in: the server gets the code, the user is fetched and the page is left", async () => {
    seedParams({ invitedOrganizationId: "org-9" });
    stubLocation({ origin: ORIGIN });
    const { replace } = spyHistory();
    const api = stubApi({ post: { [LOGIN_URL]: OK } });
    const view = renderRedirect();

    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalledTimes(1));
    const [request] = api.callsTo("post", LOGIN_URL);
    console.log("[authRedirect] third party login request", JSON.stringify(request.params));
    expect(request.params).toEqual({
      state: STATE,
      code: CODE,
      source: "GITHUB",
      authId: "cfg-github",
      redirectUrl: DECODED_REDIRECT_URI,
      orgId: "org-9",
    });
    expect(api.callsTo("post", LOGIN_URL)).toHaveLength(1);
    expect(replace.mock.calls).toEqual([[BASE_URL]]);
    expect(sessionStorage.getItem(AUTH_PARAMS_KEY)).toBeNull();
  });

  authTest("the code may arrive as authCode, and a sign-in without an invited workspace sends no workspace", async () => {
    seedParams();
    stubLocation({ origin: ORIGIN });
    spyHistory();
    const api = stubApi({ post: { [LOGIN_URL]: OK } });
    const view = renderRedirect(`?authCode=${CODE}&state=${STATE}`);
    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    const [request] = api.callsTo("post", LOGIN_URL);
    expect(request.params).toMatchObject({ code: CODE });
    expect(request.params).not.toHaveProperty("orgId");
  });

  authTest("the saved destination of the sign-in is followed when it is an address of this site", async () => {
    seedParams({ afterLoginRedirect: `${ORIGIN}/apps/a1` });
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    const { replace } = spyHistory();
    stubApi({ post: { [LOGIN_URL]: OK } });
    const view = renderRedirect();
    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    expect(replace.mock.calls).toEqual([["/apps/a1"]]);
  });

  const rejectedCases: Array<[string, Partial<AuthSessionStoreParams>, string, string]> = [
    ["a state that is not the one that was saved", {}, `?code=${CODE}&state=other`, AUTH_LOGIN_URL],
    ["a missing code", {}, `?state=${STATE}`, AUTH_LOGIN_URL],
    ["a missing state", {}, `?code=${CODE}`, AUTH_LOGIN_URL],
    ["a registration with a wrong state", { authGoal: "register" }, `?code=${CODE}&state=other`, AUTH_REGISTER_URL],
    ["a bind with a wrong state", { authGoal: "bind" }, `?code=${CODE}&state=other`, BASE_URL],
    ["a CAS sign-in without a ticket", { authType: "CAS" }, `?code=${CODE}&state=${STATE}`, AUTH_LOGIN_URL],
  ];
  for (const [name, saved, search, destination] of rejectedCases) {
    authTest(`${name} is refused: an error is shown, the start of the flow is opened and no request is made`, () => {
      seedParams(saved);
      const { push } = spyHistory();
      const api = stubApi();
      const view = renderRedirect(search);
      expect(view.messages.error).toHaveBeenCalledWith(trans("userAuth.invalidThirdPartyParam"));
      expect(push.mock.calls).toEqual([[destination, { thirdPartyAuthError: true }]]);
      expect(api.calls()).toEqual([]);
    });
  }

  authTest("a CAS sign-in with a ticket and a JWT sign-in without any parameter pass the check", async () => {
    stubLocation({ origin: ORIGIN });
    spyHistory();
    const api = stubApi({ post: { [LOGIN_URL]: OK } });
    seedParams({ authType: "CAS" });
    const cas = renderRedirect("?ticket=ST-1");
    await waitFor(() => expect(cas.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    cas.unmount();
    seedParams({ authType: "JWT" });
    const jwt = renderRedirect("");
    await waitFor(() => expect(jwt.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    expect(api.callsTo("post", LOGIN_URL)).toHaveLength(2);
  });

  authTest("a sign-in the server refuses sends the visitor back to the sign-in page with the error flag and the server's message", async () => {
    seedParams();
    const { push } = spyHistory();
    stubApi({ post: { [LOGIN_URL]: { success: false, code: 5, message: "account disabled" } } });
    const view = renderRedirect();
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("account disabled"));
    expect(push.mock.calls).toEqual([[AUTH_LOGIN_URL, { thirdPartyAuthError: true }]]);
    expect(view.fetchUserAfterAuthSuccess).not.toHaveBeenCalled();
  });

  authTest("a sign-in whose request fails shows the failure and returns to the sign-in page", async () => {
    seedParams();
    const { push } = spyHistory();
    stubApi({ post: { [LOGIN_URL]: rejection(new Error("offline")) } });
    const view = renderRedirect();
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("offline"));
    expect(push.mock.calls).toEqual([[AUTH_LOGIN_URL, { thirdPartyAuthError: true }]]);
  });
});

describe("AuthRedirect: binding a provider to an account", () => {
  authTest("a bind sends the code with the provider and asks to sign in again when it fails, and then opens the saved destination", async () => {
    seedParams({ authGoal: "bind", afterLoginRedirect: `${ORIGIN}/settings` });
    const location = stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    const api = stubApi({ post: { [BIND_URL]: OK } });
    renderRedirect();
    await waitFor(() => expect(location.assigned()).toEqual([`${ORIGIN}/settings`]));
    const [request] = api.callsTo("post", BIND_URL);
    expect(request.params).toEqual({
      state: STATE,
      code: CODE,
      source: "GITHUB",
      authId: "cfg-github",
      redirectUrl: DECODED_REDIRECT_URI,
      reLoginOnBindFail: true,
    });
  });

  authTest("a bind the server refuses is not followed: the error is shown and the bind page is opened", async () => {
    seedParams({ authGoal: "bind" });
    const location = stubLocation({ origin: ORIGIN });
    const { push } = spyHistory();
    const api = stubApi({ post: { [BIND_URL]: { success: false, code: 5, message: "no" } } });
    const view = renderRedirect();
    await waitFor(() => expect(api.callsTo("post", BIND_URL)).toHaveLength(1));
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("no"));
    expect(location.assigned()).toEqual([]);
    expect(push.mock.calls).toEqual([[AUTH_BIND_URL]]);
  });

  authTest("a bind whose request fails shows the failure and returns to the bind page", async () => {
    seedParams({ authGoal: "bind" });
    const { push } = spyHistory();
    stubApi({ post: { [BIND_URL]: rejection(new Error("offline")) } });
    const view = renderRedirect();
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("offline"));
    expect(push.mock.calls).toEqual([[AUTH_BIND_URL]]);
  });

  authTest("an inner bind tells the opening window about the success and closes itself", async () => {
    seedParams({ authGoal: "innerBind" });
    stubLocation({ origin: ORIGIN });
    const windows = stubWindows();
    const api = stubApi({ post: { [BIND_URL]: OK } });
    renderRedirect();
    await waitFor(() => expect(windows.close).toHaveBeenCalledTimes(1));
    expect(windows.posted).toEqual([
      { target: "opener", message: { type: WindowMessageTypes.THIRD_PARTY_BIND, success: true, sourceName: "GitHub" } },
    ]);
    expect(api.callsTo("post", BIND_URL)[0].params).toMatchObject({ reLoginOnBindFail: false });
  });

  authTest("an inner bind inside a route-link frame talks to the parent window, and reports a failure with its message", async () => {
    seedParams({ authGoal: "innerBind", routeLink: true });
    stubLocation({ origin: ORIGIN });
    const windows = stubWindows();
    silenceConsole("error");
    stubApi({ post: { [BIND_URL]: rejection(new Error("denied")) } });
    renderRedirect();
    await waitFor(() => expect(windows.close).toHaveBeenCalledTimes(1));
    expect(windows.posted).toEqual([
      {
        target: "parent",
        message: { type: WindowMessageTypes.THIRD_PARTY_BIND, success: false, sourceName: "GitHub", message: "denied" },
      },
    ]);
  });
});
