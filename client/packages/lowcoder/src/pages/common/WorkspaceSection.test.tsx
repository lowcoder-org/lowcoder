import { act, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ORGANIZATION_SETTING } from "constants/routesURL";
import { trans } from "i18n";
import UserApi from "api/userApi";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import WorkspaceSectionComponent from "./WorkspaceSection";

const SECTION_TIMEOUT = 20000;
const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 500;
const LIST_URL = (page: number, search?: string) =>
  `${UserApi.myOrgsURL}?pageNum=${page}&pageSize=${PAGE_SIZE}${search ? `&orgName=${search}` : ""}`;

const orgItem = (orgId: string, orgName: string, isCurrentOrg = false) => ({ isCurrentOrg, orgView: { orgId, orgName } });
const listAnswer = (items: ReturnType<typeof orgItem>[], total = items.length) => ({
  success: true,
  data: { data: items, pageNum: 1, pageSize: PAGE_SIZE, total },
});
const SAAS_STATE = { ui: { config: { systemConfig: { workspaceMode: "SAAS" } } } };

beforeEach(() => {
  stubMatchMedia(false);
  history.replace("/start");
  registerRestorer(() => history.replace("/"));
});

function renderSection(options: { workspaces?: unknown; mode?: string; user?: ReturnType<typeof signedInUser>; onClose?: jest.Mock } = {}) {
  const user = options.user ?? signedInUser();
  const onClose = options.onClose ?? jest.fn();
  const api = stubApi({ get: { [LIST_URL(1)]: options.workspaces ?? listAnswer([orgItem("org-1", "Org One", true), orgItem("org-2", "Org Two")]) } });
  const state = userState(user, { ui: { config: { systemConfig: { workspaceMode: options.mode ?? "SAAS" } } } } as any);
  const rendered = renderAppPageWithActions(<WorkspaceSectionComponent user={user} isDropdownOpen={true} onClose={onClose} />, {
    preloadedState: state,
  });
  return { ...rendered, api, onClose, user };
}

