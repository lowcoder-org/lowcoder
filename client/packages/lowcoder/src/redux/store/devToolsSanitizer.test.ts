import _ from "lodash";
import { REDACTED_VALUE } from "constants/apiConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createDatasource, updateDatasource } from "redux/reduxActions/datasourceActions";
import { datasourceRequest, DATASOURCE_ID, DATASOURCE_ORGANIZATION_ID, SECRET_MARKER } from "api/datasourceFailureFixtures";
import { fetchApiKeysSuccess } from "redux/reduxActions/userActions";
import { fetchEnvironmentsSuccess } from "redux/reduxActions/enterpriseActions";
import { setCommonSettings } from "redux/reduxActions/commonSettingsActions";
import {
  API_KEY_IDS,
  APP_STATE_CREDENTIAL_PATHS,
  CURRENT_USER_ID,
  CURRENT_USER_PROVIDER,
  DATASOURCE_IDS,
  DEV_TOOLS_SECRET,
  ENVIRONMENT_IDS,
  HOME_ORG_ID,
  HOME_USER_ID,
  NEW_NPM_URL,
  NPM_URLS,
  PROFILE_USER_ID,
  SAVED_DATASOURCE_ID,
  appStateWithCredentials,
  apiKeys,
  currentUserAnswer,
  datasourceInfos,
  deepFreeze,
  environments,
  fetchedCommonSettings,
  homeAnswer,
  initialAppState,
  profileUser,
  savedDatasource,
  setNpmRegistriesRequest,
  setNpmRegistriesSuccess,
  setUnrelatedSettingRequest,
} from "./devToolsFixtures";
import {
  DEV_TOOLS_OPTIONS,
  DEV_TOOLS_REDACTIONS,
  sanitizeDevToolsAction,
  sanitizeDevToolsState,
} from "./devToolsSanitizer";

const CONFIGS = {
  restApi: {
    type: "restApi",
    headers: [{ key: "Authorization", value: `Bearer ${SECRET_MARKER}` }],
    authConfig: { type: "BASIC_AUTH", username: "u", password: SECRET_MARKER },
  },
  plugin: { apiKey: SECRET_MARKER, nested: { token: SECRET_MARKER } },
  keyPair: { privateKey: SECRET_MARKER, privateKeyPassphrase: SECRET_MARKER, password: SECRET_MARKER },
};

describe.each([
  { name: "create", make: createDatasource, type: ReduxActionTypes.CREATE_DATASOURCE_INIT },
  { name: "update", make: updateDatasource, type: ReduxActionTypes.UPDATE_DATASOURCE_INIT },
])("sanitizeDevToolsAction on the $name action", ({ make, type }) => {
  test.each(Object.entries(CONFIGS))("redacts a %s config and leaves the original unchanged", (_name, config) => {
    const onSuccess = jest.fn();
    const onError = jest.fn();
    const action = deepFreeze(make(datasourceRequest(config), onSuccess, onError));
    const before = { ...action, payload: _.cloneDeep(action.payload) };

    const sanitized = sanitizeDevToolsAction(action);
    console.log("[devToolsSanitizer] sanitized action", JSON.stringify(sanitized));

    expect(sanitized).not.toBe(action);
    expect(sanitized.type).toBe(type);
    expect(sanitized.payload).toEqual({
      id: DATASOURCE_ID,
      name: "ds",
      type: "restApi",
      organizationId: DATASOURCE_ORGANIZATION_ID,
      datasourceConfig: REDACTED_VALUE,
    });
    expect(sanitized.onSuccessCallback).toBe(onSuccess);
    expect(sanitized.onErrorCallback).toBe(onError);
    expect(JSON.stringify(sanitized)).not.toContain(SECRET_MARKER);
    expect(action).toEqual(before);
    expect(action.payload.datasourceConfig).toBe(config);
    expect(action.onSuccessCallback).toBe(onSuccess);
  });
});

