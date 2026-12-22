import { AnyAction } from "redux";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { BASE_URL } from "constants/routesURL";
import { OrgGroup, OrgUser } from "constants/orgConstants";
import { defaultUser } from "constants/userConstants";
import {
  addGroupUserAction,
  createOrgAction,
  deleteGroupUserAction,
  deleteOrgAction,
  deleteOrgUserAction,
  fetchAPIUsageAction,
  fetchGroupPotentialMembersAction,
  fetchGroupsAction,
  fetchGroupUsersAction,
  fetchLastMonthAPIUsageAction,
  fetchOrgUsersAction,
  quitGroupAction,
  quitOrgAction,
  switchOrg,
  updateGroupAction,
  updateOrgAction,
  updateUserGroupRoleAction,
  updateUserOrgRoleAction,
} from "redux/reduxActions/orgActions";
import { getOrgApiUsage, getOrgGroups, getOrgLastMonthApiUsage, getOrgUsers, getOrgUserStats } from "redux/selectors/orgSelectors";
import { getUser } from "redux/selectors/usersSelectors";
import { WORKSPACE_SEATS_CHANGED } from "util/workspaceSeatSyncEvents";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { restoreWebStorages, runWorker, settle, spyOnLog, stubLocation } from "redux/reduxTestHarness.test.helpers";
import orgSagas, {
  addGroupUserSaga,
  createOrgSaga,
  deleteGroupUserSaga,
  deleteOrgSaga,
  deleteOrgUserSaga,
  fetchAPIUsageSaga,
  fetchGroupPotentialMembersSaga,
  fetchGroupsSaga,
  fetchGroupUsersSaga,
  fetchLastMonthAPIUsageSaga,
  fetchOrgUsersSaga,
  quitGroupSaga,
  quitOrgSaga,
  switchOrgSaga,
  updateGroupSaga,
  updateOrgSaga,
  updateUserGroupRoleSaga,
  updateUserOrgRoleSaga,
} from "./orgSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const ORG_ID = "org-1";
const GROUP_ID = "group-1";
const USER_ID = "user-1";
const OTHER_USER_ID = "user-2";
const REFUSAL = "not allowed";
const SERVER_DOWN = 502;
const SERVER_REFUSES = 500;
const ok = (data?: unknown) => ({ success: true, data });
const refused = { success: false, message: REFUSAL };

const member = (userId: string, role = "member"): OrgUser =>
  ({ userId, name: userId, role, orgId: ORG_ID, joinTime: 1, avatarUrl: "" }) as unknown as OrgUser;
const groupMember = (userId: string) => ({ groupId: GROUP_ID, orgId: ORG_ID, userId, userName: userId, role: "member", joinTime: 1 });
const group = (groupId: string): OrgGroup => ({ groupId, groupName: groupId });

/** What a sign-in of an organization admin or member looks like in the users slice. */
const userWithRole = (role: string) => ({
  ...defaultUser,
  id: USER_ID,
  isAnonymous: false,
  currentOrgId: ORG_ID,
  orgRoleMap: new Map([[ORG_ID, role]]),
  orgs: [{ id: ORG_ID, name: "Old name", createdBy: "x", commonSettings: {} }, { id: "org-2", name: "Other", createdBy: "x", commonSettings: {} }],
});

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error", "debug"]);
  restoreWebStorages();
});

/** The asserted outcome of a saga whose request is refused: nothing is dispatched and the log carries the refusal. */
function expectRefusalLogged(dispatched: AnyAction[]) {
  expect(dispatched).toEqual([]);
  expect(log.error).toHaveBeenCalledTimes(1);
  expect((log.error.mock.calls[0][0] as Error).message).toBe(REFUSAL);
}

describe("updateGroupSaga", () => {
  test("sends the updates of the group and asks for the groups of the organization again", async () => {
    const api = stubApi({ put: { [`/groups/${GROUP_ID}/update`]: ok() } });

    const { dispatched } = await runWorker(updateGroupSaga, updateGroupAction(GROUP_ID, { groupName: "Renamed" }, ORG_ID));

    expect(api.calls()).toHaveLength(1);
    expect(api.calls()[0]).toMatchObject({ method: "put", url: `/groups/${GROUP_ID}/update`, body: { groupName: "Renamed" } });
    expect(dispatched).toEqual([fetchGroupsAction(ORG_ID)]);
  });

  test("a refused update asks for nothing and logs the refusal", async () => {
    stubApi({ put: { [`/groups/${GROUP_ID}/update`]: refused } });

    const { dispatched } = await runWorker(updateGroupSaga, updateGroupAction(GROUP_ID, { groupName: "Renamed" }, ORG_ID));

    expectRefusalLogged(dispatched);
  });
});

