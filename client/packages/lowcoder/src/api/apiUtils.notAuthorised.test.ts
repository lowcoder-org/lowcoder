import { runSaga } from "redux-saga";
import { URL as NodeURL } from "url";
import UserApi from "api/userApi";
import { apiFailureResponseInterceptor, ENDED_SESSION_MEMORY_MS } from "api/apiUtils";
import { ERROR_CODES } from "constants/apiConstants";
import { defaultUser } from "constants/userConstants";
import { ORG_AUTH_LOGIN_URL, AUTH_LOGIN_URL } from "constants/routesURL";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { loadAuthSearchParams } from "pages/userAuth/authUtils";
import { logoutAction } from "redux/reduxActions/userActions";
import { logoutSaga } from "redux/sagas/userSagas";
import StoreRegistry from "redux/store/storeRegistry";
import { getLastWorkspaceId, LAST_WORKSPACE_STORAGE_KEY } from "util/localStorageUtil";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn(), destroy: jest.fn() },
}));

const ORIGIN = "http://localhost";
const FOLDER_PATH = "/folder/f1";
const FOLDER_URL = `${ORIGIN}${FOLDER_PATH}`;
const HEADER_ORG = "orgH";
const STORED_KEY_ORG = "orgLS";
const SIGNED_IN_ORG = "orgS";
const LAST_ORG = "orgLast";
const STATUS_OK = 200;
const ORG_HEADER_NAME = "x-org-id";
const STORED_ORG_KEY = "lowcoder_login_orgId";
const UNAUTHORISED = 401;

const signedInUser = (currentOrgId: string) => ({ ...defaultUser, isAnonymous: false, id: "u1", currentOrgId });

