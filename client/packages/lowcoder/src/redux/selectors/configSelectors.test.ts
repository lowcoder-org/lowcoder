import { ReduxActionTypes } from "constants/reduxActionConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import { getBrandingConfig, getDeploymentId, getExternalEditorState, getSystemConfigFetching, selectSystemConfig } from "./configSelectors";

test("on the initial state there is no config, no branding, no external state and an empty deployment id", () => {
  const state = initialAppState();

  expect(getSystemConfigFetching(state)).toBe(false);
  expect(selectSystemConfig(state)).toBeUndefined();
  expect(getBrandingConfig(state)).toBeUndefined();
  expect(getExternalEditorState(state)).toEqual({});
  expect(getDeploymentId(state)).toBe("");
});

test("the fetching flag follows the config request", () => {
  expect(getSystemConfigFetching(reduceAll([{ type: ReduxActionTypes.FETCH_SYS_CONFIG_INIT }]))).toBe(true);
});

test("the system config and its branding come from the stored config", () => {
  const config = { workspaceMode: "ENTERPRISE", branding: { brandName: "Acme" } };
  const state = reduceAll([{ type: ReduxActionTypes.FETCH_SYS_CONFIG_SUCCESS, payload: config }]);

  expect(selectSystemConfig(state)).toEqual(config);
  expect(getBrandingConfig(state)).toEqual({ brandName: "Acme" });
});

test("a config without branding gives none", () => {
  const state = reduceAll([{ type: ReduxActionTypes.FETCH_SYS_CONFIG_SUCCESS, payload: { workspaceMode: "SAAS" } }]);

  expect(getBrandingConfig(state)).toBeUndefined();
});

test("the external editor state and the deployment id are read as stored", () => {
  const state = reduceAll([
    { type: ReduxActionTypes.SET_EDITOR_EXTERNAL_STATE, payload: { applicationId: "a" } },
    { type: ReduxActionTypes.FETCH_DEPLOYMENT_ID_SUCCESS, payload: "deployment-1" },
  ]);

  expect(getExternalEditorState(state)).toEqual({ applicationId: "a" });
  expect(getDeploymentId(state)).toBe("deployment-1");
});
