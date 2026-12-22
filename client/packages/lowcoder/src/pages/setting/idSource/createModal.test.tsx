import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { renderSettingPage, SETTING_FLOW_TIMEOUT_MS, SETTING_TIMEOUT_MS } from "test/settingAdmin/settingAdmin.test.helpers";
import { AuthType } from "./idSourceConstants";
import CreateModal from "./createModal";

const TITLE = "Add OAuth Provider";
const SAVE_URL = "/auth/config";
const CLIENT_ID = "client-1";
const CLIENT_SECRET = "secret-1";
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const SAVE_BUTTON = "Save";
const CANCEL_BUTTON = "Cancel";

function renderModal(options: { visible?: boolean; configured?: AuthType[] } = {}) {
  const closeModal = jest.fn();
  const onConfigCreate = jest.fn();
  const rendered = renderSettingPage(
    <CreateModal
      modalVisible={options.visible ?? true}
      oauthProvidersList={options.configured ?? []}
      closeModal={closeModal}
      onConfigCreate={onConfigCreate}
    />
  );
  return { closeModal, onConfigCreate, ...rendered };
}

const dialog = () => screen.findByRole("dialog");
const optionTexts = () => screen.findAllByRole("option").then((options) => options.map((option) => option.textContent));

async function pickProvider(user: ReturnType<typeof setupUser>, name: string) {
  await user.click(within(await dialog()).getAllByRole("combobox")[0]);
  const options = await screen.findAllByRole("option");
  await user.click(options.find((option) => option.textContent === name)!);
}

describe("CreateModal", () => {
  it(
    "draws nothing while it is not visible",
    () => {
      renderModal({ visible: false });

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByText(TITLE)).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers the providers that are not configured yet, and always the generic one",
    async () => {
      const user = setupUser();
      renderModal({ configured: [AuthType.Github, AuthType.Generic, AuthType.Form] });

      await user.click(within(await dialog()).getAllByRole("combobox")[0]);

      expect((await optionTexts()).sort()).toEqual(["Generic", "Google", "KeyCloak", "Ory"].sort());
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "asks its parent to close with Cancel and forgets the chosen provider",
    async () => {
      const user = setupUser();
      const { closeModal } = renderModal();
      await pickProvider(user, "Google");
      const chosen = () => document.querySelector(".ant-select-selection-item")?.textContent ?? null;
      expect(chosen()).toBe("Google");

      await user.click(screen.getByRole("button", { name: CANCEL_BUTTON }));

      expect(closeModal).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(chosen()).toBeNull());
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the client id and secret form for a chosen standard provider and the issuer step for the generic one",
    async () => {
      const user = setupUser();
      renderModal();

      await pickProvider(user, "KeyCloak");
      expect(screen.getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Realm" }))).toBeInTheDocument();
      expect(screen.queryByPlaceholderText(trans("idSource.formPlaceholder", { label: "Issuer Endpoint" }))).toBeNull();

      await pickProvider(user, "Generic");
      expect(screen.getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Issuer Endpoint" }))).toBeInTheDocument();
      expect(screen.queryByPlaceholderText(trans("idSource.formPlaceholder", { label: "Realm" }))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "saves a chosen provider and tells the parent the configuration was created",
    async () => {
      const api = stubApi({ post: { [SAVE_URL]: OK_RESPONSE } });
      const user = setupUser();
      const { onConfigCreate } = renderModal();
      await pickProvider(user, "Google");

      await user.type(screen.getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Client ID" })), CLIENT_ID);
      await user.type(document.querySelector("input[type=password]") as HTMLElement, CLIENT_SECRET);
      await user.click(screen.getByRole("button", { name: SAVE_BUTTON }));

      await waitFor(() => expect(onConfigCreate).toHaveBeenCalledTimes(1));
      expect(api.callsTo("post", SAVE_URL)[0].body).toEqual({
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        authType: AuthType.Google,
        enableRegister: true,
      });
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  // COV-DEF-403: the dialog's "Auth Type" field is required, but the form below it does not know that field: with no type
  // chosen it shows the default client id/secret fields and Save posts a configuration with `authType: undefined`.
  describe("saving without a chosen provider type", () => {
    let api: ReturnType<typeof stubApi>;
    let onConfigCreate: jest.Mock;
    beforeEach(async () => {
      api = stubApi({ post: { [SAVE_URL]: OK_RESPONSE } });
      const user = setupUser();
      ({ onConfigCreate } = renderModal());
      await user.type(screen.getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Client ID" })), CLIENT_ID);
      await user.type(document.querySelector("input[type=password]") as HTMLElement, CLIENT_SECRET);
    }, SETTING_TIMEOUT_MS);

    it("shows the required Auth Type select and the default credential fields (precondition, holds before and after a fix)", () => {
      expect(within(screen.getByRole("dialog")).getByText("Auth Type")).toBeInTheDocument();
      expect(screen.getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Client ID" }))).toHaveValue(CLIENT_ID);
      expect(api.calls()).toEqual([]);
    });

    it.failing(
      "COV-DEF-403 sends no configuration while the required Auth Type is missing",
      async () => {
        const user = setupUser();

        await user.click(screen.getByRole("button", { name: SAVE_BUTTON }));
        await waitFor(() => expect(onConfigCreate.mock.calls.length + api.callsTo("post", SAVE_URL).length).toBeGreaterThan(0));

        expect(api.callsTo("post", SAVE_URL)).toEqual([]);
      },
      SETTING_TIMEOUT_MS
    );
  });
});
