import { escapeRegExp } from "lodash";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  absorbFinallyRejections,
  destroyStaticModalsAfterTest,
  makeUser,
  ORG_ID,
  OTHER_ORG_ID,
  renderSettingPage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  silenceConsole,
  spyHistoryPush,
  userSlice,
} from "test/settingAdmin/settingAdmin.test.helpers";
// orgList.tsx calls dayjs `fromNow` without registering the relativeTime plugin; the app gets it from util/dateTimeUtils,
// which other pages import (without this import the table cannot render: COV-DEF-404).
import "util/dateTimeUtils";
import { OrgList } from "./orgList";

/** The test timeout on the CPU-starved CI runner: these cold renders took more than the 20 s of a developer machine on every attempt. */
const SLOW_RUNNER_TEST_TIMEOUT_MS = 120000;

const MEMBER_ORG_ID = "org-3";
const ORGS_URL = "/users/myorg?pageNum=1&pageSize=10";
const ORGS_SEARCH_URL = `${ORGS_URL}&orgName=beta`;
const ORGS_PAGE_2_URL = "/users/myorg?pageNum=2&pageSize=10";
const SEARCH_PLACEHOLDER = "Search organizations...";
const SEARCH_DEBOUNCE_WAIT_MS = 3000;

const orgItem = (orgId: string, orgName: string, extra: Record<string, unknown> = {}, isCurrentOrg = false) => ({
  orgView: { orgId, orgName, createdAt: 1, updatedAt: undefined, ...extra },
  isCurrentOrg,
});
const ORGS_RESPONSE = {
  success: true,
  data: {
    total: 3,
    data: [
      orgItem(ORG_ID, "Alpha", {}, true),
      orgItem(OTHER_ORG_ID, "Beta", { updatedAt: 1 }),
      orgItem(MEMBER_ORG_ID, "Gamma", { createdAt: undefined }),
      { orgView: undefined, isCurrentOrg: false },
      { orgView: { orgId: "", orgName: "No id" }, isCurrentOrg: false },
    ],
  },
};

const SAAS_CONFIG = { workspaceMode: "SAAS" };

function userWithOrgs() {
  return makeUser("admin", {
    orgs: [
      { id: ORG_ID, name: "Alpha", createdBy: "u", commonSettings: {} as any },
      { id: OTHER_ORG_ID, name: "Beta", createdBy: "u", commonSettings: {} as any },
      { id: MEMBER_ORG_ID, name: "Gamma", createdBy: "u", commonSettings: {} as any },
    ],
    orgRoleMap: new Map([
      [ORG_ID, "admin"],
      [OTHER_ORG_ID, "super_admin"],
      [MEMBER_ORG_ID, "member"],
    ]),
  });
}

function renderOrgList(options: { saas?: boolean } = {}) {
  const preloadedState = userSlice(userWithOrgs(), options.saas ? ({ ui: { config: { systemConfig: SAAS_CONFIG } } } as any) : {});
  return renderSettingPage(<OrgList />, { preloadedState });
}

const rowOf = async (name: string) => within(await screen.findByRole("row", { name: new RegExp(name) }));

beforeEach(() => {
  destroyStaticModalsAfterTest();
});

