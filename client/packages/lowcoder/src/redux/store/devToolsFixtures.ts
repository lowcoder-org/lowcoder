import _ from "lodash";
import { CommonSettingResponseData, SetCommonSettingPayload } from "api/commonSettingApi";
import { DatasourceConfigType, DatasourceInfo } from "api/datasourceApi";
import { GenericApiResponse } from "api/apiResponses";
import { HomeData } from "api/applicationApi";
import { Datasource } from "constants/datasourceConstants";
import { ReduxAction } from "constants/reduxActionConstants";
import { ApiKey, CurrentUser, defaultCurrentUser, defaultUser, User, UserConnection } from "constants/userConstants";
import { Environment } from "pages/setting/environments/types/environment.types";
import { appReducer, AppState } from "redux/reducers";
import { NpmRegistryConfigEntry } from "redux/reducers/uiReducers/commonSettingsReducer";

/** Planted in every credential of these fixtures; each record also carries a harmless id, so "redacted" differs from "empty". */
export const DEV_TOOLS_SECRET = "SECRET-MARKER-7777";
export const NPM_REGISTRIES_KEY = "npmRegistries";
export const UNRELATED_SETTING_KEY = "someOtherSetting";

export const DATASOURCE_IDS = ["REC-DS-1", "REC-DS-2"] as const;
export const SAVED_DATASOURCE_ID = "REC-DS-3";
export const ENVIRONMENT_IDS = ["REC-ENV-1", "REC-ENV-2"] as const;
export const NPM_URLS = ["https://REC-NPM-1.example", "https://REC-NPM-2.example"] as const;
export const NEW_NPM_URL = "https://REC-NPM-NEW.example";
export const HOME_ORG_ID = "REC-ORG-1";
export const HOME_USER_ID = "REC-HOME-USER-1";
export const PROFILE_USER_ID = "REC-USER-1";
export const CURRENT_USER_ID = "REC-CURRENT-USER-1";
export const CURRENT_USER_PROVIDER = "GITHUB";
export const API_KEY_IDS = ["REC-KEY-1", "REC-KEY-2"] as const;

/** What `AdvancedSetting` and the server hold: the second registry has no `auth.credentials`. */
export type NpmSettings = { npmRegistries: NpmRegistryConfigEntry[] };
type SettingsWithNpm = CommonSettingResponseData & NpmSettings;
/** `/users/currentUser`: `UserDetail` of the server adds `userAuth`, which `CurrentUser` does not declare; `jwt` is the OAuth access token. */
export type CurrentUserAnswer = CurrentUser & { userAuth: { jwt: string; provider: string } };
/** The `user` part of the `/applications/home` answer: shape of `UserHomepageView.S1.json`, values synthetic. */
export type ConnectionWithTokens = UserConnection & { tokens: string[] };
type HomeUserView = {
  id: string;
  passwordResetToken: string;
  passwordResetTokenExpiry: number;
  connections: ConnectionWithTokens[];
  apiKeysList: ApiKey[];
  apiKeys: Array<Pick<ApiKey, "id" | "token">>;
};
export type HomeAnswer = Omit<HomeData, "organization"> & {
  user: HomeUserView;
  organization: HomeData["organization"] & { commonSettings: SettingsWithNpm };
};

/** The npm registries the home answer put into `homeOrg` (`HomeOrgMeta.commonSettings` does not declare them). */
export function homeOrgNpmRegistries(state: AppState): NpmRegistryConfigEntry[] | undefined {
  return (state.ui.application.homeOrg?.commonSettings as SettingsWithNpm | undefined)?.npmRegistries;
}

export function npmRegistries(urls: readonly string[] = NPM_URLS): NpmRegistryConfigEntry[] {
  return urls.map((url, index) => ({
    scope: { type: "global" },
    registry: {
      url,
      auth:
        index === 1
          ? { type: "none" }
          : { type: "bearer", credentials: `${DEV_TOOLS_SECRET}-npm-${index}` },
    },
  }));
}

function datasource(id: string): Datasource {
  return {
    id,
    name: `ds ${id}`,
    type: "restApi",
    organizationId: HOME_ORG_ID,
    datasourceConfig: {
      type: "restApi",
      headers: [{ key: "Authorization", value: `Bearer ${DEV_TOOLS_SECRET}` }],
    } as unknown as DatasourceConfigType,
    creationSource: 0,
    createTime: 1,
  };
}

export function datasourceInfos(): DatasourceInfo[] {
  return DATASOURCE_IDS.map((id) => ({ datasource: datasource(id), edit: true, creatorName: "creator" }));
}

export function savedDatasource(): Datasource {
  return datasource(SAVED_DATASOURCE_ID);
}

export function environments(): Environment[] {
  return ENVIRONMENT_IDS.map((environmentId) => ({
    environmentId,
    environmentName: `env ${environmentId}`,
    environmentApikey: `${DEV_TOOLS_SECRET}-${environmentId}`,
    isMaster: false,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-02",
  }));
}

/** The payload of `FETCH_COMMON_SETTING_SUCCESS`: the answer and the organization it was fetched for. */
export function fetchedCommonSettings(orgId: string = HOME_ORG_ID): GenericApiResponse<SettingsWithNpm> & { orgId: string } {
  return {
    orgId,
    success: true,
    code: 1,
    message: "",
    data: { defaultTheme: "REC-THEME-1", npmRegistries: npmRegistries() },
  };
}

