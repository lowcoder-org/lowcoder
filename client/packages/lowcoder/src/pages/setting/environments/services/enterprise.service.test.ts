import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { ENVIRONMENT_ID, mountMessages, stubResponseStatus } from "test/environments/environments.test.helpers";
import {
  connectManagedApp,
  connectManagedDataSource,
  connectManagedQuery,
  connectManagedWorkspace,
  getManagedApps,
  getManagedDataSources,
  getManagedQueries,
  getManagedWorkspaces,
  unconnectManagedApp,
  unconnectManagedDataSource,
  unconnectManagedQuery,
  unconnectManagedWorkspace,
} from "./enterprise.service";

const ORG_URL = "/api/plugins/enterprise/org";
const ORG_LIST_URL = `${ORG_URL}/list`;
const APP_URL = "/api/plugins/enterprise/app";
const APP_LIST_URL = `${APP_URL}/list`;
const DATASOURCE_URL = "/api/plugins/enterprise/datasource";
const QUERY_URL = "/api/plugins/enterprise/qlQuery";
const QUERY_LIST_URL = `${QUERY_URL}/list`;
const NO_CONTENT_STATUS = 204;

const bodyOf = (request: { body?: unknown }) => JSON.parse(String(request.body));
const t = (key: string) => trans(key);

