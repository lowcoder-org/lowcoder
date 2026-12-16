import { screen, waitFor } from "@testing-library/react";
import { Route } from "react-router-dom";
import { trans } from "i18n";
import { stubAxios } from "test/httpBoundary.test.helpers";
import {
  componentTest,
  destroyStaticModalsAfterTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeEnvironment,
  removeHubspotScriptAfterTest,
  renderEnvironmentsPage,
} from "test/environments/environments.test.helpers";
import EnvironmentsSettings from "./Environments";

const BASE = "/setting/environments";
const BY_ID_URL = `/api/plugins/enterprise/environments?environmentId=${ENVIRONMENT_ID}`;
const LICENSE_URL = `${ENVIRONMENT_API_URL}/api/plugins/enterprise/license`;
const ME_URL = `${ENVIRONMENT_API_URL}/api/users/me`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const APPS_URL = `${ENVIRONMENT_API_URL}/api/applications/list`;
const SWITCH_URL = `${ENVIRONMENT_API_URL}/api/organizations/switchOrganization/o1`;
const DATASOURCES_URL = `${ENVIRONMENT_API_URL}/api/datasources/listByOrg`;
const QUERIES_URL = `${ENVIRONMENT_API_URL}/api/library-queries/listByOrg`;
const label = (key: string) => trans(key);

const routes = () => ({
  get: {
    [BY_ID_URL]: { data: makeEnvironment({ environmentName: "Staging" }) },
    [LICENSE_URL]: { eeActive: true, remainingAPICalls: 5, eeLicenses: [] },
    [ME_URL]: { success: true, data: { orgAndRoles: [{ role: "admin", org: { id: "o1", name: "Sales", state: "ACTIVE", gid: "g1", createTime: 1 } }] } },
    [MANAGED_LIST_URL]: { data: [] },
    [APPS_URL]: { data: [] },
    [DATASOURCES_URL]: { data: [] },
    [QUERIES_URL]: { data: [], total: 0 },
  },
  put: { [SWITCH_URL]: {} },
});

const renderAt = (route: string) => {
  removeHubspotScriptAfterTest();
  destroyStaticModalsAfterTest();
  return renderEnvironmentsPage(
    <Route path={BASE}>
      <EnvironmentsSettings />
    </Route>,
    { route, environments: [makeEnvironment({ environmentName: "Staging" })] }
  );
};

describe("EnvironmentsSettings routing", () => {
  componentTest("the base path shows the environments list", () => {
    stubAxios({});

    renderAt(BASE);

    expect(screen.getByText(label("environments.title"))).toBeInTheDocument();
    expect(screen.getByText("Staging")).toBeInTheDocument();
  });

  componentTest("an environment path shows that environment's detail page inside its providers", async () => {
    stubAxios(routes());

    renderAt(`${BASE}/${ENVIRONMENT_ID}`);

    expect(await screen.findByRole("heading", { name: "Staging" })).toBeInTheDocument();
    expect(await screen.findByText("Sales")).toBeInTheDocument();
  });

  componentTest("a workspace path shows the workspace detail page with the apps tab", async () => {
    stubAxios(routes());

    renderAt(`${BASE}/${ENVIRONMENT_ID}/workspaces/o1`);

    expect(await screen.findByRole("heading", { name: "Sales" })).toBeInTheDocument();
    expect(await screen.findByText(label("environments.apps_noAppsFound"))).toBeInTheDocument();
  });

  componentTest("an unknown sub path of an environment renders no page", async () => {
    const http = stubAxios(routes());

    const view = renderAt(`${BASE}/${ENVIRONMENT_ID}/unknown`);

    // the environment provider still loads its environment (its license is checked last) ...
    await waitFor(() => expect(http.callsTo("get", LICENSE_URL)).toHaveLength(1));
    await waitFor(() => expect(http.calls()).toHaveLength(2));
    // ... but neither the detail nor the workspace route matches, so the outlet stays empty and nothing else is requested
    expect(view.container).toBeEmptyDOMElement();
    expect(http.callsTo("get", ME_URL)).toEqual([]);
  });
});
