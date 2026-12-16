import { act, screen, waitFor } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AUTH_FORGOT_PASSWORD_URL, AUTH_REGISTER_URL, BASE_URL } from "constants/routesURL";
import { trans } from "i18n";
import { failure, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authFailing,
  authTest,
  BOUNDARY_CAUGHT_TEXT,
  CrashBoundary,
  FORM_AUTH_ID,
  makeProvider,
  makeSystemConfig,
  ORG_ID,
  OTHER_ORG_ID,
  PASSWORD_PLACEHOLDER,
  renderAuth,
  silenceConsole,
  spyHistory,
  stubLocation,
  USER_EMAIL,
  USER_PASSWORD,
  withLocationState,
} from "test/authDatasource/authDatasource.test.helpers";
import FormLoginSteps from "./formLoginSteps";

const OTHER_EMAIL = "bob@example.com";
const LOGIN_URL = "/auth/form/login";
const ORG_KEY = "lowcoder_login_orgId";
const OK = { success: true, code: 1 };
const ORIGIN = "http://localhost";
const EMAIL_AND_SIGNUP = { LOWCODER_EMAIL_AUTH_ENABLED: "true", LOWCODER_EMAIL_SIGNUP_ENABLED: "true" };
const ENTERPRISE = { ...EMAIL_AND_SIGNUP, LOWCODER_WORKSPACE_MODE: "ENTERPRISE" };
const EMAIL_PLACEHOLDER = trans("userAuth.inputEmail");
const CONTINUE = trans("userAuth.continue");
const SIGN_IN = trans("userAuth.login");
const orgsUrl = (email: string) => `organizations/byuser/${email}`;
const ORG_A = { orgId: ORG_ID, orgName: "Alpha" };
const ORG_B = { orgId: OTHER_ORG_ID, orgName: "Beta" };
const page = (orgs: unknown[], total: number = orgs.length) => ({ success: true, data: orgs, total });
const LOOKUP_FAILED = "Error while fetching organizations";

/** The provider-less sign-in configuration with the e-mail form on. */
const FORM_CONFIG = makeSystemConfig();

const continueButton = () => screen.getByRole("button", { name: CONTINUE });
const signInButton = () => screen.getByRole("button", { name: SIGN_IN });

async function typeEmail(user: ReturnType<typeof setupUser>, email: string) {
  await user.clear(screen.getByPlaceholderText(EMAIL_PLACEHOLDER));
  await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), email);
}

describe("FormLoginSteps: the e-mail step", () => {
  authTest("Continue stays disabled until an address is typed, and an invalid one shows its message", async () => {
    const user = setupUser();
    stubApi();
    renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    expect(screen.getByText(trans("userAuth.inputEmail"), { selector: "h3" })).toBeInTheDocument();
    expect(continueButton()).toBeDisabled();

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), "alice@");
    expect(screen.getByText(trans("userAuth.inputValidEmail"))).toBeInTheDocument();
    expect(continueButton()).toBeDisabled();

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), "example.com");
    expect(continueButton()).toBeEnabled();
  });

  authTest("the sign-up link follows the server setting and carries the typed address in its navigation state", async () => {
    const user = setupUser();
    stubApi();
    const { unmount } = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    const link = screen.getByRole("link", { name: trans("userAuth.register") });
    expect(link.getAttribute("href")).toBe(AUTH_REGISTER_URL);
    unmount();

    renderAuth(<FormLoginSteps />, {
      systemConfig: FORM_CONFIG,
      serverSettings: { ...EMAIL_AND_SIGNUP, LOWCODER_EMAIL_SIGNUP_ENABLED: "false" },
    });
    expect(screen.queryByRole("link", { name: trans("userAuth.register") })).not.toBeInTheDocument();
  });

  authTest("an address that no workspace knows shows 'user not found' and stays on the first step", async () => {
    const user = setupUser();
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([]) } });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });

    await typeEmail(user, USER_EMAIL);
    await user.click(continueButton());

    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(trans("userAuth.userNotFound")));
    expect(api.callsTo("get", orgsUrl(USER_EMAIL))[0].params).toEqual({ pageNum: 1, pageSize: 10 });
    expect(continueButton()).toBeEnabled();
  });

  authTest("a workspace lookup that fails shows a general error and stays on the first step", async () => {
    silenceConsole("error");
    const user = setupUser();
    stubApi({ get: { [orgsUrl(USER_EMAIL)]: rejection(new Error("offline")) } });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });

    await typeEmail(user, USER_EMAIL);
    await user.click(continueButton());

    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(LOOKUP_FAILED));
    expect(continueButton()).toBeEnabled();
  });
});

