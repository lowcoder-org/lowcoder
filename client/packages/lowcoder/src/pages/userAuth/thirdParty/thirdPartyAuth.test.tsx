import { fireEvent, screen } from "@testing-library/react";
import { ThirdPartyConfigType } from "constants/authConstants";
import { trans } from "i18n";
import { saveAuthSearchParams } from "pages/userAuth/authUtils";
import {
  authTest,
  cleanSessionStorage,
  makeProvider,
  makeSystemConfig,
  renderAuth,
  spyHistory,
  stubLocation,
} from "test/authDatasource/authDatasource.test.helpers";
import { ThirdPartyAuth } from "./thirdPartyAuth";

const AUTH_PARAMS_KEY = "_temp_oauth_params_";
const ORIGIN = "http://localhost";
const EMAIL_ENABLED = { LOWCODER_EMAIL_AUTH_ENABLED: "true", LOWCODER_EMAIL_SIGNUP_ENABLED: "true" };
const GITHUB = makeProvider();
const GOOGLE = makeProvider({ name: "Google", sourceType: "GOOGLE", id: "cfg-google", clientId: "g-client", url: "https://google.example/auth?state=$STATE" });
const storedParams = () => JSON.parse(sessionStorage.getItem(AUTH_PARAMS_KEY) ?? "null");

function configWith(...providers: ThirdPartyConfigType[]) {
  return makeSystemConfig({ authConfigs: providers });
}

describe("ThirdPartyAuth: what is drawn", () => {
  authTest("a config that is still being fetched shows a spinner instead of buttons", () => {
    renderAuth(<ThirdPartyAuth authGoal="login" />, { systemConfig: configWith(GITHUB), fetchingConfig: true });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(document.querySelector(".ant-spin")).not.toBeNull();
  });

  authTest("without any sign-in config nothing is drawn", () => {
    const { container } = renderAuth(<ThirdPartyAuth authGoal="login" />, { systemConfig: undefined });
    expect(container.querySelector("button")).toBeNull();
    expect(screen.queryByText(/Sign in with/)).not.toBeInTheDocument();
  });

  authTest("each provider is a button labelled with its name; registering says 'Sign up'", () => {
    const { unmount } = renderAuth(<ThirdPartyAuth authGoal="login" />, { systemConfig: configWith(GITHUB, GOOGLE) });
    expect(screen.getByRole("button", { name: /Sign in with GitHub/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign in with Google/ })).toBeInTheDocument();
    unmount();
    renderAuth(<ThirdPartyAuth authGoal="register" />, { systemConfig: configWith(GITHUB) });
    expect(screen.getByRole("button", { name: /Sign up with GitHub/ })).toBeInTheDocument();
  });

  authTest("the label formatter decides the provider name in the label", () => {
    renderAuth(<ThirdPartyAuth authGoal="bind" labelFormatter={(name) => `<${name}>`} />, {
      systemConfig: configWith(GITHUB),
    });
    expect(screen.getByRole("button", { name: /Sign in with <GitHub>/ })).toBeInTheDocument();
  });

  authTest("a provider without an icon shows its logo image; one with an icon does not", () => {
    renderAuth(<ThirdPartyAuth authGoal="login" />, { systemConfig: configWith(GITHUB) });
    const logo = screen.getByTitle("GitHub") as HTMLImageElement;
    expect(logo.getAttribute("src")).toBe("github.svg");
    expect(logo.getAttribute("alt")).toBe("GitHub");
  });

  authTest("a provider with an icon draws the icon in place of the logo", () => {
    renderAuth(<ThirdPartyAuth authGoal="login" />, {
      systemConfig: configWith(makeProvider({ icon: "https://cdn.example/acme.png", name: "Acme" })),
    });
    expect(screen.queryByTitle("Acme")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign in with Acme/ })).toBeInTheDocument();
  });

  authTest("only the provider named by the auto-jump source is drawn, as a loading indicator that has already started the jump", () => {
    stubLocation({ origin: ORIGIN });
    spyHistory();
    renderAuth(<ThirdPartyAuth authGoal="login" autoJumpSource="GOOGLE" />, {
      systemConfig: configWith(GITHUB, GOOGLE),
    });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(storedParams()?.sourceType).toBe("GOOGLE");
  });
});

