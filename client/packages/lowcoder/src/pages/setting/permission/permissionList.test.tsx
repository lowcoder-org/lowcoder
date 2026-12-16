import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { OrgGroup } from "constants/orgConstants";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  absorbFinallyRejections,
  destroyStaticModalsAfterTest,
  makeUser,
  ORG_ID,
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  silenceConsole,
  spyHistoryPush,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
import PermissionList from "./permissionList";

const GROUPS_URL = "/groups/list";
const CREATE_URL = "/groups";
const CREATE_TIME = 1700000000000;
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const REFUSED_RESPONSE = { success: false, code: 5, message: "group limit reached", data: false };
const REFRESH_DELAY_WAIT_MS = 3000;

const group = (groupId: string, groupName: string, extra: Partial<OrgGroup> = {}): OrgGroup => ({
  groupId,
  groupName,
  // the API sends milliseconds as a number although the type says string
  createTime: CREATE_TIME as unknown as string,
  visitorRole: "admin",
  ...extra,
});
const ALL_USERS = group("g-all", "All Users", { allUsersGroup: true });
const DEVELOPERS = group("g-dev", "Developers", { devGroup: true });
const EDITORS = group("g-ed", "Editors");
const SYNCED = group("g-sync", "Synced", { syncGroup: true });
const SYNCED_DELETABLE = group("g-syncdel", "Synced deletable", { syncGroup: true, syncDelete: true });
const MEMBER_GROUP = group("g-mem", "Readers", { visitorRole: "member" });
const NEW_GROUP_PREFIX = trans("memberSettings.newGroupPrefix");

const listResponse = (groups: OrgGroup[], total = groups.length) => ({ success: true, data: groups, total });
const ALL_GROUPS = [ALL_USERS, DEVELOPERS, EDITORS, SYNCED, SYNCED_DELETABLE, MEMBER_GROUP];

function Harness() {
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  return <PermissionList currentPage={currentPage} setCurrentPage={setCurrentPage} pageSize={pageSize} setPageSize={setPageSize} />;
}

function renderList(role: "admin" | "member" = "admin", orgId: string = ORG_ID) {
  return renderSettingPage(<Harness />, { preloadedState: userSlice(makeUser(role, { currentOrgId: orgId })) });
}

const rowOf = (name: string | RegExp) => screen.findByRole("row", { name });
/** The text of a row's first cell without the text of the icons that the test setup draws as `icon-*.svg`. */
const nameOfRow = (row: HTMLElement) => within(row).getAllByRole("cell")[0].textContent!.replace(/icon-[\w-]+\.svg/g, "");
const rowNamed = (name: string) => screen.getAllByRole("row").slice(1).find((row) => nameOfRow(row) === name)!;
const handleOf = (row: HTMLElement) => row.querySelector("svg[tabindex='-1']") as HTMLElement;
const manageButton = (row: HTMLElement) => within(row).queryByRole("button", { name: trans("memberSettings.manageBtn") });

async function openMenu(row: HTMLElement) {
  const handle = handleOf(row);
  fireEvent.mouseEnter(handle);
  fireEvent.click(handle);
  fireEvent.mouseOver(handle);
}

beforeEach(() => {
  destroyStaticModalsAfterTest();
});

