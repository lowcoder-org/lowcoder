import { screen } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { stubAxios } from "test/httpBoundary.test.helpers";
import {
  APP_USAGE_LOGS_URL,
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
  urlWith,
} from "test/auditUsage/auditUsage.test.helpers";
import { AppUsage } from "./index";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// The app usage entry page is a license gate: with an active license the dashboard (and an empty detail route), without one
// a page that describes the feature and shows the API consumption of the workspace.

const state = (license: object, org: object = {}) => ({
  ui: { ...(license as any).ui, org, users: { user: { currentOrgId: ORG_ID } } },
});
const usageText = (count: string) => `${count} ${trans("enterprise.apiUsage")}`;
const FIRST_PAGE_URL = urlWith(APP_USAGE_LOGS_URL, { pageSize: 100, pageNum: 1 });

describe("[AppUsage] without an active license", () => {
  it.each([
    ["no enterprise edition", licenseSlice(false, 100)],
    ["an enterprise edition with no API calls left", licenseSlice(true, 0)],
    ["no enterprise state at all", {}],
  ])("shows the feature description instead of the dashboard (%s)", (_name, license) => {
    renderReportPage(<AppUsage />, { preloadedState: state(license) });

    expect(screen.getByText(trans("enterprise.AppUsageTitle"))).toBeInTheDocument();
    expect(screen.getByText(trans("enterprise.AppUsageIntroTitle"))).toBeInTheDocument();
    expect(screen.getByText(trans("enterprise.AppUsageMetricsTitle"))).toBeInTheDocument();
    expect(screen.getByText(trans("enterprise.PricingTitle"))).toBeInTheDocument();
    expect(screen.queryByText(trans("enterprise.logFilter"))).not.toBeInTheDocument();
  });

  it("lists the five metrics and shows the two preview screenshots", () => {
    renderReportPage(<AppUsage />, { preloadedState: state(licenseSlice(false)) });

    [
      "enterprise.MetricActiveUsers",
      "enterprise.MetricViewsPerApp",
      "enterprise.MetricDevices",
      "enterprise.MetricBrowsers",
      "enterprise.MetricCountries",
    ].forEach((key) => expect(screen.getByText(trans(key))).toBeInTheDocument());
    expect(screen.getByAltText("Enterprise Edition | App Usage Metrics Geomap")).toBeInTheDocument();
    expect(screen.getByAltText("Enterprise Edition | App Usage Metrics and Statistics")).toBeInTheDocument();
  });

  it("asks for the API usage of the current workspace, overall and for the last month", () => {
    const { actionsOfType } = renderReportPage(<AppUsage />, { preloadedState: state(licenseSlice(false)) });

    expect(actionsOfType(ReduxActionTypes.FETCH_ORG_API_USAGE)).toEqual([
      { type: ReduxActionTypes.FETCH_ORG_API_USAGE, payload: { orgId: ORG_ID } },
    ]);
    expect(actionsOfType(ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE)).toEqual([
      { type: ReduxActionTypes.FETCH_ORG_LAST_MONTH_API_USAGE, payload: { orgId: ORG_ID } },
    ]);
  });

  it("shows the loading text while there is no usage figure", () => {
    renderReportPage(<AppUsage />, { preloadedState: state(licenseSlice(false), { apiUsage: 0, lastMonthApiUsage: 0 }) });

    const consumption = document.querySelector(".section-content") as HTMLElement;
    expect(consumption.textContent?.split(trans("enterprise.loadingApiUsage"))).toHaveLength(3); // once for each figure
  });

  it("shows both usage figures grouped and rounded to two decimals", () => {
    renderReportPage(<AppUsage />, {
      preloadedState: state(licenseSlice(false), { apiUsage: 1234567.891, lastMonthApiUsage: 42.5 }),
    });

    const consumption = document.querySelector(".section-content") as HTMLElement;
    expect(consumption.textContent).toContain(usageText("1,234,567.89"));
    expect(consumption.textContent).toContain(usageText("42.5"));
    expect(consumption.textContent).not.toContain(trans("enterprise.loadingApiUsage"));
  });
});

describe("[AppUsage] with an active license", () => {
  beforeEach(() => {
    silenceConsole("log");
    spyHistoryPush();
  });

  it("routes /setting/app-usage to the dashboard", async () => {
    const http = stubAxios({
      get: { [FIRST_PAGE_URL]: { data: [], totalCount: 0 } },
      post: { [META_URL]: META_ANSWER, [ENVIRONMENTS_BY_IDS_URL]: ENVIRONMENTS_ANSWER },
    });
    renderReportPage(<AppUsage />, { route: "/setting/app-usage", preloadedState: state(licenseSlice(true, 100)) });

    expect(await screen.findByText(trans("enterprise.logFilter"))).toBeInTheDocument();
    expect(screen.queryByText(trans("enterprise.AppUsageIntroTitle"))).not.toBeInTheDocument();
    expect(http.callsTo("get", FIRST_PAGE_URL)).toHaveLength(1);
  }, REPORT_TIMEOUT_MS);

  // The detail page is a placeholder that renders nothing, so what is observable is that the dashboard is not shown for it
  it("does not show the dashboard on /setting/app-usage/:eventId/detail", () => {
    const http = stubAxios({});
    const { container } = renderReportPage(<AppUsage />, {
      route: "/setting/app-usage/evt-1/detail",
      preloadedState: state(licenseSlice(true, 100)),
    });

    expect(container).toBeEmptyDOMElement();
    expect(http.calls()).toHaveLength(0);
  });

  it("renders nothing for a path the license routes do not know", () => {
    const http = stubAxios({});
    const { container } = renderReportPage(<AppUsage />, {
      route: "/setting/app-usage/unknown/path/here",
      preloadedState: state(licenseSlice(true, 100)),
    });

    expect(container).toBeEmptyDOMElement();
    expect(http.calls()).toHaveLength(0);
  });
});
