import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubApi, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { RENDER_CRASH_TEST_ID, RenderCrashBoundary, renderSettingPage, SETTING_FLOW_TIMEOUT_MS, SETTING_TIMEOUT_MS, silenceConsole } from "test/settingAdmin/settingAdmin.test.helpers";
import { AuthType } from "../idSourceConstants";
import GenericOAuthForm, { sourceMappingKeys } from "./GenericOAuthForm";

const SAVE_URL = "/auth/config";
const ISSUER_URL = "https://idp.example.com/.well-known/openid-configuration";
const DISCOVERY = {
  issuer: "https://idp.example.com",
  authorization_endpoint: "https://idp.example.com/authorize",
  token_endpoint: "https://idp.example.com/token",
  userinfo_endpoint: "https://idp.example.com/userinfo",
  jwks_uri: "https://idp.example.com/jwks",
  scopes_supported: ["openid", "email", "profile"],
};
const SAVE_BUTTON = "Save";
const CANCEL_BUTTON = "Cancel";
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const REJECTED_RESPONSE = { success: false, code: 5, message: "provider name taken", data: false };
const CLIENT_ID = "client-xyz";
const CLIENT_SECRET = "top-secret";
const PROVIDER_NAME = "Acme SSO";
const MAPPING = { uid: "sub", email: "mail", username: "preferred_username", avatar: "picture" };

const placeholder = (label: string) => trans("idSource.formPlaceholder", { label });
const placeholderFor = (key: keyof typeof MAPPING) => placeholder(key);

function renderForm(caught?: Error[]) {
  const onSave = jest.fn();
  const onCancel = jest.fn();
  const rendered = renderSettingPage(
    <RenderCrashBoundary caught={caught}>
      <GenericOAuthForm authType={AuthType.Generic} onSave={onSave} onCancel={onCancel} />
    </RenderCrashBoundary>
  );
  return { onSave, onCancel, ...rendered };
}

const click = (user: ReturnType<typeof setupUser>, name: string) => user.click(screen.getByRole("button", { name }));
const stepTitles = () => Array.from(document.querySelectorAll(".ant-steps-item")).map((item) => item.textContent);
const currentStep = () => document.querySelector(".ant-steps-item-active")?.textContent;

/** Types the issuer endpoint and continues to the "Provider details" step, answered by `discovery`. */
async function goToDetails(user: ReturnType<typeof setupUser>, discovery: unknown = DISCOVERY) {
  stubAxios({ get: { [ISSUER_URL]: discovery as any } });
  await user.type(screen.getByPlaceholderText(placeholder("Issuer Endpoint")), ISSUER_URL);
  await click(user, SAVE_BUTTON);
  await screen.findByPlaceholderText(placeholder(trans("idSource.sourceName")));
}

async function pickOption(user: ReturnType<typeof setupUser>, combobox: HTMLElement, optionText: string) {
  await user.click(combobox);
  const options = await screen.findAllByRole("option");
  const option = options.find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent) === optionText);
  await user.click(option!);
}

async function pickIcon(user: ReturnType<typeof setupUser>) {
  await user.click(screen.getByText(trans("iconControl.selectIcon")));
  const search = await screen.findByPlaceholderText(/search/i);
  await user.type(search, "star");
  const popup = search.closest("div[role='tooltip']") as HTMLElement;
  await user.click(await within(popup).findByText("solid/star"));
}