describe("PermissionList rows", () => {
  it(
    "starts with the All Members row followed by the groups, without the all-users group itself",
    async () => {
      const api = stubApi({ get: { [GROUPS_URL]: listResponse(ALL_GROUPS) } });
      renderList();

      await rowOf(/Readers/);
      const rows = screen.getAllByRole("row").slice(1);
      expect(rows.map(nameOfRow)).toEqual([
        trans("memberSettings.allMembers"),
        "Developers",
        "Editors",
        "Synced",
        "Synced deletable",
        "Readers",
      ]);
      expect(screen.queryByText("All Users")).toBeNull();
      expect(api.callsTo("get", GROUPS_URL)[0].params).toEqual({ pageNum: 1, pageSize: 10 });
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the creation time of a group as a date, and nothing for the all-members row without one",
    async () => {
      stubApi({ get: { [GROUPS_URL]: listResponse([EDITORS]) } });
      renderList();

      const editors = within(await rowOf(/Editors/));
      expect(editors.getByText(/^2023-11-1[45] \d{2}:\d{2}$/)).toBeInTheDocument();
      const allMembers = within(rowNamed(trans("memberSettings.allMembers")));
      expect(allMembers.queryByText(/^\d{4}-\d{2}-\d{2}/)).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers Manage except for synchronised groups, and a menu only where the user may delete or rename",
    async () => {
      stubApi({ get: { [GROUPS_URL]: listResponse(ALL_GROUPS) } });
      renderList();

      await rowOf(/Editors/);
      const expectations: Record<string, { manage: boolean; menu: boolean }> = {
        [trans("memberSettings.allMembers")]: { manage: true, menu: false },
        Developers: { manage: true, menu: false }, // the developers group is locked
        Editors: { manage: true, menu: true },
        Synced: { manage: false, menu: false }, // synchronised: neither renamed nor deleted
        "Synced deletable": { manage: false, menu: true }, // deletable once the source group is gone
        Readers: { manage: true, menu: true }, // an org admin may delete it, a group member may not rename it
      };
      for (const [name, expected] of Object.entries(expectations)) {
        const row = rowNamed(name);
        expect({ name, manage: manageButton(row) !== null, menu: handleOf(row) !== null }).toEqual({ name, ...expected });
      }
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "hides the create and invite buttons from a member and offers no delete in the menu",
    async () => {
      stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS, EDITORS, MEMBER_GROUP]) } });
      renderList("member");

      await rowOf(/Editors/);
      expect(screen.queryByRole("button", { name: new RegExp(trans("memberSettings.createGroup")) })).toBeNull();
      expect(screen.queryByText(trans("memberSettings.inviteUser"))).toBeNull();
      // admin of the group, not of the org: may rename, may not delete
      const row = screen.getByRole("row", { name: /Editors/ });
      expect(handleOf(row)).not.toBeNull();
      await openMenu(row);
      expect(await screen.findByText(trans("rename"))).toBeInTheDocument();
      expect(screen.queryByText(trans("delete"))).toBeNull();
      // a plain member of the group gets no menu at all
      expect(handleOf(screen.getByRole("row", { name: /Readers/ }))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows only the all-members row, and logs, when the list cannot be loaded",
    async () => {
      const log = silenceConsole("error");
      stubApi({ get: { [GROUPS_URL]: rejection(new Error("offline")) } });
      renderList();

      await waitFor(() => expect(log).toHaveBeenCalledWith("ERROR: fetchFolderElements", expect.any(Error)));
      expect(screen.getAllByRole("row")).toHaveLength(2);
      expect(screen.getByRole("row", { name: new RegExp(trans("memberSettings.allMembers")) })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("PermissionList without data", () => {
  it(
    "renders nothing before the user's organization is known",
    () => {
      stubApi({ get: { [GROUPS_URL]: listResponse(ALL_GROUPS) } });

      const { container } = renderList("admin", "");

      expect(container.querySelector("table")).toBeNull();
      expect(screen.queryByText(trans("settings.userGroups"))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows only the all-members row when the answer carries no groups",
    async () => {
      stubApi({ get: { [GROUPS_URL]: { success: true } } });
      renderList();

      await screen.findByRole("row", { name: new RegExp(trans("memberSettings.allMembers")) });
      await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(2));
    },
    SETTING_TIMEOUT_MS
  );
});

describe("PermissionList navigation", () => {
  it(
    "opens a group from a row click",
    async () => {
      stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS, SYNCED]) } });
      const push = spyHistoryPush();
      const user = setupUser();
      renderList();

      await user.click(within(await rowOf(/Synced/)).getByText("Synced"));

      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith("/setting/permission/g-sync");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "opens the all-members page for its row",
    async () => {
      stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS]) } });
      const push = spyHistoryPush();
      const user = setupUser();
      renderList();

      await user.click(within(await rowOf(new RegExp(trans("memberSettings.allMembers")))).getByText(trans("memberSettings.allMembers")));

      expect(push).toHaveBeenCalledWith("/setting/permission/users");
    },
    SETTING_TIMEOUT_MS
  );

  // COV-DEF-406: the Manage button's click handler does not stop the event, so the row's click handler also runs and the same
  // page is pushed twice (as in the organization list, COV-DEF-405).
  describe("the Manage button", () => {
    let push: jest.SpyInstance;
    let manage: HTMLElement;
    beforeEach(async () => {
      stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS, EDITORS]) } });
      push = spyHistoryPush();
      renderList();
      manage = manageButton(await rowOf(/Editors/))!;
    }, SETTING_TIMEOUT_MS);

    it("opens the group's page (precondition, holds before and after a fix)", async () => {
      await setupUser().click(manage);

      expect(push).toHaveBeenLastCalledWith("/setting/permission/g-ed");
    });

    it.failing(
      "COV-DEF-406 adds one history entry, not one for the button and one for the row",
      async () => {
        await setupUser().click(manage);

        expect(push).toHaveBeenCalledWith("/setting/permission/g-ed");
        expect(push).toHaveBeenCalledTimes(1);
      },
      SETTING_TIMEOUT_MS
    );
  });
});