describe("WorkspaceSection", () => {
  it(
    "renders nothing outside the multi workspace mode",
    async () => {
      const { container, api } = renderSection({ mode: "ENTERPRISE" });
      await waitFor(() => expect(api.callsTo("get", LIST_URL(1))).toHaveLength(1));
      expect(container.textContent).toBe("");
    },
    SECTION_TIMEOUT
  );

  it(
    "lists the workspaces of the user",
    async () => {
      renderSection();
      expect(screen.getByText(trans("profile.switchOrg"))).toBeInTheDocument();
      expect(await screen.findByText("Org One")).toBeInTheDocument();
      expect(screen.getByText("Org Two")).toBeInTheDocument();
      expect(screen.queryByText("No workspaces available")).toBeNull();
    },
    SECTION_TIMEOUT
  );

  it(
    "shows a spinner while the list loads",
    async () => {
      const { container } = renderSection();
      expect(container.querySelector(".ant-spin")).not.toBeNull();
      await screen.findByText("Org One");
      expect(container.querySelector(".ant-spin")).toBeNull();
    },
    SECTION_TIMEOUT
  );

  it(
    "skips workspaces without an org id",
    async () => {
      renderSection({ workspaces: listAnswer([orgItem("org-1", "Org One", true), { isCurrentOrg: false, orgView: { orgId: "", orgName: "Ghost" } }]) });
      await screen.findByText("Org One");
      expect(screen.queryByText("Ghost")).toBeNull();
    },
    SECTION_TIMEOUT
  );

  it(
    "switches to another workspace and closes the dropdown",
    async () => {
      const user = setupUser();
      const { actionsOfType, onClose } = renderSection();

      await user.click(await screen.findByText("Org Two"));

      expect(actionsOfType(ReduxActionTypes.SWITCH_ORG)).toEqual([
        { type: ReduxActionTypes.SWITCH_ORG, payload: { orgId: "org-2" } },
      ]);
      expect(onClose).toHaveBeenCalledTimes(1);
    },
    SECTION_TIMEOUT
  );

  it(
    "only closes the dropdown when the current workspace is clicked",
    async () => {
      const user = setupUser();
      const { actionsOfType, onClose } = renderSection();

      await user.click(await screen.findByText("Org One"));

      expect(actionsOfType(ReduxActionTypes.SWITCH_ORG)).toEqual([]);
      expect(onClose).toHaveBeenCalledTimes(1);
    },
    SECTION_TIMEOUT
  );

  it(
    "creates a workspace with the next free default name and opens the organization settings",
    async () => {
      const user = setupUser();
      const { actionsOfType, onClose } = renderSection();
      await screen.findByText("Org One");

      await user.click(screen.getByText(trans("profile.createOrg")));

      const created = actionsOfType(ReduxActionTypes.CREATE_ORG);
      expect(created).toHaveLength(1);
      expect(created[0].payload.orgName).toEqual(expect.stringContaining(trans("orgSettings.newOrg")));
      expect(history.location.pathname).toBe(ORGANIZATION_SETTING);
      expect(onClose).toHaveBeenCalledTimes(1);
    },
    SECTION_TIMEOUT
  );

  it(
    "tells that no workspace is available when the list is empty",
    async () => {
      renderSection({ workspaces: listAnswer([]) });
      expect(await screen.findByText("No workspaces available")).toBeInTheDocument();
    },
    SECTION_TIMEOUT
  );

  it(
    "tells that nothing was found after a search and sends the search term after the debounce",
    async () => {
      jest.useFakeTimers();
      registerRestorer(() => jest.useRealTimers());
      const user = setupUser({ fakeTimers: true });
      const api = stubApi({
        get: { [LIST_URL(1)]: listAnswer([orgItem("org-1", "Org One", true)]), [LIST_URL(1, "zzz")]: listAnswer([]) },
      });
      const me = signedInUser();
      renderAppPageWithActions(<WorkspaceSectionComponent user={me} isDropdownOpen={true} onClose={jest.fn()} />, {
        preloadedState: userState(me, SAAS_STATE as any),
      });
      await screen.findByText("Org One");

      await user.type(screen.getByPlaceholderText("Search workspaces..."), "zzz");
      expect(api.callsTo("get", LIST_URL(1, "zzz"))).toHaveLength(0);
      act(() => {
        jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
      });

      expect(await screen.findByText("No workspaces found")).toBeInTheDocument();
      expect(api.callsTo("get", LIST_URL(1, "zzz"))).toHaveLength(1);
    },
    SECTION_TIMEOUT
  );

  it(
    "pages through the workspaces when there are more than a page",
    async () => {
      const user = setupUser();
      const api = stubApi({
        get: {
          [LIST_URL(1)]: listAnswer([orgItem("org-1", "Org One", true)], 25),
          [LIST_URL(2)]: listAnswer([orgItem("org-11", "Org Eleven")], 25),
        },
      });
      const me = signedInUser();
      renderAppPageWithActions(<WorkspaceSectionComponent user={me} isDropdownOpen={true} onClose={jest.fn()} />, {
        preloadedState: userState(me, SAAS_STATE as any),
      });
      await screen.findByText("Org One");
      expect(screen.getByText("1-10 of 25")).toBeInTheDocument();

      await user.click(screen.getByTitle("2"));

      expect(await screen.findByText("Org Eleven")).toBeInTheDocument();
      expect(api.callsTo("get", LIST_URL(2))).toHaveLength(1);
    },
    SECTION_TIMEOUT
  );

  it(
    "shows no pagination when everything fits on one page",
    async () => {
      const { container } = renderSection();
      await screen.findByText("Org One");
      expect(container.querySelector(".ant-pagination")).toBeNull();
    },
    SECTION_TIMEOUT
  );

  it(
    "shows an empty list when loading the workspaces fails",
    async () => {
      const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
      registerRestorer(() => consoleError.mockRestore());
      stubApi({ get: { [LIST_URL(1)]: rejection(new Error("offline")) } });
      const me = signedInUser();
      renderAppPageWithActions(<WorkspaceSectionComponent user={me} isDropdownOpen={true} onClose={jest.fn()} />, {
        preloadedState: userState(me, SAAS_STATE as any),
      });

      expect(await screen.findByText("No workspaces available")).toBeInTheDocument();
      expect(consoleError).toHaveBeenCalledWith("Error fetching workspaces:", expect.any(Error));
    },
    SECTION_TIMEOUT
  );

  it(
    "reloads the list when the number of organizations of the user changes",
    async () => {
      const user = setupUser();
      const me = signedInUser();
      const api = stubApi({ get: { [LIST_URL(1)]: listAnswer([orgItem("org-1", "Org One", true)]) } });
      function Host() {
        const [current, setCurrent] = useState(me);
        return (
          <>
            <button
              onClick={() => setCurrent(signedInUser({ orgs: [...me.orgs, { ...me.orgs[0], id: "org-3", name: "Org Three" }] }))}
            >
              add org
            </button>
            <WorkspaceSectionComponent user={current} isDropdownOpen={true} onClose={jest.fn()} />
          </>
        );
      }
      renderAppPageWithActions(<Host />, { preloadedState: userState(me, SAAS_STATE as any) });
      await screen.findByText("Org One");
      expect(api.callsTo("get", LIST_URL(1))).toHaveLength(1);

      await user.click(screen.getByText("add org"));

      await waitFor(() => expect(api.callsTo("get", LIST_URL(1))).toHaveLength(2));
    },
    SECTION_TIMEOUT
  );
});
