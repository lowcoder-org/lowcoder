import { screen, waitFor } from "@testing-library/react";
import { Redirect, Route, Switch } from "react-router-dom";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ADMIN_AUTH_URL, AUTH_FORGOT_PASSWORD_URL, AUTH_LOGIN_URL, AUTH_REGISTER_URL, USER_AUTH_URL } from "constants/routesURL";
import { trans } from "i18n";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authTest,
  cleanSessionStorage,
  makeSystemConfig,
  ORG_ID,
  OTHER_ORG_ID,
  renderAuth,
  spyHistory,
  USER_EMAIL,
  USER_PASSWORD,
} from "test/authDatasource/authDatasource.test.helpers";
import { saveAuthSearchParams, loadAuthSearchParams } from "./authUtils";
import UserAuth from "./index";

const EMAIL_SETTINGS = { LOWCODER_EMAIL_AUTH_ENABLED: "true", LOWCODER_EMAIL_SIGNUP_ENABLED: "true" };
const EMAIL_PLACEHOLDER = trans("userAuth.inputEmail");
const mounted = (ui: JSX.Element = <UserAuth />) => (
  <Route path={["/org/:orgId/auth", USER_AUTH_URL, ADMIN_AUTH_URL]}>{ui}</Route>
);
const brandingPayloads = (view: ReturnType<typeof renderAuth>) =>
  view.actionsOfType(ReduxActionTypes.FETCH_BRANDING_SETTING).map((action) => action.payload);
const configPayloads = (view: ReturnType<typeof renderAuth>) =>
  view.actionsOfType(ReduxActionTypes.FETCH_SYS_CONFIG_INIT).map((action) => action.payload);

describe("UserAuth routes", () => {
  authTest("the bare auth address leads to the sign-in page", async () => {
    stubApi();
    renderAuth(mounted(), { withoutContext: true, systemConfig: makeSystemConfig(), serverSettings: EMAIL_SETTINGS, route: USER_AUTH_URL });
    expect(await screen.findByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
  });

  const pages: Array<[string, string, () => unknown]> = [
    ["the registration page", AUTH_REGISTER_URL, () => screen.getByPlaceholderText(trans("password.conformPlaceholder"))],
    ["the forgotten password page", AUTH_FORGOT_PASSWORD_URL, () => screen.getByText(trans("userAuth.forgotPasswordInfo"))],
  ];
  for (const [name, route, find] of pages) {
    authTest(`${name} is served at its address`, () => {
      stubApi();
      renderAuth(mounted(), { withoutContext: true, systemConfig: makeSystemConfig(), serverSettings: EMAIL_SETTINGS, route });
      expect(find()).toBeTruthy();
    });
  }

  authTest("the admin address serves the classic sign-in for the super admin", () => {
    stubApi();
    renderAuth(mounted(), { withoutContext: true, systemConfig: makeSystemConfig(), serverSettings: EMAIL_SETTINGS, route: ADMIN_AUTH_URL });
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Please enter your password")).toBeInTheDocument();
  });
});

describe("UserAuth: configuration and branding", () => {
  authTest("without a workspace the global branding is requested and no configuration is", () => {
    stubApi();
    const view = renderAuth(mounted(), { withoutContext: true, systemConfig: makeSystemConfig(), serverSettings: EMAIL_SETTINGS, route: AUTH_LOGIN_URL });
    expect(brandingPayloads(view)).toEqual([{ orgId: "" }]);
    expect(configPayloads(view)).toEqual([]);
  });

  authTest("under a workspace address the workspace's configuration and branding (with the global one as fallback) are requested", () => {
    stubApi();
    const view = renderAuth(mounted(), {
      withoutContext: true,
      systemConfig: makeSystemConfig(),
      serverSettings: EMAIL_SETTINGS,
      route: `/org/${ORG_ID}/auth/login`,
    });
    expect(configPayloads(view)).toEqual([{ orgId: ORG_ID }]);
    expect(brandingPayloads(view)).toEqual([{ orgId: ORG_ID, fallbackToGlobal: true }]);
  });

  authTest("a workspace page waits with a loading screen until its configuration has arrived", () => {
    stubApi();
    renderAuth(mounted(), { withoutContext: true, systemConfig: undefined, route: `/org/${ORG_ID}/auth/login` });
    expect(screen.queryByPlaceholderText(EMAIL_PLACEHOLDER)).not.toBeInTheDocument();
  });

  authTest("a page without a workspace does not wait for a configuration", () => {
    stubApi();
    renderAuth(mounted(), { withoutContext: true, systemConfig: undefined, route: AUTH_LOGIN_URL });
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
  });
});

describe("UserAuth: what the pages receive", () => {
  authTest("an invitation in the navigation state decides the workspace and greets the invited user", () => {
    stubApi();
    const inviteInfo = { invitationId: "inv-1", invitedOrganizationId: OTHER_ORG_ID, createUserName: "Carol" };
    const view = renderAuth(
      <Switch>
        <Route exact path="/start">
          <Redirect to={{ pathname: AUTH_LOGIN_URL, state: { inviteInfo } }} />
        </Route>
        {mounted()}
      </Switch>,
      { withoutContext: true, systemConfig: makeSystemConfig(), serverSettings: EMAIL_SETTINGS, route: "/start" }
    );
    expect(configPayloads(view)).toEqual([{ orgId: OTHER_ORG_ID }]);
    expect(brandingPayloads(view)).toEqual([{ orgId: OTHER_ORG_ID, fallbackToGlobal: true }]);
    expect(screen.getByText(trans("userAuth.inviteWelcomeTitle", { username: "Carol" }))).toBeInTheDocument();
  });

  authTest("a page that signs the user in makes the shell fetch the user again and forget the saved destination", async () => {
    const user = setupUser();
    spyHistory();
    stubApi({ post: { "/auth/form/login": { success: true, code: 1 } } });
    cleanSessionStorage();
    saveAuthSearchParams({ redirectUrl: "", loginType: null });
    const view = renderAuth(mounted(), {
      withoutContext: true,
      systemConfig: makeSystemConfig(),
      serverSettings: EMAIL_SETTINGS,
      route: ADMIN_AUTH_URL,
    });
    expect(loadAuthSearchParams()).not.toBeNull();

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.type(screen.getByPlaceholderText("Please enter your password"), USER_PASSWORD);
    await user.click(screen.getByRole("button", { name: trans("userAuth.login") }));

    await waitFor(() => expect(view.actionsOfType(ReduxActionTypes.FETCH_USER_INIT)).toHaveLength(1));
    expect(loadAuthSearchParams()).toBeNull();
  });
});