describe("PermissionList creating a group", () => {
  it(
    "creates a group named after the first free number, then reloads the list and the groups",
    async () => {
      const api = stubApi({
        get: { [GROUPS_URL]: listResponse([ALL_USERS, group("g-n1", `${NEW_GROUP_PREFIX}1`), group("g-n3", `${NEW_GROUP_PREFIX}3`)]) },
        post: { [CREATE_URL]: OK_RESPONSE },
      });
      const user = setupUser();
      const page = renderList();
      await rowOf(new RegExp(`${NEW_GROUP_PREFIX}3`));

      await user.click(screen.getByRole("button", { name: new RegExp(trans("memberSettings.createGroup")) }));

      await waitFor(() => expect(api.callsTo("post", CREATE_URL)).toHaveLength(1));
      expect(api.callsTo("post", CREATE_URL)[0].body).toEqual({ name: `${NEW_GROUP_PREFIX}4` });
      // the reload waits a moment for the server: the list is read again and the groups of the org are refreshed
      await waitFor(() => expect(api.callsTo("get", GROUPS_URL)).toHaveLength(2), { timeout: REFRESH_DELAY_WAIT_MS });
      expect(page.actionsOfType(ReduxActionTypes.FETCH_ORG_GROUPS)).toEqual([{ type: ReduxActionTypes.FETCH_ORG_GROUPS, payload: { orgId: ORG_ID } }]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it.each([
    ["refused", REFUSED_RESPONSE, REFUSED_RESPONSE.message],
    ["failed", rejection(new Error("server error")), "server error"],
  ])(
    "shows the error and reloads nothing when creating the group is %s",
    async (_name, answer, expectedMessage) => {
      const api = stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS]) }, post: { [CREATE_URL]: answer } });
      const user = setupUser();
      const page = renderList();
      await rowOf(new RegExp(trans("memberSettings.allMembers")));

      await user.click(screen.getByRole("button", { name: new RegExp(trans("memberSettings.createGroup")) }));

      await waitFor(() => expect(page.messages.error).toHaveBeenCalledWith(expectedMessage));
      expect(api.callsTo("get", GROUPS_URL)).toHaveLength(1);
      expect(page.actionsOfType(ReduxActionTypes.FETCH_ORG_GROUPS)).toEqual([]);
      await waitFor(() => expect(screen.getByRole("button", { name: new RegExp(trans("memberSettings.createGroup")) })).not.toHaveClass("ant-btn-loading"));
    },
    SETTING_TIMEOUT_MS
  );
});

