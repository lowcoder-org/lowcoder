import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { initialAppState } from "test/pageHarness.test.helpers";
import { reduceAll } from "redux/reduxTestHarness.test.helpers";
import {
  getCurrentOrg,
  getFetchOrgGroupsFinished,
  getOrgApiUsage,
  getOrgCreateStatus,
  getOrgGroups,
  getOrgLastMonthApiUsage,
  getOrgUsers,
  getOrgUserStats,
} from "./orgSelectors";

test("on the initial state the lists are empty, the counters zero and no organization is known", () => {
  const state = initialAppState();

  expect(getOrgUsers(state)).toEqual([]);
  expect(getOrgGroups(state)).toEqual([]);
  expect(getOrgUserStats(state)).toEqual({});
  expect(getFetchOrgGroupsFinished(state)).toBe(false);
  expect(getOrgCreateStatus(state)).toBe("init");
  expect(getOrgApiUsage(state)).toBe(0);
  expect(getOrgLastMonthApiUsage(state)).toBe(0);
  expect(getCurrentOrg(state)).toBeUndefined();
});

test("the lists, the stats and the counters are read from what the reducers stored", () => {
  const state = reduceAll([
    { type: ReduxActionTypes.FETCH_ORG_ALL_USERS_SUCCESS, payload: { members: [{ userId: "u1" }], visitorRole: "admin" } },
    { type: ReduxActionTypes.FETCH_ORG_GROUPS_SUCCESS, payload: { orgGroups: [{ groupId: "g1", groupName: "g" }], orgUserStats: { totalAdmins: 2 } } },
    { type: ReduxActionTypes.FETCH_ORG_API_USAGE_SUCCESS, payload: { apiUsage: 8 } },
    { type: ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE_SUCCESS, payload: { lastMonthApiUsage: 3 } },
    { type: ReduxActionTypes.CREATE_ORG },
  ]);

  expect(getOrgUsers(state)).toEqual([{ userId: "u1" }]);
  expect(getOrgGroups(state)).toEqual([{ groupId: "g1", groupName: "g" }]);
  expect(getOrgUserStats(state)).toEqual({ totalAdmins: 2 });
  expect(getFetchOrgGroupsFinished(state)).toBe(true);
  expect([getOrgApiUsage(state), getOrgLastMonthApiUsage(state)]).toEqual([8, 3]);
  expect(getOrgCreateStatus(state)).toBe("requesting");
});

test("the group fetch is finished after an error too", () => {
  expect(getFetchOrgGroupsFinished(reduceAll([{ type: ReduxActionErrorTypes.FETCH_ORG_GROUPS_ERROR }]))).toBe(true);
});

test("the current organization is the id and the name of the home organization, and nothing more", () => {
  const state = reduceAll([
    { type: ReduxActionTypes.FETCH_HOME_DATA_SUCCESS, payload: { organization: { id: "o1", name: "Home", createdBy: "me", commonSettings: { secret: 1 } } } },
  ]);

  expect(getCurrentOrg(state)).toEqual({ id: "o1", name: "Home" });
});
