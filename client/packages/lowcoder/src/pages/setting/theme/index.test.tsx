import { screen, waitFor } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { THEME_DETAIL, THEME_SETTING } from "constants/routesURL";
import { trans } from "i18n";
import commonSettingsSagas from "redux/sagas/commonSettingsSagas";
import {
  makeTheme,
  makeUser,
  mergeSlices,
  ORG_ID,
  renderThemePage,
  settingsSlice,
  SETTING_TIMEOUT_MS,
  stubCommonSettingsServer,
  userSlice,
} from "test/settingTheme/settingTheme.test.helpers";
import { ThemeHome } from "./index";

jest.mock("components/PreviewApp", () => require("test/settingTheme/previewApp.test.helpers"));
jest.mock("components/ThemeSettingsSelector", () => require("test/settingTheme/themeDetailStubs.test.helpers").selectorModule);
jest.mock("base/codeEditor/codeEditor", () => require("test/settingTheme/themeDetailStubs.test.helpers").codeEditorModule);

const LIGHT = makeTheme("t-light", "Light");

function renderHome(route: string, themes = [LIGHT]) {
  const server = stubCommonSettingsServer({ themeList: themes, defaultTheme: null });
  const view = renderThemePage(<ThemeHome />, {
    route,
    preloadedState: mergeSlices(userSlice(makeUser("admin")), settingsSlice(undefined)),
    sagas: [commonSettingsSagas],
  });
  return { server, ...view };
}

describe("ThemeHome", () => {
  it("fetches the common settings of the user's organization once, when it mounts", async () => {
    const { server, actionsOfType } = renderHome(THEME_SETTING);
    await waitFor(() => expect(server.api.callsTo("get", `/organizations/${ORG_ID}/common-settings`)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.FETCH_COMMON_SETTING)).toHaveLength(1);
    expect(actionsOfType(ReduxActionTypes.FETCH_COMMON_SETTING)[0].payload.orgId).toBe(ORG_ID);
  }, SETTING_TIMEOUT_MS);

  it("shows the theme list at the settings route, filled from what was fetched", async () => {
    renderHome(THEME_SETTING);
    expect(screen.getByText(trans("theme.title"))).toBeInTheDocument();
    expect(await screen.findByText("Light")).toBeInTheDocument();
  }, SETTING_TIMEOUT_MS);

  it("shows the detail page of the theme named in the route, once the fetch has delivered it", async () => {
    renderHome(`${THEME_DETAIL}/${LIGHT.id}`);
    // the page first has no theme to show; the fetched list brings it in
    expect(screen.getByText("Oops! Theme not found.")).toBeInTheDocument();
    expect(await screen.findByText(trans("theme.saveBtn"))).toBeInTheDocument();
    expect(screen.queryByText("Oops! Theme not found.")).not.toBeInTheDocument();
  }, SETTING_TIMEOUT_MS);

  it("renders neither page at another route", () => {
    renderHome("/setting/other");
    expect(screen.queryByText(trans("theme.title"))).not.toBeInTheDocument();
    expect(screen.queryByText(trans("theme.saveBtn"))).not.toBeInTheDocument();
  }, SETTING_TIMEOUT_MS);
});
