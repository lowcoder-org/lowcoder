import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import {
  ENVIRONMENT_API_KEY,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeDataSource,
  mountMessages,
  silenceConsole,
  stubResponseStatus,
  TARGET_ENVIRONMENT_ID,
  WORKSPACE_ID,
} from "test/environments/environments.test.helpers";
import { ManagedObject, ManagedObjectType } from "./managed-objects.service";
import {
  calculateDataSourceStats,
  deployDataSource,
  getMergedDataSources,
  getMergedWorkspaceDataSources,
  getWorkspaceDataSources,
} from "./datasources.service";

const LIST_URL = `${ENVIRONMENT_API_URL}/api/datasources/listByOrg`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const DEPLOY_URL = "/api/plugins/enterprise/datasource/deploy";
const NO_CONTENT_STATUS = 204;
const BEARER = { Authorization: `Bearer ${ENVIRONMENT_API_KEY}` };

const withMeta = (overrides = {}) => ({ datasource: makeDataSource(overrides), edit: true, creatorName: "Ada" });
const managed = (objGid: string, objType: ManagedObjectType): ManagedObject => ({
  id: "m",
  managedId: "mid",
  objGid,
  environmentId: ENVIRONMENT_ID,
  objType,
});
const bodyOf = (request: { body?: unknown }) => JSON.parse(String(request.body));

