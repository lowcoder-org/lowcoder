import { ReduxActionTypes } from "constants/reduxActionConstants";
import { fetchConfigAction, fetchDeploymentIdAction } from "redux/reduxActions/configActions";
import { getDeploymentId, getSystemConfigFetching, selectSystemConfig } from "redux/selectors/configSelectors";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { runWorker, settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import configSagas, { fetchConfigSaga, fetchDeploymentIdSaga } from "./configSagas";

const CONFIG_URL = "/configs";
const DEPLOYMENT_URL = "/configs/deploymentId";
const ORG_ID = "org-1";
const REFUSAL = "config refused";
const SERVER_REFUSES = 500;
const refused = { success: false, message: REFUSAL };
const base = { selfDomain: true, cloudHosting: false, workspaceMode: "ENTERPRISE", featureFlag: {} };

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error"]);
});

describe("fetchConfigSaga", () => {
  test("stores the configuration translated to the system config, with the email form flags", async () => {
    const api = stubApi({
      get: {
        [CONFIG_URL]: {
          success: true,
          data: { ...base, authConfigs: [{ source: "EMAIL", authType: "FORM", enable: true, enableRegister: true, sourceName: "mail", id: "form-1" }] },
        },
      },
    });

    const { state } = await runWorker(fetchConfigSaga, fetchConfigAction(), { ui: { config: { fetchingConfig: true } } });

    expect(api.calls()).toHaveLength(1);
    expect(selectSystemConfig(state)).toMatchObject({ ...base, form: { enableLogin: true, enableRegister: true, id: "form-1", type: "EMAIL" }, authConfigs: [] });
    expect(getSystemConfigFetching(state)).toBe(false);
  });

  test("a request for one organization carries its id in the query", async () => {
    const api = stubApi({ get: { [`${CONFIG_URL}?orgId=${ORG_ID}`]: { success: true, data: { ...base, authConfigs: [] } } } });

    const { state } = await runWorker(fetchConfigSaga, fetchConfigAction(ORG_ID));

    expect(api.calls()[0].url).toBe(`${CONFIG_URL}?orgId=${ORG_ID}`);
    expect(selectSystemConfig(state)?.form).toEqual({ enableLogin: false, enableRegister: false, id: undefined, type: "EMAIL" });
  });

  test("a refused answer ends the fetching state through the error action and keeps no config", async () => {
    stubApi({ get: { [CONFIG_URL]: refused } });

    const { dispatched, state } = await runWorker(fetchConfigSaga, fetchConfigAction(), { ui: { config: { fetchingConfig: true } } });

    expect(dispatched).toEqual([{ type: "FETCH_SYS_CONFIG_ERROR" }]);
    expect(getSystemConfigFetching(state)).toBe(false);
    expect(selectSystemConfig(state)).toBeUndefined();
    expect(log.error.mock.calls[0][0]).toBe("fail to fetch config:");
  });
});

describe("fetchDeploymentIdSaga", () => {
  test("stores the answer as the deployment id", async () => {
    stubApi({ get: { [DEPLOYMENT_URL]: "deployment-7" } });

    const { state, dispatched } = await runWorker(fetchDeploymentIdSaga);

    expect(dispatched).toEqual([{ type: ReduxActionTypes.FETCH_DEPLOYMENT_ID_SUCCESS, payload: "deployment-7" }]);
    expect(getDeploymentId(state)).toBe("deployment-7");
  });

  test("an empty answer stores nothing", async () => {
    stubApi({ get: { [DEPLOYMENT_URL]: "" } });

    const { dispatched, state } = await runWorker(fetchDeploymentIdSaga);

    expect(dispatched).toEqual([]);
    expect(getDeploymentId(state)).toBe("");
  });

  test("a rejected request dispatches the config error and logs it", async () => {
    stubApi({ get: { [DEPLOYMENT_URL]: failure(axiosError(502, refused)) } });

    const { dispatched } = await runWorker(fetchDeploymentIdSaga);

    expect(dispatched).toEqual([{ type: "FETCH_SYS_CONFIG_ERROR" }]);
    expect(log.error.mock.calls[0][0]).toBe("fail to fetch deployment_id:");
  });
});

describe("the watchers of configSagas", () => {
  test("the config and the deployment id are fetched on their init actions", async () => {
    stubApi({
      get: { [CONFIG_URL]: { success: true, data: { ...base, authConfigs: [] } }, [DEPLOYMENT_URL]: "deployment-7" },
    });
    const { store } = createTestStore({ sagas: [configSagas] });

    store.dispatch(fetchConfigAction());
    store.dispatch(fetchDeploymentIdAction());
    await settle();

    expect(selectSystemConfig(store.getState())?.workspaceMode).toBe("ENTERPRISE");
    expect(getDeploymentId(store.getState())).toBe("deployment-7");
  });

  test("a refused config in the watcher ends the fetching state", async () => {
    stubApi({ get: { [CONFIG_URL]: failure(axiosError(SERVER_REFUSES, refused)) } });
    const { store } = createTestStore({ sagas: [configSagas] });

    store.dispatch(fetchConfigAction());
    expect(getSystemConfigFetching(store.getState())).toBe(true);
    await settle();

    expect(getSystemConfigFetching(store.getState())).toBe(false);
  });
});
