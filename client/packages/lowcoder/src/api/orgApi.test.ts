import OrgApi from "api/orgApi";
import { WORKSPACE_SEATS_CHANGED } from "util/workspaceSeatSyncEvents";
import { stubApi } from "test/httpBoundary.test.helpers";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";

const ORG_ID = "org-1";
const GROUP_ID = "group-1";
const USER_ID = "user-1";

/** Functions that only send a request. */
const PLAIN: ApiContract[] = [
  {
    name: "createGroup posts the group name",
    call: () => OrgApi.createGroup({ name: "devs" }),
    method: "post",
    url: "/groups",
    body: { name: "devs" },
  },
  {
    name: "updateGroup puts the updates to the group's update URL",
    call: () => OrgApi.updateGroup(GROUP_ID, { groupName: "ops" }),
    method: "put",
    url: `/groups/${GROUP_ID}/update`,
    body: { groupName: "ops" },
  },
  { name: "fetchGroup", call: () => OrgApi.fetchGroup(), method: "get", url: "/groups/list" },
  {
    name: "fetchGroupPagination copies the request into the query",
    call: () => OrgApi.fetchGroupPagination({ pageNum: 2, pageSize: 10, search: "d" } as any),
    method: "get",
    url: "/groups/list",
    params: { pageNum: 2, pageSize: 10, search: "d" },
  },
  {
    name: "fetchOrgUsers",
    call: () => OrgApi.fetchOrgUsers(ORG_ID),
    method: "get",
    url: `/organizations/${ORG_ID}/members`,
  },
  {
    name: "fetchOrgUsersPagination takes the organization out of the query and into the URL",
    call: () => OrgApi.fetchOrgUsersPagination({ orgId: ORG_ID, pageNum: 1, pageSize: 20 } as any),
    method: "get",
    url: `/organizations/${ORG_ID}/members`,
    params: { pageNum: 1, pageSize: 20 },
  },
  {
    name: "fetchGroupUsers",
    call: () => OrgApi.fetchGroupUsers(GROUP_ID),
    method: "get",
    url: `/groups/${GROUP_ID}/members`,
  },
  {
    name: "fetchGroupPotentialMembers searches by name",
    call: () => OrgApi.fetchGroupPotentialMembers("ann", GROUP_ID),
    method: "get",
    url: `/groups/${GROUP_ID}/potential-members`,
    params: { searchName: "ann" },
  },
  {
    name: "fetchGroupUsersPagination takes the group out of the query and into the URL",
    call: () => OrgApi.fetchGroupUsersPagination({ groupId: GROUP_ID, pageNum: 3, pageSize: 5 } as any),
    method: "get",
    url: `/groups/${GROUP_ID}/members`,
    params: { pageNum: 3, pageSize: 5 },
  },
  {
    name: "quitOrg deletes the leave URL of the organization",
    call: () => OrgApi.quitOrg(ORG_ID),
    method: "delete",
    url: `/organizations/${ORG_ID}/leave`,
  },
  {
    name: "switchOrg puts to the switch URL of the organization",
    call: () => OrgApi.switchOrg(ORG_ID),
    method: "put",
    url: `/organizations/switchOrganization/${ORG_ID}`,
  },
  {
    name: "createOrg posts the organization name",
    call: () => OrgApi.createOrg("Acme"),
    method: "post",
    url: "/organizations",
    body: { name: "Acme" },
  },
  {
    name: "deleteOrg deletes the organization",
    call: () => OrgApi.deleteOrg(ORG_ID),
    method: "delete",
    url: `/organizations/${ORG_ID}`,
  },
  {
    name: "updateOrg puts the whole request, id included, to the update URL",
    call: () => OrgApi.updateOrg({ id: ORG_ID, orgName: "Acme 2", logoUrl: "l.png" }),
    method: "put",
    url: `/organizations/${ORG_ID}/update`,
    body: { id: ORG_ID, orgName: "Acme 2", logoUrl: "l.png" },
  },
  {
    name: "fetchAPIUsage",
    call: () => OrgApi.fetchAPIUsage(ORG_ID),
    method: "get",
    url: `/organizations/${ORG_ID}/api-usage`,
  },
  {
    name: "fetchLastMonthAPIUsage asks for the last month only",
    call: () => OrgApi.fetchLastMonthAPIUsage(ORG_ID),
    method: "get",
    url: `/organizations/${ORG_ID}/api-usage`,
    params: { lastMonthOnly: true },
  },
  {
    name: "fetchOrgsByEmail keeps its URL relative, as the server routes it",
    call: () => OrgApi.fetchOrgsByEmail("a@b.c"),
    method: "get",
    url: "organizations/byuser/a@b.c",
  },
  {
    name: "fetchOrgsPaginationByEmail takes the e-mail out of the query and into the URL",
    call: () => OrgApi.fetchOrgsPaginationByEmail({ email: "a@b.c", pageNum: 1, pageSize: 10 } as any),
    method: "get",
    url: "organizations/byuser/a@b.c",
    params: { pageNum: 1, pageSize: 10 },
  },
];