describe("ThirdPartyAuth: the 'or' divider", () => {
  const dividerShown = () => !!screen.queryByText("or");

  const cases: Array<[string, "login" | "register" | "bind", Record<string, string>, boolean, boolean]> = [
    ["login with e-mail sign-in on", "login", EMAIL_ENABLED, true, true],
    ["login with the e-mail sign-in turned off on the server", "login", { LOWCODER_EMAIL_AUTH_ENABLED: "false" }, true, false],
    ["login with the form login turned off in the config", "login", EMAIL_ENABLED, false, false],
    ["register with sign-in and sign-up on", "register", EMAIL_ENABLED, true, true],
    ["register with sign-up turned off", "register", { ...EMAIL_ENABLED, LOWCODER_EMAIL_SIGNUP_ENABLED: "false" }, true, false],
    ["bind never separates", "bind", EMAIL_ENABLED, true, false],
  ];
  for (const [name, goal, settings, formLogin, shown] of cases) {
    authTest(`${name}: divider ${shown ? "shown" : "not shown"}`, () => {
      renderAuth(<ThirdPartyAuth authGoal={goal} />, {
        systemConfig: makeSystemConfig({ form: { enableRegister: true, enableLogin: formLogin, type: "EMAIL" }, authConfigs: [GITHUB] }),
        serverSettings: settings,
      });
      expect(dividerShown()).toBe(shown);
    });
  }

  authTest("there is no divider when no provider is configured", () => {
    renderAuth(<ThirdPartyAuth authGoal="login" />, { systemConfig: configWith(), serverSettings: EMAIL_ENABLED });
    expect(dividerShown()).toBe(false);
  });
});

describe("ThirdPartyAuth: the terms checkbox", () => {
  authTest("it is shown only when the form login is off, and unchecking it disables the provider buttons", () => {
    const { unmount } = renderAuth(<ThirdPartyAuth authGoal="login" />, { systemConfig: configWith(GITHUB) });
    expect(screen.queryByTestId("agree-terms-checkbox")).not.toBeInTheDocument();
    unmount();

    renderAuth(<ThirdPartyAuth authGoal="login" />, {
      systemConfig: makeSystemConfig({ form: { enableRegister: false, enableLogin: false, type: "EMAIL" }, authConfigs: [GITHUB] }),
    });
    const button = screen.getByRole("button", { name: /Sign in with GitHub/ });
    expect(button).toBeEnabled();
    fireEvent.click(screen.getByTestId("agree-terms-checkbox"));
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByTestId("agree-terms-checkbox"));
    expect(button).toBeEnabled();
  });
});

