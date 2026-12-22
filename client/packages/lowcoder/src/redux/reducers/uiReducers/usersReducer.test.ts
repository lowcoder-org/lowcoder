import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultCurrentUser, defaultUser, User } from "constants/userConstants";
import usersReducer, { UsersReduxState } from "./usersReducer";

const initial = () => usersReducer(undefined, { type: "@@init" } as any) as UsersReduxState;
const reduce = (state: UsersReduxState, type: string, payload?: unknown) => usersReducer(state, { type, payload } as any) as UsersReduxState;
const org = (id: string, name = `name-${id}`, logoUrl?: string) => ({ id, name, logoUrl, createdBy: "x", commonSettings: {} }) as any;
const signedIn = (overrides: Partial<User> = {}): User => ({ ...defaultUser, id: "u1", isAnonymous: false, username: "ann", avatarUrl: "a.png", ...overrides }) as User;
const withUser = (user: User): UsersReduxState => ({ ...initial(), user });

test("starts as an anonymous visitor with nothing loading, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state.user).toBe(defaultUser);
  expect(state.currentUser).toBe(defaultCurrentUser);
  expect(state.loadingStates).toEqual({ fetchingUser: false, profileUpdating: false, fetchUserFinished: false, fetchCurrentUser: "init" });
  expect(state.apiKeys).toEqual([]);
  expect(reduce(state, ReduxActionTypes.FETCH_ORG_GROUPS)).toBe(state);
});

describe("loading the user", () => {
  test("a fetch marks both the user and the current user as being fetched", () => {
    const next = reduce(initial(), ReduxActionTypes.FETCH_USER_INIT);

    expect(next.loadingStates).toMatchObject({ fetchingUser: true, fetchCurrentUser: "fetching" });
  });

  test("the details success stores the user and finishes; the error finishes and keeps the user", () => {
    const fetching = reduce(initial(), ReduxActionTypes.FETCH_USER_INIT);

    const done = reduce(fetching, ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, signedIn());
    const failed = reduce(fetching, ReduxActionErrorTypes.FETCH_USER_DETAILS_ERROR);

    expect(done.user.id).toBe("u1");
    expect(done.loadingStates).toMatchObject({ fetchingUser: false, fetchUserFinished: true });
    expect(failed.user).toBe(defaultUser);
    expect(failed.loadingStates).toMatchObject({ fetchingUser: false, fetchUserFinished: true });
  });

  test("the current user success stores it and finishes; its error only finishes", () => {
    const fetching = reduce(initial(), ReduxActionTypes.FETCH_USER_INIT);

    const done = reduce(fetching, ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS, { ...defaultCurrentUser, id: "u1" });
    const failed = reduce(fetching, ReduxActionErrorTypes.FETCH_CURRENT_USER_ERROR);

    expect(done.currentUser.id).toBe("u1");
    expect(done.loadingStates.fetchCurrentUser).toBe("finished");
    expect(failed.currentUser).toBe(defaultCurrentUser);
    expect(failed.loadingStates.fetchCurrentUser).toBe("finished");
  });

  test("the raw current user is stored apart; its fetch action changes nothing visible", () => {
    const requested = reduce(initial(), ReduxActionTypes.FETCH_RAW_CURRENT_USER);
    expect(requested).toEqual(initial());

    const done = reduce(requested, ReduxActionTypes.FETCH_RAW_CURRENT_USER_SUCCESS, { ...defaultCurrentUser, id: "raw" });
    expect(done.rawCurrentUser.id).toBe("raw");
    expect(done.currentUser).toBe(defaultCurrentUser);
  });

  test("the api keys are stored as they come", () => {
    expect(reduce(initial(), ReduxActionTypes.FETCH_API_KEYS_SUCCESS, [{ id: "k1" }]).apiKeys).toEqual([{ id: "k1" }]);
  });

  test("the profile modal visibility follows the action", () => {
    const shown = reduce(initial(), ReduxActionTypes.SET_USER_PROFILE_SETTING_MODAL_VISIBLE, { visible: true });

    expect(shown.profileSettingModalVisible).toBe(true);
    expect(reduce(shown, ReduxActionTypes.SET_USER_PROFILE_SETTING_MODAL_VISIBLE, { visible: false }).profileSettingModalVisible).toBe(false);
  });
});

