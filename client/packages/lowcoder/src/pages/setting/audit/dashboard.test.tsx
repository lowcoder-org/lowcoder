import { act, screen, waitFor } from "@testing-library/react";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  AUDIT_LOGS_URL,
  auditLog,
  auditLogs,
  ECHARTS_TEST_ID,
  ENV_ID,
  ENVIRONMENTS_ANSWER,
  ENVIRONMENTS_BY_IDS_URL,
  latestChart,
  latestDataZoomHandler,
  META_URL,
  ORG_ID,
  orgSlice,
  OTHER_ORG_ID,
  renderReportPage,
  REPORT_TIMEOUT_MS,
  silenceConsole,
  spyHistoryPush,
  statisticsUrl,
  urlWith,
  useFakeClock,
  USER_ID,
} from "test/auditUsage/auditUsage.test.helpers";
import { AuditLogDashboard, getEventColor, getEventLabel } from "./dashboard";
import { eventTypes } from "./auditContants";

jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());

// The audit dashboard talks to the enterprise endpoints through default axios (api/enterpriseApi.ts), so the HTTP boundary
// is `stubAxios` with the exact URLs. Only echarts (a canvas library) is replaced, by a recorder of its props.

const FIRST_PAGE_URL = urlWith(AUDIT_LOGS_URL, { pageSize: 100, pageNum: 1 });
const DEBOUNCE_MS = 300; // the debounce of the id filters (`debounce(..., 300)`)
const STATISTICS_ANSWER = {
  data: [
    { eventType: "USER_LOGIN", groupCountResult: 7 },
    { eventType: "APPLICATION_CREATE", groupCountResult: 3 },
  ],
};
const TWO_LOGS = [
  auditLog({ id: "evt-1" }),
  auditLog({ id: "evt-2", eventType: "APPLICATION_CREATE", orgId: OTHER_ORG_ID, details: { applicationName: "Billing App" } }),
];
const SECOND_ORG_META = {
  data: {
    orgs: [
      { id: ORG_ID, name: "Org One" },
      { id: OTHER_ORG_ID, name: "Org Two" },
    ],
    users: [{ id: USER_ID, name: "Alice Admin" }],
  },
};

type Routes = Parameters<typeof stubAxios>[0];

/** The routes of a dashboard that shows `logs` on its first page; `extra` adds or overrides routes. */
function dashboardRoutes(logs: unknown[], total: number = logs.length, extra: Record<string, any> = {}): Routes {
  return {
    get: {
      [FIRST_PAGE_URL]: { data: logs, totalCount: total },
      [statisticsUrl()]: STATISTICS_ANSWER,
      ...extra,
    },
    post: {
      [META_URL]: SECOND_ORG_META,
      [ENVIRONMENTS_BY_IDS_URL]: ENVIRONMENTS_ANSWER,
    },
  };
}

const renderDashboard = (route = "/setting/audit") =>
  renderReportPage(<AuditLogDashboard />, { route, preloadedState: orgSlice() });

// the i18n labels end in a space; Testing Library trims the DOM text but not a string matcher
const labelOf = (eventType: string) => getEventLabel(eventType).trim();
const dataRows = () => document.querySelectorAll("tbody tr.ant-table-row");

beforeEach(() => {
  silenceConsole("log");
});

describe("[AuditLogDashboard] event helpers", () => {
  it("returns the configured colour and label of a known event type", () => {
    const login = eventTypes.find((type) => type.value === "USER_LOGIN")!;
    expect(getEventColor("USER_LOGIN")).toBe(login.color);
    expect(getEventLabel("USER_LOGIN")).toBe(login.label);
    expect(getEventColor("FOLDER_CREATE")).not.toBe(login.color);
  });

  it("falls back to grey and 'unknown' for an event type that is not configured", () => {
    expect(getEventColor("SOMETHING_NEW")).toBe("#8c8c8c");
    expect(getEventLabel("SOMETHING_NEW")).toBe("unknown");
  });
});

