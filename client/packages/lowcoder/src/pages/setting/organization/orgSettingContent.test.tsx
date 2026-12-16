import { fireEvent, screen } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ORGANIZATION_SETTING } from "constants/routesURL";
import { setupUser } from "test/user.test.helpers";
import { makeUser, ORG_ID, renderSettingPage, SETTING_TIMEOUT_MS, spyHistoryPush, userSlice } from "test/settingAdmin/settingAdmin.test.helpers";
import OrgSettingContent from "./orgSettingContent";

const ORG_NAME = "Org One";
const ROUTE_PATH = "/setting/organization/:orgId";

function renderContent(orgId: string) {
  return renderSettingPage(<OrgSettingContent org={undefined} />, {
    preloadedState: userSlice(makeUser("admin")),
    route: `/setting/organization/${orgId}`,
    path: ROUTE_PATH,
  });
}

const nameInput = () => screen.getByDisplayValue(ORG_NAME);

describe("OrgSettingContent", () => {
  it(
    "renders nothing for an organization the user does not belong to",
    () => {
      const { container } = renderContent("org-unknown");

      expect(container.querySelector("input")).toBeNull();
      expect(screen.queryByText(trans("settings.organization"))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the organization's name in the breadcrumb and the name field, and goes back to the list",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      renderContent(ORG_ID);

      expect(screen.getAllByText(ORG_NAME)).toHaveLength(1);
      expect(nameInput()).toBeInTheDocument();
      expect(screen.getByText(trans("orgSettings.orgNameLabel"))).toBeInTheDocument();
      await user.click(screen.getByText(trans("settings.organization")));

      expect(push).toHaveBeenCalledWith(ORGANIZATION_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "renames the organization when the field loses focus with a valid name",
    async () => {
      const user = setupUser();
      const page = renderContent(ORG_ID);

      await user.clear(nameInput());
      await user.type(screen.getByRole("textbox"), "  Renamed Org");
      fireEvent.blur(screen.getByRole("textbox"));

      expect(page.actionsOfType(ReduxActionTypes.UPDATE_ORG)).toEqual([
        { type: ReduxActionTypes.UPDATE_ORG, payload: { id: ORG_ID, orgName: "  Renamed Org" } },
      ]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "refuses a blank name with the message and does not rename",
    async () => {
      const user = setupUser();
      const page = renderContent(ORG_ID);

      await user.clear(nameInput());
      await user.type(screen.getByRole("textbox"), "   ");
      fireEvent.blur(screen.getByRole("textbox"));

      expect(screen.getByText(trans("orgSettings.orgNameCheckMsg"))).toBeInTheDocument();
      expect(page.actionsOfType(ReduxActionTypes.UPDATE_ORG)).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "renames on Enter as well",
    async () => {
      const user = setupUser();
      const page = renderContent(ORG_ID);

      await user.clear(nameInput());
      await user.type(screen.getByRole("textbox"), "Entered{Enter}");

      expect(page.actionsOfType(ReduxActionTypes.UPDATE_ORG)).toEqual([
        { type: ReduxActionTypes.UPDATE_ORG, payload: { id: ORG_ID, orgName: "Entered" } },
      ]);
    },
    SETTING_TIMEOUT_MS
  );
});