describe("signing out", () => {
  test("keeps the language of the user, drops the rest of it and resets the raw current user", () => {
    const state = { ...withUser(signedIn({ uiLanguage: "zh" })), rawCurrentUser: { ...defaultCurrentUser, id: "raw" } };

    const next = reduce(state, ReduxActionTypes.LOGOUT_USER_SUCCESS);

    expect(next.user).toEqual({ ...defaultUser, uiLanguage: "zh" });
    expect(next.rawCurrentUser).toBe(defaultCurrentUser);
  });

  // COV-DEF-132: the sign-out resets a field "newCurrentUser" that no code reads, and keeps the current user (plans/coverage-defects.md)
  describe("COV-DEF-132 the current user after a sign-out", () => {
    const state = { ...withUser(signedIn()), currentUser: { ...defaultCurrentUser, id: "u1", name: "Ann", email: "ann@example.com" } };
    const next = reduce(state, ReduxActionTypes.LOGOUT_USER_SUCCESS);

    test("the fixture holds a signed-in current user, and the sign-out resets the user", () => {
      expect(state.currentUser.email).toBe("ann@example.com");
      expect(next.user.isAnonymous).toBe(true);
    });

    it.failing("is the default one (usersReducer.ts:34)", () => {
      expect(next.currentUser).toEqual(defaultCurrentUser);
    });
  });
});

describe("organizations of the user", () => {
  const state = () => withUser(signedIn({ orgs: [org("o1", "One", "one.png"), org("o2", "Two")] }));

  test("a deleted organization leaves the list", () => {
    expect(reduce(state(), ReduxActionTypes.DELETE_ORG_SUCCESS, { orgId: "o1" }).user.orgs.map((o) => o.id)).toEqual(["o2"]);
  });

  test("an update changes the name and the logo of that organization only", () => {
    const next = reduce(state(), ReduxActionTypes.UPDATE_ORG_SUCCESS, { id: "o1", orgName: "Renamed", logoUrl: "new.png" });

    expect(next.user.orgs.map((o) => [o.name, o.logoUrl])).toEqual([["Renamed", "new.png"], ["Two", undefined]]);
  });

  test("an update with an empty name or logo keeps the old ones", () => {
    const next = reduce(state(), ReduxActionTypes.UPDATE_ORG_SUCCESS, { id: "o1", orgName: "", logoUrl: "" });

    expect(next.user.orgs[0]).toMatchObject({ name: "One", logoUrl: "one.png" });
  });
});

describe("the profile", () => {
  test("an update marks the flag, its error clears it", () => {
    const updating = reduce(initial(), ReduxActionTypes.UPDATE_USER_PROFILE);
    expect(updating.loadingStates.profileUpdating).toBe(true);
    expect(reduce(updating, ReduxActionErrorTypes.UPDATE_USER_PROFILE_ERROR).loadingStates.profileUpdating).toBe(false);
  });

  test("a success applies the name as username and the avatar, and clears the flag", () => {
    const updating = reduce(withUser(signedIn()), ReduxActionTypes.UPDATE_USER_PROFILE);

    const next = reduce(updating, ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS, { name: "bob", avatarUrl: "b.png" });

    expect(next.user).toMatchObject({ username: "bob", avatarUrl: "b.png" });
    expect(next.loadingStates.profileUpdating).toBe(false);
  });

  test("a success without a name or an avatar keeps the old ones", () => {
    const next = reduce(withUser(signedIn()), ReduxActionTypes.UPDATE_USER_PROFILE_SUCCESS, { uiLanguage: "de" });

    expect(next.user).toMatchObject({ username: "ann", avatarUrl: "a.png" });
  });

  test("marking a status sets that status only", () => {
    const next = reduce(initial(), ReduxActionTypes.MARK_USER_STATUS, { type: "newUserGuidance", value: false });

    expect(next.user.userStatus).toEqual({ newUserGuidance: false, olderUserNonDevPopup: true });
  });
});
