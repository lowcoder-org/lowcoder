import { render, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  componentTest,
  ENVIRONMENT_API_URL,
  ENVIRONMENT_ID,
  makeEnvironment,
  mountMessages,
  silenceConsole,
  spyHistoryPush,
  spyWindowOpen,
} from "test/environments/environments.test.helpers";
import WorkspacesTab from "./WorkspacesTab";

const ME_URL = `${ENVIRONMENT_API_URL}/api/users/me`;
const MANAGED_LIST_URL = "/api/plugins/enterprise/managed-obj/list";
const PAGE_SIZE = 10;
const label = (key: string, params?: Record<string, string | number>) => trans(key, params);

const orgRole = (id: string, gid: string, name: string, state = "ACTIVE", role = "admin") => ({ role, org: { id, name, state, gid, createTime: 1 } });
const meBody = (...orgs: ReturnType<typeof orgRole>[]) => ({ success: true, data: { orgAndRoles: orgs } });
const managedRow = (objGid: string) => ({ id: "m", managedId: "mid", objGid, environmentId: ENVIRONMENT_ID, objType: "ORG" });
const ORGS = [orgRole("o1", "g1", "Sales"), orgRole("o2", "g2", "Operations", "INACTIVE", "member"), orgRole("o3", "g3", "Support")];

const routes = (orgs = ORGS, managed = [managedRow("g1")]) => ({ get: { [ME_URL]: meBody(...orgs), [MANAGED_LIST_URL]: { data: managed } } });

const renderTab = (environment = makeEnvironment()) => {
  stubMatchMedia(false);
  const messages = mountMessages();
  render(<WorkspacesTab environment={environment} />);
  return messages;
};

const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
// the statistic titles are divs; the same words also head a table column and tag the rows
const statValue = (title: string) => (screen.getByText(title, { selector: "div" }).nextElementSibling as HTMLElement).textContent;

