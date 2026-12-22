import _ from "lodash";
import { render, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { AppSettingsComp } from "comps/comps/appSettingsComp";
import { AppSettingContext, AppSettingType } from "comps/utils/appSettingContext";
import { DEFAULT_THEMEID } from "comps/utils/themeUtil";
import { AppTypeEnum } from "constants/applicationConstants";
import { mountAppRoot, mountComp, EMPTY_APP_DSL } from "test/compHarness.test.helpers";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { JSONObject } from "util/jsonTypes";

const THEMES = [
  { id: "t-1", name: "Ocean", updateTime: 1, theme: { primary: "#0000ff", canvas: "#eeeeff", primarySurface: "#ccccff" } },
  { id: "t-2", name: "Forest", updateTime: 2, theme: { primary: "#00aa00", canvas: "#eeffee", primarySurface: "#ccffcc" } },
];
const application = (applicationType: AppTypeEnum, applicationId = "app-1") => ({ applicationId, applicationType });
const preloaded = (overrides: PreloadedState = {}): PreloadedState =>
  _.merge({ ui: { commonSettings: { settings: { themeList: THEMES, defaultTheme: "t-2" } } } }, overrides) as PreloadedState;

async function renderSettings(value: JSONObject, settingType: AppSettingType, state: PreloadedState = preloaded()) {
  const app = await mountAppRoot(EMPTY_APP_DSL);
  const mounted = await mountComp(AppSettingsComp, value);
  const store = createTestStore({ preloadedState: state }).store;
  const view = render(
    app.wrap(
      () => (
        <AppSettingContext.Provider value={{ settingType }}>{mounted.comp().getPropertyView()}</AppSettingContext.Provider>
      ),
      store
    )
  );
  return { mounted, view, store };
}

describe("AppSettingsComp model", () => {
  it("exposes the max width as a number and keeps the other settings as given", async () => {
    const mounted = await mountComp(AppSettingsComp, { title: "My app", maxWidth: { dropdown: "1440" }, gridColumns: 12 });
    const view = mounted.comp().getView();
    expect(view.maxWidth).toBe(1440);
    expect(view.title).toBe("My app");
    expect(view.gridColumns).toBe(12);
  });

  it("uses the typed pixel width for a user-defined max width", async () => {
    const mounted = await mountComp(AppSettingsComp, { maxWidth: { dropdown: "__USER_DEFINE", input: 1234 } });
    expect(mounted.comp().getView().maxWidth).toBe(1234);
  });

  it("starts from the documented defaults", async () => {
    const mounted = await mountComp(AppSettingsComp, {});
    const view = mounted.comp().getView();
    expect(view.themeId).toBe(DEFAULT_THEMEID);
    expect(view.showHeaderInPublic).toBe(true);
    expect(view.preventAppStylesOverwriting).toBe(true);
    expect(view.disableCollision).toBe(false);
    expect(view.lowcoderCompVersion).toBe("latest");
    expect(view.gridColumns).toBe(24);
    expect(view.gridRowHeight).toBe(8);
    expect(view.maxWidth).toBe(1920);
  });
});

describe("AppSettingsComp general settings", () => {
  it("shows the title, description and shortcut sections", async () => {
    await renderSettings({}, "setting");

    expect(screen.getByText(trans("appSetting.appTitle"))).toBeInTheDocument();
    expect(screen.getByText("Shortcuts")).toBeInTheDocument();
  });

  it("offers the component version section only for an application that is not an aggregation layout", async () => {
    const normal = await renderSettings(
      {},
      "setting",
      preloaded({ ui: { application: { currentApplication: application(AppTypeEnum.Application) } } } as any)
    );
    expect(screen.getByText("Lowcoder Comps")).toBeInTheDocument();
    normal.view.unmount();

    const nav = await renderSettings(
      {},
      "setting",
      preloaded({ ui: { application: { currentApplication: application(AppTypeEnum.NavLayout) } } } as any)
    );
    expect(screen.queryByText("Lowcoder Comps")).toBeNull();
    nav.view.unmount();

    await renderSettings({}, "setting");
    expect(screen.queryByText("Lowcoder Comps")).toBeNull();
  });

  it("lists the published versions of the components package, newest first, after 'latest'", async () => {
    const user = setupUser();
    await renderSettings(
      {},
      "setting",
      preloaded({
        ui: { application: { currentApplication: application(AppTypeEnum.Application) } },
        npmPlugin: { packageMeta: { "lowcoder-comps": { versions: { "1.0.0": {}, "1.1.0": {}, "2.0.0": {} } } } },
      } as any)
    );

    await user.click(screen.getByText("latest"));

    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["latest", "2.0.0", "1.1.0", "1.0.0"]);
  });
});