describe("ThirdPartyAuth: choosing a provider", () => {
  authTest("an OAuth provider sends the browser to its address with the state, the redirect address and the client id, and keeps the state in the session", () => {
    cleanSessionStorage();
    saveAuthSearchParams({ redirectUrl: encodeURIComponent("/after"), loginType: null });
    const location = stubLocation({ origin: ORIGIN });
    renderAuth(<ThirdPartyAuth authGoal="login" invitationId="inv-1" invitedOrganizationId="org-9" />, {
      systemConfig: configWith(GITHUB),
    });

    fireEvent.click(screen.getByRole("button", { name: /Sign in with GitHub/ }));

    const stored = storedParams();
    expect(stored).toMatchObject({
      authGoal: "login",
      authType: "OAUTH2",
      sourceType: "GITHUB",
      afterLoginRedirect: "/after",
      invitationId: "inv-1",
      invitedOrganizationId: "org-9",
      authId: "cfg-github",
    });
    const redirect = encodeURIComponent(`${ORIGIN}/user/auth/oauth/redirect`);
    console.log("[thirdPartyAuth] assigned", JSON.stringify(location.assigned()));
    expect(location.assigned()).toEqual([
      `https://github.example/authorize?state=${stored.state}&redirect=${redirect}&client=client-1`,
    ]);
  });

  authTest("an LDAP provider opens its own page inside the app with the saved destination in the query", () => {
    cleanSessionStorage();
    saveAuthSearchParams({ redirectUrl: "%2Fapps", loginType: null });
    stubLocation({ origin: ORIGIN });
    const { push } = spyHistory();
    renderAuth(<ThirdPartyAuth authGoal="login" />, {
      systemConfig: configWith(makeProvider({ authType: "LDAP", name: "Corp LDAP", url: "/ldap/login", sourceType: "LDAP" })),
    });

    fireEvent.click(screen.getByRole("button", { name: /Sign in with Corp LDAP/ }));

    expect(push.mock.calls).toEqual([[{ pathname: "/ldap/login", search: "?redirectUrl=/apps", state: { autoJump: false } }]]);
  });

  authTest("an LDAP provider without a saved destination has an empty query", () => {
    stubLocation({ origin: ORIGIN });
    const { push } = spyHistory();
    renderAuth(<ThirdPartyAuth authGoal="login" />, {
      systemConfig: configWith(makeProvider({ authType: "LDAP", name: "Corp LDAP", url: "/ldap/login", sourceType: "LDAP" })),
    });
    fireEvent.click(screen.getByRole("button", { name: /Sign in with Corp LDAP/ }));
    expect(push.mock.calls[0][0]).toMatchObject({ pathname: "/ldap/login", search: "" });
  });

  authTest("a route-link provider opens its page with the OAuth request in the navigation state", () => {
    const location = stubLocation({ origin: ORIGIN });
    const { push } = spyHistory();
    renderAuth(<ThirdPartyAuth authGoal="register" />, {
      systemConfig: configWith(makeProvider({ routeLink: true, url: "/qr/login", agentId: "agent-1", sourceType: "WECOM" })),
    });

    fireEvent.click(screen.getByRole("button", { name: /Sign up with GitHub/ }));

    const stored = storedParams();
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0][0]).toEqual({
      pathname: "/qr/login",
      state: {
        sourceType: "WECOM",
        appId: "client-1",
        redirectUri: encodeURIComponent(`${ORIGIN}/user/auth/oauth/redirect`),
        state: stored.state,
        agentId: "agent-1",
        authGoal: "register",
        autoJump: false,
      },
    });
    expect(location.assigned()).toEqual([]);
  });

  authTest("a route-link provider without a client id shows an error and goes nowhere", () => {
    const location = stubLocation({ origin: ORIGIN });
    const { push } = spyHistory();
    const view = renderAuth(<ThirdPartyAuth authGoal="login" />, {
      systemConfig: configWith(makeProvider({ routeLink: true, url: "/qr/login", clientId: undefined })),
    });

    fireEvent.click(screen.getByRole("button", { name: /Sign in with GitHub/ }));

    expect(view.messages.error).toHaveBeenCalledWith(trans("userAuth.invalidThirdPartyParam"));
    expect(push).not.toHaveBeenCalled();
    expect(location.assigned()).toEqual([]);
  });

  authTest("with an auto-jump source the jump is the click that nobody makes", () => {
    const location = stubLocation({ origin: ORIGIN });
    renderAuth(<ThirdPartyAuth authGoal="login" autoJumpSource="GITHUB" />, { systemConfig: configWith(GITHUB, GOOGLE) });
    const stored = storedParams();
    expect(stored.sourceType).toBe("GITHUB");
    expect(location.assigned()).toHaveLength(1);
    expect(location.assigned()[0]).toContain("github.example");
  });
});
