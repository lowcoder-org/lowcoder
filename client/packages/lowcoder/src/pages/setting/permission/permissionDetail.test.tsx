import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { GroupUser, OrgGroup } from "constants/orgConstants";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  ADMIN_ID,
  ADMIN_NAME,
  makeUser,
  ORG_ID,
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  silenceConsole,
  spyHistoryPush,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import PermissionDetail from "./permissionDetail";

const GROUPS_URL = "/groups/list";
const GROUP_ID = "g-ed";
const MEMBERS_URL = `/groups/${GROUP_ID}/members`;
const ALL_USERS_GROUP_ID = "g-all";
const ALL_USERS_MEMBERS_URL = `/groups/${ALL_USERS_GROUP_ID}/members`;
const DEBOUNCE_WAIT_MS = 3000;
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };

const EDITORS: OrgGroup = { groupId: GROUP_ID, groupName: "Editors", visitorRole: "admin" };
const ALL_USERS: OrgGroup = { groupId: ALL_USERS_GROUP_ID, groupName: "All Users", allUsersGroup: true };

const member = (userId: string, userName: string, role: string, joinTime: number): GroupUser => ({ userId, userName, role, joinTime, groupId: GROUP_ID, orgId: ORG_ID });
const ME = member(ADMIN_ID, ADMIN_NAME, "admin", 1700000000000);
const BOB = member("u-bob", "Bob Builder", "member", 1700002000000);
const CAROL = member("u-carol", "Carol Coder", "member", 1700001000000);
const SECOND_ADMIN = member("u-dave", "Dave Admin", "admin", 1700003000000);

const membersResponse = (members: GroupUser[], visitorRole = "admin") => ({ success: true, data: { members, total: members.length, visitorRole } });
const detailResponse = (userId: string) => ({
  success: true,
  data: { id: userId, name: `Detail of ${userId}`, email: `${userId}@example.com`, avatarUrl: "", uiLanguage: "en", ip: "10.0.0.1", groups: [{ groupName: "Editors", groupId: GROUP_ID }], extra: {} },
});
const detailRoutes = (ids: string[]) => Object.fromEntries(ids.map((id) => [`/users/userDetail/${id}`, detailResponse(id)]));

function renderDetail(options: { groups?: OrgGroup[]; members?: unknown; groupId?: string; role?: "admin" | "member"; membersUrl?: string; orgId?: string } = {}) {
  const members = options.members ?? membersResponse([ME, CAROL, BOB]);
  const api = stubApi({
    get: {
      [GROUPS_URL]: { success: true, data: options.groups ?? [ALL_USERS, EDITORS], total: 2 },
      [options.membersUrl ?? MEMBERS_URL]: members as any,
      ...detailRoutes([ME, BOB, CAROL, SECOND_ADMIN].map((u) => u.userId)),
    },
  });
  const page = renderSettingPage(<PermissionDetail currentPageProp={1} pageSizeProp={10} />, {
    preloadedState: userSlice(makeUser(options.role ?? "admin", { currentOrgId: options.orgId ?? ORG_ID })),
    route: `/setting/permission/${options.groupId ?? GROUP_ID}`,
    path: "/setting/permission/:groupId",
  });
  return { api, ...page };
}

const bodyRows = () => screen.getAllByRole("row").slice(1);
const rowOf = (name: RegExp) => screen.findByRole("row", { name });
/** The user name of a row: the title of the name span (the avatar draws the initials as text too). */
const nameOfRow = (row: HTMLElement) => row.querySelector("td span[title]")!.getAttribute("title")!;

/** Opens an antd select and clicks the option whose text starts with `optionText`. */
async function pickOption(user: ReturnType<typeof setupUser>, combobox: HTMLElement, optionText: string) {
  await user.click(combobox);
  const options = Array.from(document.querySelectorAll(".ant-select-item-option-content"));
  const option = options.find((candidate) => candidate.textContent?.startsWith(optionText));
  await user.click(option as HTMLElement);
}

