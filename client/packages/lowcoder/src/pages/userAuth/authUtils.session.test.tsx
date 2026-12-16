import { act, renderHook, waitFor } from "@testing-library/react";
import { SERVER_ERROR_CODES } from "constants/apiConstants";
import { BASE_URL, CAS_AUTH_REDIRECT, OAUTH_REDIRECT } from "constants/routesURL";
import { ThirdPartyConfigType } from "constants/authConstants";
import { trans } from "i18n";
import { registerRestorer } from "test/teardown.test.helpers";
import {
  cleanSessionStorage,
  mountMessages,
  spyHistory,
  stubLocation,
} from "test/authDatasource/authDatasource.test.helpers";
import {
  authRespValidate,
  checkPassWithMsg,
  clearAuthSearchParams,
  geneAuthStateAndSaveParam,
  getAuthUrl,
  getLoginTitle,
  getRedirectUrl,
  getSafeAuthRedirectURL,
  loadAuthParams,
  loadAuthSearchParams,
  saveAuthSearchParams,
  useAuthSubmit,
} from "./authUtils";

const ORIGIN = "http://localhost";
const ORG_ID_FOR_PARAMS = "org-invited";
const OWN_URL = `${ORIGIN}/folder/f1`;
const SUCCESS_ANSWER = { status: 200, data: { code: 1, success: true } } as any;
const FAILURE_MESSAGE = "wrong password";
const FAILURE_ANSWER = { status: 200, data: { code: 5, success: false, message: FAILURE_MESSAGE } } as any;
const ALREADY_MEMBER_ANSWER = {
  status: 200,
  data: { code: SERVER_ERROR_CODES.ALREADY_IN_ORGANIZATION, success: false, message: "already a member" },
} as any;
const AUTH_PARAMS_KEY = "_temp_oauth_params_";
const SEARCH_PARAMS_KEY = "_temp_auth_search_params_";
const JUST_LOGGED_IN_KEY = "_just_logged_in_";

function provider(overrides: Partial<ThirdPartyConfigType> = {}): ThirdPartyConfigType {
  return {
    url: "https://idp.example/authorize?state=$STATE&redirect_uri=$REDIRECT_URL&client_id=$CLIENT_ID&again=$STATE",
    name: "Acme",
    logo: "logo.svg",
    icon: "",
    sourceType: "GENERIC",
    authType: "OAUTH2",
    clientId: "client-7",
    id: "cfg-acme",
    ...overrides,
  };
}

describe("getSafeAuthRedirectURL", () => {
  test("an address of this site is kept, everything else leads to the start page", () => {
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
    expect(getSafeAuthRedirectURL(OWN_URL)).toBe(OWN_URL);
    expect(getSafeAuthRedirectURL("https://evil.example/x")).toBe(BASE_URL);
    expect(getSafeAuthRedirectURL(null)).toBe(BASE_URL);
    expect(getSafeAuthRedirectURL("")).toBe(BASE_URL);
  });
});

describe("authRespValidate: success and failure answers", () => {
  beforeEach(() => {
    cleanSessionStorage();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
  });

  test("a valid answer runs the success callback, marks the session as just logged in and replaces the history entry", () => {
    const { replace } = spyHistory();
    const onAuthSuccess = jest.fn();
    authRespValidate(SUCCESS_ANSWER, false, OWN_URL, onAuthSuccess);
    expect(onAuthSuccess).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(JUST_LOGGED_IN_KEY)).toBe("true");
    expect(replace.mock.calls).toEqual([["/folder/f1"]]);
  });

  test("a valid answer without a success callback still redirects", () => {
    const { replace } = spyHistory();
    authRespValidate(SUCCESS_ANSWER, false, null);
    expect(replace.mock.calls).toEqual([[BASE_URL]]);
  });

  test("an unexpected failure answer throws with the server's message and leaves the history and the session alone", () => {
    const { replace } = spyHistory();
    expect(() => authRespValidate(FAILURE_ANSWER, false, OWN_URL)).toThrow(FAILURE_MESSAGE);
    expect(replace).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(JUST_LOGGED_IN_KEY)).toBeNull();
  });

  test("the 'already a member' answer shows the server's message and does not run the success callback", () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    spyHistory();
    const messages = mountMessages();
    const onAuthSuccess = jest.fn();
    authRespValidate(ALREADY_MEMBER_ANSWER, false, null, onAuthSuccess);
    expect(messages.error).toHaveBeenCalledWith("already a member");
    expect(onAuthSuccess).not.toHaveBeenCalled();
  });
});

