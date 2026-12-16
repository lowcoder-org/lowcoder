import { trans } from "i18n";
import { stubAxios } from "test/httpBoundary.test.helpers";
import {
  ENVIRONMENT_ID,
  makeApp,
  makeDataSource,
  makeEnvironment,
  makeQuery,
  makeWorkspace,
  silenceConsole,
  TARGET_ENVIRONMENT_ID,
} from "test/environments/environments.test.helpers";
import { appsConfig } from "./apps.config";
import { dataSourcesConfig } from "./data-sources.config";
import { queryConfig } from "./query.config";
import { workspaceConfig } from "./workspace.config";

const SOURCE = makeEnvironment({ environmentId: ENVIRONMENT_ID });
const TARGET = makeEnvironment({ environmentId: TARGET_ENVIRONMENT_ID });
const MANAGED_URL = "/api/plugins/enterprise/managed-obj";
const managedRow = (objGid: string, objType: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType });

describe("appsConfig", () => {
  const { deploy } = appsConfig;

  test("offers the five checkboxes, all unchecked by default", () => {
    expect(deploy.fields.map((field) => [field.name, field.type, field.defaultValue])).toEqual([
      ["updateDependenciesIfNeeded", "checkbox", false],
      ["publishOnTarget", "checkbox", false],
      ["publicToAll", "checkbox", false],
      ["publicToMarketplace", "checkbox", false],
      ["deployCredential", "checkbox", false],
    ]);
    expect(deploy.singularLabel).toBe(trans("environments.config_singularLabels_app"));
  });

  test("prepareParams maps the app, the form values and both environments", () => {
    const app = makeApp({ applicationId: "a-1", applicationGid: "a-gid" });
    const values = { updateDependenciesIfNeeded: true, publishOnTarget: false, publicToAll: true, publicToMarketplace: false, deployCredential: true };

    expect(deploy.prepareParams(app, values, SOURCE, TARGET)).toEqual({
      envId: ENVIRONMENT_ID,
      targetEnvId: TARGET_ENVIRONMENT_ID,
      applicationId: "a-1",
      applicationGid: "a-gid",
      ...values,
    });
  });

  test("an unchecked credential field that is absent from the form values becomes false", () => {
    const params = deploy.prepareParams(makeApp(), {}, SOURCE, TARGET);

    expect(params.deployCredential).toBe(false);
  });

  test("execute deploys through the apps service", async () => {
    const http = stubAxios({
      post: { "/api/plugins/enterprise/app/deploy": {}, [MANAGED_URL]: {} },
      get: { [MANAGED_URL]: { data: managedRow("a-gid", "APP") } },
    });
    const params = deploy.prepareParams(makeApp({ applicationId: "a-1", applicationGid: "a-gid" }), {}, SOURCE, TARGET);

    await expect(deploy.execute(params)).resolves.toBe(true);

    expect(http.callsTo("post", "/api/plugins/enterprise/app/deploy")[0].params).toMatchObject({ applicationId: "a-1", envId: ENVIRONMENT_ID, targetEnvId: TARGET_ENVIRONMENT_ID });
  });
});

describe("dataSourcesConfig", () => {
  const { deploy } = dataSourcesConfig;

  test("offers only the credential checkbox", () => {
    expect(deploy.fields.map((field) => [field.name, field.defaultValue])).toEqual([["deployCredential", false]]);
    expect(deploy.singularLabel).toBe(trans("environments.config_singularLabels_dataSource"));
  });

  test("prepareParams maps id and gid of the data source", () => {
    const params = deploy.prepareParams(makeDataSource({ id: "d-1", gid: "d-gid" }), { deployCredential: true }, SOURCE, TARGET);

    expect(params).toEqual({ envId: ENVIRONMENT_ID, targetEnvId: TARGET_ENVIRONMENT_ID, datasourceId: "d-1", datasourceGid: "d-gid", deployCredential: true });
  });

  test("a missing credential value becomes false", () => {
    expect(deploy.prepareParams(makeDataSource(), {}, SOURCE, TARGET).deployCredential).toBe(false);
  });

  test("execute deploys through the data source service", async () => {
    const http = stubAxios({
      post: { "/api/plugins/enterprise/datasource/deploy": {}, [MANAGED_URL]: {} },
      get: { [MANAGED_URL]: { data: managedRow("d-gid", "DATASOURCE") } },
    });

    await expect(deploy.execute(deploy.prepareParams(makeDataSource({ id: "d-1", gid: "d-gid" }), {}, SOURCE, TARGET))).resolves.toBe(true);

    expect(http.callsTo("post", "/api/plugins/enterprise/datasource/deploy")[0].params).toMatchObject({ datasourceId: "d-1" });
  });
});

