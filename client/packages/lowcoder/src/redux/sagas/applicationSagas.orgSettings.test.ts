import { runSaga } from "redux-saga";
import ApplicationApi from "api/applicationApi";
import { ReduxAction, ReduxActionTypes } from "constants/reduxActionConstants";
import { fetchApplicationInfo } from "redux/reduxActions/applicationActions";
import { fetchApplicationDetailSaga } from "./applicationSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const APP_ID = "app-1";
const APP_ORG_ID = "org-of-the-app";
const STATUS_OK = 200;
const ORG_SETTINGS = { defaultTheme: "REC-THEME-1" };

describe("fetchApplicationDetailSaga, the organization settings of the application", () => {
  test("the settings that come with the application are announced for the organization of the application", async () => {
    const detail = {
      applicationInfoView: { applicationId: APP_ID, orgId: APP_ORG_ID },
      applicationDSL: {},
      orgCommonSettings: ORG_SETTINGS,
    };
    jest
      .spyOn(ApplicationApi, "getApplicationDetail")
      .mockResolvedValue({ status: STATUS_OK, data: { success: true, data: detail } } as never);
    const dispatched: ReduxAction<unknown>[] = [];

    await runSaga(
      { dispatch: (action: ReduxAction<unknown>) => dispatched.push(action), getState: () => ({}) },
      fetchApplicationDetailSaga,
      fetchApplicationInfo({ applicationId: APP_ID, type: "published" })
    ).toPromise();

    const settings = dispatched.find((action) => action.type === ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS);
    console.log("[applicationSagas] settings action", JSON.stringify(settings));
    expect(settings?.payload).toEqual({ data: ORG_SETTINGS, orgId: APP_ORG_ID });
  });
});
