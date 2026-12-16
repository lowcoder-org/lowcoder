import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NpmRegistryConfigEntry } from "@lowcoder-ee/redux/reducers/uiReducers/commonSettingsReducer";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { NpmRegistryConfig } from "./NpmRegistryConfig";

/** The antd form is slow to validate and to drive with user-event when four jest workers share the machine. */
const SLOW_FORM_TEST_MS = 30000;

const REGISTRY_URL = "https://registry.example.com/";
const URL_PLACEHOLDER = "NPM Registry Url";
const PATTERN_PLACEHOLDER = "Pattern";
const PATTERN_INVALID = "Please input a valid pattern (starting with @ for oragnizations).";
const CREDENTIALS_PLACEHOLDER = "Authentication Credentials";

const STORED: NpmRegistryConfigEntry = {
  scope: { type: "organization", pattern: "@acme" },
  registry: { url: REGISTRY_URL, auth: { type: "basic", credentials: "dXNlcjpwYXNz" } },
};

function setup(initialData?: NpmRegistryConfigEntry) {
  const onSave = jest.fn();
  const user = setupUser();
  const view = render(<NpmRegistryConfig initialData={initialData} onSave={onSave} />);
  return { onSave, user, ...view };
}

const input = (placeholder: string) => screen.getByPlaceholderText(placeholder) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" });

/** antd opens a select on mouse down and picks an option on click; user-event's pointer checks trip over its open animation. */
async function choose(_user: ReturnType<typeof setupUser>, selectIndex: number, optionLabel: string) {
  fireEvent.mouseDown(screen.getAllByRole("combobox")[selectIndex]);
  const option = await waitFor(() => {
    const found = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent === optionLabel);
    if (!found) throw new Error(`option ${optionLabel} is not shown`);
    return found;
  });
  fireEvent.click(option);
}

function fill(placeholder: string, value: string) {
  fireEvent.change(input(placeholder), { target: { value } });
}

