import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ConfigItem } from "api/idSourceApi";
import { OAUTH_PROVIDER_SETTING } from "constants/routesURL";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  spyHistoryPush,
} from "test/settingAdmin/settingAdmin.test.helpers";
import { AuthType } from "../idSourceConstants";
import { IdSourceDetail } from "./index";

const SAVE_URL = "/auth/config";
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const REFUSED_RESPONSE = { success: false, code: 5, message: "client id invalid", data: false };
const SUCCESS_DELAY_SECONDS = 0.8;

const GITHUB: ConfigItem = { id: "cfg-github", authType: AuthType.Github, enable: true, enableRegister: true, ifLocal: false, clientId: "abc" } as ConfigItem;
const GITHUB_DISABLED: ConfigItem = { ...GITHUB, enable: false };
const GOOGLE_LOCAL: ConfigItem = { id: "cfg-google", authType: AuthType.Google, enable: true, enableRegister: true, ifLocal: true, clientId: "g-id", clientSecret: "g-secret" } as ConfigItem;
const FORM_DISABLED: ConfigItem = { id: "cfg-form", authType: AuthType.Form, enable: false, enableRegister: true } as ConfigItem;
const GENERIC = {
  id: "cfg-generic",
  authType: AuthType.Generic,
  enable: true,
  enableRegister: true,
  ifLocal: false,
  source: "GENERIC",
  sourceName: "Acme SSO",
  sourceDescription: "company login",
  sourceIcon: "https://cdn.example.com/acme.png",
  sourceCategory: "DEVELOPMENT",
  clientId: "acme-client",
  issuerUri: "https://idp.example.com",
  authorizationEndpoint: "https://idp.example.com/authorize",
  tokenEndpoint: "https://idp.example.com/token",
  userInfoEndpoint: "https://idp.example.com/userinfo",
  scope: "openid email",
  sourceMappings: { uid: "sub", email: "mail", username: "preferred_username", avatar: "picture" },
} as unknown as ConfigItem;

const formPlaceholder = (label: string) => trans("idSource.formPlaceholder", { label });
const saveButton = (name: string) => screen.getByRole("button", { name });
const secretInput = () => document.querySelector("input[type=password]") as HTMLInputElement;

function renderDetail(config: ConfigItem, totalEnabledConfigs = 2) {
  const location = { state: { config, totalEnabledConfigs } } as any;
  return renderSettingPage(<IdSourceDetail location={location} />);
}

describe("IdSourceDetail header", () => {
  it(
    "names the provider in the breadcrumb and goes back to the list from the list link",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      renderDetail(GITHUB);

      expect(screen.getByText("GitHub")).toBeInTheDocument();
      await user.click(screen.getByText(trans("idSource.title")));

      expect(push).toHaveBeenCalledWith(OAUTH_PROVIDER_SETTING);
    },
    SETTING_TIMEOUT_MS
  );
});

