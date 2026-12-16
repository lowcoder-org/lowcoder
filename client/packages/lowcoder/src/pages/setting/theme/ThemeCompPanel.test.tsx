import { fireEvent, screen, waitFor } from "@testing-library/react";
import { loadComps } from "comps";
import { defaultTheme } from "@lowcoder-ee/constants/themeConstants";
import { ButtonComp } from "comps/comps/buttonComp/buttonComp";
import { NameGenerator } from "comps/utils";
import { registerComp, UICompManifest, uiCompCategoryNames, uiCompRegistry } from "comps/uiCompRegistry";
import { ButtonCompIcon, sectionNames } from "lowcoder-design";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { PREVIEW_TEST_ID, previewCalls } from "test/settingTheme/previewApp.test.helpers";
import { makeThemeDetail, renderThemePage, SETTING_TIMEOUT_MS, silenceConsole } from "test/settingTheme/settingTheme.test.helpers";
import { ThemeCompPanel } from "./ThemeCompPanel";

jest.mock("components/PreviewApp", () => require("test/settingTheme/previewApp.test.helpers"));

const THEME = makeThemeDetail({ components: { button: { style: { background: "#abcdef" } } } });
const SEARCH_PLACEHOLDER = "Search components";

/** Fills the registry with the application's comps, and puts the previous content back after the test. */
function loadRealRegistry() {
  // loading every comp logs the keys the locale does not know; that is not what these tests are about
  silenceConsole("warn");
  const before = { ...uiCompRegistry };
  registerRestorer(() => {
    Object.keys(uiCompRegistry).forEach((key) => delete uiCompRegistry[key]);
    Object.assign(uiCompRegistry, before);
  });
  Object.keys(uiCompRegistry).forEach((key) => delete uiCompRegistry[key]);
  loadComps();
}

function renderPanel(props: { theme?: any; onCompStyleChange?: jest.Mock } = {}) {
  const onCompStyleChange = props.onCompStyleChange ?? jest.fn();
  const view = renderThemePage(<ThemeCompPanel theme={props.theme ?? THEME} onCompStyleChange={onCompStyleChange} />);
  return { onCompStyleChange, ...view };
}

const lastPreview = () => previewCalls[previewCalls.length - 1];

beforeEach(() => {
  previewCalls.length = 0;
});

