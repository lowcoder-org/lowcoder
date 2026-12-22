import { screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { AUTH_BIND_URL, AUTH_LOGIN_URL } from "constants/routesURL";
import { trans } from "i18n";
import { stubApi } from "test/httpBoundary.test.helpers";
import {
  authFailing,
  authTest,
  makeProvider,
  makeSystemConfig,
  ORG_ID,
  OTHER_ORG_ID,
  renderAuth,
  signedInUser,
  stubLocation,
} from "test/authDatasource/authDatasource.test.helpers";
import Login, { ThirdPartyBindCard } from "./login";

const EMAIL_SETTINGS = { LOWCODER_EMAIL_AUTH_ENABLED: "true", LOWCODER_EMAIL_SIGNUP_ENABLED: "true" };
const EMAIL_PLACEHOLDER = trans("userAuth.inputEmail");
const GITHUB = makeProvider();
const GOOGLE = makeProvider({ name: "Google", sourceType: "GOOGLE", id: "cfg-google", url: "https://google.example/auth?state=$STATE" });
const ORIGIN = "http://localhost";
const orgLoginRoute = (orgId: string) => `/org/${orgId}/auth/login`;
const withOrgRoute = (ui: JSX.Element) => <Route path="/org/:orgId/auth/login">{ui}</Route>;

describe("Login page", () => {
  authTest("an anonymous visitor sees the sign-in title, the e-mail step and the product link", () => {
    stubApi();
    renderAuth(<Login />, { systemConfig: makeSystemConfig(), serverSettings: EMAIL_SETTINGS });
    expect(screen.getByText(trans("userAuth.userLogin"), { selector: "div" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: trans("userAuth.poweredByLowcoder") })).toBeInTheDocument();
  });

  authTest("an invitation greets the invited user by name", () => {
    stubApi();
    renderAuth(<Login />, {
      systemConfig: makeSystemConfig(),
      serverSettings: EMAIL_SETTINGS,
      inviteInfo: { invitationId: "inv-1", invitedOrganizationId: OTHER_ORG_ID, createUserName: "Carol" } as any,
    });
    expect(screen.getByText(trans("userAuth.inviteWelcomeTitle", { username: "Carol" }))).toBeInTheDocument();
    // an invitation names its workspace: no workspace step, the sign-in form is shown at once
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
  });

  authTest("a workspace address shows the sign-in form of that workspace without looking workspaces up", () => {
    const api = stubApi();
    renderAuth(withOrgRoute(<Login />), {
      systemConfig: makeSystemConfig(),
      serverSettings: EMAIL_SETTINGS,
      route: orgLoginRoute(ORG_ID),
    });
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: trans("userAuth.register") }).getAttribute("href")).toBe(`/org/${ORG_ID}/auth/register`);
    expect(api.calls()).toEqual([]);
  });

  authTest("the workspace of an invitation wins over the one in the address", () => {
    stubApi();
    renderAuth(withOrgRoute(<Login />), {
      systemConfig: makeSystemConfig(),
      serverSettings: EMAIL_SETTINGS,
      route: orgLoginRoute(ORG_ID),
      inviteInfo: { invitationId: "inv-1", invitedOrganizationId: OTHER_ORG_ID, createUserName: "Carol" } as any,
    });
    expect(screen.getByRole("link", { name: trans("userAuth.register") }).getAttribute("href")).toBe(
      `/org/${OTHER_ORG_ID}/auth/register`
    );
  });

  authTest("a signed-in user is sent away from the page", () => {
    stubApi();
    renderAuth(<Login />, { systemConfig: makeSystemConfig(), serverSettings: EMAIL_SETTINGS, user: signedInUser() });
    expect(screen.queryByPlaceholderText(EMAIL_PLACEHOLDER)).not.toBeInTheDocument();
  });

  describe("with ?loginType naming a configured provider", () => {
    let location: ReturnType<typeof stubLocation>;

    beforeEach(() => {
      location = stubLocation({ origin: ORIGIN });
      stubApi();
      renderAuth(<Login />, {
        systemConfig: makeSystemConfig({ authConfigs: [GITHUB, GOOGLE] }),
        serverSettings: EMAIL_SETTINGS,
        route: `${AUTH_LOGIN_URL}?loginType=GITHUB`,
      });
    });

    authTest("precondition: the sign-in page is drawn and nobody has been sent anywhere yet by the page itself", () => {
      expect(screen.getByText(trans("userAuth.userLogin"), { selector: "div" })).toBeInTheDocument();
      expect(location.replaced()).toEqual([]);
    });

    // COV-DEF-555: the loginType query and the single-provider shortcut are computed and then dropped (plans/coverage-defects.md)
    authFailing("COV-DEF-555 jumps to the provider that the loginType parameter names", () => {
      expect(location.assigned()).toHaveLength(1);
      expect(location.assigned()[0]).toContain("github.example");
    });
  });
});

