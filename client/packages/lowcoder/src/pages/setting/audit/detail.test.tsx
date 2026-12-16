import { screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  AUDIT_LOGS_URL,
  auditLog,
  ENV_ID,
  ENVIRONMENTS_BY_IDS_URL,
  META_URL,
  ORG_ID,
  renderReportPage,
  REPORT_TIMEOUT_MS,
  spyHistoryPush,
  urlWith,
  USER_ID,
} from "test/auditUsage/auditUsage.test.helpers";
import { AUDIT_LOG_DASHBOARD } from "constants/routesURL";
import { getEventLabel } from "./dashboard";
import { AuditLogDetail } from "./detail";

// The detail page of one audit event: browser data of the event, and a tree Environment > Workspace > User > resource > Event
// whose names come from the metadata and environment endpoints. The map (pigeon-maps) and the antd tree are the real ones.

// antd renders the text twice (the picture title and the description)
const EMPTY_DESCRIPTION = { selector: ".ant-empty-description" };
const EVENT_ID = "evt-7";
const EVENT_URL = urlWith(AUDIT_LOGS_URL, { eventId: EVENT_ID });
const DETAIL_ROUTE = `/setting/audit/${EVENT_ID}/detail`;
const DETAIL_PATH = "/setting/audit/:eventId/detail";
const META = {
  data: { orgs: [{ id: ORG_ID, name: "Org One" }], users: [{ id: USER_ID, name: "Alice Admin" }] },
};
const ENVIRONMENT = { data: [{ environmentId: ENV_ID, environmentType: "PRODUCTION" }] };
const BROWSER_FIELDS = {
  agentName: "Firefox",
  operatingSystemName: "Linux",
  operatingSystemVersion: "6.8",
  deviceName: "Desktop",
  deviceClass: "Workstation",
  layoutEngineName: "Gecko",
  layoutEngineVersion: "125",
  webviewAppName: "Browser",
};

const eventWith = (overrides: Record<string, unknown> = {}) => ({ ...auditLog({ id: EVENT_ID }), ...BROWSER_FIELDS, ...overrides });

function routes(event: object, meta: object = META, environments: object = ENVIRONMENT) {
  return stubAxios({
    get: { [EVENT_URL]: event },
    post: { [META_URL]: meta, [ENVIRONMENTS_BY_IDS_URL]: environments },
  });
}

const renderDetail = () => renderReportPage(<AuditLogDetail />, { route: DETAIL_ROUTE, path: DETAIL_PATH });

/** The Descriptions block (title and rows) whose title contains `title`, as `label -> value` text. */
function blockOf(title: string): Record<string, string> {
  const heading = screen.getAllByText(title, { selector: ".ant-descriptions-title span" })[0];
  const block = heading.closest(".ant-descriptions") as HTMLElement;
  const rows: Record<string, string> = {};
  block.querySelectorAll(".ant-descriptions-row").forEach((row) => {
    row.querySelectorAll(".ant-descriptions-item-label").forEach((label) => {
      const value = label.nextElementSibling as HTMLElement | null;
      rows[label.textContent ?? ""] = value?.textContent ?? "";
    });
  });
  return rows;
}

beforeEach(() => {
  spyHistoryPush();
});

