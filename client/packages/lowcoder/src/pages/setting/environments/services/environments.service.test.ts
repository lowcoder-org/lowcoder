import { AxiosError } from "axios";
import { trans } from "i18n";
import { axiosError, failure, rejection, stubAxios } from "test/httpBoundary.test.helpers";
import {
  ENVIRONMENT_API_KEY,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeEnvironment,
  holdRequestsTo,
  makeWorkspace,
  mountMessages,
  silenceConsole,
  WORKSPACE_ID,
} from "test/environments/environments.test.helpers";
import {
  createEnvironment,
  fetchWorkspaceById,
  getEnvironmentById,
  getEnvironmentDeploymentId,
  getEnvironments,
  getEnvironmentsWithLicenseStatus,
  getEnvironmentUserGroups,
  getEnvironmentWorkspaces,
  getWorkspaceApps,
  getWorkspaceById,
  getWorkspaceDataSources,
  getWorkspaceQueries,
  updateEnvironment,
} from "./environments.service";
import { waitFor } from "@testing-library/react";

const ENVIRONMENTS_URL = "/api/plugins/enterprise/environments";
const LIST_URL = `${ENVIRONMENTS_URL}/list`;
const BY_ID_URL = `${ENVIRONMENTS_URL}?environmentId=${ENVIRONMENT_ID}`;
const LICENSE_URL = `${ENVIRONMENT_API_URL}/api/plugins/enterprise/license`;
const ME_URL = `${ENVIRONMENT_API_URL}/api/users/me`;
const GROUPS_URL = `${ENVIRONMENT_API_URL}/api/groups/list`;
const SWITCH_URL = `${ENVIRONMENT_API_URL}/api/organizations/switchOrganization/${WORKSPACE_ID}`;
const APPS_URL = `${ENVIRONMENT_API_URL}/api/applications/list`;
const DATASOURCES_URL = `${ENVIRONMENT_API_URL}/api/datasources/listByOrg`;
const QUERIES_URL = `${ENVIRONMENT_API_URL}/api/library-queries/listByOrg`;
const DEPLOYMENT_ID_URL = `${ENVIRONMENT_API_URL}/api/configs/deploymentId`;
const BEARER = { Authorization: `Bearer ${ENVIRONMENT_API_KEY}` };
const ACTIVE_LICENSE = { eeActive: true, remainingAPICalls: 10, eeLicenses: [{ uuid: "u", customerId: "c", customerName: "n", apiCallsLimit: 100 }] };

const FULL_ENVIRONMENT = makeEnvironment({
  environmentName: "Prod",
  environmentDescription: "desc",
  environmentIcon: "icon",
  environmentType: "PROD",
  environmentApikey: "k",
  environmentApiServiceUrl: "https://api",
  environmentFrontendUrl: "https://front",
  environmentNodeServiceUrl: "https://node",
  isMaster: true,
});

/** What the code puts on the wire for FULL_ENVIRONMENT: eight snake-case keys and the camel-case `isMaster`. */
const FULL_PAYLOAD = {
  environment_description: "desc",
  environment_icon: "icon",
  environment_name: "Prod",
  environment_apikey: "k",
  environment_type: "PROD",
  environment_api_service_url: "https://api",
  environment_frontend_url: "https://front",
  environment_node_service_url: "https://node",
  isMaster: true,
};
const EMPTY_PAYLOAD = {
  environment_description: "",
  environment_icon: "",
  environment_name: "",
  environment_apikey: "",
  environment_type: "",
  environment_api_service_url: "",
  environment_frontend_url: "",
  environment_node_service_url: "",
  isMaster: false,
};

const bodyOf = (request: { body?: unknown }) => JSON.parse(String(request.body));
const messageOf = (key: string) => trans(key);

