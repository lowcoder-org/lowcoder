import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { OAUTH_PROVIDER_DETAIL } from "constants/routesURL";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  makeUser,
  ORG_ID,
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  spyHistoryPush,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import { IdSourceList } from "./list";

const CONFIGS_URL = "/auth/configs";
const ADD_PROVIDER_TITLE = "Add OAuth Provider";
const GITHUB_CONFIG = { id: "cfg-github", authType: "GITHUB", enable: true, enableRegister: true };
const GOOGLE_CONFIG = { id: "cfg-google", authType: "GOOGLE", enable: false, enableRegister: true };
const GENERIC_CONFIG = {
  id: "cfg-generic",
  authType: "GENERIC",
  enable: true,
  enableRegister: true,
  sourceName: "Acme SSO",
  sourceIcon: "https://cdn.example.com/acme.png",
};
const UNKNOWN_CONFIG = { id: "cfg-ldap", authType: "LDAP", enable: true, enableRegister: true };
const CONFIGS_RESPONSE = { success: true, data: [GITHUB_CONFIG, GOOGLE_CONFIG, GENERIC_CONFIG, UNKNOWN_CONFIG] };

const LOCATION_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, "location");
function setLocation(protocol: string, hostname: string, port: string) {
  restoreProperty(window, "location", LOCATION_DESCRIPTOR);
  Object.defineProperty(window, "location", { configurable: true, value: { protocol, hostname, port } });
}

function renderList(role: "admin" | "member" = "admin", orgId: string = ORG_ID) {
  return renderSettingPage(<IdSourceList />, { preloadedState: userSlice(makeUser(role, { currentOrgId: orgId })) });
}

