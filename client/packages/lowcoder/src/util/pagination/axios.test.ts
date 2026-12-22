import { PUBLIC_APP_ID } from "constants/publicApp";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import {
  fetchApplicationElements,
  fetchAvailableGroupsMembers,
  fetchAvailableOrgGroupsMembers,
  fetchDatasourcePagination,
  fetchFolderElements,
  fetchGroupUsrPagination,
  fetchJsDSPaginationByApp,
  fetchOrgGroups,
  fetchOrgPaginationByEmail,
  fetchOrgUsrPagination,
  fetchQLPaginationByOrg,
} from "util/pagination/axios";

const ORG_ID = "org-1";
const GROUP_ID = "group-1";
const APP_ID = "app-1";
const PAGE = { pageNum: 2, pageSize: 20 };
const NETWORK_ERROR = new Error("network down");
const FAILED = { success: false, error: NETWORK_ERROR };

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

const paged = (data: unknown, total: number) => ({ success: true, code: 1, message: "", data, total });

describe("fetchFolderElements", () => {
  it("returns the page and the total, and sends the request as query params", async () => {
    const api = stubApi({ get: { "/folders/elements": paged([{ id: "a" }], 41) } });
    const request = { id: "folder-1", ...PAGE, name: "x", sortBy: "name" as any, sortOrder: "desc" as const };
    await expect(fetchFolderElements(request)).resolves.toEqual({ success: true, data: [{ id: "a" }], total: 41 });
    expect(api.callsTo("get", "/folders/elements")[0].params).toEqual(request);
  });

  it("sends the request without an id as it is (root level)", async () => {
    const api = stubApi({ get: { "/folders/elements": paged([], 0) } });
    await fetchFolderElements(PAGE);
    expect(api.calls()).toHaveLength(1);
    expect(api.calls()[0].params).toEqual(PAGE);
    expect(api.calls()[0].params).not.toHaveProperty("id");
  });

  it("returns a failure result, with the error, and logs it", async () => {
    stubApi({ get: { "/folders/elements": rejection(NETWORK_ERROR) } });
    await expect(fetchFolderElements(PAGE)).resolves.toEqual(FAILED);
    expect(console.error).toHaveBeenCalledWith("Failed to fetch data:", NETWORK_ERROR);
  });
});

describe("fetchApplicationElements", () => {
  it("asks for the recycled applications, keeping the caller's filters", async () => {
    const api = stubApi({ get: { "/applications/list": paged([{ applicationId: "1" }], 3) } });
    await expect(fetchApplicationElements({ ...PAGE, name: "n", applicationType: 2 })).resolves.toEqual({
      success: true,
      data: [{ applicationId: "1" }],
      total: 3,
    });
    expect(api.calls()[0].params).toEqual({ ...PAGE, name: "n", applicationType: 2, withContainerSize: false, applicationStatus: "RECYCLED" });
  });

  it("returns a failure result", async () => {
    stubApi({ get: { "/applications/list": rejection(NETWORK_ERROR) } });
    await expect(fetchApplicationElements(PAGE)).resolves.toEqual(FAILED);
    expect(console.error).toHaveBeenCalledWith("Failed to fetch data:", NETWORK_ERROR);
  });
});

describe("fetchOrgGroups", () => {
  it("returns the groups page", async () => {
    const api = stubApi({ get: { "/groups/list": paged([{ groupId: "g" }], 1) } });
    await expect(fetchOrgGroups(PAGE)).resolves.toEqual({ success: true, data: [{ groupId: "g" }], total: 1 });
    expect(api.calls()[0].params).toEqual(PAGE);
  });

  it("returns a failure result", async () => {
    stubApi({ get: { "/groups/list": rejection(NETWORK_ERROR) } });
    await expect(fetchOrgGroups(PAGE)).resolves.toEqual(FAILED);
  });
});

describe("fetchDatasourcePagination", () => {
  it("puts the organization in the URL and the rest in the query", async () => {
    const url = `datasources/listByOrg?orgId=${ORG_ID}`;
    const api = stubApi({ get: { [url]: paged([{ id: "d" }], 9) } });
    await expect(fetchDatasourcePagination({ orgId: ORG_ID, ...PAGE, type: "mysql" })).resolves.toEqual({
      success: true,
      data: [{ id: "d" }],
      total: 9,
    });
    expect(api.callsTo("get", url)[0].params).toEqual({ ...PAGE, type: "mysql" });
  });

  it("returns a failure result", async () => {
    stubApi({ get: { [`datasources/listByOrg?orgId=${ORG_ID}`]: rejection(NETWORK_ERROR) } });
    await expect(fetchDatasourcePagination({ orgId: ORG_ID })).resolves.toEqual(FAILED);
  });
});