describe("updateEnvironment", () => {
  test("without an environment id it throws the translated error before any request or message", async () => {
    const http = stubAxios({});
    const messages = mountMessages();

    await expect(updateEnvironment("", FULL_ENVIRONMENT)).rejects.toThrow(messageOf("environments.services_environments_missingEnvironmentId"));

    expect(http.calls()).toEqual([]);
    expect(messages.error).not.toHaveBeenCalled();
  });

  test("puts the mapped payload with the id as a query parameter and returns the response data", async () => {
    const updated = makeEnvironment({ environmentName: "Prod" });
    const http = stubAxios({ put: { [ENVIRONMENTS_URL]: updated } });
    mountMessages();

    const result = await updateEnvironment(ENVIRONMENT_ID, FULL_ENVIRONMENT);

    const [request] = http.callsTo("put", ENVIRONMENTS_URL);
    console.log("[environments.service] update payload", request.body, JSON.stringify(request.params));
    expect(result).toEqual(updated);
    expect(bodyOf(request)).toEqual(FULL_PAYLOAD);
    expect(request.params).toEqual({ environmentId: ENVIRONMENT_ID });
  });

  test("every missing field falls back to an empty string and isMaster to false", async () => {
    const http = stubAxios({ put: { [ENVIRONMENTS_URL]: {} } });
    mountMessages();

    await updateEnvironment(ENVIRONMENT_ID, {});

    expect(bodyOf(http.callsTo("put", ENVIRONMENTS_URL)[0])).toEqual(EMPTY_PAYLOAD);
  });

  test("a rejected request shows the error message and rethrows the original error", async () => {
    const original = new Error("server says no");
    stubAxios({ put: { [ENVIRONMENTS_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(updateEnvironment(ENVIRONMENT_ID, FULL_ENVIRONMENT)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledTimes(1);
    expect(messages.error).toHaveBeenCalledWith("server says no");
  });

  test("a rejection that is not an Error shows the translated fallback and is rethrown as it is", async () => {
    stubAxios({ put: { [ENVIRONMENTS_URL]: rejection("plain text") } });
    const messages = mountMessages();

    await expect(updateEnvironment(ENVIRONMENT_ID, FULL_ENVIRONMENT)).rejects.toBe("plain text");

    expect(messages.error).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToUpdateEnvironment"));
  });
});

describe("createEnvironment", () => {
  test("posts the mapped payload, announces success and returns the created environment", async () => {
    const created = makeEnvironment({ environmentId: "new" });
    const http = stubAxios({ post: { [ENVIRONMENTS_URL]: created } });
    const messages = mountMessages();

    const result = await createEnvironment(FULL_ENVIRONMENT);

    expect(result).toEqual(created);
    expect(bodyOf(http.callsTo("post", ENVIRONMENTS_URL)[0])).toEqual(FULL_PAYLOAD);
    expect(messages.success).toHaveBeenCalledWith(messageOf("environments.services_environments_environmentCreatedSuccessfully"));
    expect(messages.error).not.toHaveBeenCalled();
  });

  test("an empty payload is filled with the same defaults as an update", async () => {
    const http = stubAxios({ post: { [ENVIRONMENTS_URL]: { environmentId: "x" } } });
    mountMessages();

    await createEnvironment({});

    expect(bodyOf(http.callsTo("post", ENVIRONMENTS_URL)[0])).toEqual(EMPTY_PAYLOAD);
  });

  test("a response without data is a failure: error message shown and the translated error thrown", async () => {
    stubAxios({ post: { [ENVIRONMENTS_URL]: null } });
    const messages = mountMessages();
    const failedMessage = messageOf("environments.services_environments_failedToCreateEnvironment");

    await expect(createEnvironment(FULL_ENVIRONMENT)).rejects.toThrow(failedMessage);

    expect(messages.error).toHaveBeenCalledWith(failedMessage);
    expect(messages.success).not.toHaveBeenCalled();
  });

  test("a rejected request shows its message and rethrows it", async () => {
    const original = new Error("conflict");
    stubAxios({ post: { [ENVIRONMENTS_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(createEnvironment(FULL_ENVIRONMENT)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("conflict");
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ post: { [ENVIRONMENTS_URL]: rejection(42) } });
    const messages = mountMessages();

    await expect(createEnvironment(FULL_ENVIRONMENT)).rejects.toBe(42);

    expect(messages.error).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToCreateEnvironment"));
  });
});

describe("getEnvironments", () => {
  test("returns the data array of the response body", async () => {
    const list = [makeEnvironment(), makeEnvironment({ environmentId: "b" })];
    stubAxios({ get: { [LIST_URL]: { data: list } } });

    await expect(getEnvironments()).resolves.toEqual(list);
  });

  test("a body without data gives an empty list", async () => {
    stubAxios({ get: { [LIST_URL]: {} } });

    await expect(getEnvironments()).resolves.toEqual([]);
  });

  test("a rejected request is logged by message and rethrown", async () => {
    const original = new Error("down");
    stubAxios({ get: { [LIST_URL]: rejection(original) } });
    const log = silenceConsole("error");

    await expect(getEnvironments()).rejects.toBe(original);

    expect(log).toHaveBeenCalledWith("down");
  });

  test("a rejection that is not an Error logs the translated fallback", async () => {
    stubAxios({ get: { [LIST_URL]: rejection(undefined) } });
    const log = silenceConsole("error");

    await expect(getEnvironments()).rejects.toBeUndefined();

    expect(log).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToFetchEnvironments"));
  });
});

describe("getEnvironmentById", () => {
  test("a licensed environment gets the license verdict and details", async () => {
    const env = makeEnvironment({ environmentApiServiceUrl: ENVIRONMENT_API_URL });
    const http = stubAxios({ get: { [BY_ID_URL]: { data: env }, [LICENSE_URL]: ACTIVE_LICENSE } });

    const result = await getEnvironmentById(ENVIRONMENT_ID);

    console.log("[environments.service] by id", JSON.stringify(result));
    expect(result).toMatchObject({
      environmentId: ENVIRONMENT_ID,
      isLicensed: true,
      licenseStatus: "licensed",
      licenseError: undefined,
    });
    expect(result.licenseDetails).toMatchObject({ eeActive: true, remainingAPICalls: 10, totalAPICallsLimit: 100, apiCallsUsage: 90 });
    expect(http.callsTo("get", LICENSE_URL)[0].config?.headers).toMatchObject({ Authorization: `Bearer ${env.environmentApikey}` });
  });

  test("a license service that fails gives status 'unlicensed' with the translated reason", async () => {
    stubAxios({ get: { [BY_ID_URL]: { data: makeEnvironment() }, [LICENSE_URL]: failure(axiosError(404)) } });

    const result = await getEnvironmentById(ENVIRONMENT_ID);

    expect(result).toMatchObject({
      isLicensed: false,
      licenseStatus: "unlicensed",
      licenseError: messageOf("environments.services_license_licenseServiceNotAvailable"),
    });
    expect(result.licenseDetails).toBeUndefined();
  });

  test("an environment without an API service URL is status 'error' and no license request is made", async () => {
    const http = stubAxios({ get: { [BY_ID_URL]: { data: makeEnvironment({ environmentApiServiceUrl: "" }) } } });

    const result = await getEnvironmentById(ENVIRONMENT_ID);

    expect(result).toMatchObject({
      isLicensed: false,
      licenseStatus: "error",
      licenseError: messageOf("environments.services_environments_apiServiceUrlNotConfigured"),
    });
    expect(http.calls().map((call) => call.url)).toEqual([BY_ID_URL]);
  });

  test("a body without an environment is reported through the license catch as status 'error'", async () => {
    stubAxios({ get: { [BY_ID_URL]: {} } });

    const result = await getEnvironmentById(ENVIRONMENT_ID);

    expect(result.licenseStatus).toBe("error");
    expect(result.isLicensed).toBe(false);
    expect(typeof result.licenseError).toBe("string");
  });

  test("an empty response body throws the translated error and logs it", async () => {
    stubAxios({ get: { [BY_ID_URL]: null } });
    const log = silenceConsole("error");
    const message = messageOf("environments.services_environments_failedToFetchEnvironment");

    await expect(getEnvironmentById(ENVIRONMENT_ID)).rejects.toThrow(message);

    expect(log).toHaveBeenCalledWith(message);
  });

  test("a rejected request is logged and rethrown; a non-Error rejection logs the translated fallback", async () => {
    const original = new Error("gone");
    stubAxios({ get: { [BY_ID_URL]: rejection(original) } });
    const log = silenceConsole("error");

    await expect(getEnvironmentById(ENVIRONMENT_ID)).rejects.toBe(original);
    expect(log).toHaveBeenLastCalledWith("gone");
  });

  test("a rejection that is not an Error logs the translated fallback", async () => {
    stubAxios({ get: { [BY_ID_URL]: rejection("nope") } });
    const log = silenceConsole("error");

    await expect(getEnvironmentById(ENVIRONMENT_ID)).rejects.toBe("nope");
    expect(log).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToFetchEnvironment"));
  });
});

describe("getEnvironmentWorkspaces", () => {
  const userData = (orgAndRoles: unknown) => ({ success: true, data: { orgAndRoles } });

  test.each([
    ["environment id", ["", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL], "environments.services_environments_environmentIdRequired"],
    ["API key", [ENVIRONMENT_ID, "", ENVIRONMENT_API_URL], "environments.services_environments_apiKeyRequiredForWorkspaces"],
    ["API service URL", [ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ""], "environments.services_environments_apiServiceUrlRequiredForWorkspaces"],
  ])("a missing %s throws its own translated error and sends nothing", async (_name, args, key) => {
    const http = stubAxios({});
    const log = silenceConsole("error");

    await expect(getEnvironmentWorkspaces(...(args as [string, string, string]))).rejects.toThrow(messageOf(key));

    expect(http.calls()).toEqual([]);
    expect(log).toHaveBeenCalledWith(messageOf(key));
  });

  test("maps every organisation of the user to a workspace and sends the bearer key", async () => {
    const http = stubAxios({
      get: {
        [ME_URL]: userData([
          { role: "admin", org: { id: "o1", name: "One", createTime: 5, state: "ACTIVE", gid: "g1", createdBy: "u", isAutoGeneratedOrganization: true, logoUrl: "logo" } },
          { role: "member", org: { id: "o2", name: "Two", createTime: 6, state: "INACTIVE", gid: "g2", createdBy: "v" } },
        ]),
      },
    });

    const result = await getEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    console.log("[environments.service] workspaces", JSON.stringify(result));
    expect(result).toEqual([
      { id: "o1", name: "One", role: "admin", creationDate: 5, status: "ACTIVE", gid: "g1", createdBy: "u", isAutoGeneratedOrganization: true, logoUrl: "logo" },
      { id: "o2", name: "Two", role: "member", creationDate: 6, status: "INACTIVE", gid: "g2", createdBy: "v", isAutoGeneratedOrganization: undefined, logoUrl: "" },
    ]);
    expect(http.callsTo("get", ME_URL)[0].config?.headers).toMatchObject(BEARER);
  });

  test("a user without an organisation array has no workspaces", async () => {
    stubAxios({ get: { [ME_URL]: userData(undefined) } });

    await expect(getEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toEqual([]);
  });

  test("an unsuccessful response throws the server message", async () => {
    stubAxios({ get: { [ME_URL]: { success: false, message: "token expired" } } });
    silenceConsole("error");

    await expect(getEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toThrow("token expired");
  });

  test("an unsuccessful response without a message throws the translated fallback", async () => {
    stubAxios({ get: { [ME_URL]: { success: false } } });
    silenceConsole("error");

    await expect(getEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toThrow(
      messageOf("environments.services_environments_failedToFetchWorkspaces")
    );
  });

  test("a rejected request that is not an Error logs the translated fallback and is rethrown", async () => {
    stubAxios({ get: { [ME_URL]: rejection("offline") } });
    const log = silenceConsole("error");

    await expect(getEnvironmentWorkspaces(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe("offline");
    expect(log).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToFetchWorkspaces"));
  });
});

describe("getEnvironmentUserGroups", () => {
  test.each([
    ["environment id", ["", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL], "environments.services_environments_environmentIdRequired"],
    ["API key", [ENVIRONMENT_ID, "", ENVIRONMENT_API_URL], "environments.services_environments_apiKeyRequiredForUserGroups"],
    ["API service URL", [ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ""], "environments.services_environments_apiServiceUrlRequiredForUserGroups"],
  ])("a missing %s throws its own translated error", async (_name, args, key) => {
    stubAxios({});
    silenceConsole("error");

    await expect(getEnvironmentUserGroups(...(args as [string, string, string]))).rejects.toThrow(messageOf(key));
  });

  test("returns the group list of the response and sends the bearer key", async () => {
    const groups = [{ groupId: "g" }];
    const http = stubAxios({ get: { [GROUPS_URL]: { data: groups } } });

    const result = await getEnvironmentUserGroups(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    expect(result).toEqual(groups);
    expect(http.callsTo("get", GROUPS_URL)[0].config?.headers).toMatchObject(BEARER);
  });

  test("a body without a data array gives an empty list", async () => {
    stubAxios({ get: { [GROUPS_URL]: {} } });

    await expect(getEnvironmentUserGroups(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toEqual([]);
  });

  test("an empty response body throws the translated error", async () => {
    stubAxios({ get: { [GROUPS_URL]: null } });
    const log = silenceConsole("error");
    const message = messageOf("environments.services_environments_failedToFetchUserGroups");

    await expect(getEnvironmentUserGroups(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toThrow(message);
    expect(log).toHaveBeenCalledWith(message);
  });

  test("a rejected request that is not an Error logs the translated fallback", async () => {
    stubAxios({ get: { [GROUPS_URL]: rejection(0) } });
    const log = silenceConsole("error");

    await expect(getEnvironmentUserGroups(ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe(0);
    expect(log).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToFetchUserGroups"));
  });
});

describe("getWorkspaceById", () => {
  const workspaces = [makeWorkspace({ id: "a" }), makeWorkspace({ id: "b", name: "B" })];

  test("finds the workspace with the id", () => {
    expect(getWorkspaceById(workspaces, "b")).toBe(workspaces[1]);
  });

  test("an unknown id gives null", () => {
    expect(getWorkspaceById(workspaces, "zzz")).toBeNull();
  });

  test.each([
    ["no workspace list", undefined as unknown as never[], "a"],
    ["no id", workspaces, ""],
  ])("%s gives null", (_name, list, id) => {
    expect(getWorkspaceById(list, id)).toBeNull();
  });
});

describe("fetchWorkspaceById", () => {
  test("loads the workspaces of the environment and returns the one asked for", async () => {
    stubAxios({
      get: {
        [ME_URL]: {
          success: true,
          data: {
            orgAndRoles: [
              { role: "admin", org: { id: "o1", name: "One", state: "ACTIVE", gid: "g1" } },
              { role: "admin", org: { id: "o2", name: "Two", state: "ACTIVE", gid: "g2" } },
            ],
          },
        },
      },
    });

    const result = await fetchWorkspaceById(ENVIRONMENT_ID, "o2", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    expect(result).toMatchObject({ id: "o2", name: "Two", gid: "g2" });
  });

  test("a workspace that is not in the list gives null", async () => {
    stubAxios({ get: { [ME_URL]: { success: true, data: { orgAndRoles: [] } } } });

    await expect(fetchWorkspaceById(ENVIRONMENT_ID, "o9", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toBeNull();
  });

  test("a failure while loading is rethrown unchanged", async () => {
    const original = new Error("down");
    stubAxios({ get: { [ME_URL]: rejection(original) } });
    silenceConsole("error");

    await expect(fetchWorkspaceById(ENVIRONMENT_ID, "o1", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe(original);
  });
});

describe("getWorkspaceApps", () => {
  test.each([
    ["workspace id", ["", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL], "environments.services_environments_workspaceIdRequired"],
    ["API key", [WORKSPACE_ID, "", ENVIRONMENT_API_URL], "environments.services_environments_apiKeyRequiredForApps"],
    ["API service URL", [WORKSPACE_ID, ENVIRONMENT_API_KEY, ""], "environments.services_environments_apiServiceUrlRequiredForApps"],
  ])("a missing %s throws its own translated error", async (_name, args, key) => {
    const http = stubAxios({});
    silenceConsole("error");

    await expect(getWorkspaceApps(...(args as [string, string, string]))).rejects.toThrow(messageOf(key));
    expect(http.calls()).toEqual([]);
  });

  test("switches to the workspace first, then lists the apps without DELETED ones", async () => {
    const apps = [
      { applicationId: "a", applicationStatus: "NORMAL" },
      { applicationId: "b", applicationStatus: "DELETED" },
      { applicationId: "c", applicationStatus: "RECYCLED" },
    ];
    const http = stubAxios({ put: { [SWITCH_URL]: {} }, get: { [APPS_URL]: { data: apps } } });

    const result = await getWorkspaceApps(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    console.log("[environments.service] app calls", http.calls().map((call) => `${call.method} ${call.url}`).join(", "));
    expect(http.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`put ${SWITCH_URL}`, `get ${APPS_URL}`]);
    expect(http.callsTo("put", SWITCH_URL)[0].config?.headers).toMatchObject(BEARER);
    expect(http.callsTo("get", APPS_URL)[0].params).toEqual({ withContainerSize: false });
    expect(result.map((app) => app.applicationId)).toEqual(["a", "c"]);
  });

  test("a response without data gives no apps", async () => {
    stubAxios({ put: { [SWITCH_URL]: {} }, get: { [APPS_URL]: {} } });

    await expect(getWorkspaceApps(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toEqual([]);
  });

  test("an empty response body gives no apps", async () => {
    stubAxios({ put: { [SWITCH_URL]: {} }, get: { [APPS_URL]: null } });

    await expect(getWorkspaceApps(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toEqual([]);
  });

  test("a failing switch stops before the list request and is logged and rethrown", async () => {
    const original = new Error("forbidden");
    const http = stubAxios({ put: { [SWITCH_URL]: rejection(original) }, get: { [APPS_URL]: { data: [] } } });
    const log = silenceConsole("error");

    await expect(getWorkspaceApps(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe(original);

    expect(http.callsTo("get", APPS_URL)).toEqual([]);
    expect(log).toHaveBeenCalledWith("forbidden");
  });

  test("a rejection that is not an Error logs the translated fallback", async () => {
    stubAxios({ put: { [SWITCH_URL]: rejection("x") } });
    const log = silenceConsole("error");

    await expect(getWorkspaceApps(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe("x");
    expect(log).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToFetchWorkspaceApps"));
  });
});

describe("getWorkspaceDataSources", () => {
  test.each([
    ["workspace id", ["", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL], "environments.services_environments_workspaceIdRequired"],
    ["API key", [WORKSPACE_ID, "", ENVIRONMENT_API_URL], "environments.services_environments_apiKeyRequiredForDataSources"],
    ["API service URL", [WORKSPACE_ID, ENVIRONMENT_API_KEY, ""], "environments.services_environments_apiServiceUrlRequiredForDataSources"],
  ])("a missing %s throws its own translated error", async (_name, args, key) => {
    stubAxios({});
    silenceConsole("error");

    await expect(getWorkspaceDataSources(...(args as [string, string, string]))).rejects.toThrow(messageOf(key));
  });

  test("returns the data of the response, asking for the organisation with the bearer key", async () => {
    const rows = [{ datasource: { id: "d" }, edit: true, creatorName: "x" }];
    const http = stubAxios({ get: { [DATASOURCES_URL]: { data: rows } } });

    const result = await getWorkspaceDataSources(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    expect(result).toEqual(rows);
    expect(http.callsTo("get", DATASOURCES_URL)[0].params).toEqual({ orgId: WORKSPACE_ID });
    expect(http.callsTo("get", DATASOURCES_URL)[0].config?.headers).toMatchObject(BEARER);
  });

  test("an empty response body gives no data sources", async () => {
    stubAxios({ get: { [DATASOURCES_URL]: null } });

    await expect(getWorkspaceDataSources(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toEqual([]);
  });

  test("a rejected request that is not an Error logs the translated fallback", async () => {
    stubAxios({ get: { [DATASOURCES_URL]: rejection("x") } });
    const log = silenceConsole("error");

    await expect(getWorkspaceDataSources(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe("x");
    expect(log).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToFetchWorkspaceDataSources"));
  });
});

describe("getWorkspaceQueries", () => {
  test.each([
    ["workspace id", ["", ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL], "environments.services_environments_workspaceIdRequired"],
    ["API key", [WORKSPACE_ID, "", ENVIRONMENT_API_URL], "environments.services_environments_apiKeyRequiredForQueries"],
    ["API service URL", [WORKSPACE_ID, ENVIRONMENT_API_KEY, ""], "environments.services_environments_apiServiceUrlRequiredForQueries"],
  ])("a missing %s throws its own translated error", async (_name, args, key) => {
    stubAxios({});
    silenceConsole("error");

    await expect(getWorkspaceQueries(...(args as [string, string, string]))).rejects.toThrow(messageOf(key));
  });

  test("returns the queries as unmanaged with the total, asking only for the organisation by default", async () => {
    const http = stubAxios({
      get: { [QUERIES_URL]: { data: [{ id: "q1", gid: "g1", name: "One", managed: true }, { id: "q2", gid: "g2", name: "Two" }], total: 7 } },
    });

    const result = await getWorkspaceQueries(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

    expect(http.callsTo("get", QUERIES_URL)[0].params).toEqual({ orgId: WORKSPACE_ID });
    expect(result.total).toBe(7);
    expect(result.queries).toEqual([
      { id: "q1", gid: "g1", name: "One", managed: false },
      { id: "q2", gid: "g2", name: "Two", managed: false },
    ]);
  });

  test("passes the name filter and the page parameters, including page 0", async () => {
    const http = stubAxios({ get: { [QUERIES_URL]: { data: [], total: 0 } } });

    await getWorkspaceQueries(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL, { name: "ord", pageNum: 0, pageSize: 25 });

    expect(http.callsTo("get", QUERIES_URL)[0].params).toEqual({ orgId: WORKSPACE_ID, name: "ord", pageNum: 0, pageSize: 25 });
  });

  test("an empty name filter is left out", async () => {
    const http = stubAxios({ get: { [QUERIES_URL]: { data: [], total: 0 } } });

    await getWorkspaceQueries(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL, { name: "" });

    expect(http.callsTo("get", QUERIES_URL)[0].params).toEqual({ orgId: WORKSPACE_ID });
  });

  test("an empty response body gives no queries and a zero total", async () => {
    stubAxios({ get: { [QUERIES_URL]: null } });

    await expect(getWorkspaceQueries(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).resolves.toEqual({ queries: [], total: 0 });
  });

  test("a rejected request that is not an Error logs the translated fallback", async () => {
    stubAxios({ get: { [QUERIES_URL]: rejection("x") } });
    const log = silenceConsole("error");

    await expect(getWorkspaceQueries(WORKSPACE_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL)).rejects.toBe("x");
    expect(log).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToFetchWorkspaceQueries"));
  });
});

describe("getEnvironmentsWithLicenseStatus", () => {
  const LICENSED_API = "https://licensed.example.com";
  const UNLICENSED_API = "https://unlicensed.example.com";

  test("the license checks run in parallel: the second starts while the first is still pending, and the list order is kept", async () => {
    const FIRST_API = "https://first.example.com";
    const SECOND_API = "https://second.example.com";
    const first = holdRequestsTo(`${FIRST_API}/api/plugins/enterprise/license`);
    const http = stubAxios({
      get: {
        [LIST_URL]: { data: [makeEnvironment({ environmentId: "a", environmentApiServiceUrl: FIRST_API }), makeEnvironment({ environmentId: "b", environmentApiServiceUrl: SECOND_API })] },
        [`${FIRST_API}/api/plugins/enterprise/license`]: ACTIVE_LICENSE,
        [`${SECOND_API}/api/plugins/enterprise/license`]: failure(axiosError(404)),
      },
    });

    const pending = getEnvironmentsWithLicenseStatus();
    // the answer of the second environment is recorded while the first license request is held back
    await waitFor(() => expect(http.callsTo("get", `${SECOND_API}/api/plugins/enterprise/license`)).toHaveLength(1));
    expect(http.callsTo("get", `${FIRST_API}/api/plugins/enterprise/license`)).toEqual([]);
    first.release();

    const result = await pending;
    expect(result.map((env) => [env.environmentId, env.licenseStatus])).toEqual([
      ["a", "licensed"],
      ["b", "unlicensed"],
    ]);
  });

  test("checks every environment's license and keeps the list order", async () => {
    const list = [
      makeEnvironment({ environmentId: "a", environmentApiServiceUrl: LICENSED_API }),
      makeEnvironment({ environmentId: "b", environmentApiServiceUrl: UNLICENSED_API }),
      makeEnvironment({ environmentId: "c", environmentApiServiceUrl: "" }),
    ];
    const http = stubAxios({
      get: {
        [LIST_URL]: { data: list },
        [`${LICENSED_API}/api/plugins/enterprise/license`]: ACTIVE_LICENSE,
        [`${UNLICENSED_API}/api/plugins/enterprise/license`]: failure(axiosError(401)),
      },
    });

    const result = await getEnvironmentsWithLicenseStatus();

    console.log("[environments.service] license statuses", JSON.stringify(result.map((env) => [env.environmentId, env.licenseStatus])));
    expect(result.map((env) => [env.environmentId, env.licenseStatus, env.isLicensed])).toEqual([
      ["a", "licensed", true],
      ["b", "unlicensed", false],
      ["c", "error", false],
    ]);
    expect(result[0].licenseDetails?.remainingAPICalls).toBe(10);
    expect(result[1].licenseError).toBe(messageOf("environments.services_license_authenticationRequired"));
    expect(result[2].licenseError).toBe(messageOf("environments.services_environments_apiServiceUrlNotConfigured"));
    // 1 list request + 2 license requests: the environment without a URL asks nobody
    expect(http.calls()).toHaveLength(3);
  });

  test("a malformed (null) entry is reported as status 'error' and does not stop the others", async () => {
    stubAxios({
      get: {
        [LIST_URL]: { data: [null, makeEnvironment({ environmentId: "ok", environmentApiServiceUrl: LICENSED_API })] },
        [`${LICENSED_API}/api/plugins/enterprise/license`]: ACTIVE_LICENSE,
      },
    });

    const result = await getEnvironmentsWithLicenseStatus();

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ isLicensed: false, licenseStatus: "error" });
    expect(typeof result[0].licenseError).toBe("string");
    expect(result[1]).toMatchObject({ environmentId: "ok", licenseStatus: "licensed" });
  });

  test("no environments gives an empty list", async () => {
    stubAxios({ get: { [LIST_URL]: { data: [] } } });

    await expect(getEnvironmentsWithLicenseStatus()).resolves.toEqual([]);
  });

  test("a failing list request is logged and rethrown", async () => {
    const original = new AxiosError("Network Error", AxiosError.ERR_NETWORK);
    stubAxios({ get: { [LIST_URL]: rejection(original) } });
    const log = silenceConsole("error");

    await expect(getEnvironmentsWithLicenseStatus()).rejects.toBe(original);

    expect(log).toHaveBeenCalledWith("Network Error");
  });
});

describe("getEnvironmentDeploymentId", () => {
  test("a missing API service URL is reported first", async () => {
    const http = stubAxios({});
    silenceConsole("error");

    await expect(getEnvironmentDeploymentId("", "")).rejects.toThrow(messageOf("environments.services_environments_apiServiceUrlRequiredForWorkspaces"));
    expect(http.calls()).toEqual([]);
  });

  test("a missing API key is reported", async () => {
    stubAxios({});
    silenceConsole("error");

    await expect(getEnvironmentDeploymentId(ENVIRONMENT_API_URL, "")).rejects.toThrow(messageOf("environments.services_environments_apiKeyRequiredForDeploymentId"));
  });

  test("returns the id string the endpoint answers with, sending the bearer key", async () => {
    const http = stubAxios({ get: { [DEPLOYMENT_ID_URL]: "deployment-123" } });

    await expect(getEnvironmentDeploymentId(ENVIRONMENT_API_URL, ENVIRONMENT_API_KEY)).resolves.toBe("deployment-123");
    expect(http.callsTo("get", DEPLOYMENT_ID_URL)[0].config?.headers).toMatchObject(BEARER);
  });

  test("an empty answer throws the translated error", async () => {
    stubAxios({ get: { [DEPLOYMENT_ID_URL]: "" } });
    const log = silenceConsole("error");
    const message = messageOf("environments.services_environments_failedToFetchDeploymentId");

    await expect(getEnvironmentDeploymentId(ENVIRONMENT_API_URL, ENVIRONMENT_API_KEY)).rejects.toThrow(message);
    expect(log).toHaveBeenCalledWith(message);
  });

  test("a rejection that is not an Error logs the translated fallback", async () => {
    stubAxios({ get: { [DEPLOYMENT_ID_URL]: rejection("x") } });
    const log = silenceConsole("error");

    await expect(getEnvironmentDeploymentId(ENVIRONMENT_API_URL, ENVIRONMENT_API_KEY)).rejects.toBe("x");
    expect(log).toHaveBeenCalledWith(messageOf("environments.services_environments_failedToFetchDeploymentId"));
  });
});
