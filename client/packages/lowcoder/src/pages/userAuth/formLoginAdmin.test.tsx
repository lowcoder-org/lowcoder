import { screen, waitFor } from "@testing-library/react";
import { BASE_URL } from "constants/routesURL";
import { trans } from "i18n";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authTest,
  cleanSessionStorage,
  ORG_ID,
  PASSWORD_PLACEHOLDER,
  renderAuth,
  silenceConsole,
  spyHistory,
  stubLocation,
  USER_EMAIL,
  USER_PASSWORD,
} from "test/authDatasource/authDatasource.test.helpers";
import { saveAuthSearchParams } from "./authUtils";
import FormLogin from "./formLoginAdmin";
import LoginAdmin from "./loginAdmin";

const LOGIN_URL = "/auth/form/login";
const ORG_KEY = "lowcoder_login_orgId";
const OK = { success: true, code: 1 };
const ORIGIN = "http://localhost";
const EMAIL_PLACEHOLDER = trans("userAuth.inputEmail");
const SIGN_IN = trans("userAuth.login");

const signInButton = () => screen.getByRole("button", { name: SIGN_IN });

describe("FormLogin (the classic sign-in of the super admin)", () => {
  authTest("the button stays disabled until a valid address and a password are typed", async () => {
    silenceConsole("log");
    const user = setupUser();
    renderAuth(<FormLogin />);
    expect(signInButton()).toBeDisabled();

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), "alice@");
    expect(screen.getByText(trans("userAuth.inputValidEmail"))).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    expect(signInButton()).toBeDisabled();

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), "example.com");
    expect(screen.queryByText(trans("userAuth.inputValidEmail"))).not.toBeInTheDocument();
    expect(signInButton()).toBeEnabled();
  });

  authTest("a phone number is accepted as the account as well", async () => {
    silenceConsole("log");
    const user = setupUser();
    renderAuth(<FormLogin />);
    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), "13812345678");
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    expect(signInButton()).toBeEnabled();
  });

  authTest("signing in posts the account and the password, fetches the user and opens the start page", async () => {
    silenceConsole("log");
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    const { replace } = spyHistory();
    const api = stubApi({ post: { [LOGIN_URL]: OK } });
    const view = renderAuth(<FormLogin />);

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.click(signInButton());

    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalledTimes(1));
    const [request] = api.callsTo("post", LOGIN_URL);
    console.log("[formLoginAdmin] sign-in request", JSON.stringify({ body: request.body, params: request.params }));
    expect(request.body).toEqual({ register: false, loginId: USER_EMAIL, password: USER_PASSWORD, source: "EMAIL" });
    expect(request.params).toEqual({});
    expect(replace.mock.calls).toEqual([[BASE_URL]]);
    expect(localStorage.getItem(ORG_KEY)).toBeNull();
  });

  authTest("a sign-in at a workspace address sends the workspace and remembers it", async () => {
    silenceConsole("log");
    restoreLocalStorageItem(ORG_KEY);
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    spyHistory();
    const api = stubApi({ post: { [LOGIN_URL]: OK } });
    const view = renderAuth(<FormLogin organizationId={ORG_ID} />);

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.click(signInButton());

    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    expect(api.callsTo("post", LOGIN_URL)[0].params).toEqual({ orgId: ORG_ID });
    expect(localStorage.getItem(ORG_KEY)).toBe(ORG_ID);
  });

  authTest("a destination saved by the redirect to the sign-in page is followed after the sign-in", async () => {
    silenceConsole("log");
    const user = setupUser();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    const { replace } = spyHistory();
    stubApi({ post: { [LOGIN_URL]: OK } });
    cleanSessionStorage();
    saveAuthSearchParams({ redirectUrl: encodeURIComponent(`${ORIGIN}/apps/a1`), loginType: null });
    const view = renderAuth(<FormLogin />);

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.click(signInButton());

    await waitFor(() => expect(view.fetchUserAfterAuthSuccess).toHaveBeenCalled());
    expect(replace.mock.calls).toEqual([["/apps/a1"]]);
  });

  authTest("a refused sign-in shows the server's message and does not fetch the user", async () => {
    silenceConsole("log");
    const user = setupUser();
    const { replace } = spyHistory();
    stubApi({ post: { [LOGIN_URL]: { success: false, code: 5, message: "wrong password" } } });
    const view = renderAuth(<FormLogin />);

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.click(signInButton());

    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("wrong password"));
    expect(view.fetchUserAfterAuthSuccess).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    await waitFor(() => expect(signInButton()).toBeEnabled());
  });

  authTest("a request that fails shows the failure message", async () => {
    silenceConsole("log");
    const user = setupUser();
    spyHistory();
    stubApi({ post: { [LOGIN_URL]: rejection(new Error("offline")) } });
    const view = renderAuth(<FormLogin />);

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.click(signInButton());

    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith("offline"));
  });
});

describe("LoginAdmin page", () => {
  authTest("an anonymous visitor sees the heading and the sign-in form", () => {
    silenceConsole("log");
    renderAuth(<LoginAdmin />);
    expect(screen.getByText(trans("userAuth.userLogin"), { selector: "div" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(EMAIL_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: trans("userAuth.poweredByLowcoder") })).toBeInTheDocument();
  });
});
