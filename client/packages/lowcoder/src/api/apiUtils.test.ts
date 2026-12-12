import {
  apiFailureResponseInterceptor,
  apiRequestInterceptor,
  apiSuccessResponseInterceptor,
  axiosConnectionAbortedCode,
  AxiosResponseWithTimer,
  doValidResponse,
  getSafeErrorMessage,
  toLoggableApiError,
  validateResponse,
} from "./apiUtils";
import { AxiosHeaders, AxiosResponse } from "axios";
import { ApiResponse } from "./apiResponses";
import {
  createMessage,
  ERROR_0,
  ERROR_401,
  ERROR_500,
  SERVER_API_TIMEOUT_ERROR,
} from "../constants/messages";
import log from "loglevel";
import { API_STATUS_CODES, ERROR_CODES } from "../constants/apiConstants";
import {
  badGatewayAxiosError,
  DATASOURCE_TEST_PATH,
  NETWORK_ERROR_CODE,
  NETWORK_ERROR_MESSAGE,
  noResponseAxiosError,
  outcomeOfInterceptor,
  SECRET_MARKER,
  timeoutAxiosError,
  whileOffline,
} from "./datasourceFailureFixtures";

beforeAll(() => {
  jest.spyOn(log, "error").mockImplementation(() => {});
});

const headers = new AxiosHeaders({
  "Content-Type": "application/json",
});

test("apiRequestInterceptor", () => {
  expect(apiRequestInterceptor({
    headers,
  })).toHaveProperty("timer");
});

test("apiSuccessResponseInterceptor", () => {
  expect(apiSuccessResponseInterceptor(undefined as unknown as AxiosResponseWithTimer)).toEqual(
    undefined
  );
  expect(apiSuccessResponseInterceptor({} as AxiosResponseWithTimer)).not.toHaveProperty(
    "data.runTime"
  );
  expect(
    apiSuccessResponseInterceptor({ config: { url: "test" } } as AxiosResponseWithTimer)
  ).not.toHaveProperty("data.runTime");
  expect(
    apiSuccessResponseInterceptor({ config: { url: "/query/execute" } } as AxiosResponseWithTimer)
  ).not.toHaveProperty("data.runTime");
  expect(
    apiSuccessResponseInterceptor({
      config: { url: "/query/execute", timer: 1 },
    } as AxiosResponseWithTimer)
  ).toHaveProperty("data.runTime");
  expect(
    apiSuccessResponseInterceptor({
      config: { url: "/query/execute", timer: 1 },
      data: { success: true },
    } as AxiosResponseWithTimer)
  ).toHaveProperty("data.success", true);
});

test("apiFailureResponseInterceptor", async () => {
  await expect(apiFailureResponseInterceptor(undefined)).rejects.toEqual(undefined);
  await expect(apiFailureResponseInterceptor({})).resolves.toEqual({});
  await expect(
    apiFailureResponseInterceptor({
      code: axiosConnectionAbortedCode,
      message: "timeout of 1ms exceeded",
    })
  ).rejects.toMatchObject({
    message: createMessage(SERVER_API_TIMEOUT_ERROR),
    code: ERROR_CODES.REQUEST_TIMEOUT,
  });
  await expect(
    apiFailureResponseInterceptor({
      isAxiosError: true,
      response: {
        status: API_STATUS_CODES.SERVER_ERROR,
        timer: 1,
      },
    })
  ).resolves.toMatchObject({
    isAxiosError: true,
    response: {
      status: API_STATUS_CODES.SERVER_ERROR,
      timer: 1,
    },
  });
  await expect(
    apiFailureResponseInterceptor({
      isAxiosError: true,
      config: { timer: 1 },
      response: {
        status: API_STATUS_CODES.SERVER_ERROR,
        timer: 1,
      },
    })
  ).rejects.toMatchObject({
    code: ERROR_CODES.SERVER_ERROR,
    message: createMessage(ERROR_500),
  });
  await expect(
    apiFailureResponseInterceptor({
      isAxiosError: true,
      config: { timer: 1, url: "/query/execute" },
    })
  ).resolves.toMatchObject({ isAxiosError: true });
  expect(
    apiFailureResponseInterceptor({
      isAxiosError: true,
      config: { timer: 1, url: "/query/execute" },
      response: { config: { timer: 1, url: "/query/execute" } },
    })
  ).toHaveProperty("data.runTime");
});

test("apiFailureResponseInterceptor rejects with the offline message when the browser is offline", async () => {
  const online = window.navigator.onLine;
  Object.defineProperty(window.navigator, "onLine", { configurable: true, value: false });
  try {
    await expect(apiFailureResponseInterceptor({ isAxiosError: true })).rejects.toMatchObject({
      message: createMessage(ERROR_0),
    });
  } finally {
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: online });
  }
});

test("validateResponse", () => {
  expect(() => validateResponse(undefined as unknown as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_0))
  );
  expect(() => validateResponse({} as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_0))
  );
  expect(() => validateResponse({ status: 9999 } as AxiosResponse<ApiResponse>)).toThrowError(
    Error("")
  );
  expect(() => validateResponse({ status: 0 } as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_0))
  );
  expect(() => validateResponse({ status: 401 } as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_401))
  );
  expect(() => validateResponse({ status: 500 } as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_500))
  );
  expect(() =>
    validateResponse({
      status: 500,
      data: { success: false, code: 1, message: "fail", data: "" },
      statusText: "",
      headers,
      config: { headers },
    })
  ).toThrowError(Error("fail"));
  expect(
    validateResponse({
      status: 500,
      data: { success: true, code: 1, message: "", data: "" },
      statusText: "",
      headers,
      config: { headers },
    })
  ).toEqual(true);
});

