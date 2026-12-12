import { runSaga, stdChannel } from "redux-saga";
import log from "loglevel";
import ApplicationApi from "api/applicationApi";
import { updateApplication } from "redux/reduxActions/applicationActions";
import { createMessage, SERVER_API_TIMEOUT_ERROR } from "constants/messages";
import { ERROR_CODES } from "constants/apiConstants";
import {
  badGatewayAxiosError,
  DATASOURCE_TEST_PATH,
  outcomeOfInterceptor,
  SECRET_MARKER,
  timeoutAxiosError,
} from "api/datasourceFailureFixtures";
import { saveEditingDslSaga } from "./applicationSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const UPDATE_LABEL = "update application error: ";
const APPLICATION_ID = "app-a";
const POST = "post";
let task: ReturnType<typeof runSaga>;
let logError: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  // resetMocks clears spies before each test, so they are created here
  logError = jest.spyOn(log, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  task.cancel();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("a failed save of the editing DSL", () => {
  test.each([
    ["timeout", timeoutAxiosError, { message: createMessage(SERVER_API_TIMEOUT_ERROR), code: ERROR_CODES.REQUEST_TIMEOUT, method: POST, path: DATASOURCE_TEST_PATH }],
    ["502", badGatewayAxiosError, undefined],
  ])("%s: the log carries the loggable object, never the request", async (_name, makeError, loggable) => {
    const { value: rejection } = await outcomeOfInterceptor(makeError());
    jest.spyOn(ApplicationApi, "updateApplication").mockRejectedValue(rejection);
    const channel = stdChannel();
    task = runSaga({ channel, dispatch: () => undefined, getState: () => ({}) }, saveEditingDslSaga);

    channel.put(updateApplication({ applicationId: APPLICATION_ID, editingApplicationDSL: { ui: { secret: SECRET_MARKER } } }));
    await jest.advanceTimersByTimeAsync(0);

    console.log("[applicationSagas.errorLog]", _name, "logged", JSON.stringify(logError.mock.calls));
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0][0]).toBe(UPDATE_LABEL);
    if (loggable) {
      expect(logError.mock.calls[0][1]).toEqual(loggable);
    }
    expect(JSON.stringify(logError.mock.calls)).not.toContain(SECRET_MARKER);
  });
});