describe("sanitizeDevToolsAction on other actions", () => {
  test("an unrelated action is returned as is", () => {
    const action = { type: ReduxActionTypes.DELETE_DATASOURCE_INIT, payload: { datasourceConfig: SECRET_MARKER } };
    expect(sanitizeDevToolsAction(action)).toBe(action);
  });

  test("a datasource action without datasourceConfig is returned as is", () => {
    const action = { type: ReduxActionTypes.CREATE_DATASOURCE_INIT, payload: { name: "ds" } };
    expect(sanitizeDevToolsAction(action)).toBe(action);
  });

  test("a datasource action without an object payload is returned as is", () => {
    const withoutPayload = { type: ReduxActionTypes.UPDATE_DATASOURCE_INIT };
    const nullPayload = { type: ReduxActionTypes.UPDATE_DATASOURCE_INIT, payload: null };
    expect(sanitizeDevToolsAction(withoutPayload)).toBe(withoutPayload);
    expect(sanitizeDevToolsAction(nullPayload)).toBe(nullPayload);
  });
});

const REDACTED_ACTION_TYPES = [
  ReduxActionTypes.CREATE_DATASOURCE_INIT,
  ReduxActionTypes.UPDATE_DATASOURCE_INIT,
  ReduxActionTypes.FETCH_DATASOURCE_SUCCESS,
  ReduxActionTypes.CREATE_DATASOURCE_SUCCESS,
  ReduxActionTypes.UPDATE_DATASOURCE_SUCCESS,
  ReduxActionTypes.FETCH_ENVIRONMENTS_SUCCESS,
  ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS,
  ReduxActionTypes.SET_COMMON_SETTING,
  ReduxActionTypes.SET_COMMON_SETTING_SUCCESS,
  ReduxActionTypes.FETCH_HOME_DATA_SUCCESS,
  ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS,
  ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS,
  ReduxActionTypes.FETCH_API_KEYS_SUCCESS,
];

test("the options hand both sanitizers to the DevTools, and the table enumerates the thirteen credential action types", () => {
  expect(DEV_TOOLS_OPTIONS.actionSanitizer).toBe(sanitizeDevToolsAction);
  expect(DEV_TOOLS_OPTIONS.stateSanitizer).toBe(sanitizeDevToolsState);
  expect(Object.keys(DEV_TOOLS_REDACTIONS).sort()).toEqual([...REDACTED_ACTION_TYPES].sort());
});

type SuccessCase = {
  name: string;
  type: string;
  makePayload: () => unknown;
  /** lodash paths into the payload that must read REDACTED_VALUE afterwards; everything else must be unchanged */
  redactedPaths: string[];
  /** harmless ids that must survive in the copy */
  ids: string[];
};

