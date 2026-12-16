import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { SERVER_ERROR_CODES } from "constants/apiConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AUTH_LOGIN_URL } from "constants/routesURL";
import { defaultCurrentUser, defaultUser } from "constants/userConstants";
import {
  fetchApiKeysAction,
  fetchRawCurrentUserAction,
  fetchUserAction,
  logoutAction,
  markUserStatus,
  updateUserAction,
} from "redux/reduxActions/userActions";
import { getApiKeys, getCurrentUser, getRawCurrentUser, getUser, isFetchingUser, isFetchUserFinished, isProfileUpdating } from "redux/selectors/usersSelectors";
import { LAST_WORKSPACE_STORAGE_KEY } from "util/localStorageUtil";
import { axiosError, failure, rejection, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { restoreWebStorages, runWorker, settle, spyOnLog, stubLocation } from "redux/reduxTestHarness.test.helpers";
import userSagas, {
  fetchApiKeysSaga,
  getCurrentUserSaga,
  getRawCurrentUserSaga,
  getUserSaga,
  logoutSaga,
  updateUserSaga,
} from "./userSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn(), destroy: jest.fn() },
}));

const USER_ID = "u1";
const ORG_A = "orgA";
const ORG_B = "orgB";
const REFUSAL = "user refused";
const SERVER_REFUSES = 500;
const refused = { success: false, message: REFUSAL };
const ok = (data?: unknown) => ({ success: true, data });
const org = (id: string) => ({ id, name: `name-${id}`, createdBy: "x", commonSettings: {} });

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error"]);
  restoreWebStorages();
  localStorage.removeItem(LAST_WORKSPACE_STORAGE_KEY);
});

describe("getUserSaga", () => {
  const signedIn = {
    id: USER_ID,
    isAnonymous: false,
    currentOrgId: ORG_B,
    username: "ann",
    orgAndRoles: [
      { org: org(ORG_A), role: "admin" },
      { org: org(ORG_B), role: "member" },
    ],
  };

  test("a signed-in user gets its organizations as a list and its roles as a map by organization id", async () => {
    stubApi({ get: { "/users/me": ok(signedIn) } });

    const { state, dispatched } = await runWorker(getUserSaga);

    const user = getUser(state);
    expect(dispatched.map((action) => action.type)).toEqual([ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS]);
    expect(user.orgs.map((entry) => entry.id)).toEqual([ORG_A, ORG_B]);
    expect(user.orgRoleMap).toBeInstanceOf(Map);
    expect(user.orgRoleMap.get(ORG_A)).toBe("admin");
    expect(user.orgRoleMap.get(ORG_B)).toBe("member");
    expect((user as any).orgAndRoles).toBeUndefined();
    expect(user.username).toBe("ann");
    expect(isFetchUserFinished(state)).toBe(false); // the current user is still to come
    expect(state.ui.users.loadingStates.fetchUserFinished).toBe(true);
  });

  test("a user without organizations gets an empty list and an empty map", async () => {
    stubApi({ get: { "/users/me": ok({ ...signedIn, orgAndRoles: undefined }) } });

    const { state } = await runWorker(getUserSaga);

    expect(getUser(state).orgs).toEqual([]);
    expect(getUser(state).orgRoleMap.size).toBe(0);
  });

  test("a refused answer ends the user fetch through the error action and keeps the default user", async () => {
    stubApi({ get: { "/users/me": refused } });

    const { dispatched, state } = await runWorker(getUserSaga, undefined, { ui: { users: { loadingStates: { fetchingUser: true } } } });

    expect(dispatched).toEqual([{ type: "FETCH_USER_DETAILS_ERROR" }]);
    expect(state.ui.users.loadingStates.fetchingUser).toBe(false);
    expect(state.ui.users.loadingStates.fetchUserFinished).toBe(true);
    expect(getUser(state).isAnonymous).toBe(true);
  });

  test("a redirect answer replaces the location by the redirect host with the path and the query of the current page, and stores nothing", async () => {
    stubApi({
      get: { "/users/me": { success: true, code: SERVER_ERROR_CODES.REDIRECT, data: { redirectUri: "https://other.example/landing?x=1" } } },
    });
    const location = stubLocation("http://localhost/apps/home?tab=2");

    const { dispatched } = await runWorker(getUserSaga);

    expect(dispatched).toEqual([]);
    expect(location.replaced).toHaveLength(1);
    expect(String(location.replaced[0])).toBe("https://other.example/apps/home?tab=2");
  });
});

