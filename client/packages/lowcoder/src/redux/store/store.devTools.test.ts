import { Action, StoreEnhancer } from "redux";
import log from "loglevel";
import { DatasourceApi } from "api/datasourceApi";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import _ from "lodash";
import { REDACTED_VALUE } from "constants/apiConstants";
import { createDatasource } from "redux/reduxActions/datasourceActions";
import {
  datasourceRequest,
  datasourceRequestConfig,
  outcomeOfInterceptor,
  SECRET_MARKER,
  timeoutAxiosError,
} from "api/datasourceFailureFixtures";
import { ReduxAction } from "constants/reduxActionConstants";
import { defaultCurrentUser } from "constants/userConstants";
import { DatasourceInfo } from "api/datasourceApi";
import { Datasource } from "constants/datasourceConstants";
import { AppState } from "redux/reducers";
import { fetchEnvironmentsSuccess } from "redux/reduxActions/enterpriseActions";
import { fetchApiKeysSuccess } from "redux/reduxActions/userActions";
import {
  API_KEY_IDS,
  ConnectionWithTokens,
  CURRENT_USER_ID,
  CURRENT_USER_PROVIDER,
  CurrentUserAnswer,
  DATASOURCE_IDS,
  DEV_TOOLS_SECRET,
  ENVIRONMENT_IDS,
  HOME_ORG_ID,
  HOME_USER_ID,
  HomeAnswer,
  NEW_NPM_URL,
  NPM_URLS,
  NpmSettings,
  PROFILE_USER_ID,
  SAVED_DATASOURCE_ID,
  apiKeys,
  currentUserAnswer,
  datasourceInfos,
  environments,
  homeAnswer,
  homeOrgNpmRegistries,
  initialAppState,
  profileUser,
  savedDatasource,
  setNpmRegistriesSuccess,
} from "./devToolsFixtures";
import { sanitizeDevToolsAction, sanitizeDevToolsState } from "./devToolsSanitizer";
import { reduxStore } from "./store";

type ActionSanitizer = <A extends Action>(action: A) => A;
type StateSanitizer = <S>(state: S) => S;
/** What the extension receives per step: the sanitized state, and for a dispatch also the sanitized action. */
type DevToolsRecord = { action?: unknown; state: unknown };
type MockedDevToolsModule = {
  mockDevTools: {
    actionSanitizer?: ActionSanitizer;
    stateSanitizer?: StateSanitizer;
    recorded: DevToolsRecord[];
  };
};

const { mockDevTools } = jest.requireMock<MockedDevToolsModule>(
  "redux-devtools-extension/logOnlyInProduction",
);

/**
 * The mocked extension keeps what it received in a plain object (not jest.fn, which resetMocks clears) that it exports
 * itself: the store module runs its `createStore` at import time, before this file's own variables exist.
 * It follows `logOnly` (`redux-devtools-extension/logOnly.js:18-24`): on creation it records the sanitized initial
 * state; per dispatch it lets the real dispatch run FIRST, then records the sanitized action and the sanitized
 * post-dispatch state.
 */
jest.mock("redux-devtools-extension/logOnlyInProduction", () => {
  const mockDevTools: {
    actionSanitizer?: ActionSanitizer;
    stateSanitizer?: StateSanitizer;
    recorded: DevToolsRecord[];
  } = { recorded: [] };
  return {
    mockDevTools,
    composeWithDevTools:
      (options: { actionSanitizer: ActionSanitizer; stateSanitizer: StateSanitizer }) =>
      (...enhancers: StoreEnhancer[]) => {
        mockDevTools.actionSanitizer = options.actionSanitizer;
        mockDevTools.stateSanitizer = options.stateSanitizer;
        const monitor: StoreEnhancer =
          (createStore) => (reducer, preloaded) => {
            const store = createStore(reducer, preloaded);
            mockDevTools.recorded.push({ state: mockDevTools.stateSanitizer?.(store.getState()) });
            return {
              ...store,
              dispatch: ((action: Action) => {
                const result = store.dispatch(action as never);
                mockDevTools.recorded.push({
                  action: mockDevTools.actionSanitizer?.(action),
                  state: mockDevTools.stateSanitizer?.(store.getState()),
                });
                return result;
              }) as typeof store.dispatch,
            };
          };
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        return require("redux").compose(...enhancers, monitor);
      },
  };
});

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: {
    open: jest.fn(),
    destroy: jest.fn(),
    error: jest.fn(),
    success: jest.fn(),
  },
  notificationInstance: {},
  modalInstance: {},
}));