const SUCCESS_CASES: SuccessCase[] = [
  {
    name: "FETCH_DATASOURCE_SUCCESS",
    type: ReduxActionTypes.FETCH_DATASOURCE_SUCCESS,
    makePayload: datasourceInfos,
    redactedPaths: DATASOURCE_IDS.map((_id, i) => `[${i}].datasource.datasourceConfig`),
    ids: [...DATASOURCE_IDS],
  },
  {
    name: "CREATE_DATASOURCE_SUCCESS",
    type: ReduxActionTypes.CREATE_DATASOURCE_SUCCESS,
    makePayload: savedDatasource,
    redactedPaths: ["datasourceConfig"],
    ids: [SAVED_DATASOURCE_ID],
  },
  {
    name: "UPDATE_DATASOURCE_SUCCESS",
    type: ReduxActionTypes.UPDATE_DATASOURCE_SUCCESS,
    makePayload: savedDatasource,
    redactedPaths: ["datasourceConfig"],
    ids: [SAVED_DATASOURCE_ID],
  },
  {
    name: "FETCH_ENVIRONMENTS_SUCCESS",
    type: ReduxActionTypes.FETCH_ENVIRONMENTS_SUCCESS,
    makePayload: () => fetchEnvironmentsSuccess(environments()).payload,
    redactedPaths: ENVIRONMENT_IDS.map((_id, i) => `[${i}].environmentApikey`),
    ids: [...ENVIRONMENT_IDS],
  },
  {
    name: "FETCH_COMMON_SETTING_SUCCESS (npm registries in the answer's data)",
    type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS,
    makePayload: fetchedCommonSettings,
    redactedPaths: ["data.npmRegistries[0].registry.auth.credentials"],
    ids: [...NPM_URLS],
  },
  {
    name: "SET_COMMON_SETTING (key npmRegistries)",
    type: ReduxActionTypes.SET_COMMON_SETTING,
    makePayload: setNpmRegistriesRequest,
    redactedPaths: ["data.value[0].registry.auth.credentials"],
    ids: [HOME_ORG_ID, ...NPM_URLS],
  },
  {
    name: "SET_COMMON_SETTING_SUCCESS",
    type: ReduxActionTypes.SET_COMMON_SETTING_SUCCESS,
    makePayload: () => setNpmRegistriesSuccess(),
    redactedPaths: ["npmRegistries[0].registry.auth.credentials"],
    ids: [...NPM_URLS],
  },
  {
    name: "FETCH_HOME_DATA_SUCCESS",
    type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS,
    makePayload: homeAnswer,
    redactedPaths: [
      "user.passwordResetToken",
      "user.connections[0].tokens",
      "user.connections[1].tokens",
      ...API_KEY_IDS.map((_id, i) => `user.apiKeysList[${i}].token`),
      ...API_KEY_IDS.map((_id, i) => `user.apiKeys[${i}].token`),
      "organization.commonSettings.npmRegistries[0].registry.auth.credentials",
    ],
    ids: [HOME_USER_ID, HOME_ORG_ID, ...API_KEY_IDS, ...NPM_URLS],
  },
  {
    name: "FETCH_USER_DETAILS_SUCCESS",
    type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS,
    makePayload: profileUser,
    redactedPaths: ["connections[0].tokens", "connections[1].tokens"],
    ids: [PROFILE_USER_ID],
  },
  {
    name: "FETCH_CURRENT_USER_SUCCESS (the OAuth access token in userAuth.jwt)",
    type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS,
    makePayload: currentUserAnswer,
    redactedPaths: ["userAuth.jwt"],
    ids: [CURRENT_USER_ID, CURRENT_USER_PROVIDER],
  },
  {
    name: "FETCH_API_KEYS_SUCCESS (masked tokens)",
    type: ReduxActionTypes.FETCH_API_KEYS_SUCCESS,
    makePayload: () => fetchApiKeysSuccess(apiKeys()).payload,
    redactedPaths: API_KEY_IDS.map((_id, i) => `[${i}].token`),
    ids: [...API_KEY_IDS],
  },
];