describe("fetchGroupUsrPagination", () => {
  const url = `/groups/${GROUP_ID}/members`;

  it("unwraps members, total and the visitor's role from the nested data", async () => {
    const api = stubApi({ get: { [url]: { success: true, data: { members: [{ userId: "u" }], total: 12, visitorRole: "admin" } } } });
    await expect(fetchGroupUsrPagination({ groupId: GROUP_ID, ...PAGE, search: "s", role: "member" })).resolves.toEqual({
      success: true,
      data: [{ userId: "u" }],
      total: 12,
      visitorRole: "admin",
    });
    expect(api.callsTo("get", url)[0].params).toEqual({ ...PAGE, search: "s", role: "member" });
  });

  it("returns a failure result when the response has no data envelope", async () => {
    stubApi({ get: { [url]: { success: true } } });
    const result = await fetchGroupUsrPagination({ groupId: GROUP_ID });
    expect(result.success).toBe(false);
    expect((result as { error: unknown }).error).toBeInstanceOf(TypeError);
  });

  it("returns a failure result on a rejected request", async () => {
    stubApi({ get: { [url]: rejection(NETWORK_ERROR) } });
    await expect(fetchGroupUsrPagination({ groupId: GROUP_ID })).resolves.toEqual(FAILED);
  });
});

describe("fetchAvailableGroupsMembers", () => {
  const url = `/applications/${APP_ID}/groups-members/available`;

  it("returns the candidates for the search text", async () => {
    const api = stubApi({ get: { [url]: { data: [{ type: "User" }] } } });
    await expect(fetchAvailableGroupsMembers(APP_ID, "ann")).resolves.toEqual({ success: true, data: [{ type: "User" }] });
    expect(api.callsTo("get", url)[0].params).toEqual({ search: "ann" });
  });

  it("returns a failure result and logs with its own message", async () => {
    stubApi({ get: { [url]: rejection(NETWORK_ERROR) } });
    await expect(fetchAvailableGroupsMembers(APP_ID, "")).resolves.toEqual(FAILED);
    expect(console.error).toHaveBeenCalledWith("Failed to fetch data: ", NETWORK_ERROR);
  });
});

describe("fetchAvailableOrgGroupsMembers", () => {
  const membersUrl = `/organizations/${ORG_ID}/members`;
  const groupsUrl = "/groups/list";
  const members = {
    data: {
      members: [
        { userId: "u1", name: "Anna Smith", avatarUrl: "a.png", role: "admin" },
        { userId: "u2", name: "Bob", avatarUrl: "b.png" },
      ],
    },
  };
  const groups = { data: [{ groupId: "g1", groupName: "Admins", extra: 1 }, { groupId: "g2", groupName: "Developers" }] };
  const GROUP_ADMINS = { type: "Group", data: { groupId: "g1", groupName: "Admins" } };
  const GROUP_DEVS = { type: "Group", data: { groupId: "g2", groupName: "Developers" } };
  const USER_ANNA = { type: "User", data: { userId: "u1", name: "Anna Smith", avatarUrl: "a.png" } };
  const USER_BOB = { type: "User", data: { userId: "u2", name: "Bob", avatarUrl: "b.png" } };

  it("lists groups first, then users, reduced to the fields the picker needs", async () => {
    stubApi({ get: { [membersUrl]: members, [groupsUrl]: groups } });
    await expect(fetchAvailableOrgGroupsMembers(ORG_ID)).resolves.toEqual({
      success: true,
      data: [GROUP_ADMINS, GROUP_DEVS, USER_ANNA, USER_BOB],
    });
  });

  it("filters groups and users by name, ignoring case", async () => {
    stubApi({ get: { [membersUrl]: members, [groupsUrl]: groups } });
    await expect(fetchAvailableOrgGroupsMembers(ORG_ID, "AN")).resolves.toEqual({ success: true, data: [USER_ANNA] });
    await expect(fetchAvailableOrgGroupsMembers(ORG_ID, "dev")).resolves.toEqual({ success: true, data: [GROUP_DEVS] });
    await expect(fetchAvailableOrgGroupsMembers(ORG_ID, "zzz")).resolves.toEqual({ success: true, data: [] });
  });

  it("treats a missing member list or group list as empty", async () => {
    stubApi({ get: { [membersUrl]: { data: {} }, [groupsUrl]: { data: undefined } } });
    await expect(fetchAvailableOrgGroupsMembers(ORG_ID)).resolves.toEqual({ success: true, data: [] });
  });

  it("returns a failure result if the members request fails", async () => {
    stubApi({ get: { [membersUrl]: rejection(NETWORK_ERROR), [groupsUrl]: groups } });
    await expect(fetchAvailableOrgGroupsMembers(ORG_ID)).resolves.toEqual(FAILED);
    expect(console.error).toHaveBeenCalledWith("Failed to fetch org data: ", NETWORK_ERROR);
  });

  it("returns a failure result if the groups request fails", async () => {
    stubApi({ get: { [membersUrl]: members, [groupsUrl]: rejection(NETWORK_ERROR) } });
    await expect(fetchAvailableOrgGroupsMembers(ORG_ID, "x")).resolves.toEqual(FAILED);
  });
});

