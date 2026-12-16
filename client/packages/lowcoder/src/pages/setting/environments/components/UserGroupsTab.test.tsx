import { render, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { componentTest, ENVIRONMENT_API_URL, makeEnvironment, makeUserGroup, silenceConsole } from "test/environments/environments.test.helpers";
import UserGroupsTab from "./UserGroupsTab";

const GROUPS_URL = `${ENVIRONMENT_API_URL}/api/groups/list`;
const PAGE_SIZE = 10;
const CREATE_TIME = Date.UTC(2024, 0, 15, 12);
const label = (key: string, params?: Record<string, string | number>) => trans(key, params);

const GROUPS = [
  makeUserGroup({ groupId: "g-all", groupName: "Everyone", allUsersGroup: true, stats: { users: [], adminUserCount: 2, userCount: 40 }, createTime: CREATE_TIME }),
  makeUserGroup({ groupId: "g-dev", groupName: "Builders", devGroup: true, stats: { users: [], adminUserCount: 1, userCount: 7 } }),
  makeUserGroup({ groupId: "g-ops", groupName: "Operators", stats: { users: [], adminUserCount: 0, userCount: 3 } }),
];

const renderTab = (environment = makeEnvironment()) => {
  stubMatchMedia(false);
  render(<UserGroupsTab environment={environment} />);
};

const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
// the statistic titles are divs; the same words also tag the rows
const statValue = (title: string) => (screen.getByText(title, { selector: "div" }).nextElementSibling as HTMLElement).textContent;

describe("UserGroupsTab", () => {
  componentTest("loads the groups of the environment and counts each kind", async () => {
    const http = stubAxios({ get: { [GROUPS_URL]: { data: GROUPS } } });

    renderTab();

    expect(await screen.findByText("Everyone")).toBeInTheDocument();
    expect(statValue(label("environments.userGroups_totalGroups"))).toBe("3");
    expect(statValue(label("environments.userGroups_allUsersGroups"))).toBe("1");
    expect(statValue(label("environments.userGroups_developerGroups"))).toBe("1");
    expect(statValue(label("environments.userGroups_customGroups"))).toBe("1");
    expect(http.callsTo("get", GROUPS_URL)[0].config?.headers).toMatchObject({ Authorization: "Bearer key-env-1" });
  });

  componentTest("each row shows the group type, the member counts, the id and the creation date", async () => {
    stubAxios({ get: { [GROUPS_URL]: { data: GROUPS } } });
    renderTab();
    await screen.findByText("Everyone");

    const everyone = within(rowOf("Everyone"));
    expect(everyone.getByText(label("environments.userGroups_allUsers"))).toBeInTheDocument();
    expect(everyone.getByText("40")).toBeInTheDocument();
    expect(everyone.getByText("2")).toBeInTheDocument();
    expect(everyone.getByText("g-all")).toBeInTheDocument();
    expect(everyone.getByText(new Date(CREATE_TIME).toLocaleDateString())).toBeInTheDocument();
    expect(within(rowOf("Builders")).getByText(label("environments.userGroups_developers"))).toBeInTheDocument();
    expect(within(rowOf("Operators")).getByText(label("environments.userGroups_custom"))).toBeInTheDocument();
  });

  componentTest("a group without statistics shows zero members", async () => {
    stubAxios({ get: { [GROUPS_URL]: { data: [makeUserGroup({ groupName: "Bare", stats: undefined as never })] } } });
    renderTab();
    await screen.findByText("Bare");

    expect(within(rowOf("Bare")).getAllByText("0")).toHaveLength(2);
  });

  componentTest("an environment without key or URL reports the missing configuration and requests nothing", async () => {
    const http = stubAxios({});

    renderTab(makeEnvironment({ environmentApikey: "" }));

    expect(await screen.findByText(label("environments.userGroups_errorLoadingUserGroups"))).toBeInTheDocument();
    expect(screen.getAllByText(label("environments.userGroups_missingConfiguration"))).toHaveLength(2);
    expect(screen.queryByText(label("environments.userGroups_configurationIssue"))).not.toBeInTheDocument();
    expect(http.calls()).toEqual([]);
  });

  componentTest("an environment without groups shows the empty state", async () => {
    stubAxios({ get: { [GROUPS_URL]: { data: [] } } });

    renderTab();

    expect(await screen.findByText(label("environments.userGroups_noUserGroupsFound"))).toBeInTheDocument();
    expect(statValue(label("environments.userGroups_totalGroups"))).toBe("0");
  });

  describe("when loading fails", () => {
    componentTest("an Error shows its message in the alert and as the empty-state text", async () => {
      stubAxios({ get: { [GROUPS_URL]: rejection(new Error("forbidden")) } });
      silenceConsole("error");
      renderTab();

      expect(await screen.findByText(label("environments.userGroups_errorLoadingUserGroups"))).toBeInTheDocument();
      expect(screen.getAllByText("forbidden")).toHaveLength(2);
    });

    componentTest("a rejection that is not an Error shows the translated fallback", async () => {
      stubAxios({ get: { [GROUPS_URL]: rejection("x") } });
      silenceConsole("error");
      renderTab();

      // the fallback text is the alert's description and the empty state's text, next to the alert title with the same words
      await screen.findByText(label("environments.userGroups_errorLoadingUserGroups"), { selector: ".ant-alert-description" });
      expect(screen.getAllByText(label("environments.userGroups_errorLoadingUserGroups"))).toHaveLength(3);
    });
  });

  componentTest("the refresh button loads the groups again", async () => {
    const user = setupUser();
    let groups = GROUPS;
    const http = stubAxios({ get: { [GROUPS_URL]: () => ({ data: groups }) } });
    renderTab();
    await screen.findByText("Everyone");

    groups = [makeUserGroup({ groupId: "g-9", groupName: "Fresh" })];
    await user.click(screen.getByRole("button", { name: new RegExp(label("environments.userGroups_refresh")) }));

    expect(await screen.findByText("Fresh")).toBeInTheDocument();
    expect(http.callsTo("get", GROUPS_URL)).toHaveLength(2);
  });

  describe("search", () => {
    componentTest("typing filters by name or id and shows how many of the total match", async () => {
      const user = setupUser();
      stubAxios({ get: { [GROUPS_URL]: { data: GROUPS } } });
      renderTab();
      await screen.findByText("Everyone");

      await user.type(screen.getByPlaceholderText(label("environments.userGroups_searchUserGroups")), "BUILD");

      expect(await screen.findByText(label("environments.userGroups_showingResults", { count: 1, total: 3 }))).toBeInTheDocument();
      expect(screen.queryByText("Everyone")).not.toBeInTheDocument();
    });

    componentTest("pressing Enter keeps the filter applied, and the clear button of the box shows everything again", async () => {
      const user = setupUser();
      stubAxios({ get: { [GROUPS_URL]: { data: GROUPS } } });
      renderTab();
      await screen.findByText("Everyone");

      const search = screen.getByPlaceholderText(label("environments.userGroups_searchUserGroups"));
      await user.type(search, "operators{Enter}");
      expect(screen.getByText("Operators")).toBeInTheDocument();
      expect(screen.queryByText("Everyone")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /close-circle|clear/i }));

      expect(search).toHaveValue("");
      expect(await screen.findByText("Everyone")).toBeInTheDocument();
    });

    componentTest("the id is searched too", async () => {
      const user = setupUser();
      stubAxios({ get: { [GROUPS_URL]: { data: GROUPS } } });
      renderTab();
      await screen.findByText("Everyone");

      await user.type(screen.getByPlaceholderText(label("environments.userGroups_searchUserGroups")), "g-ops");

      expect(await screen.findByText("Operators")).toBeInTheDocument();
      expect(screen.queryByText("Builders")).not.toBeInTheDocument();
    });
  });

  componentTest("more than ten groups are paged with the translated total", async () => {
    const many = Array.from({ length: PAGE_SIZE + 2 }, (_, index) => makeUserGroup({ groupId: `g-${index}`, groupName: `Group ${String(index).padStart(2, "0")}` }));
    stubAxios({ get: { [GROUPS_URL]: { data: many } } });
    renderTab();

    await screen.findByText("Group 00");

    expect(screen.queryByText("Group 11")).not.toBeInTheDocument();
    expect(screen.getByText(label("environments.userGroups_paginationTotal", { start: 1, end: PAGE_SIZE, total: PAGE_SIZE + 2 }))).toBeInTheDocument();
  });
});