describe("fetchGroupsSaga", () => {
  const listing = {
    success: true,
    data: [group("g1"), group("g2")],
    totalAdmins: 1,
    totalAdminsAndDevelopers: 3,
    totalDevelopersOnly: 2,
    totalOtherMembers: 7,
  };

  test("the groups and the counters of the answer reach the org slice, and the fetch is marked finished", async () => {
    stubApi({ get: { "/groups/list": listing } });

    const { state } = await runWorker(fetchGroupsSaga, fetchGroupsAction(ORG_ID));

    expect(getOrgGroups(state)).toEqual(listing.data);
    expect(getOrgUserStats(state)).toEqual({
      totalAdmins: 1,
      totalAdminsAndDevelopers: 3,
      totalDevelopersOnly: 2,
      totalOtherMembers: 7,
    });
    expect(state.ui.org.fetchOrgGroupsFinished).toBe(true);
  });

  test("a refused answer still marks the fetch finished, keeps the earlier groups and logs the refusal", async () => {
    stubApi({ get: { "/groups/list": refused } });

    const { dispatched, state } = await runWorker(fetchGroupsSaga, fetchGroupsAction(ORG_ID), {
      ui: { org: { orgGroups: [group("earlier")] } },
    });

    expect(dispatched).toEqual([{ type: "FETCH_ORG_GROUPS_ERROR" }]);
    expect(state.ui.org.fetchOrgGroupsFinished).toBe(true);
    expect(getOrgGroups(state)).toEqual([group("earlier")]);
    expect((log.error.mock.calls[0][0] as Error).message).toBe(REFUSAL);
  });

  test.each([
    ["a 502 (the interceptor rejects)", SERVER_DOWN],
    ["a 500 with a body (the interceptor resolves it)", SERVER_REFUSES],
  ])("%s through the real failure interceptor ends in the error action", async (_name, status) => {
    stubApi({ get: { "/groups/list": failure(axiosError(status, { success: false, message: REFUSAL })) } });

    const { dispatched } = await runWorker(fetchGroupsSaga, fetchGroupsAction(ORG_ID));

    expect(dispatched).toEqual([{ type: "FETCH_ORG_GROUPS_ERROR" }]);
    expect(log.error).toHaveBeenCalledTimes(1);
  });
});

describe("role updates", () => {
  test("updateUserOrgRoleSaga sends the role, tells the page that seats changed, and logs the success", async () => {
    const api = stubApi({ put: { [`/organizations/${ORG_ID}/role`]: ok() } });
    const seatsChanged = jest.fn();
    window.addEventListener(WORKSPACE_SEATS_CHANGED, seatsChanged);
    const payload = { orgId: ORG_ID, userId: USER_ID, role: "admin" };

    try {
      const { dispatched } = await runWorker(updateUserOrgRoleSaga, updateUserOrgRoleAction(payload));

      expect(api.calls()[0]).toMatchObject({ method: "put", url: `/organizations/${ORG_ID}/role`, body: { userId: USER_ID, role: "admin" } });
      expect(seatsChanged).toHaveBeenCalledTimes(1);
      expect(dispatched).toEqual([]);
      expect(log.debug).toHaveBeenCalledWith("update user role success", payload);
    } finally {
      window.removeEventListener(WORKSPACE_SEATS_CHANGED, seatsChanged);
    }
  });

  test("a refused organization role update is logged and announces no seat change", async () => {
    stubApi({ put: { [`/organizations/${ORG_ID}/role`]: refused } });
    const seatsChanged = jest.fn();
    window.addEventListener(WORKSPACE_SEATS_CHANGED, seatsChanged);

    try {
      const { dispatched } = await runWorker(
        updateUserOrgRoleSaga,
        updateUserOrgRoleAction({ orgId: ORG_ID, userId: USER_ID, role: "admin" })
      );

      expectRefusalLogged(dispatched);
      expect(seatsChanged).not.toHaveBeenCalled();
      expect(log.debug).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(WORKSPACE_SEATS_CHANGED, seatsChanged);
    }
  });

  test("updateUserGroupRoleSaga sends the role of the member of the group and logs the success", async () => {
    const api = stubApi({ put: { [`/groups/${GROUP_ID}/role`]: ok() } });
    const payload = { groupId: GROUP_ID, userId: USER_ID, role: "admin" };

    const { dispatched } = await runWorker(updateUserGroupRoleSaga, updateUserGroupRoleAction(payload));

    expect(api.calls()[0]).toMatchObject({ method: "put", url: `/groups/${GROUP_ID}/role`, body: { userId: USER_ID, role: "admin" } });
    expect(dispatched).toEqual([]);
    expect(log.debug).toHaveBeenCalledWith("update user role success", payload);
  });

  test("a refused group role update is logged", async () => {
    stubApi({ put: { [`/groups/${GROUP_ID}/role`]: refused } });

    const { dispatched } = await runWorker(
      updateUserGroupRoleSaga,
      updateUserGroupRoleAction({ groupId: GROUP_ID, userId: USER_ID, role: "admin" })
    );

    expectRefusalLogged(dispatched);
  });
});

