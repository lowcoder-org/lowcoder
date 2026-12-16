import { screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AUTH_LOGIN_URL, BASE_URL } from "constants/routesURL";
import { trans } from "i18n";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authTest,
  FORM_AUTH_ID,
  makeProvider,
  makeSystemConfig,
  ORG_ID,
  renderAuth,
  signedInUser,
  silenceConsole,
  spyHistory,
  stubLocation,
  USER_EMAIL,
  USER_PASSWORD,
  withLocationState,
} from "test/authDatasource/authDatasource.test.helpers";
import UserRegister from "./register";

const LOGIN_URL = "/auth/form/login";
const ORG_KEY = "lowcoder_login_orgId";
const OK = { success: true, code: 1 };
const ORIGIN = "http://localhost";
const EMAIL_AND_SIGNUP = { LOWCODER_EMAIL_AUTH_ENABLED: "true", LOWCODER_EMAIL_SIGNUP_ENABLED: "true" };
const EMAIL_PLACEHOLDER = trans("userAuth.inputEmail");
const NEW_PASSWORD_PLACEHOLDER = trans("password.placeholder");
const CONFIRM_PLACEHOLDER = trans("password.conformPlaceholder");
const REGISTER = trans("userAuth.register");
const orgsUrl = (email: string) => `organizations/byuser/${email}`;
const page = (orgs: unknown[]) => ({ success: true, data: orgs, total: orgs.length });
const FORM_CONFIG = makeSystemConfig();
const registerButton = () => screen.getByRole("button", { name: REGISTER });

async function fillForm(user: ReturnType<typeof setupUser>, email = USER_EMAIL, password = USER_PASSWORD, confirm = password) {
  await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), email);
  await user.type(screen.getByPlaceholderText(NEW_PASSWORD_PLACEHOLDER), password);
  await user.type(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER), confirm);
}

describe("UserRegister: the form", () => {
  authTest("the button stays disabled until a valid address and a matching, valid password pair are typed", async () => {
    const user = setupUser();
    stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([]) } });
    renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    expect(registerButton()).toBeDisabled();

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    expect(registerButton()).toBeDisabled();
    await user.type(screen.getByPlaceholderText(NEW_PASSWORD_PLACEHOLDER), "short");
    expect(screen.getByText(new RegExp(trans("userAuth.passwordCheckLength", { min: 8 })))).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER), "short");
    expect(registerButton()).toBeDisabled();

    await user.clear(screen.getByPlaceholderText(NEW_PASSWORD_PLACEHOLDER));
    await user.clear(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER));
    await user.type(screen.getByPlaceholderText(NEW_PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.type(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER), "different1");
    expect(registerButton()).toBeDisabled();
    await user.clear(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER));
    await user.type(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER), USER_PASSWORD);
    expect(registerButton()).toBeEnabled();
  });

  authTest("unticking the terms disables the button and ticking them again enables it", async () => {
    const user = setupUser();
    stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([]) } });
    renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await fillForm(user);
    expect(registerButton()).toBeEnabled();
    await user.click(screen.getByTestId("agree-terms-checkbox"));
    expect(registerButton()).toBeDisabled();
    await user.click(screen.getByTestId("agree-terms-checkbox"));
    expect(registerButton()).toBeEnabled();
  });

  authTest("the address carried by the navigation state is shown in the field", async () => {
    stubApi();
    renderAuth(withLocationState(<UserRegister />, { email: USER_EMAIL }), {
      systemConfig: FORM_CONFIG,
      serverSettings: EMAIL_AND_SIGNUP,
      route: "/start",
    });
    expect(((await screen.findByPlaceholderText(EMAIL_PLACEHOLDER)) as HTMLInputElement).value).toBe(USER_EMAIL);
  });

  authTest("the link back to the sign-in page points at the plain page, or at the workspace's page under a workspace address", () => {
    stubApi();
    const { unmount } = renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    expect(screen.getByRole("link", { name: trans("userAuth.userLogin") }).getAttribute("href")).toBe(AUTH_LOGIN_URL);
    unmount();

    renderAuth(
      <Route path="/org/:orgId/auth/register">
        <UserRegister />
      </Route>,
      { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP, route: `/org/${ORG_ID}/auth/register` }
    );
    expect(screen.getByRole("link", { name: trans("userAuth.userLogin") }).getAttribute("href")).toBe(`/org/${ORG_ID}/auth/login`);
  });

  authTest("a signed-in user does not see the registration at all", () => {
    stubApi();
    renderAuth(
      <>
        <UserRegister />
      </>,
      { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP, user: signedInUser() }
    );
    expect(screen.queryByPlaceholderText(EMAIL_PLACEHOLDER)).not.toBeInTheDocument();
  });
});

