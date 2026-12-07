import { runSaga } from "redux-saga";
import log from "loglevel";
import UserApi from "api/userApi";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultCurrentUser, defaultUser } from "constants/userConstants";
import { initTranslator } from "i18n";
import { reloadPage, UI_LANGUAGE_KEY } from "util/uiLanguageStorage";
import { getCurrentUserSaga, getUserSaga } from "./userSagas";

/** Which language the page uses: the kept one for an anonymous visitor, the account's for a signed-in user (#887). */

/** What the translator started with when the page loaded. */
let mockStartUiLanguage: string | undefined;

jest.mock("i18n", () => {
  const actual = jest.requireActual("i18n");
  return Object.defineProperties({ ...actual, initTranslator: jest.fn() }, {
    startUiLanguage: { enumerable: true, get: () => mockStartUiLanguage },
  });
});

jest.mock("util/uiLanguageStorage", () => ({
  ...jest.requireActual("util/uiLanguageStorage"),
  reloadPage: jest.fn(),
}));

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn(), destroy: jest.fn() },
}));

const STATUS_OK = 200;
const USER_ID = "u1";

const answer = (data: unknown) => ({ status: STATUS_OK, data: { success: true, data } }) as any;
const currentUser = (id: string, uiLanguage: string) => ({ ...defaultCurrentUser, id, uiLanguage });

async function run(saga: () => Generator<any, any, any>) {
  const dispatched: any[] = [];
  await runSaga({ dispatch: (action: any) => dispatched.push(action), getState: () => ({}) }, saga).toPromise();
  console.log(
    "[userSagas.uiLanguage] start", mockStartUiLanguage, "stored", localStorage.getItem(UI_LANGUAGE_KEY),
    "dispatched", dispatched.map((action) => [action.type, action.payload?.uiLanguage])
  );
  return dispatched;
}

beforeEach(() => {
  mockStartUiLanguage = undefined;
  localStorage.clear();
});

describe("getUserSaga for an anonymous visitor", () => {
  beforeEach(() => {
    jest.spyOn(UserApi, "getUser").mockResolvedValue(answer({ ...defaultUser, orgRoleMap: undefined }));
  });

  test.each([
    ["zh", "zh"],
    [undefined, "en"],
    ["xx", "en"],
  ])("with %s stored gives the user the language %s", async (stored, expected) => {
    if (stored) {
      localStorage.setItem(UI_LANGUAGE_KEY, stored);
    }

    const dispatched = await run(getUserSaga);

    expect(dispatched).toEqual([
      { type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: { ...defaultUser, uiLanguage: expected } },
    ]);
  });
});

describe("getCurrentUserSaga", () => {
  const serveCurrentUser = (id: string, uiLanguage: string) =>
    jest.spyOn(UserApi, "getCurrentUser").mockResolvedValue(answer(currentUser(id, uiLanguage)));

  const successOf = (id: string, uiLanguage: string) => ({
    type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS,
    payload: currentUser(id, uiLanguage),
  });

  test.each([
    ["zh", "zh"],
    [undefined, "en"],
  ])("gives an anonymous visitor with %s stored the language %s", async (stored, expected) => {
    serveCurrentUser("", "en");
    if (stored) {
      localStorage.setItem(UI_LANGUAGE_KEY, stored);
    }

    const dispatched = await run(getCurrentUserSaga);

    expect(dispatched).toEqual([successOf("", expected)]);
    expect(initTranslator).toHaveBeenCalledWith(expected);
  });

  test("keeps the account's language of a signed-in user over the stored one", async () => {
    serveCurrentUser(USER_ID, "de");
    localStorage.setItem(UI_LANGUAGE_KEY, "zh");

    const dispatched = await run(getCurrentUserSaga);

    expect(dispatched).toEqual([successOf(USER_ID, "de")]);
    expect(initTranslator).toHaveBeenCalledWith("de");
    expect(reloadPage).not.toHaveBeenCalled();
  });

  test("reloads once, in the account's language, a page that started in another one", async () => {
    mockStartUiLanguage = "zh";
    localStorage.setItem(UI_LANGUAGE_KEY, "zh");
    serveCurrentUser(USER_ID, "en");

    const dispatched = await run(getCurrentUserSaga);

    expect(localStorage.getItem(UI_LANGUAGE_KEY)).toBe("en");
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(dispatched).toEqual([]);
  });

  test.each([
    ["started in the account's language", "en", USER_ID, "en"],
    ["started with no stored language", undefined, USER_ID, "en"],
    ["belongs to an account with an unsupported language", "zh", USER_ID, "fr"],
    ["is anonymous", "zh", "", "en"],
  ])("does not reload a page that %s", async (_description, start, id, uiLanguage) => {
    mockStartUiLanguage = start;
    serveCurrentUser(id, uiLanguage);

    const dispatched = await run(getCurrentUserSaga);

    expect(reloadPage).not.toHaveBeenCalled();
    expect(dispatched.map((action) => action.type)).toEqual([ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS]);
  });

  test("does not reload when the account's language cannot be stored", async () => {
    mockStartUiLanguage = "zh";
    serveCurrentUser(USER_ID, "en");
    jest.spyOn(log, "warn").mockImplementation(() => undefined);
    const refusing = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    const dispatched = await run(getCurrentUserSaga);
    refusing.mockRestore();

    expect(reloadPage).not.toHaveBeenCalled();
    expect(dispatched).toEqual([successOf(USER_ID, "en")]);
  });
});