describe("IdSourceDetail save button state", () => {
  it(
    "starts disabled for an enabled provider and offers Save once a valid change is made",
    async () => {
      const user = setupUser();
      renderDetail(GITHUB);
      expect(saveButton(trans("idSource.save"))).toBeDisabled();

      await user.type(screen.getByPlaceholderText(formPlaceholder("Client ID")), "d");

      expect(screen.getByPlaceholderText(formPlaceholder("Client ID"))).toHaveValue("abcd");
      expect(saveButton(trans("idSource.save"))).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "disables Save again when a required value is emptied or the change is undone",
    async () => {
      const user = setupUser();
      renderDetail(GITHUB);
      const clientId = screen.getByPlaceholderText(formPlaceholder("Client ID"));

      await user.type(clientId, "d");
      expect(saveButton(trans("idSource.save"))).toBeEnabled();
      await user.clear(clientId);
      expect(saveButton(trans("idSource.save"))).toBeDisabled();
      await user.type(clientId, "abc");
      expect(saveButton(trans("idSource.save"))).toBeDisabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "starts enabled, named Save and Enable, for a provider that is not enabled yet",
    () => {
      renderDetail(GITHUB_DISABLED);

      expect(saveButton(trans("idSource.saveBtn"))).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "keeps Save disabled for a locally stored provider until its secret is entered too",
    async () => {
      const user = setupUser();
      renderDetail({ ...GOOGLE_LOCAL, clientSecret: undefined } as ConfigItem);
      expect(secretInput().getAttribute("placeholder")).toBe(formPlaceholder("Client secret"));

      await user.type(screen.getByPlaceholderText(formPlaceholder("Client ID")), "2");
      expect(saveButton(trans("idSource.save"))).toBeDisabled();

      await user.type(secretInput(), "new-secret");
      expect(saveButton(trans("idSource.save"))).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "tells the user the secret of a server-side provider is encrypted on the server",
    () => {
      renderDetail(GITHUB);

      expect(secretInput().getAttribute("placeholder")).toBe(trans("idSource.encryptedServer"));
    },
    SETTING_TIMEOUT_MS
  );
});

describe("IdSourceDetail saving", () => {
  it(
    "sends the edited values with the config's id, type and registration flag, then confirms and returns to the list",
    async () => {
      const api = stubApi({ post: { [SAVE_URL]: OK_RESPONSE } });
      const push = spyHistoryPush();
      const user = setupUser();
      const { messages } = renderDetail(GITHUB);

      await user.type(screen.getByPlaceholderText(formPlaceholder("Client ID")), "d");
      await user.type(secretInput(), "sec");
      await user.click(saveButton(trans("idSource.save")));

      await waitFor(() => expect(messages.success).toHaveBeenCalledTimes(1));
      expect(api.callsTo("post", SAVE_URL)).toHaveLength(1);
      expect(api.callsTo("post", SAVE_URL)[0].body).toEqual({
        clientId: "abcd",
        clientSecret: "sec",
        id: GITHUB.id,
        authType: AuthType.Github,
        enableRegister: true,
      });
      const [message, duration, onClose] = messages.success.mock.calls[0] as unknown as [string, number, () => void];
      expect(message).toBe(trans("idSource.saveSuccess"));
      expect(duration).toBe(SUCCESS_DELAY_SECONDS);
      expect(push).not.toHaveBeenCalled();
      onClose();
      expect(push).toHaveBeenCalledWith(OAUTH_PROVIDER_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "saves a provider without form fields (email login) that is not enabled",
    async () => {
      const api = stubApi({ post: { [SAVE_URL]: OK_RESPONSE } });
      const user = setupUser();
      const { messages } = renderDetail(FORM_DISABLED);

      await user.click(saveButton(trans("idSource.saveBtn")));

      await waitFor(() => expect(messages.success).toHaveBeenCalledTimes(1));
      expect(api.callsTo("post", SAVE_URL)[0].body).toEqual({ id: "cfg-form", authType: AuthType.Form, enableRegister: true });
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["refused by the server", REFUSED_RESPONSE, REFUSED_RESPONSE.message],
    ["failed in transit", rejection(new Error("offline")), "offline"],
  ])(
    "shows the error and no success when the save is %s, and lets the user save again",
    async (_name, answer, expectedMessage) => {
      stubApi({ post: { [SAVE_URL]: answer } });
      const push = spyHistoryPush();
      const user = setupUser();
      const { messages } = renderDetail(GITHUB_DISABLED);

      await user.type(secretInput(), "sec");
      await user.click(saveButton(trans("idSource.saveBtn")));

      await waitFor(() => expect(messages.error).toHaveBeenCalledWith(expectedMessage));
      expect(messages.success).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      await waitFor(() => expect(saveButton(trans("idSource.saveBtn"))).not.toHaveClass("ant-btn-loading"));
    },
    SETTING_TIMEOUT_MS
  );
});

describe("IdSourceDetail generic provider", () => {
  it(
    "fills the form and the four source mappings from the saved configuration",
    () => {
      renderDetail(GENERIC);

      expect(screen.getByPlaceholderText(formPlaceholder(trans("idSource.sourceName")))).toHaveValue("Acme SSO");
      expect(screen.getByPlaceholderText(formPlaceholder(trans("idSource.souceIssuerURI")))).toHaveValue("https://idp.example.com");
      expect(screen.getByPlaceholderText(formPlaceholder("Scope"))).toHaveValue("openid email");
      expect(screen.getByPlaceholderText(formPlaceholder("uid"))).toHaveValue("sub");
      expect(screen.getByPlaceholderText(formPlaceholder("email"))).toHaveValue("mail");
      expect(screen.getByPlaceholderText(formPlaceholder("username"))).toHaveValue("preferred_username");
      expect(screen.getByPlaceholderText(formPlaceholder("avatar"))).toHaveValue("picture");
      expect(screen.getByText("Source Mappings")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "saves the mappings under sourceMappings and the other fields at the top level",
    async () => {
      const api = stubApi({ post: { [SAVE_URL]: OK_RESPONSE } });
      const user = setupUser();
      const { messages } = renderDetail(GENERIC);

      const email = screen.getByPlaceholderText(formPlaceholder("email"));
      await user.clear(email);
      await user.type(email, "work_email");
      await user.type(secretInput(), "new-secret");
      await user.click(saveButton(trans("idSource.save")));

      await waitFor(() => expect(messages.success).toHaveBeenCalledTimes(1));
      const body = api.callsTo("post", SAVE_URL)[0].body as Record<string, unknown>;
      expect(body).toEqual(
        expect.objectContaining({
          id: "cfg-generic",
          authType: AuthType.Generic,
          enableRegister: true,
          sourceName: "Acme SSO",
          clientId: "acme-client",
          clientSecret: "new-secret",
          scope: "openid email",
          sourceMappings: { uid: "sub", email: "work_email", username: "preferred_username", avatar: "picture" },
        })
      );
      expect(body).not.toHaveProperty("uid");
      expect(body).not.toHaveProperty("email");
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "saves an icon picked in the form as the provider's source icon",
    async () => {
      const api = stubApi({ post: { [SAVE_URL]: OK_RESPONSE } });
      const user = setupUser();
      const { messages } = renderDetail({ ...GENERIC, sourceIcon: "" } as ConfigItem);

      await user.click(screen.getByText(trans("iconControl.selectIcon")));
      const search = await screen.findByPlaceholderText(/search/i);
      await user.type(search, "star");
      const popup = search.closest("div[role='tooltip']") as HTMLElement;
      await user.click(await within(popup).findByText("solid/star"));
      await user.type(secretInput(), "new-secret");
      await user.click(saveButton(trans("idSource.save")));

      await waitFor(() => expect(messages.success).toHaveBeenCalledTimes(1));
      expect(api.callsTo("post", SAVE_URL)[0].body).toEqual(expect.objectContaining({ sourceIcon: "/icon:solid/star" }));
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});

describe("IdSourceDetail danger zone", () => {
  it(
    "offers disabling and deleting an enabled provider, and only deleting for a disabled one",
    () => {
      const { unmount } = renderDetail(GITHUB);
      expect(screen.getByRole("button", { name: trans("idSource.disable") })).toBeEnabled();
      expect(screen.getByRole("button", { name: trans("delete") })).toBeEnabled();
      unmount();

      renderDetail(GITHUB_DISABLED);
      expect(screen.queryByRole("button", { name: trans("idSource.disable") })).toBeNull();
      expect(screen.getByRole("button", { name: trans("delete") })).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "never offers to delete the email login",
    () => {
      renderDetail({ ...FORM_DISABLED, enable: true } as ConfigItem);

      expect(screen.getByRole("button", { name: trans("idSource.disable") })).toBeEnabled();
      expect(screen.queryByRole("button", { name: trans("delete") })).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "blocks disabling and deleting the only enabled provider and says why",
    () => {
      renderDetail(GITHUB, 1);

      expect(screen.getByText(trans("idSource.lastEnabledConfig"))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: trans("idSource.disable") })).toBeDisabled();
      expect(screen.getByRole("button", { name: trans("delete") })).toBeDisabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "does not block the last provider rule for a disabled provider even when one other is enabled",
    () => {
      renderDetail(GITHUB_DISABLED, 1);

      expect(screen.queryByText(trans("idSource.lastEnabledConfig"))).toBeNull();
      expect(screen.getByRole("button", { name: trans("delete") })).toBeEnabled();
    },
    SETTING_TIMEOUT_MS
  );
});
