import { renderHook } from "@testing-library/react";
import history from "util/history";
import { useRedirectUrl } from "util/hooks";
import { SERVER_ERROR_CODES } from "constants/apiConstants";
import { authRespValidate, clearAuthSearchParams, saveAuthSearchParams } from "./authUtils";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn(), destroy: jest.fn() },
}));

const ORIGIN = "http://localhost";
const HOME = "/";
const OWN_FOLDER_PATH = "/folder/f1";
const OWN_FOLDER_URL = `${ORIGIN}${OWN_FOLDER_PATH}`;
const FOREIGN_URL = "https://evil.example/x";
const SIGN_IN_PAGE_PATH = "/user/auth/login";
/** The pause before a destination is opened after the "already a member" answers (authUtils: the message is shown first). */
const OPEN_AFTER_MESSAGE_MS = 1500;
const SUCCESS_ANSWER = { status: 200, data: { code: 1, success: true } } as any;
const ALREADY_MEMBER_ANSWER = {
  status: 200,
  data: { code: SERVER_ERROR_CODES.ALREADY_IN_ORGANIZATION, success: false, message: "already a member" },
} as any;
const TOO_MANY_WORKSPACES_ANSWER = {
  status: 200,
  data: { code: SERVER_ERROR_CODES.EXCEED_MAX_USER_ORG_COUNT, success: false, message: "too many workspaces" },
} as any;

describe("authRespValidate", () => {
  const originalLocation = window.location;
  let opened: string[];
  let replaceSpy: jest.SpyInstance;

  beforeEach(() => {
    opened = [];
    delete (window as any).location;
    (window as any).location = {
      href: `${ORIGIN}${SIGN_IN_PAGE_PATH}`,
      origin: ORIGIN,
      host: "localhost",
      protocol: "http:",
      pathname: SIGN_IN_PAGE_PATH,
      replace: (url: string) => opened.push(String(url)),
    };
    jest.useFakeTimers();
    replaceSpy = jest.spyOn(history, "replace").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    replaceSpy.mockRestore();
    clearAuthSearchParams();
  });

  afterAll(() => {
    (window as any).location = originalLocation;
  });

  /** Where the history and the window were sent for one saved destination and one server answer. */
  const followed = (destination: string | null, answer: any) => {
    replaceSpy.mockClear();
    opened.length = 0;
    authRespValidate(answer, false, destination);
    jest.advanceTimersByTime(OPEN_AFTER_MESSAGE_MS + 1);
    const result = { history: replaceSpy.mock.calls.map((call) => call[0]), window: [...opened] };
    console.log(`[authUtils] destination ${JSON.stringify(destination)} answer code ${answer.data.code} ->`, JSON.stringify(result));
    return result;
  };

  test.each([
    ["an address of this site", OWN_FOLDER_URL, OWN_FOLDER_PATH, OWN_FOLDER_URL],
    ["no destination", null, HOME, HOME],
    ["an address of another site", FOREIGN_URL, HOME, HOME],
    ["an address without a scheme", "//evil.example/x", HOME, HOME],
    ["a javascript address", "javascript:alert(1)", HOME, HOME],
    ["a path without a host", OWN_FOLDER_PATH, HOME, HOME],
  ])("a sign-in follows only an address of this site: %s", (_name, destination, historyTarget, windowTarget) => {
    expect(followed(destination, SUCCESS_ANSWER)).toEqual({ history: [historyTarget], window: [] });
    expect(followed(destination, ALREADY_MEMBER_ANSWER)).toEqual({ history: [], window: [windowTarget] });
  });

  test("the answer 'too many workspaces' opens the start page for a destination on another site", () => {
    expect(followed(FOREIGN_URL, TOO_MANY_WORKSPACES_ANSWER)).toEqual({ history: [], window: [HOME] });
  });

  test("a destination saved by the redirect to sign-in is checked before it is followed", () => {
    saveAuthSearchParams({ redirectUrl: encodeURIComponent(FOREIGN_URL), loginType: null });
    const { result } = renderHook(() => useRedirectUrl());
    console.log("[authUtils] the saved destination reads as", JSON.stringify(result.current));
    expect(result.current).toBe(FOREIGN_URL);

    authRespValidate(SUCCESS_ANSWER, false, result.current as string);

    expect(replaceSpy.mock.calls.map((call) => call[0])).toEqual([HOME]);
  });
});