describe("fetchOrgUsrPagination", () => {
  const url = `/organizations/${ORG_ID}/members`;

  it("returns members and total from the nested data, without the visitor role", async () => {
    const api = stubApi({ get: { [url]: { data: { members: [{ userId: "u" }], total: 5, visitorRole: "admin" } } } });
    await expect(fetchOrgUsrPagination({ orgId: ORG_ID, ...PAGE })).resolves.toEqual({ success: true, data: [{ userId: "u" }], total: 5 });
    expect(api.callsTo("get", url)[0].params).toEqual(PAGE);
  });

  it("returns a failure result", async () => {
    stubApi({ get: { [url]: rejection(NETWORK_ERROR) } });
    await expect(fetchOrgUsrPagination({ orgId: ORG_ID })).resolves.toEqual(FAILED);
  });
});

describe("fetchQLPaginationByOrg", () => {
  const url = "/library-queries/listByOrg";

  it("returns the query library page", async () => {
    const api = stubApi({ get: { [url]: paged([{ id: "q" }], 2) } });
    await expect(fetchQLPaginationByOrg({ name: "q", ...PAGE })).resolves.toEqual({ success: true, data: [{ id: "q" }], total: 2 });
    expect(api.callsTo("get", url)[0].params).toEqual({ name: "q", ...PAGE });
  });

  it("returns a failure result", async () => {
    stubApi({ get: { [url]: rejection(NETWORK_ERROR) } });
    await expect(fetchQLPaginationByOrg({})).resolves.toEqual(FAILED);
  });
});

describe("fetchJsDSPaginationByApp", () => {
  it("asks the server for a real application", async () => {
    const url = `datasources/jsDatasourcePlugins?appId=${APP_ID}`;
    const api = stubApi({ get: { [url]: paged([{ id: "plugin" }], 1) } });
    await expect(fetchJsDSPaginationByApp({ appId: APP_ID, ...PAGE })).resolves.toEqual({
      success: true,
      data: [{ id: "plugin" }],
      total: 1,
    });
    expect(api.callsTo("get", url)[0].params).toEqual(PAGE);
  });

  it("answers the public demo application with an empty page and sends no request", async () => {
    const api = stubApi({});
    await expect(fetchJsDSPaginationByApp({ appId: PUBLIC_APP_ID, ...PAGE })).resolves.toEqual({ success: true, data: [], total: 0 });
    expect(api.calls()).toHaveLength(0);
  });

  it("returns a failure result", async () => {
    stubApi({ get: { [`datasources/jsDatasourcePlugins?appId=${APP_ID}`]: rejection(NETWORK_ERROR) } });
    await expect(fetchJsDSPaginationByApp({ appId: APP_ID })).resolves.toEqual(FAILED);
  });
});

describe("fetchOrgPaginationByEmail", () => {
  const email = "ann@example.com";
  const url = `organizations/byuser/${email}`;

  it("puts the email in the URL and the paging in the query", async () => {
    const api = stubApi({ get: { [url]: paged([{ id: "o" }], 4) } });
    await expect(fetchOrgPaginationByEmail({ email, ...PAGE })).resolves.toEqual({ success: true, data: [{ id: "o" }], total: 4 });
    expect(api.callsTo("get", url)[0].params).toEqual(PAGE);
  });

  it("returns a failure result", async () => {
    stubApi({ get: { [url]: rejection(NETWORK_ERROR) } });
    await expect(fetchOrgPaginationByEmail({ email })).resolves.toEqual(FAILED);
  });
});