describe("sanitizeDevToolsAction on the success and setting actions", () => {
  test.each(SUCCESS_CASES)("$name: the copy redacts the credentials and keeps ids and siblings; the input is untouched", ({ type, makePayload, redactedPaths, ids }) => {
    const action = deepFreeze({ type, payload: makePayload() });
    const before = { ...action, payload: _.cloneDeep(action.payload) };
    const expectedPayload = _.cloneDeep(action.payload);
    redactedPaths.forEach((path) => _.set(expectedPayload as object, path, REDACTED_VALUE));

    const sanitized = sanitizeDevToolsAction(action);
    console.log("[devToolsSanitizer]", type, JSON.stringify(sanitized));

    expect(sanitized).not.toBe(action);
    expect(sanitized.type).toBe(type);
    expect(sanitized.payload).toEqual(expectedPayload);
    redactedPaths.forEach((path) => expect(_.get(sanitized.payload, path)).toBe(REDACTED_VALUE));
    ids.forEach((id) => expect(JSON.stringify(sanitized)).toContain(id));
    expect(JSON.stringify(sanitized)).not.toContain(DEV_TOOLS_SECRET);
    expect(action).toEqual(before);
    expect(JSON.stringify(action)).toContain(DEV_TOOLS_SECRET);
  });

  test("a registry without auth.credentials stays as it was (no credentials key appears)", () => {
    const action = deepFreeze({ type: ReduxActionTypes.SET_COMMON_SETTING_SUCCESS, payload: setNpmRegistriesSuccess() });
    const sanitized = sanitizeDevToolsAction(action);
    expect(sanitized.payload.npmRegistries[1]).toBe(action.payload.npmRegistries[1]);
    expect(sanitized.payload.npmRegistries[1].registry.auth).toEqual({ type: "none" });
  });

  test("SET_COMMON_SETTING with an unrelated key is returned as is", () => {
    const action = deepFreeze(setCommonSettings(setUnrelatedSettingRequest()));
    const sanitized = sanitizeDevToolsAction(action);
    expect(sanitized).toBe(action);
    expect(sanitized.payload.data.value[0].registry.auth.credentials).toContain(DEV_TOOLS_SECRET);
  });

  test("SET_COMMON_SETTING with the registries key and the callback keeps the callback", () => {
    const onSuccess = jest.fn();
    const action = setCommonSettings({ ...setNpmRegistriesRequest(), onSuccess });
    const sanitized = sanitizeDevToolsAction(action);
    expect(sanitized.payload.onSuccess).toBe(onSuccess);
    expect(sanitized.payload.data.value[0].registry.auth.credentials).toBe(REDACTED_VALUE);
    expect(action.payload.data.value[0].registry.auth.credentials).toContain(DEV_TOOLS_SECRET);
  });

  test.each([
    ["no payload", { type: ReduxActionTypes.FETCH_DATASOURCE_SUCCESS }],
    ["a string payload", { type: ReduxActionTypes.FETCH_DATASOURCE_SUCCESS, payload: "oops" }],
    ["an empty list", { type: ReduxActionTypes.FETCH_DATASOURCE_SUCCESS, payload: [] }],
    ["entries without a datasource", { type: ReduxActionTypes.FETCH_DATASOURCE_SUCCESS, payload: [{}, { datasource: null }] }],
    ["no environment key", { type: ReduxActionTypes.FETCH_ENVIRONMENTS_SUCCESS, payload: [{ environmentId: "REC-ENV-9" }] }],
    ["registries that are not a list", { type: ReduxActionTypes.SET_COMMON_SETTING_SUCCESS, payload: { npmRegistries: "none" } }],
    ["a home answer without user and organization", { type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS, payload: { homeApplicationViews: [] } }],
    ["a request whose data is not an object", { type: ReduxActionTypes.SET_COMMON_SETTING, payload: { data: null } }],
    ["a null profile", { type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: null }],
  ])("a malformed %s is returned as is", (_name, action) => {
    expect(sanitizeDevToolsAction(action)).toBe(action);
  });

  test.each(["constructor", "toString", "hasOwnProperty"])("the inherited name %s is not an action type of the table", (type) => {
    const action = { type, payload: { datasourceConfig: DEV_TOOLS_SECRET } };
    expect(sanitizeDevToolsAction(action)).toBe(action);
  });

  test("an action of another type carrying the same fields is returned as is", () => {
    const action = { type: ReduxActionTypes.DELETE_DATASOURCE_SUCCESS, payload: { token: DEV_TOOLS_SECRET } };
    expect(sanitizeDevToolsAction(action)).toBe(action);
  });
});

describe("sanitizeDevToolsState", () => {
  test("redacts the seven credential leaves of a full state, keeps ids and siblings, returns untouched slices by identity", () => {
    const state = deepFreeze(appStateWithCredentials());
    const before = _.cloneDeep(state);
    const expected = _.cloneDeep(state);
    APP_STATE_CREDENTIAL_PATHS.forEach((path) => _.set(expected, path, REDACTED_VALUE));

    const sanitized = sanitizeDevToolsState(state);

    expect(sanitized).not.toBe(state);
    expect(sanitized).toEqual(expected);
    APP_STATE_CREDENTIAL_PATHS.forEach((path) => expect(_.get(sanitized, path)).toBe(REDACTED_VALUE));
    const serialized = JSON.stringify(sanitized);
    [...DATASOURCE_IDS, ...ENVIRONMENT_IDS, ...API_KEY_IDS, ...NPM_URLS, HOME_ORG_ID, PROFILE_USER_ID, CURRENT_USER_ID, CURRENT_USER_PROVIDER].forEach((id) =>
      expect(serialized).toContain(id)
    );
    expect(serialized).not.toContain(DEV_TOOLS_SECRET);
    expect(sanitized.ui.org).toBe(state.ui.org);
    expect(sanitized.ui.folder).toBe(state.ui.folder);
    expect(sanitized.ui.users.loadingStates).toBe(state.ui.users.loadingStates);
    expect(sanitized.ui.application.loadingStatus).toBe(state.ui.application.loadingStatus);
    expect(sanitized.entities.plugins).toBe(state.entities.plugins);
    expect(sanitized.npmPlugin).toBe(state.npmPlugin);
    expect(sanitized.jsLibrary).toBe(state.jsLibrary);
    expect(state).toEqual(before);
    expect(JSON.stringify(state)).toContain(DEV_TOOLS_SECRET);
    // the second registry has no credentials and must not gain a key
    expect(sanitized.ui.commonSettings.settings.npmRegistries?.[1]).toBe(state.ui.commonSettings.settings.npmRegistries?.[1]);
  });

  test("a state without credentials, and a value that is no state, are returned as the same object", () => {
    const initial = deepFreeze(initialAppState());
    expect(sanitizeDevToolsState(initial)).toBe(initial);
    const empty = {};
    expect(sanitizeDevToolsState(empty)).toBe(empty);
    expect(sanitizeDevToolsState(undefined)).toBeUndefined();
  });

  test("a path that is missing in the middle (no homeOrg, no environments) leaves the rest redacted", () => {
    const full = appStateWithCredentials();
    const state = { ...full, ui: { ...full.ui, application: { ...full.ui.application, homeOrg: undefined } } };
    const sanitized = sanitizeDevToolsState(state);
    expect(sanitized.ui.application).toBe(state.ui.application);
    expect(_.get(sanitized, "ui.users.apiKeys[0].token")).toBe(REDACTED_VALUE);
  });
});

