import { runSaga } from "redux-saga";
import CommonSettingApi from "api/commonSettingApi";
import { ReduxAction, ReduxActionTypes } from "constants/reduxActionConstants";
import { fetchCommonSettings } from "redux/reduxActions/commonSettingsActions";
import { fetchedCommonSettings, HOME_ORG_ID } from "redux/store/devToolsFixtures";
import { fetchCommonSettingsSaga } from "./commonSettingsSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const STATUS_OK = 200;

describe("fetchCommonSettingsSaga", () => {
  test("the success action carries the organization that was fetched, next to the answer", async () => {
    const { orgId: _answerOrgId, ...answer } = fetchedCommonSettings();
    jest.spyOn(CommonSettingApi, "fetchCommonSetting").mockResolvedValue({ status: STATUS_OK, data: answer } as never);
    const dispatched: ReduxAction<unknown>[] = [];

    await runSaga(
      { dispatch: (action: ReduxAction<unknown>) => dispatched.push(action), getState: () => ({}) },
      fetchCommonSettingsSaga,
      fetchCommonSettings({ orgId: HOME_ORG_ID })
    ).toPromise();

    console.log("[commonSettingsSagas] dispatched", JSON.stringify(dispatched));
    expect(dispatched).toEqual([
      { type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, payload: { ...answer, orgId: HOME_ORG_ID } },
    ]);
  });
});