describe("AppSettingsComp canvas settings", () => {
  it("lists the themes of the workspace and marks the default one", async () => {
    const user = setupUser();
    await renderSettings({}, "canvas");

    await user.click(screen.getByText("Forest"));

    expect(await screen.findAllByText("Ocean")).not.toHaveLength(0);
    expect(screen.getAllByText("Forest").length).toBeGreaterThan(0);
    // only the default theme carries the "Default" tag
    const tags = screen.getAllByText(trans("appSetting.default"));
    expect(tags.length).toBeGreaterThan(0);
    tags.forEach((tag) => expect(tag.parentElement).toHaveTextContent("Forest"));
  });

  it("falls back to the default theme id when the stored theme no longer exists", async () => {
    const { mounted } = await renderSettings({ themeId: "deleted-theme" }, "canvas");
    await waitFor(() => expect(mounted.comp().getView().themeId).toBe(DEFAULT_THEMEID));
  });

  it("keeps an existing theme id", async () => {
    const { mounted } = await renderSettings({ themeId: "t-1" }, "canvas");
    expect(mounted.comp().getView().themeId).toBe("t-1");
  });

  it("choosing the workspace default theme stores the default marker, another theme stores its id", async () => {
    const user = setupUser();
    const { mounted } = await renderSettings({ themeId: "t-1" }, "canvas");

    await user.click(screen.getAllByText("Ocean")[0]);
    await user.click((await screen.findAllByText("Forest"))[0]);
    await waitFor(() => expect(mounted.comp().getView().themeId).toBe(DEFAULT_THEMEID));

    await user.click(screen.getAllByText("Forest")[0]);
    await user.click((await screen.findAllByText("Ocean"))[0]);
    await waitFor(() => expect(mounted.comp().getView().themeId).toBe("t-1"));
  });

  it("shows the canvas fields for a normal application", async () => {
    await renderSettings({}, "canvas", preloaded({ ui: { application: { currentApplication: application(AppTypeEnum.Application) } } } as any));
    [
      trans("appSetting.gridColumns"),
      trans("appSetting.gridRowHeight"),
      trans("appSetting.gridRowCount"),
      trans("appSetting.gridPaddingX"),
      trans("appSetting.gridBgImage"),
    ].forEach((label) => expect(screen.getByText(label)).toBeInTheDocument());
  });

  it("hides the width and grid fields of an aggregation layout but keeps padding and background", async () => {
    await renderSettings({}, "canvas", preloaded({ ui: { application: { currentApplication: application(AppTypeEnum.MobileTabLayout) } } } as any));
    expect(screen.queryByText(trans("appSetting.gridColumns"))).toBeNull();
    expect(screen.queryByText(trans("appSetting.gridRowHeight"))).toBeNull();
    expect(screen.queryByText(trans("appSetting.canvasMaxWidth"))).toBeNull();
    expect(screen.getByText(trans("appSetting.gridPaddingX"))).toBeInTheDocument();
    expect(screen.getByText(trans("appSetting.gridBgImage"))).toBeInTheDocument();
  });

  it("offers creating a theme in the dropdown only for an app that is not the public sample", async () => {
    const user = setupUser();
    await renderSettings({}, "canvas");
    await user.click(screen.getByText("Forest"));
    expect(await screen.findByText(trans("appSetting.themeCreate"))).toBeInTheDocument();
  });

  it("does not offer creating a theme for the public application", async () => {
    const user = setupUser();
    await renderSettings({}, "canvas", preloaded({ ui: { application: { currentApplication: application(AppTypeEnum.Application, "public_app") } } } as any));
    await user.click(screen.getByText("Forest"));
    await screen.findAllByText("Ocean");
    expect(screen.queryByText(trans("appSetting.themeCreate"))).toBeNull();
  });
});