describe("FormLoginSteps: one workspace, then the password", () => {
  async function toPasswordStep(user: ReturnType<typeof setupUser>) {
    await typeEmail(user, USER_EMAIL);
    await user.click(continueButton());
    await screen.findByText(trans("userAuth.enterPassword"));
  }

  authTest("the only workspace is chosen at once, its configuration is fetched and the password step opens", async () => {
    const user = setupUser();
    stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([ORG_A]) } });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });

    await toPasswordStep(user);

    const fetches = view.actionsOfType(ReduxActionTypes.FETCH_SYS_CONFIG_INIT);
    expect(fetches.map((action) => action.payload)).toEqual([{ orgId: ORG_ID }]);
    expect(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER)).toBeInTheDocument();
    expect(signInButton()).toBeDisabled();
    const forgot = screen.getByRole("link", { name: `${trans("userAuth.forgotPassword")}?` });
    expect(forgot.getAttribute("href")).toBe(AUTH_FORGOT_PASSWORD_URL);
  });

  authTest("a workspace answer in the enterprise format (id instead of orgId) is understood", async () => {
    const user = setupUser();
    stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([{ id: OTHER_ORG_ID, name: "Beta" }]) } });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await toPasswordStep(user);
    expect(view.actionsOfType(ReduxActionTypes.FETCH_SYS_CONFIG_INIT)[0].payload).toEqual({ orgId: OTHER_ORG_ID });
  });

  authTest("signing in posts the address, the password and the form's authentication id for the chosen workspace", async () => {
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    const { replace } = spyHistory();
    restoreLocalStorageItem(ORG_KEY);
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([ORG_A]) }, post: { [LOGIN_URL]: OK } });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await toPasswordStep(user);

    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.click(signInButton());

    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalledTimes(1));
    const [request] = api.callsTo("post", LOGIN_URL);
    console.log("[formLoginSteps] sign-in request", JSON.stringify({ body: request.body, params: request.params }));
    expect(request.body).toEqual({
      register: false,
      loginId: USER_EMAIL,
      password: USER_PASSWORD,
      source: "EMAIL",
      authId: FORM_AUTH_ID,
    });
    expect(request.params).toEqual({ orgId: ORG_ID });
    expect(replace.mock.calls).toEqual([[BASE_URL]]);
    // the workspace is remembered only for an invitation or a workspace address
    expect(localStorage.getItem(ORG_KEY)).toBeNull();
  });

  authTest("an invitation travels with the sign-in", async () => {
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    spyHistory();
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([ORG_A]) }, post: { [LOGIN_URL]: OK } });
    const view = renderAuth(<FormLoginSteps />, {
      systemConfig: FORM_CONFIG,
      serverSettings: EMAIL_AND_SIGNUP,
      inviteInfo: { invitationId: "inv-1", invitedOrganizationId: ORG_ID, createUserName: "Carol" } as any,
    });
    await toPasswordStep(user);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.click(signInButton());
    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    expect(api.callsTo("post", LOGIN_URL)[0].params).toEqual({ invitationId: "inv-1", orgId: ORG_ID });
  });

  authTest("a wrong password shows the server's message and keeps the password step", async () => {
    const user = setupUser();
    spyHistory();
    stubApi({
      get: { [orgsUrl(USER_EMAIL)]: page([ORG_A]) },
      post: { [LOGIN_URL]: { success: false, code: 5, message: "wrong password" } },
    });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await toPasswordStep(user);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), "nope");
    await user.click(signInButton());
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("wrong password"));
    expect(view.fetchUserAfterAuthSuccess).not.toHaveBeenCalled();
    expect(signInButton()).toBeEnabled();
  });

  authTest("when the form login is off the step offers the providers instead of a password", async () => {
    const user = setupUser();
    stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([ORG_A]) } });
    renderAuth(<FormLoginSteps />, {
      systemConfig: makeSystemConfig({
        form: { enableRegister: false, enableLogin: false, type: "EMAIL" },
        authConfigs: [makeProvider()],
      }),
      serverSettings: EMAIL_AND_SIGNUP,
    });
    await typeEmail(user, USER_EMAIL);
    await user.click(continueButton());
    await screen.findByText(trans("userAuth.selectAuthProvider"));
    expect(screen.queryByPlaceholderText(PASSWORD_PLACEHOLDER)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: trans("userAuth.register") })).not.toBeInTheDocument();
  });
});

