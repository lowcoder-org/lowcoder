import _ from "lodash";
import { REDACTED_VALUE } from "constants/apiConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createDatasource, updateDatasource } from "redux/reduxActions/datasourceActions";
import { datasourceRequest, DATASOURCE_ID, DATASOURCE_ORGANIZATION_ID, SECRET_MARKER } from "api/datasourceFailureFixtures";
import {
  DEV_TOOLS_OPTIONS,
  SECRET_DATASOURCE_ACTION_TYPES,
  sanitizeDevToolsAction,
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
    const action = make(datasourceRequest(config), onSuccess, onError);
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

test("the options hand the sanitizer to the DevTools, for the two datasource request types", () => {
  expect(DEV_TOOLS_OPTIONS.actionSanitizer).toBe(sanitizeDevToolsAction);
  expect([...SECRET_DATASOURCE_ACTION_TYPES].sort()).toEqual(
    [ReduxActionTypes.CREATE_DATASOURCE_INIT, ReduxActionTypes.UPDATE_DATASOURCE_INIT].sort()
  );
});