describe("PermissionDetail group page", () => {
  it(
    "loads the group and lists its administrators first and then the newest members first",
    async () => {
      const { api } = renderDetail({ members: membersResponse([CAROL, BOB, ME, SECOND_ADMIN]) });

      await rowOf(/Carol/);
      const names = bodyRows().map(nameOfRow);
      expect(names.slice(0, 2).sort()).toEqual([ADMIN_NAME, "Dave Admin"]);
      expect(names.slice(2)).toEqual(["Bob Builder", "Carol Coder"]);
      // the group list is read first, then the members of the group the route names
      expect(api.callsTo("get", GROUPS_URL)[0].params).toEqual({ pageNum: 1, pageSize: 10 });
      expect(api.callsTo("get", MEMBERS_URL)[0].params).toEqual({ pageNum: 1, pageSize: 10 });
      expect(screen.getByText("Editors")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows each member's joining time as a date and role",
    async () => {
      renderDetail();

      const bob = within(await rowOf(/Bob/));
      expect(bob.getByText(/^2023-11-1[45] \d{2}:\d{2}$/)).toBeInTheDocument();
      expect(bob.getByText(trans("memberSettings.member"), { selector: ".ant-select-selection-item" })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "renders nothing but the container when the group of the route does not exist",
    async () => {
      const log = silenceConsole("error");
      const { api } = renderDetail({ groupId: "g-missing" });

      await waitFor(() => expect(api.callsTo("get", GROUPS_URL)).toHaveLength(1));
      expect(screen.queryByText("Editors")).toBeNull();
      expect(screen.queryByRole("table")).toBeNull();
      expect(api.callsTo("get", MEMBERS_URL)).toEqual([]);
      expect(log).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "logs and stays empty when the groups cannot be loaded",
    async () => {
      const log = silenceConsole("error");
      stubApi({ get: { [GROUPS_URL]: rejection(new Error("offline")) } });
      renderSettingPage(<PermissionDetail currentPageProp={1} pageSizeProp={10} />, {
        preloadedState: userSlice(makeUser("admin")),
        route: `/setting/permission/${GROUP_ID}`,
        path: "/setting/permission/:groupId",
      });

      await waitFor(() => expect(log).toHaveBeenCalledWith("ERROR: fetchFolderElements", expect.any(Error)));
      expect(screen.queryByRole("table")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "opens the all-members page with the members of the group that holds everyone",
    async () => {
      const { api } = renderDetail({ groupId: "users", membersUrl: ALL_USERS_MEMBERS_URL, members: membersResponse([ME, BOB]) });

      await rowOf(/Bob/);
      expect(api.callsTo("get", ALL_USERS_MEMBERS_URL)).not.toHaveLength(0);
      expect(api.callsTo("get", MEMBERS_URL)).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "tells the user when the members cannot be loaded",
    async () => {
      const log = silenceConsole("error");
      renderDetail({ members: rejection(new Error("members down")) });

      expect(await screen.findByText("Failed to load group users. Please try again.")).toBeInTheDocument();
      expect(log).toHaveBeenCalledWith("Failed to fetch data:", expect.any(Error));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "goes back to the group list from the breadcrumb",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      renderDetail();
      await rowOf(/Bob/);

      await user.click(screen.getByText(trans("settings.userGroups")));

      expect(push).toHaveBeenCalledWith("/setting/permission");
    },
    SETTING_TIMEOUT_MS
  );
});

describe("PermissionDetail edge states", () => {
  it(
    "shows an empty table when the answer carries no members",
    async () => {
      renderDetail({ members: { success: true, data: { visitorRole: "admin" } } });

      expect(await screen.findByText(trans("memberSettings.addMember"))).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByText("Failed to load group users. Please try again.")).toBeNull());
      expect(bodyRows().filter((row) => row.querySelector("td span[title]"))).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows a locked developer group's name with its explanation, also to a member of the group",
    async () => {
      renderDetail({ groups: [ALL_USERS, { ...EDITORS, devGroup: true }], members: membersResponse([ME, BOB], "member") });

      await rowOf(/Bob/);
      const header = screen.getByText(trans("settings.userGroups")).parentElement!;
      expect(within(header).getByText("Editors")).toBeInTheDocument();
      expect(within(header).getByText("icon-question.svg", { exact: false })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "renders nothing while the user's organization is unknown",
    async () => {
      const { container } = renderDetail({ orgId: "" });

      await waitFor(() => expect(container.querySelector("table")).toBeNull());
      expect(screen.queryByText("Editors")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("PermissionDetail member management", () => {
  it(
    "offers the filter, search and add-member controls to a group administrator",
    async () => {
      renderDetail();
      await rowOf(/Bob/);

      expect(screen.getByPlaceholderText(trans("memberSettings.searchMember"))).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(trans("memberSettings.addMember")) })).toBeInTheDocument();
      // the role filter starts on "All"
      expect(screen.getAllByRole("combobox")[0].closest(".ant-select")).toHaveTextContent("All");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers those controls to nobody who is only a member of the group",
    async () => {
      renderDetail({ members: membersResponse([ME, BOB], "member") });
      await rowOf(/Bob/);
      expect(screen.queryByPlaceholderText(trans("memberSettings.searchMember"))).toBeNull();
      expect(screen.queryByRole("button", { name: new RegExp(trans("memberSettings.addMember")) })).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers no controls and no operations for a synchronised group",
    async () => {
      renderDetail({ groups: [ALL_USERS, { ...EDITORS, syncGroup: true }] });

      await rowOf(/Bob/);
      expect(screen.queryByPlaceholderText(trans("memberSettings.searchMember"))).toBeNull();
      expect(screen.queryByText(trans("memberSettings.moveOutGroup"))).toBeNull();
      expect(screen.queryByText(trans("memberSettings.exitGroup"))).toBeNull();
      expect(within(await rowOf(/Bob/)).getAllByRole("combobox")[0]).toBeDisabled();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lets the user change another member's role but not their own",
    async () => {
      const user = setupUser();
      const page = renderDetail();
      const mine = await rowOf(new RegExp(ADMIN_NAME));
      const bob = await rowOf(/Bob/);
      expect(within(mine).getByRole("combobox")).toBeDisabled();

      await pickOption(user, within(bob).getByRole("combobox"), trans("memberSettings.admin"));

      expect(page.actionsOfType(ReduxActionTypes.UPDATE_USER_GROUP_ROLE)).toEqual([
        { type: ReduxActionTypes.UPDATE_USER_GROUP_ROLE, payload: { role: "admin", userId: BOB.userId, groupId: GROUP_ID } },
      ]);
      // the page reads the members again after the change
      await waitFor(() => expect(page.api.callsTo("get", MEMBERS_URL).length).toBeGreaterThanOrEqual(2), { timeout: DEBOUNCE_WAIT_MS });
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "removes another member from the group and reads the members again",
    async () => {
      const user = setupUser();
      const page = renderDetail();
      const bob = await rowOf(/Bob/);
      const before = page.api.callsTo("get", MEMBERS_URL).length;

      await user.click(within(bob).getByText(trans("memberSettings.moveOutGroup")));

      expect(page.actionsOfType(ReduxActionTypes.DELETE_GROUP_USER)).toEqual([
        { type: ReduxActionTypes.DELETE_GROUP_USER, payload: { userId: BOB.userId, groupId: GROUP_ID } },
      ]);
      await waitFor(() => expect(page.api.callsTo("get", MEMBERS_URL).length).toBeGreaterThan(before), { timeout: DEBOUNCE_WAIT_MS });
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "lets a member leave the group, and shows the last administrator why they cannot",
    async () => {
      const user = setupUser();
      const page = renderDetail({ members: membersResponse([ME, SECOND_ADMIN, BOB]) });
      const mine = await rowOf(new RegExp(ADMIN_NAME));

      await user.click(within(mine).getByText(trans("memberSettings.exitGroup")));

      expect(page.actionsOfType(ReduxActionTypes.QUIT_GROUP)).toEqual([
        { type: ReduxActionTypes.QUIT_GROUP, payload: { groupId: GROUP_ID, userId: ADMIN_ID } },
      ]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "replaces the leave action by a hint for the only administrator",
    async () => {
      renderDetail({ members: membersResponse([ME, BOB]) });
      const mine = await rowOf(new RegExp(ADMIN_NAME));

      expect(within(mine).queryByText(trans("memberSettings.exitGroup"))).toBeNull();
      expect(within(mine).getByText("icon-question.svg", { exact: false })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "searches the members by name after the user stops typing",
    async () => {
      const user = setupUser();
      const { api } = renderDetail();
      await rowOf(/Bob/);

      await user.type(screen.getByPlaceholderText(trans("memberSettings.searchMember")), "bob");

      await waitFor(() => expect(api.callsTo("get", MEMBERS_URL).some((call) => (call.params as any)?.search === "bob")).toBe(true), { timeout: DEBOUNCE_WAIT_MS });
      // one search for the whole word, not one per letter
      expect(api.callsTo("get", MEMBERS_URL).filter((call) => ["b", "bo"].includes((call.params as any)?.search))).toEqual([]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "filters the members by role",
    async () => {
      const user = setupUser();
      const { api } = renderDetail();
      await rowOf(/Bob/);

      await pickOption(user, screen.getAllByRole("combobox")[0], trans("memberSettings.member"));

      await waitFor(() => expect(api.callsTo("get", MEMBERS_URL).some((call) => (call.params as any)?.role === "member")).toBe(true), { timeout: DEBOUNCE_WAIT_MS });
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});

describe("PermissionDetail user details", () => {
  it(
    "shows an organization administrator the details of a member in a dialog",
    async () => {
      const user = setupUser();
      const { api } = renderDetail();
      const bob = await rowOf(/Bob/);

      await user.click(within(bob).getByText(trans("memberSettings.userDetail")));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Detail of u-bob")).toBeInTheDocument();
      expect(within(dialog).getByText("u-bob@example.com")).toBeInTheDocument();
      expect(within(dialog).getByText("IP Address: 10.0.0.1")).toBeInTheDocument();
      expect(within(dialog).getByText("Group ID: g-ed")).toBeInTheDocument();
      expect(api.callsTo("get", "/users/userDetail/u-bob").length).toBeGreaterThanOrEqual(1);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "gives no detail link to a user who does not administrate the organization",
    async () => {
      renderDetail({ role: "member" });

      await rowOf(/Bob/);
      expect(screen.queryByText(trans("memberSettings.userDetail"))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});
