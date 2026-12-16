import { screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { AUTH_LOGIN_URL } from "constants/routesURL";
import { trans } from "i18n";
import { axiosError, failure, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { authFailing, authTest, ORG_ID, renderAuth, signedInUser, silenceConsole, USER_EMAIL } from "test/authDatasource/authDatasource.test.helpers";
import ForgotPassword from "./forgotPassword";

const FORGOT_URL = "/users/lost-password";
const EMAIL_PLACEHOLDER = trans("userAuth.inputEmail");
const SUBMIT = trans("button.submit");
const submitButton = () => screen.getByRole("button", { name: SUBMIT });

describe("ForgotPassword", () => {
  authTest("the explanation and the form are shown, and Submit waits for a valid address", async () => {
    const user = setupUser();
    renderAuth(<ForgotPassword />);
    expect(screen.getByText(trans("userAuth.forgotPasswordInfo"))).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), "alice@");
    expect(screen.getByText(trans("userAuth.inputValidEmail"))).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), "example.com");
    expect(submitButton()).toBeEnabled();
  });

  authTest("a valid address is sent to the server, which answers with the 'check your e-mail' message", async () => {
    const user = setupUser();
    const api = stubApi({ post: { [FORGOT_URL]: { success: true } } });
    const view = renderAuth(<ForgotPassword />);

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.click(submitButton());

    await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith(trans("userAuth.forgotPasswordSuccess")));
    expect(api.callsTo("post", FORGOT_URL).map((call) => call.body)).toEqual([{ userEmail: USER_EMAIL }]);
    await waitFor(() => expect(submitButton()).toBeEnabled());
  });

  authTest("a failing request shows the generic error and no success message", async () => {
    const user = setupUser();
    silenceConsole("error");
    stubApi({ post: { [FORGOT_URL]: rejection(new Error("offline")) } });
    const view = renderAuth(<ForgotPassword />);

    await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
    await user.click(submitButton());

    await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(trans("userAuth.forgotPasswordError")));
    expect(view.messages.success).not.toHaveBeenCalled();
  });

  describe("when the server answers with a rejection status that the interceptor resolves", () => {
    let api: ReturnType<typeof stubApi>;
    let view: ReturnType<typeof renderAuth>;

    beforeEach(async () => {
      const user = setupUser();
      api = stubApi({ post: { [FORGOT_URL]: failure(axiosError(400, { success: false, message: "bad request" })) } });
      view = renderAuth(<ForgotPassword />);
      await user.type(screen.getByPlaceholderText(EMAIL_PLACEHOLDER), USER_EMAIL);
      await user.click(submitButton());
      await waitFor(() => expect(api.callsTo("post", FORGOT_URL)).toHaveLength(1));
      await waitFor(() => expect(submitButton()).toBeEnabled());
    });

    authTest("precondition: the request was made once and the page claims no success", () => {
      expect(api.callsTo("post", FORGOT_URL).map((call) => call.body)).toEqual([{ userEmail: USER_EMAIL }]);
      expect(view.messages.success).not.toHaveBeenCalled();
    });

    // COV-DEF-554: forgot and reset password stay silent for an answer that is neither a success nor a rejection (plans/coverage-defects.md)
    authFailing("COV-DEF-554 tells the user that something went wrong", () => {
      expect(view.messages.error).toHaveBeenCalledWith(trans("userAuth.forgotPasswordError"));
    });
  });

  authTest("the link back to the sign-in page is the plain one, or the workspace's under a workspace address", () => {
    const { unmount } = renderAuth(<ForgotPassword />);
    expect(screen.getByRole("link", { name: trans("userAuth.userLogin") }).getAttribute("href")).toBe(AUTH_LOGIN_URL);
    unmount();
    renderAuth(
      <Route path="/org/:orgId/auth/forgot-password">
        <ForgotPassword />
      </Route>,
      { route: `/org/${ORG_ID}/auth/forgot-password` }
    );
    expect(screen.getByRole("link", { name: trans("userAuth.userLogin") }).getAttribute("href")).toBe(`/org/${ORG_ID}/auth/login`);
  });

  authTest("a signed-in user is turned away from the page", () => {
    renderAuth(<ForgotPassword />, { user: signedInUser() });
    expect(screen.queryByPlaceholderText(EMAIL_PLACEHOLDER)).not.toBeInTheDocument();
  });
});
