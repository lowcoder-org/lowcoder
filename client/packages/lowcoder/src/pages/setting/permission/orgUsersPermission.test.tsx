import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { OrgUser } from "constants/orgConstants";
import { User } from "constants/userConstants";
import { stubExecCommandCopy } from "test/browser.test.helpers";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  absorbFinallyRejections,
  ADMIN_ID,
  ADMIN_NAME,
  destroyStaticModalsAfterTest,
  makeUser,
  ORG_ID,
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  spyHistoryPush,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import OrgUsersPermission from "./orgUsersPermission";

const RESET_URL = "/users/reset-password";
const NEW_PASSWORD = "N3w-Passw0rd";
const SEARCH_WAIT_MS = 3000;
const JOIN_TIME = 1700000000000;

const orgUser = (userId: string, name: string, role: string, joinTime = JOIN_TIME): OrgUser => ({ userId, name, role, joinTime });
const ME = orgUser(ADMIN_ID, ADMIN_NAME, "admin");
const BOB = orgUser("u-bob", "Bob Builder", "member", JOIN_TIME + 2000);
const CAROL = orgUser("u-carol", "Carol Coder", "member", JOIN_TIME + 1000);
const SUPER = orgUser("u-super", "Sue Super", "super_admin", JOIN_TIME - 1000);

const detailRoutes = (users: OrgUser[]) =>
  Object.fromEntries(users.map((u) => [`/users/userDetail/${u.userId}`, { success: true, data: { id: u.userId, name: u.name, email: "", avatarUrl: "", uiLanguage: "en", ip: "", groups: [], extra: {} } }]));

function renderUsers(options: { users?: OrgUser[]; viewer?: User; enableLogin?: boolean; workspaceMode?: string; post?: Record<string, unknown> } = {}) {
  const orgUsers = options.users ?? [ME, CAROL, BOB];
  const setModify = jest.fn();
  const viewer = options.viewer ?? makeUser("admin");
  const api = stubApi({ get: detailRoutes(orgUsers) as any, post: (options.post ?? {}) as any });
  const page = renderSettingPage(<OrgUsersPermission orgId={ORG_ID} orgUsers={orgUsers} currentUser={viewer} setModify={setModify} modify={false} />, {
    preloadedState: userSlice(viewer, {
      ui: { config: { systemConfig: { form: { enableLogin: options.enableLogin ?? true }, workspaceMode: options.workspaceMode ?? "ENTERPRISE" } } },
    } as any),
  });
  return { api, setModify, ...page };
}

const bodyRows = () => screen.getAllByRole("row").slice(1);
const nameOfRow = (row: HTMLElement) => row.querySelector("td span[title]")!.getAttribute("title")!;
const rowOf = (name: RegExp) => screen.getByRole("row", { name });

beforeEach(() => {
  destroyStaticModalsAfterTest();
});