describe("OrgList listing", () => {
  it(
    "lists the organizations the API returns with their dates, and skips entries without an organization id",
    async () => {
      const api = stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      renderOrgList();

      const alpha = await rowOf("Alpha");
      expect(alpha.getByText(/years ago/)).toBeInTheDocument();
      // a missing update time is a dash
      expect(alpha.getAllByText("-")).toHaveLength(1);
      expect(within(screen.getByRole("row", { name: /Beta/ })).getAllByText(/years ago/)).toHaveLength(2);
      // an organization without dates shows a dash in both date columns
      expect(within(screen.getByRole("row", { name: /Gamma/ })).getAllByText("-")).toHaveLength(1 + 1);
      expect(screen.queryByText("No id")).toBeNull();
      // header row + three organizations
      expect(screen.getAllByRole("row")).toHaveLength(4);
      expect(api.callsTo("get", ORGS_URL)).toHaveLength(1);
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "marks the current organization and offers Switch only for the others",
    async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      renderOrgList();

      const alpha = await rowOf("Alpha");
      expect(alpha.queryByRole("button", { name: new RegExp(trans("profile.switchWorkspace")) })).toBeNull();
      // the current organization carries the check icon, the others do not
      expect(alpha.getByText("icon-checkout.svg")).toBeInTheDocument();
      expect((await rowOf("Beta")).queryByText("icon-checkout.svg")).toBeNull();
      expect((await rowOf("Beta")).getByRole("button", { name: new RegExp(trans("profile.switchWorkspace")) })).toBeInTheDocument();
      expect((await rowOf("Gamma")).getByRole("button", { name: new RegExp(trans("profile.switchWorkspace")) })).toBeInTheDocument();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "offers Edit for the organizations the user administrates, super administrators included, and not for others",
    async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      renderOrgList();

      const edit = new RegExp(`^${trans("edit")}$`);
      expect((await rowOf("Alpha")).getByRole("button", { name: edit })).toBeInTheDocument();
      expect((await rowOf("Beta")).getByRole("button", { name: edit })).toBeInTheDocument();
      expect((await rowOf("Gamma")).queryByRole("button", { name: edit })).toBeNull();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "shows an empty table, and logs, when the request fails or answers without success",
    async () => {
      const log = silenceConsole("error");
      stubApi({ get: { [ORGS_URL]: rejection(new Error("offline")) } });
      renderOrgList();

      await waitFor(() => expect(log).toHaveBeenCalledWith("Error fetching workspaces:", expect.any(Error)));
      expect(screen.queryByRole("row", { name: /Alpha/ })).toBeNull();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "keeps the table empty when the answer says it failed",
    async () => {
      const api = stubApi({ get: { [ORGS_URL]: { success: false, data: { data: [orgItem(ORG_ID, "Alpha")], total: 1 } } } });
      renderOrgList();

      await waitFor(() => expect(api.callsTo("get", ORGS_URL)).toHaveLength(1));
      await waitFor(() => expect(document.querySelector(".ant-spin")).toBeNull());
      expect(screen.queryByText("Alpha")).toBeNull();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );
});

describe("OrgList actions", () => {
  it(
    "opens the organization's page from a row click",
    async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      const push = spyHistoryPush();
      const user = setupUser();
      renderOrgList();

      await user.click((await rowOf("Gamma")).getByText("Gamma"));

      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith(`/setting/organization/${MEMBER_ORG_ID}`);
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  // COV-DEF-405: the Edit button's click handler does not stop the event, so the row's own click handler also runs and the
  // same page is pushed twice (the user needs two Back steps). The Switch button of the same row stops the event.
  describe("the Edit button", () => {
    let push: jest.SpyInstance;
    let edit: HTMLElement;
    beforeEach(async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      push = spyHistoryPush();
      renderOrgList();
      edit = (await rowOf("Beta")).getByRole("button", { name: new RegExp(`^${trans("edit")}$`) });
    }, SETTING_TIMEOUT_MS);

    it("opens the organization's page (precondition, holds before and after a fix)", async () => {
      await setupUser().click(edit);

      expect(push).toHaveBeenLastCalledWith(`/setting/organization/${OTHER_ORG_ID}`);
    });

    it.failing(
      "COV-DEF-405 adds one history entry, not one for the button and one for the row",
      async () => {
        await setupUser().click(edit);

        expect(push).toHaveBeenCalledWith(`/setting/organization/${OTHER_ORG_ID}`);
        expect(push).toHaveBeenCalledTimes(1);
      },
      SETTING_TIMEOUT_MS
    );
  });

  it(
    "switches workspace from the row's button without opening the row",
    async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      const push = spyHistoryPush();
      const user = setupUser();
      const page = renderOrgList();

      await user.click((await rowOf("Gamma")).getByRole("button", { name: new RegExp(trans("profile.switchWorkspace")) }));

      expect(page.actionsOfType(ReduxActionTypes.SWITCH_ORG)).toEqual([{ type: ReduxActionTypes.SWITCH_ORG, payload: { orgId: MEMBER_ORG_ID } }]);
      expect(push).not.toHaveBeenCalled();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it.each([
    ["SaaS", true],
    ["enterprise", false],
  ])(
    "offers creating a workspace only in a multi-workspace deployment (%s: %s)",
    async (_name, saas) => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      const user = setupUser();
      const page = renderOrgList({ saas });
      await rowOf("Alpha");

      const create = screen.queryByRole("button", { name: new RegExp(escapeRegExp(trans("orgSettings.createOrg"))) });
      expect(create !== null).toBe(saas);
      if (create) {
        await user.click(create);
        const [action] = page.actionsOfType(ReduxActionTypes.CREATE_ORG);
        // named after the first free "New workspace" name
        expect(action.payload.orgName).toContain(trans("orgSettings.newOrg").trim());
      }
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );
});

describe("OrgList search and paging", () => {
  it(
    "searches by name after the user stops typing, from the first page",
    async () => {
      const api = stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE, [ORGS_SEARCH_URL]: { success: true, data: { total: 1, data: [orgItem(OTHER_ORG_ID, "Beta")] } } } });
      const user = setupUser();
      renderOrgList();
      await rowOf("Alpha");

      await user.type(screen.getByPlaceholderText(SEARCH_PLACEHOLDER), "beta");

      await waitFor(() => expect(api.callsTo("get", ORGS_SEARCH_URL)).toHaveLength(1), { timeout: SEARCH_DEBOUNCE_WAIT_MS });
      // typing four letters sent one request, not four
      expect(api.calls().filter((call) => call.url.includes("orgName"))).toHaveLength(1);
      await waitFor(() => expect(screen.queryByRole("row", { name: /Alpha/ })).toBeNull());
      expect(screen.getByRole("row", { name: /Beta/ })).toBeInTheDocument();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "pages through a long list and shows the range",
    async () => {
      const many = Array.from({ length: 10 }, (_, index) => orgItem(`org-p${index}`, `Page org ${index}`));
      const api = stubApi({
        get: {
          [ORGS_URL]: { success: true, data: { total: 12, data: many } },
          [ORGS_PAGE_2_URL]: { success: true, data: { total: 12, data: [orgItem("org-x", "Last org")] } },
        },
      });
      const user = setupUser();
      renderOrgList();

      expect(await screen.findByText("1-10 of 12 organizations")).toBeInTheDocument();
      await user.click(screen.getByTitle("2"));

      await waitFor(() => expect(api.callsTo("get", ORGS_PAGE_2_URL)).toHaveLength(1));
      expect(await screen.findByText("Last org")).toBeInTheDocument();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "shows no pager when everything fits on one page",
    async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      renderOrgList();
      await rowOf("Alpha");

      expect(document.querySelector(".ant-pagination")).toBeNull();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "reloads the list when the number of the user's organizations changes",
    async () => {
      const api = stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      const page = renderOrgList();
      await rowOf("Alpha");
      expect(api.callsTo("get", ORGS_URL)).toHaveLength(1);

      act(() => {
        page.store.dispatch({
          type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS,
          payload: { ...userWithOrgs(), orgs: userWithOrgs().orgs.slice(0, 2) },
        });
      });

      await waitFor(() => expect(api.callsTo("get", ORGS_URL)).toHaveLength(2));
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );
});

describe("OrgList deleting", () => {
  /** Opens the row's menu (an icon with tabindex -1) and returns its Delete entry. */
  async function openDeleteMenu(name: string) {
    const row = await screen.findByRole("row", { name: new RegExp(name) });
    const handle = row.querySelector("svg[tabindex='-1']") as HTMLElement;
    fireEvent.mouseEnter(handle);
    fireEvent.click(handle);
    fireEvent.mouseOver(handle);
    return screen.findByText(trans("delete"));
  }

  const confirmButton = () => within(screen.getByRole("dialog")).getByRole("button", { name: trans("orgSettings.deleteModalBtn") });
  const nameInput = () => screen.getByPlaceholderText(trans("orgSettings.orgName"));

  it(
    "offers deleting only an organization the user administrates, and only while another one is administrated too",
    async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      renderOrgList();

      await screen.findByRole("row", { name: /Alpha/ });
      expect(screen.getByRole("row", { name: /Alpha/ }).querySelector("svg[tabindex='-1']")).not.toBeNull();
      expect(screen.getByRole("row", { name: /Beta/ }).querySelector("svg[tabindex='-1']")).not.toBeNull();
      expect(screen.getByRole("row", { name: /Gamma/ }).querySelector("svg[tabindex='-1']")).toBeNull();
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "never offers deleting when the user administrates a single organization",
    async () => {
      stubApi({ get: { [ORGS_URL]: { success: true, data: { total: 2, data: [orgItem(ORG_ID, "Alpha", {}, true), orgItem(MEMBER_ORG_ID, "Gamma")] } } } });
      renderOrgList();

      await screen.findByRole("row", { name: /Alpha/ });
      expect(document.querySelectorAll("svg[tabindex='-1']")).toHaveLength(0);
    },
    SLOW_RUNNER_TEST_TIMEOUT_MS
  );

  it(
    "deletes the organization only after its exact name is typed into the confirmation",
    async () => {
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      const user = setupUser();
      const page = renderOrgList();

      fireEvent.click(await openDeleteMenu("Beta"));
      expect(await screen.findByText(trans("orgSettings.deleteModalTitle"))).toBeInTheDocument();
      expect(page.actionsOfType(ReduxActionTypes.DELETE_ORG)).toEqual([]);
      await user.type(nameInput(), "Beta");
      await user.click(confirmButton());

      await waitFor(() =>
        expect(page.actionsOfType(ReduxActionTypes.DELETE_ORG)).toEqual([{ type: ReduxActionTypes.DELETE_ORG, payload: { orgId: OTHER_ORG_ID } }])
      );
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "keeps the confirmation open and names the mistake when the typed name is wrong",
    async () => {
      absorbFinallyRejections();
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      const user = setupUser();
      const page = renderOrgList();

      fireEvent.click(await openDeleteMenu("Beta"));
      await screen.findByText(trans("orgSettings.deleteModalTitle"));
      await user.type(nameInput(), "Betaa");
      await user.click(confirmButton());

      expect(await screen.findByText(trans("orgSettings.deleteModalErr"))).toBeInTheDocument();
      expect(page.actionsOfType(ReduxActionTypes.DELETE_ORG)).toEqual([]);
      expect(screen.getByText(trans("orgSettings.deleteModalTitle"))).toBeInTheDocument();
    },
    SETTING_FLOW_TIMEOUT_MS
  );

  it(
    "asks for the name when the confirmation is submitted empty, and cancelling clears what was typed",
    async () => {
      absorbFinallyRejections();
      stubApi({ get: { [ORGS_URL]: ORGS_RESPONSE } });
      const user = setupUser();
      const page = renderOrgList();

      fireEvent.click(await openDeleteMenu("Beta"));
      await screen.findByText(trans("orgSettings.deleteModalTitle"));
      await user.click(confirmButton());
      expect(await screen.findByText(trans("orgSettings.deleteModalTip"))).toBeInTheDocument();
      expect(page.actionsOfType(ReduxActionTypes.DELETE_ORG)).toEqual([]);

      await user.type(nameInput(), "Be");
      await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: trans("cancel") }));
      await waitFor(() => expect(screen.queryByText(trans("orgSettings.deleteModalTitle"))).toBeNull());
      expect(page.actionsOfType(ReduxActionTypes.DELETE_ORG)).toEqual([]);
    },
    SETTING_FLOW_TIMEOUT_MS
  );
});
