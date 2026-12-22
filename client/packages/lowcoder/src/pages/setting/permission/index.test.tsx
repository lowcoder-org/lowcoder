import { screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PERMISSION_SETTING, SETTING_URL } from "constants/routesURL";
import { stubApi } from "test/httpBoundary.test.helpers";
import { makeUser, renderSettingPage, SETTING_TIMEOUT_MS, userSlice } from "test/settingAdmin/settingAdmin.test.helpers";
import "util/dateTimeUtils";
import PermissionRoutes from "./index";
import { usePermissionMenuItems } from "./permissionMenuItems";

const GROUPS_URL = "/groups/list";
const GROUP = { groupId: "g-ed", groupName: "Editors", visitorRole: "admin" };
const MEMBERS_URL = "/groups/g-ed/members";

function renderRoutes(pathname: string) {
  return renderSettingPage(
    <MemoryRouter initialEntries={[pathname]}>
      <PermissionRoutes />
    </MemoryRouter>,
    { preloadedState: userSlice(makeUser("admin")) }
  );
}

describe("PermissionRoutes", () => {
  it.each([SETTING_URL, PERMISSION_SETTING])(
    "shows the group list at %s",
    async (path) => {
      stubApi({ get: { [GROUPS_URL]: { success: true, data: [GROUP], total: 1 } } });

      renderRoutes(path);

      expect(await screen.findByRole("row", { name: /Editors/ })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the group's members at the group path",
    async () => {
      stubApi({
        get: {
          [GROUPS_URL]: { success: true, data: [GROUP], total: 1 },
          [MEMBERS_URL]: { success: true, data: { members: [{ userId: "u-bob", userName: "Bob Builder", role: "member", joinTime: 1700000000000, groupId: "g-ed", orgId: "org-1" }], total: 1, visitorRole: "member" } },
          "/users/userDetail/u-bob": { success: true, data: { id: "u-bob", name: "Bob", email: "", avatarUrl: "", uiLanguage: "en", ip: "", groups: [], extra: {} } },
        },
      });

      renderRoutes(`${PERMISSION_SETTING}/g-ed`);

      expect(await screen.findByText("Bob Builder", { selector: "span[title]" })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("usePermissionMenuItems", () => {
  it("adds no suffix, no menu items and no extra view to the group list in this edition", () => {
    const items = usePermissionMenuItems("org-1");

    expect(items.menuItemsFunc).toBeUndefined();
    expect(items.menuExtraView).toBeUndefined();
    expect(items.nameSuffixFunc({ groupId: "g", groupName: "G" })).toEqual(<></>);
  });
});
