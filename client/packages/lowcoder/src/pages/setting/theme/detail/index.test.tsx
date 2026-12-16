import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Link, Route } from "react-router-dom";
import { ThemeType } from "api/commonSettingApi";
import { loadComps } from "comps";
import { uiCompRegistry } from "comps/uiCompRegistry";
import { THEME_DETAIL, THEME_DETAIL_URL, THEME_SETTING } from "constants/routesURL";
import { trans } from "i18n";
import commonSettingsSagas from "redux/sagas/commonSettingsSagas";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { PREVIEW_TEST_ID, previewCalls } from "test/settingTheme/previewApp.test.helpers";
import {
  CHART_EDITOR_TEST_ID,
  selectorChanges,
  selectorProps,
} from "test/settingTheme/themeDetailStubs.test.helpers";
import {
  destroyStaticModalsAfterTest,
  makeTheme,
  makeUser,
  mergeSlices,
  renderThemePage,
  settingsSlice,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  silenceConsole,
  spyHistoryPush,
  stubCommonSettingsServer,
  userSlice,
} from "test/settingTheme/settingTheme.test.helpers";
import ThemeDetailPage from "./index";

jest.mock("components/PreviewApp", () => require("test/settingTheme/previewApp.test.helpers"));
jest.mock("components/ThemeSettingsSelector", () => require("test/settingTheme/themeDetailStubs.test.helpers").selectorModule);
jest.mock("base/codeEditor/codeEditor", () => require("test/settingTheme/themeDetailStubs.test.helpers").codeEditorModule);

// file-saver writes through the browser's download machinery, which jsdom does not have. The factory reads the variable lazily.
let mockSaveAs: jest.Mock;
jest.mock("file-saver", () => ({ saveAs: (...args: unknown[]) => mockSaveAs(...args) }));

const THEME_ID = "t-brand";
const OTHER_ID = "t-other";
const BRAND = makeTheme(THEME_ID, "Brand", { primary: "#3377FF", chart: '{"color":["#111"]}' });
const OTHER = makeTheme(OTHER_ID, "Other", { primary: "#999999" });
const NEW_PRIMARY = "#ff0066";

async function renderDetail(options: { themes?: ThemeType[]; serverThemes?: ThemeType[]; themeId?: string; refuse?: string[] } = {}) {
  const themes = options.themes ?? [BRAND, OTHER];
  const themeId = options.themeId ?? THEME_ID;
  const server = stubCommonSettingsServer({ themeList: options.serverThemes ?? themes, defaultTheme: null }, options.refuse);
  const historyPush = spyHistoryPush();
  const view = renderThemePage(
    <>
      <Link to="/elsewhere">go elsewhere</Link>
      <Route path={THEME_DETAIL_URL} component={ThemeDetailPage} />
    </>,
    {
      route: `${THEME_DETAIL}/${themeId}`,
      preloadedState: mergeSlices(userSlice(makeUser("admin")), settingsSlice(themes)),
      sagas: [commonSettingsSagas],
    }
  );
  // the first mount suspends on the lazily loaded chart editor; the page exists once the editor does
  if (themes.some((theme) => theme.id === themeId)) {
    await screen.findByTestId(CHART_EDITOR_TEST_ID);
  }
  return { server, historyPush, ...view };
}

const saveButton = () => screen.getByRole("button", { name: trans("theme.saveBtn") });
const resetButton = () => screen.getByRole("button", { name: new RegExp(trans("reset")) });
const exportButton = () => screen.getByRole("button", { name: trans("theme.exportTheme") });
const lastPreview = () => previewCalls[previewCalls.length - 1];

/** Presses the stub selector of `key`, which emits `change` through the page's `configChange`. */
function emit(key: string, change: Record<string, unknown>) {
  selectorChanges[key] = change;
  fireEvent.click(screen.getByRole("button", { name: `change ${key}` }));
}
const propsOf = (key: string) => selectorProps(document.body, key);

beforeEach(() => {
  previewCalls.length = 0;
  Object.keys(selectorChanges).forEach((key) => delete selectorChanges[key]);
  mockSaveAs = jest.fn();
  destroyStaticModalsAfterTest();
});