export function setNpmRegistriesRequest(): SetCommonSettingPayload<NpmRegistryConfigEntry[]> {
  return { orgId: HOME_ORG_ID, data: { key: NPM_REGISTRIES_KEY, value: npmRegistries() } };
}

/** A setting of another key whose value happens to have the registry shape: only the key `npmRegistries` is redacted. */
export function setUnrelatedSettingRequest(): SetCommonSettingPayload<NpmRegistryConfigEntry[]> {
  return { orgId: HOME_ORG_ID, data: { key: UNRELATED_SETTING_KEY, value: npmRegistries() } };
}

export function setNpmRegistriesSuccess(urls: readonly string[] = NPM_URLS): NpmSettings {
  return { npmRegistries: npmRegistries(urls) };
}

export function apiKeys(): ApiKey[] {
  return API_KEY_IDS.map((id) => ({
    id,
    name: `key ${id}`,
    description: "masked by the server",
    token: `abcdef...${DEV_TOOLS_SECRET}`,
  }));
}

function connections(prefix: string): ConnectionWithTokens[] {
  return [0, 1].map((index) => ({
    authId: `${prefix}-AUTH-${index}`,
    source: "GITHUB",
    name: `${prefix} connection ${index}`,
    rawUserInfo: { sub: `${prefix}-SUB-${index}` },
    tokens: [`${DEV_TOOLS_SECRET}-access-${index}`, `${DEV_TOOLS_SECRET}-refresh-${index}`],
  }));
}

/** The profile answer of `/users/me`, as the saga stores it. */
export function profileUser(): User {
  return { ...defaultUser, id: PROFILE_USER_ID, username: "profile", connections: connections("PROFILE") };
}

/** The current-user answer of an OAuth sign-in, as `getCurrentUserSaga` puts it into FETCH_CURRENT_USER_SUCCESS. */
export function currentUserAnswer(): CurrentUserAnswer {
  return {
    ...defaultCurrentUser,
    id: CURRENT_USER_ID,
    name: "current",
    userAuth: { jwt: `${DEV_TOOLS_SECRET}-jwt`, provider: CURRENT_USER_PROVIDER },
  };
}

export function homeAnswer(): HomeAnswer {
  return {
    homeApplicationViews: [],
    folderInfoViews: [],
    user: {
      id: HOME_USER_ID,
      passwordResetToken: `${DEV_TOOLS_SECRET}-reset`,
      passwordResetTokenExpiry: 1767225660,
      connections: connections("HOME"),
      apiKeysList: apiKeys(),
      apiKeys: apiKeys().map(({ id, token }) => ({ id, token })),
    },
    organization: {
      id: HOME_ORG_ID,
      name: "home org",
      createdBy: "REC-CREATOR-1",
      commonSettings: { defaultTheme: "REC-THEME-1", npmRegistries: npmRegistries() },
    },
  };
}

/** Recursively freezes plain objects and arrays (functions and the like are left alone), so that a write throws. */
export function deepFreeze<T>(value: T, seen: WeakSet<object> = new WeakSet()): T {
  if (typeof value === "object" && value !== null && !seen.has(value)) {
    seen.add(value);
    Object.values(value).forEach((child) => deepFreeze(child, seen));
    Object.freeze(value);
  }
  return value;
}

/** A private copy of the real reducers' initial state: it holds none of the credential leaves. */
export function initialAppState(): AppState {
  return _.cloneDeep(appReducer(undefined, { type: "@@DEV_TOOLS_FIXTURE_INIT" } as unknown as ReduxAction<undefined>));
}

/** An `AppState` with every one of the seven credential leaves filled, unfrozen. */
export function appStateWithCredentials(): AppState {
  const initial = initialAppState();
  const home = homeAnswer();
  return {
    ...initial,
    entities: { ...initial.entities, datasource: { ...initial.entities.datasource, data: datasourceInfos() } },
    ui: {
      ...initial.ui,
      enterprise: { ...initial.ui.enterprise, environments: environments() },
      commonSettings: { ...initial.ui.commonSettings, settings: { npmRegistries: npmRegistries() } },
      application: { ...initial.ui.application, homeOrg: home.organization },
      users: { ...initial.ui.users, user: profileUser(), currentUser: currentUserAnswer(), apiKeys: apiKeys() },
    },
  };
}

/** The lodash paths of the seven credential leaves of `appStateWithCredentials`, one per element. */
export const APP_STATE_CREDENTIAL_PATHS: readonly string[] = [
  ...DATASOURCE_IDS.map((_id, i) => `entities.datasource.data[${i}].datasource.datasourceConfig`),
  ...ENVIRONMENT_IDS.map((_id, i) => `ui.enterprise.environments[${i}].environmentApikey`),
  "ui.commonSettings.settings.npmRegistries[0].registry.auth.credentials",
  "ui.application.homeOrg.commonSettings.npmRegistries[0].registry.auth.credentials",
  ...[0, 1].map((i) => `ui.users.user.connections[${i}].tokens`),
  "ui.users.currentUser.userAuth.jwt",
  ...API_KEY_IDS.map((_id, i) => `ui.users.apiKeys[${i}].token`),
];
