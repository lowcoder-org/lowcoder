import { screen, waitFor } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { OrgRoleInfo } from "constants/orgConstants";
import { trans } from "i18n";
import UserApi from "api/userApi";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { ORG_ID, ORG_NAME, renderAppPageWithActions, signedInUser, userState, USER_NAME } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import ProfileDropdown from "./profileDropdown";

// the settings modal is another page with its own suite; here only that it is opened matters
jest.mock("pages/setting/profile", () => ({
  __esModule: true,
  default: () => <div data-testid="profile-setting-modal" />,
}));

const DROPDOWN_TIMEOUT = 20000;
const LOGIN_ORG_KEY = "lowcoder_login_orgId";
const MOBILE_WIDTH = 400;
const DESKTOP_WIDTH = 1024;
const LIST_URL = `${UserApi.myOrgsURL}?pageNum=1&pageSize=10`;
const ORGS_ANSWER = {
  success: true,
  data: { data: [{ isCurrentOrg: true, orgView: { orgId: ORG_ID, orgName: ORG_NAME } }], pageNum: 1, pageSize: 10, total: 1 },
};

beforeEach(() => {
  stubMatchMedia(false);
  stubApi({ get: { [LIST_URL]: ORGS_ANSWER } });
  restoreLocalStorageItem(LOGIN_ORG_KEY);
  localStorage.removeItem(LOGIN_ORG_KEY);
});

function setInnerWidth(width: number) {
  const original = window.innerWidth;
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
  registerRestorer(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: original });
  });
}

function renderDropdown(userOverrides = {}, state: Record<string, unknown> = {}) {
  const user = signedInUser(userOverrides);
  return renderAppPageWithActions(<ProfileDropdown user={user} profileSide={28} fontSize={12} />, {
    preloadedState: userState(user, { ui: { application: { homeOrg: { id: ORG_ID, name: ORG_NAME } }, ...state } } as any),
  });
}

async function openDropdown(user: ReturnType<typeof setupUser>) {
  await user.click(screen.getByTitle(USER_NAME));
}

describe("ProfileDropdown", () => {
  it(
    "shows only the avatar until it is clicked",
    () => {
      renderDropdown();
      expect(screen.getByTitle(USER_NAME)).toBeInTheDocument();
      expect(screen.queryByText(trans("profile.logout"))).toBeNull();
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "shows the user name, the organization and the role of the user in it when opened",
    async () => {
      const user = setupUser();
      renderDropdown();

      await openDropdown(user);

      expect(await screen.findByText(trans("profile.logout"))).toBeInTheDocument();
      expect(screen.getAllByText(USER_NAME).length).toBeGreaterThan(0);
      // the organization name is shown in the profile head
      expect(screen.getAllByText(ORG_NAME).length).toBeGreaterThan(0);
      expect(screen.getByText(OrgRoleInfo.admin.name)).toBeInTheDocument();
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "shows no role when the user has none in the current organization",
    async () => {
      const user = setupUser();
      renderDropdown({ orgRoleMap: new Map() });

      await openDropdown(user);

      await screen.findByText(trans("profile.logout"));
      expect(screen.queryByText(OrgRoleInfo.admin.name)).toBeNull();
      expect(screen.queryByText(OrgRoleInfo.member.name)).toBeNull();
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "opens the profile settings when the profile head is clicked on a desktop",
    async () => {
      setInnerWidth(DESKTOP_WIDTH);
      const user = setupUser();
      const { actionsOfType } = renderDropdown();
      await openDropdown(user);

      await user.click((await screen.findAllByText(USER_NAME)).find((element) => element.getAttribute("title") === USER_NAME && element.tagName === "DIV") as HTMLElement);

      expect(actionsOfType(ReduxActionTypes.SET_USER_PROFILE_SETTING_MODAL_VISIBLE)).toEqual([
        { type: ReduxActionTypes.SET_USER_PROFILE_SETTING_MODAL_VISIBLE, payload: { visible: true } },
      ]);
      expect(await screen.findByTestId("profile-setting-modal")).toBeInTheDocument();
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "does not open the profile settings on a mobile width",
    async () => {
      setInnerWidth(MOBILE_WIDTH);
      const user = setupUser();
      const { actionsOfType } = renderDropdown();
      await openDropdown(user);

      await user.click((await screen.findAllByText(USER_NAME)).find((element) => element.getAttribute("title") === USER_NAME && element.tagName === "DIV") as HTMLElement);

      expect(actionsOfType(ReduxActionTypes.SET_USER_PROFILE_SETTING_MODAL_VISIBLE)).toEqual([]);
      expect(screen.queryByTestId("profile-setting-modal")).toBeNull();
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "logs out without an organization when no workspace login is remembered",
    async () => {
      const user = setupUser();
      const { actionsOfType } = renderDropdown();
      await openDropdown(user);

      await user.click(await screen.findByText(trans("profile.logout")));

      expect(actionsOfType(ReduxActionTypes.LOGOUT_USER_INIT)).toEqual([
        { type: ReduxActionTypes.LOGOUT_USER_INIT, payload: { organizationId: undefined } },
      ]);
    },
    DROPDOWN_TIMEOUT
  );

  it(
    "logs out of the remembered workspace and forgets it",
    async () => {
      localStorage.setItem(LOGIN_ORG_KEY, "org-remembered");
      const user = setupUser();
      const { actionsOfType } = renderDropdown();
      await openDropdown(user);

      await user.click(await screen.findByText(trans("profile.logout")));

      expect(actionsOfType(ReduxActionTypes.LOGOUT_USER_INIT)).toEqual([
        { type: ReduxActionTypes.LOGOUT_USER_INIT, payload: { organizationId: "org-remembered" } },
      ]);
      expect(localStorage.getItem(LOGIN_ORG_KEY)).toBeNull();
      await waitFor(() => expect(screen.getByText(trans("profile.logout")).closest(".ant-dropdown")).toHaveClass("ant-dropdown-hidden"));
    },
    DROPDOWN_TIMEOUT
  );
});