describe("IdSourceList", () => {
  it(
    "lists the configured providers it supports with their names and enabled status, and skips unknown types",
    async () => {
      const api = stubApi({ get: { [CONFIGS_URL]: CONFIGS_RESPONSE } });
      renderList();

      expect(await screen.findByText("GitHub")).toBeInTheDocument();
      expect(screen.getByText("Google")).toBeInTheDocument();
      // a generic provider shows the name the admin gave it, not the type name
      expect(screen.getByText("Acme SSO")).toBeInTheDocument();
      expect(screen.queryByText("LDAP")).not.toBeInTheDocument();
      const statusOf = (name: RegExp) =>
        within(screen.getByRole("row", { name })).getByText(/./, { selector: ".ant-badge-status-text" }).textContent;
      expect(statusOf(/GitHub/)).toBe(trans("idSource.enable"));
      expect(statusOf(/Google/)).toBe(trans("idSource.unEnable"));
      expect(statusOf(/Acme SSO/)).toBe(trans("idSource.enable"));
      // the icon the admin chose is drawn for the generic provider
      expect(screen.getByRole("row", { name: /Acme SSO/ }).querySelector(".sourceIcon img")).toHaveAttribute("src", GENERIC_CONFIG.sourceIcon);
      expect(api.callsTo("get", CONFIGS_URL)).toHaveLength(1);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "draws the default login icon for a generic provider that has no icon of its own, and the provider's logo otherwise",
    async () => {
      const plainGeneric = { id: "cfg-plain", authType: "GENERIC", enable: true, enableRegister: true, sourceName: "Plain SSO" };
      stubApi({ get: { [CONFIGS_URL]: { success: true, data: [GITHUB_CONFIG, plainGeneric] } } });
      renderList();

      const plainRow = await screen.findByRole("row", { name: /Plain SSO/ });
      expect(plainRow.querySelector(".sourceIcon")).toBeNull();
      expect(within(plainRow).getByRole("img")).toHaveAttribute("alt", "GENERIC");
      const githubRow = screen.getByRole("row", { name: /GitHub/ });
      expect(within(githubRow).getByRole("img")).toHaveAttribute("alt", "GITHUB");
      expect(within(githubRow).getByRole("img").getAttribute("src")).not.toBe(within(plainRow).getByRole("img").getAttribute("src"));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "opens the detail page of a row with the config and the number of enabled providers",
    async () => {
      stubApi({ get: { [CONFIGS_URL]: CONFIGS_RESPONSE } });
      const push = spyHistoryPush();
      const user = setupUser();
      renderList();

      await user.click(await screen.findByText("Google"));

      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith({
        pathname: OAUTH_PROVIDER_DETAIL,
        state: { config: GOOGLE_CONFIG, totalEnabledConfigs: 2 },
      });
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the failure of the configs request as an error message and keeps the table empty",
    async () => {
      stubApi({ get: { [CONFIGS_URL]: rejection(new Error("config service down")) } });
      const { messages } = renderList();

      await waitFor(() => expect(messages.error).toHaveBeenCalledWith("config service down"));
      expect(screen.queryByText("GitHub")).not.toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "reports the server's message when the configs response is not a success",
    async () => {
      stubApi({ get: { [CONFIGS_URL]: { success: false, code: 5, message: "no permission", data: [] } } });
      const { messages } = renderList();

      await waitFor(() => expect(messages.error).toHaveBeenCalledWith("no permission"));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "renders nothing and requests nothing before the user's organization is known",
    async () => {
      const api = stubApi({ get: { [CONFIGS_URL]: CONFIGS_RESPONSE } });
      const { container } = renderList("admin", "");

      expect(container.querySelector("table")).toBeNull();
      expect(screen.queryByText(trans("idSource.title"))).not.toBeInTheDocument();
      expect(api.calls()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["admin", true],
    ["member", false],
  ] as const)(
    "offers the add-provider button to an org %s: %s",
    async (role, visible) => {
      stubApi({ get: { [CONFIGS_URL]: CONFIGS_RESPONSE } });
      renderList(role);
      await screen.findByText("GitHub");

      expect(screen.queryByRole("button", { name: new RegExp(ADD_PROVIDER_TITLE) }) !== null).toBe(visible);
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["https:", "app.example.com", "", "https://app.example.com/org/org-1/auth/login"],
    ["http:", "localhost", "3000", "http://localhost:3000/org/org-1/auth/login"],
    ["https:", "app.example.com", "443", "https://app.example.com/org/org-1/auth/login"],
    ["http:", "app.example.com", "80", "http://app.example.com/org/org-1/auth/login"],
  ])(
    "shows the org login link for %s//%s with port %s as %s",
    async (protocol, hostname, port, expected) => {
      stubApi({ get: { [CONFIGS_URL]: CONFIGS_RESPONSE } });
      setLocation(protocol, hostname, port);
      renderList();
      await screen.findByText("GitHub");

      const link = screen.getByRole("link", { name: expected });
      expect(link).toHaveAttribute("href", expected);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "opens the add-provider dialog without the providers that are already configured, except the generic one",
    async () => {
      stubApi({ get: { [CONFIGS_URL]: CONFIGS_RESPONSE } });
      const user = setupUser();
      renderList();
      await screen.findByText("GitHub");

      await user.click(screen.getByRole("button", { name: new RegExp(ADD_PROVIDER_TITLE) }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(ADD_PROVIDER_TITLE)).toBeInTheDocument();
      await user.click(within(dialog).getByRole("combobox"));

      const options = await screen.findAllByRole("option");
      const names = options.map((option) => option.getAttribute("aria-label") ?? option.textContent);
      expect(names.join("|")).toContain("Generic");
      expect(names.join("|")).toContain("KeyCloak");
      expect(names.join("|")).not.toContain("GitHub");
      expect(names.join("|")).not.toContain("Google");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "reloads the list and closes the dialog after a provider has been added",
    async () => {
      let reads = 0;
      const api = stubApi({
        get: {
          [CONFIGS_URL]: () => {
            reads += 1;
            return { success: true, data: reads === 1 ? [GITHUB_CONFIG] : [GITHUB_CONFIG, GOOGLE_CONFIG] };
          },
        },
        post: { "/auth/config": { success: true, code: 1, message: "", data: true } },
      });
      const user = setupUser();
      renderList();
      await screen.findByText("GitHub");
      expect(screen.queryByText("Google")).toBeNull();

      await user.click(screen.getByRole("button", { name: new RegExp(ADD_PROVIDER_TITLE) }));
      const dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getAllByRole("combobox")[0]);
      const options = await screen.findAllByRole("option");
      await user.click(options.find((option) => option.textContent === "Google")!);
      await user.type(screen.getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Client ID" })), "client-1");
      await user.type(document.querySelector("input[type=password]") as HTMLElement, "secret-1");
      await user.click(within(dialog).getByRole("button", { name: "Save" }));

      expect(await screen.findByText("Google")).toBeInTheDocument();
      expect(api.callsTo("get", CONFIGS_URL)).toHaveLength(2);
      expect(api.callsTo("post", "/auth/config")).toHaveLength(1);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "closes the add-provider dialog on Cancel without saving or reloading",
    async () => {
      const api = stubApi({ get: { [CONFIGS_URL]: CONFIGS_RESPONSE } });
      const user = setupUser();
      renderList();
      await screen.findByText("GitHub");
      await user.click(screen.getByRole("button", { name: new RegExp(ADD_PROVIDER_TITLE) }));
      const dialog = await screen.findByRole("dialog");

      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(api.callsTo("get", CONFIGS_URL)).toHaveLength(1);
      expect(api.calls().filter((call) => call.method === "post")).toEqual([]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});