describe("a 401 answer", () => {
  const originalLocation = window.location;
  const originalUrl = window.URL;
  let dispatched: any[];
  let opened: string[];

  beforeEach(() => {
    dispatched = [];
    opened = [];
    localStorage.clear();
    sessionStorage.clear();
    Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    // the jest setup replaces window.URL by a stub that cannot be constructed; the saga reads the page address with it
    (window as any).URL = NodeURL;
    jest.useFakeTimers();
    delete (window as any).location;
    (window as any).location = {
      href: FOLDER_URL,
      origin: ORIGIN,
      host: "localhost",
      protocol: "http:",
      pathname: FOLDER_PATH,
      replace: (url: string) => opened.push(String(url)),
    };
  });

  afterEach(() => {
    // the page forgets the workspace of an ended session after a while: leave nothing for the next test
    jest.advanceTimersByTime(ENDED_SESSION_MEMORY_MS);
    jest.useRealTimers();
  });

  afterAll(() => {
    (window as any).location = originalLocation;
    (window as any).URL = originalUrl;
  });

  const serveStore = (user: ReturnType<typeof signedInUser> | typeof defaultUser) => {
    jest.spyOn(StoreRegistry, "getStore").mockReturnValue({
      dispatch: (action: any) => dispatched.push(action),
      getState: () => ({ ui: { users: { user } } }),
    } as any);
  };

  const notAuthorised = (headers: Record<string, string>) => ({
    isAxiosError: true,
    response: { status: UNAUTHORISED, headers, data: {} },
    config: { url: "/api/folders/elements", timer: 0 },
  });

  const workspaceDispatched = async (headers: Record<string, string>) => {
    const rejection = await apiFailureResponseInterceptor(notAuthorised(headers)).then(
      () => undefined,
      (reason: unknown) => reason
    );
    const organizationId = dispatched[0]?.payload?.organizationId;
    console.log(
      `[apiUtils] 401 headers ${JSON.stringify(headers)} dispatched ${JSON.stringify(dispatched)} rejected with ${JSON.stringify(rejection)}`
    );
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].type).toBe(ReduxActionTypes.LOGOUT_USER_INIT);
    expect(dispatched[0].payload.notAuthorised).toBe(true);
    expect(rejection).toMatchObject({ code: ERROR_CODES.REQUEST_NOT_AUTHORISED, show: false });
    return organizationId;
  };

  test("names the workspace of the header before the one of the signed-in page", async () => {
    serveStore(signedInUser(SIGNED_IN_ORG));
    expect(await workspaceDispatched({ [ORG_HEADER_NAME]: HEADER_ORG })).toBe(HEADER_ORG);
  });

  test("names the workspace of the stored key before the header, and removes the key", async () => {
    serveStore(signedInUser(SIGNED_IN_ORG));
    localStorage.setItem(STORED_ORG_KEY, STORED_KEY_ORG);
    expect(await workspaceDispatched({ [ORG_HEADER_NAME]: HEADER_ORG })).toBe(STORED_KEY_ORG);
    expect(localStorage.getItem(STORED_ORG_KEY)).toBeNull();
  });

  test("names the workspace of the signed-in page when neither header nor stored key has one", async () => {
    serveStore(signedInUser(SIGNED_IN_ORG));
    expect(await workspaceDispatched({})).toBe(SIGNED_IN_ORG);
  });

  test("names no workspace on an anonymous page", async () => {
    serveStore(defaultUser);
    expect(await workspaceDispatched({})).toBeUndefined();
  });

  test("names no workspace when the signed-in user has none", async () => {
    serveStore(signedInUser(""));
    expect(await workspaceDispatched({})).toBeUndefined();
  });

  test("names the same workspace for a second 401 that arrives after the sign-out has reset the signed-in user", async () => {
    // a page often has several requests in flight: the first 401 starts the sign-out, which resets the user in the store
    const state = { user: signedInUser(SIGNED_IN_ORG) };
    jest.spyOn(StoreRegistry, "getStore").mockReturnValue({
      dispatch: (action: any) => {
        dispatched.push(action);
        state.user = defaultUser;
      },
      getState: () => ({ ui: { users: { user: state.user } } }),
    } as any);

    await apiFailureResponseInterceptor(notAuthorised({})).catch(() => undefined);
    await apiFailureResponseInterceptor(notAuthorised({})).catch(() => undefined);

    console.log("[apiUtils] two 401s in a row dispatched", JSON.stringify(dispatched.map((action) => action.payload)));
    expect(dispatched.map((action) => action.payload.organizationId)).toEqual([SIGNED_IN_ORG, SIGNED_IN_ORG]);
  });

  test("forgets the workspace of the ended session after the page has had time to be replaced", async () => {
    const state = { user: signedInUser(SIGNED_IN_ORG) };
    jest.spyOn(StoreRegistry, "getStore").mockReturnValue({
      dispatch: (action: any) => {
        dispatched.push(action);
        state.user = defaultUser;
      },
      getState: () => ({ ui: { users: { user: state.user } } }),
    } as any);

    await apiFailureResponseInterceptor(notAuthorised({})).catch(() => undefined);
    jest.advanceTimersByTime(ENDED_SESSION_MEMORY_MS);
    await apiFailureResponseInterceptor(notAuthorised({})).catch(() => undefined);

    console.log("[apiUtils] a 401, the memory time, a second 401 dispatched", JSON.stringify(dispatched.map((action) => action.payload)));
    expect(dispatched.map((action) => action.payload.organizationId)).toEqual([SIGNED_IN_ORG, undefined]);
  });

  test("on a folder page leads to the sign-in page of the workspace, which keeps the folder to return to", async () => {
    serveStore(signedInUser(SIGNED_IN_ORG));
    await workspaceDispatched({});

    await runSaga({ dispatch: () => {}, getState: () => ({}) }, logoutSaga, dispatched[0]).toPromise();

    console.log("[apiUtils] the sign-in page opened:", JSON.stringify(opened), "saved destination:", JSON.stringify(loadAuthSearchParams()));
    expect(opened).toEqual([ORG_AUTH_LOGIN_URL.replace(":orgId", SIGNED_IN_ORG)]);
    expect(opened).not.toContain(AUTH_LOGIN_URL);
    expect(loadAuthSearchParams()?.redirectUrl).toBe(encodeURIComponent(FOLDER_URL));
  });

  /** The workspace the interceptor names on a freshly loaded page of this browser, which remembers `LAST_ORG` (#1189). */
  const workspaceWithRemembered = async (
    user: Parameters<typeof serveStore>[0],
    headers: Record<string, string> = {}
  ) => {
    serveStore(user);
    localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, LAST_ORG);
    const organizationId = await workspaceDispatched(headers);
    console.log(
      "[lastWorkspace] remembered", LAST_ORG, "user", JSON.stringify(user.currentOrgId), "headers", JSON.stringify(headers),
      "names", JSON.stringify(organizationId ?? null)
    );
    return organizationId;
  };

  test("a page loaded after the session ended names the last workspace", async () => {
    expect(await workspaceWithRemembered(defaultUser)).toBe(LAST_ORG);
  });

  test("the signed-in page's workspace wins over the last workspace", async () => {
    expect(await workspaceWithRemembered(signedInUser(SIGNED_IN_ORG))).toBe(SIGNED_IN_ORG);
  });

  test("the header wins over the last workspace", async () => {
    expect(await workspaceWithRemembered(defaultUser, { [ORG_HEADER_NAME]: HEADER_ORG })).toBe(HEADER_ORG);
  });

  const runLogout = async (action: any) => {
    await runSaga({ dispatch: () => {}, getState: () => ({}) }, logoutSaga, action).toPromise();
    console.log(
      "[lastWorkspace] sign-out", JSON.stringify(action.payload), "opened", JSON.stringify(opened),
      "remembers", JSON.stringify(getLastWorkspaceId() ?? null)
    );
  };

  test("after the 401 sign-out the workspace of the opened sign-in page is remembered", async () => {
    serveStore(signedInUser(SIGNED_IN_ORG));
    localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, LAST_ORG);
    await workspaceDispatched({});

    await runLogout(dispatched[0]);

    expect(opened).toEqual([ORG_AUTH_LOGIN_URL.replace(":orgId", SIGNED_IN_ORG)]);
    expect(getLastWorkspaceId()).toBe(SIGNED_IN_ORG);
  });

  test("a 401 sign-out that names no workspace remembers none", async () => {
    serveStore(defaultUser);
    await workspaceDispatched({});

    await runLogout(dispatched[0]);

    expect(opened).toEqual([AUTH_LOGIN_URL]);
    expect(getLastWorkspaceId()).toBeUndefined();
  });

  test.each([
    ["without a workspace", undefined, AUTH_LOGIN_URL],
    ["that opens a workspace's sign-in page", SIGNED_IN_ORG, ORG_AUTH_LOGIN_URL.replace(":orgId", SIGNED_IN_ORG)],
  ])("an explicit sign-out %s forgets the last workspace", async (_description, organizationId, page) => {
    const userLogout = jest
      .spyOn(UserApi, "userLogout")
      .mockResolvedValue({ status: STATUS_OK, data: { success: true } } as any);
    localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, LAST_ORG);

    await runLogout(logoutAction({ organizationId }));

    expect(userLogout).toHaveBeenCalledTimes(1);
    expect(opened).toEqual([page]);
    expect(getLastWorkspaceId()).toBeUndefined();
  });
});
