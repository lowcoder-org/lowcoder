import { Suspense } from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Link, useLocation } from "react-router-dom";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { AdvancedSetting } from "./AdvancedSetting";
import {
  destroyStaticModalsAfterTest,
  makeUser,
  ORG_ID,
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  spyHistoryPush,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import { setupUser } from "test/user.test.helpers";

// Heavy editors and dialogs are separate components with their own suites. Here each is a small stand-in that exposes the
// callbacks the page hands it, so the test drives exactly the page's own wiring.
let mockFetchJSLibrary: jest.Mock;
jest.mock("util/jsLibraryUtils", () => ({ fetchJSLibrary: (...args: unknown[]) => mockFetchJSLibrary(...args) }));
jest.mock("base/codeEditor/codeEditor", () => ({
  CodeEditor: ({ value, language, onChange }: { value: string; language?: string; onChange: (v: { doc: { toString: () => string } }) => void }) => (
    <textarea
      data-testid={`editor-${language ?? "js"}`}
      value={value}
      onChange={(event) => {
        const text = event.target.value;
        onChange({ doc: { toString: () => text } });
      }}
    />
  ),
}));
jest.mock("components/JSLibraryModal", () => ({
  JSLibraryModal: (props: {
    trigger: JSX.Element;
    onCheck: (url: string) => boolean;
    onLoad: (url: string) => Promise<unknown>;
    onSuccess: (url: string) => void;
    runInHost: boolean;
  }) => (
    <div data-testid="lib-modal" data-run-in-host={String(props.runInHost)}>
      {props.trigger}
      <button type="button" onClick={() => props.onSuccess("https://cdn.example/new.js")}>
        lib success
      </button>
      <button type="button" onClick={() => void props.onLoad("https://cdn.example/new.js")}>
        lib load
      </button>
      <output data-testid="lib-check-known">{String(props.onCheck("https://cdn.example/known.js"))}</output>
      <output data-testid="lib-check-fresh">{String(props.onCheck("https://cdn.example/fresh.js"))}</output>
    </div>
  ),
}));
jest.mock("components/JSLibraryTree", () => ({
  JSLibraryTree: ({ libs, onDelete }: { libs: { url: string; deletable: boolean }[]; onDelete: (index: number) => void }) => (
    <ul data-testid="lib-tree">
      {libs.map((lib, index) => (
        <li key={lib.url}>
          {lib.url}
          <button type="button" onClick={() => onDelete(index)}>
            delete {lib.url}
          </button>
        </li>
      ))}
    </ul>
  ),
}));
jest.mock("@lowcoder-ee/components/NpmRegistryConfig", () => ({
  NpmRegistryConfig: ({ initialData, onSave }: { initialData?: { url: string }; onSave: (config: unknown) => void }) => (
    <div>
      <output data-testid="npm-initial">{initialData?.url ?? "none"}</output>
      <button type="button" onClick={() => onSave({ url: "https://registry.example", scopes: [] })}>
        npm save
      </button>
      <button type="button" onClick={() => onSave(null)}>
        npm clear
      </button>
    </div>
  ),
}));

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

const APPS = [
  { applicationId: "app-1", name: "Alpha", applicationStatus: "NORMAL" },
  { applicationId: "app-2", name: "Beta", applicationStatus: "NORMAL" },
  { applicationId: "app-3", name: "Gone", applicationStatus: "RECYCLED" },
];
const KNOWN_LIB = "https://cdn.example/known.js";
const NEW_LIB = "https://cdn.example/new.js";

type Settings = Record<string, unknown>;
type PageOptions = { settings?: Settings; apps?: unknown[]; apiUsage?: number; lastMonthApiUsage?: number };

beforeEach(() => {
  mockFetchJSLibrary = jest.fn().mockResolvedValue("1 + 1");
});

async function renderAdvanced(options: PageOptions = {}) {
  const page = renderSettingPage(
    <Suspense fallback={null}>
      <AdvancedSetting />
      <Link to="/elsewhere">go elsewhere</Link>
      <LocationProbe />
    </Suspense>,
    {
      preloadedState: userSlice(makeUser("admin"), {
        ui: {
          commonSettings: { settings: options.settings ?? {} },
          application: { applicationList: options.apps ?? [] },
          org: { apiUsage: options.apiUsage ?? 0, lastMonthApiUsage: options.lastMonthApiUsage ?? 0 },
        },
      } as any),
    }
  );
  // the code editors are lazy: wait for the first one
  await screen.findByTestId("editor-js");
  const saves = () => page.actionsOfType(ReduxActionTypes.SET_COMMON_SETTING).map((action) => action.payload);
  return { ...page, saves };
}

/** The content block (switch, editor, Save button) that belongs to the section with this title. */
function section(title: string): HTMLElement {
  const heading = screen.getByText(title);
  return heading.nextElementSibling!.nextElementSibling as HTMLElement;
}
const saveButton = (title: string) => within(section(title)).getByRole("button", { name: trans("advanced.saveBtn") }) as HTMLButtonElement;

describe("AdvancedSetting data loading", () => {
  it(
    "asks for the usage figures and the full settings of the current organization, once",
    async () => {
      const page = await renderAdvanced();

      expect(page.actionsOfType(ReduxActionTypes.FETCH_ORG_API_USAGE).map((a) => a.payload)).toEqual([{ orgId: ORG_ID }]);
      expect(page.actionsOfType(ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE).map((a) => a.payload)).toEqual([{ orgId: ORG_ID }]);
      expect(page.actionsOfType(ReduxActionTypes.FETCH_COMMON_SETTING).map((a) => a.payload)).toEqual([{ orgId: ORG_ID }]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the API consumption of this and of last month, with a loading note while a figure is unknown",
    async () => {
      const { unmount } = await renderAdvanced();
      const consumption = () => section(trans("advanced.APIConsumption")).textContent ?? "";
      expect(consumption().match(/Loading API usage data/g)).toHaveLength(2);
      unmount();

      await renderAdvanced({ apiUsage: 1234.5678, lastMonthApiUsage: 7 });
      const labelled = consumption().replace(/\s+/g, " ");
      expect(labelled).toMatch(/Overall[^:]*: 1,234\.57 API Calls\.\s*Last Month[^:]*: 7 API Calls\./);
      expect(consumption()).not.toContain("Loading API usage data");
    },
    SETTING_TIMEOUT_MS
  );
});

describe("AdvancedSetting default homepage", () => {
  const openSelect = async () => {
    const user = setupUser();
    return { user, combobox: screen.getAllByRole("combobox")[0] };
  };

  it(
    "loads the application list when the dropdown opens on an empty list",
    async () => {
      const page = await renderAdvanced();
      const { user, combobox } = await openSelect();

      await user.click(combobox);

      await waitFor(() => expect(page.actionsOfType(ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT)).toHaveLength(1));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers only live applications and does not reload a list it already has",
    async () => {
      const page = await renderAdvanced({ apps: APPS });
      const { user, combobox } = await openSelect();

      await user.click(combobox);

      expect(await screen.findByText("Alpha", { selector: ".ant-select-item-option-content" })).toBeInTheDocument();
      expect(screen.getByText("Beta", { selector: ".ant-select-item-option-content" })).toBeInTheDocument();
      expect(screen.queryByText("Gone")).toBeNull();
      expect(page.actionsOfType(ReduxActionTypes.FETCH_ALL_APPLICATIONS_INIT)).toHaveLength(0);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "keeps Save disabled until another application is chosen, then saves it under the default homepage key",
    async () => {
      const page = await renderAdvanced({ apps: APPS });
      const { user, combobox } = await openSelect();
      expect(saveButton(trans("advanced.defaultHomeTitle"))).toBeDisabled();

      await user.click(combobox);
      await user.click(await screen.findByText("Beta", { selector: ".ant-select-item-option-content" }));
      expect(saveButton(trans("advanced.defaultHomeTitle"))).toBeEnabled();
      fireEvent.click(saveButton(trans("advanced.defaultHomeTitle")));

      expect(page.saves().map(({ orgId, data }) => ({ orgId, data }))).toEqual([
        { orgId: ORG_ID, data: { key: "defaultHomePage", value: "app-2" } },
      ]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "narrows the list by the typed text",
    async () => {
      await renderAdvanced({ apps: APPS });
      const { user, combobox } = await openSelect();

      await user.type(combobox, "Alp");

      expect(await screen.findByText("Alpha", { selector: ".ant-select-item-option-content" })).toBeInTheDocument();
      expect(screen.queryByText("Beta", { selector: ".ant-select-item-option-content" })).toBeNull();
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});

describe("AdvancedSetting saving", () => {
  it(
    "confirms a successful save with a message once the save reports success, and not before",
    async () => {
      const page = await renderAdvanced({ settings: { preloadJavaScript: "old()" } });
      fireEvent.change(screen.getByTestId("editor-js"), { target: { value: "new()" } });
      fireEvent.click(saveButton(trans("advanced.preloadJSTitle")));
      expect(page.messages.success).not.toHaveBeenCalled();

      act(() => page.saves()[0].onSuccess());

      expect(page.messages.success).toHaveBeenCalledWith(trans("advanced.saveSuccess"));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "applies a saved value to the page once the save reports success",
    async () => {
      const page = await renderAdvanced({ settings: { preloadLibs: [KNOWN_LIB, NEW_LIB] } });
      fireEvent.click(screen.getByRole("button", { name: `delete ${KNOWN_LIB}` }));
      // until the server confirms, the list is unchanged
      expect(screen.getByTestId("lib-tree")).toHaveTextContent(KNOWN_LIB);

      act(() => page.saves()[0].onSuccess());

      expect(screen.getByTestId("lib-tree")).not.toHaveTextContent(KNOWN_LIB);
      expect(screen.getByTestId("lib-tree")).toHaveTextContent(NEW_LIB);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the header in public apps by default, and saves switching it off",
    async () => {
      const page = await renderAdvanced();
      const toggle = within(section(trans("advanced.showHeaderInPublicApps"))).getByRole("switch");
      expect(toggle).toHaveAttribute("aria-checked", "true");

      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-checked", "false");
      fireEvent.click(saveButton(trans("advanced.showHeaderInPublicApps")));

      expect(page.saves().map((p) => p.data)).toEqual([{ key: "showHeaderInPublicApps", value: false }]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows a stored header setting and saves switching it on",
    async () => {
      const page = await renderAdvanced({ settings: { showHeaderInPublicApps: false } });
      const toggle = within(section(trans("advanced.showHeaderInPublicApps"))).getByRole("switch");
      expect(toggle).toHaveAttribute("aria-checked", "false");
      expect(saveButton(trans("advanced.showHeaderInPublicApps"))).toBeDisabled();

      fireEvent.click(toggle);
      fireEvent.click(saveButton(trans("advanced.showHeaderInPublicApps")));

      expect(page.saves().map((p) => p.data)).toEqual([{ key: "showHeaderInPublicApps", value: true }]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "saves the preload JavaScript and CSS each under its own key",
    async () => {
      const page = await renderAdvanced({ settings: { preloadJavaScript: "a()", preloadCSS: ".a{}" } });
      expect(screen.getByTestId("editor-js")).toHaveValue("a()");
      expect(screen.getByTestId("editor-css")).toHaveValue(".a{}");
      expect(saveButton(trans("advanced.preloadJSTitle"))).toBeDisabled();
      expect(saveButton(trans("advanced.preloadCSSTitle"))).toBeDisabled();

      fireEvent.change(screen.getByTestId("editor-js"), { target: { value: "b()" } });
      fireEvent.click(saveButton(trans("advanced.preloadJSTitle")));
      fireEvent.change(screen.getByTestId("editor-css"), { target: { value: ".b{}" } });
      fireEvent.click(saveButton(trans("advanced.preloadCSSTitle")));

      expect(page.saves().map((p) => p.data)).toEqual([
        { key: "preloadJavaScript", value: "b()" },
        { key: "preloadCSS", value: ".b{}" },
      ]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "starts the editors empty when nothing is stored",
    async () => {
      await renderAdvanced();

      expect(screen.getByTestId("editor-js")).toHaveValue("");
      expect(screen.getByTestId("editor-css")).toHaveValue("");
    },
    SETTING_TIMEOUT_MS
  );
});

describe("AdvancedSetting JavaScript libraries", () => {
  it(
    "shows an empty note when no library is stored, and no tree",
    async () => {
      await renderAdvanced();

      expect(screen.getByText(trans("advanced.preloadLibsEmpty"))).toBeInTheDocument();
      expect(screen.queryByTestId("lib-tree")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lists the stored libraries, and saves the list without a deleted one",
    async () => {
      const page = await renderAdvanced({ settings: { preloadLibs: [KNOWN_LIB, NEW_LIB] } });
      expect(screen.queryByText(trans("advanced.preloadLibsEmpty"))).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: `delete ${KNOWN_LIB}` }));

      expect(page.saves().map((p) => p.data)).toEqual([{ key: "preloadLibs", value: [NEW_LIB] }]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "appends a newly added library to the stored ones",
    async () => {
      const page = await renderAdvanced({ settings: { preloadLibs: [KNOWN_LIB] } });

      fireEvent.click(screen.getByRole("button", { name: "lib success" }));

      expect(page.saves().map((p) => p.data)).toEqual([{ key: "preloadLibs", value: [KNOWN_LIB, NEW_LIB] }]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "starts a list when the first library is added",
    async () => {
      const page = await renderAdvanced();

      fireEvent.click(screen.getByRole("button", { name: "lib success" }));

      expect(page.saves().map((p) => p.data)).toEqual([{ key: "preloadLibs", value: [NEW_LIB] }]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "refuses a library that is already stored, and accepts a new one",
    async () => {
      await renderAdvanced({ settings: { preloadLibs: [KNOWN_LIB] } });

      expect(screen.getByTestId("lib-check-known")).toHaveTextContent("false");
      expect(screen.getByTestId("lib-check-fresh")).toHaveTextContent("true");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "fetches a library's code from its url when it is loaded",
    async () => {
      await renderAdvanced();

      fireEvent.click(screen.getByRole("button", { name: "lib load" }));

      await waitFor(() => expect(mockFetchJSLibrary).toHaveBeenCalledWith(NEW_LIB));
    },
    SETTING_TIMEOUT_MS
  );
});

describe("AdvancedSetting npm registry", () => {
  it(
    "passes the first stored registry to the editor, or none",
    async () => {
      const { unmount } = await renderAdvanced();
      expect(screen.getByTestId("npm-initial")).toHaveTextContent("none");
      unmount();

      await renderAdvanced({ settings: { npmRegistries: [{ url: "https://stored.example" }, { url: "https://second.example" }] } });
      expect(screen.getByTestId("npm-initial")).toHaveTextContent("https://stored.example");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "saves a configured registry as a one-entry list and a cleared one as an empty list",
    async () => {
      const page = await renderAdvanced();

      fireEvent.click(screen.getByRole("button", { name: "npm save" }));
      fireEvent.click(screen.getByRole("button", { name: "npm clear" }));

      expect(page.saves().map((p) => p.data)).toEqual([
        { key: "npmRegistries", value: [{ url: "https://registry.example", scopes: [] }] },
        { key: "npmRegistries", value: [] },
      ]);
    },
    SETTING_TIMEOUT_MS
  );
});

describe("AdvancedSetting leaving with unsaved changes", () => {
  it(
    "lets the user go when nothing was changed",
    async () => {
      const push = spyHistoryPush();
      await renderAdvanced();

      fireEvent.click(screen.getByRole("link", { name: "go elsewhere" }));

      expect(screen.queryByText(trans("theme.leaveTipTitle"))).toBeNull();
      expect(push).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "asks before leaving with an unsaved change and goes on to the page once the user confirms",
    async () => {
      destroyStaticModalsAfterTest();
      const push = spyHistoryPush();
      const user = setupUser();
      await renderAdvanced();
      fireEvent.change(screen.getByTestId("editor-js"), { target: { value: "changed()" } });

      fireEvent.click(screen.getByRole("link", { name: "go elsewhere" }));

      expect(await screen.findByText(trans("theme.leaveTipTitle"))).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: trans("theme.leaveTipOkText") }));

      await waitFor(() => expect(push).toHaveBeenCalledWith("/elsewhere"));
      // the first attempt was refused: the router has not moved
      expect(screen.getByTestId("location").textContent).toBe("/");

      // once the user has agreed to leave, the next attempt is let through
      fireEvent.click(screen.getByRole("link", { name: "go elsewhere" }));
      await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/elsewhere"));
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});