const REQUEST = datasourceRequest();

test("the store supplies the sanitizer, the DevTools monitor records a redacted datasourceConfig, and the API receives the original request", async () => {
  jest.spyOn(log, "error").mockImplementation(() => undefined);
  const { value: rejection } = await outcomeOfInterceptor(timeoutAxiosError());
  const api = jest
    .spyOn(DatasourceApi, "createDatasource")
    .mockImplementation((datasource) => {
      // what Api.post puts into the Axios config
      return Promise.reject({
        ...(rejection as object),
        config: { ...datasourceRequestConfig(), data: datasource },
      });
    });
  const action = createDatasource(REQUEST, jest.fn(), jest.fn());

  await new Promise((resolve) => {
    action.onErrorCallback = resolve as () => void;
    reduxStore.dispatch(action);
  });

  const recorded = mockDevTools.recorded
    .map((record) => record.action)
    .find((a) => (a as Action | undefined)?.type === ReduxActionTypes.CREATE_DATASOURCE_INIT) as {
    payload: { datasourceConfig: unknown };
  };
  console.log("[store.devTools] recorded action", JSON.stringify(recorded));
  expect(mockDevTools.actionSanitizer).toBe(sanitizeDevToolsAction);
  expect(mockDevTools.stateSanitizer).toBe(sanitizeDevToolsState);
  expect(recorded.payload.datasourceConfig).toBe(REDACTED_VALUE);
  expect(JSON.stringify(recorded)).not.toContain(SECRET_MARKER);
  expect(action.payload.datasourceConfig).toBe(REQUEST.datasourceConfig);
  expect(JSON.stringify(action.payload)).toContain(SECRET_MARKER);
  expect(api).toHaveBeenCalledTimes(1);
  expect(api.mock.calls[0][0]).toBe(REQUEST);
  expect(JSON.stringify(api.mock.calls[0][0])).toContain(SECRET_MARKER);
});