describe("[AuditLogDetail] loading the event", () => {
  it(
    "requests the event by id, then the names of its workspace, user and environment",
    async () => {
      const http = routes({ data: [eventWith()] });
      renderDetail();

      expect(await screen.findByText("Alice Admin")).toBeInTheDocument();

      expect(http.callsTo("get", EVENT_URL)).toHaveLength(1);
      const metaBody = JSON.parse(http.callsTo("post", META_URL)[0].body as string);
      expect(metaBody).toEqual({
        orgIds: [ORG_ID],
        userIds: [USER_ID],
        appIds: [],
        groupIds: [],
        bundleIds: [],
        datasourceIds: [],
        folderIds: [],
        libraryQueryIds: [],
      });
      expect(JSON.parse(http.callsTo("post", ENVIRONMENTS_BY_IDS_URL)[0].body as string)).toEqual([ENV_ID]);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "shows the browser data of the event",
    async () => {
      routes({ data: [eventWith()] });
      renderDetail();
      await screen.findByText("Alice Admin");

      const browser = document.querySelectorAll(".ant-descriptions")[0] as HTMLElement;
      const text = browser.textContent ?? "";
      expect(text).toContain("Firefox");
      expect(text).toContain("Linux (6.8)");
      expect(text).toContain("Desktop");
      expect(text).toContain("Workstation");
      expect(text).toContain("Gecko (Version: 125)");
      expect(text).toContain("Browser");
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "shows a placeholder for names the metadata and environment endpoints do not know",
    async () => {
      routes({ data: [eventWith()] }, { data: {} }, { data: [] });
      renderDetail();
      await screen.findByText("Environment", { selector: ".ant-descriptions-title span" });

      expect(blockOf("Environment")).toEqual({ ID: ENV_ID, Name: "-" });
      expect(blockOf("Workspace")).toEqual({ ID: ORG_ID, Name: "-" });
      expect(blockOf("User")).toEqual({ ID: USER_ID, Name: "-" });
    },
    REPORT_TIMEOUT_MS
  );

  it("shows the empty state, and asks for no names, when the event does not exist", async () => {
    const http = routes({ data: [] });
    renderDetail();

    expect(await screen.findByText("No data", EMPTY_DESCRIPTION)).toBeInTheDocument();
    expect(screen.getByText("Audit Log Detail")).toBeInTheDocument();
    expect(document.querySelector(".ant-tree")).not.toBeInTheDocument();
    expect(http.callsTo("post", META_URL)).toHaveLength(0);
    expect(http.callsTo("post", ENVIRONMENTS_BY_IDS_URL)).toHaveLength(0);
  });

  it("shows the empty state when the response has no data field", async () => {
    routes({});
    renderDetail();

    expect(await screen.findByText("No data", EMPTY_DESCRIPTION)).toBeInTheDocument();
  });
});

describe("[AuditLogDetail] event tree", () => {
  it(
    "shows environment, workspace and user with ids and names, and the event directly under a user event",
    async () => {
      routes({ data: [eventWith({ eventType: "USER_LOGIN" })] });
      renderDetail();
      await screen.findByText("Alice Admin");

      expect(blockOf("Environment")).toEqual({ ID: ENV_ID, Name: "PRODUCTION" });
      expect(blockOf("Workspace")).toEqual({ ID: ORG_ID, Name: "Org One" });
      expect(blockOf("User")).toEqual({ ID: USER_ID, Name: "Alice Admin" });
      const event = blockOf("Event");
      expect(event.Type).toBe(getEventLabel("USER_LOGIN"));
      expect(event.Time).toMatch(/March 2025/);
      // a user event has no resource of its own
      expect(screen.queryByText("Application", { selector: ".ant-descriptions-title span" })).not.toBeInTheDocument();
    },
    REPORT_TIMEOUT_MS
  );

  it.each([
    ["APPLICATION_UPDATE", "Application", { applicationId: "app-9", applicationName: "Sales App" }, { ID: "app-9", Name: "Sales App" }],
    ["FOLDER_CREATE", "Folder", { id: "folder-1", name: "Reports" }, { ID: "folder-1", Name: "Reports" }],
    ["GROUP_UPDATE", "Group", { id: "group-1", name: "Admins" }, { ID: "group-1", Name: "Admins" }],
    ["QUERY_EXECUTION", "Query", { id: "query-1", name: "listUsers" }, { ID: "query-1", Name: "listUsers" }],
    ["LIBRARY_QUERY_PUBLISH", "Query", { id: "lib-1", name: "sharedQuery" }, { ID: "lib-1", Name: "sharedQuery" }],
    ["SERVER_START_UP", "Server", { id: "srv-1", name: "api-server" }, { ID: "srv-1", Name: "api-server" }],
    ["DATA_SOURCE_CREATE", "Data Source", { id: "ds-1", name: "pg" }, { ID: "ds-1", Name: "pg" }],
    ["API_CALL_EVENT", "API", { id: "call-1", name: "GET /x" }, { ID: "call-1", Name: "GET /x" }],
  ])(
    "puts the %s event under a %s resource node built from the event details",
    async (eventType, resourceTitle, details, expected) => {
      routes({ data: [eventWith({ eventType, details })] });
      renderDetail();
      await screen.findByText("Alice Admin");

      expect(blockOf(resourceTitle)).toEqual(expected);
      expect(blockOf("Event").Type).toBe(getEventLabel(eventType));
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "shows a placeholder for a resource detail the event does not carry",
    async () => {
      routes({ data: [eventWith({ eventType: "FOLDER_DELETE", details: { id: "folder-2" } })] });
      renderDetail();
      await screen.findByText("Alice Admin");

      expect(blockOf("Folder")).toEqual({ ID: "folder-2", Name: "-" });
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "shows the tree of an event type no resource is known for without a resource and event node",
    async () => {
      routes({ data: [eventWith({ eventType: "SOMETHING_ELSE" })] });
      renderDetail();
      await screen.findByText("Alice Admin");

      expect(screen.queryByText("Event", { selector: ".ant-descriptions-title span" })).not.toBeInTheDocument();
      expect(blockOf("User")).toEqual({ ID: USER_ID, Name: "Alice Admin" });
    },
    REPORT_TIMEOUT_MS
  );
});

describe("[AuditLogDetail] navigation", () => {
  it(
    "goes back to the dashboard from the header of an existing event",
    async () => {
      const user = setupUser();
      const push = spyHistoryPush();
      routes({ data: [eventWith()] });
      renderDetail();
      await screen.findByText("Alice Admin");

      await user.click(screen.getByText(trans("enterprise.AuditLogTitle")));

      expect(push).toHaveBeenCalledWith(AUDIT_LOG_DASHBOARD);
    },
    REPORT_TIMEOUT_MS
  );

  it("goes back to the dashboard from the header of the empty state", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    routes({ data: [] });
    renderDetail();
    await screen.findByText("No data", EMPTY_DESCRIPTION);

    await user.click(screen.getByText(trans("enterprise.AuditLogTitle")));

    expect(push).toHaveBeenCalledWith(AUDIT_LOG_DASHBOARD);
    expect(within(document.body).getAllByText(trans("enterprise.AuditLogTitle"))).toHaveLength(1);
  });
});