describe("FormLoginSteps: several workspaces", () => {
  async function toWorkspaceStep(user: ReturnType<typeof setupUser>) {
    await typeEmail(user, USER_EMAIL);
    await user.click(continueButton());
    await screen.findByText(trans("userAuth.selectWorkspace"));
  }

  authTest("the workspaces are listed, a click chooses one and opens the password step, Back returns to the list", async () => {
    const user = setupUser();
    stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([ORG_A, ORG_B]) } });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await toWorkspaceStep(user);
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(view.actionsOfType(ReduxActionTypes.FETCH_SYS_CONFIG_INIT)).toHaveLength(0);

    await user.click(screen.getByText("Beta"));
    expect(screen.getByText(trans("userAuth.enterPassword"))).toBeInTheDocument();
    expect(view.actionsOfType(ReduxActionTypes.FETCH_SYS_CONFIG_INIT).map((action) => action.payload)).toEqual([
      { orgId: OTHER_ORG_ID },
    ]);

    await user.click(screen.getByRole("button", { name: /Back/ }));
    expect(screen.getByText(trans("userAuth.selectWorkspace"))).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  authTest("Back on the list returns to the e-mail step", async () => {
    const user = setupUser();
    stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([ORG_A, ORG_B]) } });
    renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await toWorkspaceStep(user);
    await user.click(screen.getByRole("button", { name: /Back/ }));
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
  });

  authTest("a list longer than ten workspaces has a pager, and the next page is fetched when it is chosen", async () => {
    const user = setupUser();
    const orgs = Array.from({ length: 10 }, (_, i) => ({ orgId: `org-${i}`, orgName: `Workspace ${i}` }));
    const secondPage = [{ orgId: "org-10", orgName: "Workspace 10" }];
    const api = stubApi({
      get: {
        [orgsUrl(USER_EMAIL)]: (request) =>
          (request.params as { pageNum: number }).pageNum === 1 ? page(orgs, 11) : page(secondPage, 11),
      },
    });
    renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
    await toWorkspaceStep(user);
    expect(screen.getByText("Workspace 0")).toBeInTheDocument();

    await user.click(screen.getByTitle("2"));

    await screen.findByText("Workspace 10");
    expect(screen.queryByText("Workspace 0")).not.toBeInTheDocument();
    expect(api.callsTo("get", orgsUrl(USER_EMAIL)).map((call) => call.params)).toEqual([
      { pageNum: 1, pageSize: 10 },
      { pageNum: 2, pageSize: 10 },
    ]);
  });

  describe("when the next page cannot be fetched", () => {
    let user: ReturnType<typeof setupUser>;
    let api: ReturnType<typeof stubApi>;

    beforeEach(async () => {
      silenceConsole("error");
      user = setupUser();
      const orgs = Array.from({ length: 10 }, (_, i) => ({ orgId: `org-${i}`, orgName: `Workspace ${i}` }));
      api = stubApi({
        get: {
          [orgsUrl(USER_EMAIL)]: (request) =>
            (request.params as { pageNum: number }).pageNum === 1 ? page(orgs, 11) : failure(new Error("offline")),
        },
      });
      renderAuth(
        <CrashBoundary>
          <FormLoginSteps />
        </CrashBoundary>,
        { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP }
      );
      await toWorkspaceStep(user);
    });

    authTest("precondition: the first page and the pager are shown before the failing request", () => {
      expect(screen.getByText("Workspace 0")).toBeInTheDocument();
      expect(screen.getByTitle("2")).toBeInTheDocument();
    });

    // COV-DEF-552: a failed workspace page request empties the list the step maps over (plans/coverage-defects.md)
    authFailing("COV-DEF-552 keeps showing the workspaces that were listed when the next page cannot be fetched", async () => {
      await user.click(screen.getByTitle("2"));
      await waitFor(() => expect(api.callsTo("get", orgsUrl(USER_EMAIL))).toHaveLength(2));
      await act(async () => undefined);
      // the request for page 2 was made and refused (the call count above proves it), so only the page's reaction is judged
      expect(screen.queryByText(BOUNDARY_CAUGHT_TEXT)).not.toBeInTheDocument();
      expect(screen.getByText("Workspace 0")).toBeInTheDocument();
    });
  });
});