describe("useAuthSubmit", () => {
  beforeEach(() => {
    cleanSessionStorage();
    stubLocation({ origin: ORIGIN, host: "localhost", protocol: "http:" });
  });

  test("a valid answer is followed and the loading flag goes up and down around the request", async () => {
    const { replace } = spyHistory();
    mountMessages();
    let answer!: (value: unknown) => void;
    const request = jest.fn(() => new Promise((resolve) => (answer = resolve)) as any);
    const onAuthSuccess = jest.fn();
    const { result } = renderHook(() => useAuthSubmit(request, false, OWN_URL, onAuthSuccess));
    expect(result.current.loading).toBe(false);

    act(() => result.current.onSubmit());
    expect(request).toHaveBeenCalledTimes(1);
    expect(result.current.loading).toBe(true);

    await act(async () => answer(SUCCESS_ANSWER));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(onAuthSuccess).toHaveBeenCalledTimes(1);
    expect(replace.mock.calls).toEqual([["/folder/f1"]]);
  });

  test("a failure answer is shown as an error message and ends the loading", async () => {
    const { replace } = spyHistory();
    const messages = mountMessages();
    const request = jest.fn(() => Promise.resolve(FAILURE_ANSWER) as any);
    const { result } = renderHook(() => useAuthSubmit(request, false, null));

    act(() => result.current.onSubmit());
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(FAILURE_MESSAGE));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(replace).not.toHaveBeenCalled();
  });

  test("a rejected request is shown with the rejection's message", async () => {
    spyHistory();
    const messages = mountMessages();
    const request = jest.fn(() => Promise.reject(new Error("network down")) as any);
    const { result } = renderHook(() => useAuthSubmit(request, false, null));

    act(() => result.current.onSubmit());
    await waitFor(() => expect(messages.error).toHaveBeenCalledWith("network down"));
    await waitFor(() => expect(result.current.loading).toBe(false));
  });
});

describe("checkPassWithMsg", () => {
  const LENGTH_MESSAGE = trans("userAuth.passwordCheckLength", { min: 8 });
  const LETTER_NUMBER_MESSAGE = trans("userAuth.passwordCheckContainsNumberAndLetter");
  const SPACE_MESSAGE = trans("userAuth.passwordCheckSpace");

  test.each([
    ["a long password with a letter and a digit", "abcdefg1", true, ""],
    ["an empty password", "", false, `${LENGTH_MESSAGE},${LETTER_NUMBER_MESSAGE}`],
    ["seven characters", "abcdef1", false, LENGTH_MESSAGE],
    ["letters only", "abcdefghi", false, LETTER_NUMBER_MESSAGE],
    ["digits only", "123456789", false, LETTER_NUMBER_MESSAGE],
    ["a space inside", "abcd efg1", false, SPACE_MESSAGE],
    ["short, without a digit and with a space", "ab c", false, `${LENGTH_MESSAGE},${LETTER_NUMBER_MESSAGE},${SPACE_MESSAGE}`],
  ])("%s", (_name, value, valid, message) => {
    const [isValid, text] = checkPassWithMsg(value);
    console.log("[authUtils] checkPassWithMsg", JSON.stringify(value), "->", isValid, JSON.stringify(text));
    expect(isValid).toBe(valid);
    expect(text).toBe(message);
  });
});