describe("getWorkspaceDataSources", () => {
  test.each([
    ["workspace id", ["", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL], "environments.services_datasources_workspaceIdRequired"],
    ["API key", [WORKSPACE_ID, "", ENVIRONMENT_API_URL], "environments.services_datasources_apiKeyRequiredToFetchDataSources"],
    ["API service URL", [WORKSPACE_ID, ENVIRONMENT_API_KEY, ""], "environments.services_datasources_apiServiceUrlRequiredToFetchDataSources"],
  ])("a missing %s shows the translated error and throws, without a request", async (_name, args, key) => {
    const http = stubAxios({});
    const messages = mountMessages();

    await expect(getWorkspaceDataSources(...(args as [string, string, string]))).rejects.toThrow(trans(key));

    expect(http.calls()).toEqual([]);
    expect(messages.error).toHaveBeenCalledWith(trans(key));
  });

  test("returns the data, asking for the organisation with the bearer key", async () => {
    const rows = [withMeta()];
    const http = stubAxios({ get: { [LIST_URL]: { data: rows } } });

    await expect(getWorkspaceDataSources(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toEqual(rows);

    expect(http.callsTo("get", LIST_URL)[0].params).toEqual({ orgId: WORKSPACE_ID });
    expect(http.callsTo("get", LIST_URL)[0].config?.headers).toMatchObject(BEARER);
  });

  test("an empty response body gives no data sources", async () => {
    stubAxios({ get: { [LIST_URL]: null } });

    await expect(getWorkspaceDataSources(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toEqual([]);
  });

  test("a failure shows its message; a non-Error shows the translated fallback", async () => {
    stubAxios({ get: { [LIST_URL]: rejection(new Error("slow")) } });
    const messages = mountMessages();
    await expect(getWorkspaceDataSources(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toThrow("slow");
    expect(messages.error).toHaveBeenLastCalledWith("slow");
  });

  test("a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ get: { [LIST_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(getWorkspaceDataSources(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(trans("environments.services_datasources_failedToFetchDataSources"));
  });
});

describe("getMergedDataSources", () => {
  test("marks a data source managed only for a DATASOURCE object with the same gid", () => {
    const rows = [withMeta({ id: "1", gid: "g1" }), withMeta({ id: "2", gid: "g2" }), withMeta({ id: "3", gid: "g3" })];

    const merged = getMergedDataSources(rows, [managed("g1", ManagedObjectType.DATASOURCE), managed("g2", ManagedObjectType.APP)]);

    expect(merged.map((ds) => [ds.id, ds.managed])).toEqual([
      ["1", true],
      ["2", false],
      ["3", false],
    ]);
  });

  test("keeps the fields of the data source and drops the wrapper", () => {
    const [merged] = getMergedDataSources([withMeta({ name: "Orders DB" })], []);

    expect(merged.name).toBe("Orders DB");
    expect(merged).not.toHaveProperty("datasource");
    expect(merged).not.toHaveProperty("creatorName");
  });
});

describe("calculateDataSourceStats", () => {
  test("counts the total, the distinct types and the managed share", () => {
    const stats = calculateDataSourceStats([
      makeDataSource({ type: "postgres", managed: true }),
      makeDataSource({ type: "postgres" }),
      makeDataSource({ type: "mysql", managed: true }),
    ]);

    expect(stats).toEqual({ total: 3, types: 2, managed: 2, unmanaged: 1 });
  });

  test("an empty list is all zeros", () => {
    expect(calculateDataSourceStats([])).toEqual({ total: 0, types: 0, managed: 0, unmanaged: 0 });
  });
});

describe("getMergedWorkspaceDataSources", () => {
  const call = () => getMergedWorkspaceDataSources(WORKSPACE_ID, ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

  test("merges the workspace data sources with the managed DATASOURCE objects and computes the stats", async () => {
    const http = stubAxios({
      get: {
        [LIST_URL]: { data: [withMeta({ id: "1", gid: "g1", type: "postgres" }), withMeta({ id: "2", gid: "g2", type: "mysql" })] },
        [MANAGED_LIST_URL]: { data: [managed("g2", ManagedObjectType.DATASOURCE)] },
      },
    });

    const result = await call();

    expect(result.dataSources.map((ds) => [ds.id, ds.managed])).toEqual([
      ["1", false],
      ["2", true],
    ]);
    expect(result.stats).toEqual({ total: 2, types: 2, managed: 1, unmanaged: 1 });
    expect(http.callsTo("get", MANAGED_LIST_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID, objType: "DATASOURCE" });
  });

  test("without data sources it answers an empty result and never asks for managed objects", async () => {
    const http = stubAxios({ get: { [LIST_URL]: { data: [] } } });

    await expect(call()).resolves.toEqual({ dataSources: [], stats: { total: 0, types: 0, managed: 0, unmanaged: 0 } });

    expect(http.callsTo("get", MANAGED_LIST_URL)).toEqual([]);
  });

  test("a failing managed-object lookup is logged and every data source stays unmanaged", async () => {
    stubAxios({ get: { [LIST_URL]: { data: [withMeta()] }, [MANAGED_LIST_URL]: rejection(new Error("boom")) } });
    mountMessages();
    const log = silenceConsole("error");

    const result = await call();

    expect(result.dataSources[0].managed).toBe(false);
    expect(result.stats.managed).toBe(0);
    expect(log).toHaveBeenCalledWith("Failed to fetch managed data sources:", expect.any(Error));
  });

  test("a failing data source request shows its message and is rethrown", async () => {
    const original = new Error("denied");
    stubAxios({ get: { [LIST_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(call()).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("denied");
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ get: { [LIST_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(call()).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(trans("environments.services_datasources_failedToFetchDataSources"));
  });
});

describe("deployDataSource", () => {
  const PARAMS = { envId: ENVIRONMENT_ID, targetEnvId: TARGET_ENVIRONMENT_ID, datasourceId: "ds-1", datasourceGid: "ds-gid", deployCredential: true };

  test("deploys with the ids and the credential flag, then copies the managed marker, and answers true", async () => {
    const http = stubAxios({
      post: { [DEPLOY_URL]: {}, [MANAGED_URL]: {} },
      get: { [MANAGED_URL]: { data: managed("ds-gid", ManagedObjectType.DATASOURCE) } },
    });

    await expect(deployDataSource(PARAMS)).resolves.toBe(true);

    expect(http.callsTo("post", DEPLOY_URL)[0].params).toEqual({
      envId: ENVIRONMENT_ID,
      targetEnvId: TARGET_ENVIRONMENT_ID,
      datasourceId: "ds-1",
      deployCredential: true,
    });
    expect(http.callsTo("get", MANAGED_URL)[0].params).toEqual({ objGid: "ds-gid", environmentId: ENVIRONMENT_ID, objType: "DATASOURCE" });
    expect(bodyOf(http.callsTo("post", MANAGED_URL)[0])).toEqual({
      objGid: "ds-gid",
      environmentId: TARGET_ENVIRONMENT_ID,
      objType: "DATASOURCE",
      managedId: "mid",
    });
  });

  test("a deploy that does not answer 200 answers false and transfers nothing", async () => {
    stubResponseStatus(NO_CONTENT_STATUS);
    const http = stubAxios({ post: { [DEPLOY_URL]: {} } });

    await expect(deployDataSource(PARAMS)).resolves.toBe(false);

    expect(http.calls()).toHaveLength(1);
  });

  test("a failing deploy shows its message and is rethrown", async () => {
    const original = new Error("target down");
    stubAxios({ post: { [DEPLOY_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(deployDataSource(PARAMS)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("target down");
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ post: { [DEPLOY_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(deployDataSource(PARAMS)).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(trans("environments.services_datasources_failedToDeployDataSource"));
  });
});
