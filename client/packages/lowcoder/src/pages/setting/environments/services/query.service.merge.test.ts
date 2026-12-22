import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import {
  ENVIRONMENT_API_KEY,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  mountMessages,
  silenceConsole,
  stubResponseStatus,
  TARGET_ENVIRONMENT_ID,
  WORKSPACE_ID,
} from "test/environments/environments.test.helpers";
import { deployQuery, getMergedWorkspaceQueries } from "./query.service";

// The failure logging of getMergedWorkspaceQueries is covered by query.service.test.ts (it mocks the two services it calls);
// this file runs the real services against the HTTP boundary.

const QUERIES_URL = `${ENVIRONMENT_API_URL}/api/library-queries/listByOrg`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const DEPLOY_URL = "/api/plugins/enterprise/qlQuery/deploy";
const NO_CONTENT_STATUS = 204;

const queryRow = (id: string, gid: string) => ({ id, gid, name: `Query ${id}`, organizationId: WORKSPACE_ID, createTime: 1, creatorName: "Ada" });
const managedRow = (objGid: string, objType: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType });
const bodyOf = (request: { body?: unknown }) => JSON.parse(String(request.body));

describe("getMergedWorkspaceQueries (real services)", () => {
  const call = () => getMergedWorkspaceQueries(WORKSPACE_ID, ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

  test("marks the queries whose gid is a managed QUERY object and computes the stats", async () => {
    const http = stubAxios({
      get: {
        [QUERIES_URL]: { data: [queryRow("1", "g1"), queryRow("2", "g2"), queryRow("3", "g3")], total: 3 },
        [MANAGED_LIST_URL]: { data: [managedRow("g1", "QUERY"), managedRow("g3", "QUERY")] },
      },
    });

    const result = await call();

    console.log("[query.service] merged", JSON.stringify(result.stats));
    expect(result.queries.map((query) => [query.id, query.managed])).toEqual([
      ["1", true],
      ["2", false],
      ["3", true],
    ]);
    expect(result.stats).toEqual({ total: 3, managed: 2, unmanaged: 1 });
    expect(http.callsTo("get", MANAGED_LIST_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID, objType: "QUERY" });
  });

  test("a query list without rows gives zero stats", async () => {
    stubAxios({ get: { [QUERIES_URL]: { data: [], total: 0 }, [MANAGED_LIST_URL]: { data: [] } } });

    const result = await call();

    expect(result).toEqual({ queries: [], stats: { total: 0, managed: 0, unmanaged: 0 } });
  });

  test("a failing managed-object lookup is not swallowed: the whole call fails with the original error", async () => {
    const original = new Error("managed list failed");
    stubAxios({ get: { [QUERIES_URL]: { data: [queryRow("1", "g1")], total: 1 }, [MANAGED_LIST_URL]: rejection(original) } });
    mountMessages();
    silenceConsole("error");

    await expect(call()).rejects.toBe(original);
  });
});

describe("deployQuery", () => {
  const PARAMS = { envId: ENVIRONMENT_ID, targetEnvId: TARGET_ENVIRONMENT_ID, queryId: "q-1", queryGid: "q-gid", deployCredential: true };

  test("deploys with the ids and the credential flag, copies the managed marker, and answers true", async () => {
    const http = stubAxios({
      post: { [DEPLOY_URL]: {}, [MANAGED_URL]: {} },
      get: { [MANAGED_URL]: { data: managedRow("q-gid", "QUERY") } },
    });

    await expect(deployQuery(PARAMS)).resolves.toBe(true);

    expect(http.callsTo("post", DEPLOY_URL)[0].params).toEqual({
      envId: ENVIRONMENT_ID,
      targetEnvId: TARGET_ENVIRONMENT_ID,
      queryId: "q-1",
      deployCredential: true,
    });
    expect(http.callsTo("get", MANAGED_URL)[0].params).toEqual({ objGid: "q-gid", environmentId: ENVIRONMENT_ID, objType: "QUERY" });
    expect(bodyOf(http.callsTo("post", MANAGED_URL)[0])).toEqual({
      objGid: "q-gid",
      environmentId: TARGET_ENVIRONMENT_ID,
      objType: "QUERY",
      managedId: "mid",
    });
  });

  test("a deploy that does not answer 200 answers false and transfers nothing", async () => {
    stubResponseStatus(NO_CONTENT_STATUS);
    const http = stubAxios({ post: { [DEPLOY_URL]: {} } });

    await expect(deployQuery(PARAMS)).resolves.toBe(false);

    expect(http.calls()).toHaveLength(1);
  });

  test("a failing deploy is logged and rethrown unchanged", async () => {
    const original = new Error("deploy failed");
    stubAxios({ post: { [DEPLOY_URL]: rejection(original) } });
    const log = silenceConsole("error");

    await expect(deployQuery(PARAMS)).rejects.toBe(original);

    expect(log).toHaveBeenCalledWith("Error deploying query:", original);
  });
});
