import { render, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { renderSettingPage, SETTING_TIMEOUT_MS } from "test/settingAdmin/settingAdmin.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { DevGroupTip, GroupNameView, LAST_ADMIN_QUIT, QuestionTooltip, UserDetailPopup } from "./styledComponents";

const USER_ID = "u-1";
const DETAIL_URL = `/users/userDetail/${USER_ID}`;
const TITLE = "Bob Builder";
const REFUSED = { success: false, code: 5, message: "no such user", data: null };
const DETAIL = {
  success: true,
  data: {
    id: USER_ID,
    name: "Bob B.",
    email: "bob@example.com",
    avatarUrl: "",
    uiLanguage: "de",
    ip: "10.1.2.3",
    groups: [
      { groupName: "Editors", groupId: "g-1" },
      { groupName: "Readers", groupId: "g-2" },
    ],
    extra: {},
  },
};

beforeEach(() => {
  stubMatchMedia(false);
});

describe("GroupNameView", () => {
  it(
    "shows only the name for a plain group",
    () => {
      const { container } = render(<GroupNameView name="Editors" />);

      expect(container).toHaveTextContent("Editors");
      expect(container.querySelector("svg")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "adds the lock icon, the explanation icon and a suffix when they are given",
    () => {
      const { container } = render(<GroupNameView name="Developers" lock toolTip={DevGroupTip} suffix={<b>suffix</b>} />);

      expect(within(container).getByText("icon-lock.svg")).toBeInTheDocument();
      expect(within(container).getByText("icon-question.svg")).toBeInTheDocument();
      expect(within(container).getByText("suffix")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows a warning icon for a synchronised group whose source is gone, and not the sync icon next to it",
    () => {
      const { container } = render(<GroupNameView name="Synced" syncGroup warn />);

      expect(within(container).getByText("icon-warn.svg")).toBeInTheDocument();
      expect(within(container).queryByText("icon-manual.svg")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the sync icon for a synchronised group that is still backed by its source",
    () => {
      const { container } = render(<GroupNameView name="Synced" syncGroup />);

      expect(within(container).getByText("icon-manual.svg")).toBeInTheDocument();
      expect(within(container).queryByText("icon-warn.svg")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "gives the explanation text of its icons as tooltips",
    async () => {
      const user = setupUser();
      render(<QuestionTooltip title={LAST_ADMIN_QUIT} />);

      await user.hover(screen.getByText("icon-question.svg"));

      expect(await screen.findByText(trans("memberSettings.lastAdminQuit"))).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("UserDetailPopup", () => {
  it(
    "loads the user when it appears and shows the profile only after the link is clicked",
    async () => {
      const api = stubApi({ get: { [DETAIL_URL]: DETAIL } });
      const user = setupUser();
      renderSettingPage(<UserDetailPopup userId={USER_ID} title={TITLE} />);

      await waitFor(() => expect(api.callsTo("get", DETAIL_URL)).toHaveLength(1));
      expect(screen.queryByRole("dialog")).toBeNull();
      await user.click(screen.getByText(trans("memberSettings.userDetail")));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(TITLE)).toBeInTheDocument();
      expect(within(dialog).getByText("Bob B.")).toBeInTheDocument();
      expect(within(dialog).getByText("bob@example.com")).toBeInTheDocument();
      expect(within(dialog).getByText("Editors")).toBeInTheDocument();
      expect(within(dialog).getByText("Group ID: g-2")).toBeInTheDocument();
      expect(within(dialog).getByText("Language: de")).toBeInTheDocument();
      expect(within(dialog).getByText("IP Address: 10.1.2.3")).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows N/A for a user without name and email, and reloads the user when the dialog opens",
    async () => {
      const bare = { success: true, data: { ...DETAIL.data, name: "", email: "", groups: [] } };
      const api = stubApi({ get: { [DETAIL_URL]: bare } });
      const user = setupUser();
      renderSettingPage(<UserDetailPopup userId={USER_ID} title={TITLE} />);
      await waitFor(() => expect(api.callsTo("get", DETAIL_URL)).toHaveLength(1));

      await user.click(screen.getByText(trans("memberSettings.userDetail")));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getAllByText("N/A")).toHaveLength(2);
      // opening the dialog changes `visible`, which loads the user again
      await waitFor(() => expect(api.callsTo("get", DETAIL_URL)).toHaveLength(2));
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "requests nothing without a user id",
    () => {
      const api = stubApi({});

      renderSettingPage(<UserDetailPopup userId="" title={TITLE} />);

      expect(api.calls()).toEqual([]);
    },
    SETTING_TIMEOUT_MS
  );

  // COV-DEF-408: when the user cannot be loaded the popup stores the message in its `error` state but never renders it, so
  // the dialog opens empty (plans/coverage-defects.md).
  describe("a user that cannot be loaded", () => {
    let api: ReturnType<typeof stubApi>;
    beforeEach(async () => {
      api = stubApi({ get: { [DETAIL_URL]: rejection(new Error("detail service down")) } });
      renderSettingPage(<UserDetailPopup userId={USER_ID} title={TITLE} />);
      await waitFor(() => expect(api.callsTo("get", DETAIL_URL)).toHaveLength(1));
    }, SETTING_TIMEOUT_MS);

    it("opens a dialog with the user's title and no profile (precondition, holds before and after a fix)", async () => {
      await setupUser().click(screen.getByText(trans("memberSettings.userDetail")));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(TITLE)).toBeInTheDocument();
      expect(within(dialog).queryByText("bob@example.com")).toBeNull();
    });

    it.failing(
      "COV-DEF-408 tells the user why the details are missing",
      async () => {
        await setupUser().click(screen.getByText(trans("memberSettings.userDetail")));

        const dialog = await screen.findByRole("dialog");
        expect(await within(dialog).findByText(/detail service down/)).toBeInTheDocument();
      },
      SETTING_TIMEOUT_MS
    );
  });

  it(
    "also stays empty when the server refuses the request",
    async () => {
      const api = stubApi({ get: { [DETAIL_URL]: REFUSED } });
      const user = setupUser();
      renderSettingPage(<UserDetailPopup userId={USER_ID} title={TITLE} />);
      await waitFor(() => expect(api.callsTo("get", DETAIL_URL)).toHaveLength(1));

      await user.click(screen.getByText(trans("memberSettings.userDetail")));

      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).queryByText("bob@example.com")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});
