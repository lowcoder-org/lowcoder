import { screen } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { stubApi } from "test/httpBoundary.test.helpers";
import { authTest, DATASOURCE_ORG_ID, DATASOURCE_TYPES, renderDatasourcePage } from "test/authDatasource/authDatasource.test.helpers";
import { DatasourceHome } from "./index";

const LIST_URL = `datasources/listByOrg?orgId=${DATASOURCE_ORG_ID}`;
const typeFetches = (view: ReturnType<typeof renderDatasourcePage>) =>
  view.actionsOfType(ReduxActionTypes.FETCH_DATA_SOURCE_TYPES).map((action) => action.payload);

describe("DatasourceHome", () => {
  authTest("the list is served at the data source address and the types of the workspace are requested when there are none", async () => {
    stubApi({ get: { [LIST_URL]: { success: true, data: [], total: 0 } } });
    const view = renderDatasourcePage(<DatasourceHome />, { route: "/datasource", types: [] });
    expect(await screen.findByText(trans("home.newDatasource"))).toBeInTheDocument();
    expect(typeFetches(view)).toEqual([{ organizationId: DATASOURCE_ORG_ID }]);
  });

  authTest("types that are already loaded are not requested again", async () => {
    stubApi({ get: { [LIST_URL]: { success: true, data: [], total: 0 } } });
    const view = renderDatasourcePage(<DatasourceHome />, { route: "/datasource", types: DATASOURCE_TYPES });
    await screen.findByText(trans("home.newDatasource"));
    expect(typeFetches(view)).toEqual([]);
  });

  authTest("without a workspace nothing is requested", async () => {
    stubApi();
    const view = renderDatasourcePage(<DatasourceHome />, { route: "/datasource", types: [], user: { currentOrgId: "" } as any });
    await screen.findByText(trans("home.newDatasource"));
    expect(typeFetches(view)).toEqual([]);
  });

  authTest("the creation address serves the edit page of the type", async () => {
    stubApi();
    renderDatasourcePage(<DatasourceHome />, { route: "/datasource/new/mysql" });
    expect(await screen.findByText(trans("query.returnList"))).toBeInTheDocument();
    expect(screen.queryByText(trans("home.newDatasource"))).not.toBeInTheDocument();
  });

  authTest("the address of one data source serves the edit page, which loads it", async () => {
    const api = stubApi({
      get: { "datasources/ds-9": { success: true, data: { id: "ds-9", name: "Nine", type: "mysql", datasourceConfig: {} } } },
    });
    renderDatasourcePage(<DatasourceHome />, { route: "/datasource/ds-9" });
    expect(await screen.findByText(trans("query.returnList"))).toBeInTheDocument();
    expect(api.callsTo("get", "datasources/ds-9")).toHaveLength(1);
  });
});