describe("with a single provider and no loginType", () => {
  let location: ReturnType<typeof stubLocation>;

  beforeEach(() => {
    location = stubLocation({ origin: ORIGIN });
    stubApi();
    renderAuth(<Login />, {
      systemConfig: makeSystemConfig({ authConfigs: [GITHUB] }),
      serverSettings: EMAIL_SETTINGS,
      route: AUTH_LOGIN_URL,
    });
  });

  authTest("precondition: the sign-in page is drawn", () => {
    expect(screen.getByText(trans("userAuth.userLogin"), { selector: "div" })).toBeInTheDocument();
  });

  // COV-DEF-555 (second symptom): the same dropped shortcut, here for a configuration with a single provider
  authFailing("COV-DEF-555 jumps to the only provider (login.tsx:101 says it does)", () => {
    expect(location.assigned()).toHaveLength(1);
    expect(location.assigned()[0]).toContain("github.example");
  });
});

describe("with a single provider after a failed third-party sign-in", () => {
  authTest("the sign-in page stays and nobody is sent to the provider again", () => {
    const location = stubLocation({ origin: ORIGIN });
    stubApi();
    renderAuth(<Login />, {
      systemConfig: makeSystemConfig({ authConfigs: [GITHUB] }),
      serverSettings: EMAIL_SETTINGS,
      thirdPartyAuthError: true,
      route: AUTH_LOGIN_URL,
    });
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
    expect(location.assigned()).toEqual([]);
  });
});

describe("ThirdPartyBindCard", () => {
  describe("with several providers", () => {
    let buttonNames: string[];

    beforeEach(() => {
      renderAuth(<ThirdPartyBindCard />, { systemConfig: makeSystemConfig({ authConfigs: [GITHUB, GOOGLE] }), route: AUTH_BIND_URL });
      buttonNames = [screen.getByRole("button", { name: /GitHub/ }), screen.getByRole("button", { name: /Google/ })].map((b) => b.textContent ?? "");
    });

    authTest("each one is offered to bind under the bind heading", () => {
      expect(screen.getByText(trans("userAuth.bindAccount"))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /GitHub/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Google/ })).toBeInTheDocument();
    });

    // COV-DEF-556: the bind page's label is put behind the button's own prefix (plans/coverage-defects.md)
    authFailing("COV-DEF-556 names a provider button with its prefix once", () => {
      console.log("[login] bind buttons", JSON.stringify(buttonNames));
      expect(buttonNames).toHaveLength(2);
      for (const name of buttonNames) {
        expect(name.match(/sign in with/gi)).toHaveLength(1);
      }
    });
  });

  authTest("with a single provider the browser is sent to it at once", () => {
    const location = stubLocation({ origin: ORIGIN });
    renderAuth(<ThirdPartyBindCard />, { systemConfig: makeSystemConfig({ authConfigs: [GITHUB] }), route: AUTH_BIND_URL });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(location.assigned()).toHaveLength(1);
    expect(location.assigned()[0]).toContain("github.example");
    expect(JSON.parse(sessionStorage.getItem("_temp_oauth_params_")!)).toMatchObject({ authGoal: "bind", sourceType: "GITHUB" });
  });

  authTest("without a sign-in configuration it draws only its heading", async () => {
    renderAuth(<ThirdPartyBindCard />, { systemConfig: undefined, route: AUTH_BIND_URL });
    await waitFor(() => expect(screen.getByText(trans("userAuth.bindAccount"))).toBeInTheDocument());
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