describe("UserRegister: submitting", () => {
  authTest("a registration posts the address and the password as a new account and signs the user in", async () => {
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    const { replace } = spyHistory();
    restoreLocalStorageItem(ORG_KEY);
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([]) }, post: { [LOGIN_URL]: OK } });
    const view = renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });

    await fillForm(user);
    await user.click(registerButton());

    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalledTimes(1));
    const [request] = api.callsTo("post", LOGIN_URL);
    console.log("[register] request", JSON.stringify({ body: request.body, params: request.params }));
    expect(request.body).toEqual({
      register: true,
      loginId: USER_EMAIL,
      password: USER_PASSWORD,
      source: "EMAIL",
      authId: FORM_AUTH_ID,
    });
    expect(request.params).toEqual({});
    expect(replace.mock.calls).toEqual([[BASE_URL]]);
    expect(localStorage.getItem(ORG_KEY)).toBeNull();
  });

  authTest("an invitation registers into the invited workspace, which is remembered", async () => {
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    spyHistory();
    restoreLocalStorageItem(ORG_KEY);
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([]) }, post: { [LOGIN_URL]: OK } });
    const view = renderAuth(<UserRegister />, {
      systemConfig: FORM_CONFIG,
      serverSettings: EMAIL_AND_SIGNUP,
      inviteInfo: { invitationId: "inv-1", invitedOrganizationId: ORG_ID, createUserName: "Carol" } as any,
    });
    await fillForm(user);
    await user.click(registerButton());
    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    expect(api.callsTo("post", LOGIN_URL)[0].params).toEqual({ invitationId: "inv-1", orgId: ORG_ID });
    expect(localStorage.getItem(ORG_KEY)).toBe(ORG_ID);
  });

  authTest("a workspace address registers into that workspace", async () => {
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    spyHistory();
    restoreLocalStorageItem(ORG_KEY);
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([]) }, post: { [LOGIN_URL]: OK } });
    const view = renderAuth(
      <Route path="/org/:orgId/auth/register">
        <UserRegister />
      </Route>,
      { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP, route: `/org/${ORG_ID}/auth/register` }
    );
    await fillForm(user);
    await user.click(registerButton());
    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    expect(api.callsTo("post", LOGIN_URL)[0].params).toEqual({ orgId: ORG_ID });
    expect(localStorage.getItem(ORG_KEY)).toBe(ORG_ID);
  });

  authTest("a refused registration shows the server's message", async () => {
    const user = setupUser();
    spyHistory();
    stubApi({
      get: { [orgsUrl(USER_EMAIL)]: page([]) },
      post: { [LOGIN_URL]: { success: false, code: 5, message: "registration closed" } },
    });
    const view = renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await fillForm(user);
    await user.click(registerButton());
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("registration closed"));
    expect(view.fetchUserAfterAuthSuccess).not.toHaveBeenCalled();
  });
});

describe("UserRegister: checking the address when the field is left", () => {
  const leaveField = async (user: ReturnType<typeof setupUser>) => user.tab();

  authTest("an address that already has a workspace shows 'already registered' and opens the sign-in page with the address", async () => {
    const user = setupUser();
    const { push } = spyHistory();
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([{ orgId: ORG_ID }]) } });
    const view = renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await leaveField(user);

    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("Email is already registered"));
    expect(push.mock.calls).toEqual([[AUTH_LOGIN_URL, { email: USER_EMAIL }]]);
    expect(api.callsTo("get", orgsUrl(USER_EMAIL))).toHaveLength(1);
  });

  authTest("a new address passes silently, and the same address is not looked up twice", async () => {
    const user = setupUser();
    const { push } = spyHistory();
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([]) } });
    const view = renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await leaveField(user);
    await waitFor(() => expect(api.callsTo("get", orgsUrl(USER_EMAIL))).toHaveLength(1));
    await waitFor(() => expect(document.querySelector(".ant-spin-spinning")).toBeNull());
    await user.click(screen.getByPlaceholderText(EMAIL_PLACEHOLDER));
    await leaveField(user);
    expect(api.callsTo("get", orgsUrl(USER_EMAIL))).toHaveLength(1);
    expect(view.messages.error).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  authTest("leaving an empty field looks nothing up", async () => {
    const user = setupUser();
    const api = stubApi();
    renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await user.click(screen.getByPlaceholderText(EMAIL_PLACEHOLDER));
    await leaveField(user);
    expect(api.calls()).toEqual([]);
  });
});

