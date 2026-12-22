import { ReduxActionTypes } from "constants/reduxActionConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import {
  getBrandingSetting,
  getGlobalBrandingSetting,
  getWorkspaceBrandingSetting,
  selectEnterpriseEditionStatus,
  selectEnterpriseLicenses,
  selectEnvironments,
  selectEnvironmentsError,
  selectEnvironmentsLoading,
  selectHasMasterEnvironment,
  selectIsLicenseActive,
  selectLicensedEnvironments,
  selectMasterEnvironment,
  selectRemainingAPICalls,
  selectUnlicensedEnvironments,
} from "./enterpriseSelectors";

const ORG_A = "org-a";
const ORG_B = "org-b";
const license = (eeActive: boolean, remainingAPICalls: number) => ({ eeActive, remainingAPICalls, eeLicenses: [{ uuid: "l1", issuedTo: "me", apiCallsLimit: 10 }] });
const environment = (environmentId: string, extra: object = {}) => ({ environmentId, environmentName: environmentId, ...extra }) as any;
const global = { id: "global", config_set: { logo: "g.svg" } };
const workspace = (orgId: string, configSet: object = { logo: "w.svg" }) => ({ id: "workspace", orgId, config_set: configSet });
const inOrg = (orgId: string, actions: object[]) =>
  reduceAll(actions as any[], initialAppState({ ui: { users: { user: { currentOrgId: orgId } } } }));

describe("the license", () => {
  test("on the initial state it is inactive, with no calls and no licenses", () => {
    const state = initialAppState();

    expect(selectEnterpriseEditionStatus(state)).toBe(false);
    expect(selectRemainingAPICalls(state)).toBe(0);
    expect(selectEnterpriseLicenses(state)).toEqual([]);
    expect(selectIsLicenseActive(state)).toBe(false);
  });

  test("an active license with calls left is active", () => {
    const state = reduceAll([{ type: ReduxActionTypes.SET_ENTERPRISE_LICENSE, payload: license(true, 3) }]);

    expect(selectEnterpriseEditionStatus(state)).toBe(true);
    expect(selectRemainingAPICalls(state)).toBe(3);
    expect(selectEnterpriseLicenses(state)).toHaveLength(1);
    expect(selectIsLicenseActive(state)).toBe(true);
  });

  test.each([
    ["an active license with no calls left", license(true, 0)],
    ["an inactive license with calls left", license(false, 5)],
  ])("%s is not active", (_name, payload) => {
    const state = reduceAll([{ type: ReduxActionTypes.SET_ENTERPRISE_LICENSE, payload }]);

    expect(selectIsLicenseActive(state)).toBeFalsy();
  });

  // COV-DEAD candidates (not covered, not suppressed): the `state.ui.enterprise?.` and `?? fallback` arms of the selectors in
  // enterpriseSelectors.ts are reached only by a state without the enterprise slice or without its `enterprise` object.
  // uiReducers/index.tsx installs the slice and enterpriseReducer.ts starts with all of its fields, so the application never
  // builds such a state, and AppState does not allow it without a cast.
});

describe("the branding", () => {
  test("the global and the workspace branding are read as stored", () => {
    const state = inOrg(ORG_A, [
      { type: ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING, payload: global },
      { type: ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, payload: workspace(ORG_A) },
    ]);

    expect(getGlobalBrandingSetting(state)).toEqual(global);
    expect(getWorkspaceBrandingSetting(state)?.orgId).toBe(ORG_A);
  });

  test("the workspace branding wins in its own organization", () => {
    const state = inOrg(ORG_A, [
      { type: ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING, payload: global },
      { type: ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, payload: workspace(ORG_A) },
    ]);

    expect(getBrandingSetting(state)?.id).toBe("workspace");
  });

  test("the global branding is used in another organization, and when the workspace branding has no settings", () => {
    const other = inOrg(ORG_B, [
      { type: ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING, payload: global },
      { type: ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, payload: workspace(ORG_A) },
    ]);
    const empty = inOrg(ORG_A, [
      { type: ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING, payload: global },
      { type: ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, payload: workspace(ORG_A, {}) },
    ]);
    const missing = inOrg(ORG_A, [
      { type: ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING, payload: global },
      { type: ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, payload: { id: "workspace", orgId: ORG_A } },
    ]);

    expect(getBrandingSetting(other)).toBe(getGlobalBrandingSetting(other));
    expect(getBrandingSetting(empty)?.id).toBe("global");
    expect(getBrandingSetting(missing)?.id).toBe("global");
  });

  test("without any branding the result is undefined", () => {
    expect(getBrandingSetting(initialAppState())).toBeUndefined();
  });
});

describe("the environments", () => {
  const environments = [
    environment("master", { isMaster: true, isLicensed: true }),
    environment("unlicensed", { isLicensed: false }),
    environment("unchecked"),
  ];
  const loaded = () => reduceAll([{ type: ReduxActionTypes.FETCH_ENVIRONMENTS_SUCCESS, payload: environments }]);

  test("on the initial state there are none, nothing loads and no error", () => {
    const state = initialAppState();

    expect(selectEnvironments(state)).toEqual([]);
    expect(selectEnvironmentsLoading(state)).toBe(false);
    expect(selectEnvironmentsError(state)).toBeNull();
    expect(selectMasterEnvironment(state)).toBeNull();
    expect(selectHasMasterEnvironment(state)).toBe(false);
  });

  test("the unlicensed ones are those that are explicitly not licensed; the licensed ones include those not checked yet", () => {
    const state = loaded();

    expect(selectUnlicensedEnvironments(state).map((env) => env.environmentId)).toEqual(["unlicensed"]);
    expect(selectLicensedEnvironments(state).map((env) => env.environmentId)).toEqual(["master", "unchecked"]);
  });

  test("the master environment is the first marked as master", () => {
    const state = loaded();

    expect(selectMasterEnvironment(state)?.environmentId).toBe("master");
    expect(selectHasMasterEnvironment(state)).toBe(true);
  });

  test("a list without a master gives none", () => {
    const state = reduceAll([{ type: ReduxActionTypes.FETCH_ENVIRONMENTS_SUCCESS, payload: [environment("a")] }]);

    expect(selectMasterEnvironment(state)).toBeNull();
    expect(selectHasMasterEnvironment(state)).toBe(false);
  });

  test("the loading flag and the error follow their actions", () => {
    const loading = reduceAll([{ type: ReduxActionTypes.FETCH_ENVIRONMENTS }]);
    const failed = reduceAll([{ type: ReduxActionTypes.FETCH_ENVIRONMENTS_FAILURE, payload: "down" }], loading);

    expect(selectEnvironmentsLoading(loading)).toBe(true);
    expect(selectEnvironmentsLoading(failed)).toBe(false);
    expect(selectEnvironmentsError(failed)).toBe("down");
  });
});
