import { screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { AUTH_LOGIN_URL, AUTH_RESET_PASSWORD_URL } from "constants/routesURL";
import { trans } from "i18n";
import { axiosError, failure, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  authFailing,
  authTest,
  ORG_ID,
  renderAuth,
  signedInUser,
  silenceConsole,
  USER_EMAIL,
  USER_PASSWORD,
} from "test/authDatasource/authDatasource.test.helpers";
import ResetPassword from "./resetPassword";

const RESET_URL = "/users/reset-lost-password";
const TOKEN = "tok-123";
const ROUTE = `${AUTH_RESET_PASSWORD_URL}?token=${TOKEN}`;
const EMAIL_PLACEHOLDER = trans("userAuth.inputEmail");
const NEW_PASSWORD_PLACEHOLDER = trans("password.placeholder");
const CONFIRM_PLACEHOLDER = trans("password.conformPlaceholder");
const SUBMIT = trans("button.submit");
const submitButton = () => screen.getByRole("button", { name: SUBMIT });

async function fillForm(user: ReturnType<typeof setupUser>, password = USER_PASSWORD, confirm = password) {
  await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
  await user.type(screen.getByPlaceholderText(NEW_PASSWORD_PLACEHOLDER), password);
  await user.type(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER), confirm);
}

describe("ResetPassword", () => {
  authTest("Submit stays disabled until a valid address and a matching, valid password pair are typed", async () => {
    const user = setupUser();
    renderAuth(<ResetPassword />, { route: ROUTE });
    expect(submitButton()).toBeDisabled();

    await fillForm(user, "weak", "weak");
    expect(submitButton()).toBeDisabled();
    expect(screen.getByText(new RegExp(trans("userAuth.passwordCheckLength", { min: 8 })))).toBeInTheDocument();

    await user.clear(screen.getByPlaceholderText(NEW_PASSWORD_PLACEHOLDER));
    await user.clear(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER));
    await user.type(screen.getByPlaceholderText(NEW_PASSWORD_PLACEHOLDER), USER_PASSWORD);
    await user.type(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER), USER_PASSWORD);
    expect(submitButton()).toBeEnabled();
  });

  authTest("the token of the link, the address and the new password are sent, and the success message is shown", async () => {
    const user = setupUser();
    const api = stubApi({ post: { [RESET_URL]: { success: true } } });
    const view = renderAuth(<ResetPassword />, { route: ROUTE });

    await fillForm(user);
    await user.click(submitButton());

    await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith(trans("userAuth.resetLostPasswordSuccess")));
    expect(api.callsTo("post", RESET_URL).map((call) => call.body)).toEqual([
      { token: TOKEN, userEmail: USER_EMAIL, newPassword: USER_PASSWORD },
    ]);
  });

  authTest("a failing request shows the generic error and no success message", async () => {
    const user = setupUser();
    silenceConsole("error");
    stubApi({ post: { [RESET_URL]: rejection(new Error("expired")) } });
    const view = renderAuth(<ResetPassword />, { route: ROUTE });
    await fillForm(user);
    await user.click(submitButton());
    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(trans("userAuth.forgotPasswordError")));
    expect(view.messages.success).not.toHaveBeenCalled();
  });

  describe("when the server answers with a rejection status that the interceptor resolves", () => {
    let api: ReturnType<typeof stubApi>;
    let view: ReturnType<typeof renderAuth>;

    beforeEach(async () => {
      const user = setupUser();
      api = stubApi({ post: { [RESET_URL]: failure(axiosError(400, { success: false, message: "token expired" })) } });
      view = renderAuth(<ResetPassword />, { route: ROUTE });
      await fillForm(user);
      await user.click(submitButton());
      await waitFor(() => expect(api.callsTo("post", RESET_URL)).toHaveLength(1));
      await waitFor(() => expect(submitButton()).toBeEnabled());
    });

    authTest("precondition: the request was made once and the page claims no success", () => {
      expect(api.callsTo("post", RESET_URL)[0].body).toMatchObject({ token: TOKEN, userEmail: USER_EMAIL });
      expect(view.messages.success).not.toHaveBeenCalled();
    });

    // COV-DEF-554: forgot and reset password stay silent for an answer that is neither a success nor a rejection (plans/coverage-defects.md)
    authFailing("COV-DEF-554 tells the user that something went wrong, for a reset as for a forgotten password", () => {
      expect(view.messages.error).toHaveBeenCalledWith(trans("userAuth.forgotPasswordError"));
    });
  });

  authTest("the link back to the sign-in page is the plain one, or the workspace's under a workspace address", () => {
    const { unmount } = renderAuth(<ResetPassword />, { route: ROUTE });
    expect(screen.getByRole("link", { name: trans("userAuth.userLogin") }).getAttribute("href")).toBe(AUTH_LOGIN_URL);
    unmount();
    renderAuth(
      <Route path="/org/:orgId/auth/reset-password">
        <ResetPassword />
      </Route>,
      { route: `/org/${ORG_ID}/auth/reset-password?token=${TOKEN}` }
    );
    expect(screen.getByRole("link", { name: trans("userAuth.userLogin") }).getAttribute("href")).toBe(`/org/${ORG_ID}/auth/login`);
  });

  authTest("a signed-in user is turned away from the page", () => {
    renderAuth(<ResetPassword />, { route: ROUTE, user: signedInUser() });
    expect(screen.queryByPlaceholderText(EMAIL_PLACEHOLDER)).not.toBeInTheDocument();
  });
});