describe("ThemeCompPanel", () => {
  it("lists the registered comps by name under their category and shows no preview before one is picked", () => {
    loadRealRegistry();
    renderPanel();
    expect(screen.getByText(uiCompRegistry.button.name)).toBeInTheDocument();
    expect(screen.queryByTestId(PREVIEW_TEST_ID)).not.toBeInTheDocument();
  }, SETTING_TIMEOUT_MS);

  it("filters the list with the search text, matching the comp keywords case-insensitively", async () => {
    loadRealRegistry();
    const user = setupUser();
    renderPanel();
    expect(screen.getAllByText(uiCompRegistry.table.name).length).toBeGreaterThan(0);
    await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), "  BUTTON ");
    expect(screen.getAllByText(uiCompRegistry.button.name).length).toBeGreaterThan(0);
    expect(screen.queryByText(uiCompRegistry.table.name)).not.toBeInTheDocument();
  }, SETTING_TIMEOUT_MS);

  it("shows nothing when no comp matches, and the full list again once the search is cleared", async () => {
    loadRealRegistry();
    const user = setupUser();
    renderPanel();
    const search = screen.getByPlaceholderText(SEARCH_PLACEHOLDER);
    await user.type(search, "zzzz-no-such-component");
    expect(screen.queryByText(uiCompRegistry.button.name)).not.toBeInTheDocument();
    await user.clear(search);
    expect(screen.getByText(uiCompRegistry.button.name)).toBeInTheDocument();
  }, SETTING_TIMEOUT_MS);

  it("starts with every category section collapsed except dashboards, and a header click opens and closes a section", async () => {
    loadRealRegistry();
    const user = setupUser();
    renderPanel();
    const tile = () => screen.getByText(uiCompRegistry.button.name);
    const formsHeader = () => screen.getByText(uiCompCategoryNames.forms).closest(".section-header") as HTMLElement;
    expect(tile()).not.toBeVisible();
    // the dashboards section is the one that starts open
    const dashboardsComp = Object.values(uiCompRegistry).find((manifest) => manifest.categories.includes("dashboards"))!;
    expect(screen.getAllByText(dashboardsComp.name)[0]).toBeVisible();
    await user.click(formsHeader());
    expect(tile()).toBeVisible();
    await user.click(formsHeader());
    expect(tile()).not.toBeVisible();
  }, SETTING_TIMEOUT_MS);

  it("shows the matches of a search expanded, with a section state of its own that a cleared search forgets", async () => {
    loadRealRegistry();
    const user = setupUser();
    renderPanel();
    const search = screen.getByPlaceholderText(SEARCH_PLACEHOLDER);
    const formsHeader = () => screen.getByText(uiCompCategoryNames.forms).closest(".section-header") as HTMLElement;
    await user.type(search, "button");
    expect(screen.getAllByText(uiCompRegistry.button.name)[0]).toBeVisible();
    await user.click(formsHeader());
    expect(screen.getByText(uiCompRegistry.button.name)).not.toBeVisible();
    await user.clear(search);
    await user.type(search, "button");
    // the collapsed state belonged to the previous search
    expect(screen.getByText(uiCompRegistry.button.name)).toBeVisible();
  }, SETTING_TIMEOUT_MS);

  describe("selecting a comp", () => {
    async function pickButton(user: ReturnType<typeof setupUser>, props: Parameters<typeof renderPanel>[0] = {}) {
      loadRealRegistry();
      const view = renderPanel(props);
      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), "button");
      await user.click(screen.getAllByText(uiCompRegistry.button.name)[0]);
      await screen.findByTestId(PREVIEW_TEST_ID);
      return view;
    }

    it("previews the comp on a one-item page with the theme laid over the default theme", async () => {
      const user = setupUser();
      await pickButton(user);
      const call = lastPreview();
      expect(Object.keys(call.dsl.ui.items)).toHaveLength(1);
      expect(Object.keys(call.dsl.ui.layout)).toEqual(Object.keys(call.dsl.ui.items));
      const [item] = Object.values<any>(call.dsl.ui.items);
      expect(item).toMatchObject({ compType: "button", name: "button1" });
      const [layout] = Object.values<any>(call.dsl.ui.layout);
      // twice the registered width, the registered height, at the fixed corner
      expect(layout).toMatchObject({ w: uiCompRegistry.button.layoutInfo!.w * 2, h: uiCompRegistry.button.layoutInfo!.h, x: 1, y: 1 });
      expect(call.theme).toEqual({ ...defaultTheme, ...THEME });
      expect(screen.getByTestId(PREVIEW_TEST_ID)).toHaveTextContent("button");
    }, SETTING_TIMEOUT_MS);

    it("shows a style editor per style property of the comp, titled by section", async () => {
      const user = setupUser();
      await pickButton(user);
      const headings = screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent);
      expect(headings.length).toBeGreaterThan(0);
      expect(headings).toContain(sectionNames.style);
    }, SETTING_TIMEOUT_MS);

    it("reports an edited style value, with the comp and the style key, after the debounce", async () => {
      const user = setupUser();
      const { onCompStyleChange } = await pickButton(user);
      const radius = await screen.findByPlaceholderText("2px");
      fireEvent.change(radius, { target: { value: "9px" } });
      await waitFor(() => expect(onCompStyleChange).toHaveBeenCalledTimes(1));
      const [compName, styleKey, compStyle] = onCompStyleChange.mock.calls[0];
      expect(compName).toBe("button");
      expect(styleKey).toBe("style");
      expect(compStyle).toMatchObject({ radius: "9px" });
    }, SETTING_TIMEOUT_MS);

    it("starts the style editors from the style the theme already has for that comp", async () => {
      const user = setupUser();
      await pickButton(user);
      const filled = Array.from(document.querySelectorAll<HTMLInputElement>("input")).map((input) => input.value);
      expect(filled).toContain("#abcdef");
    }, SETTING_TIMEOUT_MS);
  });

  describe("comps with their own manifest", () => {
    const SPECIAL_TYPE = "themeProbeComp";
    const PROBE_KEYWORD = "themeprobe";
    const manifest = (overrides: Partial<UICompManifest>): UICompManifest => ({
      name: "Theme Probe",
      enName: "Theme Probe",
      categories: ["forms"],
      keywords: PROBE_KEYWORD,
      icon: ButtonCompIcon,
      ...overrides,
    });
    async function pickProbe(user: ReturnType<typeof setupUser>, probe: UICompManifest) {
      loadRealRegistry();
      registerComp(SPECIAL_TYPE, probe);
      const view = renderPanel();
      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), PROBE_KEYWORD);
      await user.click(screen.getByText(probe.name));
      await screen.findByTestId(PREVIEW_TEST_ID);
      return view;
    }

    it("builds the preview item with the comp's defaultDataFn when it has one", async () => {
      const user = setupUser();
      const marker = { marker: "from-default-data" };
      const defaultDataFn = jest.fn().mockReturnValue(marker);
      await pickProbe(user, manifest({ comp: ButtonComp, defaultDataFn }));
      expect(defaultDataFn).toHaveBeenCalledWith("comp", expect.any(NameGenerator));
      expect(Object.values<any>(lastPreview().dsl.ui.items)[0].comp).toBe(marker);
    }, SETTING_TIMEOUT_MS);

    it("falls back to a 5 by 5 layout, doubled in width, for a comp without layout info", async () => {
      const user = setupUser();
      await pickProbe(user, manifest({ comp: ButtonComp, layoutInfo: undefined }));
      expect(Object.values<any>(lastPreview().dsl.ui.layout)[0]).toMatchObject({ w: 10, h: 5, x: 1, y: 1 });
    }, SETTING_TIMEOUT_MS);

    it("keeps the layout hints of the manifest in the preview layout", async () => {
      const user = setupUser();
      await pickProbe(user, manifest({ comp: ButtonComp, layoutInfo: { w: 3, h: 7, delayCollision: true } }));
      expect(Object.values<any>(lastPreview().dsl.ui.layout)[0]).toMatchObject({ w: 6, h: 7, delayCollision: true });
    }, SETTING_TIMEOUT_MS);

    it("loads a lazy comp and its default data by their module paths", async () => {
      const user = setupUser();
      await pickProbe(
        user,
        manifest({
          lazyLoad: true,
          compName: "ButtonComp",
          compPath: "comps/buttonComp/buttonComp",
          defaultDataFnName: "defaultTableData",
          defaultDataFnPath: "comps/tableComp/mockTableComp",
        })
      );
      const [item] = Object.values<any>(lastPreview().dsl.ui.items);
      expect(item.compType).toBe(SPECIAL_TYPE);
      // the table's sample data came from the module named by the manifest
      expect(item.comp).toEqual(expect.objectContaining({ data: expect.anything() }));
      // the button comp that was loaded is a comp with a style property
      expect(screen.getAllByRole("heading", { level: 4 }).length).toBeGreaterThan(0);
    }, SETTING_TIMEOUT_MS);

    it("also lists the style properties of the container inside a container comp", async () => {
      const user = setupUser();
      loadRealRegistry();
      renderPanel();
      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), "container");
      await user.click(screen.getAllByText(uiCompRegistry.container.name)[0]);
      await screen.findByTestId(PREVIEW_TEST_ID);
      const headings = screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent);
      expect(headings.length).toBeGreaterThan(1);
    }, SETTING_TIMEOUT_MS);
  });
});