describe("the DevTools records of the success actions, through the real store", () => {
  const NO_SECRET = (record: DevToolsRecord) => expect(JSON.stringify(record)).not.toContain(DEV_TOOLS_SECRET);

  /** Dispatches through the store; the mocked monitor records after the reducers ran, so exactly one record is new. */
  function dispatchRecorded<A extends Action>(action: A): DevToolsRecord {
    const count = mockDevTools.recorded.length;
    reduxStore.dispatch(action as unknown as ReduxAction<unknown>);
    expect(mockDevTools.recorded).toHaveLength(count + 1);
    return mockDevTools.recorded[count];
  }

  test("the monitor recorded the initial state first, without an action, with the reducers' initial values in it", () => {
    const [init] = mockDevTools.recorded;
    expect(init.action).toBeUndefined();
    // a record of `{ state: undefined }` would pass a comparison of the state with its own sanitized copy
    const state = init.state as AppState;
    expect(state.ui.users.currentUser.name).toBe(defaultCurrentUser.name);
    expect(state.ui.users.currentUser.uiLanguage).toBe(defaultCurrentUser.uiLanguage);
    expect(state).toEqual(initialAppState());
  });

  test("current user: the OAuth access token of userAuth.jwt is redacted in the action and in the state record, the store and the action keep it", () => {
    // `getCurrentUserSaga` dispatches the answer of `/users/currentUser` with the language added
    const answer = currentUserAnswer();
    const action: ReduxAction<CurrentUserAnswer> = {
      type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS,
      payload: { ...answer, uiLanguage: "de" },
    };
    const record = dispatchRecorded(action);
    console.log("[store.devTools] current user record", JSON.stringify(record));
    const recordedAction = record.action as ReduxAction<CurrentUserAnswer>;
    expect(recordedAction.payload.userAuth).toEqual({ jwt: REDACTED_VALUE, provider: CURRENT_USER_PROVIDER });
    expect(recordedAction.payload.id).toBe(CURRENT_USER_ID);
    const recordedUser = (record.state as AppState).ui.users.currentUser as CurrentUserAnswer;
    expect(recordedUser.id).toBe(CURRENT_USER_ID);
    expect(recordedUser.uiLanguage).toBe("de");
    expect(recordedUser.userAuth).toEqual({ jwt: REDACTED_VALUE, provider: CURRENT_USER_PROVIDER });
    NO_SECRET(record);
    expect(action.payload.userAuth.jwt).toContain(DEV_TOOLS_SECRET);
    expect((reduxStore.getState().ui.users.currentUser as CurrentUserAnswer).userAuth.jwt).toContain(DEV_TOOLS_SECRET);
  });

  test("home data, registry save, unrelated action: every first record shows the new record with its credentials redacted, the store and the action keep them", () => {
    const home: ReduxAction<HomeAnswer> = { type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS, payload: homeAnswer() };
    const homeBefore = { ...home, payload: _.cloneDeep(home.payload) };

    const homeRecord = dispatchRecorded(home);
    console.log("[store.devTools] home record", JSON.stringify(homeRecord));
    const homeState = homeRecord.state as AppState;
    expect(homeState.ui.application.homeOrg?.id).toBe(HOME_ORG_ID);
    expect(homeOrgNpmRegistries(homeState)?.[0].registry.url).toBe(NPM_URLS[0]);
    expect(homeOrgNpmRegistries(homeState)?.[0].registry.auth.credentials).toBe(REDACTED_VALUE);
    const homeAction = homeRecord.action as ReduxAction<HomeAnswer>;
    expect(homeAction.payload.user.id).toBe(HOME_USER_ID);
    expect(homeAction.payload.user.apiKeysList.map((key) => key.token)).toEqual([REDACTED_VALUE, REDACTED_VALUE]);
    expect(homeAction.payload.user.passwordResetToken).toBe(REDACTED_VALUE);
    NO_SECRET(homeRecord);
    // the reducer keeps only the organization: the user's tokens are checked on the dispatched action itself
    expect(home).toEqual(homeBefore);
    expect(home.payload.user.apiKeysList[0].token).toContain(DEV_TOOLS_SECRET);
    expect(home.payload.user.connections[0].tokens[0]).toContain(DEV_TOOLS_SECRET);
    expect(homeOrgNpmRegistries(reduxStore.getState())?.[0].registry.auth.credentials).toContain(
      DEV_TOOLS_SECRET
    );

    const saved: ReduxAction<NpmSettings> = {
      type: ReduxActionTypes.SET_COMMON_SETTING_SUCCESS,
      payload: setNpmRegistriesSuccess([NEW_NPM_URL, NPM_URLS[1]]),
    };
    const savedRecord = dispatchRecorded(saved);
    const savedState = savedRecord.state as AppState;
    expect(homeOrgNpmRegistries(savedState)?.[0].registry.url).toBe(NEW_NPM_URL);
    expect(homeOrgNpmRegistries(savedState)?.[0].registry.auth.credentials).toBe(REDACTED_VALUE);
    expect(savedState.ui.commonSettings.settings.npmRegistries?.[0].registry.url).toBe(NEW_NPM_URL);
    expect(savedState.ui.commonSettings.settings.npmRegistries?.[0].registry.auth.credentials).toBe(REDACTED_VALUE);
    expect((savedRecord.action as ReduxAction<NpmSettings>).payload.npmRegistries[0].registry.auth.credentials).toBe(REDACTED_VALUE);
    NO_SECRET(savedRecord);
    const live = reduxStore.getState();
    expect(homeOrgNpmRegistries(live)?.[0].registry.auth.credentials).toContain(DEV_TOOLS_SECRET);
    expect(live.ui.commonSettings.settings.npmRegistries?.[0].registry.auth.credentials).toContain(DEV_TOOLS_SECRET);
    expect(live.ui.commonSettings.settings.npmRegistries).toBe(saved.payload.npmRegistries);
    expect(saved.payload.npmRegistries[0].registry.auth.credentials).toContain(DEV_TOOLS_SECRET);

    const unrelated = { type: "UNRELATED_DEV_TOOLS_TEST_ACTION", payload: { note: "no credential here" } };
    const unrelatedRecord = dispatchRecorded(unrelated);
    expect(unrelatedRecord.action).toBe(unrelated);
    expect((unrelatedRecord.state as AppState).ui.commonSettings.settings.npmRegistries?.[0].registry.url).toBe(NEW_NPM_URL);
    NO_SECRET(unrelatedRecord);
  });

  test("datasources, environments, profile and API keys: first record redacted, the live leaves are the reducers' own objects", () => {
    const infos = datasourceInfos();
    const fetched: ReduxAction<DatasourceInfo[]> = { type: ReduxActionTypes.FETCH_DATASOURCE_SUCCESS, payload: infos };
    const fetchedRecord = dispatchRecorded(fetched);
    const recordedInfos = (fetchedRecord.state as AppState).entities.datasource.data;
    expect(recordedInfos.map((info) => info.datasource.id)).toEqual([...DATASOURCE_IDS]);
    expect(recordedInfos.map((info) => info.datasource.datasourceConfig)).toEqual([REDACTED_VALUE, REDACTED_VALUE]);
    NO_SECRET(fetchedRecord);
    expect(reduxStore.getState().entities.datasource.data[0].datasource.datasourceConfig).toBe(infos[0].datasource.datasourceConfig);

    const created = savedDatasource();
    const createdRecord = dispatchRecorded({ type: ReduxActionTypes.CREATE_DATASOURCE_SUCCESS, payload: created });
    expect((createdRecord.state as AppState).entities.datasource.data.at(-1)?.datasource.id).toBe(SAVED_DATASOURCE_ID);
    expect((createdRecord.action as ReduxAction<Datasource>).payload.datasourceConfig).toBe(REDACTED_VALUE);
    NO_SECRET(createdRecord);
    expect(created.datasourceConfig).not.toBe(REDACTED_VALUE);
    expect(reduxStore.getState().entities.datasource.data.at(-1)?.datasource.datasourceConfig).toBe(created.datasourceConfig);

    const envs = environments();
    const envRecord = dispatchRecorded(fetchEnvironmentsSuccess(envs));
    expect((envRecord.state as AppState).ui.enterprise.environments.map((env) => env.environmentId)).toEqual([...ENVIRONMENT_IDS]);
    expect((envRecord.state as AppState).ui.enterprise.environments.map((env) => env.environmentApikey)).toEqual([
      REDACTED_VALUE,
      REDACTED_VALUE,
    ]);
    NO_SECRET(envRecord);
    expect(reduxStore.getState().ui.enterprise.environments[0].environmentApikey).toBe(envs[0].environmentApikey);

    const user = profileUser();
    const userRecord = dispatchRecorded({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: user });
    const recordedUser = (userRecord.state as AppState).ui.users.user;
    expect(recordedUser.id).toBe(PROFILE_USER_ID);
    expect(recordedUser.connections?.map((connection) => (connection as ConnectionWithTokens).tokens)).toEqual([
      REDACTED_VALUE,
      REDACTED_VALUE,
    ]);
    NO_SECRET(userRecord);
    expect(reduxStore.getState().ui.users.user.connections).toBe(user.connections);

    const keys = apiKeys();
    const keysRecord = dispatchRecorded(fetchApiKeysSuccess(keys));
    expect((keysRecord.state as AppState).ui.users.apiKeys.map((key) => key.id)).toEqual([...API_KEY_IDS]);
    expect((keysRecord.state as AppState).ui.users.apiKeys.map((key) => key.token)).toEqual([REDACTED_VALUE, REDACTED_VALUE]);
    NO_SECRET(keysRecord);
    expect(reduxStore.getState().ui.users.apiKeys).toBe(keys);
    expect(keys[0].token).toContain(DEV_TOOLS_SECRET);
  });
});
