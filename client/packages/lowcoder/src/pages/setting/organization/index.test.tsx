import { screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ORGANIZATION_SETTING } from "constants/routesURL";
import { stubApi } from "test/httpBoundary.test.helpers";
import { makeUser, ORG_ID, renderSettingPage, SETTING_TIMEOUT_MS, userSlice } from "test/settingAdmin/settingAdmin.test.helpers";
import "util/dateTimeUtils";
import { Organization } from "./index";

const ORGS_URL = "/users/myorg?pageNum=1&pageSize=10";
const ORGS_RESPONSE = { success: true, data: { total: 1, data: [{ orgView: { orgId: ORG_ID, orgName: "Org One", createdAt: 1 }, isCurrentOrg: true }] } };

function renderRoutes(pathname: string) {
  return renderSettingPage(
    <MemoryRouter initialEntries={[pathname]}>
      <Organization />
    </MemoryRouter>,
    { preloadedState: userSlice(makeUser("admin")) }
  );
}

describe("Organization routes", () => {
  it(
    "shows the organization list at the list path",
    async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });

      renderRoutes(ORGANIZATION_SETTING);

      expect(await screen.findByRole("row", { name: /Org One/ })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the organization's settings at the detail path",
    () => {
      const api = stubApi({});

      renderRoutes(`${ORGANIZATION_SETTING}/${ORG_ID}`);

      expect(screen.getByDisplayValue("Org One")).toBeInTheDocument();
      expect(screen.queryByRole("table")).toBeNull();
      expect(api.calls()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );
});
