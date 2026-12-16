import { trans } from "i18n";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import {
  ENVIRONMENT_API_KEY,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeApp,
  mountMessages,
  silenceConsole,
  stubResponseStatus,
  TARGET_ENVIRONMENT_ID,
  WORKSPACE_ID,
} from "test/environments/environments.test.helpers";
import { ManagedObject, ManagedObjectType } from "./managed-objects.service";
import { calculateAppStats, deployApp, getMergedApps, getMergedWorkspaceApps } from "./apps.service";

const SWITCH_URL = `${ENVIRONMENT_API_URL}/api/organizations/switchOrganization/${WORKSPACE_ID}`;
const APPS_URL = `${ENVIRONMENT_API_URL}/api/applications/list`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const DEPLOY_URL = "/api/plugins/enterprise/app/deploy";
const NO_CONTENT_STATUS = 204;

const managed = (objGid: string, objType: ManagedObjectType): ManagedObject => ({
  id: "m",
  managedId: "mid",
  objGid,
  environmentId: ENVIRONMENT_ID,
  objType,
});
const bodyOf = (request: { body?: unknown }) => JSON.parse(String(request.body));

describe("getMergedApps", () => {
  test("marks an app managed only for an APP object with the same application gid", () => {
    const apps = [makeApp({ applicationId: "1", applicationGid: "g1" }), makeApp({ applicationId: "2", applicationGid: "g2" }), makeApp({ applicationId: "3", applicationGid: "g3" })];

    const merged = getMergedApps(apps, [managed("g1", ManagedObjectType.APP), managed("g2", ManagedObjectType.ORG)]);

    expect(merged.map((app) => [app.applicationId, app.managed])).toEqual([
      ["1", true],
      ["2", false],
      ["3", false],
    ]);
  });
});

describe("calculateAppStats", () => {
  test("counts total, published, managed and unmanaged", () => {
    const stats = calculateAppStats([
      makeApp({ published: true, managed: true }),
      makeApp({ published: true }),
      makeApp({ managed: true }),
      makeApp(),
    ]);

    expect(stats).toEqual({ total: 4, published: 2, managed: 2, unmanaged: 2 });
  });

  test("an empty list is all zeros", () => {
    expect(calculateAppStats([])).toEqual({ total: 0, published: 0, managed: 0, unmanaged: 0 });
  });
});

describe("getMergedWorkspaceApps", () => {
  const call = () => getMergedWorkspaceApps(WORKSPACE_ID, ENVIRONMENT_ID, ENVIRONMENT_API_KEY, ENVIRONMENT_API_URL);

  test("lists the apps, merges the managed APP objects and computes the stats", async () => {
    const http = stubAxios({
      put: { [SWITCH_URL]: {} },
      get: {
        [APPS_URL]: { data: [makeApp({ applicationId: "1", applicationGid: "g1", published: true }), makeApp({ applicationId: "2", applicationGid: "g2" })] },
        [MANAGED_LIST_URL]: { data: [managed("g1", ManagedObjectType.APP)] },
      },
    });

    const result = await call();

    console.log("[apps.service] merged", JSON.stringify(result.stats));
    expect(result.apps.map((app) => [app.applicationId, app.managed])).toEqual([
      ["1", true],
      ["2", false],
    ]);
    expect(result.stats).toEqual({ total: 2, published: 1, managed: 1, unmanaged: 1 });
    expect(http.callsTo("get", MANAGED_LIST_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID, objType: "APP" });
  });

  test("the workspace is switched before the apps are listed and managed objects come last", async () => {
    const http = stubAxios({
      put: { [SWITCH_URL]: {} },
      get: { [APPS_URL]: { data: [makeApp()] }, [MANAGED_LIST_URL]: { data: [] } },
    });

    await call();

    expect(http.calls().map((request) => `${request.method} ${request.url}`)).toEqual([`put ${SWITCH_URL}`, `get ${APPS_URL}`, `get ${MANAGED_LIST_URL}`]);
  });

  test("without apps it answers an empty result and never asks for managed objects", async () => {
    const http = stubAxios({ put: { [SWITCH_URL]: {} }, get: { [APPS_URL]: { data: [] } } });

    await expect(call()).resolves.toEqual({ apps: [], stats: { total: 0, published: 0, managed: 0, unmanaged: 0 } });

    expect(http.callsTo("get", MANAGED_LIST_URL)).toEqual([]);
  });

  test("a failing managed-object lookup is logged and the regular apps stay, unmanaged", async () => {
    stubAxios({
      put: { [SWITCH_URL]: {} },
      get: { [APPS_URL]: { data: [makeApp({ published: true })] }, [MANAGED_LIST_URL]: rejection(new Error("boom")) },
    });
    mountMessages();
    const log = silenceConsole("error");

    const result = await call();

    expect(result.apps).toHaveLength(1);
    expect(result.apps[0].managed).toBe(false);
    expect(result.stats).toEqual({ total: 1, published: 1, managed: 0, unmanaged: 1 });
    expect(log).toHaveBeenCalledWith("Failed to fetch managed objects:", expect.any(Error));
  });

  test("a failing app request shows its message and is rethrown", async () => {
    const original = new Error("forbidden");
    stubAxios({ put: { [SWITCH_URL]: rejection(original) } });
    const messages = mountMessages();
    silenceConsole("error");

    await expect(call()).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("forbidden");
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ put: { [SWITCH_URL]: rejection("x") } });
    const messages = mountMessages();
    silenceConsole("error");

    await expect(call()).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(trans("environments.services_apps_failedToFetchApps"));
  });
});

