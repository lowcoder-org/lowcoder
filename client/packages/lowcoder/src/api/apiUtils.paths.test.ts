import axios from "axios";
import history from "util/history";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { apiFailureResponseInterceptor, calculateFlowCode } from "api/apiUtils";
import { API_STATUS_CODES, ERROR_CODES, SERVER_ERROR_CODES } from "constants/apiConstants";
import { AUTH_BIND_URL, OAUTH_REDIRECT } from "constants/routesURL";
import { trans } from "i18n";
import StoreRegistry from "redux/store/storeRegistry";
import { axiosError } from "test/httpBoundary.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// The routes of `apiFailureResponseInterceptor` that apiUtils.test.ts and apiUtils.notAuthorised.test.ts leave out: a cancelled
// request, the "bind your account" answer, the "edition does not support this" answer, a 401 on a page that needs no sign-in,
// and the plain HTTP error that is resolved with its response. The antd message API (`messageInstance`) is the UI boundary.

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn(), destroy: jest.fn() },
}));

const REGULAR_PAGE = "/apps/a1";
const UNSUPPORTED_MESSAGE = "This feature needs the enterprise edition";
const NOT_FOUND = API_STATUS_CODES.RESOURCE_NOT_FOUND;

function openPage(pathname: string) {
  restoreProperty(window, "location", Object.getOwnPropertyDescriptor(window, "location"));
  Object.defineProperty(window, "location", { configurable: true, value: { pathname, origin: "http://localhost", href: `http://localhost${pathname}` } });
}

function serverAnswer(status: number, data: object, url = "/api/applications/list") {
  return axiosError(status, data, url);
}

let push: jest.SpyInstance;
let getStore: jest.SpyInstance;

beforeEach(() => {
  openPage(REGULAR_PAGE);
  push = jest.spyOn(history, "push").mockImplementation(() => {});
  // a 401 that reached the sign-out would need a store: fail loudly if one of these tests gets there
  getStore = jest.spyOn(StoreRegistry, "getStore");
  registerRestorer(() => {
    push.mockRestore();
    getStore.mockRestore();
  });
});

describe("apiFailureResponseInterceptor: a cancelled request", () => {
  it("rejects with the cancellation itself, untouched", async () => {
    const cancelled = new axios.CanceledError("Request timed out.");
    await expect(apiFailureResponseInterceptor(cancelled)).rejects.toBe(cancelled);
    expect(axios.isCancel(cancelled)).toBe(true);
  });
});

describe("apiFailureResponseInterceptor: the answer that asks the user to bind an account", () => {
  const needBind = () => serverAnswer(400, { code: SERVER_ERROR_CODES.NEED_BIND, message: "bind" });

  it("sends the user to the bind page and rejects with a server error that is not shown", async () => {
    await expect(apiFailureResponseInterceptor(needBind())).rejects.toEqual({
      code: ERROR_CODES.SERVER_ERROR,
      message: trans("apiMessage.verifyAccount"),
      show: false,
    });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(AUTH_BIND_URL);
  });

  it.each([AUTH_BIND_URL, OAUTH_REDIRECT])("does not send a user who is already on %s anywhere: the answer is resolved", async (pathname) => {
    openPage(pathname);
    const error = needBind();
    await expect(apiFailureResponseInterceptor(error)).resolves.toBe(error.response);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("apiFailureResponseInterceptor: the answer that says the edition does not support the feature", () => {
  const unsupported = (data: object) => serverAnswer(400, { code: SERVER_ERROR_CODES.CURRENT_EDITION_NOT_SUPPORT_THIS_FEATURE, ...data });

  it("replaces the message on screen by the server's message and rejects with it", async () => {
    await expect(apiFailureResponseInterceptor(unsupported({ message: UNSUPPORTED_MESSAGE }))).rejects.toEqual({ message: UNSUPPORTED_MESSAGE });
    expect(messageInstance.destroy).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledWith(UNSUPPORTED_MESSAGE);
    // the old message goes before the new one comes
    expect((messageInstance.destroy as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
      (messageInstance.error as jest.Mock).mock.invocationCallOrder[0]
    );
  });

  it("falls back to the built-in text when the server sends no message", async () => {
    const fallback = trans("apiMessage.functionNotSupported");
    await expect(apiFailureResponseInterceptor(unsupported({}))).rejects.toEqual({ message: fallback });
    expect(messageInstance.error).toHaveBeenCalledWith(fallback);
    expect(fallback).not.toBe("");
  });
});

describe("apiFailureResponseInterceptor: a 401 on a page that needs no sign-in", () => {
  it.each(["/404", "/404/x", "/user/auth/login", "/user/auth/bind", "/invite/abc123"])(
    "on %s the 401 is resolved with its response and nobody is signed out",
    async (pathname) => {
      openPage(pathname);
      const error = serverAnswer(API_STATUS_CODES.REQUEST_NOT_AUTHORISED, { success: false });
      await expect(apiFailureResponseInterceptor(error)).resolves.toBe(error.response);
      expect(getStore).not.toHaveBeenCalled();
    }
  );

  it("a 401 on the logout request itself is resolved: nobody is signed out twice", async () => {
    const error = serverAnswer(API_STATUS_CODES.REQUEST_NOT_AUTHORISED, { success: false }, "/auth/logout");
    await expect(apiFailureResponseInterceptor(error)).resolves.toBe(error.response);
    expect(getStore).not.toHaveBeenCalled();
  });

  it("the same logout URL on another prefix is not exempt", async () => {
    const error = serverAnswer(API_STATUS_CODES.REQUEST_NOT_AUTHORISED, { success: false }, "/api/auth/logout");
    // not exempt: the 401 handling starts and asks for the store, which the test refuses to give
    getStore.mockImplementation(() => {
      throw new Error("store requested");
    });
    expect(() => apiFailureResponseInterceptor(error)).toThrow("store requested");
  });
});

describe("apiFailureResponseInterceptor: a plain HTTP error with a body", () => {
  it.each([NOT_FOUND, 400, 403, 500])("HTTP %i is resolved with its response, for the caller to read", async (status) => {
    const error = serverAnswer(status, { success: false, message: "nope" });
    const outcome = await apiFailureResponseInterceptor(error);
    expect(outcome).toBe(error.response);
    expect(outcome.status).toBe(status);
    expect(outcome.data).toEqual({ success: false, message: "nope" });
  });
});

describe("calculateFlowCode", () => {
  const FLOW_CODE = "96a99c7b-3758-4c48-b4b1-a8cbf59e7d6c";

  it("has the shape of a UUID (8-4-4-4-12 lower-case hex digits)", () => {
    expect(calculateFlowCode()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it("is the same on every call", () => {
    expect(calculateFlowCode()).toBe(calculateFlowCode());
  });

  it("is the token the flow service knows", () => {
    // the service compares this token: a change of any of the five parts locks every flow request out
    const code = calculateFlowCode();
    console.log("[apiUtils] flow code", code);
    expect(code).toBe(FLOW_CODE);
  });
});
