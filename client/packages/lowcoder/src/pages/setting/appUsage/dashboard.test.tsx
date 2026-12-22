import { act, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { stubElementSizes } from "test/browser.test.helpers";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  allEchartsRenders,
  APP_ID,
  APP_USAGE_LOGS_URL,
  ENV_ID,
  ENVIRONMENTS_ANSWER,
  ENVIRONMENTS_BY_IDS_URL,
  latestDataZoomHandler,
  META_URL,
  ORG_ID,
  orgSlice,
  OTHER_ORG_ID,
  renderReportPage,
  REPORT_TIMEOUT_MS,
  silenceConsole,
  spyHistoryPush,
  stubElementRect,
  urlWith,
  useFakeClock,
  USER_ID,
} from "test/auditUsage/auditUsage.test.helpers";
import { AppUsageDashboard } from "./dashboard";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// The app usage dashboard: a filter form, a map and four charts over the loaded logs, and a table of the ten most viewed
// apps. It talks to the enterprise endpoints through default axios (`stubAxios`, exact URLs); echarts (canvas) is replaced by a
// recorder; the map is the real pigeon-maps with stubbed element sizes.

const FIRST_PAGE_URL = urlWith(APP_USAGE_LOGS_URL, { pageSize: 100, pageNum: 1 });
const NO_LOGS_TEXT = trans("enterprise.noLogsFound");
const DEBOUNCE_MS = 300; // the debounce of the filter inputs (`debounce(..., 300)`)
const TWELVE_APPS_VIEWS = 78; // 1 + 2 + ... + 12
const SECTION_COUNT = 6; // map, activity, top ten, anonymous/known, devices, browsers

type Routes = Parameters<typeof stubAxios>[0];

const MARKET_APP = "app-market";
const view = (overrides: Record<string, unknown> = {}) => ({
  eventType: "APPLICATION_VIEW",
  eventTime: "2025-03-10T12:00:00.000Z",
  environmentId: ENV_ID,
  orgId: ORG_ID,
  userId: USER_ID,
  appId: APP_ID,
  isAnonymous: false,
  details: { applicationName: "Sales App" },
  applicationAuthor: "alice",
  applicationAuthorOrgId: OTHER_ORG_ID,
  agentName: "Firefox",
  layoutEngineName: "Gecko",
  deviceClass: "Desktop",
  operatingSystemName: "Linux",
  geolocationDataJsonb: { city: { names: { en: "Berlin" } }, location: { latitude: 52.52, longitude: 13.4 } },
  ...overrides,
});
const appViews = (appId: string, name: string, count: number, overrides: Record<string, unknown> = {}) =>
  Array.from({ length: count }, () => view({ appId, details: { applicationName: name }, ...overrides }));

const META_ANSWER = {
  data: { orgs: [{ id: ORG_ID, name: "Org One" }, { id: OTHER_ORG_ID, name: "Org Two" }] },
};
const MARKET_LOGS = [...appViews(APP_ID, "Sales App", 3), ...appViews(MARKET_APP, "Market App", 5, { applicationAuthor: undefined, applicationAuthorOrgId: undefined })];

function dashboardRoutes(logs: unknown[], total: number = logs.length, extra: Record<string, any> = {}): Routes {
  return {
    get: { [FIRST_PAGE_URL]: { data: logs, totalCount: total }, ...extra },
    post: { [META_URL]: META_ANSWER, [ENVIRONMENTS_BY_IDS_URL]: ENVIRONMENTS_ANSWER },
  };
}

const renderDashboard = (route = "/setting/app-usage") => {
  stubElementSizes(640);
  stubElementRect();
  return renderReportPage(<AppUsageDashboard />, { route, preloadedState: orgSlice() });
};

const tableRows = () => Array.from(document.querySelectorAll("tbody tr.ant-table-row"));
/** The text of the cells of every table row (the first, the eye link, has none). */
const tableText = () => tableRows().map((row) => Array.from(row.querySelectorAll("td")).map((cell) => cell.textContent ?? ""));

beforeEach(() => {
  silenceConsole("log");
  spyHistoryPush();
});