describe("npm registry entries are redacted as a whole", () => {
  const URL_SECRET = "URL-SECRET-1";
  const PLAIN_URL = "https://registry.example.com/npm/";
  const WITH_USER_INFO = `https://user:${URL_SECRET}@registry.example.com/npm/`;
  const WITH_USER_ONLY = `https://${URL_SECRET}@registry.example.com/npm/`;
  const WITH_QUERY = `https://registry.example.com/npm/?token=${URL_SECRET}`;
  const WITH_BOTH = `https://user:${URL_SECRET}@registry.example.com:8443/npm/?token=${URL_SECRET}#frag`;
  const UNPARSABLE_WITH_AT = `not a url ${URL_SECRET}@host`;
  const UNPARSABLE_WITH_QUERY = `not a url?token=${URL_SECRET}`;
  const UNPARSABLE_PLAIN = "not a url";

  const entry = (url: string, credentials?: string) => ({
    scope: { type: "global" },
    registry: { url, auth: credentials === undefined ? { type: "none" } : { type: "bearer", credentials } },
  });

  /** One action per place the registries travel: the answer's data, the request value, and the success payload. */
  const ACTIONS = [
    { name: "FETCH_COMMON_SETTING_SUCCESS", make: (entries: unknown[]) => ({ type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, payload: { success: true, data: { npmRegistries: entries } } }), registriesOf: (payload: any) => payload.data.npmRegistries },
    { name: "SET_COMMON_SETTING", make: (entries: unknown[]) => ({ type: ReduxActionTypes.SET_COMMON_SETTING, payload: { orgId: HOME_ORG_ID, data: { key: "npmRegistries", value: entries } } }), registriesOf: (payload: any) => payload.data.value },
  ];
  const stateWith = (entries: unknown[]) => ({ ui: { commonSettings: { settings: { npmRegistries: entries } } } });

  describe.each(ACTIONS)("$name", ({ make, registriesOf }) => {
    test.each([
      ["a url with user:password@", WITH_USER_INFO, `https://${REDACTED_VALUE}@registry.example.com/npm/`],
      ["a url with a user name only", WITH_USER_ONLY, `https://${REDACTED_VALUE}@registry.example.com/npm/`],
      ["a url with a query", WITH_QUERY, `https://registry.example.com/npm/?${REDACTED_VALUE}`],
      ["a url with user-info, port, query and fragment", WITH_BOTH, `https://${REDACTED_VALUE}@registry.example.com:8443/npm/?${REDACTED_VALUE}#frag`],
      ["an unparsable string with @", UNPARSABLE_WITH_AT, REDACTED_VALUE],
      ["an unparsable string with ?", UNPARSABLE_WITH_QUERY, REDACTED_VALUE],
    ])("%s is redacted, with its credentials, and the input is untouched", (_name, url, expectedUrl) => {
      const action = deepFreeze(make([entry(url, DEV_TOOLS_SECRET)]));
      const before = _.cloneDeep(action);

      const sanitized = sanitizeDevToolsAction(action);
      console.log("[devToolsSanitizer] registry url", JSON.stringify(registriesOf(sanitized.payload)));

      const [registry] = registriesOf(sanitized.payload);
      expect(registry.registry.url).toBe(expectedUrl);
      expect(registry.registry.auth).toEqual({ type: "bearer", credentials: REDACTED_VALUE });
      expect(JSON.stringify(sanitized)).not.toContain(URL_SECRET);
      expect(JSON.stringify(sanitized)).not.toContain(DEV_TOOLS_SECRET);
      expect(action).toEqual(before);
      expect(JSON.stringify(action)).toContain(URL_SECRET);
    });

    test.each([
      ["a plain url", PLAIN_URL],
      ["a plain unparsable string", UNPARSABLE_PLAIN],
    ])("%s without credentials is returned by identity", (_name, url) => {
      const registry = entry(url);
      const action = deepFreeze(make([registry]));

      const sanitized = sanitizeDevToolsAction(action);

      expect(registriesOf(sanitized.payload)[0]).toBe(registry);
      expect(registriesOf(sanitized.payload)[0].registry.url).toBe(url);
    });

    test("only the registry that holds a secret is copied; the others stay the same objects", () => {
      const clean = entry(PLAIN_URL);
      const dirty = entry(WITH_QUERY, DEV_TOOLS_SECRET);
      const action = deepFreeze(make([clean, dirty]));

      const sanitized = sanitizeDevToolsAction(action);

      const [first, second] = registriesOf(sanitized.payload);
      expect(first).toBe(clean);
      expect(second).not.toBe(dirty);
      expect(second.registry.url).toBe(`https://registry.example.com/npm/?${REDACTED_VALUE}`);
    });
  });

  describe("the state sanitizer (ui.commonSettings.settings.npmRegistries)", () => {
    const initial = initialAppState() as any;
    const withRegistries = (entries: unknown[]) => ({ ...initial, ui: { ...initial.ui, commonSettings: { ...initial.ui.commonSettings, settings: { npmRegistries: entries } } } });

    test.each([
      ["a url with user:password@", WITH_USER_INFO, `https://${REDACTED_VALUE}@registry.example.com/npm/`],
      ["a url with a query", WITH_QUERY, `https://registry.example.com/npm/?${REDACTED_VALUE}`],
      ["an unparsable string with @", UNPARSABLE_WITH_AT, REDACTED_VALUE],
    ])("%s is redacted with its credentials and the state is not mutated", (_name, url, expectedUrl) => {
      const state = deepFreeze(withRegistries([entry(url, DEV_TOOLS_SECRET)]));
      const before = _.cloneDeep(state);

      const sanitized = sanitizeDevToolsState(state) as any;
      console.log("[devToolsSanitizer] state registries", JSON.stringify(sanitized.ui.commonSettings.settings.npmRegistries));

      const [registry] = sanitized.ui.commonSettings.settings.npmRegistries;
      expect(registry.registry.url).toBe(expectedUrl);
      expect(registry.registry.auth.credentials).toBe(REDACTED_VALUE);
      expect(JSON.stringify(sanitized)).not.toContain(URL_SECRET);
      expect(state).toEqual(before);
    });

    test("a state whose registry has a plain url and no credentials is returned as the same object", () => {
      const state = deepFreeze(withRegistries([entry(PLAIN_URL)]));
      expect(sanitizeDevToolsState(state)).toBe(state);
    });

    test("a state-like value with a registry of the wrong shape is left alone", () => {
      const state = deepFreeze({ ui: { commonSettings: { settings: { npmRegistries: [null, "text", { registry: "text" }] } } } });
      expect(sanitizeDevToolsState(state)).toBe(state);
    });
  });

  test("a registry without a url keeps its shape and still has its credentials redacted", () => {
    const registry = { scope: { type: "global" }, registry: { auth: { type: "bearer", credentials: DEV_TOOLS_SECRET } } };
    const sanitized = sanitizeDevToolsAction(deepFreeze(ACTIONS[0].make([registry])));
    expect(ACTIONS[0].registriesOf(sanitized.payload)[0]).toEqual({ scope: { type: "global" }, registry: { auth: { type: "bearer", credentials: REDACTED_VALUE } } });
  });
});
