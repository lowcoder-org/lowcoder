import { OrgGroup } from "constants/orgConstants";
import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { defaultUser } from "constants/userConstants";
import orgReducer, { OrgReduxState } from "./orgReducer";

const initial = () => orgReducer(undefined, { type: "@@init" } as any) as OrgReduxState;
const reduce = (state: OrgReduxState, type: string, payload?: unknown) => orgReducer(state, { type, payload } as any) as OrgReduxState;
const group = (groupId: string): OrgGroup => ({ groupId, groupName: groupId });
const member = (userId: string) => ({ userId, groupId: "g1", orgId: "o1", userName: userId, role: "member", joinTime: 1 }) as any;
const userWithRole = (role: string) => ({ ...defaultUser, id: "me", currentOrgId: "o1", orgRoleMap: new Map([["o1", role]]) });

test("starts empty with the lists marked as fetching, and an unknown action returns the same state", () => {
  const state = initial();

  expect(state).toMatchObject({
    orgUsers: [],
    orgGroups: [],
    groupUsers: [],
    orgUsersFetching: true,
    groupUsersFetching: true,
    fetchOrgGroupsFinished: false,
    orgCreateStatus: "init",
    apiUsage: 0,
    lastMonthApiUsage: 0,
    orgUserStats: {},
  });
  expect(reduce(state, ReduxActionTypes.FETCH_USER_INIT)).toBe(state);
});

describe("groups and member lists", () => {
  test("the groups success stores the groups and the counters and finishes; the error only finishes", () => {
    const done = reduce(initial(), ReduxActionTypes.FETCH_ORG_GROUPS_SUCCESS, { orgGroups: [group("g1")], orgUserStats: { totalAdmins: 2 } });
    const failed = reduce(initial(), ReduxActionErrorTypes.FETCH_ORG_GROUPS_ERROR);

    expect(done).toMatchObject({ orgGroups: [group("g1")], orgUserStats: { totalAdmins: 2 }, fetchOrgGroupsFinished: true });
    expect(failed).toMatchObject({ orgGroups: [], fetchOrgGroupsFinished: true });
  });

  test("the organization users: a fetch marks them as fetching, the success stores them and finishes", () => {
    const fetching = reduce({ ...initial(), orgUsersFetching: false }, ReduxActionTypes.FETCH_ORG_ALL_USERS);
    expect(fetching.orgUsersFetching).toBe(true);

    const done = reduce(fetching, ReduxActionTypes.FETCH_ORG_ALL_USERS_SUCCESS, { members: [member("u1")], visitorRole: "admin" });
    expect(done.orgUsers.map((user) => user.userId)).toEqual(["u1"]);
    expect(done.orgUsersFetching).toBe(false);
  });

  test("the group users: a fetch marks them as fetching, the success stores them with the role of the visitor", () => {
    const fetching = reduce({ ...initial(), groupUsersFetching: false }, ReduxActionTypes.FETCH_GROUP_USERS);
    expect(fetching.groupUsersFetching).toBe(true);

    const done = reduce(fetching, ReduxActionTypes.FETCH_GROUP_USERS_SUCCESS, { members: [member("u1")], visitorRole: "admin" });
    expect(done).toMatchObject({ groupUsersFetching: false, currentUserGroupRole: "admin" });
    expect(done.groupUsers).toHaveLength(1);
  });

  test("deleting a group user or an organization user removes that user from its own list only", () => {
    const state = { ...initial(), groupUsers: [member("u1"), member("u2")], orgUsers: [member("u1"), member("u2")] };

    const noGroupUser = reduce(state, ReduxActionTypes.DELETE_GROUP_USER_SUCCESS, { groupId: "g1", userId: "u1" });
    const noOrgUser = reduce(state, ReduxActionTypes.DELETE_ORG_USER_SUCCESS, { orgId: "o1", userId: "u1" });

    expect(noGroupUser.groupUsers.map((u) => u.userId)).toEqual(["u2"]);
    expect(noGroupUser.orgUsers).toHaveLength(2);
    expect(noOrgUser.orgUsers.map((u) => u.userId)).toEqual(["u2"]);
    expect(noOrgUser.groupUsers).toHaveLength(2);
  });
});

describe("quitting a group", () => {
  const state = () => ({ ...initial(), orgGroups: [group("g1"), group("g2")], groupUsers: [member("me"), member("u2")] });

  test("a member loses the group and its own row", () => {
    const next = reduce(state(), ReduxActionTypes.QUIT_GROUP_SUCCESS, { groupId: "g1", userId: "me", currentUser: userWithRole("member") });

    expect(next.orgGroups.map((g) => g.groupId)).toEqual(["g2"]);
    expect(next.groupUsers.map((u) => u.userId)).toEqual(["u2"]);
  });

  test.each(["admin", "super_admin"])("an organization %s keeps the group alive, and loses its own row", (role) => {
    const next = reduce(state(), ReduxActionTypes.QUIT_GROUP_SUCCESS, { groupId: "g1", userId: "me", currentUser: userWithRole(role) });

    expect(next.orgGroups.map((g) => g.groupId)).toEqual(["g1", "g2"]);
    expect(next.groupUsers.map((u) => u.userId)).toEqual(["u2"]);
  });
});

describe("creating an organization and api usage", () => {
  test("the creation status follows the request, its success and its error", () => {
    const requesting = reduce(initial(), ReduxActionTypes.CREATE_ORG);
    expect(requesting.orgCreateStatus).toBe("requesting");
    expect(reduce(requesting, ReduxActionTypes.CREATE_ORG_SUCCESS).orgCreateStatus).toBe("success");
    expect(reduce(requesting, ReduxActionErrorTypes.CREATE_ORG_ERROR).orgCreateStatus).toBe("error");
  });

  test("the usage and the usage of the last month are stored apart", () => {
    const usage = reduce(initial(), ReduxActionTypes.FETCH_ORG_API_USAGE_SUCCESS, { apiUsage: 11 });
    const both = reduce(usage, ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE_SUCCESS, { lastMonthApiUsage: 4 });

    expect(usage).toMatchObject({ apiUsage: 11, lastMonthApiUsage: 0 });
    expect(both).toMatchObject({ apiUsage: 11, lastMonthApiUsage: 4 });
  });
});
