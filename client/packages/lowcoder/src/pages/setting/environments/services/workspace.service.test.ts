import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import {
  ENVIRONMENT_API_KEY,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  mountMessages,
  silenceConsole,
  stubResponseStatus,
  TARGET_ENVIRONMENT_ID,
} from "test/environments/environments.test.helpers";
import { deployWorkspace, getMergedEnvironmentWorkspaces } from "./workspace.service";

const ME_URL = `${ENVIRONMENT_API_URL}/api/users/me`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const DEPLOY_URL = "/api/plugins/enterprise/org/deploy";
const NO_CONTENT_STATUS = 204;

const orgRole = (id: string, gid: string) => ({ role: "admin", org: { id, name: `Workspace ${id}`, state: "ACTIVE", gid } });
const meBody = (...orgs: ReturnType<typeof orgRole>[]) => ({ success: true, data: { orgAndRoles: orgs } });
const managedRow = (objGid: string, objType: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType });
const bodyOf = (request: { body?: unknown }) => JSON.parse(String(request.body));

describe("getMergedEnvironmentWorkspaces", () => {
  test("marks a workspace managed only when a managed ORG object carries its gid, and counts them", async () => {
    const http = stubAxios({
      get: {
        [ME_URL]: meBody(orgRole("o1", "g1"), orgRole("o2", "g2"), orgRole("o3", "g3")),
        [MANAGED_LIST_URL]: { data: [managedRow("g1", "ORG"), managedRow("g2", "APP")] },
      },
    });

    const result = await getMergedEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    console.log("[workspace.service] merged", JSON.stringify(result.workspaces.map((ws) => [ws.id, ws.managed]), null, 0), JSON.stringify(result.stats));
    expect(result.workspaces.map((ws) => [ws.id, ws.managed])).toEqual([
      ["o1", true],
      ["o2", false],
      ["o3", false],
    ]);
    expect(result.stats).toEqual({ total: 3, managed: 1, unmanaged: 2 });
    expect(http.callsTo("get", MANAGED_LIST_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID, objType: "ORG" });
  });

  test("without workspaces it answers an empty result and never asks for managed objects", async () => {
    const http = stubAxios({ get: { [ME_URL]: meBody() } });

    const result = await getMergedEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    expect(result).toEqual({ workspaces: [], stats: { total: 0, managed: 0, unmanaged: 0 } });
    expect(http.callsTo("get", MANAGED_LIST_URL)).toEqual([]);
  });

  test("a failing managed-object lookup is logged and every workspace stays unmanaged", async () => {
    stubAxios({ get: { [ME_URL]: meBody(orgRole("o1", "g1")), [MANAGED_LIST_URL]: rejection(new Error("boom")) } });
    mountMessages();
    const log = silenceConsole("error");

    const result = await getMergedEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    expect(result.workspaces[0].managed).toBe(false);
    expect(result.stats).toEqual({ total: 1, managed: 0, unmanaged: 1 });
    expect(log).toHaveBeenCalledWith("Failed to fetch managed workspaces:", expect.any(Error));
  });

  test("a failing workspace request shows its message and is rethrown", async () => {
    const original = new Error("token expired");
    stubAxios({ get: { [ME_URL]: rejection(original) } });
    const messages = mountMessages();
    silenceConsole("error");

    await expect(getMergedEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("token expired");
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ get: { [ME_URL]: rejection("x") } });
    const messages = mountMessages();
    silenceConsole("error");

    await expect(getMergedEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(trans("environments.services_workspace_failedToFetchWorkspaces"));
  });
});

describe("deployWorkspace", () => {
  const PARAMS = { envId: ENVIRONMENT_ID, targetEnvId: TARGET_ENVIRONMENT_ID, workspaceId: "ws-gid" };
  const MANAGED_ROW = { data: managedRow("ws-gid", "ORG") };

  test("deploys, then copies the managed marker of the source to the target environment, and answers true", async () => {
    const http = stubAxios({ post: { [DEPLOY_URL]: {}, [MANAGED_URL]: {} }, get: { [MANAGED_URL]: MANAGED_ROW } });

    await expect(deployWorkspace(PARAMS)).resolves.toBe(true);

    console.log("[workspace.service] deploy calls", http.calls().map((call) => `${call.method} ${call.url}`).join(", "));
    expect(http.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`post ${DEPLOY_URL}`, `get ${MANAGED_URL}`, `post ${MANAGED_URL}`]);
    const [deploy] = http.callsTo("post", DEPLOY_URL);
    expect(deploy.params).toEqual({ orgGid: "ws-gid", envId: ENVIRONMENT_ID, targetEnvId: TARGET_ENVIRONMENT_ID });
    expect(http.callsTo("get", MANAGED_URL)[0].params).toEqual({ objGid: "ws-gid", environmentId: ENVIRONMENT_ID, objType: "ORG" });
    expect(bodyOf(http.callsTo("post", MANAGED_URL)[0])).toEqual({
      objGid: "ws-gid",
      environmentId: TARGET_ENVIRONMENT_ID,
      objType: "ORG",
      managedId: "mid",
    });
  });

  test("a deploy that does not answer 200 answers false and transfers nothing", async () => {
    stubResponseStatus(NO_CONTENT_STATUS);
    const http = stubAxios({ post: { [DEPLOY_URL]: {} } });

    await expect(deployWorkspace(PARAMS)).resolves.toBe(false);

    expect(http.calls()).toHaveLength(1);
  });

  test("a failing deploy is rethrown as a new Error with the original message", async () => {
    stubAxios({ post: { [DEPLOY_URL]: rejection(new Error("target unreachable")) } });

    await expect(deployWorkspace(PARAMS)).rejects.toThrow("target unreachable");
  });

  test("a rejection that is not an Error becomes an Error with the translated fallback", async () => {
    stubAxios({ post: { [DEPLOY_URL]: rejection("x") } });

    await expect(deployWorkspace(PARAMS)).rejects.toThrow(trans("environments.services_workspace_failedToDeployWorkspace"));
  });

  test("a failing marker transfer after a successful deploy fails the whole call", async () => {
    stubAxios({ post: { [DEPLOY_URL]: {}, [MANAGED_URL]: rejection(new Error("marker failed")) }, get: { [MANAGED_URL]: MANAGED_ROW } });
    mountMessages();
    silenceConsole("error");

    await expect(deployWorkspace(PARAMS)).rejects.toThrow("marker failed");
  });
});
