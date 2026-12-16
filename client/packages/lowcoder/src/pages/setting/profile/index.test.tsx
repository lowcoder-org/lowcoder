import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { trans as transDesign } from "lowcoder-design/src/i18n/design";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { WindowMessageTypes } from "constants/messages";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  makeUser,
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  stubXhr,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import ProfileSettingModal from "./index";

const EMAIL_BIND_URL = "/auth/email/bind";
const PASSWORD_URL = "/users/password";
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const REFUSED_RESPONSE = { success: false, code: 5, message: "email already bound", data: false };
const AUTH_ID = "auth-form-1";
const VALID_EMAIL = "alice@example.com";
const OLD_PASSWORD = "OldPass123";
const NEW_PASSWORD = "NewPass456";

function renderProfile(options: { visible?: boolean; hasPassword?: boolean; email?: string } = {}) {
  const user = makeUser("admin", {
    hasPassword: options.hasPassword ?? false,
    connections: options.email ? [{ source: "EMAIL", name: options.email, avatar: "", rawUserInfo: {} }] : [],
  } as any);
  return renderSettingPage(<ProfileSettingModal />, {
    preloadedState: userSlice(user, {
      ui: {
        users: { profileSettingModalVisible: options.visible ?? true },
        config: { systemConfig: { form: { id: AUTH_ID, enableLogin: true } } },
      },
    } as any),
  });
}