describe("GenericOAuthForm", () => {
  it(
    "starts at the issuer step with the three steps named and Cancel leaving the dialog",
    async () => {
      const user = setupUser();
      const { onCancel } = renderForm();

      expect(stepTitles()).toEqual(["1Step 1Issuer endpoint", "2Step 2Provider details", "3Step 3Mapping"]);
      expect(currentStep()).toContain("Issuer endpoint");
      expect(screen.getByPlaceholderText(placeholder("Issuer Endpoint"))).toBeInTheDocument();

      await click(user, CANCEL_BUTTON);

      expect(onCancel).toHaveBeenCalledTimes(1);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "reads the discovery document and offers its values on the details step",
    async () => {
      const user = setupUser();
      renderForm();

      await goToDetails(user);

      expect(currentStep()).toContain("Provider details");
      expect(screen.getByPlaceholderText(placeholder(trans("idSource.souceIssuerURI")))).toHaveValue(DISCOVERY.issuer);
      expect(screen.getByPlaceholderText(placeholder(trans("idSource.souceAuthorizationEndpoint")))).toHaveValue(DISCOVERY.authorization_endpoint);
      expect(screen.getByPlaceholderText(placeholder(trans("idSource.souceTokenEndpoint")))).toHaveValue(DISCOVERY.token_endpoint);
      expect(screen.getByPlaceholderText(placeholder(trans("idSource.souceUserInfoEndpoint")))).toHaveValue(DISCOVERY.userinfo_endpoint);
      // the scopes the provider supports become the space separated scope
      expect(screen.getByPlaceholderText(placeholder("Scope"))).toHaveValue("openid email profile");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "still continues to the details step, with empty fields, when the discovery document cannot be read",
    async () => {
      const user = setupUser();
      renderForm();

      await goToDetails(user, rejection(new Error("unreachable")));

      expect(currentStep()).toContain("Provider details");
      expect(screen.getByPlaceholderText(placeholder(trans("idSource.souceIssuerURI")))).toHaveValue("");
      expect(screen.getByPlaceholderText(placeholder("Scope"))).toHaveValue("");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "goes back one step with Cancel and shows the earlier step again",
    async () => {
      const user = setupUser();
      const { onCancel } = renderForm();
      await goToDetails(user);

      await click(user, CANCEL_BUTTON);

      expect(currentStep()).toContain("Issuer endpoint");
      expect(onCancel).not.toHaveBeenCalled();
      expect(screen.getByPlaceholderText(placeholder("Issuer Endpoint"))).toHaveValue(ISSUER_URL);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "jumps to the mapping step from the step header and lists the four attributes to map",
    async () => {
      const user = setupUser();
      renderForm();

      await user.click(screen.getByText("Mapping"));

      expect(currentStep()).toContain("Mapping");
      const mappingInputs = screen.getAllByRole("textbox").filter((input) => !(input as HTMLInputElement).disabled);
      expect(mappingInputs.map((input) => input.getAttribute("placeholder"))).toEqual(sourceMappingKeys.map(placeholderFor as any));
      expect(screen.getAllByDisplayValue(/^(uid|email|username|avatar)$/)).toHaveLength(sourceMappingKeys.length);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "walks through all three steps and saves the provider with the mapping and registration enabled",
    async () => {
      const api = stubApi({ post: { [SAVE_URL]: OK_RESPONSE } });
      const user = setupUser();
      const { onSave, messages } = renderForm();

      await goToDetails(user);
      const comboboxes = screen.getAllByRole("combobox");
      await pickOption(user, comboboxes[0], "Generic OAuth Provider");
      await user.type(screen.getByPlaceholderText(placeholder(trans("idSource.sourceName"))), PROVIDER_NAME);
      await pickIcon(user);
      await pickOption(user, screen.getAllByRole("combobox")[1], "Development");
      await user.type(screen.getByPlaceholderText(placeholder("Client ID")), CLIENT_ID);
      await user.type(document.querySelector("input[type=password]") as HTMLElement, CLIENT_SECRET);
      await click(user, SAVE_BUTTON);

      await screen.findByPlaceholderText(placeholderFor("uid"));
      expect(currentStep()).toContain("Mapping");
      for (const key of sourceMappingKeys) {
        await user.type(screen.getByPlaceholderText(placeholderFor(key as keyof typeof MAPPING)), MAPPING[key as keyof typeof MAPPING]);
      }
      expect(api.calls()).toEqual([]);
      await click(user, SAVE_BUTTON);

      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
      expect(messages.success).toHaveBeenCalledWith(trans("idSource.saveSuccess"));
      const [request] = api.callsTo("post", SAVE_URL);
      expect(request.body).toEqual(
        expect.objectContaining({
          authType: AuthType.Generic,
          enableRegister: true,
          source: "GENERIC",
          sourceName: PROVIDER_NAME,
          sourceCategory: "DEVELOPMENT",
          sourceIcon: "/icon:solid/star",
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
          issuerUri: DISCOVERY.issuer,
          authorizationEndpoint: DISCOVERY.authorization_endpoint,
          tokenEndpoint: DISCOVERY.token_endpoint,
          userInfoEndpoint: DISCOVERY.userinfo_endpoint,
          scope: "openid email profile",
          sourceMappings: MAPPING,
        })
      );
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  describe("the save at the mapping step", () => {
    async function saveMapping(answer: Parameters<typeof stubApi>[0]) {
      stubApi(answer);
      const user = setupUser();
      const form = renderForm();
      await user.click(screen.getByText("Mapping"));
      for (const key of sourceMappingKeys) {
        await user.type(screen.getByPlaceholderText(placeholderFor(key as keyof typeof MAPPING)), MAPPING[key as keyof typeof MAPPING]);
      }
      await click(user, SAVE_BUTTON);
      return form;
    }

    it(
      "shows the server's message and keeps the dialog open when the save is refused",
      async () => {
        const { messages, onSave } = await saveMapping({ post: { [SAVE_URL]: REJECTED_RESPONSE } });

        await waitFor(() => expect(messages.error).toHaveBeenCalledWith(REJECTED_RESPONSE.message));
        expect(messages.success).not.toHaveBeenCalled();
        expect(onSave).not.toHaveBeenCalled();
      },
      SETTING_TIMEOUT_MS
    );

    it(
      "shows the transport error and keeps the dialog open when the request fails",
      async () => {
        const { messages, onSave } = await saveMapping({ post: { [SAVE_URL]: rejection(new Error("timeout")) } });

        await waitFor(() => expect(messages.error).toHaveBeenCalledWith("timeout"));
        expect(onSave).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: SAVE_BUTTON })).not.toHaveClass("ant-btn-loading");
      },
      SETTING_TIMEOUT_MS
    );
  });

  // COV-DEF-402: `scopes_supported` is read inside the state updater of `setIssuerDetails` (handleStep1Save). The updater runs
  // again while React renders, outside the surrounding try/catch, so a discovery document without that (optional) member
  // throws a TypeError out of the render and unmounts the form (plans/coverage-defects.md).
  describe("a discovery document without scopes_supported", () => {
    const DISCOVERY_WITHOUT_SCOPES = { ...DISCOVERY, scopes_supported: undefined };
    let user: ReturnType<typeof setupUser>;
    let discoveryApi: ReturnType<typeof stubAxios>;
    let caught: Error[];
    beforeEach(async () => {
      silenceConsole("error"); // React logs a render error that the boundary catches
      caught = [];
      user = setupUser();
      discoveryApi = stubAxios({ get: { [ISSUER_URL]: DISCOVERY_WITHOUT_SCOPES as any } });
      renderForm(caught);
      await user.type(screen.getByPlaceholderText(placeholder("Issuer Endpoint")), ISSUER_URL);
    }, SETTING_TIMEOUT_MS);

    it("is only requested once the issuer is saved (precondition, holds before and after a fix)", () => {
      expect(discoveryApi.calls()).toEqual([]);
      expect(screen.queryByTestId(RENDER_CRASH_TEST_ID)).toBeNull();
      expect(currentStep()).toContain("Issuer endpoint");
      expect(screen.getByRole("button", { name: SAVE_BUTTON })).toBeEnabled();
    });

    it.failing(
      "COV-DEF-402 still continues to the details step instead of unmounting the form",
      async () => {
        await click(user, SAVE_BUTTON);

        expect(discoveryApi.callsTo("get", ISSUER_URL)).toHaveLength(1);
        expect(screen.queryByTestId(RENDER_CRASH_TEST_ID)).toBeNull();
        expect(caught).toEqual([]);
        expect(await screen.findByPlaceholderText(placeholder(trans("idSource.sourceName")))).toBeInTheDocument();
      },
      SETTING_TIMEOUT_MS
    );
  });
});