describe("[NpmRegistryConfig]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("starts disabled without stored configuration, with the registry fields hidden", () => {
    setup();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(input(URL_PLACEHOLDER).closest("[hidden]")).toBeInTheDocument();
  });

  it("saves null when the registry is disabled", async () => {
    const { onSave, user } = setup();
    await user.click(save());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(null);
  });

  it("shows the fields once the registry is enabled and saves the global entry", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(input(URL_PLACEHOLDER).closest("[hidden]")).not.toBeInTheDocument();

    fill(URL_PLACEHOLDER, REGISTRY_URL);
    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      scope: { type: "global", pattern: "" },
      registry: { url: REGISTRY_URL, auth: { type: "none", credentials: "" } },
    });
  });

  it("does not save without a url and asks for one", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("checkbox"));
    await user.click(save());
    expect(await screen.findByText("Please input the registry URL")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not save an address that is not a url", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("checkbox"));
    fill(URL_PLACEHOLDER, "not a url");
    await user.click(save());
    expect(await screen.findByText("Please input a valid URL")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows the pattern field for an organization scope and requires an @ prefix", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("checkbox"));
    expect(input(PATTERN_PLACEHOLDER).closest("[hidden]")).toBeInTheDocument();
    await choose(user, 0, "Organization");
    await waitFor(() => expect(input(PATTERN_PLACEHOLDER).closest("[hidden]")).not.toBeInTheDocument());

    fill(URL_PLACEHOLDER, REGISTRY_URL);
    fill(PATTERN_PLACEHOLDER, "acme");
    await user.click(save());
    expect(await screen.findByText(PATTERN_INVALID)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    fill(PATTERN_PLACEHOLDER, "");
    fill(PATTERN_PLACEHOLDER, "@acme");
    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].scope).toEqual({ type: "organization", pattern: "@acme" });
  }, SLOW_FORM_TEST_MS);

  it("requires a pattern for a package scope and rejects characters outside the package name set", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("checkbox"));
    await choose(user, 0, "Package");
    fill(URL_PLACEHOLDER, REGISTRY_URL);

    await user.click(save());
    expect(await screen.findByText("Please input the package scope pattern")).toBeInTheDocument();

    fill(PATTERN_PLACEHOLDER, "bad pkg!");
    await user.click(save());
    expect(await screen.findByText(PATTERN_INVALID)).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    fill(PATTERN_PLACEHOLDER, "");
    fill(PATTERN_PLACEHOLDER, "left-pad");
    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].scope).toEqual({ type: "package", pattern: "left-pad" });
  }, SLOW_FORM_TEST_MS);

  it("clears the pattern when the scope goes back to global", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("checkbox"));
    await choose(user, 0, "Package");
    fill(URL_PLACEHOLDER, REGISTRY_URL);
    fill(PATTERN_PLACEHOLDER, "left-pad");
    await choose(user, 0, "Global");
    await waitFor(() => expect(input(PATTERN_PLACEHOLDER).closest("[hidden]")).toBeInTheDocument());
    expect(input(PATTERN_PLACEHOLDER)).toHaveValue("");

    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].scope).toEqual({ type: "global", pattern: "" });
  }, SLOW_FORM_TEST_MS);

  it("revalidates the pattern when the scope changes between two scoped kinds", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("checkbox"));
    await choose(user, 0, "Package");
    fill(PATTERN_PLACEHOLDER, "left-pad");
    await choose(user, 0, "Organization");
    expect(await screen.findByText(PATTERN_INVALID)).toBeInTheDocument();
  }, SLOW_FORM_TEST_MS);

  it("shows the credentials field and the help text for an authenticated registry and requires credentials", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("checkbox"));
    fill(URL_PLACEHOLDER, REGISTRY_URL);
    expect(input(CREDENTIALS_PLACEHOLDER).closest("[hidden]")).toBeInTheDocument();
    await choose(user, 1, "Token");
    await waitFor(() => expect(input(CREDENTIALS_PLACEHOLDER).closest("[hidden]")).not.toBeInTheDocument());
    expect(screen.getByText(/for token auth provide the token/)).toBeVisible();

    await user.click(save());
    expect(await screen.findByText("Please input the registry credentials")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();

    fill(CREDENTIALS_PLACEHOLDER, "secret-token");
    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].registry).toEqual({ url: REGISTRY_URL, auth: { type: "bearer", credentials: "secret-token" } });
  });

  it("clears the credentials when the authentication goes back to none", async () => {
    const { onSave, user } = setup();
    await user.click(screen.getByRole("checkbox"));
    fill(URL_PLACEHOLDER, REGISTRY_URL);
    await choose(user, 1, "Basic");
    fill(CREDENTIALS_PLACEHOLDER, "abc");
    await choose(user, 1, "None");
    await waitFor(() => expect(input(CREDENTIALS_PLACEHOLDER)).toHaveValue(""));

    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].registry.auth).toEqual({ type: "none", credentials: "" });
  });

  it("revalidates the credentials when the authentication changes between two kinds", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("checkbox"));
    await choose(user, 1, "Basic");
    await choose(user, 1, "Token");
    expect(await screen.findByText("Please input the registry credentials")).toBeInTheDocument();
  });

  it("starts enabled with the stored configuration filled in and saves it unchanged", async () => {
    const { onSave, user } = setup(STORED);
    expect(screen.getByRole("checkbox")).toBeChecked();
    await waitFor(() => expect(input(URL_PLACEHOLDER)).toHaveValue(REGISTRY_URL));
    expect(input(PATTERN_PLACEHOLDER)).toHaveValue("@acme");
    expect(input(CREDENTIALS_PLACEHOLDER)).toHaveValue("dXNlcjpwYXNz");
    expect(input(URL_PLACEHOLDER).closest("[hidden]")).not.toBeInTheDocument();

    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith(STORED);
  });

  it("fills missing pattern and credentials of a stored global configuration with empty text", async () => {
    const stored: NpmRegistryConfigEntry = {
      scope: { type: "global" },
      registry: { url: REGISTRY_URL, auth: { type: "none" } },
    } as any;
    const { onSave, user } = setup(stored);
    await waitFor(() => expect(input(URL_PLACEHOLDER)).toHaveValue(REGISTRY_URL));
    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      scope: { type: "global", pattern: "" },
      registry: { url: REGISTRY_URL, auth: { type: "none", credentials: "" } },
    });
  });

  it("empties the form and saves null when a stored registry is switched off", async () => {
    const { onSave, user } = setup(STORED);
    await waitFor(() => expect(input(URL_PLACEHOLDER)).toHaveValue(REGISTRY_URL));
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    await waitFor(() => expect(input(URL_PLACEHOLDER)).toHaveValue(""));
    expect(input(URL_PLACEHOLDER).closest("[hidden]")).toBeInTheDocument();

    await user.click(save());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(null);
  });
});