describe("ThemeDetailPage", () => {
  describe("a theme that does not exist", () => {
    it("says so and leads back to the theme list", async () => {
      const user = setupUser();
      const { historyPush } = await renderDetail({ themeId: "no-such-theme" });
      expect(screen.getByText("Oops! Theme not found.")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Back to Themes" }));
      expect(historyPush).toHaveBeenCalledWith(THEME_SETTING);
    });

    it("says so when the organization has no themes at all", async () => {
      await renderDetail({ themes: [] });
      expect(screen.getByText("Oops! Theme not found.")).toBeInTheDocument();
    });
  });

  describe("a theme that exists", () => {
    it("shows its name in the breadcrumb and the list link leads back", async () => {
      const user = setupUser();
      const { historyPush } = await renderDetail();
      expect(screen.getByText("Brand")).toBeInTheDocument();
      await user.click(screen.getByText(trans("settings.theme")));
      expect(historyPush).toHaveBeenCalledWith(THEME_SETTING);
    }, SETTING_TIMEOUT_MS);

    it("hands every settings group the value the theme holds for it", async () => {
      const rich = makeTheme(THEME_ID, "Rich", {
        primary: "#010101",
        primarySurface: "#020202",
        border: "#030303",
        textLight: "#040404",
        textDark: "#050505",
        fontFamily: "Inter",
        radius: "7px",
        borderWidth: "2px",
        borderStyle: "dashed",
        margin: "5px",
        padding: "6px",
        showComponentLoadingIndicators: false,
        showDataLoadingIndicators: true,
        dataLoadingIndicator: "skeleton",
        gridColumns: "12",
        gridRowHeight: "10",
        gridRowCount: 40,
        gridPaddingX: 3,
        gridPaddingY: 4,
        canvas: "#060606",
        gridBgImage: "url(a.png)",
        gridBgImageRepeat: "repeat-x",
        gridBgImageSize: "cover",
        gridBgImagePosition: "center",
        gridBgImageOrigin: "padding-box",
      });
      await renderDetail({ themes: [rich] });
      const expectations: Array<[string, string, unknown]> = [
        ["primary", "color", "#010101"],
        ["primarySurface", "color", "#020202"],
        ["border", "color", "#030303"],
        ["textLight", "color", "#040404"],
        ["textDark", "color", "#050505"],
        ["fontFamily", "fontFamily", "Inter"],
        ["radius", "radius", "7px"],
        ["borderWidth", "borderWidth", "2px"],
        ["borderStyle", "borderStyle", "dashed"],
        ["margin", "margin", "5px"],
        ["padding", "padding", "6px"],
        ["showComponentLoadingIndicators", "showComponentLoadingIndicators", false],
        ["showDataLoadingIndicators", "showDataLoadingIndicators", true],
        ["dataLoadingIndicator", "dataLoadingIndicator", "skeleton"],
        ["gridColumns", "gridColumns", "12"],
        ["gridRowHeight", "gridRowHeight", "10"],
        ["gridRowCount", "gridRowCount", 40],
        ["gridPaddingX", "gridPaddingX", 3],
        ["gridPaddingY", "gridPaddingY", 4],
        ["canvas", "color", "#060606"],
        ["gridBgImage", "gridBgImage", "url(a.png)"],
        ["gridBgImageRepeat", "gridBgImageRepeat", "repeat-x"],
        ["gridBgImageSize", "gridBgImageSize", "cover"],
        ["gridBgImagePosition", "gridBgImagePosition", "center"],
        ["gridBgImageOrigin", "gridBgImageOrigin", "padding-box"],
      ];
      expectations.forEach(([key, prop, value]) => expect({ key, value: propsOf(key)[prop] }).toEqual({ key, value }));
      expect(propsOf("dataLoadingIndicator").showVarName).toBe(false);
    }, SETTING_TIMEOUT_MS);

    it("falls back to the deprecated border colour and border radius keys", async () => {
      const legacy = makeTheme(THEME_ID, "Legacy", { border: undefined, borderColor: "#aabbcc", radius: undefined, borderRadius: "11px" });
      await renderDetail({ themes: [legacy] });
      expect(propsOf("border").color).toBe("#aabbcc");
      expect(propsOf("radius").radius).toBe("11px");
    }, SETTING_TIMEOUT_MS);

    it("previews the theme in every preview and fills the chart editor with its chart json", async () => {
      await renderDetail();
      expect(previewCalls.length).toBeGreaterThan(0);
      previewCalls.forEach((call) => expect(call.theme).toEqual(BRAND.theme));
      expect(screen.getAllByTestId(PREVIEW_TEST_ID).length).toBeGreaterThanOrEqual(5);
      expect(screen.getByTestId(CHART_EDITOR_TEST_ID)).toHaveValue(BRAND.theme.chart);
    }, SETTING_TIMEOUT_MS);

    it("keeps Save and Reset disabled while nothing has changed", async () => {
      await renderDetail();
      expect(saveButton()).toBeDisabled();
      expect(resetButton()).toBeDisabled();
    }, SETTING_TIMEOUT_MS);
  });

  describe("editing", () => {
    it("applies a changed value to the theme, previews it and enables Save and Reset", async () => {
      await renderDetail();
      emit("primary", { color: NEW_PRIMARY });
      expect(lastPreview().theme.primary).toBe(NEW_PRIMARY);
      expect(propsOf("primary").color).toBe(NEW_PRIMARY);
      expect(saveButton()).toBeEnabled();
      expect(resetButton()).toBeEnabled();
    }, SETTING_TIMEOUT_MS);

    it.each([
      ["primary", { color: "#010101" }, "primary", "#010101"],
      ["primarySurface", { color: "#020202" }, "primarySurface", "#020202"],
      ["border", { color: "#030303" }, "border", "#030303"],
      ["textLight", { color: "#040404" }, "textLight", "#040404"],
      ["textDark", { color: "#050505" }, "textDark", "#050505"],
      ["fontFamily", { fontFamily: "Inter" }, "fontFamily", "Inter"],
      ["radius", { radius: "7px" }, "radius", "7px"],
      ["borderWidth", { borderWidth: "2px" }, "borderWidth", "2px"],
      ["borderStyle", { borderStyle: "dashed" }, "borderStyle", "dashed"],
      ["margin", { margin: "5px" }, "margin", "5px"],
      ["padding", { padding: "6px" }, "padding", "6px"],
      ["showComponentLoadingIndicators", { showComponentLoadingIndicators: false }, "showComponentLoadingIndicators", false],
      ["showDataLoadingIndicators", { showDataLoadingIndicators: false }, "showDataLoadingIndicators", false],
      ["dataLoadingIndicator", { dataLoadingIndicator: "skeleton" }, "dataLoadingIndicator", "skeleton"],
      ["gridColumns", { gridColumns: "12" }, "gridColumns", "12"],
      ["gridRowHeight", { gridRowHeight: "10" }, "gridRowHeight", "10"],
      ["gridRowCount", { gridRowCount: 40 }, "gridRowCount", 40],
      ["gridPaddingX", { gridPaddingX: 3 }, "gridPaddingX", 3],
      ["gridPaddingY", { gridPaddingY: 4 }, "gridPaddingY", 4],
      ["canvas", { color: "#060606" }, "canvas", "#060606"],
      ["gridBgImage", { gridBgImage: "url(a.png)" }, "gridBgImage", "url(a.png)"],
      ["gridBgImageRepeat", { gridBgImageRepeat: "repeat-x" }, "gridBgImageRepeat", "repeat-x"],
      ["gridBgImageSize", { gridBgImageSize: "cover" }, "gridBgImageSize", "cover"],
      ["gridBgImagePosition", { gridBgImagePosition: "center" }, "gridBgImagePosition", "center"],
      ["gridBgImageOrigin", { gridBgImageOrigin: "padding-box" }, "gridBgImageOrigin", "padding-box"],
    ])("stores what the %s selector reports under that key of the theme", async (key, change, themeKey, expected) => {
      await renderDetail();
      emit(key, change);
      expect(lastPreview().theme[themeKey as keyof typeof BRAND.theme]).toBe(expected);
      expect(saveButton()).toBeEnabled();
    }, SETTING_TIMEOUT_MS);

    it("takes the first defined value among the reported params, whatever the field is called", async () => {
      await renderDetail();
      // undefined entries are skipped, and the value is not read from a field of a particular name
      emit("radius", { color: undefined, radius: undefined, borderStyle: "13px", margin: "99px" });
      expect(lastPreview().theme.radius).toBe("13px");
    }, SETTING_TIMEOUT_MS);

    it("ignores a change to the value the theme already has", async () => {
      await renderDetail();
      const rendersBefore = previewCalls.length;
      emit("primary", { color: BRAND.theme.primary });
      expect(previewCalls.length).toBe(rendersBefore);
      expect(saveButton()).toBeDisabled();
    }, SETTING_TIMEOUT_MS);

    it("restores the saved theme on Reset", async () => {
      await renderDetail();
      emit("primary", { color: NEW_PRIMARY });
      fireEvent.click(resetButton());
      expect(lastPreview().theme).toEqual(BRAND.theme);
      expect(saveButton()).toBeDisabled();
    }, SETTING_TIMEOUT_MS);

    it("stores the chart editor's text as the chart, and no chart when the editor is emptied", async () => {
      await renderDetail();
      const editor = await screen.findByTestId(CHART_EDITOR_TEST_ID);
      fireEvent.change(editor, { target: { value: '{"color":["#222"]}' } });
      expect(lastPreview().theme.chart).toBe('{"color":["#222"]}');
      fireEvent.change(editor, { target: { value: "" } });
      expect(lastPreview().theme.chart).toBeUndefined();
      expect(saveButton()).toBeEnabled();
    }, SETTING_TIMEOUT_MS);

    describe("component styles", () => {
      it("keeps the style a user edits for a component under that component and style key", async () => {
        silenceConsole("warn");
        const user = setupUser();
        const before = { ...uiCompRegistry };
        registerRestorer(() => {
          Object.keys(uiCompRegistry).forEach((key) => delete uiCompRegistry[key]);
          Object.assign(uiCompRegistry, before);
        });
        Object.keys(uiCompRegistry).forEach((key) => delete uiCompRegistry[key]);
        loadComps();
        await renderDetail();
        await user.type(screen.getByPlaceholderText("Search components"), "button");
        await user.click(screen.getAllByText(uiCompRegistry.button.name)[0]);
        const radius = await screen.findByPlaceholderText("2px");
        fireEvent.change(radius, { target: { value: "9px" } });
        await waitFor(() => expect(saveButton()).toBeEnabled());
        expect(lastPreview().theme.components).toMatchObject({ button: { style: { radius: "9px" } } });
      }, SETTING_FLOW_TIMEOUT_MS);
    });
  });

  describe("saving", () => {
    it("writes the edited theme into the fetched list in place, stamps the time, and confirms", async () => {
      const user = setupUser();
      // the server also has a theme the page's store does not know yet: the save is built from the fetched list
      const ADDED_ELSEWHERE = makeTheme("t-added", "Added elsewhere");
      const { server, messages } = await renderDetail({ serverThemes: [BRAND, OTHER, ADDED_ELSEWHERE] });
      emit("primary", { color: NEW_PRIMARY });
      await user.click(saveButton());
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.saveSuccessMsg")));
      const [put] = server.puts();
      expect(put.key).toBe("themeList");
      expect(put.value).toHaveLength(3);
      expect(put.value[2]).toEqual(ADDED_ELSEWHERE);
      expect(put.value[0]).toMatchObject({ id: THEME_ID, name: "Brand", theme: { ...BRAND.theme, primary: NEW_PRIMARY } });
      expect(put.value[0].updateTime).toBeGreaterThan(BRAND.updateTime);
      // the other theme is left as the server had it
      expect(put.value[1]).toEqual(OTHER);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("treats the saved theme as the new baseline: Save and Reset are disabled again", async () => {
      const user = setupUser();
      const { messages } = await renderDetail();
      emit("primary", { color: NEW_PRIMARY });
      await user.click(saveButton());
      await waitFor(() => expect(messages.success).toHaveBeenCalled());
      await waitFor(() => expect(saveButton()).toBeDisabled());
      expect(resetButton()).toBeDisabled();
      // resetting after a save does not bring the old theme back
      expect(lastPreview().theme.primary).toBe(NEW_PRIMARY);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("tells the user and keeps the edit when the server refuses the list", async () => {
      const user = setupUser();
      const { server, messages } = await renderDetail({ refuse: ["themeList"] });
      emit("primary", { color: NEW_PRIMARY });
      await user.click(saveButton());
      await waitFor(() => expect(messages.error).toHaveBeenCalled());
      expect(messages.success).not.toHaveBeenCalled();
      expect(saveButton()).toBeEnabled();
      expect(messages.error).toHaveBeenCalledWith("refused themeList");
      expect(server.puts()).toHaveLength(1);
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("exporting", () => {
    it("downloads the theme with its current edits as <name>.json", async () => {
      const user = setupUser();
      await renderDetail();
      emit("primary", { color: NEW_PRIMARY });
      await user.click(exportButton());
      await waitFor(() => expect(mockSaveAs).toHaveBeenCalledTimes(1));
      const [blob, filename] = mockSaveAs.mock.calls[0];
      expect(filename).toBe("Brand.json");
      const text = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(blob);
      });
      expect(JSON.parse(text).theme.theme.primary).toBe(NEW_PRIMARY);
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("leaving with unsaved edits", () => {
    it("lets the user leave freely while nothing has changed", async () => {
      const user = setupUser();
      await renderDetail();
      await user.click(screen.getByText("go elsewhere"));
      expect(screen.queryByText(trans("theme.leaveTipTitle"))).not.toBeInTheDocument();
    }, SETTING_TIMEOUT_MS);

    it("asks first when there are unsaved edits, and stays when the user does not confirm", async () => {
      const user = setupUser();
      const { historyPush } = await renderDetail();
      emit("primary", { color: NEW_PRIMARY });
      await user.click(screen.getByText("go elsewhere"));
      expect(await screen.findByText(trans("theme.leaveTipTitle"))).toBeInTheDocument();
      expect(screen.getByText(trans("theme.leaveTipContent"))).toBeInTheDocument();
      expect(historyPush).not.toHaveBeenCalled();
      // the router did not move: the editor and its edit are still there
      expect(saveButton()).toBeEnabled();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("lets the user through without asking again once they have confirmed leaving", async () => {
      const user = setupUser();
      const { historyPush } = await renderDetail();
      emit("primary", { color: NEW_PRIMARY });
      await user.click(screen.getByText("go elsewhere"));
      const dialog = (await screen.findByText(trans("theme.leaveTipTitle"))).closest(".ant-modal-confirm") as HTMLElement;
      await user.click(within(dialog).getByRole("button", { name: trans("theme.leaveTipOkText") }));
      await waitFor(() => expect(historyPush).toHaveBeenCalledWith("/elsewhere"));
      // the page keeps its own "may leave" flag: the next navigation attempt is not blocked
      await user.click(screen.getByText("go elsewhere"));
      // the router let the navigation through: the detail route no longer matches, so the page is gone
      await waitFor(() => expect(screen.queryByText(trans("theme.saveBtn"))).not.toBeInTheDocument());
    }, SETTING_FLOW_TIMEOUT_MS);

    it("goes on to the requested page once the user confirms", async () => {
      const user = setupUser();
      const { historyPush } = await renderDetail();
      emit("primary", { color: NEW_PRIMARY });
      await user.click(screen.getByText("go elsewhere"));
      const dialog = (await screen.findByText(trans("theme.leaveTipTitle"))).closest(".ant-modal-confirm") as HTMLElement;
      await user.click(within(dialog).getByRole("button", { name: trans("theme.leaveTipOkText") }));
      await waitFor(() => expect(historyPush).toHaveBeenCalledWith("/elsewhere"));
    }, SETTING_FLOW_TIMEOUT_MS);
  });
});
