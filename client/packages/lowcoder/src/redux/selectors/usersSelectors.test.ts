import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultCurrentUser, defaultUser } from "constants/userConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import {
  getApiKeys,
  getCurrentUser,
  getRawCurrentUser,
  getUser,
  isFetchingUser,
  isFetchUserFinished,
  isProfileSettingModalVisible,
  isProfileUpdating,
} from "./usersSelectors";

test("on the initial state the visitor is anonymous, nothing is fetching or finished, and there are no keys", () => {
  const state = initialAppState();

  expect(getUser(state)).toEqual(defaultUser);
  expect(getCurrentUser(state)).toEqual(defaultCurrentUser);
  expect(getRawCurrentUser(state)).toEqual(defaultCurrentUser);
  expect([isFetchingUser(state), isFetchUserFinished(state), isProfileUpdating(state), isProfileSettingModalVisible(state)]).toEqual([false, false, false, false]);
  expect(getApiKeys(state)).toEqual([]);
});

describe("isFetchingUser and isFetchUserFinished", () => {
  const fetching = () => reduceAll([{ type: ReduxActionTypes.FETCH_USER_INIT }]);

  test("the user is being fetched while either request runs", () => {
    const userDone = reduceAll([{ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: { ...defaultUser, id: "u" } }], fetching());
    const currentDone = reduceAll([{ type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS, payload: defaultCurrentUser }], fetching());
    const bothDone = reduceAll([{ type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS, payload: defaultCurrentUser }], userDone);

    expect(isFetchingUser(fetching())).toBe(true);
    expect(isFetchingUser(userDone)).toBe(true);
    expect(isFetchingUser(currentDone)).toBe(true);
    expect(isFetchingUser(bothDone)).toBe(false);
  });

  test("the fetch is finished only when both requests are finished, an error counts as finished", () => {
    const userDone = reduceAll([{ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: { ...defaultUser, id: "u" } }], fetching());
    const currentDone = reduceAll([{ type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS, payload: defaultCurrentUser }], fetching());
    const bothDone = reduceAll([{ type: ReduxActionTypes.FETCH_CURRENT_USER_SUCCESS, payload: defaultCurrentUser }], userDone);
    const bothFailed = reduceAll([{ type: ReduxActionErrorTypes.FETCH_USER_DETAILS_ERROR }, { type: ReduxActionErrorTypes.FETCH_CURRENT_USER_ERROR }], fetching());

    expect(isFetchUserFinished(userDone)).toBe(false);
    expect(isFetchUserFinished(currentDone)).toBe(false);
    expect(isFetchUserFinished(bothDone)).toBe(true);
    expect(isFetchUserFinished(bothFailed)).toBe(true);
  });
});

test("the profile flags and the keys follow their actions", () => {
  const state = reduceAll([
    { type: ReduxActionTypes.UPDATE_USER_PROFILE },
    { type: ReduxActionTypes.SET_USER_PROFILE_SETTING_MODAL_VISIBLE, payload: { visible: true } },
    { type: ReduxActionTypes.FETCH_API_KEYS_SUCCESS, payload: [{ id: "k1" }] },
    { type: ReduxActionTypes.FETCH_RAW_CURRENT_USER_SUCCESS, payload: { ...defaultCurrentUser, id: "raw" } },
  ]);

  expect(isProfileUpdating(state)).toBe(true);
  expect(isProfileSettingModalVisible(state)).toBe(true);
  expect(getApiKeys(state)).toEqual([{ id: "k1" }]);
  expect(getRawCurrentUser(state).id).toBe("raw");
  expect(getCurrentUser(state)).toEqual(defaultCurrentUser);
});
