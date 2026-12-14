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
  DATASOURCE_TEST_URL,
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

describe("apiFailureResponseInterceptor logging", () => {
  afterEach(() => jest.restoreAllMocks());

  test("an online failure without a response logs neither the request nor the config", async () => {
    const debugSpy = jest.spyOn(log, "debug").mockImplementation(() => {});
    const errorSpy = jest.spyOn(log, "error").mockImplementation(() => {});
    const failure = noResponseAxiosError();
    const { rejected, value } = await outcomeOfInterceptor(failure);
    console.log("[apiFailureResponseInterceptor] debug calls", JSON.stringify(debugSpy.mock.calls), "error calls", JSON.stringify(errorSpy.mock.calls));
    // the object the callers receive is unchanged
    expect(rejected).toBe(false);
    expect(value).toBe(failure);
    expect(errorSpy).toHaveBeenCalledWith({ message: NETWORK_ERROR_MESSAGE, code: NETWORK_ERROR_CODE, method: "post", path: DATASOURCE_TEST_PATH });
    expect(JSON.stringify(debugSpy.mock.calls)).not.toContain(SECRET_MARKER);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(SECRET_MARKER);
  });

  test("a failure that is not an axios error with timer logs only the allow-listed facts", async () => {
    const debugSpy = jest.spyOn(log, "debug").mockImplementation(() => {});
    const failure = { message: "odd", config: { url: DATASOURCE_TEST_URL, data: SECRET_MARKER } };
    await expect(apiFailureResponseInterceptor(failure)).resolves.toBe(failure);
    expect(debugSpy).toHaveBeenCalledWith({ message: "odd", path: DATASOURCE_TEST_PATH });
    expect(JSON.stringify(debugSpy.mock.calls)).not.toContain(SECRET_MARKER);
  });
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

  describe("the invitation id in the path", () => {
    const INVITATION_SECRET = "SECRET123";
    test.each([
      ["a rooted path", "/invitation/SECRET123/invite", "/invitation/:id/invite"],
      ["a full https URL with query and fragment", "https://host.example:8443/invitation/SECRET123/invite?x=1#f", "/invitation/:id/invite"],
      ["a relative path", "invitation/SECRET123/invite", "invitation/:id/invite"],
      ["a path under a prefix", "/api/invitation/SECRET123/invite", "/api/invitation/:id/invite"],
      ["a path that ends at the id", "/invitation/SECRET123", "/invitation/:id"],
    ])("%s", (_name, url, expectedPath) => {
      const loggable = toLoggableApiError({ message: "failed", config: { url } });
      console.log("[toLoggableApiError] invitation", JSON.stringify(loggable));
      expect(loggable).toEqual({ message: "failed", path: expectedPath });
      expect(JSON.stringify(loggable)).not.toContain(INVITATION_SECRET);
    });

    test.each([
      ["a path without an invitation", "/datasources/test"],
      ["a segment that only ends in invitation", "/reinvitation/SECRET123/invite"],
      ["a path that stops at invitation", "/invitation"],
      ["a relative path of another route", "orgs/SECRET123/members"],
    ])("%s is unchanged", (_name, url) => {
      expect(toLoggableApiError({ message: "failed", config: { url } })).toEqual({ message: "failed", path: url });
    });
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

  test.each([
    ["a relative URL keeps its path and loses query and fragment", `${DATASOURCE_TEST_PATH}?x=${SECRET_MARKER}#${SECRET_MARKER}`, DATASOURCE_TEST_PATH],
    ["an absolute URL keeps only its pathname", `https://user:${SECRET_MARKER}@host.example:8443/svc/run?token=${SECRET_MARKER}#${SECRET_MARKER}`, "/svc/run"],
    ["a protocol-relative URL keeps only its pathname", `//user:${SECRET_MARKER}@host.example/svc/run?q=1`, "/svc/run"],
  ])("%s", (_name, url, expectedPath) => {
    const loggable = toLoggableApiError({ message: "failed", config: { url } });
    console.log("[toLoggableApiError] url", JSON.stringify(loggable));
    expect(loggable).toEqual({ message: "failed", path: expectedPath });
    expect(JSON.stringify(loggable)).not.toContain(SECRET_MARKER);
  });

  test.each([
    ["leading whitespace", `  https://user:${SECRET_MARKER}@host.example/svc/run?q=1`],
    ["trailing whitespace", `https://user:${SECRET_MARKER}@host.example/svc/run  `],
    ["a leading tab and newline", `\t\n https://user:${SECRET_MARKER}@host.example/svc/run`],
    ["a tab inside the scheme separator", `https:/\t/user:${SECRET_MARKER}@host.example/svc/run`],
    ["a newline inside the scheme", `ht\ntps://user:${SECRET_MARKER}@host.example/svc/run`],
    ["backslashes in place of slashes", `https:\\\\user:${SECRET_MARKER}@host.example\\svc\\run`],
    ["a protocol-relative URL with leading whitespace", ` \t//user:${SECRET_MARKER}@host.example/svc/run`],
  ])("%s never logs the user-info and keeps the pathname", (_name, url) => {
    const loggable = toLoggableApiError({ message: "failed", config: { url } });
    console.log("[toLoggableApiError] ambiguous url", JSON.stringify(url), JSON.stringify(loggable));
    expect(loggable).toEqual({ message: "failed", path: "/svc/run" });
    expect(JSON.stringify(loggable)).not.toContain(SECRET_MARKER);
  });

  test("a relative URL with leading whitespace is resolved to its path", () => {
    expect(toLoggableApiError({ message: "failed", config: { url: ` \n${DATASOURCE_TEST_PATH}?x=1` } })).toEqual({
      message: "failed",
      path: DATASOURCE_TEST_PATH,
    });
  });

  test("a URL whose scheme has no pathname gives no path and never logs its text", () => {
    const loggable = toLoggableApiError({ message: "failed", config: { url: `mailto:user:${SECRET_MARKER}@host.example` } });
    expect(loggable).toEqual({ message: "failed" });
  });

  test("an absolute URL that cannot be parsed gives no path", () => {
    const loggable = toLoggableApiError({ message: "failed", config: { url: `http://user:${SECRET_MARKER}@[` } });
    expect(loggable).toEqual({ message: "failed" });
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

  test("returns a non-empty string failure as it is", () => {
    expect(getSafeErrorMessage("plain text refusal")).toBe("plain text refusal");
    expect(getSafeErrorMessage("")).toBe(createMessage(ERROR_0));
  });

  test("returns the fallback when there is no usable message", () => {
    expect(getSafeErrorMessage({})).toBe(createMessage(ERROR_0));
    expect(getSafeErrorMessage({ message: "" })).toBe(createMessage(ERROR_0));
    expect(getSafeErrorMessage({ message: 5 })).toBe(createMessage(ERROR_0));
    expect(getSafeErrorMessage(undefined)).toBe(createMessage(ERROR_0));
    expect(getSafeErrorMessage(null, "custom")).toBe("custom");
  });
});