describe("WorkspacesTab", () => {
  componentTest("loads the workspaces of the environment, flags the managed ones and shows the statistics", async () => {
    stubAxios(routes());

    renderTab();

    expect(await screen.findByText("Sales")).toBeInTheDocument();
    expect(statValue(label("environments.workspaces_totalWorkspaces"))).toBe("3");
    expect(statValue(label("environments.workspaces_managedWorkspaces"))).toBe("1");
    expect(statValue(label("environments.workspaces_unmanagedWorkspaces"))).toBe("2");
  });

  componentTest("each row shows name, id, role, status and managed state", async () => {
    stubAxios(routes());
    renderTab();
    await screen.findByText("Sales");

    const sales = within(rowOf("Sales"));
    expect(sales.getByText("o1")).toBeInTheDocument();
    expect(sales.getByText("admin")).toBeInTheDocument();
    expect(sales.getByText("ACTIVE")).toBeInTheDocument();
    expect(sales.getByText("S", { selector: ".ant-avatar-string" })).toBeInTheDocument();
    expect(sales.getAllByText(label("environments.workspaces_managed")).length).toBeGreaterThan(0);
    const operations = within(rowOf("Operations"));
    expect(operations.getByText("INACTIVE")).toBeInTheDocument();
    expect(operations.getByText("member")).toBeInTheDocument();
    expect(operations.getByText(label("environments.workspaces_unmanaged"))).toBeInTheDocument();
  });

  componentTest("an active workspace is tagged green, an inactive one red", async () => {
    stubAxios(routes());
    renderTab();
    await screen.findByText("Sales");

    expect(within(rowOf("Sales")).getByText("ACTIVE").closest(".ant-tag")).toHaveClass("ant-tag-green");
    expect(within(rowOf("Operations")).getByText("INACTIVE").closest(".ant-tag")).toHaveClass("ant-tag-red");
  });

  componentTest("an environment without key or URL reports the missing configuration and requests nothing", async () => {
    const http = stubAxios({});

    renderTab(makeEnvironment({ environmentApikey: "" }));

    expect(await screen.findByText(label("environments.workspaces_errorLoadingWorkspaces"))).toBeInTheDocument();
    expect(screen.getAllByText(label("environments.workspaces_missingConfiguration"))).toHaveLength(2);
    expect(screen.queryByText(label("environments.workspaces_configurationIssue"))).not.toBeInTheDocument();
    expect(http.calls()).toEqual([]);
  });

  componentTest("a missing API URL is a missing configuration too", async () => {
    const http = stubAxios({});

    renderTab(makeEnvironment({ environmentApiServiceUrl: "" }));

    expect(await screen.findByText(label("environments.workspaces_errorLoadingWorkspaces"))).toBeInTheDocument();
    expect(http.calls()).toEqual([]);
  });

  componentTest("an environment without workspaces shows the empty state", async () => {
    stubAxios(routes([], []));

    renderTab();

    expect(await screen.findByText(label("environments.workspaces_noWorkspacesFound"))).toBeInTheDocument();
    expect(statValue(label("environments.workspaces_totalWorkspaces"))).toBe("0");
  });

  describe("when loading fails", () => {
    componentTest("an Error shows its message in the alert and as the empty-state text", async () => {
      stubAxios({ get: { [ME_URL]: rejection(new Error("token expired")) } });
      silenceConsole("error");
      renderTab();

      expect(await screen.findByText(label("environments.workspaces_errorLoadingWorkspaces"))).toBeInTheDocument();
      expect(screen.getAllByText("token expired")).toHaveLength(2);
    });

    componentTest("a rejection that is not an Error shows the translated fallback", async () => {
      stubAxios({ get: { [ME_URL]: rejection("x") } });
      silenceConsole("error");
      renderTab();

      // the fallback text is the alert's description and the empty state's text, next to the alert title with the same words
      await screen.findByText(label("environments.workspaces_errorLoadingWorkspaces"), { selector: ".ant-alert-description" });
      expect(screen.getAllByText(label("environments.workspaces_errorLoadingWorkspaces"))).toHaveLength(3);
    });
  });

  componentTest("the refresh button loads the workspaces again", async () => {
    const user = setupUser();
    let orgs = ORGS;
    const http = stubAxios({ get: { [ME_URL]: () => meBody(...orgs), [MANAGED_LIST_URL]: { data: [] } } });
    renderTab();
    await screen.findByText("Sales");

    orgs = [orgRole("o9", "g9", "Fresh")];
    await user.click(screen.getByRole("button", { name: new RegExp(label("environments.workspaces_refresh")) }));

    expect(await screen.findByText("Fresh")).toBeInTheDocument();
    expect(screen.queryByText("Sales")).not.toBeInTheDocument();
    expect(http.callsTo("get", ME_URL)).toHaveLength(2);
  });

  describe("search and filter", () => {
    componentTest("typing filters by name or id and shows how many of the total match", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderTab();
      await screen.findByText("Sales");

      await user.type(screen.getByPlaceholderText(label("environments.workspaces_searchWorkspaces")), "OPER");

      expect(await screen.findByText(label("environments.workspaces_showingResults", { count: 1, total: 3 }))).toBeInTheDocument();
      expect(screen.queryByText("Sales")).not.toBeInTheDocument();
      expect(screen.getByText("Operations")).toBeInTheDocument();
    });

    componentTest("pressing Enter keeps the filter applied, and the clear button of the box shows everything again", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderTab();
      await screen.findByText("Sales");

      const search = screen.getByPlaceholderText(label("environments.workspaces_searchWorkspaces"));
      await user.type(search, "support{Enter}");
      expect(screen.getByText("Support")).toBeInTheDocument();
      expect(screen.queryByText("Sales")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /close-circle|clear/i }));

      expect(search).toHaveValue("");
      expect(await screen.findByText("Sales")).toBeInTheDocument();
    });

    componentTest("the id is searched too", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderTab();
      await screen.findByText("Sales");

      await user.type(screen.getByPlaceholderText(label("environments.workspaces_searchWorkspaces")), "o3");

      expect(await screen.findByText("Support")).toBeInTheDocument();
      expect(screen.queryByText("Operations")).not.toBeInTheDocument();
    });

    componentTest("the managed-only toggle keeps the managed workspaces and switches its label", async () => {
      const user = setupUser();
      stubAxios(routes());
      renderTab();
      await screen.findByText("Sales");

      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.workspaces_managedOnly")) }));

      expect(screen.queryByText("Operations")).not.toBeInTheDocument();
      expect(screen.getByText("Sales")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.workspaces_showAll")) }));
      expect(screen.getByText("Operations")).toBeInTheDocument();
    });
  });

  componentTest("more than ten workspaces are paged with the translated total", async () => {
    const many = Array.from({ length: PAGE_SIZE + 2 }, (_, index) => orgRole(`o-${index}`, `g-${index}`, `Workspace ${String(index).padStart(2, "0")}`));
    stubAxios(routes(many, []));
    renderTab();

    await screen.findByText("Workspace 00");

    expect(screen.queryByText("Workspace 11")).not.toBeInTheDocument();
    expect(screen.getByText(label("environments.workspaces_paginationTotal", { start: 1, end: PAGE_SIZE, total: PAGE_SIZE + 2 }))).toBeInTheDocument();
  });

  describe("navigation and actions", () => {
    componentTest("clicking a row opens the workspace page inside the environment", async () => {
      const user = setupUser();
      const push = spyHistoryPush();
      stubAxios(routes());
      renderTab();
      await screen.findByText("Sales");

      await user.click(screen.getByText("Sales"));

      expect(push).toHaveBeenCalledWith(`/setting/environments/${ENVIRONMENT_ID}/workspaces/o1`);
    });

    componentTest("Audit opens the audit page for the workspace in a new tab without opening the workspace", async () => {
      const user = setupUser();
      const push = spyHistoryPush();
      const open = spyWindowOpen();
      stubAxios(routes());
      renderTab();
      await screen.findByText("Sales");

      await user.click(within(rowOf("Sales")).getByRole("button", { name: new RegExp(label("environments.workspaces_audit")) }));

      expect(open).toHaveBeenCalledWith(`/setting/audit?environmentId=${ENVIRONMENT_ID}&orgId=o1&pageSize=100&pageNum=1`, "_blank");
      expect(push).not.toHaveBeenCalled();
    });
  });
});
