import { runSaga } from "redux-saga";
import log from "loglevel";
import { AxiosError } from "axios";
import { ReduxActionWithCallbacks } from "constants/reduxActionConstants";
import { Datasource } from "constants/datasourceConstants";
import { DatasourceApi } from "api/datasourceApi";
import { createMessage, ERROR_500, SERVER_API_TIMEOUT_ERROR } from "constants/messages";
import { API_STATUS_CODES, ERROR_CODES } from "constants/apiConstants";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { createDatasource, updateDatasource } from "redux/reduxActions/datasourceActions";
import {
  badGatewayAxiosError,
  datasourceRequest,
  DATASOURCE_TEST_PATH,
  LITERAL_SERVER_ERROR_STATUS,
  literalServerErrorAxiosError,
  outcomeOfInterceptor,
  SECRET_MARKER,
  timeoutAxiosError,
} from "api/datasourceFailureFixtures";
import { createDatasourceSaga, updateDatasourceSaga } from "./datasourceSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const CREATE_LABEL = "create datasource error: ";
const UPDATE_LABEL = "update datasource error: ";
const SERVER_MESSAGE = "boom";
const POST = "post";
type Failure = { name: string; error: () => AxiosError; message: () => string; loggable: object };

const FAILURES: Failure[] = [
  {
    name: "timeout",
    error: timeoutAxiosError,
    message: () => createMessage(SERVER_API_TIMEOUT_ERROR),
    loggable: {
      message: createMessage(SERVER_API_TIMEOUT_ERROR),
      code: ERROR_CODES.REQUEST_TIMEOUT,
      method: POST,
      path: DATASOURCE_TEST_PATH,
    },
  },
  {
    name: "502",
    error: badGatewayAxiosError,
    message: () => createMessage(ERROR_500),
    loggable: {
      message: createMessage(ERROR_500),
      code: ERROR_CODES.SERVER_ERROR,
      status: API_STATUS_CODES.SERVER_ERROR,
      method: POST,
      path: DATASOURCE_TEST_PATH,
    },
  },
];

let logError: jest.SpyInstance;

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here
  logError = jest.spyOn(log, "error").mockImplementation(() => undefined);
});

async function runDatasourceSaga(
  saga: typeof createDatasourceSaga,
  makeAction: typeof createDatasource,
  onError: jest.Mock
) {
  await runSaga(
    { dispatch: () => undefined, getState: () => ({}) },
    saga,
    makeAction(datasourceRequest(), jest.fn(), onError) as ReduxActionWithCallbacks<Datasource, any, any>
  ).toPromise();
  console.log("[datasourceSagas] logged arguments", JSON.stringify(logError.mock.calls));
}

describe.each([
  { saga: createDatasourceSaga, makeAction: createDatasource, label: CREATE_LABEL, api: "createDatasource" as const },
  { saga: updateDatasourceSaga, makeAction: updateDatasource, label: UPDATE_LABEL, api: "updateDatasource" as const },
])("$api saga failures", ({ saga, makeAction, label, api }) => {
  test.each(FAILURES)("a $name rejection logs the loggable object only", async (failure) => {
    const { value: rejection } = await outcomeOfInterceptor(failure.error());
    jest.spyOn(DatasourceApi, api).mockRejectedValue(rejection);
    const onError = jest.fn();

    await runDatasourceSaga(saga, makeAction, onError);

    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(label, failure.loggable);
    expect(JSON.stringify(logError.mock.calls)).not.toContain(SECRET_MARKER);
    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledWith(failure.message());
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toBe(rejection);
  });

  test("a literal 500 keeps the server message", async () => {
    const { value: resolved } = await outcomeOfInterceptor(literalServerErrorAxiosError(SERVER_MESSAGE));
    jest.spyOn(DatasourceApi, api).mockResolvedValue(resolved as never);
    const onError = jest.fn();

    await runDatasourceSaga(saga, makeAction, onError);

    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(label, { message: SERVER_MESSAGE });
    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledWith(SERVER_MESSAGE);
    expect(onError).toHaveBeenCalledTimes(1);
    expect((resolved as { status: number }).status).toBe(LITERAL_SERVER_ERROR_STATUS);
  });
});