describe("OrgUsersPermission list", () => {
  it(
    "lists the members with their joining time, administrators first and then the newest members",
    () => {
      renderUsers({ users: [CAROL, BOB, ME] });

      expect(bodyRows().map(nameOfRow)).toEqual([ADMIN_NAME, "Bob Builder", "Carol Coder"]);
      expect(within(rowOf(/Bob/)).getByText(/^2023-11-1[45] \d{2}:\d{2}$/)).toBeInTheDocument();
      // only a plain administrator carries the super user mark
      expect(within(rowOf(new RegExp(ADMIN_NAME))).getByText("icon-super-user.svg")).toBeInTheDocument();
      expect(within(rowOf(/Bob/)).queryByText("icon-super-user.svg")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "goes back to the groups from the breadcrumb of the all-members page",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      renderUsers();

      await user.click(screen.getByText(trans("settings.userGroups")));

      expect(push).toHaveBeenCalledWith("/setting/permission");
      expect(screen.getByText(trans("memberSettings.allMembers"))).toBeInTheDocument();
      expect(screen.getByText(trans("memberSettings.inviteUser"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  // COV-DEF-407: the comparator tests `a.role === SUPER_ADMIN_ROLE` in the branch that is meant to test `b`, so a super
  // administrator that is compared as the second element is not moved up (plans/coverage-defects.md).
  describe("a super administrator among newer members", () => {
    beforeEach(() => {
      renderUsers({ users: [SUPER, BOB, CAROL] });
    }, SETTING_TIMEOUT_MS);

    it("lists every member once (precondition, holds before and after a fix)", () => {
      expect(bodyRows().map(nameOfRow).sort()).toEqual(["Bob Builder", "Carol Coder", "Sue Super"]);
    });

    it.failing("COV-DEF-407 is listed before the plain members, as an administrator is", () => {
      expect(bodyRows().map(nameOfRow)[0]).toBe("Sue Super");
    });
  });
});

describe("OrgUsersPermission roles and operations", () => {
  it(
    "lets an organization administrator change another member's role but not their own",
    async () => {
      const user = setupUser();
      const page = renderUsers();
      expect(within(rowOf(new RegExp(ADMIN_NAME))).getByRole("combobox")).toBeDisabled();

      await user.click(within(rowOf(/Bob/)).getByRole("combobox"));
      const option = Array.from(document.querySelectorAll(".ant-select-item-option-content")).find((candidate) => candidate.textContent?.startsWith(trans("memberSettings.admin")));
      await user.click(option as HTMLElement);

      expect(page.actionsOfType(ReduxActionTypes.UPDATE_USER_ORG_ROLE)).toEqual([
        { type: ReduxActionTypes.UPDATE_USER_ORG_ROLE, payload: { role: "admin", userId: BOB.userId, orgId: ORG_ID } },
      ]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "disables every role selector for a viewer who is not an organization administrator and offers no operations",
    () => {
      const viewer = makeUser("member");
      renderUsers({ viewer, users: [orgUser(viewer.id, "Bob Member", "member"), CAROL] });

      for (const select of screen.getAllByRole("combobox")) {
        expect(select).toBeDisabled();
      }
      expect(screen.queryByText(trans("memberSettings.moveOutOrg"))).toBeNull();
      expect(screen.queryByText(trans("memberSettings.userDetail"))).toBeNull();
      // a member can still leave on their own row
      expect(within(rowOf(/Bob Member/)).getByText(trans("memberSettings.exitOrg"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "removes another member after the confirmation and refreshes the page",
    async () => {
      const user = setupUser();
      const page = renderUsers();

      await user.click(within(rowOf(/Bob/)).getByText(trans("memberSettings.moveOutOrg")));
      expect(await screen.findByText(/Are You Sure You Want to Remove User .*\? This Action Cannot Be Recovered\./)).toBeInTheDocument();
      expect(page.actionsOfType(ReduxActionTypes.DELETE_ORG_USER)).toEqual([]);
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: trans("memberSettings.moveOutOrg") }));

      expect(page.actionsOfType(ReduxActionTypes.DELETE_ORG_USER)).toEqual([
        { type: ReduxActionTypes.DELETE_ORG_USER, payload: { userId: BOB.userId, orgId: ORG_ID } },
      ]);
      await waitFor(() => expect(page.setModify).toHaveBeenCalledWith(true), { timeout: SEARCH_WAIT_MS });
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "uses the shorter removal text in a multi-workspace deployment",
    async () => {
      const user = setupUser();
      renderUsers({ workspaceMode: "SAAS", enableLogin: false });

      await user.click(within(rowOf(/Bob/)).getByText(trans("memberSettings.moveOutOrg")));

      expect(await screen.findByText(/from This Workspace\?$/)).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lets a member leave the organization after the confirmation, and the only administrator is told why not",
    async () => {
      const user = setupUser();
      const page = renderUsers({ users: [ME, SUPER, BOB] });

      await user.click(within(rowOf(new RegExp(ADMIN_NAME))).getByText(trans("memberSettings.exitOrg")));
      await screen.findByText(trans("memberSettings.exitOrgDesc"));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: trans("memberSettings.exitOrg") }));

      expect(page.actionsOfType(ReduxActionTypes.QUIT_ORG)).toEqual([{ type: ReduxActionTypes.QUIT_ORG, payload: { orgId: ORG_ID } }]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "replaces the leave action by a hint for the last administrator",
    () => {
      renderUsers({ users: [ME, BOB] });

      const mine = within(rowOf(new RegExp(ADMIN_NAME)));
      expect(mine.queryByText(trans("memberSettings.exitOrg"))).toBeNull();
      expect(mine.getByText("icon-question.svg")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("OrgUsersPermission password reset", () => {
  async function openResetConfirm(user: ReturnType<typeof setupUser>) {
    const handle = rowOf(/Bob/).querySelector("svg[tabindex='-1']") as HTMLElement;
    fireEvent.mouseEnter(handle);
    fireEvent.click(handle);
    fireEvent.mouseOver(handle);
    fireEvent.click(await screen.findByText(trans("userAuth.resetPassword")));
    await screen.findByText(/Reset User .*'s Password\. A New Password Will Be Generated After Reset\./);
    return user;
  }

  it(
    "offers no password reset when the deployment has no password login",
    () => {
      renderUsers({ enableLogin: false });

      expect(document.querySelector("svg[tabindex='-1']")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "resets after the confirmation and shows the new password with a button that copies it",
    async () => {
      const copy = stubExecCommandCopy();
      const user = setupUser();
      const { api, messages } = renderUsers({ post: { [RESET_URL]: { success: true, code: 1, message: "", data: NEW_PASSWORD } } });

      await openResetConfirm(user);
      expect(api.callsTo("post", RESET_URL)).toEqual([]);
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: trans("ok") }));

      await waitFor(() => expect(api.callsTo("post", RESET_URL)).toHaveLength(1));
      expect(api.callsTo("post", RESET_URL)[0].body).toEqual({ userId: BOB.userId });
      expect(await screen.findByText(NEW_PASSWORD)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: trans("userAuth.copyPassword") }));
      expect(copy.copied()).toEqual([NEW_PASSWORD]);
      expect(messages.success).toHaveBeenCalledWith(trans("copySuccess"));
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "shows the error when the reset fails",
    async () => {
      absorbFinallyRejections();
      const user = setupUser();
      const { messages } = renderUsers({ post: { [RESET_URL]: rejection(new Error("reset unavailable")) } });

      await openResetConfirm(user);
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: trans("ok") }));

      await waitFor(() => expect(messages.error).toHaveBeenCalledWith("reset unavailable"));
      expect(screen.queryByText(trans("userAuth.resetSuccess"))).toBeNull();
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "shows the server's message when the reset is refused",
    async () => {
      const user = setupUser();
      const { messages } = renderUsers({ post: { [RESET_URL]: { success: false, code: 5, message: "not allowed", data: null } } });

      await openResetConfirm(user);
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: trans("ok") }));

      await waitFor(() => expect(messages.error).toHaveBeenCalledWith("not allowed"));
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});