describe("member lists", () => {
  const members = [member(USER_ID), member(OTHER_USER_ID, "admin")];

  test("fetchOrgUsersSaga puts the members of the organization into the org slice", async () => {
    const api = stubApi({ get: { [`/organizations/${ORG_ID}/members`]: ok({ members, visitorRole: "admin" }) } });

    const { state } = await runWorker(fetchOrgUsersSaga, fetchOrgUsersAction(ORG_ID), { ui: { org: { orgUsersFetching: true } } });

    expect(api.calls()).toHaveLength(1);
    expect(getOrgUsers(state)).toEqual(members);
    expect(state.ui.org.orgUsersFetching).toBe(false);
  });

  test("a refused member list leaves the earlier members in place and logs the refusal", async () => {
    stubApi({ get: { [`/organizations/${ORG_ID}/members`]: refused } });

    const { dispatched, state } = await runWorker(fetchOrgUsersSaga, fetchOrgUsersAction(ORG_ID), {
      ui: { org: { orgUsers: [member("earlier")] } },
    });

    expectRefusalLogged(dispatched);
    expect(getOrgUsers(state)).toEqual([member("earlier")]);
  });

  test("fetchGroupPotentialMembersSaga searches by name in the group and fills the org members", async () => {
    const api = stubApi({
      get: { [`/groups/${GROUP_ID}/potential-members`]: ok({ members, visitorRole: "member" }) },
    });

    const { state } = await runWorker(fetchGroupPotentialMembersSaga, fetchGroupPotentialMembersAction("ann", GROUP_ID));

    expect(api.calls()[0]).toMatchObject({ method: "get", url: `/groups/${GROUP_ID}/potential-members`, params: { searchName: "ann" } });
    expect(getOrgUsers(state)).toEqual(members);
  });

  test("a refused potential member search is logged and changes nothing", async () => {
    stubApi({ get: { [`/groups/${GROUP_ID}/potential-members`]: refused } });

    const { dispatched } = await runWorker(fetchGroupPotentialMembersSaga, fetchGroupPotentialMembersAction("ann", GROUP_ID));

    expectRefusalLogged(dispatched);
  });

  test("fetchGroupUsersSaga stores the members and the role of the visitor of the group", async () => {
    const answer = { members: [groupMember(USER_ID)], visitorRole: "admin" };
    stubApi({ get: { [`/groups/${GROUP_ID}/members`]: ok(answer) } });

    const { state } = await runWorker(fetchGroupUsersSaga, fetchGroupUsersAction({ groupId: GROUP_ID }));

    expect(state.ui.org.groupUsers).toEqual(answer.members);
    expect(state.ui.org.currentUserGroupRole).toBe("admin");
    expect(state.ui.org.groupUsersFetching).toBe(false);
  });

  test("a refused group member list is logged and leaves the group members alone", async () => {
    stubApi({ get: { [`/groups/${GROUP_ID}/members`]: refused } });

    const { dispatched } = await runWorker(fetchGroupUsersSaga, fetchGroupUsersAction({ groupId: GROUP_ID }));

    expectRefusalLogged(dispatched);
  });
});