describe("queryConfig", () => {
  const { deploy } = queryConfig;

  test("offers only the credential checkbox", () => {
    expect(deploy.fields.map((field) => [field.name, field.defaultValue])).toEqual([["deployCredential", false]]);
    expect(deploy.singularLabel).toBe(trans("environments.config_singularLabels_query"));
  });

  test("prepareParams maps id and gid of the query", () => {
    const params = deploy.prepareParams(makeQuery({ id: "q-1", gid: "q-gid" }), { deployCredential: true }, SOURCE, TARGET);

    expect(params).toEqual({ envId: ENVIRONMENT_ID, targetEnvId: TARGET_ENVIRONMENT_ID, queryId: "q-1", queryGid: "q-gid", deployCredential: true });
  });

  test("a missing credential value becomes false", () => {
    expect(deploy.prepareParams(makeQuery(), {}, SOURCE, TARGET).deployCredential).toBe(false);
  });

  test("execute deploys through the query service", async () => {
    const http = stubAxios({
      post: { "/api/plugins/enterprise/qlQuery/deploy": {}, [MANAGED_URL]: {} },
      get: { [MANAGED_URL]: { data: managedRow("q-gid", "QUERY") } },
    });

    await expect(deploy.execute(deploy.prepareParams(makeQuery({ id: "q-1", gid: "q-gid" }), {}, SOURCE, TARGET))).resolves.toBe(true);

    expect(http.callsTo("post", "/api/plugins/enterprise/qlQuery/deploy")[0].params).toMatchObject({ queryId: "q-1" });
  });
});

describe("workspaceConfig", () => {
  const { deploy } = workspaceConfig;

  test("has no extra form fields", () => {
    expect(deploy.fields).toEqual([]);
    expect(deploy.singularLabel).toBe(trans("environments.config_singularLabels_workspace"));
  });

  test("prepareParams sends the workspace gid as workspace id", () => {
    const params = deploy.prepareParams(makeWorkspace({ id: "w-1", gid: "w-gid" }), {}, SOURCE, TARGET);

    expect(params).toEqual({ envId: ENVIRONMENT_ID, targetEnvId: TARGET_ENVIRONMENT_ID, workspaceId: "w-gid" });
  });

  test("a workspace without a gid is logged and still mapped (with an undefined id)", () => {
    const log = silenceConsole("error");
    const workspace = makeWorkspace({ gid: undefined });

    const params = deploy.prepareParams(workspace, {}, SOURCE, TARGET);

    expect(log).toHaveBeenCalledWith("Missing workspace.gid when deploying workspace:", workspace);
    expect(params.workspaceId).toBeUndefined();
  });

  test("execute deploys through the workspace service", async () => {
    const http = stubAxios({
      post: { "/api/plugins/enterprise/org/deploy": {}, [MANAGED_URL]: {} },
      get: { [MANAGED_URL]: { data: managedRow("w-gid", "ORG") } },
    });

    await expect(deploy.execute(deploy.prepareParams(makeWorkspace({ gid: "w-gid" }), {}, SOURCE, TARGET))).resolves.toBe(true);

    expect(http.callsTo("post", "/api/plugins/enterprise/org/deploy")[0].params).toMatchObject({ orgGid: "w-gid" });
  });
});