describe("PermissionList deleting and renaming", () => {
  it(
    "deletes a group after the confirmation, then refreshes the groups and the list",
    async () => {
      const deleteUrl = `/groups/${EDITORS.groupId}`;
      const api = stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS, EDITORS]) }, delete: { [deleteUrl]: OK_RESPONSE } });
      const user = setupUser();
      const page = renderList();

      await openMenu(await rowOf(/Editors/));
      fireEvent.click(await screen.findByText(trans("delete")));
      expect(await screen.findByText(trans("memberSettings.deleteModalTitle"))).toBeInTheDocument();
      expect(api.callsTo("delete", deleteUrl)).toHaveLength(0);
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: trans("delete") }));

      await waitFor(() => expect(api.callsTo("delete", deleteUrl)).toHaveLength(1));
      expect(page.actionsOfType(ReduxActionTypes.FETCH_ORG_GROUPS)).toHaveLength(1);
      await waitFor(() => expect(api.callsTo("get", GROUPS_URL)).toHaveLength(2), { timeout: REFRESH_DELAY_WAIT_MS });
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "shows the error when the delete is refused and keeps the list as it is",
    async () => {
      absorbFinallyRejections();
      const deleteUrl = `/groups/${EDITORS.groupId}`;
      const api = stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS, EDITORS]) }, delete: { [deleteUrl]: REFUSED_RESPONSE } });
      const user = setupUser();
      const page = renderList();

      await openMenu(await rowOf(/Editors/));
      fireEvent.click(await screen.findByText(trans("delete")));
      await screen.findByText(trans("memberSettings.deleteModalTitle"));
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: trans("delete") }));

      await waitFor(() => expect(page.messages.error).toHaveBeenCalledWith(REFUSED_RESPONSE.message));
      expect(page.actionsOfType(ReduxActionTypes.FETCH_ORG_GROUPS)).toEqual([]);
      expect(api.callsTo("get", GROUPS_URL)).toHaveLength(1);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "renames a group in place and sends the new name",
    async () => {
      const api = stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS, EDITORS]) } });
      const push = spyHistoryPush();
      const user = setupUser();
      const page = renderList();

      await openMenu(await rowOf(/Editors/));
      fireEvent.click(await screen.findByText(trans("rename")));
      const editor = await screen.findByRole("textbox");
      await user.clear(editor);
      await user.type(editor, "Reviewers");
      // antd saves an edited title when the field loses focus
      fireEvent.blur(editor);

      expect(page.actionsOfType(ReduxActionTypes.UPDATE_GROUP_INFO)).toEqual([
        { type: ReduxActionTypes.UPDATE_GROUP_INFO, payload: { groupId: "g-ed", updates: { groupName: "Reviewers" }, orgId: ORG_ID } },
      ]);
      expect(push).not.toHaveBeenCalled();
      await waitFor(() => expect(api.callsTo("get", GROUPS_URL)).toHaveLength(2), { timeout: REFRESH_DELAY_WAIT_MS });
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "refuses a blank name with a warning, sends nothing, and does not navigate when the field is clicked",
    async () => {
      stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS, EDITORS]) } });
      const push = spyHistoryPush();
      const user = setupUser();
      const page = renderList();

      await openMenu(await rowOf(/Editors/));
      fireEvent.click(await screen.findByText(trans("rename")));
      const editor = await screen.findByRole("textbox");
      await user.click(editor);
      expect(push).not.toHaveBeenCalled();
      await user.clear(editor);
      await user.type(editor, "   ");
      fireEvent.blur(editor);

      expect(page.messages.warning).toHaveBeenCalledWith(trans("home.nameCheckMessage"));
      expect(page.actionsOfType(ReduxActionTypes.UPDATE_GROUP_INFO)).toEqual([]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});

describe("PermissionList paging", () => {
  it(
    "reads the next page when another page is chosen and no longer shows the all-members row there",
    async () => {
      const api = stubApi({ get: { [GROUPS_URL]: listResponse([ALL_USERS, EDITORS], 12) } });
      const user = setupUser();
      renderList();
      await rowOf(/Editors/);

      await user.click(screen.getByTitle("2"));

      await waitFor(() => expect(api.callsTo("get", GROUPS_URL)).toHaveLength(2));
      expect(api.callsTo("get", GROUPS_URL)[1].params).toEqual({ pageNum: 2, pageSize: 10 });
      await waitFor(() => expect(screen.queryByRole("row", { name: new RegExp(trans("memberSettings.allMembers")) })).toBeNull());
    },
    SETTING_TIMEOUT_MS
  );
});