describe("UserRegister: server settings and the enterprise mode", () => {
  authTest("when the server does not allow sign-up the visitor is sent to the sign-in page with the typed address", () => {
    const { push } = spyHistory();
    stubApi();
    renderAuth(withLocationState(<UserRegister />, { email: USER_EMAIL }), {
      systemConfig: FORM_CONFIG,
      serverSettings: { ...EMAIL_AND_SIGNUP, LOWCODER_EMAIL_SIGNUP_ENABLED: "false" },
      route: "/start",
    });
    expect(push).toHaveBeenCalledWith(AUTH_LOGIN_URL, { email: USER_EMAIL });
  });

  authTest("without any sign-up setting nobody is redirected", () => {
    const { push } = spyHistory();
    stubApi();
    renderAuth(<UserRegister />, { systemConfig: FORM_CONFIG, serverSettings: {} });
    expect(push).not.toHaveBeenCalled();
  });

  authTest("with the e-mail sign-in turned off the form is gone and, without a workspace, no provider is offered either", () => {
    stubApi();
    renderAuth(<UserRegister />, {
      systemConfig: makeSystemConfig({ authConfigs: [makeProvider()] }),
      serverSettings: { ...EMAIL_AND_SIGNUP, LOWCODER_EMAIL_AUTH_ENABLED: "false" },
    });
    expect(screen.queryByPlaceholderText(EMAIL_PLACEHOLDER)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sign up with/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: trans("userAuth.userLogin") })).not.toBeInTheDocument();
  });

  authTest("at a workspace address without the e-mail sign-in the providers are offered for registering", () => {
    stubApi();
    renderAuth(
      <Route path="/org/:orgId/auth/register">
        <UserRegister />
      </Route>,
      {
        systemConfig: makeSystemConfig({ authConfigs: [makeProvider()] }),
        serverSettings: { ...EMAIL_AND_SIGNUP, LOWCODER_EMAIL_AUTH_ENABLED: "false" },
        route: `/org/${ORG_ID}/auth/register`,
      }
    );
    expect(screen.getByRole("button", { name: /Sign up with GitHub/ })).toBeInTheDocument();
  });

  authTest("without a sign-in configuration the form is on, as the server default", () => {
    stubApi();
    renderAuth(<UserRegister />, { systemConfig: undefined, serverSettings: EMAIL_AND_SIGNUP });
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
  });

  authTest("in the enterprise mode the first workspace is the default one, its configuration is fetched and the address is not checked", async () => {
    const user = setupUser();
    spyHistory();
    const api = stubApi({ get: { [orgsUrl(" ")]: page([{ id: ORG_ID, name: "Only" }]) } });
    const view = renderAuth(<UserRegister />, {
      systemConfig: FORM_CONFIG,
      serverSettings: { ...EMAIL_AND_SIGNUP, LOWCODER_WORKSPACE_MODE: "ENTERPRISE" },
    });
    await waitFor(() =>
      expect(view.actionsOfType(ReduxActionTypes.FETCH_SYS_CONFIG_INIT).map((action) => action.payload)).toEqual([{ orgId: ORG_ID }])
    );
    expect(api.callsTo("get", orgsUrl(" "))[0].params).toEqual({ pageNum: 1, pageSize: 10 });

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.tab();
    expect(api.callsTo("get", orgsUrl(USER_EMAIL))).toEqual([]);
  });

  authTest("in the enterprise mode without any workspace nothing is fetched for the configuration", async () => {
    const api = stubApi({ get: { [orgsUrl(" ")]: page([]) } });
    const view = renderAuth(<UserRegister />, {
      systemConfig: FORM_CONFIG,
      serverSettings: { ...EMAIL_AND_SIGNUP, LOWCODER_WORKSPACE_MODE: "SINGLEWORKSPACE" },
    });
    await waitFor(() => expect(api.callsTo("get", orgsUrl(" "))).toHaveLength(1));
    await waitFor(() => expect(document.querySelector(".ant-spin-spinning")).toBeNull());
    expect(view.actionsOfType(ReduxActionTypes.FETCH_SYS_CONFIG_INIT)).toEqual([]);
  });

  authTest("in the enterprise mode a failing workspace lookup leaves the form usable", async () => {
    stubApi({ get: { [orgsUrl(" ")]: rejection(new Error("offline")) } });
    silenceConsole("error");
    renderAuth(<UserRegister />, {
      systemConfig: FORM_CONFIG,
      serverSettings: { ...EMAIL_AND_SIGNUP, LOWCODER_WORKSPACE_MODE: "ENTERPRISE" },
    });
    await waitFor(() => expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument());
  });
});