describe("[AuditLogDashboard] first load", () => {
  it(
    "requests the first page, the statistics and the names of the ids, and shows the rows resolved",
    async () => {
      const http = stubAxios(dashboardRoutes(TWO_LOGS));
      const push = spyHistoryPush();
      renderDashboard();

      expect(await screen.findByText(labelOf("USER_LOGIN"))).toBeInTheDocument();
      expect(await screen.findByText("Org Two")).toBeInTheDocument();

      expect(http.callsTo("get", FIRST_PAGE_URL)).toHaveLength(1);
      expect(http.callsTo("get", statisticsUrl())).toHaveLength(1);
      const metaCalls = http.callsTo("post", META_URL);
      expect(JSON.parse(metaCalls[metaCalls.length - 1].body as string)).toEqual({
        orgIds: [ORG_ID, OTHER_ORG_ID],
        userIds: [USER_ID],
        appIds: [],
        groupIds: [],
        bundleIds: [],
        datasourceIds: [],
        folderIds: [],
        libraryQueryIds: [],
      });
      const envCalls = http.callsTo("post", ENVIRONMENTS_BY_IDS_URL);
      expect(JSON.parse(envCalls[envCalls.length - 1].body as string)).toEqual([ENV_ID]);
      // the filter state is mirrored into the address bar
      expect(push).toHaveBeenCalledWith({ search: "pageSize=100&pageNum=1" });

      // one row per event, ids replaced by the resolved names, application names from the event details
      expect(dataRows()).toHaveLength(2);
      expect(screen.getAllByText("Alice Admin")).toHaveLength(2);
      expect(screen.getAllByText("PRODUCTION")).toHaveLength(2);
      expect(screen.getByText("Org One")).toBeInTheDocument();
      expect(screen.getByText("Sales App")).toBeInTheDocument();
      expect(screen.getByText("Billing App")).toBeInTheDocument();
      expect(screen.getAllByText(/March/)).toHaveLength(2);
    },
    REPORT_TIMEOUT_MS
  );

  it("links every row to its detail page and shows the statistics above the table", async () => {
    stubAxios(dashboardRoutes(TWO_LOGS));
    renderDashboard();

    await screen.findByText(labelOf("APPLICATION_CREATE"));
    const hrefs = Array.from(document.querySelectorAll("tbody a[href]")).map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/setting/audit/evt-1/detail", "/setting/audit/evt-2/detail"]);
    // statistics: event type with underscores replaced, and the count
    expect(await screen.findByText("USER LOGIN")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("APPLICATION CREATE")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("hands every loaded event to the chart, with the colours and labels of the event types", async () => {
    stubAxios(dashboardRoutes(TWO_LOGS));
    renderDashboard();

    await screen.findByTestId(ECHARTS_TEST_ID);
    const chart = latestChart();
    const names = chart.option.series.map((series: any) => series.name);
    expect(names).toEqual([getEventLabel("USER_LOGIN"), getEventLabel("APPLICATION_CREATE")]);
    expect(chart.option.series.map((series: any) => series.itemStyle.color)).toEqual([
      eventTypes.find((type) => type.value === "USER_LOGIN")!.color,
      eventTypes.find((type) => type.value === "APPLICATION_CREATE")!.color,
    ]);
    expect(chart.option.series.map((series: any) => series.data)).toEqual([[1], [1]]);
  });

  it("charts all loaded events, not only the 25 shown on the current table page", async () => {
    stubAxios(dashboardRoutes(auditLogs(30), 30));
    renderDashboard();

    await screen.findByTestId(ECHARTS_TEST_ID);
    await waitFor(() => expect(document.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(25));
    expect(latestChart().option.series[0].data).toEqual([30]);
  });

  it("shows the empty state and no statistics when there are no events", async () => {
    const http = stubAxios({
      get: {
        [FIRST_PAGE_URL]: { data: [], totalCount: 0 },
        [statisticsUrl()]: { data: [] },
      },
    });
    renderDashboard();

    expect(await screen.findByText("No logs found. Adjust the filters and try again.")).toBeInTheDocument();
    expect(screen.queryByTestId(ECHARTS_TEST_ID)).not.toBeInTheDocument();
    expect(screen.queryByText("USER LOGIN")).not.toBeInTheDocument();
    // no events, so there are no ids to resolve
    expect(http.callsTo("post", META_URL)).toHaveLength(0);
  });

  it("treats a response without data as an empty list", async () => {
    const http = stubAxios({
      get: {
        [FIRST_PAGE_URL]: { totalCount: 0 },
        [statisticsUrl()]: {},
      },
    });
    const { messageError } = renderDashboard();

    await waitFor(() => expect(http.callsTo("get", statisticsUrl())).toHaveLength(1)); // the response was consumed
    expect(messageError).not.toHaveBeenCalled(); // an empty answer, not a failed one
    expect(await screen.findByText("No logs found. Adjust the filters and try again.")).toBeInTheDocument();
    expect(screen.queryByTestId(ECHARTS_TEST_ID)).not.toBeInTheDocument();
  });

  it("tells the user when the logs cannot be fetched and leaves the loading state", async () => {
    stubAxios({
      get: {
        [FIRST_PAGE_URL]: () => {
          throw new Error("network down");
        },
      },
    });
    const { messageError } = renderDashboard();

    await waitFor(() => expect(messageError).toHaveBeenCalledWith("Failed to fetch audit logs."));
    expect(await screen.findByText("No logs found. Adjust the filters and try again.")).toBeInTheDocument();
  });

  it("restores the filters from the address bar into the form and the request", async () => {
    const from = "2025-03-01T00:00:00.000Z";
    const to = "2025-03-05T23:59:59.000Z";
    const url = urlWith(AUDIT_LOGS_URL, { orgId: "org-9", fromTimestamp: from, toTimestamp: to, pageSize: 100, pageNum: 1 });
    const http = stubAxios({
      get: {
        [url]: { data: [], totalCount: 0 },
        [statisticsUrl({ orgId: "org-9", fromTimestamp: from, toTimestamp: to })]: { data: [] },
      },
    });
    renderDashboard(`/setting/audit?orgId=org-9&fromTimestamp=${encodeURIComponent(from)}&toTimestamp=${encodeURIComponent(to)}`);

    await screen.findByText("No logs found. Adjust the filters and try again.");
    expect(screen.getByPlaceholderText("Org ID")).toHaveValue("org-9");
    expect(http.callsTo("get", url)).toHaveLength(1);
  });
});

describe("[AuditLogDashboard] filters", () => {
  it(
    "debounces typing into an id filter (300 ms) into one request that carries the typed value",
    async () => {
      useFakeClock();
      const user = setupUser({ fakeTimers: true });
      const typedUrl = urlWith(AUDIT_LOGS_URL, { orgId: "org-9", pageSize: 100, pageNum: 1 });
      const http = stubAxios(
        dashboardRoutes(TWO_LOGS, 2, {
          [typedUrl]: { data: [auditLog({ id: "evt-9", orgId: "org-9", details: { applicationName: "Typed App" } })], totalCount: 1 },
          [statisticsUrl({ orgId: "org-9" })]: { data: [] },
        })
      );
      const push = spyHistoryPush();
      renderDashboard();
      await screen.findByText("Billing App");
      const logRequests = () => http.calls().filter((call) => call.url.startsWith(`${AUDIT_LOGS_URL}?`));
      expect(logRequests()).toHaveLength(1);

      await user.type(screen.getByPlaceholderText("Org ID"), "org-9");

      // nothing is sent while the debounce window of the last keystroke is open
      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS - 1);
      });
      expect(logRequests()).toHaveLength(1);
      await act(async () => {
        jest.advanceTimersByTime(1);
      });

      // at 300 ms exactly, the request has gone out (the promises of the call are flushed, the clock is not moved further)
      expect(http.callsTo("get", typedUrl)).toHaveLength(1);
      // one request for the whole typed value, no request for a partial value
      expect(logRequests().map((call) => call.url)).toEqual([FIRST_PAGE_URL, typedUrl]);
      expect(push).toHaveBeenLastCalledWith({ search: "orgId=org-9&pageSize=100&pageNum=1" });
      // the matching event replaces the previous page of events
      expect((await screen.findAllByText("Typed App")).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText("Billing App")).not.toBeInTheDocument();
    },
    REPORT_TIMEOUT_MS
  );

  // COV-DEF-601 precondition: the request of a filter and the rows it returns are right in the plain case, so the doubled
  // rows asserted below can only come from how the response is stored.
  it("requests the filtered page again and asks for the statistics of the filter", async () => {
    const user = setupUser();
    const typedUrl = urlWith(AUDIT_LOGS_URL, { userId: "user-7", pageSize: 100, pageNum: 1 });
    const http = stubAxios(
      dashboardRoutes(TWO_LOGS, 2, {
        [typedUrl]: { data: [auditLog({ id: "evt-9", userId: "user-7" })], totalCount: 1 },
        [statisticsUrl({ userId: "user-7" })]: { data: [] },
      })
    );
    renderDashboard();
    await screen.findByText("Billing App");

    await user.type(screen.getByPlaceholderText("User ID"), "user-7");

    await waitFor(() => expect(http.callsTo("get", statisticsUrl({ userId: "user-7" }))).toHaveLength(1));
    expect(http.callsTo("get", typedUrl)).toHaveLength(1);
  });

  describe("COV-DEF-601 a filtered response is stored once", () => {
    const FILTERED_EVENT = auditLog({ id: "evt-filtered", userId: "user-7", details: { applicationName: "Filtered App" } });
    let http: ReturnType<typeof stubAxios>;
    let typedUrl: string;
    // read once the filtered response is on screen, so that the it.failing bodies below hold only the assertion
    let rowKeys: Array<string | null>;
    let chartSeries: any[];

    beforeEach(async () => {
      const user = setupUser();
      typedUrl = urlWith(AUDIT_LOGS_URL, { userId: "user-7", pageSize: 100, pageNum: 1 });
      http = stubAxios(
        dashboardRoutes(TWO_LOGS, 2, {
          [typedUrl]: { data: [FILTERED_EVENT], totalCount: 1 },
          [statisticsUrl({ userId: "user-7" })]: { data: [] },
        })
      );
      renderDashboard();
      await screen.findByText("Billing App");
      await user.type(screen.getByPlaceholderText("User ID"), "user-7");
      await screen.findAllByText("Filtered App");
      await waitFor(() => expect(screen.getByTestId(ECHARTS_TEST_ID)).toBeInTheDocument());
      rowKeys = Array.from(dataRows()).map((row) => row.getAttribute("data-row-key"));
      chartSeries = latestChart().option.series;
    }, REPORT_TIMEOUT_MS);

    it("shows the filtered event, and only filtered events, after one request (fix-agnostic precondition)", () => {
      expect(http.callsTo("get", typedUrl)).toHaveLength(1);
      expect(new Set(rowKeys)).toEqual(new Set(["evt-filtered"]));
      expect(chartSeries).toHaveLength(1);
      expect(chartSeries[0].name).toBe(getEventLabel("USER_LOGIN"));
      expect(chartSeries[0].data).toHaveLength(1);
      expect(typeof chartSeries[0].data[0]).toBe("number");
      expect(screen.queryByText("Billing App")).not.toBeInTheDocument();
    });

    // COV-DEF-601: audit/dashboard.tsx fetchLogs stores a reset response twice (plans/coverage-defects.md)
    it.failing("COV-DEF-601 one returned event is one table row", () => {
      expect(rowKeys).toEqual(["evt-filtered"]);
    });

    // COV-DEF-601 (second symptom): the chart gets the doubled list too
    it.failing("COV-DEF-601 one returned event is one chart entry", () => {
      expect(chartSeries[0].data).toEqual([1]);
    });
  });

  it(
    "filters by event type with an immediate request (no debounce)",
    async () => {
      useFakeClock();
      const user = setupUser({ fakeTimers: true });
      const typeUrl = urlWith(AUDIT_LOGS_URL, { eventType: "APPLICATION_CREATE", pageSize: 100, pageNum: 1 });
      const http = stubAxios(
        dashboardRoutes(TWO_LOGS, 2, {
          [typeUrl]: { data: [TWO_LOGS[1]], totalCount: 1 },
          [statisticsUrl({ eventType: "APPLICATION_CREATE" })]: { data: [] },
        })
      );
      renderDashboard();
      await screen.findByText("Billing App");

      await user.click(screen.getByRole("combobox"));
      await user.click(await screen.findByTitle(labelOf("APPLICATION_CREATE")));

      // the clock was not advanced since the click: the request is not debounced
      await act(async () => {});
      expect(http.callsTo("get", typeUrl)).toHaveLength(1);
      expect(http.calls().filter((call) => call.url.startsWith(`${AUDIT_LOGS_URL}?`)).map((call) => call.url)).toEqual([FIRST_PAGE_URL, typeUrl]);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "clicking an id in a row filters by it",
    async () => {
      const user = setupUser();
      const orgUrl = urlWith(AUDIT_LOGS_URL, { orgId: OTHER_ORG_ID, pageSize: 100, pageNum: 1 });
      const http = stubAxios(
        dashboardRoutes(TWO_LOGS, 2, {
          [orgUrl]: { data: [TWO_LOGS[1]], totalCount: 1 },
          [statisticsUrl({ orgId: OTHER_ORG_ID })]: { data: [] },
        })
      );
      renderDashboard();

      await user.click(await screen.findByText("Org Two"));

      await waitFor(() => expect(http.callsTo("get", orgUrl)).toHaveLength(1));
      expect(screen.getByPlaceholderText("Org ID")).toHaveValue(OTHER_ORG_ID);
    },
    REPORT_TIMEOUT_MS
  );
});

describe("[AuditLogDashboard] date range", () => {
  const START = "2025-03-01 00:00:00";
  const END = "2025-03-05 00:00:00";

  it(
    "requests the picked range as ISO timestamps and drops it when cleared",
    async () => {
      const user = setupUser();
      const from = new Date(2025, 2, 1, 0, 0, 0).toISOString();
      const to = new Date(2025, 2, 5, 0, 0, 0).toISOString();
      const rangeUrl = urlWith(AUDIT_LOGS_URL, { fromTimestamp: from, toTimestamp: to, pageSize: 100, pageNum: 1 });
      const http = stubAxios(
        dashboardRoutes(TWO_LOGS, 2, {
          [rangeUrl]: { data: [TWO_LOGS[0]], totalCount: 1 },
          [statisticsUrl({ fromTimestamp: from, toTimestamp: to })]: { data: [] },
        })
      );
      renderDashboard();
      await screen.findByText("Billing App");

      const [startInput, endInput] = screen.getAllByPlaceholderText(/Start date|End date/);
      await user.click(startInput);
      await user.type(startInput, `${START}{Enter}`);
      await user.type(endInput, `${END}{Enter}`);

      await waitFor(() => expect(http.callsTo("get", rangeUrl)).toHaveLength(1));
      await waitFor(() => expect(screen.queryByText("Billing App")).not.toBeInTheDocument());

      // clearing the picker removes both timestamps again: the unfiltered first page is requested a second time
      const picker = document.querySelector(".ant-picker-range") as HTMLElement;
      await user.hover(picker);
      await user.click(picker.querySelector(".ant-picker-clear") as HTMLElement);
      await waitFor(() => expect(http.callsTo("get", FIRST_PAGE_URL)).toHaveLength(2));
      // (findAll: the row count after a reset is the subject of COV-DEF-601, not of this test)
      expect((await screen.findAllByText("Billing App")).length).toBeGreaterThanOrEqual(1);
    },
    REPORT_TIMEOUT_MS
  );
});

describe("[AuditLogDashboard] paging", () => {
  const TOTAL = 250;
  const rowIds = () =>
    Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((row) => row.getAttribute("data-row-key"));
  const expectedIds = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => `evt-${from + index}`);

  it(
    "shows the first 25 of the loaded events and pages inside them without a request",
    async () => {
      const user = setupUser();
      const http = stubAxios(dashboardRoutes(auditLogs(100), TOTAL));
      renderDashboard();
      await waitFor(() => expect(rowIds()).toEqual(expectedIds(1, 25)));
      expect(screen.getByTitle("10")).toBeInTheDocument(); // 250 events, 25 per page

      await user.click(screen.getByTitle("2"));

      await waitFor(() => expect(rowIds()).toEqual(expectedIds(26, 50)));
      expect(http.callsTo("get", FIRST_PAGE_URL)).toHaveLength(1);
      expect(http.calls().filter((call) => call.url.startsWith(`${AUDIT_LOGS_URL}?`))).toHaveLength(1);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "fetches the next API page when the wanted page is past the loaded events, and appends it",
    async () => {
      const user = setupUser();
      const secondApiPage = urlWith(AUDIT_LOGS_URL, { pageSize: 100, pageNum: 2 });
      const http = stubAxios(dashboardRoutes(auditLogs(100), TOTAL, { [secondApiPage]: { data: auditLogs(100, 101), totalCount: TOTAL } }));
      renderDashboard();
      await waitFor(() => expect(rowIds()).toEqual(expectedIds(1, 25)));

      await user.click(screen.getByTitle("5"));

      await waitFor(() => expect(rowIds()).toEqual(expectedIds(101, 125)));
      expect(http.callsTo("get", secondApiPage)).toHaveLength(1);
      // the statistics belong to the filter, not to the page: they are asked for once, with the first page
      expect(http.callsTo("get", statisticsUrl())).toHaveLength(1);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "jumping several API pages ahead reloads everything up to the wanted page in one request",
    async () => {
      const user = setupUser();
      const jumpUrl = urlWith(AUDIT_LOGS_URL, { pageSize: 250, pageNum: 1 });
      const http = stubAxios(dashboardRoutes(auditLogs(100), TOTAL, { [jumpUrl]: { data: auditLogs(250), totalCount: TOTAL } }));
      renderDashboard();
      await waitFor(() => expect(rowIds()).toEqual(expectedIds(1, 25)));

      await user.click(screen.getByTitle("10"));

      await waitFor(() => expect(rowIds()).toEqual(expectedIds(226, 250)));
      expect(http.callsTo("get", jumpUrl)).toHaveLength(1);
      expect(http.callsTo("get", statisticsUrl())).toHaveLength(1);
    },
    REPORT_TIMEOUT_MS
  );

  it(
    "a last partial page of a fully loaded list is shown without a request",
    async () => {
      const user = setupUser();
      const http = stubAxios(dashboardRoutes(auditLogs(30), 30));
      renderDashboard();
      await waitFor(() => expect(rowIds()).toEqual(expectedIds(1, 25)));

      await user.click(screen.getByTitle("2"));

      await waitFor(() => expect(rowIds()).toEqual(expectedIds(26, 30)));
      expect(http.calls().filter((call) => call.url.startsWith(`${AUDIT_LOGS_URL}?`))).toHaveLength(1);
    },
    REPORT_TIMEOUT_MS
  );
});

describe("[AuditLogDashboard] chart zoom", () => {
  // eleven days, one event a day, so a zoom percentage maps to a known day
  const DAYS = Array.from({ length: 11 }, (_, index) => auditLog({ id: `evt-${index + 1}`, eventTime: `2025-03-${String(index + 1).padStart(2, "0")}T12:00:00.000Z` }));
  const DAYS_TOTAL = DAYS.length;
  // what the server answers for the zoomed range: identifiable events that were not in the first answer
  const ZOOMED = Array.from({ length: 6 }, (_, index) =>
    auditLog({ id: `zoomed-${index + 1}`, eventTime: `2025-03-0${index + 1}T12:00:00.000Z`, details: { applicationName: "Zoomed App" } })
  );
  const endOfLocalDay = (day: number) => new Date(2025, 2, day, 23, 59, 59, 999).toISOString();

  it(
    "zooming the chart selects that range in the form and reloads the events for it",
    async () => {
      const from = "2025-03-01T00:00:00.000Z";
      const to = endOfLocalDay(6);
      const zoomUrl = urlWith(AUDIT_LOGS_URL, { fromTimestamp: from, toTimestamp: to, pageSize: DAYS_TOTAL, pageNum: 1 });
      const http = stubAxios(
        dashboardRoutes(DAYS, DAYS_TOTAL, {
          [zoomUrl]: { data: ZOOMED, totalCount: ZOOMED.length },
          [statisticsUrl({ fromTimestamp: from, toTimestamp: to })]: { data: [] },
        })
      );
      renderDashboard();
      await screen.findByTestId(ECHARTS_TEST_ID);

      act(() => latestDataZoomHandler()({ batch: [{ start: 0, end: 50 }] }));

      await waitFor(() => expect(http.callsTo("get", zoomUrl)).toHaveLength(1));
      // the picker shows the selected days, and the six returned events replace the eleven (COV-DEF-601 doubles the rows, so
      // the distinct row keys are compared)
      await waitFor(() => expect(document.querySelectorAll(".ant-picker-input input")[0]).toHaveValue("2025-03-01 00:00:00"));
      await waitFor(() =>
        expect(new Set(Array.from(dataRows()).map((row) => row.getAttribute("data-row-key")))).toEqual(
          new Set(ZOOMED.map((event) => event.id))
        )
      );
    },
    REPORT_TIMEOUT_MS
  );

  it("ignores a zoom event that carries no range", async () => {
    const http = stubAxios(dashboardRoutes(DAYS, DAYS_TOTAL));
    const push = spyHistoryPush();
    renderDashboard();
    await screen.findByTestId(ECHARTS_TEST_ID);
    const requestsBefore = http.calls().length;
    const pushesBefore = push.mock.calls.length;
    const handler = latestDataZoomHandler();
    useFakeClock();

    await act(async () => {
      handler({ batch: [] });
      handler({});
      jest.advanceTimersByTime(2000);
    });

    expect(http.calls()).toHaveLength(requestsBefore);
    expect(push.mock.calls).toHaveLength(pushesBefore);
  });
});