describe("[AppUsageDashboard] first load", () => {
  it(
    "requests the first page of logs, then the names of the organisations and environments of the top apps",
    async () => {
      const http = stubAxios(dashboardRoutes(MARKET_LOGS));
      const push = spyHistoryPush();
      renderDashboard();

      expect(await screen.findByText("Org Two")).toBeInTheDocument();

      expect(http.callsTo("get", FIRST_PAGE_URL)).toHaveLength(1);
      expect(push).toHaveBeenCalledWith({ search: "pageSize=100&pageNum=1" });
      const metaCalls = http.callsTo("post", META_URL);
      expect(JSON.parse(metaCalls[metaCalls.length - 1].body as string)).toEqual({
        orgIds: [ORG_ID],
        userIds: [],
        appIds: [],
        groupIds: [],
        bundleIds: [],
        datasourceIds: [],
        folderIds: [],
        libraryQueryIds: [],
      });
      const envCalls = http.callsTo("post", ENVIRONMENTS_BY_IDS_URL);
      expect(JSON.parse(envCalls[envCalls.length - 1].body as string)).toEqual([ENV_ID]);
      expect(screen.queryByText(NO_LOGS_TEXT)).not.toBeInTheDocument();
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "ranks the apps by number of views, with the view count, and resolves the names of ids",
    async () => {
      stubAxios(dashboardRoutes(MARKET_LOGS));
      renderDashboard();
      await screen.findByText("Org Two");

      // [eye link, app, org, environment, author, author org, views]
      expect(tableText()).toEqual([
        ["", "Market App", "Org One", "PRODUCTION", "-", "-", "5"],
        ["", "Sales App", "Org One", "PRODUCTION", "alice", "Org Two", "3"],
      ]);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "shows only the ten most viewed apps",
    async () => {
      const logs = Array.from({ length: 12 }, (_, index) => appViews(`app-${index + 1}`, `App ${index + 1}`, index + 1)).flat();
      stubAxios(dashboardRoutes(logs));
      renderDashboard();
      await screen.findAllByText("Org One");

      const names = tableText().map((cells) => cells[1]);
      expect(names).toEqual(["App 12", "App 11", "App 10", "App 9", "App 8", "App 7", "App 6", "App 5", "App 4", "App 3"]);
      // the two apps outside the ranking still count in every chart: 1 + 2 + ... + 12 views
      const latest = (predicate: (option: any) => boolean) => [...allEchartsRenders()].reverse().find((render) => predicate(render.option))!.option;
      const sum = (values: Array<number | undefined>) => values.reduce<number>((total, count) => total + (count ?? 0), 0);
      expect(sum(latest((option) => option.series[0].name === "App Views").series[0].data)).toBe(TWELVE_APPS_VIEWS);
      expect(latest((option) => option.series[0].type === "pie").series[0].data).toEqual([{ name: "Known", value: TWELVE_APPS_VIEWS }]);
      expect(sum(latest((option) => option.series[0].name === "Linux").series[0].data)).toBe(TWELVE_APPS_VIEWS);
      expect(sum(latest((option) => option.series[0].name === "Gecko").series[0].data)).toBe(TWELVE_APPS_VIEWS);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "names an app 'Unknown' when its logs carry no application name",
    async () => {
      stubAxios(dashboardRoutes([view({ details: undefined })]));
      renderDashboard();
      await screen.findAllByText("Org One");

      expect(tableText()[0][1]).toBe("Unknown");
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "links each app to its viewer in a new tab",
    async () => {
      stubAxios(dashboardRoutes(MARKET_LOGS));
      renderDashboard();
      await screen.findByText("Org Two");

      const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("tbody a[target='_blank']"));
      expect(links.map((link) => link.getAttribute("href"))).toEqual([`/apps/${MARKET_APP}/view`, `/apps/${APP_ID}/view`]);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "hands every loaded log to the four charts",
    async () => {
      stubAxios(dashboardRoutes(MARKET_LOGS));
      renderDashboard();
      await screen.findByText("Org Two");

      const renders = allEchartsRenders();
      // activity over time (one line), anonymous against known (pie), devices and browsers (bars)
      const total = (series: any) => series.data.reduce((sum: number, count: number | undefined) => sum + (count ?? 0), 0);
      const last = (predicate: (option: any) => boolean) => [...renders].reverse().find((render) => predicate(render.option))!.option;
      expect(total(last((option) => option.series[0].name === "App Views").series[0])).toBe(8);
      expect(last((option) => option.series[0].type === "pie").series[0].data).toEqual([{ name: "Known", value: 8 }]);
      expect(last((option) => option.series[0].name === "Linux").series[0].data).toEqual([8]);
      expect(last((option) => option.series[0].name === "Gecko").series[0].data).toEqual([8]);
    },
    REPORT_TIMEOUT_MS
  );

  it("shows the empty text in every section when there are no logs, and asks for no names", async () => {
    const http = stubAxios(dashboardRoutes([]));
    renderDashboard();

    await waitFor(() => expect(screen.getAllByText(NO_LOGS_TEXT)).toHaveLength(SECTION_COUNT));
    expect(http.callsTo("post", META_URL)).toHaveLength(0);
    expect(http.callsTo("post", ENVIRONMENTS_BY_IDS_URL)).toHaveLength(0);
    expect(document.querySelector(".ant-table")).not.toBeInTheDocument();
  });

  it("tells the user when the logs cannot be fetched and shows the empty sections", async () => {
    stubAxios({
      get: {
        [FIRST_PAGE_URL]: () => {
          throw new Error("network down");
        },
      },
    });
    const { messageError } = renderDashboard();

    await waitFor(() => expect(messageError).toHaveBeenCalledWith("Failed to fetch audit logs."));
    await waitFor(() => expect(screen.getAllByText(NO_LOGS_TEXT)).toHaveLength(SECTION_COUNT));
  });

  it("treats a response without data as an empty list", async () => {
    const http = stubAxios({ get: { [FIRST_PAGE_URL]: { totalCount: 0 } } });
    const { messageError } = renderDashboard();

    await waitFor(() => expect(http.callsTo("get", FIRST_PAGE_URL)).toHaveLength(1)); // the response was requested
    await waitFor(() => expect(screen.getAllByText(NO_LOGS_TEXT)).toHaveLength(SECTION_COUNT));
    expect(messageError).not.toHaveBeenCalled(); // an empty answer, not a failed one
    expect(allEchartsRenders()).toHaveLength(0);
  });

  it("restores the filters from the address bar into the form and the request", async () => {
    const from = "2025-03-01T00:00:00.000Z";
    const to = "2025-03-05T23:59:59.000Z";
    const url = urlWith(APP_USAGE_LOGS_URL, { appAuthor: "alice", pageSize: 100, pageNum: 1, fromTimestamp: from, toTimestamp: to });
    const http = stubAxios({ get: { [url]: { data: [], totalCount: 0 } } });
    renderDashboard(`/setting/app-usage?appAuthor=alice&fromTimestamp=${encodeURIComponent(from)}&toTimestamp=${encodeURIComponent(to)}`);

    await waitFor(() => expect(screen.getAllByText(NO_LOGS_TEXT)).toHaveLength(SECTION_COUNT));
    expect(screen.getByPlaceholderText("App Author")).toHaveValue("alice");
    expect(http.callsTo("get", url)).toHaveLength(1);
  });
});

describe("[AppUsageDashboard] filters", () => {
  it(
    "debounces typing into a filter (300 ms) into one request that carries the typed value and replaces the logs",
    async () => {
      useFakeClock();
      const user = setupUser({ fakeTimers: true });
      const typedUrl = urlWith(APP_USAGE_LOGS_URL, { appAuthor: "bob", pageSize: 100, pageNum: 1 });
      const http = stubAxios(
        dashboardRoutes(MARKET_LOGS, MARKET_LOGS.length, {
          [typedUrl]: { data: appViews("app-bob", "Bob App", 2, { applicationAuthor: "bob" }), totalCount: 2 },
        })
      );
      renderDashboard();
      await screen.findByText("Market App");
      const logRequests = () => http.calls().filter((call) => call.url.startsWith(`${APP_USAGE_LOGS_URL}?`));
      expect(logRequests()).toHaveLength(1);

      await user.type(screen.getByPlaceholderText("App Author"), "bob");

      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS - 1);
      });
      expect(logRequests()).toHaveLength(1); // still inside the debounce window of the last keystroke
      await act(async () => {
        jest.advanceTimersByTime(1);
      });

      // at 300 ms exactly, the request has gone out (the promises are flushed, the clock is not moved further)
      expect(http.callsTo("get", typedUrl)).toHaveLength(1);
      expect(logRequests().map((call) => call.url)).toEqual([FIRST_PAGE_URL, typedUrl]); // no request for a partial value
      await waitFor(() => expect(tableText().map((cells) => cells[1])).toEqual(["Bob App"]));
      expect(tableText()[0][6]).toBe("2");
    },
    REPORT_TIMEOUT_MS
  );

  it.each([
    ["App ID", "appId", "app-9"],
    ["Org ID", "orgId", "org-9"],
    ["User ID", "userId", "user-9"],
    ["Environment ID", "environmentId", "env-9"],
    ["App Author Org ID", "appAuthorOrgId", "org-author"],
  ])(
    "filters by the %s input",
    async (placeholder, param, value) => {
      const user = setupUser();
      const typedUrl = urlWith(APP_USAGE_LOGS_URL, { [param]: value, pageSize: 100, pageNum: 1 });
      const http = stubAxios(dashboardRoutes(MARKET_LOGS, MARKET_LOGS.length, { [typedUrl]: { data: [], totalCount: 0 } }));
      renderDashboard();
      await screen.findByText("Market App");

      await user.type(screen.getByPlaceholderText(placeholder), value);

      await waitFor(() => expect(http.callsTo("get", typedUrl)).toHaveLength(1));
    },
    REPORT_TIMEOUT_MS
  );

  it.each([
    ["the app", "Market App", "appId", MARKET_APP, "App ID"],
    ["the organisation", "Org One", "orgId", ORG_ID, "Org ID"],
    ["the environment", "PRODUCTION", "environmentId", ENV_ID, "Environment ID"],
    ["the author", "alice", "appAuthor", "alice", "App Author"],
    ["the author organisation", "Org Two", "appAuthorOrgId", OTHER_ORG_ID, "App Author Org ID"],
  ])(
    "clicking %s in a row filters by it",
    async (_name, linkText, param, value, placeholder) => {
      const user = setupUser();
      const filteredUrl = urlWith(APP_USAGE_LOGS_URL, { [param]: value, pageSize: 100, pageNum: 1 });
      const http = stubAxios(dashboardRoutes(MARKET_LOGS, MARKET_LOGS.length, { [filteredUrl]: { data: [], totalCount: 0 } }));
      renderDashboard();

      await user.click((await screen.findAllByText(linkText))[0]);

      await waitFor(() => expect(http.callsTo("get", filteredUrl)).toHaveLength(1));
      expect(screen.getByPlaceholderText(placeholder)).toHaveValue(value);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "requests the picked date range as ISO timestamps",
    async () => {
      const user = setupUser();
      const from = new Date(2025, 2, 1, 0, 0, 0).toISOString();
      const to = new Date(2025, 2, 5, 0, 0, 0).toISOString();
      const rangeUrl = urlWith(APP_USAGE_LOGS_URL, { pageSize: 100, pageNum: 1, fromTimestamp: from, toTimestamp: to });
      const http = stubAxios(dashboardRoutes(MARKET_LOGS, MARKET_LOGS.length, { [rangeUrl]: { data: [], totalCount: 0 } }));
      renderDashboard();
      await screen.findByText("Market App");

      const [startInput, endInput] = screen.getAllByPlaceholderText(/Start date|End date/);
      await user.click(startInput);
      await user.type(startInput, "2025-03-01 00:00:00{Enter}");
      await user.type(endInput, "2025-03-05 00:00:00{Enter}");

      await waitFor(() => expect(http.callsTo("get", rangeUrl)).toHaveLength(1));

      // clearing the picker removes both timestamps: the unfiltered first page is requested a second time
      const picker = document.querySelector(".ant-picker-range") as HTMLElement;
      await user.hover(picker);
      await user.click(picker.querySelector(".ant-picker-clear") as HTMLElement);
      await waitFor(() => expect(http.callsTo("get", FIRST_PAGE_URL)).toHaveLength(2));
    },
    REPORT_TIMEOUT_MS
  );
});

describe("[AppUsageDashboard] chart zoom", () => {
  const DAYS = Array.from({ length: 11 }, (_, index) =>
    view({ eventTime: `2025-03-${String(index + 1).padStart(2, "0")}T12:00:00.000Z` })
  );
  const endOfLocalDay = (day: number) => new Date(2025, 2, day, 23, 59, 59, 999).toISOString();

  it(
    "zooming the activity chart selects that range in the form and reloads the logs for it",
    async () => {
      const from = "2025-03-02T00:00:00.000Z";
      const to = endOfLocalDay(6);
      const zoomUrl = urlWith(APP_USAGE_LOGS_URL, { pageSize: 100, pageNum: 1, fromTimestamp: from, toTimestamp: to });
      // what the server answers for the zoomed range: another app, not in the first answer
      const zoomed = appViews("app-zoomed", "Zoomed App", 5);
      const http = stubAxios(dashboardRoutes(DAYS, DAYS.length, { [zoomUrl]: { data: zoomed, totalCount: 5 } }));
      renderDashboard();
      await screen.findAllByText("Org One");

      act(() => latestDataZoomHandler()({ start: 10, end: 50 }));

      await waitFor(() => expect(http.callsTo("get", zoomUrl)).toHaveLength(1));
      await waitFor(() => expect(document.querySelectorAll(".ant-picker-input input")[0]).toHaveValue("2025-03-02 00:00:00"));
      // the five returned logs replace the eleven
      await waitFor(() => expect(tableText().map((cells) => [cells[1], cells[6]])).toEqual([["Zoomed App", "5"]]));
    },
    REPORT_TIMEOUT_MS
  );
});