describe("removing and adding members", () => {
  test("deleteGroupUserSaga deletes the member on the server and drops it from the group list", async () => {
    const api = stubApi({ delete: { [`/groups/${GROUP_ID}/remove`]: ok() } });
    const payload = { groupId: GROUP_ID, userId: USER_ID };

    const { state, dispatched } = await runWorker(deleteGroupUserSaga, deleteGroupUserAction(payload), {
      ui: { org: { groupUsers: [groupMember(USER_ID), groupMember(OTHER_USER_ID)] } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "delete", url: `/groups/${GROUP_ID}/remove`, params: { userId: USER_ID } });
    expect(dispatched).toEqual([{ type: ReduxActionTypes.DELETE_GROUP_USER_SUCCESS, payload }]);
    expect(state.ui.org.groupUsers.map((user) => user.userId)).toEqual([OTHER_USER_ID]);
    expect(log.debug).toHaveBeenCalledWith("delete success:", payload);
  });

  test("a refused group member removal keeps the member", async () => {
    stubApi({ delete: { [`/groups/${GROUP_ID}/remove`]: refused } });

    const { state, dispatched } = await runWorker(deleteGroupUserSaga, deleteGroupUserAction({ groupId: GROUP_ID, userId: USER_ID }), {
      ui: { org: { groupUsers: [groupMember(USER_ID)] } },
    });

    expectRefusalLogged(dispatched);
    expect(state.ui.org.groupUsers).toHaveLength(1);
  });

  test("addGroupUserSaga posts the user and the role to the group and logs the success", async () => {
    const api = stubApi({ post: { [`/groups/${GROUP_ID}/addMember`]: ok() } });
    const payload = { groupId: GROUP_ID, userId: USER_ID, role: "member" };

    const { dispatched } = await runWorker(addGroupUserSaga, addGroupUserAction(payload));

    expect(api.calls()[0]).toMatchObject({ method: "post", url: `/groups/${GROUP_ID}/addMember`, body: { userId: USER_ID, role: "member" } });
    expect(dispatched).toEqual([]);
    expect(log.debug).toHaveBeenCalledWith("add user success:", payload);
  });

  test("a refused member add is logged", async () => {
    stubApi({ post: { [`/groups/${GROUP_ID}/addMember`]: refused } });

    const { dispatched } = await runWorker(addGroupUserSaga, addGroupUserAction({ groupId: GROUP_ID, userId: USER_ID, role: "member" }));

    expectRefusalLogged(dispatched);
    expect(log.debug).not.toHaveBeenCalled();
  });

  test("deleteOrgUserSaga removes the user from the organization and from the member list", async () => {
    const api = stubApi({ delete: { [`/organizations/${ORG_ID}/remove`]: ok() } });
    const payload = { orgId: ORG_ID, userId: USER_ID };

    const { state, dispatched } = await runWorker(deleteOrgUserSaga, deleteOrgUserAction(payload), {
      ui: { org: { orgUsers: [member(USER_ID), member(OTHER_USER_ID)] } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "delete", url: `/organizations/${ORG_ID}/remove`, params: { userId: USER_ID } });
    expect(dispatched).toEqual([{ type: ReduxActionTypes.DELETE_ORG_USER_SUCCESS, payload }]);
    expect(getOrgUsers(state).map((user) => user.userId)).toEqual([OTHER_USER_ID]);
  });

  test("a refused organization user removal keeps the user in the list", async () => {
    stubApi({ delete: { [`/organizations/${ORG_ID}/remove`]: refused } });

    const { state, dispatched } = await runWorker(deleteOrgUserSaga, deleteOrgUserAction({ orgId: ORG_ID, userId: USER_ID }), {
      ui: { org: { orgUsers: [member(USER_ID)] } },
    });

    expectRefusalLogged(dispatched);
    expect(getOrgUsers(state)).toHaveLength(1);
  });
});

describe("quitGroupSaga", () => {
  const payload = { groupId: GROUP_ID, userId: USER_ID };
  const groups = { ui: { org: { orgGroups: [group(GROUP_ID), group("g2")], groupUsers: [groupMember(USER_ID), groupMember(OTHER_USER_ID)] } } };

  test("a member who leaves loses the group and its own row, and the success action carries the current user", async () => {
    const api = stubApi({ delete: { [`/groups/${GROUP_ID}/leave`]: ok() } });

    const { dispatched, state } = await runWorker(quitGroupSaga, quitGroupAction(payload), {
      ...groups,
      ui: { ...groups.ui, users: { user: userWithRole("member") } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "delete", url: `/groups/${GROUP_ID}/leave` });
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].type).toBe(ReduxActionTypes.QUIT_GROUP_SUCCESS);
    expect(dispatched[0].payload).toMatchObject({ ...payload, currentUser: { id: USER_ID } });
    expect(getOrgGroups(state).map((entry) => entry.groupId)).toEqual(["g2"]);
    expect(state.ui.org.groupUsers.map((user) => user.userId)).toEqual([OTHER_USER_ID]);
  });

  test("an organization admin who leaves keeps the group alive, and only its own row goes", async () => {
    stubApi({ delete: { [`/groups/${GROUP_ID}/leave`]: ok() } });

    const { state } = await runWorker(quitGroupSaga, quitGroupAction(payload), {
      ...groups,
      ui: { ...groups.ui, users: { user: userWithRole("admin") } },
    });

    expect(getOrgGroups(state).map((entry) => entry.groupId)).toEqual([GROUP_ID, "g2"]);
    expect(state.ui.org.groupUsers.map((user) => user.userId)).toEqual([OTHER_USER_ID]);
  });

  test("a refused leave shows the refusal and changes nothing", async () => {
    stubApi({ delete: { [`/groups/${GROUP_ID}/leave`]: refused } });

    const { dispatched, state } = await runWorker(quitGroupSaga, quitGroupAction(payload), {
      ...groups,
      ui: { ...groups.ui, users: { user: userWithRole("member") } },
    });

    expect(dispatched).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(getOrgGroups(state)).toHaveLength(2);
    expect(getUser(state).id).toBe(USER_ID);
  });
});

describe("leaving, switching, creating, deleting and renaming an organization", () => {
  test("quitOrgSaga leaves the organization and sends the browser to the base url", async () => {
    const api = stubApi({ delete: { [`/organizations/${ORG_ID}/leave`]: ok() } });
    const location = stubLocation();

    await runWorker(quitOrgSaga, quitOrgAction(ORG_ID));

    expect(api.calls()).toHaveLength(1);
    expect(location.assigned).toEqual([BASE_URL]);
  });

  test("a refused leave stays on the page and shows the refusal", async () => {
    stubApi({ delete: { [`/organizations/${ORG_ID}/leave`]: refused } });
    const location = stubLocation();

    await runWorker(quitOrgSaga, quitOrgAction(ORG_ID));

    expect(location.assigned).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  test("switchOrgSaga switches on the server, then replaces the location by the base url", async () => {
    const api = stubApi({ put: { [`/organizations/switchOrganization/${ORG_ID}`]: ok() } });
    const location = stubLocation();

    await runWorker(switchOrgSaga, switchOrg(ORG_ID));

    expect(api.calls()).toHaveLength(1);
    expect(location.replaced).toEqual([BASE_URL]);
  });

  test("a refused switch keeps the page and shows the refusal", async () => {
    stubApi({ put: { [`/organizations/switchOrganization/${ORG_ID}`]: refused } });
    const location = stubLocation();

    await runWorker(switchOrgSaga, switchOrg(ORG_ID));

    expect(location.replaced).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
  });

  test("createOrgSaga names the new organization, reloads the user, and marks the creation as a success", async () => {
    const created = { id: "org-new", name: "New" };
    const api = stubApi({
      post: { "/organizations": ok({ orgId: created.id }) },
      get: { "/users/me": ok({ ...defaultUser, id: USER_ID, isAnonymous: false, currentOrgId: ORG_ID, orgAndRoles: [] }) },
    });

    const { dispatched, state } = await runWorker(createOrgSaga, createOrgAction([]), { ui: { org: { orgCreateStatus: "requesting" } } });

    expect(api.callsTo("post", "/organizations")[0].body).toEqual({ name: expect.any(String) });
    expect(api.callsTo("get", "/users/me")).toHaveLength(1);
    expect(dispatched.map((action) => action.type)).toEqual([
      ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS,
      ReduxActionTypes.CREATE_ORG_SUCCESS,
    ]);
    expect(state.ui.org.orgCreateStatus).toBe("success");
    expect(getUser(state).id).toBe(USER_ID);
  });

  test("a refused creation marks the status as error and shows the refusal; the user is not reloaded", async () => {
    const api = stubApi({ post: { "/organizations": refused } });

    const { dispatched, state } = await runWorker(createOrgSaga, createOrgAction([]));

    expect(dispatched).toEqual([{ type: "CREATE_ORG_ERROR" }]);
    expect(state.ui.org.orgCreateStatus).toBe("error");
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(api.calls()).toHaveLength(1);
  });

  test("deleteOrgSaga removes the organization from the orgs of the user", async () => {
    const api = stubApi({ delete: { [`/organizations/${ORG_ID}`]: ok() } });

    const { dispatched, state } = await runWorker(deleteOrgSaga, deleteOrgAction(ORG_ID), { ui: { users: { user: userWithRole("admin") } } });

    expect(api.calls()).toHaveLength(1);
    expect(dispatched).toEqual([{ type: ReduxActionTypes.DELETE_ORG_SUCCESS, payload: { orgId: ORG_ID } }]);
    expect(getUser(state).orgs.map((org) => org.id)).toEqual(["org-2"]);
  });

  test("a refused deletion keeps the organization and shows the refusal", async () => {
    stubApi({ delete: { [`/organizations/${ORG_ID}`]: refused } });

    const { dispatched, state } = await runWorker(deleteOrgSaga, deleteOrgAction(ORG_ID), { ui: { users: { user: userWithRole("admin") } } });

    expect(dispatched).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(getUser(state).orgs).toHaveLength(2);
  });

  test("updateOrgSaga sends the new name and renames the organization of the user", async () => {
    const payload = { id: ORG_ID, orgName: "Renamed" };
    const api = stubApi({ put: { [`/organizations/${ORG_ID}/update`]: ok() } });

    const { state } = await runWorker(updateOrgSaga, updateOrgAction(payload), { ui: { users: { user: userWithRole("admin") } } });

    expect(api.calls()[0]).toMatchObject({ method: "put", url: `/organizations/${ORG_ID}/update`, body: payload });
    expect(getUser(state).orgs.map((org) => org.name)).toEqual(["Renamed", "Other"]);
  });

  test("a refused rename keeps the name and shows the refusal", async () => {
    stubApi({ put: { [`/organizations/${ORG_ID}/update`]: refused } });

    const { dispatched, state } = await runWorker(updateOrgSaga, updateOrgAction({ id: ORG_ID, orgName: "Renamed" }), {
      ui: { users: { user: userWithRole("admin") } },
    });

    expect(dispatched).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(getUser(state).orgs[0].name).toBe("Old name");
  });
});

describe("api usage", () => {
  test("fetchAPIUsageSaga stores the usage of the organization", async () => {
    const api = stubApi({ get: { [`/organizations/${ORG_ID}/api-usage`]: ok(42) } });

    const { state } = await runWorker(fetchAPIUsageSaga, fetchAPIUsageAction(ORG_ID));

    expect(api.calls()[0].params).toBeUndefined();
    expect(getOrgApiUsage(state)).toBe(42);
    expect(getOrgLastMonthApiUsage(state)).toBe(0);
  });

  test("fetchLastMonthAPIUsageSaga asks for the last month only and stores it apart from the usage", async () => {
    const api = stubApi({ get: { [`/organizations/${ORG_ID}/api-usage`]: ok(7) } });

    const { state } = await runWorker(fetchLastMonthAPIUsageSaga, fetchLastMonthAPIUsageAction(ORG_ID));

    expect(api.calls()[0].params).toEqual({ lastMonthOnly: true });
    expect(getOrgLastMonthApiUsage(state)).toBe(7);
    expect(getOrgApiUsage(state)).toBe(0);
  });

  test.each([
    ["fetchAPIUsageSaga", fetchAPIUsageSaga, fetchAPIUsageAction(ORG_ID)],
    ["fetchLastMonthAPIUsageSaga", fetchLastMonthAPIUsageSaga, fetchLastMonthAPIUsageAction(ORG_ID)],
  ])("%s logs a refused answer and keeps the stored usage", async (_name, saga, action) => {
    stubApi({ get: { [`/organizations/${ORG_ID}/api-usage`]: refused } });

    const { dispatched, state } = await runWorker(saga, action, { ui: { org: { apiUsage: 5, lastMonthApiUsage: 6 } } });

    expectRefusalLogged(dispatched);
    expect(getOrgApiUsage(state)).toBe(5);
    expect(getOrgLastMonthApiUsage(state)).toBe(6);
  });
});

describe("the watchers of orgSagas", () => {
  test("each registered action type starts its own saga, with the real reducers on the other side", async () => {
    const api = stubApi({
      get: {
        "/groups/list": { success: true, data: [group("g1")], totalAdmins: 1 },
        [`/groups/${GROUP_ID}/members`]: ok({ members: [groupMember(USER_ID)], visitorRole: "admin" }),
        [`/organizations/${ORG_ID}/members`]: ok({ members: [member(USER_ID)], visitorRole: "admin" }),
        [`/organizations/${ORG_ID}/api-usage`]: (request) => ok((request.params as any)?.lastMonthOnly ? 3 : 9),
      },
      put: { [`/groups/${GROUP_ID}/update`]: ok(), [`/organizations/${ORG_ID}/update`]: ok() },
    });
    const { store } = createTestStore({ sagas: [orgSagas], preloadedState: { ui: { users: { user: userWithRole("admin") } } } });

    store.dispatch(fetchGroupsAction(ORG_ID));
    store.dispatch(fetchGroupUsersAction({ groupId: GROUP_ID }));
    store.dispatch(fetchOrgUsersAction(ORG_ID));
    store.dispatch(fetchAPIUsageAction(ORG_ID));
    store.dispatch(fetchLastMonthAPIUsageAction(ORG_ID));
    store.dispatch(updateOrgAction({ id: ORG_ID, orgName: "Renamed" }));
    await settle();

    const state = store.getState();
    expect(getOrgGroups(state)).toEqual([group("g1")]);
    expect(state.ui.org.groupUsers).toHaveLength(1);
    expect(getOrgUsers(state)).toHaveLength(1);
    expect(getOrgApiUsage(state)).toBe(9);
    expect(getOrgLastMonthApiUsage(state)).toBe(3);
    expect(getUser(state).orgs[0].name).toBe("Renamed");
    expect(api.unexpected()).toEqual([]);
  });

  test("updating a group through the watcher asks for the group list again", async () => {
    const api = stubApi({
      put: { [`/groups/${GROUP_ID}/update`]: ok() },
      get: { "/groups/list": { success: true, data: [group("fresh")] } },
    });
    const { store } = createTestStore({ sagas: [orgSagas] });

    store.dispatch(updateGroupAction(GROUP_ID, { groupName: "x" }, ORG_ID));
    await settle();

    expect(api.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`put /groups/${GROUP_ID}/update`, "get /groups/list"]);
    expect(getOrgGroups(store.getState())).toEqual([group("fresh")]);
  });

  test("two quick requests of the same watcher apply only the newest answer (takeLatest)", async () => {
    let answered = 0;
    stubApi({
      get: {
        "/groups/list": () => {
          answered += 1;
          return { success: true, data: [group(`list-${answered}`)] };
        },
      },
    });
    const { store } = createTestStore({ sagas: [orgSagas] });
    const applied: OrgGroup[][] = [];
    store.subscribe(() => {
      const groups = getOrgGroups(store.getState());
      if (!applied.includes(groups)) {
        applied.push(groups);
      }
    });

    store.dispatch(fetchGroupsAction(ORG_ID));
    store.dispatch(fetchGroupsAction(ORG_ID));
    await settle();

    expect(answered).toBe(2);
    expect(applied.filter((groups) => groups.length > 0)).toEqual([[group("list-2")]]);
  });
});
