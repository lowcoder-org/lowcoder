import { runSaga } from "redux-saga";
import log from "loglevel";
import CommonSettingApi from "api/commonSettingApi";
import { ReduxAction } from "constants/reduxActionConstants";
import { createMessage, SERVER_API_TIMEOUT_ERROR } from "constants/messages";
import { ERROR_CODES } from "constants/apiConstants";
import {
  DATASOURCE_TEST_PATH,
  outcomeOfInterceptor,
  SECRET_MARKER,
  timeoutAxiosError,
} from "api/datasourceFailureFixtures";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { fetchCommonSettingsSaga, setCommonSettingsSaga } from "./commonSettingsSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const LABEL = "fetch event type error: ";
const POST = "post";
const LOGGABLE = {
  message: createMessage(SERVER_API_TIMEOUT_ERROR),
  code: ERROR_CODES.REQUEST_TIMEOUT,
  method: POST,
  path: DATASOURCE_TEST_PATH,
};
const NPM_CREDENTIALS_SETTING = { key: "npmRegistries", value: { token: SECRET_MARKER } };

let logDebug: jest.SpyInstance;

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here
  logDebug = jest.spyOn(log, "debug").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe.each([
  { name: "fetch", saga: fetchCommonSettingsSaga, api: "fetchCommonSetting" as const },
  { name: "set", saga: setCommonSettingsSaga, api: "setCommonSetting" as const },
])("$name common settings failure", ({ saga, api }) => {
  test("the notification shows the message of the rejection, and the debug log carries the loggable object, never the settings body", async () => {
    const { value: rejection } = await outcomeOfInterceptor(timeoutAxiosError());
    jest.spyOn(CommonSettingApi, api).mockRejectedValue(rejection);

    await runSaga(
      { dispatch: () => undefined, getState: () => ({}) },
      saga as (action: ReduxAction<any>) => Generator,
      { type: "x", payload: { data: NPM_CREDENTIALS_SETTING, isPublicApp: false } } as ReduxAction<any>
    ).toPromise();

    console.log("[commonSettingsSagas.errorLog] logged", JSON.stringify(logDebug.mock.calls));
    console.log("[commonSettingsSagas.errorLog] notification", JSON.stringify((messageInstance.error as jest.Mock).mock.calls));
    // the rejection of the shared interceptor is a plain object that holds the request: only its text is shown
    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledWith(createMessage(SERVER_API_TIMEOUT_ERROR));
    expect(JSON.stringify((messageInstance.error as jest.Mock).mock.calls)).not.toContain(SECRET_MARKER);
    expect(logDebug).toHaveBeenCalledTimes(1);
    expect(logDebug).toHaveBeenCalledWith(LABEL, LOGGABLE);
    expect(JSON.stringify(logDebug.mock.calls)).not.toContain(SECRET_MARKER);
  });

  test("a non-empty string rejection is shown as it is", async () => {
    const STRING_REJECTION = "settings service unavailable";
    jest.spyOn(CommonSettingApi, api).mockRejectedValue(STRING_REJECTION);

    await runSaga(
      { dispatch: () => undefined, getState: () => ({}) },
      saga as (action: ReduxAction<any>) => Generator,
      { type: "x", payload: { data: NPM_CREDENTIALS_SETTING, isPublicApp: false } } as ReduxAction<any>
    ).toPromise();

    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledWith(STRING_REJECTION);
  });
});