test("doValidResponse", () => {
  expect(() => doValidResponse(undefined as unknown as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_0))
  );
  expect(() => validateResponse({} as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_0))
  );
  expect(() => doValidResponse({ status: 9999 } as AxiosResponse<ApiResponse>)).toThrowError(
    Error("")
  );
  expect(() => doValidResponse({ status: 0 } as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_0))
  );
  expect(() => doValidResponse({ status: 401 } as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_401))
  );
  expect(() => doValidResponse({ status: 500 } as AxiosResponse<ApiResponse>)).toThrowError(
    Error(createMessage(ERROR_500))
  );
  expect(
    doValidResponse({
      status: 500,
      data: { success: false, code: 1, message: "fail", data: "" },
      statusText: "",
      headers,
      config: { headers },
    })
  ).toEqual(false);
  expect(
    doValidResponse({
      status: 500,
      data: { success: true, code: 1, message: "", data: "" },
      statusText: "",
      headers,
      config: { headers },
    })
  ).toEqual(true);
});

describe("toLoggableApiError", () => {
  const POST = "post";

  test("a timeout rejection keeps message, code, method and path only", async () => {
    const { rejected, value } = await outcomeOfInterceptor(timeoutAxiosError());
    const loggable = toLoggableApiError(value);
    console.log("[toLoggableApiError] timeout", JSON.stringify(loggable));
    expect(rejected).toBe(true);
    expect(loggable).toEqual({
      message: createMessage(SERVER_API_TIMEOUT_ERROR),
      code: ERROR_CODES.REQUEST_TIMEOUT,
      method: POST,
      path: DATASOURCE_TEST_PATH,
    });
    expect(JSON.stringify(loggable)).not.toContain(SECRET_MARKER);
  });

  test("a 502 rejection adds the status and drops the query string", async () => {
    const { rejected, value } = await outcomeOfInterceptor(badGatewayAxiosError());
    const loggable = toLoggableApiError(value);
    console.log("[toLoggableApiError] 502", JSON.stringify(loggable));
    expect(rejected).toBe(true);
    expect(loggable).toEqual({
      message: createMessage(ERROR_500),
      code: ERROR_CODES.SERVER_ERROR,
      status: API_STATUS_CODES.SERVER_ERROR,
      method: POST,
      path: DATASOURCE_TEST_PATH,
    });
    expect(JSON.stringify(loggable)).not.toContain(SECRET_MARKER);
  });

  test("an offline rejection keeps the offline message", async () => {
    const { rejected, value } = await whileOffline(() => outcomeOfInterceptor(noResponseAxiosError()));
    const loggable = toLoggableApiError(value);
    console.log("[toLoggableApiError] offline", JSON.stringify(loggable));
    expect(rejected).toBe(true);
    expect(loggable).toEqual({
      message: createMessage(ERROR_0),
      code: NETWORK_ERROR_CODE,
      method: POST,
      path: DATASOURCE_TEST_PATH,
    });
    expect(JSON.stringify(loggable)).not.toContain(SECRET_MARKER);
  });

  test("a plain Error and a string are reduced to their text", () => {
    expect(toLoggableApiError(new Error("plain"))).toEqual({ message: "plain" });
    expect(toLoggableApiError("just text")).toEqual({ message: "just text" });
    expect(toLoggableApiError(undefined)).toEqual({ message: "undefined" });
  });

  test("an array rejection holding a secret is never turned into the message", () => {
    const loggable = toLoggableApiError([SECRET_MARKER, { password: SECRET_MARKER }]);
    console.log("[toLoggableApiError] array", JSON.stringify(loggable));
    expect(loggable).toEqual({ message: createMessage(ERROR_0) });
    expect(JSON.stringify(loggable)).not.toContain(SECRET_MARKER);
  });

  test("a null-prototype object does not throw and its content is not logged", () => {
    const rejection = Object.assign(Object.create(null), { body: SECRET_MARKER });
    expect(() => toLoggableApiError(rejection)).not.toThrow();
    const loggable = toLoggableApiError(rejection);
    expect(loggable).toEqual({ message: createMessage(ERROR_0) });
    expect(JSON.stringify(loggable)).not.toContain(SECRET_MARKER);
  });

  test("an unresolved network error keeps its message only", async () => {
    const { value } = await outcomeOfInterceptor(noResponseAxiosError());
    expect(toLoggableApiError(value)).toEqual({
      message: NETWORK_ERROR_MESSAGE,
      code: NETWORK_ERROR_CODE,
      method: POST,
      path: DATASOURCE_TEST_PATH,
    });
  });
});

describe("getSafeErrorMessage", () => {
  test("returns the message of a failure", () => {
    expect(getSafeErrorMessage(new Error("bad host"))).toBe("bad host");
  });

  test("returns the fallback when there is no usable message", () => {
    expect(getSafeErrorMessage({})).toBe(createMessage(ERROR_0));
    expect(getSafeErrorMessage({ message: "" })).toBe(createMessage(ERROR_0));
    expect(getSafeErrorMessage({ message: 5 })).toBe(createMessage(ERROR_0));
    expect(getSafeErrorMessage(undefined)).toBe(createMessage(ERROR_0));
    expect(getSafeErrorMessage(null, "custom")).toBe("custom");
  });
});