describe("deployApp", () => {
  const PARAMS = {
    envId: ENVIRONMENT_ID,
    targetEnvId: TARGET_ENVIRONMENT_ID,
    applicationId: "app-1",
    applicationGid: "app-gid",
    deployCredential: false,
  };
  const MANAGED_ROW = { data: managed("app-gid", ManagedObjectType.APP) };

  test("optional flags default to false in the request, the credential flag is sent as given", async () => {
    const http = stubAxios({ post: { [DEPLOY_URL]: {}, [MANAGED_URL]: {} }, get: { [MANAGED_URL]: MANAGED_ROW } });

    await expect(deployApp(PARAMS)).resolves.toBe(true);

    expect(http.callsTo("post", DEPLOY_URL)[0].params).toEqual({
      applicationId: "app-1",
      envId: ENVIRONMENT_ID,
      targetEnvId: TARGET_ENVIRONMENT_ID,
      updateDependenciesIfNeeded: false,
      publishOnTarget: false,
      publicToAll: false,
      publicToMarketplace: false,
      deployCredential: false,
    });
  });

  test("given flags are forwarded and the managed marker is copied to the target environment", async () => {
    const http = stubAxios({ post: { [DEPLOY_URL]: {}, [MANAGED_URL]: {} }, get: { [MANAGED_URL]: MANAGED_ROW } });

    await deployApp({ ...PARAMS, updateDependenciesIfNeeded: true, publishOnTarget: true, publicToAll: true, publicToMarketplace: true, deployCredential: true });

    expect(http.callsTo("post", DEPLOY_URL)[0].params).toEqual({
      applicationId: "app-1",
      envId: ENVIRONMENT_ID,
      targetEnvId: TARGET_ENVIRONMENT_ID,
      updateDependenciesIfNeeded: true,
      publishOnTarget: true,
      publicToAll: true,
      publicToMarketplace: true,
      deployCredential: true,
    });
    expect(http.callsTo("get", MANAGED_URL)[0].params).toEqual({ objGid: "app-gid", environmentId: ENVIRONMENT_ID, objType: "APP" });
    expect(bodyOf(http.callsTo("post", MANAGED_URL)[0])).toEqual({
      objGid: "app-gid",
      environmentId: TARGET_ENVIRONMENT_ID,
      objType: "APP",
      managedId: "mid",
    });
  });

  test("a deploy that does not answer 200 answers false and transfers nothing", async () => {
    stubResponseStatus(NO_CONTENT_STATUS);
    const http = stubAxios({ post: { [DEPLOY_URL]: {} } });

    await expect(deployApp(PARAMS)).resolves.toBe(false);

    expect(http.calls()).toHaveLength(1);
  });

  test("a failing deploy is rethrown as a new Error with the original message", async () => {
    stubAxios({ post: { [DEPLOY_URL]: rejection(new Error("dependency missing")) } });

    await expect(deployApp(PARAMS)).rejects.toThrow("dependency missing");
  });

  test("a rejection that is not an Error becomes an Error with the translated fallback", async () => {
    stubAxios({ post: { [DEPLOY_URL]: rejection("x") } });

    await expect(deployApp(PARAMS)).rejects.toThrow(trans("environments.services_apps_failedToDeployApp"));
  });
});
