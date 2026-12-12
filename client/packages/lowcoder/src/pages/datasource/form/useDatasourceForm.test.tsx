import "@testing-library/jest-dom";
import { render, waitFor } from "@testing-library/react";
import { act } from "react-dom/test-utils";
import React from "react";
import log from "loglevel";
import { AxiosError } from "axios";
import { apiFailureResponseInterceptor } from "api/apiUtils";
import { DatasourceApi } from "api/datasourceApi";
import { createMessage, ERROR_0, ERROR_500, SERVER_API_TIMEOUT_ERROR } from "constants/messages";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { trans } from "i18n";
import {
  badGatewayAxiosError,
  datasourceRequest,
  literalServerErrorAxiosError,
  noResponseAxiosError,
  SECRET_MARKER,
  timeoutAxiosError,
  whileOffline,
} from "api/datasourceFailureFixtures";
import { useDatasourceForm } from "./useDatasourceForm";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

jest.mock("react-redux", () => ({
  useSelector: () => ({ currentOrgId: "org", connections: [] }),
  useDispatch: () => () => undefined,
}));

// antd's grid asks the window for media queries, which jsdom lacks
beforeAll(() => {
  // plain functions: the jest configuration resets mock implementations before each test
  const nothing = () => undefined;
  window.matchMedia = (() => ({ matches: false, addListener: nothing, removeListener: nothing, addEventListener: nothing, removeEventListener: nothing })) as unknown as typeof window.matchMedia;
});

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here; the interceptor logs unanswered requests
  jest.spyOn(log, "error").mockImplementation(() => undefined);
});

const SUCCESS_CODE = 1;
const FAILURE_CODE = 0;
const SERVER_FAILURE_MESSAGE = "bad host";

let form: ReturnType<typeof useDatasourceForm>;

function Harness() {
  form = useDatasourceForm();
  return null;
}

/** Calls `resolveTest` with the API mocked by `mockApi`, and waits until the test finished loading. */
async function runTest(mockApi: (api: jest.SpyInstance) => void) {
  mockApi(jest.spyOn(DatasourceApi, "testDatasource"));
  render(<Harness />);
  await act(async () => {
    form.resolveTest(datasourceRequest());
  });
  await waitFor(() => expect(form.testLoading).toBe(false));
  console.log(
    "[useDatasourceForm] error calls",
    JSON.stringify((messageInstance.error as jest.Mock).mock.calls),
    "success calls",
    JSON.stringify((messageInstance.success as jest.Mock).mock.calls)
  );
}

/** The API call settles exactly as the real failure interceptor settles it: it resolves or rejects on its own terms. */
function settlesLike(error: AxiosError) {
  return (api: jest.SpyInstance) => api.mockImplementation(() => apiFailureResponseInterceptor(error));
}

function expectOnlyError(text: string) {
  expect(messageInstance.error).toHaveBeenCalledTimes(1);
  expect(messageInstance.error).toHaveBeenCalledWith(text);
  expect(JSON.stringify((messageInstance.error as jest.Mock).mock.calls)).not.toContain(SECRET_MARKER);
  expect(messageInstance.success).not.toHaveBeenCalled();
}

describe("Test connection", () => {
  test("a timeout shows the timeout text only", async () => {
    await runTest(settlesLike(timeoutAxiosError()));
    expectOnlyError(createMessage(SERVER_API_TIMEOUT_ERROR));
  });

  test("a 502 shows the busy-service text only", async () => {
    await runTest(settlesLike(badGatewayAxiosError()));
    expectOnlyError(createMessage(ERROR_500));
  });

  test("offline shows the offline text only", async () => {
    await whileOffline(() => runTest(settlesLike(noResponseAxiosError())));
    expectOnlyError(createMessage(ERROR_0));
  });

  test("a resolved error without a response shows the offline text, without a TypeError", async () => {
    await runTest(settlesLike(noResponseAxiosError()));
    expectOnlyError(createMessage(ERROR_0));
  });

  test("a success code shows the success text", async () => {
    await runTest((api) => api.mockResolvedValue({ data: { code: SUCCESS_CODE } }));
    expect(messageInstance.success).toHaveBeenCalledTimes(1);
    expect(messageInstance.success).toHaveBeenCalledWith(trans("query.connectSuccessfully"));
    expect(messageInstance.error).not.toHaveBeenCalled();
  });

  test("a server failure shows the server message", async () => {
    await runTest((api) =>
      api.mockResolvedValue({ data: { code: FAILURE_CODE, message: SERVER_FAILURE_MESSAGE } })
    );
    expectOnlyError(SERVER_FAILURE_MESSAGE);
  });

  test("a literal 500 response shows the server message", async () => {
    await runTest(settlesLike(literalServerErrorAxiosError(SERVER_FAILURE_MESSAGE)));
    expectOnlyError(SERVER_FAILURE_MESSAGE);
  });
});
