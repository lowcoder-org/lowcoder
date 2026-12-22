import { fetchHomeData } from "redux/reduxActions/applicationActions";
import { fetchDeploymentIdAction } from "redux/reduxActions/configActions";
import { fetchJSLibraryRecommendsAction } from "redux/reduxActions/jsLibraryActions";
import { getHomeOrg } from "redux/selectors/applicationSelector";
import { getDeploymentId } from "redux/selectors/configSelectors";
import { recommendJSLibrarySelector } from "redux/selectors/jsLibrarySelector";
import { stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import { rootSaga } from "./index";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

describe("rootSaga with its own list of sagas", () => {
  test("starts every saga of the list", async () => {
    spyOnLog(["error"]);
    const started: string[] = [];
    const named = (name: string) =>
      function* () {
        started.push(name);
      };
    createTestStore({ sagas: [() => rootSaga([named("a"), named("b"), named("c")])] });

    await settle();

    expect(started.sort()).toEqual(["a", "b", "c"]);
  });

  test("a saga that throws is logged and started again until it ends, and the others are not restarted", async () => {
    const log = spyOnLog(["error"]);
    const failures = [new Error("first"), new Error("second")];
    let flakyRuns = 0;
    let steadyRuns = 0;
    function* flaky() {
      flakyRuns += 1;
      const failure = failures.shift();
      if (failure) {
        throw failure;
      }
    }
    function* steady() {
      steadyRuns += 1;
    }
    createTestStore({ sagas: [() => rootSaga([flaky, steady])] });

    await settle();

    expect(flakyRuns).toBe(3);
    expect(steadyRuns).toBe(1);
    expect(log.error.mock.calls.map((call) => (call[0] as Error).message)).toEqual(["first", "second"]);
  });
});

describe("the default list of sagas", () => {
  test("serves actions of the application, config and js library sagas on one store", async () => {
    stubApi({
      get: {
        "/applications/home": { success: true, data: { homeApplicationViews: [], folderInfoViews: [], organization: { id: "org-1", name: "Home" } } },
        "/configs/deploymentId": "deployment-1",
        "/misc/js-library/recommendations": { success: true, data: [{ name: "moment", latestVersion: "1", downloadUrl: "u" }] },
      },
    });
    const { store } = createTestStore({ sagas: [rootSaga] });

    store.dispatch(fetchHomeData({}));
    store.dispatch(fetchDeploymentIdAction());
    store.dispatch(fetchJSLibraryRecommendsAction());
    await settle();

    expect(getHomeOrg(store.getState())?.id).toBe("org-1");
    expect(getDeploymentId(store.getState())).toBe("deployment-1");
    expect(recommendJSLibrarySelector(store.getState())).toHaveLength(1);
  });
});