describe("getLoginTitle", () => {
  test("a plain sign-in has the sign-in title, an invitation greets the invited user by name", () => {
    expect(getLoginTitle()).toBe(trans("userAuth.userLogin"));
    expect(getLoginTitle("Bob")).toBe(trans("userAuth.inviteWelcomeTitle", { username: "Bob" }));
  });
});

describe("the parameters kept in the session between the redirect and the way back", () => {
  beforeEach(cleanSessionStorage);

  test("the state is a hex string, the stored parameters carry the provider and the goal, and loading them consumes them", () => {
    const random = jest.spyOn(Math, "random").mockReturnValue(0.5);
    registerRestorer(() => random.mockRestore());
    const config = provider({ routeLink: true });

    const state = geneAuthStateAndSaveParam("login", config, "/after", "inv-1", ORG_ID_FOR_PARAMS);
    expect(state).toBe("7fffffff");
    expect(JSON.parse(sessionStorage.getItem(AUTH_PARAMS_KEY)!)).toEqual({
      state: "7fffffff",
      authGoal: "login",
      authType: "OAUTH2",
      afterLoginRedirect: "/after",
      sourceType: "GENERIC",
      invitationId: "inv-1",
      invitedOrganizationId: ORG_ID_FOR_PARAMS,
      routeLink: true,
      name: "Acme",
      authId: "cfg-acme",
    });

    expect(loadAuthParams()).toMatchObject({ state: "7fffffff", afterLoginRedirect: "/after" });
    expect(sessionStorage.getItem(AUTH_PARAMS_KEY)).toBeNull();
    expect(loadAuthParams()).toBeNull();
  });

  test("an empty destination is stored as null", () => {
    geneAuthStateAndSaveParam("register", provider(), "");
    expect(loadAuthParams()?.afterLoginRedirect).toBeNull();
  });

  test("the search parameters are saved, loaded back without being consumed, and cleared", () => {
    expect(loadAuthSearchParams()).toBeNull();
    saveAuthSearchParams({ redirectUrl: "%2Fapps", loginType: "GITHUB" });
    expect(sessionStorage.getItem(SEARCH_PARAMS_KEY)).toBe(JSON.stringify({ redirectUrl: "%2Fapps", loginType: "GITHUB" }));
    expect(loadAuthSearchParams()).toEqual({ redirectUrl: "%2Fapps", loginType: "GITHUB" });
    expect(loadAuthSearchParams()).toEqual({ redirectUrl: "%2Fapps", loginType: "GITHUB" });
    clearAuthSearchParams();
    expect(loadAuthSearchParams()).toBeNull();
  });
});

describe("getAuthUrl and getRedirectUrl", () => {
  const REDIRECT = "https%3A%2F%2Fapp.example%2Foauth";

  test("an OAuth address has every placeholder replaced, repeated ones included", () => {
    expect(getAuthUrl(provider(), REDIRECT, "st4te")).toBe(
      `https://idp.example/authorize?state=st4te&redirect_uri=${REDIRECT}&client_id=client-7&again=st4te`
    );
  });

  test("without a client id the client placeholder is left as it is", () => {
    expect(getAuthUrl(provider({ clientId: undefined }), REDIRECT, "s")).toContain("client_id=$CLIENT_ID");
  });

  test("a CAS address takes the service parameter instead of placeholders", () => {
    expect(getAuthUrl(provider({ authType: "CAS", url: "https://cas.example/login" }), REDIRECT, "s")).toBe(
      `https://cas.example/login?service=${REDIRECT}`
    );
  });

  test("the way back is the origin plus the OAuth path, or the CAS path for CAS, encoded", () => {
    stubLocation({ origin: ORIGIN });
    expect(getRedirectUrl("OAUTH2")).toBe(encodeURIComponent(`${ORIGIN}${OAUTH_REDIRECT}`));
    expect(getRedirectUrl("CAS")).toBe(encodeURIComponent(`${ORIGIN}${CAS_AUTH_REDIRECT}`));
    expect(getRedirectUrl("JWT")).toBe(encodeURIComponent(`${ORIGIN}${OAUTH_REDIRECT}`));
  });
});
