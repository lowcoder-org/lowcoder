import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { OrgUser } from "constants/orgConstants";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
// the dialog's table sits under a `pointer-events: none` ancestor of the shared modal styles, which user-event refuses to click
// through: the checkboxes are clicked with fireEvent
import { absorbFinallyRejections, makeUser, ORG_ID, renderSettingPage, SETTING_FLOW_TIMEOUT_MS, SETTING_TIMEOUT_MS, userSlice } from "test/settingAdmin/settingAdmin.test.helpers";
import AddGroupUserDialog from "./addGroupUserDialog";

const GROUP_ID = "g-ed";
const ADD_URL = `/groups/${GROUP_ID}/addMember`;
const OK_RESPONSE = { success: true, code: 1, message: "", data: true };
const SEARCH_DEBOUNCE_WAIT_MS = 3000;
const TRIGGER_TEXT = "Add somebody";
const JOIN_TIME = 1700000000000;

const orgUser = (userId: string, name: string, role = "member"): OrgUser => ({ userId, name, role, joinTime: JOIN_TIME });
const ALICE = orgUser("u-alice", "Alice Existing");
const BOB = orgUser("u-bob", "Bob Candidate");
const CAROL = orgUser("u-carol", "Carol Candidate");
const DAVE = orgUser("u-dave", "Dave Admin", "admin");
const ORG_USERS = [ALICE, BOB, CAROL, DAVE];

function renderDialog(options: { groupUsers?: any[]; orgUsers?: OrgUser[]; fetching?: boolean } = {}) {
  const setModify = jest.fn();
  const page = renderSettingPage(
    <AddGroupUserDialog
      groupId={GROUP_ID}
      orgId={ORG_ID}
      groupUsers={options.groupUsers ?? [{ userId: ALICE.userId, userName: ALICE.name, role: "member", joinTime: JOIN_TIME, groupId: GROUP_ID, orgId: ORG_ID }]}
      trigger={<button>{TRIGGER_TEXT}</button>}
      setModify={setModify}
      modify={false}
    />,
    {
      preloadedState: userSlice(makeUser("admin"), {
        ui: { org: { orgUsers: options.orgUsers ?? ORG_USERS, orgUsersFetching: options.fetching ?? false } },
      } as any),
    }
  );
  return { setModify, ...page };
}

async function openDialog(user: ReturnType<typeof setupUser>) {
  await user.click(screen.getByText(TRIGGER_TEXT));
  return screen.findByRole("dialog");
}