/** Functions whose success changes the seat count: they also announce it to the page. */
const SEAT_CHANGING: ApiContract[] = [
  {
    name: "deleteGroup",
    call: () => OrgApi.deleteGroup(GROUP_ID),
    method: "delete",
    url: `/groups/${GROUP_ID}`,
  },
  {
    name: "updateUserOrgRole",
    call: () => OrgApi.updateUserOrgRole({ orgId: ORG_ID, userId: USER_ID, role: "admin" }),
    method: "put",
    url: `/organizations/${ORG_ID}/role`,
    body: { userId: USER_ID, role: "admin" },
  },
  {
    name: "updateUserGroupRole",
    call: () => OrgApi.updateUserGroupRole({ groupId: GROUP_ID, userId: USER_ID, role: "member" }),
    method: "put",
    url: `/groups/${GROUP_ID}/role`,
    body: { userId: USER_ID, role: "member" },
  },
  {
    name: "deleteGroupUser (the user goes in the query)",
    call: () => OrgApi.deleteGroupUser({ groupId: GROUP_ID, userId: USER_ID }),
    method: "delete",
    url: `/groups/${GROUP_ID}/remove`,
    params: { userId: USER_ID },
  },
  {
    name: "addGroupUser",
    call: () => OrgApi.addGroupUser({ groupId: GROUP_ID, userId: USER_ID, role: "member" }),
    method: "post",
    url: `/groups/${GROUP_ID}/addMember`,
    body: { userId: USER_ID, role: "member" },
  },
  {
    name: "deleteOrgUser (the organization stays in the URL, the rest goes in the query)",
    call: () => OrgApi.deleteOrgUser({ orgId: ORG_ID, userId: USER_ID }),
    method: "delete",
    url: `/organizations/${ORG_ID}/remove`,
    params: { userId: USER_ID },
  },
  {
    name: "quitGroup",
    call: () => OrgApi.quitGroup(GROUP_ID),
    method: "delete",
    url: `/groups/${GROUP_ID}/leave`,
  },
];

function listenForSeatChange() {
  const listener = jest.fn();
  window.addEventListener(WORKSPACE_SEATS_CHANGED, listener);
  registerRestorer(() => window.removeEventListener(WORKSPACE_SEATS_CHANGED, listener));
  return listener;
}

describe("OrgApi: the request of each function", () => {
  it.each(PLAIN)("$name", async (contract) => {
    const listener = listenForSeatChange();
    await expectContract(contract);
    // a function that does not touch seats stays silent, even when the server reports success
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("OrgApi: functions that change the seat count", () => {
  it.each(SEAT_CHANGING)("$name sends its request and announces the seat change once when the server reports success", async (contract) => {
    const listener = listenForSeatChange();
    await expectContract(contract);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it.each(SEAT_CHANGING)("$name stays silent when the server reports failure, and still returns the response", async (contract) => {
    const listener = listenForSeatChange();
    const refusal = { success: false, message: "refused" };
    stubApi({ [contract.method]: { [contract.url]: refusal } });
    const response = await contract.call();
    expect(response.data).toBe(refusal);
    expect(listener).not.toHaveBeenCalled();
  });
});
