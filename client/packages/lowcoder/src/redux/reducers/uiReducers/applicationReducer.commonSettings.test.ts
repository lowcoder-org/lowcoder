import { ReduxAction, ReduxActionTypes } from "constants/reduxActionConstants";
import { appReducer, AppState } from "redux/reducers";
import {
  DEV_TOOLS_SECRET,
  HOME_ORG_ID,
  NPM_URLS,
  fetchedCommonSettings,
  homeAnswer,
  homeOrgNpmRegistries,
  setNpmRegistriesSuccess,
} from "redux/store/devToolsFixtures";

/** The root reducer, as the store runs it: both copies of the organization's settings are kept by their own reducers. */
function reduce(state: AppState | undefined, action: ReduxAction<unknown>): AppState {
  return appReducer(state, action);
}

/** The home answer of a member: the organization has no registries. */
function homeOfMember(): ReduxAction<unknown> {
  const home = homeAnswer();
  const organization = { ...home.organization, commonSettings: { defaultTheme: "REC-THEME-1" } };
  return { type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS, payload: { ...home, organization } };
}

const savedByAdmin = (): ReduxAction<unknown> => ({
  type: ReduxActionTypes.SET_COMMON_SETTING_SUCCESS,
  payload: setNpmRegistriesSuccess(),
});

const fetchedAsMember = (): ReduxAction<unknown> => ({
  type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS,
  payload: { ...fetchedCommonSettings(), data: { defaultTheme: "REC-THEME-1", themeList: [] } },
});

const fetchedAsAdmin = (): ReduxAction<unknown> => ({
  type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS,
  payload: fetchedCommonSettings(),
});

describe("the registries of the organization settings, through the root reducer", () => {
  test("admin save, then a sanitized member fetch: both copies lose the registries", () => {
    const home = reduce(undefined, homeOfMember());
    const saved = reduce(home, savedByAdmin());
    console.log("[applicationReducer] after save", JSON.stringify([saved.ui.commonSettings.settings.npmRegistries, homeOrgNpmRegistries(saved)]));
    expect(saved.ui.commonSettings.settings.npmRegistries?.[0].registry.auth.credentials).toContain(DEV_TOOLS_SECRET);
    expect(homeOrgNpmRegistries(saved)?.[0].registry.auth.credentials).toContain(DEV_TOOLS_SECRET);

    const member = reduce(saved, fetchedAsMember());

    console.log("[applicationReducer] after member fetch", JSON.stringify([member.ui.commonSettings.settings, member.ui.application.homeOrg]));
    expect(member.ui.commonSettings.settings.npmRegistries).toBeUndefined();
    expect(homeOrgNpmRegistries(member)).toBeUndefined();
    expect(JSON.stringify(member)).not.toContain(DEV_TOOLS_SECRET);
    // everything else of the organization stays
    expect(member.ui.application.homeOrg?.id).toBe(HOME_ORG_ID);
    expect(member.ui.application.homeOrg?.commonSettings.defaultTheme).toBe("REC-THEME-1");
  });

  test("a fetch that carries the registries replaces the copy in the organization", () => {
    const home = reduce(undefined, homeOfMember());

    const admin = reduce(home, fetchedAsAdmin());

    expect(homeOrgNpmRegistries(admin)?.map((entry) => entry.registry.url)).toEqual([...NPM_URLS]);
    expect(admin.ui.commonSettings.settings.npmRegistries?.map((entry) => entry.registry.url)).toEqual([...NPM_URLS]);
  });

  test("a fetch before the home data is a no-op for the organization", () => {
    const fetched = reduce(undefined, fetchedAsAdmin());
    expect(fetched.ui.application.homeOrg).toBeUndefined();
  });
});