describe("AddGroupUserDialog", () => {
  it(
    "stays closed until the trigger is clicked, then loads the organization's users",
    async () => {
      const user = setupUser();
      const page = renderDialog();

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(page.actionsOfType(ReduxActionTypes.FETCH_ORG_ALL_USERS)).toEqual([]);
      await openDialog(user);

      expect(page.actionsOfType(ReduxActionTypes.FETCH_ORG_ALL_USERS)).toEqual([
        { type: ReduxActionTypes.FETCH_ORG_ALL_USERS, payload: { orgId: ORG_ID } },
      ]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "lists only the organization's users who are not in the group yet, with their joining time",
    async () => {
      const user = setupUser();
      renderDialog();

      const dialog = await openDialog(user);

      expect(within(dialog).getByText("Bob Candidate")).toBeInTheDocument();
      expect(within(dialog).getByText("Carol Candidate")).toBeInTheDocument();
      expect(within(dialog).getByText("Dave Admin")).toBeInTheDocument();
      expect(within(dialog).queryByText("Alice Existing")).toBeNull();
      expect(within(dialog).getAllByText(/^2023-11-1[45] \d{2}:\d{2}$/)).toHaveLength(3);
      // an administrator carries the super user mark
      expect(within(within(dialog).getByText("Dave Admin").parentElement!).getByText("icon-super-user.svg", { exact: false })).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the empty state when everybody is in the group already",
    async () => {
      const user = setupUser();
      renderDialog({ orgUsers: [ALICE] });

      const dialog = await openDialog(user);

      expect(within(dialog).queryByRole("checkbox")).toBeNull();
      expect(within(dialog).queryByText("Alice Existing")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "adds exactly the checked users as members, refreshes the group and closes",
    async () => {
      const api = stubApi({ post: { [ADD_URL]: OK_RESPONSE } });
      const user = setupUser();
      const page = renderDialog();
      const dialog = await openDialog(user);

      const checkboxes = within(dialog).getAllByRole("checkbox");
      expect(checkboxes).toHaveLength(3);
      fireEvent.click(checkboxes[0]);
      fireEvent.click(checkboxes[2]);
      fireEvent.click(checkboxes[2]); // unchecked again
      await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

      await waitFor(() => expect(page.actionsOfType(ReduxActionTypes.FETCH_GROUP_USERS)).toHaveLength(1));
      const added = api.callsTo("post", ADD_URL).map((call) => call.body);
      expect(added).toEqual([{ userId: BOB.userId, role: "member" }]);
      expect(page.actionsOfType(ReduxActionTypes.FETCH_GROUP_USERS)[0].payload).toEqual({ groupId: GROUP_ID });
      await waitFor(() => expect(page.setModify).toHaveBeenCalledWith(true), { timeout: SEARCH_DEBOUNCE_WAIT_MS });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "closes without adding anybody when nothing is checked",
    async () => {
      const api = stubApi({});
      const user = setupUser();
      renderDialog();
      const dialog = await openDialog(user);

      await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(api.calls()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "forgets the checked users when the dialog is closed with the close icon and opened again",
    async () => {
      const api = stubApi({ post: { [ADD_URL]: OK_RESPONSE } });
      const user = setupUser();
      renderDialog();
      let dialog = await openDialog(user);
      fireEvent.click(within(dialog).getAllByRole("checkbox")[0]);
      await user.click(within(dialog).getByText("icon-close.svg"));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

      dialog = await openDialog(user);
      expect(within(dialog).getAllByRole("checkbox").every((box) => !(box as HTMLInputElement).checked)).toBe(true);
      await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(api.callsTo("post", ADD_URL)).toEqual([]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "asks for the potential members of the group after the user stops typing in the search",
    async () => {
      const user = setupUser();
      const page = renderDialog();
      const dialog = await openDialog(user);

      await user.type(within(dialog).getByPlaceholderText(trans("memberSettings.searchMember")), "car");

      await waitFor(
        () =>
          expect(page.actionsOfType(ReduxActionTypes.FETCH_GROUP_POTENTIAL_MEMBERS).map((action) => action.payload)).toContainEqual({
            searchName: "car",
            groupId: GROUP_ID,
          }),
        { timeout: SEARCH_DEBOUNCE_WAIT_MS }
      );
      // typing three letters sent one search for the whole text
      const searched = page.actionsOfType(ReduxActionTypes.FETCH_GROUP_POTENTIAL_MEMBERS).map((action) => action.payload.searchName);
      expect(searched).not.toContain("c");
      expect(searched).not.toContain("ca");
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  // COV-DEF-409: the finish handler awaits `OrgApi.addGroupUser` without a try/catch, so when adding a member fails the
  // handler throws out of the loop: the loading state is never cleared, the dialog stays open and the user is never told.
  describe("a member that cannot be added", () => {
    let api: ReturnType<typeof stubApi>;
    beforeEach(async () => {
      // the footer of the dialog chains `.finally` on the rejected promise of the handler; without this the runner fails the test
      // on that unhandled rejection, which is part of the same defect
      absorbFinallyRejections();
      api = stubApi({ post: { [ADD_URL]: rejection(new Error("seat limit reached")) } });
      const user = setupUser();
      renderDialog();
      const dialog = await openDialog(user);
      fireEvent.click(within(dialog).getAllByRole("checkbox")[0]);
    }, SETTING_TIMEOUT_MS);

    it("shows the checked candidate before finishing (precondition, holds before and after a fix)", () => {
      const dialog = screen.getByRole("dialog");
      expect((within(dialog).getAllByRole("checkbox")[0] as HTMLInputElement).checked).toBe(true);
      expect(api.callsTo("post", ADD_URL)).toEqual([]);
    });

    it.failing(
      "COV-DEF-409 tells the user and leaves the dialog usable",
      async () => {
        // the button is taken once, before it starts loading: while it loads its accessible name changes
        const finishButton = within(screen.getByRole("dialog")).getByRole("button", { name: trans("finish") });
        await setupUser().click(finishButton);

        await waitFor(() => expect(api.callsTo("post", ADD_URL)).toHaveLength(1));
        await waitFor(() => expect(finishButton).not.toHaveClass("ant-btn-loading"));
      },
      SETTING_TIMEOUT_MS
    );
  });
});
