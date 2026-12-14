import { runSaga } from "redux-saga";
import log from "loglevel";
import { ReduxActionWithCallbacks } from "constants/reduxActionConstants";
import { QueryLibraryApi, LibraryQuery } from "api/queryLibraryApi";
import { createMessage, SERVER_API_TIMEOUT_ERROR } from "constants/messages";
import { ERROR_CODES } from "constants/apiConstants";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { createQueryLibrary, updateQueryLibrary } from "redux/reduxActions/queryLibraryActions";
import {
  DATASOURCE_TEST_PATH,
  outcomeOfInterceptor,
  SECRET_MARKER,
  timeoutAxiosError,
} from "api/datasourceFailureFixtures";
import { createQueryLibrarySaga, updateQueryLibrarySaga } from "./queryLibrarySagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const POST = "post";
const LOGGABLE = {
  message: createMessage(SERVER_API_TIMEOUT_ERROR),
  code: ERROR_CODES.REQUEST_TIMEOUT,
  method: POST,
  path: DATASOURCE_TEST_PATH,
};
const LIBRARY_QUERY = { id: "q1", name: "q", libraryQueryDSL: { query: { secret: SECRET_MARKER } } } as unknown as LibraryQuery;

let logError: jest.SpyInstance;

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here
  logError = jest.spyOn(log, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe.each([
  { saga: createQueryLibrarySaga, makeAction: (query: LibraryQuery, onError: jest.Mock) => ({ ...createQueryLibrary(query, jest.fn(), onError) }), api: "createQueryLibrary" as const, label: "create query library error: " },
  { saga: updateQueryLibrarySaga, makeAction: (query: LibraryQuery, onError: jest.Mock) => ({ ...updateQueryLibrary(query), onErrorCallback: onError }), api: "updateQueryLibrary" as const, label: "update library query error: " },
])("$api saga failure", ({ saga, makeAction, api, label }) => {
  test("the log carries the loggable object, the callback still gets the original rejection", async () => {
    const { value: rejection } = await outcomeOfInterceptor(timeoutAxiosError());
    jest.spyOn(QueryLibraryApi, api).mockRejectedValue(rejection);
    const onError = jest.fn();

    await runSaga(
      { dispatch: () => undefined, getState: () => ({}) },
      saga,
      makeAction(LIBRARY_QUERY, onError) as ReduxActionWithCallbacks<LibraryQuery, any, any>
    ).toPromise();

    console.log("[queryLibrarySagas.errorLog] logged", JSON.stringify(logError.mock.calls));
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(label, LOGGABLE);
    expect(JSON.stringify(logError.mock.calls)).not.toContain(SECRET_MARKER);
    expect(messageInstance.error).toHaveBeenCalledWith(LOGGABLE.message);
    expect(onError.mock.calls[0][0]).toBe(rejection);
  });
});
