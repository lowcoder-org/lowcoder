import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { failure, rejection, stubApi, axiosError } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { renderSettingPage, SETTING_TIMEOUT_MS } from "test/settingAdmin/settingAdmin.test.helpers";
import { AuthType } from "../idSourceConstants";
import GeneralOAuthForm from "./GeneralOAuthForm";

const SAVE_URL = "/auth/config";
const CLIENT_ID = "client-123";
const CLIENT_SECRET = "s3cret";
const KEYCLOAK_BASE_URL = "https://sso.example.com";
const KEYCLOAK_REALM = "lowcoder";
const KEYCLOAK_SCOPE = "openid profile";
const SAVE_BUTTON = "Save";
const CANCEL_BUTTON = "Cancel";
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const REJECTED_RESPONSE = { success: false, code: 5, message: "client id already used", data: false };

const placeholder = (label: string) => trans("idSource.formPlaceholder", { label });

function renderForm(authType: AuthType | undefined = AuthType.Google) {
  const onSave = jest.fn();
  const onCancel = jest.fn();
  const rendered = renderSettingPage(<GeneralOAuthForm authType={authType as AuthType} onSave={onSave} onCancel={onCancel} />);
  return { onSave, onCancel, ...rendered };
}

describe("GeneralOAuthForm", () => {
  it.each([
    [AuthType.Google, ["Client ID", "Client secret"]],
    [AuthType.KeyCloak, ["Client ID", "Client secret", "Base URL", "Realm", "Scope"]],
    [AuthType.Ory, ["Client ID", "Client secret", "Base URL", "Scope"]],
  ])(
    "asks for exactly the fields of the %s provider",
    (authType, labels) => {
      renderForm(authType);

      const inputs = screen.getAllByRole("textbox").map((input) => input.getAttribute("placeholder"));
      const secretInput = document.querySelector("input[type=password]");
      expect(secretInput).toHaveAttribute("placeholder", trans("idSource.encryptedServer"));
      expect(inputs).toEqual(labels.filter((label) => label !== "Client secret").map(placeholder));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "falls back to the client id and secret fields for a provider type it has no form for",
    () => {
      renderForm(undefined);

      expect(screen.getAllByRole("textbox").map((input) => input.getAttribute("placeholder"))).toEqual([placeholder("Client ID")]);
      expect(document.querySelector("input[type=password]")).not.toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "saves the entered values with the provider type and registration enabled, then reports it",
    async () => {
      const api = stubApi({ post: { [SAVE_URL]: OK_RESPONSE } });
      const user = setupUser();
      const { onSave, messages } = renderForm(AuthType.KeyCloak);

      await user.type(screen.getByPlaceholderText(placeholder("Client ID")), CLIENT_ID);
      await user.type(document.querySelector("input[type=password]") as HTMLElement, CLIENT_SECRET);
      await user.type(screen.getByPlaceholderText(placeholder("Base URL")), KEYCLOAK_BASE_URL);
      await user.type(screen.getByPlaceholderText(placeholder("Realm")), KEYCLOAK_REALM);
      await user.type(screen.getByPlaceholderText(placeholder("Scope")), KEYCLOAK_SCOPE);
      await user.click(screen.getByRole("button", { name: SAVE_BUTTON }));

      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
      expect(api.callsTo("post", SAVE_URL)).toHaveLength(1);
      expect(api.callsTo("post", SAVE_URL)[0].body).toEqual({
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        baseUrl: KEYCLOAK_BASE_URL,
        realm: KEYCLOAK_REALM,
        scope: KEYCLOAK_SCOPE,
        authType: AuthType.KeyCloak,
        enableRegister: true,
      });
      expect(messages.success).toHaveBeenCalledWith(trans("idSource.saveSuccess"));
      expect(messages.error).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "cancels through the callback without saving",
    async () => {
      const api = stubApi({});
      const user = setupUser();
      const { onCancel, onSave } = renderForm();

      await user.click(screen.getByRole("button", { name: CANCEL_BUTTON }));

      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onSave).not.toHaveBeenCalled();
      expect(api.calls()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  describe("when the server refuses or fails the save", () => {
    async function submitFilledForm(answer: Parameters<typeof stubApi>[0]) {
      stubApi(answer);
      const user = setupUser();
      const form = renderForm(AuthType.Google);
      await user.type(screen.getByPlaceholderText(placeholder("Client ID")), CLIENT_ID);
      await user.type(document.querySelector("input[type=password]") as HTMLElement, CLIENT_SECRET);
      await user.click(screen.getByRole("button", { name: SAVE_BUTTON }));
      return form;
    }

    it(
      "shows the server's message instead of the success message (a refused save)",
      async () => {
        const { messages } = await submitFilledForm({ post: { [SAVE_URL]: REJECTED_RESPONSE } });

        await waitFor(() => expect(messages.error).toHaveBeenCalledWith(REJECTED_RESPONSE.message));
        expect(messages.success).not.toHaveBeenCalled();
      },
      SETTING_TIMEOUT_MS
    );

    it(
      "shows the transport error message (a failed request)",
      async () => {
        const { messages } = await submitFilledForm({ post: { [SAVE_URL]: rejection(new Error("network down")) } });

        await waitFor(() => expect(messages.error).toHaveBeenCalledWith("network down"));
        expect(messages.success).not.toHaveBeenCalled();
      },
      SETTING_TIMEOUT_MS
    );

    it(
      "restores the save button after the failed request",
      async () => {
        const { messages } = await submitFilledForm({ post: { [SAVE_URL]: failure(axiosError(400, REJECTED_RESPONSE)) } });

        await waitFor(() => expect(messages.error).toHaveBeenCalled());
        await waitFor(() => expect(screen.getByRole("button", { name: SAVE_BUTTON })).not.toHaveClass("ant-btn-loading"));
      },
      SETTING_TIMEOUT_MS
    );
  });

  // COV-DEF-401: GeneralOAuthForm tells its parent the save is done (and the parent closes the dialog and reloads the list)
  // even when the save failed (plans/coverage-defects.md). The sibling GenericOAuthForm calls onSave only after a valid response.
  describe("a failed save", () => {
    let onSave: jest.Mock;
    let errorShown: jest.SpyInstance;
    beforeEach(async () => {
      stubApi({ post: { [SAVE_URL]: REJECTED_RESPONSE } });
      const user = setupUser();
      const form = renderForm(AuthType.Google);
      onSave = form.onSave;
      errorShown = form.messages.error;
      await user.type(screen.getByPlaceholderText(placeholder("Client ID")), CLIENT_ID);
      await user.type(document.querySelector("input[type=password]") as HTMLElement, CLIENT_SECRET);
      await user.click(screen.getByRole("button", { name: SAVE_BUTTON }));
      await waitFor(() => expect(errorShown).toHaveBeenCalledWith(REJECTED_RESPONSE.message));
    }, SETTING_TIMEOUT_MS);

    it("is shown to the user as an error (precondition, holds before and after a fix)", () => {
      expect(errorShown).toHaveBeenCalledTimes(1);
    });

    it.failing("COV-DEF-401 keeps the create dialog open: the parent is not told the save succeeded", () => {
      expect(onSave).not.toHaveBeenCalled();
    });
  });

});
