import { ReduxActionTypes } from "constants/reduxActionConstants";
import enterpriseReducer, { EnterpriseReduxState } from "./enterpriseReducer";

const initial = () => enterpriseReducer(undefined, { type: "@@init" } as any) as EnterpriseReduxState;
const reduce = (state: EnterpriseReduxState, type: string, payload?: unknown) => enterpriseReducer(state, { type, payload } as any) as EnterpriseReduxState;
const branding = (id: string) => ({ id, config_set: { logo: `${id}.svg` } });
const environment = (environmentId: string) => ({ environmentId, environmentName: environmentId }) as any;

test("starts with an inactive license and no environments, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toEqual({
    enterprise: { eeActive: false, remainingAPICalls: 0, eeLicenses: [] },
    environments: [],
    environmentsLoading: false,
    environmentsError: null,
  });
  expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
});

test("the license is replaced as a whole", () => {
  const license = { eeActive: true, remainingAPICalls: 5, eeLicenses: [{ uuid: "u", issuedTo: "me", apiCallsLimit: 9 }] };

  expect(reduce(initial(), ReduxActionTypes.SET_ENTERPRISE_LICENSE, license).enterprise).toEqual(license);
});

test("the global and the workspace branding are stored apart, and undefined clears one", () => {
  const both = reduce(reduce(initial(), ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING, branding("g")), ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, branding("w"));
  const cleared = reduce(both, ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, undefined);

  expect(both).toMatchObject({ globalBranding: branding("g"), workspaceBranding: branding("w") });
  expect(cleared.workspaceBranding).toBeUndefined();
  expect(cleared.globalBranding).toEqual(branding("g"));
});

test("a sign-out forgets the workspace branding and keeps the global one", () => {
  const state = { ...initial(), globalBranding: branding("g"), workspaceBranding: branding("w") };

  const next = reduce(state, ReduxActionTypes.LOGOUT_USER_SUCCESS);

  expect(next.workspaceBranding).toBeUndefined();
  expect(next.globalBranding).toEqual(branding("g"));
});

test("environments: a fetch marks the loading, the success stores the list and clears it, the failure stores the error and clears it", () => {
  const loading = reduce(initial(), ReduxActionTypes.FETCH_ENVIRONMENTS);
  expect(loading.environmentsLoading).toBe(true);

  const done = reduce(loading, ReduxActionTypes.FETCH_ENVIRONMENTS_SUCCESS, [environment("e1")]);
  expect(done).toMatchObject({ environmentsLoading: false, environments: [environment("e1")] });

  const failed = reduce(loading, ReduxActionTypes.FETCH_ENVIRONMENTS_FAILURE, "environments down");
  expect(failed).toMatchObject({ environmentsLoading: false, environmentsError: "environments down", environments: [] });
});