describe("getCurrentUserSaga and getRawCurrentUserSaga", () => {
  const current = { ...defaultCurrentUser, id: USER_ID, name: "Ann", uiLanguage: "en" };

  test("a refused current user ends the fetch through the error action and logs it", async () => {
    stubApi({ get: { "/users/currentUser": refused } });

    const { dispatched, state } = await runWorker(getCurrentUserSaga, undefined, {
      ui: { users: { loadingStates: { fetchCurrentUser: "fetching" } } },
    });

    expect(dispatched).toEqual([{ type: "FETCH_CURRENT_USER_ERROR" }]);
    expect(state.ui.users.loadingStates.fetchCurrentUser).toBe("finished");
    expect(log.error.mock.calls[0][0]).toBe("getCurrentUser error:");
  });

  test("the raw current user is stored apart from the current user", async () => {
    stubApi({ get: { "/users/rawCurrentUser": ok(current) } });

    const { state } = await runWorker(getRawCurrentUserSaga, fetchRawCurrentUserAction());

    expect(getRawCurrentUser(state)).toEqual(current);
    expect(getCurrentUser(state)).toEqual(defaultCurrentUser);
  });

  test("a refused raw current user shows the message of the error and logs it", async () => {
    stubApi({ get: { "/users/rawCurrentUser": refused } });

    const { dispatched } = await runWorker(getRawCurrentUserSaga);

    expect(dispatched).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("getRawCurrentUser error:");
  });

  test("a rejection that is not an Error is shown as it is", async () => {
    stubApi({ get: { "/users/rawCurrentUser": rejection("plain text") } });

    await runWorker(getRawCurrentUserSaga);

    expect(messageInstance.error).toHaveBeenCalledWith("plain text");
  });
});

describe("updateUserSaga", () => {
  const signedIn = { ...defaultUser, id: USER_ID, username: "old", avatarUrl: "old.png", isAnonymous: false };

  test("puts the profile and applies the new name and avatar to the user", async () => {
    const api = stubApi({ put: { "/users": ok() } });

    const { state } = await runWorker(updateUserSaga, updateUserAction({ name: "new", avatarUrl: "new.png" }), {
      ui: { users: { user: signedIn, loadingStates: { profileUpdating: true } } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "put", url: "/users", body: { name: "new", avatarUrl: "new.png" } });
    expect(getUser(state)).toMatchObject({ username: "new", avatarUrl: "new.png" });
    expect(isProfileUpdating(state)).toBe(false);
  });

  test("a refused update ends the updating state, keeps the profile and logs it", async () => {
    stubApi({ put: { "/users": refused } });

    const { dispatched, state } = await runWorker(updateUserSaga, updateUserAction({ name: "new" }), {
      ui: { users: { user: signedIn, loadingStates: { profileUpdating: true } } },
    });

    expect(dispatched).toEqual([{ type: "UPDATE_USER_PROFILE_ERROR" }]);
    expect(isProfileUpdating(state)).toBe(false);
    expect(getUser(state).username).toBe("old");
    expect(log.error.mock.calls[0][0]).toBe("update user error:");
  });
});

describe("logoutSaga", () => {
  test("a refused sign-out request is logged and neither clears the session nor leaves the page", async () => {
    stubApi({ post: { "/auth/logout": refused } });
    const location = stubLocation();
    localStorage.setItem("session-key", "kept");

    const { dispatched } = await runWorker(logoutSaga, logoutAction({}));

    expect(dispatched).toEqual([]);
    expect(location.replaced).toEqual([]);
    expect(localStorage.getItem("session-key")).toBe("kept");
    expect((log.error.mock.calls[0][0] as Error).message).toBe(REFUSAL);
  });

  test("an ended session without a named workspace goes to the general sign-in page and remembers no workspace", async () => {
    const api = stubApi({});
    const location = stubLocation("http://localhost/apps/home");
    localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, ORG_A);

    const { dispatched } = await runWorker(logoutSaga, logoutAction({ notAuthorised: true }));

    expect(api.calls()).toEqual([]);
    expect(dispatched.map((action) => action.type)).toEqual([ReduxActionTypes.LOGOUT_USER_SUCCESS]);
    expect(location.replaced).toEqual([AUTH_LOGIN_URL]);
    expect(localStorage.getItem(LAST_WORKSPACE_STORAGE_KEY)).toBeNull();
  });
});

describe("fetchApiKeysSaga", () => {
  test("stores the keys", async () => {
    const keys = [{ id: "k1", name: "key", token: "t" }];
    const api = stubApi({ get: { "/auth/api-keys": ok(keys) } });

    const { state } = await runWorker(fetchApiKeysSaga, fetchApiKeysAction());

    expect(api.calls()).toHaveLength(1);
    expect(getApiKeys(state)).toEqual(keys);
  });

  test("a refused answer logs the error and keeps the keys", async () => {
    stubApi({ get: { "/auth/api-keys": refused } });

    const { state } = await runWorker(fetchApiKeysSaga, fetchApiKeysAction(), {
      ui: { users: { apiKeys: [{ id: "kept" } as any] } },
    });

    expect(getApiKeys(state)).toEqual([{ id: "kept" }]);
    expect((log.error.mock.calls[0][0] as Error).message).toBe(REFUSAL);
  });
});

