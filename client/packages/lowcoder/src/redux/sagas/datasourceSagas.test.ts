import { runSaga, stdChannel } from "redux-saga";
import log from "loglevel";
import { AxiosError } from "axios";
import { ReduxActionWithCallbacks } from "constants/reduxActionConstants";
import { DatasourceRequest } from "constants/datasourceConstants";
import { DatasourceApi } from "api/datasourceApi";
import { createMessage, ERROR_500, SERVER_API_TIMEOUT_ERROR } from "constants/messages";
import { API_STATUS_CODES, ERROR_CODES } from "constants/apiConstants";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { createDatasource, fetchDataSourceByApp, updateDatasource } from "redux/reduxActions/datasourceActions";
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
import datasourceReducer from "redux/reducers/entitiyReducers/datasourceReducer";
import { createDatasourceSaga, datasourceSagas, fetchDatasourceByAppSaga, updateDatasourceSaga } from "./datasourceSagas";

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
    makeAction(datasourceRequest(), jest.fn(), onError) as ReduxActionWithCallbacks<DatasourceRequest, any, any>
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

describe("fetchDatasourceByApp saga", () => {
  const FETCH_LABEL = "fetch datasource by app error: ";
  const PREVIOUS_APP_ID = "app-1";
  const REFUSED_APP_ID = "app-2";
  const listing = [{ datasource: datasourceRequest(), edit: true }];

  /** Runs the saga against a state that the real datasource reducer updates from the saga's actions. */
  async function navigateTo(appId: string, state: ReturnType<typeof datasourceReducer>) {
    let current = state;
    await runSaga(
      {
        dispatch: (action: any) => {
          current = datasourceReducer(current, action);
        },
        getState: () => ({}),
      },
      fetchDatasourceByAppSaga,
      fetchDataSourceByApp({ applicationId: appId }) as any
    ).toPromise();
    return current;
  }

  test.each([
    {
      name: "a refusal that resolves with the failure body",
      refuse: async () => (await outcomeOfInterceptor(literalServerErrorAxiosError(SERVER_MESSAGE))).value,
      mock: "mockResolvedValue" as const,
      loggable: { message: SERVER_MESSAGE },
    },
    {
      name: "a rejection of the request",
      refuse: async () => (await outcomeOfInterceptor(badGatewayAxiosError())).value,
      mock: "mockRejectedValue" as const,
      loggable: {
        message: createMessage(ERROR_500),
        code: ERROR_CODES.SERVER_ERROR,
        status: API_STATUS_CODES.SERVER_ERROR,
        method: POST,
        path: DATASOURCE_TEST_PATH,
      },
    },
  ])("navigating from a listed application to $name leaves no datasource", async ({ refuse, mock, loggable }) => {
    const fetchByApp = jest.spyOn(DatasourceApi, "fetchDatasourceByApp");
    fetchByApp.mockResolvedValueOnce({ status: 200, data: { success: true, data: listing } } as never);
    const listed = await navigateTo(PREVIOUS_APP_ID, datasourceReducer(undefined, { type: "init" } as any));
    expect(listed.data).toEqual(listing);

    fetchByApp[mock](await refuse() as never);
    const refused = await navigateTo(REFUSED_APP_ID, listed);

    console.log("[datasourceSagas] by-app state", JSON.stringify(refused.data), "logged", JSON.stringify(logError.mock.calls));
    expect(refused.data).toEqual([]);
    expect(refused.loadingStates.fetchingDatasources).toBe(false);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(FETCH_LABEL, loggable);
    expect(JSON.stringify(logError.mock.calls)).not.toContain(SECRET_MARKER);
  });
});