describe("getManagedWorkspaces", () => {
  test("without an environment id it throws before any request", async () => {
    const http = stubAxios({});

    await expect(getManagedWorkspaces("")).rejects.toThrow(t("environments.services_enterprise_missingEnvironmentId"));

    expect(http.calls()).toEqual([]);
  });

  test("returns only the managed organisations of the environment", async () => {
    stubAxios({
      get: {
        [ORG_LIST_URL]: {
          data: [
            { orgGid: "a", environmentId: ENVIRONMENT_ID },
            { orgGid: "b", environmentId: "other" },
            { orgGid: "c", environmentId: ENVIRONMENT_ID },
          ],
        },
      },
    });

    const result = await getManagedWorkspaces(ENVIRONMENT_ID);

    expect(result.map((org) => org.orgGid)).toEqual(["a", "c"]);
  });

  test("a rejected request shows its message and is rethrown", async () => {
    const original = new Error("nope");
    stubAxios({ get: { [ORG_LIST_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(getManagedWorkspaces(ENVIRONMENT_ID)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("nope");
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ get: { [ORG_LIST_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(getManagedWorkspaces(ENVIRONMENT_ID)).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToFetchManagedWorkspaces"));
  });
});

describe("connectManagedWorkspace", () => {
  test.each([
    ["environment id", ["", "Sales", "gid"]],
    ["organisation name", [ENVIRONMENT_ID, "", "gid"]],
    ["organisation gid", [ENVIRONMENT_ID, "Sales", ""]],
  ])("a missing %s throws before any request", async (_name, args) => {
    const http = stubAxios({});

    await expect(connectManagedWorkspace(...(args as [string, string, string]))).rejects.toThrow(
      t("environments.services_enterprise_missingRequiredParamsToConnectOrg")
    );

    expect(http.calls()).toEqual([]);
  });

  test("posts the snake-case payload with the tags and returns the response data", async () => {
    const http = stubAxios({ post: { [ORG_URL]: { connected: true } } });

    const result = await connectManagedWorkspace(ENVIRONMENT_ID, "Sales", "gid-1", ["a", "b"]);

    expect(result).toEqual({ connected: true });
    expect(bodyOf(http.callsTo("post", ORG_URL)[0])).toEqual({ environment_id: ENVIRONMENT_ID, org_name: "Sales", org_tags: ["a", "b"], org_gid: "gid-1" });
  });

  test("the tags default to an empty list", async () => {
    const http = stubAxios({ post: { [ORG_URL]: {} } });

    await connectManagedWorkspace(ENVIRONMENT_ID, "Sales", "gid-1");

    expect(bodyOf(http.callsTo("post", ORG_URL)[0]).org_tags).toEqual([]);
  });

  test("a rejected request shows its message and is rethrown", async () => {
    const original = new Error("dup");
    stubAxios({ post: { [ORG_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(connectManagedWorkspace(ENVIRONMENT_ID, "Sales", "gid-1")).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("dup");
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ post: { [ORG_URL]: rejection(1) } });
    const messages = mountMessages();

    await expect(connectManagedWorkspace(ENVIRONMENT_ID, "Sales", "gid-1")).rejects.toBe(1);

    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToConnectOrg"));
  });
});

describe("unconnectManagedWorkspace", () => {
  test("without a gid it throws before any request", async () => {
    const http = stubAxios({});

    await expect(unconnectManagedWorkspace("")).rejects.toThrow(t("environments.services_enterprise_missingOrgGidToUnconnectWorkspace"));
    expect(http.calls()).toEqual([]);
  });

  test("deletes with the gid as a query parameter", async () => {
    const http = stubAxios({ delete: { [ORG_URL]: {} } });

    await expect(unconnectManagedWorkspace("gid-1")).resolves.toBeUndefined();

    expect(http.callsTo("delete", ORG_URL)[0].params).toEqual({ orgGid: "gid-1" });
  });

  test("a rejected request shows its message; a non-Error shows the translated fallback", async () => {
    stubAxios({ delete: { [ORG_URL]: rejection(new Error("locked")) } });
    const messages = mountMessages();
    await expect(unconnectManagedWorkspace("gid-1")).rejects.toThrow("locked");
    expect(messages.error).toHaveBeenLastCalledWith("locked");
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ delete: { [ORG_URL]: rejection("x") } });
    const messages = mountMessages();
    await expect(unconnectManagedWorkspace("gid-1")).rejects.toBe("x");
    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToUnconnectOrg"));
  });
});

describe("managed apps", () => {
  test("getManagedApps returns only the apps of the environment", async () => {
    stubAxios({ get: { [APP_LIST_URL]: { data: [{ id: 1, environmentId: ENVIRONMENT_ID }, { id: 2, environmentId: "other" }] } } });

    await expect(getManagedApps(ENVIRONMENT_ID)).resolves.toEqual([{ id: 1, environmentId: ENVIRONMENT_ID }]);
  });

  test("getManagedApps does not catch a failing request", async () => {
    const original = new Error("down");
    stubAxios({ get: { [APP_LIST_URL]: rejection(original) } });

    await expect(getManagedApps(ENVIRONMENT_ID)).rejects.toBe(original);
  });

  test("connectManagedApp posts the snake-case payload with default tags and returns the data", async () => {
    const http = stubAxios({ post: { [APP_URL]: { ok: 1 } } });

    await expect(connectManagedApp(ENVIRONMENT_ID, "Invoices", "app-gid")).resolves.toEqual({ ok: 1 });

    expect(bodyOf(http.callsTo("post", APP_URL)[0])).toEqual({ environment_id: ENVIRONMENT_ID, app_name: "Invoices", app_gid: "app-gid", app_tags: [] });
  });

  test("connectManagedApp forwards the given tags", async () => {
    const http = stubAxios({ post: { [APP_URL]: {} } });

    await connectManagedApp(ENVIRONMENT_ID, "Invoices", "app-gid", ["x"]);

    expect(bodyOf(http.callsTo("post", APP_URL)[0]).app_tags).toEqual(["x"]);
  });

  test("connectManagedApp failures show the message or the translated fallback and are rethrown", async () => {
    stubAxios({ post: { [APP_URL]: rejection(new Error("bad")) } });
    const messages = mountMessages();
    await expect(connectManagedApp(ENVIRONMENT_ID, "a", "g")).rejects.toThrow("bad");
    expect(messages.error).toHaveBeenLastCalledWith("bad");
  });

  test("connectManagedApp with a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ post: { [APP_URL]: rejection("x") } });
    const messages = mountMessages();
    await expect(connectManagedApp(ENVIRONMENT_ID, "a", "g")).rejects.toBe("x");
    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToConnectApp"));
  });

  test("unconnectManagedApp deletes with the gid as a query parameter", async () => {
    const http = stubAxios({ delete: { [APP_URL]: {} } });

    await unconnectManagedApp("app-gid");

    expect(http.callsTo("delete", APP_URL)[0].params).toEqual({ appGid: "app-gid" });
  });

  test("unconnectManagedApp failures show the message or the translated fallback", async () => {
    stubAxios({ delete: { [APP_URL]: rejection(new Error("busy")) } });
    const messages = mountMessages();
    await expect(unconnectManagedApp("g")).rejects.toThrow("busy");
    expect(messages.error).toHaveBeenLastCalledWith("busy");
  });

  test("unconnectManagedApp with a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ delete: { [APP_URL]: rejection(7) } });
    const messages = mountMessages();
    await expect(unconnectManagedApp("g")).rejects.toBe(7);
    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToUnconnectApp"));
  });
});

describe("managed data sources", () => {
  const LIST_URL = `${DATASOURCE_URL}/list?environmentId=${ENVIRONMENT_ID}`;

  test("getManagedDataSources returns the data array, or an empty list without one", async () => {
    stubAxios({ get: { [LIST_URL]: { data: [{ id: "d" }] } } });
    await expect(getManagedDataSources(ENVIRONMENT_ID)).resolves.toEqual([{ id: "d" }]);
  });

  test("getManagedDataSources gives an empty list when the body has no data", async () => {
    stubAxios({ get: { [LIST_URL]: {} } });
    await expect(getManagedDataSources(ENVIRONMENT_ID)).resolves.toEqual([]);
  });

  test("getManagedDataSources failures show the message or the translated fallback", async () => {
    stubAxios({ get: { [LIST_URL]: rejection(new Error("slow")) } });
    const messages = mountMessages();
    await expect(getManagedDataSources(ENVIRONMENT_ID)).rejects.toThrow("slow");
    expect(messages.error).toHaveBeenLastCalledWith("slow");
  });

  test("getManagedDataSources with a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ get: { [LIST_URL]: rejection("x") } });
    const messages = mountMessages();
    await expect(getManagedDataSources(ENVIRONMENT_ID)).rejects.toBe("x");
    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToFetchDataSources"));
  });

  test("connectManagedDataSource posts the snake-case payload", async () => {
    const http = stubAxios({ post: { [DATASOURCE_URL]: {} } });

    await expect(connectManagedDataSource(ENVIRONMENT_ID, "Orders", "ds-gid")).resolves.toBeUndefined();

    expect(bodyOf(http.callsTo("post", DATASOURCE_URL)[0])).toEqual({ environment_id: ENVIRONMENT_ID, name: "Orders", datasource_gid: "ds-gid" });
  });

  test("connectManagedDataSource failures show the message or the translated fallback", async () => {
    stubAxios({ post: { [DATASOURCE_URL]: rejection(new Error("exists")) } });
    const messages = mountMessages();
    await expect(connectManagedDataSource(ENVIRONMENT_ID, "n", "g")).rejects.toThrow("exists");
    expect(messages.error).toHaveBeenLastCalledWith("exists");
  });

  test("connectManagedDataSource with a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ post: { [DATASOURCE_URL]: rejection("x") } });
    const messages = mountMessages();
    await expect(connectManagedDataSource(ENVIRONMENT_ID, "n", "g")).rejects.toBe("x");
    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToDeployDataSource"));
  });

  test("unconnectManagedDataSource deletes with the gid in the URL", async () => {
    const http = stubAxios({ delete: { [`${DATASOURCE_URL}?datasourceGid=ds-gid`]: {} } });

    await expect(unconnectManagedDataSource("ds-gid")).resolves.toBeUndefined();

    expect(http.calls()).toHaveLength(1);
  });

  test("unconnectManagedDataSource failures show the message or the translated fallback", async () => {
    stubAxios({ delete: { [`${DATASOURCE_URL}?datasourceGid=g`]: rejection(new Error("in use")) } });
    const messages = mountMessages();
    await expect(unconnectManagedDataSource("g")).rejects.toThrow("in use");
    expect(messages.error).toHaveBeenLastCalledWith("in use");
  });

  test("unconnectManagedDataSource with a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ delete: { [`${DATASOURCE_URL}?datasourceGid=g`]: rejection("x") } });
    const messages = mountMessages();
    await expect(unconnectManagedDataSource("g")).rejects.toBe("x");
    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToDisconnectManagedDataSource"));
  });
});

describe("managed queries", () => {
  test("getManagedQueries without an environment id shows the error and throws, without a request", async () => {
    const http = stubAxios({});
    const messages = mountMessages();
    const message = t("environments.services_enterprise_environmentIdRequired");

    await expect(getManagedQueries("")).rejects.toThrow(message);

    expect(http.calls()).toEqual([]);
    expect(messages.error).toHaveBeenCalledWith(message);
  });

  test("getManagedQueries maps the rows to queries marked as managed", async () => {
    const http = stubAxios({
      get: {
        [QUERY_LIST_URL]: {
          data: [
            { id: "i1", qlQueryGid: "g1", qlQueryName: "One", orgId: "o", libraryQueryDSL: { query: 1 }, createTime: 5, creatorName: "Ada" },
            { qlQueryId: "i2", qlQueryGid: "g2", qlQueryName: "Two", orgId: "o", createTime: 6 },
          ],
        },
      },
    });

    const result = await getManagedQueries(ENVIRONMENT_ID);

    console.log("[enterprise.service] managed queries", JSON.stringify(result));
    expect(http.callsTo("get", QUERY_LIST_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID });
    expect(result).toEqual([
      { id: "i1", gid: "g1", name: "One", organizationId: "o", libraryQueryDSL: { query: 1 }, createTime: 5, creatorName: "Ada", managed: true },
      { id: "i2", gid: "g2", name: "Two", organizationId: "o", libraryQueryDSL: {}, createTime: 6, creatorName: "", managed: true },
    ]);
  });

  test.each([
    ["no data", {}],
    ["a data value that is not an array", { data: { not: "array" } }],
  ])("getManagedQueries with %s gives an empty list", async (_name, body) => {
    stubAxios({ get: { [QUERY_LIST_URL]: body } });

    await expect(getManagedQueries(ENVIRONMENT_ID)).resolves.toEqual([]);
  });

  test("getManagedQueries failures show the message or the translated fallback", async () => {
    stubAxios({ get: { [QUERY_LIST_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(getManagedQueries(ENVIRONMENT_ID)).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToFetchQueries"));
  });

  test.each([
    ["environment id", ["", "Q", "gid"]],
    ["query gid", [ENVIRONMENT_ID, "Q", ""]],
  ])("connectManagedQuery without a %s shows the error and throws, without a request", async (_name, args) => {
    const http = stubAxios({});
    const messages = mountMessages();
    const message = t("environments.services_enterprise_environmentIdAndQueryGidRequired");

    await expect(connectManagedQuery(...(args as [string, string, string]))).rejects.toThrow(message);

    expect(http.calls()).toEqual([]);
    expect(messages.error).toHaveBeenCalledWith(message);
  });

  test("connectManagedQuery posts the payload and answers true for a 200", async () => {
    const http = stubAxios({ post: { [QUERY_URL]: {} } });

    await expect(connectManagedQuery(ENVIRONMENT_ID, "Q", "gid")).resolves.toBe(true);

    expect(bodyOf(http.callsTo("post", QUERY_URL)[0])).toEqual({
      environment_id: ENVIRONMENT_ID,
      ql_query_name: "Q",
      ql_query_tags: [],
      ql_query_gid: "gid",
    });
  });

  test("connectManagedQuery answers false for any other success status", async () => {
    stubResponseStatus(NO_CONTENT_STATUS);
    stubAxios({ post: { [QUERY_URL]: {} } });

    await expect(connectManagedQuery(ENVIRONMENT_ID, "Q", "gid")).resolves.toBe(false);
  });

  test("connectManagedQuery with a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ post: { [QUERY_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(connectManagedQuery(ENVIRONMENT_ID, "Q", "gid")).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToDeployQuery"));
  });

  test("unconnectManagedQuery without a gid shows the error and throws, without a request", async () => {
    const http = stubAxios({});
    const messages = mountMessages();
    const message = t("environments.services_enterprise_queryGidRequired");

    await expect(unconnectManagedQuery("")).rejects.toThrow(message);

    expect(http.calls()).toEqual([]);
    expect(messages.error).toHaveBeenCalledWith(message);
  });

  test("unconnectManagedQuery deletes with the gid as a query parameter and answers true for a 200", async () => {
    const http = stubAxios({ delete: { [QUERY_URL]: {} } });

    await expect(unconnectManagedQuery("gid")).resolves.toBe(true);

    expect(http.callsTo("delete", QUERY_URL)[0].params).toEqual({ qlQueryGid: "gid" });
  });

  test("unconnectManagedQuery answers false for any other success status", async () => {
    stubResponseStatus(NO_CONTENT_STATUS);
    stubAxios({ delete: { [QUERY_URL]: {} } });

    await expect(unconnectManagedQuery("gid")).resolves.toBe(false);
  });

  test("unconnectManagedQuery with a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ delete: { [QUERY_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(unconnectManagedQuery("gid")).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(t("environments.services_enterprise_failedToDisconnectQuery"));
  });
});