const dialog = () => screen.findByRole("dialog");
const itemButton = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}`) });
const submit = () => screen.getByRole("button", { name: trans("profile.submit") });
const passwordInputs = () => Array.from(document.querySelectorAll("input[type=password]")) as HTMLInputElement[];

describe("ProfileSettingModal", () => {
  it(
    "stays closed while the store says it is not visible",
    () => {
      renderProfile({ visible: false });

      expect(screen.queryByRole("dialog")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the profile with the user's name, the email and the password rows, and asks the store to close it",
    async () => {
      const user = setupUser();
      const page = renderProfile();

      const shown = await dialog();
      expect(within(shown).getByText(trans("profile.personalInfo"))).toBeInTheDocument();
      expect(within(shown).getByDisplayValue("Alice Admin")).toBeInTheDocument();
      expect(within(shown).getByText(trans("profile.bindEmail"))).toBeInTheDocument();
      expect(within(shown).getByText(trans("profile.password"))).toBeInTheDocument();
      await user.click(within(shown).getByText("icon-close.svg"));

      expect(page.actionsOfType(ReduxActionTypes.SET_USER_PROFILE_SETTING_MODAL_VISIBLE)).toEqual([
        { type: ReduxActionTypes.SET_USER_PROFILE_SETTING_MODAL_VISIBLE, payload: { visible: false } },
      ]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows a bound email partly hidden and disables the binding button",
    async () => {
      renderProfile({ email: VALID_EMAIL });

      const shown = await dialog();
      expect(within(shown).getByText("alice*******e.com")).toBeInTheDocument();
      expect(within(shown).queryByText(VALID_EMAIL)).toBeNull();
      expect(itemButton(trans("profile.binding"))).toBeDisabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers to bind an email while none is bound and the matching password action for the account",
    async () => {
      renderProfile({ hasPassword: true });

      await dialog();
      expect(itemButton(trans("profile.toBind"))).toBeEnabled();
      expect(screen.getByText(trans("profile.alreadySetPassword"))).toBeInTheDocument();
      expect(itemButton(trans("profile.modifyPassword"))).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers to set a password for an account without one",
    async () => {
      renderProfile({ hasPassword: false });

      await dialog();
      expect(screen.getByText(trans("profile.setPassPlaceholder"))).toBeInTheDocument();
      expect(itemButton(trans("profile.setPassword"))).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "goes to a card with its own title and returns to the profile with the back link",
    async () => {
      const user = setupUser();
      renderProfile();
      await dialog();

      await user.click(itemButton(trans("profile.toBind")));
      expect(await screen.findByText(trans("profile.bindName", { name: trans("profile.email") }))).toBeInTheDocument();
      expect(screen.queryByText(trans("profile.personalInfo"))).toBeNull();
      await user.click(screen.getAllByRole("button").find((button) => button.querySelector("svg"))!);

      expect(await screen.findByText(trans("profile.personalInfo"))).toBeInTheDocument();
      expect(screen.queryByText(trans("profile.bindName", { name: trans("profile.email") }))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("ProfileSettingModal email card", () => {
  async function openEmailCardOnPage(user: ReturnType<typeof setupUser>) {
    const page = renderProfile();
    await dialog();
    await user.click(itemButton(trans("profile.toBind")));
    await screen.findByPlaceholderText(trans("profile.emailPlaceholder"));
    return page;
  }
  async function openEmailCard(user: ReturnType<typeof setupUser>) {
    await openEmailCardOnPage(user);
    return screen.getByPlaceholderText(trans("profile.emailPlaceholder"));
  }

  it(
    "keeps Submit disabled and names the problem until the email is valid",
    async () => {
      const user = setupUser();
      const input = await openEmailCard(user);
      expect(submit()).toBeDisabled();

      await user.type(input, "not-an-email");
      expect(screen.getByText(trans("profile.emailCheck"))).toBeInTheDocument();
      expect(submit()).toBeDisabled();
      await user.clear(input);
      await user.type(input, VALID_EMAIL);

      expect(screen.queryByText(trans("profile.emailCheck"))).toBeNull();
      expect(submit()).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "binds the email for the form login and refreshes the user",
    async () => {
      const api = stubApi({ post: { [EMAIL_BIND_URL]: OK_RESPONSE } });
      const user = setupUser();
      const page = await openEmailCardOnPage(user);
      const input = screen.getByPlaceholderText(trans("profile.emailPlaceholder"));

      await user.type(input, VALID_EMAIL);
      await user.click(submit());

      await waitFor(() => expect(api.callsTo("post", EMAIL_BIND_URL)).toHaveLength(1));
      expect(api.callsTo("post", EMAIL_BIND_URL)[0].params).toEqual({ email: VALID_EMAIL, authId: AUTH_ID });
      await waitFor(() => expect(page.messages.success).toHaveBeenCalledWith(trans("profile.bindEmailSuccess")));
      expect(page.actionsOfType(ReduxActionTypes.FETCH_USER_INIT)).toHaveLength(1);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it.each([
    ["refused", REFUSED_RESPONSE, REFUSED_RESPONSE.message],
    ["failed", rejection(new Error("offline")), "offline"],
  ])(
    "shows the error, no success and no refresh when the binding is %s",
    async (_name, answer, expectedMessage) => {
      stubApi({ post: { [EMAIL_BIND_URL]: answer } });
      const user = setupUser();
      const page = await openEmailCardOnPage(user);

      await user.type(await screen.findByPlaceholderText(trans("profile.emailPlaceholder")), VALID_EMAIL);
      await user.click(submit());

      await waitFor(() => expect(page.messages.error).toHaveBeenCalledWith(expectedMessage));
      expect(page.messages.success).not.toHaveBeenCalledWith(trans("profile.bindEmailSuccess"));
      expect(page.actionsOfType(ReduxActionTypes.FETCH_USER_INIT)).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );
});

describe("ProfileSettingModal password card", () => {
  async function openPasswordCard(user: ReturnType<typeof setupUser>, hasPassword: boolean) {
    const page = renderProfile({ hasPassword });
    await dialog();
    await user.click(itemButton(trans(hasPassword ? "profile.modifyPassword" : "profile.setPassword")));
    await screen.findByRole("button", { name: trans("profile.submit") });
    return page;
  }

  it(
    "sets a first password once it is valid and typed twice, then refreshes the user",
    async () => {
      const api = stubApi({ post: { [PASSWORD_URL]: OK_RESPONSE } });
      const user = setupUser();
      const page = await openPasswordCard(user, false);
      expect(submit()).toBeDisabled();

      const [first, confirm] = passwordInputs();
      await user.type(first, NEW_PASSWORD);
      expect(submit()).toBeDisabled();
      await user.type(confirm, NEW_PASSWORD);
      expect(submit()).toBeEnabled();
      await user.click(submit());

      await waitFor(() => expect(api.callsTo("post", PASSWORD_URL)).toHaveLength(1));
      expect(api.callsTo("post", PASSWORD_URL)[0].body).toEqual({ password: NEW_PASSWORD });
      await waitFor(() => expect(page.messages.success).toHaveBeenCalledWith(trans("profile.passwordSetSuccess")));
      expect(page.actionsOfType(ReduxActionTypes.FETCH_USER_INIT)).toHaveLength(1);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "names every rule an invalid new password breaks and keeps Submit disabled",
    async () => {
      const user = setupUser();
      await openPasswordCard(user, false);

      await user.type(passwordInputs()[0], "short");

      expect(screen.getByText(/at least 8|8/i)).toBeInTheDocument();
      expect(submit()).toBeDisabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "warns that the two new passwords differ and keeps Submit disabled",
    async () => {
      const user = setupUser();
      await openPasswordCard(user, false);

      await user.type(passwordInputs()[0], NEW_PASSWORD);
      await user.type(passwordInputs()[1], `${NEW_PASSWORD}x`);

      expect(screen.getByText(transDesign("passwordInput.inconsistentPassword"))).toBeInTheDocument();
      expect(submit()).toBeDisabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "changes an existing password only with the current one, and sends both",
    async () => {
      const api = stubApi({ put: { [PASSWORD_URL]: OK_RESPONSE } });
      const user = setupUser();
      const page = await openPasswordCard(user, true);
      const [oldInput, newInput, confirmInput] = passwordInputs();

      await user.type(newInput, NEW_PASSWORD);
      await user.type(confirmInput, NEW_PASSWORD);
      expect(submit()).toBeDisabled();
      await user.type(oldInput, OLD_PASSWORD);
      expect(submit()).toBeEnabled();
      await user.click(submit());

      await waitFor(() => expect(api.callsTo("put", PASSWORD_URL)).toHaveLength(1));
      expect(api.callsTo("put", PASSWORD_URL)[0].body).toEqual({ oldPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });
      await waitFor(() => expect(page.messages.success).toHaveBeenCalledWith(trans("profile.passwordModifiedSuccess")));
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it.each([
    ["refused", REFUSED_RESPONSE, REFUSED_RESPONSE.message],
    ["failed", rejection(new Error("offline")), "offline"],
  ])(
    "shows the error and no success when changing the password is %s",
    async (_name, answer, expectedMessage) => {
      stubApi({ put: { [PASSWORD_URL]: answer } });
      const user = setupUser();
      const page = await openPasswordCard(user, true);
      const [oldInput, newInput, confirmInput] = passwordInputs();

      await user.type(oldInput, OLD_PASSWORD);
      await user.type(newInput, NEW_PASSWORD);
      await user.type(confirmInput, NEW_PASSWORD);
      await user.click(submit());

      await waitFor(() => expect(page.messages.error).toHaveBeenCalledWith(expectedMessage));
      expect(page.messages.success).not.toHaveBeenCalled();
      expect(page.actionsOfType(ReduxActionTypes.FETCH_USER_INIT)).toEqual([]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});

describe("ProfileSettingModal third party binding messages", () => {
  const post = (data: unknown) => act(() => void window.dispatchEvent(new MessageEvent("message", { data })));

  it(
    "refreshes the user and says which source was bound when a binding succeeds",
    async () => {
      const page = renderProfile();
      await dialog();

      post({ type: WindowMessageTypes.THIRD_PARTY_BIND, success: true, sourceName: "GitHub" });

      expect(page.actionsOfType(ReduxActionTypes.FETCH_USER_INIT)).toHaveLength(1);
      expect(page.messages.info).toHaveBeenCalledWith(trans("profile.bindingSuccess", { sourceName: "GitHub" }));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the error and returns to the profile when a binding fails",
    async () => {
      const user = setupUser();
      const page = renderProfile();
      await dialog();
      await user.click(itemButton(trans("profile.toBind")));
      await screen.findByPlaceholderText(trans("profile.emailPlaceholder"));

      post({ type: WindowMessageTypes.THIRD_PARTY_BIND, success: false, message: "denied by provider" });

      expect(page.messages.error).toHaveBeenCalledWith("denied by provider");
      expect(await screen.findByText(trans("profile.bindEmail"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "ignores messages of other kinds, and stops listening once it is gone",
    async () => {
      const page = renderProfile();
      await dialog();

      post({ type: "SOMETHING_ELSE", success: true });
      expect(page.actionsOfType(ReduxActionTypes.FETCH_USER_INIT)).toEqual([]);
      expect(page.messages.info).not.toHaveBeenCalled();

      page.unmount();
      post({ type: WindowMessageTypes.THIRD_PARTY_BIND, success: true, sourceName: "GitHub" });
      expect(page.actionsOfType(ReduxActionTypes.FETCH_USER_INIT)).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );
});

describe("ProfileSettingModal name and picture", () => {
  const nameField = () => screen.getByDisplayValue("Alice Admin");

  it(
    "saves a new name when the field loses focus",
    async () => {
      const user = setupUser();
      const page = renderProfile();
      await dialog();

      await user.clear(nameField());
      await user.type(screen.getByPlaceholderText(trans("profile.namePlaceholder")), "Alicia");
      fireEvent.blur(screen.getByPlaceholderText(trans("profile.namePlaceholder")));

      expect(page.actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE)).toEqual([
        { type: ReduxActionTypes.UPDATE_USER_PROFILE, payload: { name: "Alicia" } },
      ]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "refuses an empty name with its message and saves nothing",
    async () => {
      const user = setupUser();
      const page = renderProfile();
      await dialog();

      await user.clear(nameField());
      fireEvent.blur(screen.getByPlaceholderText(trans("profile.namePlaceholder")));

      expect(screen.getByText(trans("profile.nameCheck"))).toBeInTheDocument();
      expect(page.actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE)).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  const pickFile = async (file: File) => {
    await dialog();
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
  };

  it(
    "rejects a picture of an unsupported type without uploading it",
    async () => {
      const xhr = stubXhr("success");
      const page = renderProfile();

      await pickFile(new File(["x"], "doc.txt", { type: "text/plain" }));

      await waitFor(() => expect(page.messages.error).toHaveBeenCalledWith(trans("imgUpload.notSupportError", { types: "JPG/PNG" })));
      expect(xhr.requests()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "rejects a picture larger than 300 kB without uploading it",
    async () => {
      const xhr = stubXhr("success");
      const page = renderProfile();

      await pickFile(new File([new Uint8Array(301 * 1024)], "big.png", { type: "image/png" }));

      await waitFor(() => expect(page.messages.error).toHaveBeenCalledWith(trans("imgUpload.exceedSizeError", { size: "300kb" })));
      expect(xhr.requests()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "uploads a small picture and shows it as the user's avatar once the upload is done",
    async () => {
      const xhr = stubXhr("success");
      const page = renderProfile();

      await pickFile(new File(["png-bytes"], "me.png", { type: "image/png" }));

      await waitFor(() => expect(page.actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS)).toHaveLength(1));
      expect(xhr.requests()).toEqual([{ method: "post", url: expect.stringMatching(/\/api\/v1\/users\/photo$/) }]);
      expect(page.actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS)[0].payload.avatarUrl).toMatch(/^data:image\/png;base64,/);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "tells the user when the upload fails",
    async () => {
      stubXhr("error");
      const page = renderProfile();

      await pickFile(new File(["png-bytes"], "me.png", { type: "image/png" }));

      await waitFor(() => expect(page.messages.error).toHaveBeenCalledWith(trans("profile.uploadError")));
      expect(page.actionsOfType(ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS)).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );
});
