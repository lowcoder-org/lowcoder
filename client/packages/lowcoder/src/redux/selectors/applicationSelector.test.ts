import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { PUBLIC_APP_ID } from "@lowcoder-ee/constants/publicApp";
import { initialAppState } from "test/pageHarness.test.helpers";
import { appMeta, reduceAll } from "redux/reduxTestHarness.test.helpers";
import {
  currentApplication,
  getAppPermissionInfo,
  getHomeOrg,
  getServerSettings,
  getTemplateId,
  isApplicationCreating,
  isApplicationPublishing,
  isFetchHomeDataFinished,
  isFetchingAppDetail,
  isFetchingApplications,
  isFetchingHomeData,
  isPublicApplication,
  marketplaceSelector,
  modulesSelector,
  normalAppListSelector,
  recycleListSelector,
} from "./applicationSelector";

describe("on the initial state", () => {
  const state = initialAppState();

  test("every list is empty and every flag is off", () => {
    expect(normalAppListSelector(state)).toEqual([]);
    expect(modulesSelector(state)).toEqual([]);
    expect(recycleListSelector(state)).toEqual([]);
    expect(marketplaceSelector(state)).toEqual([]);
    expect([isFetchingHomeData(state), isFetchingApplications(state), isFetchHomeDataFinished(state), isApplicationCreating(state), isFetchingAppDetail(state), isApplicationPublishing(state)]).toEqual([false, false, false, false, false, false]);
  });

  test("the optional values are undefined, and the server settings default to an empty object", () => {
    expect(getHomeOrg(state)).toBeUndefined();
    expect(getAppPermissionInfo(state)).toBeUndefined();
    expect(currentApplication(state)).toBeUndefined();
    expect(getTemplateId(state)).toBeUndefined();
    expect(getServerSettings(state)).toEqual({});
    expect(isPublicApplication(state)).toBe(false);
  });
});

describe("after the reducers took actions", () => {
  test("the normal list keeps only the applications with status NORMAL", () => {
    const state = reduceAll([
      {
        type: ReduxActionTypes.FETCH_ALL_APPLICATIONS_SUCCESS,
        payload: [appMeta("a"), appMeta("b", { applicationStatus: "RECYCLED" }), appMeta("c", { applicationStatus: "DELETED" }), appMeta("d")],
      },
    ]);

    expect(normalAppListSelector(state).map((app) => app.applicationId)).toEqual(["a", "d"]);
  });

  test("modules, recycle list and marketplace come from their own lists", () => {
    const state = reduceAll([
      { type: ReduxActionTypes.FETCH_ALL_MODULES_SUCCESS, payload: [appMeta("m")] },
      { type: ReduxActionTypes.FETCH_APPLICATION_RECYCLE_LIST_SUCCESS, payload: [appMeta("r")] },
      { type: ReduxActionTypes.FETCH_ALL_MARKETPLACE_APPS_SUCCESS, payload: [appMeta("k")] },
    ]);

    expect([modulesSelector(state)[0].applicationId, recycleListSelector(state)[0].applicationId, marketplaceSelector(state)[0].applicationId]).toEqual(["m", "r", "k"]);
  });

  test("the loading flags follow their actions", () => {
    const fetching = reduceAll([{ type: ReduxActionTypes.FETCH_HOME_DATA }, { type: ReduxActionTypes.CREATE_APPLICATION_INIT }, { type: ReduxActionTypes.FETCH_APPLICATION_DETAIL }, { type: ReduxActionTypes.PUBLISH_APPLICATION }]);
    expect(isFetchingHomeData(fetching)).toBe(true);
    expect([isFetchingApplications(fetching), isApplicationCreating(fetching), isFetchingAppDetail(fetching), isApplicationPublishing(fetching)]).toEqual([true, true, true, true]);

    const done = reduceAll([{ type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS, payload: { organization: { id: "o", name: "n" } } }], fetching);
    expect(isFetchingApplications(done)).toBe(false);
    expect(isFetchHomeDataFinished(done)).toBe(true);
    expect(getHomeOrg(done)).toEqual({ id: "o", name: "n" });
  });

  test("the current application and the template id come from the published detail", () => {
    const state = reduceAll([{ type: ReduxActionTypes.FETCH_APP_PUBLISH_DETAIL_SUCCESS, payload: { applicationInfoView: appMeta("a"), templateId: "tpl" } }]);

    expect(currentApplication(state)?.applicationId).toBe("a");
    expect(getTemplateId(state)).toBe("tpl");
    expect(isPublicApplication(state)).toBe(false);
  });

  test("an application is public only when its id is the public application id", () => {
    const state = reduceAll([{ type: ReduxActionTypes.FETCH_APP_EDITING_DETAIL_SUCCESS, payload: { applicationInfoView: appMeta(PUBLIC_APP_ID) } }]);

    expect(isPublicApplication(state)).toBe(true);
  });

  test("permission info and server settings are read as stored", () => {
    const info = { orgName: "o", creatorId: "c", permissions: [], invitationCodes: [], publicToAll: true, publicToMarketplace: false };
    const state = reduceAll([
      { type: ReduxActionTypes.FETCH_APP_PERMISSIONS_SUCCESS, payload: info },
      { type: ReduxActionTypes.FETCH_SERVER_SETTINGS_SUCCESS, payload: { a: "b" } },
    ]);

    expect(getAppPermissionInfo(state)).toEqual(info);
    expect(getServerSettings(state)).toEqual({ a: "b" });
  });

  test("a detail error clears the detail flag", () => {
    const state = reduceAll([{ type: ReduxActionTypes.FETCH_APPLICATION_DETAIL }, { type: ReduxActionErrorTypes.FETCH_APPLICATION_DETAIL_ERROR }]);

    expect(isFetchingAppDetail(state)).toBe(false);
  });
});
