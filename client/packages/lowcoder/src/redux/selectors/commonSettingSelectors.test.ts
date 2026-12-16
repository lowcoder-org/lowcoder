import { ReduxActionTypes } from "constants/reduxActionConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import {
  getCommonSettings,
  getDefaultHomePage,
  getDefaultTheme,
  getIsCommonSettingFetched,
  getIsCommonSettingFetching,
  getIsCommonSettingSaving,
  getThemeList,
} from "./commonSettingSelectors";

const ORG_ID = "org-1";

test("on the initial state there are no settings and nothing is fetching, saving or fetched", () => {
  const state = initialAppState();

  expect(getCommonSettings(state)).toEqual({});
  expect([getIsCommonSettingFetching(state), getIsCommonSettingSaving(state), getIsCommonSettingFetched(state)]).toEqual([false, false, false]);
  expect([getThemeList(state), getDefaultTheme(state), getDefaultHomePage(state)]).toEqual([undefined, undefined, undefined]);
});

test("a request marks the fetching flag", () => {
  expect(getIsCommonSettingFetching(reduceAll([{ type: ReduxActionTypes.FETCH_COMMON_SETTING }]))).toBe(true);
});

// COV-DEF-133: SET_COMMON_SETTING sets an undeclared field `setting`, so the saving flag never turns on (plans/coverage-defects.md)
describe("COV-DEF-133 a save in progress", () => {
  const saving = reduceAll([{ type: ReduxActionTypes.SET_COMMON_SETTING }]);

  // fix-agnostic: only supported fields are read
  test("the action is reduced and does not touch the fetch flags or the settings", () => {
    expect(getCommonSettings(saving)).toEqual({});
    expect([getIsCommonSettingFetching(saving), getIsCommonSettingFetched(saving)]).toEqual([false, false]);
  });

  it.failing("turns the saving flag on (commonSettingsReducer.ts:88)", () => {
    expect(getIsCommonSettingSaving(saving)).toBe(true);
  });
});

test("the fetched settings give the theme list, the default theme and the fetched flag, with defaults for what is missing", () => {
  const withThemes = reduceAll([
    { type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, payload: { orgId: ORG_ID, data: { themeList: [{ id: "t1" }], defaultTheme: "t1", defaultHomePage: "home" } } },
  ]);
  const bare = reduceAll([{ type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, payload: { orgId: ORG_ID, data: {} } }]);

  expect(getThemeList(withThemes)).toEqual([{ id: "t1" }]);
  expect(getDefaultTheme(withThemes)).toBe("t1");
  expect(getDefaultHomePage(withThemes)).toBe("home");
  expect(getIsCommonSettingFetched(withThemes)).toBe(true);
  expect(getIsCommonSettingFetching(withThemes)).toBe(false);
  expect(getThemeList(bare)).toEqual([]);
  expect(getDefaultTheme(bare)).toBeNull();
});
