import { createReducer } from "util/reducerUtils";
import { ReduxAction, ReduxActionTypes } from "constants/reduxActionConstants";
import { CommonSettingResponseData, FetchCommonSettingSuccessPayload, ThemeType } from "api/commonSettingApi";
import { omit } from "lodash";

export interface NpmRegistryConfigEntry {
  scope: {
    type: "organization" | "package" | "global";
    pattern?: string;
  };
  registry: {
    url: string;
    auth: {
      type: "none" | "basic" | "bearer";
      credentials?: string;
    };
  };
}

export interface CommonSettingsState {
  settings: {
    npmPlugins?: string[] | null;
    npmTemplates?: string[] | null;
    npmRegistries?: NpmRegistryConfigEntry[] | null
    themeList?: ThemeType[] | null;
    defaultTheme?: string | null;
    defaultHomePage?: string | null;
    restrictNonDevelopersToHomePage?: boolean | null;
    preloadCSS?: string | null;
    preloadJavaScript?: string | null;
    preloadLibs?: string[] | null;
    applyPreloadCSSToHomePage?: boolean | null;
    runJavaScriptInHost?: boolean | null;
    showHeaderInPublicApps?: boolean;
  };
  setResult: boolean;

  fetched: boolean;
  fetching: boolean;
  saving: boolean;
}

/**
 * The settings the server withholds from a sanitized answer (the server's `OrganizationCommonSettings.excludedKeys`
 * that this client keeps). A fetch is authoritative for them: an answer without one removes it from the state.
 */
export const WITHHELD_SETTING_KEYS = [
  "npmRegistries",
  "npmRegistries_updateTime",
  "PASSWORD_RESET_EMAIL_TEMPLATE",
  "PASSWORD_RESET_EMAIL_TEMPLATE_updateTime",
] as const;

const initialState: CommonSettingsState = {
  settings: {},
  setResult: false,
  fetched: false,
  fetching: false,
  saving: false,
};

const commonSettingsReducer = createReducer(initialState, {
  [ReduxActionTypes.FETCH_COMMON_SETTING]: (state: CommonSettingsState) => ({
    ...state,
    fetchingTheme: true,
    fetching: true,
  }),

  [ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS]: (
    state: CommonSettingsState,
    action: ReduxAction<FetchCommonSettingSuccessPayload>
  ): CommonSettingsState => {
    return {
      ...state,
      settings: {
        ...omit(state.settings, WITHHELD_SETTING_KEYS),
        ...action.payload.data,
        themeList: action.payload.data.themeList || [],
        defaultTheme: action.payload.data.defaultTheme || null,
      },
      fetching: false,
      fetched: true,
    };
  },

  [ReduxActionTypes.SET_COMMON_SETTING]: (state: CommonSettingsState) => ({
    ...state,
    setting: true,
  }),

  [ReduxActionTypes.SET_COMMON_SETTING_SUCCESS]: (
    state: CommonSettingsState,
    action: ReduxAction<CommonSettingResponseData>
  ): CommonSettingsState => ({
    ...state,
    settings: {
      ...state.settings,
      ...action.payload,
    },
  }),
});

export default commonSettingsReducer;
