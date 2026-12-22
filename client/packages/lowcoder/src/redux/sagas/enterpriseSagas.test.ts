import { ReduxActionTypes } from "constants/reduxActionConstants";
import {
  fetchBrandingSetting,
  fetchEnterpriseLicense,
  fetchEnvironments,
} from "redux/reduxActions/enterpriseActions";
import {
  getBrandingSetting,
  getGlobalBrandingSetting,
  getWorkspaceBrandingSetting,
  selectEnterpriseEditionStatus,
  selectEnvironments,
  selectEnvironmentsError,
  selectEnvironmentsLoading,
  selectIsLicenseActive,
  selectRemainingAPICalls,
} from "redux/selectors/enterpriseSelectors";
import { createTestStore } from "test/pageHarness.test.helpers";
import { axiosError, failure, rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { runWorker, settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import enterpriseSagas, { fetchBrandingSettingSaga } from "./enterpriseSagas";

const LICENSE_URL = "/api/plugins/enterprise/license";
const ENVIRONMENTS_URL = "/api/plugins/enterprise/environments/list";
const GLOBAL_BRANDING_URL = "/api/plugins/enterprise/branding?orgId=";
const WORKSPACE_BRANDING_URL = (orgId: string) => `/api/plugins/enterprise/branding?orgId=${orgId}`;
const SERVER_REFUSES = 500;

const license = { eeActive: true, remainingAPICalls: 12, eeLicenses: [{ uuid: "l1", issuedTo: "me", apiCallsLimit: 100 }] };
const brandingBody = (id: string, configSet: object | undefined) => ({ id, config_set: configSet && JSON.stringify(configSet) });

let errors: ReturnType<typeof spyOnLog>;
let consoleError: jest.SpyInstance;
beforeEach(() => {
  errors = spyOnLog(["error"]);
  consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => consoleError.mockRestore());

describe("fetchBrandingSettingSaga with the real branding request", () => {
  test("the global branding is read without an organization, its config_set is parsed, and it is stored as global", async () => {
    const api = stubAxios({ get: { [GLOBAL_BRANDING_URL]: brandingBody("g", { logo: "logo.svg", showDocumentation: false }) } });

    const { dispatched, state } = await runWorker(fetchBrandingSettingSaga, fetchBrandingSetting({}));

    expect(api.calls()).toHaveLength(1);
    expect(dispatched).toEqual([
      { type: ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING, payload: { id: "g", config_set: { logo: "logo.svg", showDocumentation: false } } },
    ]);
    expect(getGlobalBrandingSetting(state)?.config_set?.showDocumentation).toBe(false);
    expect(getWorkspaceBrandingSetting(state)).toBeUndefined();
  });

  test("a workspace branding carries the organization id and wins for the current organization", async () => {
    stubAxios({ get: { [WORKSPACE_BRANDING_URL("b")]: brandingBody("w", { logo: "w.svg" }) } });

    const { dispatched, state } = await runWorker(fetchBrandingSettingSaga, fetchBrandingSetting({ orgId: "b" }), {
      ui: { users: { user: { currentOrgId: "b" } }, enterprise: { globalBranding: { id: "g", config_set: { logo: "g.svg" } } } },
    });

    expect(dispatched).toEqual([
      { type: ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, payload: { id: "w", config_set: { logo: "w.svg" }, orgId: "b" } },
    ]);
    expect(getBrandingSetting(state)?.id).toBe("w");
  });

  test("an answer that reports an error clears the workspace branding and asks for the global one", async () => {
    stubAxios({ get: { [WORKSPACE_BRANDING_URL("b")]: { error: "no branding" } } });

    const { dispatched } = await runWorker(fetchBrandingSettingSaga, fetchBrandingSetting({ orgId: "b" }));

    expect(dispatched).toEqual([
      { type: ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, payload: undefined },
      { type: ReduxActionTypes.FETCH_BRANDING_SETTING, payload: {} },
    ]);
  });

  test("an answer without settings clears the branding, and fallbackToGlobal false asks for nothing more", async () => {
    stubAxios({ get: { [WORKSPACE_BRANDING_URL("b")]: { id: "w" } } });

    const { dispatched } = await runWorker(
      fetchBrandingSettingSaga,
      fetchBrandingSetting({ orgId: "b", fallbackToGlobal: false })
    );

    expect(dispatched).toEqual([{ type: ReduxActionTypes.SET_WORKSPACE_BRANDING_SETTING, payload: undefined }]);
  });

  test("a failed global request clears the global branding and does not ask again", async () => {
    stubAxios({ get: { [GLOBAL_BRANDING_URL]: failure(axiosError(SERVER_REFUSES)) } });

    const { dispatched } = await runWorker(fetchBrandingSettingSaga, fetchBrandingSetting({}));

    expect(dispatched).toEqual([{ type: ReduxActionTypes.SET_GLOBAL_BRANDING_SETTING, payload: undefined }]);
    expect(consoleError.mock.calls[0][0]).toBe("Failed to fetch branding setting:");
  });
});

describe("the license and the environments through the watchers", () => {
  test("the license answer is stored and drives the edition selectors", async () => {
    const api = stubAxios({ get: { [LICENSE_URL]: license } });
    const { store } = createTestStore({ sagas: [enterpriseSagas] });

    store.dispatch(fetchEnterpriseLicense());
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(selectEnterpriseEditionStatus(store.getState())).toBe(true);
    expect(selectRemainingAPICalls(store.getState())).toBe(12);
    expect(selectIsLicenseActive(store.getState())).toBe(true);
  });

  test("a failing license request is logged and leaves the default (inactive) license", async () => {
    stubAxios({ get: { [LICENSE_URL]: failure(axiosError(SERVER_REFUSES)) } });
    const { store } = createTestStore({ sagas: [enterpriseSagas] });

    store.dispatch(fetchEnterpriseLicense());
    await settle();

    expect(consoleError.mock.calls[0][0]).toBe("Failed to fetch enterprise license:");
    expect(selectEnterpriseEditionStatus(store.getState())).toBe(false);
  });

  test("an environment list is stored, without a license check for an environment that has no api service url", async () => {
    const api = stubAxios({
      get: { [ENVIRONMENTS_URL]: { data: [{ environmentId: "e1", environmentName: "prod", isMaster: true }] } },
    });
    const { store } = createTestStore({ sagas: [enterpriseSagas] });

    store.dispatch(fetchEnvironments());
    expect(selectEnvironmentsLoading(store.getState())).toBe(true);
    await settle();

    const environments = selectEnvironments(store.getState());
    expect(api.calls()).toHaveLength(1);
    expect(environments).toHaveLength(1);
    expect(environments[0]).toMatchObject({ environmentId: "e1", isLicensed: false, licenseStatus: "error" });
    expect(selectEnvironmentsLoading(store.getState())).toBe(false);
    expect(selectEnvironmentsError(store.getState())).toBeNull();
  });

  test("a failing environment request ends the loading state and records the error", async () => {
    stubAxios({ get: { [ENVIRONMENTS_URL]: rejection(new Error("environments down")) } });
    const { store } = createTestStore({ sagas: [enterpriseSagas] });

    store.dispatch(fetchEnvironments());
    await settle();

    expect(selectEnvironmentsLoading(store.getState())).toBe(false);
    expect(selectEnvironmentsError(store.getState())).toBeTruthy();
    expect(selectEnvironments(store.getState())).toEqual([]);
    expect(errors.error).not.toHaveBeenCalled();
  });

  // COV-DEF-127: the failure of the environments request stores the Error object, not its message (plans/coverage-defects.md)
  describe("COV-DEF-127 the failure of the environments request", () => {
    let store: ReturnType<typeof createTestStore>["store"];
    beforeEach(async () => {
      stubAxios({ get: { [ENVIRONMENTS_URL]: rejection(new Error("environments down")) } });
      store = createTestStore({ sagas: [enterpriseSagas] }).store;
      store.dispatch(fetchEnvironments());
      await settle();
    });

    test("settles the request and the exact injected error reaches the state", () => {
      expect(selectEnvironmentsLoading(store.getState())).toBe(false);
      // fix-agnostic: the message may be stored as the Error (today) or as a string (after a fix)
      const stored = selectEnvironmentsError(store.getState()) as unknown as string | Error;
      expect(typeof stored === "string" ? stored : stored.message).toBe("environments down");
    });

    it.failing("stores the message of the error as a string, as the state and the alert that shows it expect", () => {
      expect(selectEnvironmentsError(store.getState())).toBe("environments down");
    });
  });

  test("a branding request for a workspace goes through the watcher registered for workspace requests", async () => {
    stubAxios({ get: { [WORKSPACE_BRANDING_URL("b")]: brandingBody("w", { logo: "w.svg" }) } });
    const { store } = createTestStore({ sagas: [enterpriseSagas] });

    store.dispatch(fetchBrandingSetting({ orgId: "b" }));
    await settle();

    expect(getWorkspaceBrandingSetting(store.getState())).toMatchObject({ id: "w", orgId: "b" });
  });

  test("a global branding request goes through the watcher registered for global requests", async () => {
    stubAxios({ get: { [GLOBAL_BRANDING_URL]: brandingBody("g", { logo: "g.svg" }) } });
    const { store } = createTestStore({ sagas: [enterpriseSagas] });

    store.dispatch(fetchBrandingSetting({}));
    await settle();

    expect(getGlobalBrandingSetting(store.getState())).toMatchObject({ id: "g" });
  });
});