describe("FormLoginSteps: going back to change the address", () => {
  // COV-DEF-553: a workspace chosen for the first address is reused for the next one (plans/coverage-defects.md)
  describe("after a first address led to one workspace", () => {
    let api: ReturnType<typeof stubApi>;
    let user: ReturnType<typeof setupUser>;

    beforeEach(async () => {
      user = setupUser();
      api = stubApi({
        get: {
          [orgsUrl(USER_EMAIL)]: page([ORG_A]),
          [orgsUrl(OTHER_EMAIL)]: page([ORG_B]),
        },
      });
      renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: EMAIL_AND_SIGNUP });
      await typeEmail(user, USER_EMAIL);
      await user.click(continueButton());
      await screen.findByText(trans("userAuth.enterPassword"));
      // back to the list of the (one) workspace, and back to the address
      await user.click(screen.getByRole("button", { name: /Back/ }));
      await user.click(screen.getByRole("button", { name: /Back/ }));
      await typeEmail(user, OTHER_EMAIL);
      await user.click(continueButton());
      await screen.findByText(trans("userAuth.enterPassword"));
    });

    authTest("precondition: the first address was looked up once and the password step opened again", () => {
      expect(api.callsTo("get", orgsUrl(USER_EMAIL))).toHaveLength(1);
      expect(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER)).toBeInTheDocument();
    });

    authFailing("COV-DEF-553 looks up the workspaces of the second address instead of reusing the first one's", () => {
      expect(api.callsTo("get", orgsUrl(OTHER_EMAIL))).toHaveLength(1);
    });
  });
});

describe("FormLoginSteps: a prefilled address", () => {
  authTest("an address carried by the navigation state is shown, its workspaces are looked up at once and the first step is kept", async () => {
    const api = stubApi({ get: { [orgsUrl(USER_EMAIL)]: page([ORG_A, ORG_B]) } });
    renderAuth(withLocationState(<FormLoginSteps />, { email: USER_EMAIL }), {
      systemConfig: FORM_CONFIG,
      serverSettings: EMAIL_AND_SIGNUP,
      route: "/start",
    });
    const input = (await screen.findByPlaceholderText(EMAIL_PLACEHOLDER)) as HTMLInputElement;
    expect(input.value).toBe(USER_EMAIL);
    await waitFor(() => expect(api.callsTo("get", orgsUrl(USER_EMAIL))).toHaveLength(1));
    expect(continueButton()).toBeEnabled();
  });
});

describe("FormLoginSteps: a workspace address or the enterprise mode", () => {
  authTest("at a workspace address the form and the sign-up link are shown at once and no workspace lookup is made", async () => {
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    restoreLocalStorageItem(ORG_KEY);
    spyHistory();
    const api = stubApi({ post: { [LOGIN_URL]: OK } });
    const view = renderAuth(<FormLoginSteps organizationId={ORG_ID} />, {
      systemConfig: FORM_CONFIG,
      serverSettings: EMAIL_AND_SIGNUP,
    });

    expect(await screen.findByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
    expect(api.calls()).toEqual([]);
    expect(screen.getByRole("link", { name: trans("userAuth.register") }).getAttribute("href")).toBe(
      `/org/${ORG_ID}/auth/register`
    );

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.click(signInButton());
    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    expect(localStorage.getItem(ORG_KEY)).toBe(ORG_ID);
  });

  authTest("at a workspace address without the e-mail sign-in only the providers are drawn", () => {
    stubApi();
    renderAuth(<FormLoginSteps organizationId={ORG_ID} />, {
      systemConfig: makeSystemConfig({ authConfigs: [makeProvider()] }),
      serverSettings: { ...EMAIL_AND_SIGNUP, LOWCODER_EMAIL_AUTH_ENABLED: "false" },
    });
    expect(screen.queryByPlaceholderText(EMAIL_PLACEHOLDER)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: trans("userAuth.register") })).not.toBeInTheDocument();
  });

  authTest("in the enterprise mode the workspace is looked up without an address and its configuration is fetched", async () => {
    const api = stubApi({ get: { [orgsUrl(" ")]: page([{ id: ORG_ID, name: "Only" }]) } });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: ENTERPRISE });
    await waitFor(() => expect(api.callsTo("get", orgsUrl(" "))).toHaveLength(1));
    await waitFor(() =>
      expect(view.actionsOfType(ReduxActionTypes.FETCH_SYS_CONFIG_INIT).map((action) => action.payload)).toEqual([{ orgId: ORG_ID }])
    );
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: trans("userAuth.register") }).getAttribute("href")).toBe(AUTH_REGISTER_URL);
  });

  authTest("in the enterprise mode without any workspace the error is shown", async () => {
    stubApi({ get: { [orgsUrl(" ")]: page([]) } });
    const view = renderAuth(<FormLoginSteps />, { systemConfig: FORM_CONFIG, serverSettings: ENTERPRISE });
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(trans("userAuth.userNotFound")));
  });
});