describe("the watchers of userSagas", () => {
  test("FETCH_USER_INIT loads the user and the current user, and the fetching flags end", async () => {
    const api = stubApi({
      get: {
        "/users/me": ok({ id: USER_ID, isAnonymous: false, currentOrgId: ORG_A, orgAndRoles: [{ org: org(ORG_A), role: "admin" }] }),
        "/users/currentUser": ok({ ...defaultCurrentUser, id: USER_ID, uiLanguage: "en" }),
      },
    });
    const { store } = createTestStore({ sagas: [userSagas] });

    store.dispatch(fetchUserAction());
    expect(isFetchingUser(store.getState())).toBe(true);
    await settle();

    expect(api.calls().map((call) => call.url).sort()).toEqual(["/users/currentUser", "/users/me"]);
    expect(isFetchingUser(store.getState())).toBe(false);
    expect(isFetchUserFinished(store.getState())).toBe(true);
    expect(getUser(store.getState()).id).toBe(USER_ID);
    expect(getCurrentUser(store.getState()).id).toBe(USER_ID);
  });

  test("a failed user request does not stop the current user from loading", async () => {
    stubApi({
      get: {
        "/users/me": failure(axiosError(SERVER_REFUSES, refused)),
        "/users/currentUser": ok({ ...defaultCurrentUser, id: USER_ID, uiLanguage: "en" }),
      },
    });
    const { store } = createTestStore({ sagas: [userSagas] });

    store.dispatch(fetchUserAction());
    await settle();

    expect(store.getState().ui.users.loadingStates.fetchUserFinished).toBe(true);
    expect(getCurrentUser(store.getState()).id).toBe(USER_ID);
  });

  test("a profile update, the api keys and the raw current user are wired to their sagas", async () => {
    stubApi({
      put: { "/users": ok() },
      get: { "/auth/api-keys": ok([{ id: "k1" }]), "/users/rawCurrentUser": ok({ ...defaultCurrentUser, id: USER_ID }) },
    });
    const { store } = createTestStore({ sagas: [userSagas] });

    store.dispatch(updateUserAction({ name: "renamed" }));
    store.dispatch(fetchApiKeysAction());
    store.dispatch(fetchRawCurrentUserAction());
    await settle();

    expect(getUser(store.getState()).username).toBe("renamed");
    expect(getApiKeys(store.getState())).toEqual([{ id: "k1" }]);
    expect(getRawCurrentUser(store.getState()).id).toBe(USER_ID);
  });

  test("the sign-out action goes to the logout saga", async () => {
    const api = stubApi({ post: { "/auth/logout": ok() } });
    const location = stubLocation();
    const { store } = createTestStore({ sagas: [userSagas] });

    store.dispatch(logoutAction({}));
    await settle();

    expect(api.calls()).toHaveLength(1);
    expect(location.replaced).toEqual([AUTH_LOGIN_URL]);
  });
});

describe("marking a user status", () => {
  const DEBOUNCE_MS = 500;

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test("the status changes at once, and the request is sent after the debounce of 500 ms", async () => {
    const api = stubApi({ put: { "/users/mark-status": ok() } });
    const { store } = createTestStore({ sagas: [userSagas] });

    store.dispatch(markUserStatus("newUserGuidance", false));
    expect(getUser(store.getState()).userStatus.newUserGuidance).toBe(false);
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS - 1);
    expect(api.calls()).toHaveLength(0);
    await jest.advanceTimersByTimeAsync(1);

    expect(api.calls()).toHaveLength(1);
    expect(api.calls()[0].body).toEqual({ type: "newUserGuidance", value: false });
  });

  test("a second mark within the debounce replaces the first request", async () => {
    const api = stubApi({ put: { "/users/mark-status": ok() } });
    const { store } = createTestStore({ sagas: [userSagas] });

    store.dispatch(markUserStatus("newUserGuidance", false));
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS - 100);
    store.dispatch(markUserStatus("olderUserNonDevPopup", false));
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(api.calls()).toHaveLength(1);
    expect(api.calls()[0].body).toEqual({ type: "olderUserNonDevPopup", value: false });
  });

  test("a refused mark is logged", async () => {
    stubApi({ put: { "/users/mark-status": refused } });
    const { store } = createTestStore({ sagas: [userSagas] });

    store.dispatch(markUserStatus("newUserGuidance", false));
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect((log.error.mock.calls[0][0] as Error).message).toBe(REFUSAL);
  });
});
