import { runSaga } from "redux-saga";
import { URL as NodeURL } from "url";
import UserApi from "api/userApi";
import { AUTH_LOGIN_URL, ORG_AUTH_LOGIN_URL } from "constants/routesURL";
import { logoutAction } from "redux/reduxActions/userActions";
import { logoutSaga } from "./userSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn(), destroy: jest.fn() },
}));

/** What a sign-out keeps of the browser storage, and what it removes (#887). */
const ORIGIN = "http://localhost";
const PAGE_URL = `${ORIGIN}/apps`;
const ORG_ID = "orgA";
const STATUS_OK = 200;

const LAYOUT_KEY = "lowcoder_home_layout";
const SORT_KEY = "lowcoder_home_list_sort";
const UNRELATED_KEY = "unrelated_session_key";
const LAYOUT_VALUE = "list";
const SORT_VALUE = '{"column":"name","order":"ascend"}';
const UNRELATED_VALUE = "session";

describe("logoutSaga and the stored preferences", () => {
  const originalLocation = window.location;
  const originalUrl = window.URL;
  let opened: string[];

  beforeEach(() => {
    opened = [];
    localStorage.clear();
    sessionStorage.clear();
    // the jest setup replaces window.URL by a stub that cannot be constructed; the saga reads the page address with it
    (window as any).URL = NodeURL;
    delete (window as any).location;
    (window as any).location = {
      href: PAGE_URL,
      origin: ORIGIN,
      host: "localhost",
      protocol: "http:",
      pathname: "/apps",
      replace: (url: string) => opened.push(String(url)),
    };
    localStorage.setItem(LAYOUT_KEY, LAYOUT_VALUE);
    localStorage.setItem(SORT_KEY, SORT_VALUE);
    localStorage.setItem(UNRELATED_KEY, UNRELATED_VALUE);
  });

  afterAll(() => {
    (window as any).location = originalLocation;
    (window as any).URL = originalUrl;
  });

  const signOut = async (payload: Parameters<typeof logoutAction>[0]) => {
    console.log("[userSagas.logoutPreferences] before", payload, Object.keys(localStorage));
    await runSaga({ dispatch: () => {}, getState: () => ({}) }, logoutSaga, logoutAction(payload) as any).toPromise();
    console.log("[userSagas.logoutPreferences] after", Object.keys(localStorage), "opened", opened);
  };

  const expectPreferencesKeptAndSessionGone = () => {
    expect(localStorage.getItem(LAYOUT_KEY)).toBe(LAYOUT_VALUE);
    expect(localStorage.getItem(SORT_KEY)).toBe(SORT_VALUE);
    expect(localStorage.getItem(UNRELATED_KEY)).toBeNull();
  };

  test("a sign-out after a 401 keeps the view and the sort", async () => {
    await signOut({ notAuthorised: true, organizationId: ORG_ID });

    expectPreferencesKeptAndSessionGone();
    expect(opened).toEqual([ORG_AUTH_LOGIN_URL.replace(":orgId", ORG_ID)]);
  });

  test("an explicit sign-out keeps the view and the sort", async () => {
    const userLogout = jest
      .spyOn(UserApi, "userLogout")
      .mockResolvedValue({ status: STATUS_OK, data: { success: true } } as any);

    await signOut({});

    expect(userLogout).toHaveBeenCalledTimes(1);
    expectPreferencesKeptAndSessionGone();
    expect(opened).toEqual([AUTH_LOGIN_URL]);
  });

  test("a refused explicit sign-out clears nothing", async () => {
    jest.spyOn(UserApi, "userLogout").mockResolvedValue({ status: STATUS_OK, data: { success: false } } as any);

    await signOut({});

    expect(localStorage.getItem(LAYOUT_KEY)).toBe(LAYOUT_VALUE);
    expect(localStorage.getItem(SORT_KEY)).toBe(SORT_VALUE);
    expect(localStorage.getItem(UNRELATED_KEY)).toBe(UNRELATED_VALUE);
    expect(opened).toEqual([]);
  });
});
