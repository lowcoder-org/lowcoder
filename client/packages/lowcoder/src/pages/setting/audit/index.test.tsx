import { screen } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { stubAxios } from "test/httpBoundary.test.helpers";
import {
  AUDIT_LOGS_URL,
  auditLog,
  ENVIRONMENTS_ANSWER,
  ENVIRONMENTS_BY_IDS_URL,
  licenseSlice,
  META_ANSWER,
  META_URL,
  ORG_ID,
  renderReportPage,
  REPORT_TIMEOUT_MS,
  silenceConsole,
  spyHistoryPush,
  statisticsUrl,
  urlWith,
} from "test/auditUsage/auditUsage.test.helpers";
import { AuditLog } from "./index";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// The audit entry page is a license gate: with an active license the dashboard and detail routes, without one a page that
// explains the feature and shows the API consumption of the workspace.

const ACTIVE = licenseSlice(true, 100);
const state = (license: object, org: object = {}) => ({
  ui: { ...(license as any).ui, org, users: { user: { currentOrgId: ORG_ID } } },
});
const usageText = (count: string) => `${count} ${trans("enterprise.apiUsage")}`;

describe("[AuditLog] without an active license", () => {
  it.each([
    ["no enterprise edition", licenseSlice(false, 100)],
    ["an enterprise edition with no API calls left", licenseSlice(true, 0)],
    ["no enterprise state at all", {}],
  ])("shows the feature description instead of the dashboard (%s)", (_name, license) => {
    renderReportPage(<AuditLog />, { preloadedState: state(license) });

    expect(screen.getByText(trans("enterprise.AuditLogsTitle"))).toBeInTheDocument();
    expect(screen.getByText(trans("enterprise.AuditLogsIntroTitle"))).toBeInTheDocument();
    expect(screen.getByText(trans("enterprise.PricingTitle"))).toBeInTheDocument();
    expect(screen.queryByText(trans("enterprise.AuditLogOverview"))).not.toBeInTheDocument();
  });

  it("shows the three preview screenshots of the enterprise edition", () => {
    renderReportPage(<AuditLog />, { preloadedState: state(licenseSlice(false)) });

    expect(screen.getByAltText("Enterprise Edition | Audit Log Data Filters")).toBeInTheDocument();
    expect(screen.getByAltText("Enterprise Edition | Audit Log Table")).toBeInTheDocument();
    expect(screen.getByAltText("Enterprise Edition | Audit Log Details")).toBeInTheDocument();
  });

  it("asks for the API usage of the current workspace, overall and for the last month", () => {
    const { actionsOfType } = renderReportPage(<AuditLog />, { preloadedState: state(licenseSlice(false)) });

    expect(actionsOfType(ReduxActionTypes.FETCH_ORG_API_USAGE)).toEqual([
      { type: ReduxActionTypes.FETCH_ORG_API_USAGE, payload: { orgId: ORG_ID } },
    ]);
    expect(actionsOfType(ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE)).toEqual([
      { type: ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE, payload: { orgId: ORG_ID } },
    ]);
  });

  it("shows the loading text while there is no usage figure", () => {
    renderReportPage(<AuditLog />, { preloadedState: state(licenseSlice(false), { apiUsage: 0, lastMonthApiUsage: 0 }) });

    expect(screen.getAllByText(new RegExp(trans("enterprise.loadingApiUsage")), { exact: false }).length).toBeGreaterThan(0);
  });

  it("shows both usage figures grouped and rounded to two decimals", () => {
    renderReportPage(<AuditLog />, {
      preloadedState: state(licenseSlice(false), { apiUsage: 1234567.891, lastMonthApiUsage: 42.5 }),
    });

    const consumption = document.querySelector(".section-content") as HTMLElement;
    expect(consumption.textContent).toContain(usageText("1,234,567.89"));
    expect(consumption.textContent).toContain(usageText("42.5"));
    expect(consumption.textContent).not.toContain(trans("enterprise.loadingApiUsage"));
  });
});

describe("[AuditLog] with an active license", () => {
  beforeEach(() => {
    silenceConsole("log");
    spyHistoryPush();
  });

  it("routes /setting/audit to the dashboard", async () => {
    const http = stubAxios({
      get: {
        [urlWith(AUDIT_LOGS_URL, { pageSize: 100, pageNum: 1 })]: { data: [auditLog()], totalCount: 1 },
        [statisticsUrl()]: { data: [] },
      },
      post: { [META_URL]: META_ANSWER, [ENVIRONMENTS_BY_IDS_URL]: ENVIRONMENTS_ANSWER },
    });
    renderReportPage(<AuditLog />, { route: "/setting/audit", preloadedState: state(ACTIVE) });

    expect(await screen.findByText(trans("enterprise.AuditLogOverview"))).toBeInTheDocument();
    expect(screen.queryByText(trans("enterprise.AuditLogsIntroTitle"))).not.toBeInTheDocument();
    expect(http.callsTo("get", urlWith(AUDIT_LOGS_URL, { pageSize: 100, pageNum: 1 }))).toHaveLength(1);
    // the dashboard, not the description page, asked for the data: no usage figure was requested
    expect(http.callsTo("get", statisticsUrl())).toHaveLength(1);
  }, REPORT_TIMEOUT_MS);

  it("routes /setting/audit/:eventId/detail to the detail page of that event", async () => {
    const http = stubAxios({
      get: { [urlWith(AUDIT_LOGS_URL, { eventId: "evt-7" })]: { data: [auditLog({ id: "evt-7" })] } },
      post: { [META_URL]: META_ANSWER, [ENVIRONMENTS_BY_IDS_URL]: ENVIRONMENTS_ANSWER },
    });
    renderReportPage(<AuditLog />, { route: "/setting/audit/evt-7/detail", preloadedState: state(ACTIVE) });

    expect(await screen.findByText(trans("auditLog.eventDetail"))).toBeInTheDocument();
    expect(http.callsTo("get", urlWith(AUDIT_LOGS_URL, { eventId: "evt-7" }))).toHaveLength(1);
    expect(screen.queryByText(trans("enterprise.AuditLogOverview"))).not.toBeInTheDocument();
  }, REPORT_TIMEOUT_MS);

  it("renders nothing for a path the license routes do not know", () => {
    const http = stubAxios({});
    renderReportPage(<AuditLog />, { route: "/setting/audit/unknown/path/here", preloadedState: state(ACTIVE) });

    expect(screen.queryByText(trans("enterprise.AuditLogOverview"))).not.toBeInTheDocument();
    expect(screen.queryByText(trans("enterprise.AuditLogsIntroTitle"))).not.toBeInTheDocument();
    expect(http.calls()).toHaveLength(0);
  });
});