describe("overlapping by-app listings, through the registered watchers", () => {
  const OLDER_APP_ID = "app-older";
  const NEWER_APP_ID = "app-newer";
  const olderListing = [{ datasource: datasourceRequest(), edit: true }];

  type Settle<T> = { resolve: (value: T) => void; reject: (reason: unknown) => void };

  /** A request of the API that the test settles by hand, so that the answers arrive in the order the test chooses. */
  function pendingRequest() {
    const settle = {} as Settle<never>;
    const promise = new Promise<never>((resolve, reject) => Object.assign(settle, { resolve, reject }));
    return { promise, settle };
  }

  /** Starts the watchers on a channel that the test puts the INIT actions on; the real datasource reducer takes what they dispatch. */
  function startWatchers() {
    const channel = stdChannel();
    let state = datasourceReducer(undefined, { type: "init" } as any);
    const task = runSaga(
      {
        channel,
        dispatch: (action: any) => {
          state = datasourceReducer(state, action);
        },
        getState: () => ({}),
      },
      datasourceSagas
    );
    return {
      current: () => state,
      request: (applicationId: string, onSuccess?: (data: unknown) => void) =>
        channel.put(fetchDataSourceByApp({ applicationId, onSuccess })),
      stop: () => task.cancel(),
    };
  }

  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
  const success = (data: unknown) => ({ status: 200, data: { success: true, data } }) as never;

  test("an older success that arrives after a newer failure does not repopulate the list", async () => {
    const older = pendingRequest();
    const newer = pendingRequest();
    jest.spyOn(DatasourceApi, "fetchDatasourceByApp").mockReturnValueOnce(older.promise as never).mockReturnValueOnce(newer.promise as never);
    const watchers = startWatchers();

    watchers.request(OLDER_APP_ID);
    watchers.request(NEWER_APP_ID);
    newer.settle.reject((await outcomeOfInterceptor(badGatewayAxiosError())).value);
    await settled();
    expect(watchers.current().data).toEqual([]);
    older.settle.resolve(success(olderListing));
    await settled();

    console.log("[datasourceSagas] list after the older success", JSON.stringify(watchers.current().data));
    expect(watchers.current().data).toEqual([]);
    watchers.stop();
  });

  test("an older failure that arrives after a newer success does not erase the list", async () => {
    const older = pendingRequest();
    const newer = pendingRequest();
    jest.spyOn(DatasourceApi, "fetchDatasourceByApp").mockReturnValueOnce(older.promise as never).mockReturnValueOnce(newer.promise as never);
    const watchers = startWatchers();

    watchers.request(OLDER_APP_ID);
    watchers.request(NEWER_APP_ID);
    newer.settle.resolve(success(olderListing));
    await settled();
    expect(watchers.current().data).toEqual(olderListing);
    older.settle.reject((await outcomeOfInterceptor(badGatewayAxiosError())).value);
    await settled();

    console.log("[datasourceSagas] list after the older failure", JSON.stringify(watchers.current().data));
    expect(watchers.current().data).toEqual(olderListing);
    expect(logError).not.toHaveBeenCalled();
    watchers.stop();
  });

  test("a superseded request still calls its own onSuccess with its own listing, and the newer listing stays", async () => {
    const older = pendingRequest();
    const newer = pendingRequest();
    const newerListing = [{ datasource: { ...datasourceRequest(), id: "ds-newer" }, edit: false }];
    jest.spyOn(DatasourceApi, "fetchDatasourceByApp").mockReturnValueOnce(older.promise as never).mockReturnValueOnce(newer.promise as never);
    const onOlderSuccess = jest.fn();
    const onNewerSuccess = jest.fn();
    const watchers = startWatchers();

    watchers.request(OLDER_APP_ID, onOlderSuccess);
    watchers.request(NEWER_APP_ID, onNewerSuccess);
    newer.settle.resolve(success(newerListing));
    await settled();
    older.settle.resolve(success(olderListing));
    await settled();

    console.log("[datasourceSagas] callbacks", JSON.stringify([onOlderSuccess.mock.calls, onNewerSuccess.mock.calls]));
    expect(onOlderSuccess).toHaveBeenCalledTimes(1);
    expect(onOlderSuccess).toHaveBeenCalledWith(olderListing);
    expect(onNewerSuccess).toHaveBeenCalledTimes(1);
    expect(onNewerSuccess).toHaveBeenCalledWith(newerListing);
    expect(watchers.current().data).toEqual(newerListing);
    watchers.stop();
  });

  test("a superseded request that fails calls no onSuccess", async () => {
    const older = pendingRequest();
    const newer = pendingRequest();
    jest.spyOn(DatasourceApi, "fetchDatasourceByApp").mockReturnValueOnce(older.promise as never).mockReturnValueOnce(newer.promise as never);
    const onOlderSuccess = jest.fn();
    const watchers = startWatchers();

    watchers.request(OLDER_APP_ID, onOlderSuccess);
    watchers.request(NEWER_APP_ID);
    older.settle.reject((await outcomeOfInterceptor(badGatewayAxiosError())).value);
    newer.settle.resolve(success(olderListing));
    await settled();

    expect(onOlderSuccess).not.toHaveBeenCalled();
    expect(watchers.current().data).toEqual(olderListing);
    watchers.stop();
  });
});
