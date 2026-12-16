import { configure, getConfig } from "@testing-library/react";
import { message } from "antd";
import { forwardRef, ReactElement } from "react";
import { AnyAction } from "redux";
import history from "util/history";
import { stubMatchMedia } from "test/browser.test.helpers";
import { createTestStore, PreloadedState, renderPage } from "test/pageHarness.test.helpers";
import { onEveryTeardown, registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Local helpers of phase 24 (pages/setting/audit and pages/setting/appUsage). Kept out of the source tree (P0c §4). They
// add what the P0c page harness lacks for these pages: the echarts boundary (a canvas library jsdom cannot draw), a render
// that records the actions the page dispatches, the enterprise HTTP routes with the exact URLs `api/enterpriseApi.ts`
// builds, and recorders for `history.push` and `message.error`. Every spy registers its restorer with the shared teardown.

/** Scoped timeout of the cold antd renders (table, form, date picker) of the heavy dashboards. */
export const REPORT_TIMEOUT_MS = 20000;

/**
 * `findBy*` and `waitFor` wait this long (Testing Library's default is 1 s): the first render of the antd table and form
 * after a fetch takes longer than that on loaded workers. Set while a suite that imports this module runs, put back after.
 */
export const REPORT_ASYNC_TIMEOUT_MS = 10000;
const previousAsyncUtilTimeout = getConfig().asyncUtilTimeout;
configure({ asyncUtilTimeout: REPORT_ASYNC_TIMEOUT_MS });
afterAll(() => {
  configure({ asyncUtilTimeout: previousAsyncUtilTimeout });
});

export const ORG_ID = "org-1";
export const OTHER_ORG_ID = "org-2";
export const ENV_ID = "env-1";
export const USER_ID = "user-1";
export const APP_ID = "app-1";

// ---- the echarts boundary ----------------------------------------------------------------------------------------

export const ECHARTS_TEST_ID = "echarts-boundary";

export type DataZoomHandler = (params: unknown) => void;

/** What the page handed to `echarts-for-react` on one render: the option object and the event handlers. */
export type EchartsRender = {
  option: any;
  onEvents?: { dataZoom?: DataZoomHandler };
  style?: Record<string, unknown>;
};

const echartsRenders: EchartsRender[] = [];
onEveryTeardown(() => {
  echartsRenders.length = 0;
});

/**
 * The body of `jest.mock("echarts-for-react", factory)`: a component that draws nothing and records its props (ECharts
 * needs a canvas, which jsdom lacks). The factory must be inline in the test file (babel-plugin-jest-hoist) and `require`
 * this module inside:
 *
 *   jest.mock("echarts-for-react", () => require("test/auditUsage/auditUsage.test.helpers").createEchartsModule());
 */
export function createEchartsModule() {
  const EchartsBoundary = forwardRef<unknown, any>((props, _ref) => {
    echartsRenders.push({ option: props.option, onEvents: props.onEvents, style: props.style });
    return <div data-testid={ECHARTS_TEST_ID} className={props.className} />;
  });
  return { __esModule: true, default: EchartsBoundary };
}

/** Every render of every echarts component since the test started, oldest first. */
export const allEchartsRenders = () => [...echartsRenders];

/** The props of the most recent echarts render; throws when no chart was rendered, so a test never asserts on nothing. */
export function latestChart(): EchartsRender {
  const latest = echartsRenders[echartsRenders.length - 1];
  if (!latest) {
    throw new Error("no echarts chart was rendered");
  }
  return latest;
}

/**
 * The `dataZoom` handler of the most recent chart that registered one (a page with several charts, such as app usage,
 * renders charts without a zoom handler after the one that has it).
 */
export function latestDataZoomHandler(): DataZoomHandler {
  for (let index = echartsRenders.length - 1; index >= 0; index -= 1) {
    const handler = echartsRenders[index].onEvents?.dataZoom;
    if (handler) {
      return handler;
    }
  }
  throw new Error("no chart registered a dataZoom handler");
}

// ---- rendering ---------------------------------------------------------------------------------------------------

/** A store slice that holds the current org of the signed-in user, `extra` merged over it. */
export function orgSlice(orgId: string = ORG_ID, extra: PreloadedState = {}): PreloadedState {
  return { ...extra, ui: { ...(extra.ui as object), users: { user: { currentOrgId: orgId } } } as any };
}

/** A store slice for the license gate of the audit and app usage entry pages. */
export function licenseSlice(active: boolean, remainingAPICalls = 1000): PreloadedState {
  return { ui: { enterprise: { enterprise: { eeActive: active, remainingAPICalls } } } as any };
}

export const TEST_LANGUAGE = "en-GB";

/**
 * The shared jest setup replaces `navigator` by an object whose `language` is the empty string, which `Intl.DateTimeFormat`
 * rejects (RangeError); a browser always reports a language tag. Set while the test runs, put back after it.
 */
export function stubNavigatorLanguage(language: string = TEST_LANGUAGE) {
  restoreProperty(navigator, "language", Object.getOwnPropertyDescriptor(navigator, "language"));
  Object.defineProperty(navigator, "language", { configurable: true, writable: true, value: language });
}

/**
 * `renderPage` with the media-query stub antd's grid needs, `message.error` recorded (no toast) and every dispatched
 * action recorded (the real reducers still handle them; no saga runs, so a test asserts what the page dispatches).
 */
export function renderReportPage(
  ui: ReactElement,
  options: { preloadedState?: PreloadedState; route?: string; path?: string } = {}
) {
  stubMatchMedia(false);
  stubNavigatorLanguage();
  const { store } = createTestStore({ preloadedState: options.preloadedState ?? orgSlice() });
  const dispatched: AnyAction[] = [];
  const dispatch = store.dispatch;
  store.dispatch = ((action: AnyAction) => {
    dispatched.push(action);
    return dispatch(action);
  }) as typeof store.dispatch;
  const messageError = jest.spyOn(message, "error").mockImplementation((() => undefined) as any);
  registerRestorer(() => messageError.mockRestore());
  const rendered = renderPage(ui, { route: options.route, path: options.path, store });
  return Object.assign(rendered, {
    messageError,
    actionsOfType: (type: string) => dispatched.filter((action) => action.type === type),
  });
}

/** The shared `history.push` replaced by a recorder (no navigation happens); restored after the test. */
export function spyHistoryPush() {
  const spy = jest.spyOn(history, "push").mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

/** A console method replaced by a recorder (the pages log their paging arithmetic); restored after the test. */
export function silenceConsole(method: "error" | "log" | "warn") {
  const spy = jest.spyOn(console, method).mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

// ---- the enterprise HTTP routes ----------------------------------------------------------------------------------

export const AUDIT_LOGS_URL = "/api/plugins/enterprise/audit-logs";
export const AUDIT_STATISTICS_URL = "/api/plugins/enterprise/audit-logs/statistics?groupByParam=eventTypeId";
export const APP_USAGE_LOGS_URL = "/api/plugins/enterprise/app-usage-logs";
export const META_URL = "/api/meta/";
export const ENVIRONMENTS_BY_IDS_URL = "/api/plugins/enterprise/environments/byIds";

/** `<base>?<k=v&...>` exactly as `URLSearchParams` writes it in `api/enterpriseApi.ts`. */
export const urlWith = (base: string, params: Record<string, string | number>) =>
  `${base}?${new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)])).toString()}`;

/** The statistics URL with extra query parameters appended after `groupByParam`. */
export const statisticsUrl = (params: Record<string, string | number> = {}) => {
  const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)])).toString();
  return `${AUDIT_STATISTICS_URL}${query ? `&${query}` : ""}`;
};

export type AuditLogFixture = {
  id: string;
  eventType: string;
  eventTime: string;
  environmentId: string;
  orgId: string;
  userId: string;
  appId: string;
  details?: Record<string, unknown>;
  [extra: string]: unknown;
};

/** A midday-UTC event (the same calendar day in every time zone the suite can run in). */
export function auditLog(overrides: Partial<AuditLogFixture> = {}): AuditLogFixture {
  return {
    id: "evt-1",
    eventType: "USER_LOGIN",
    eventTime: "2025-03-10T12:00:00.000Z",
    environmentId: ENV_ID,
    orgId: ORG_ID,
    userId: USER_ID,
    appId: APP_ID,
    details: { applicationName: "Sales App", applicationId: APP_ID },
    ...overrides,
  };
}

/** `count` distinct events `evt-<from>` .. , all on the same day. */
export function auditLogs(count: number, from = 1): AuditLogFixture[] {
  return Array.from({ length: count }, (_, index) => auditLog({ id: `evt-${from + index}` }));
}

export const META_ANSWER = {
  data: {
    orgs: [{ id: ORG_ID, name: "Org One" }],
    users: [{ id: USER_ID, name: "Alice Admin" }],
  },
};

export const ENVIRONMENTS_ANSWER = { data: [{ environmentId: ENV_ID, environmentType: "PRODUCTION" }] };

// ---- time ------------------------------------------------------------------------------------------------------------

/**
 * Fake timers for the test (the zoom handlers are debounced by 500 ms), with the clock at `now` when given; real timers
 * come back after the test. Install it before the call whose timer must be faked.
 */
export function useFakeClock(now?: Date) {
  jest.useFakeTimers();
  if (now) {
    jest.setSystemTime(now);
  }
  registerRestorer(() => jest.useRealTimers());
}

/**
 * Limit (documented, not guarded): the time charts and the zoom handlers parse `YYYY-MM-DD` as UTC and format it in local
 * time, so their expectations here hold in UTC and in zones east of it (CI runs in UTC); west of UTC the charts themselves
 * shift by a day (a defect entry without a Jest reproduction, because the jest sandbox cannot change the process time zone).
 */

/** The debounce window of the zoom handlers of the time charts (`debounce(..., 500)`), plus a margin. */
export const ZOOM_DEBOUNCE_MS = 500;

// ---- the map ------------------------------------------------------------------------------------------------------------

export const MAP_WIDTH_PX = 640;
export const MAP_HEIGHT_PX = 400;

/**
 * pigeon-maps measures its container with `getBoundingClientRect`, which jsdom answers with zeros; the map then keeps its
 * placeholder size (-1) and reports degenerate bounds. Every element reports a `MAP_WIDTH_PX` x `MAP_HEIGHT_PX` rectangle
 * for the test; the original method comes back after it. The map also asks `document.elementFromPoint` (absent in jsdom)
 * on every mouse event of the window, which user-event dispatches: it answers no element.
 */
export function stubElementRect() {
  restoreProperty(Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect"));
  Object.defineProperty(Element.prototype, "getBoundingClientRect", {
    configurable: true,
    writable: true,
    value: () => ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: MAP_WIDTH_PX,
      bottom: MAP_HEIGHT_PX,
      width: MAP_WIDTH_PX,
      height: MAP_HEIGHT_PX,
      toJSON: () => ({}),
    }),
  });
  restoreProperty(document, "elementFromPoint", Object.getOwnPropertyDescriptor(document, "elementFromPoint"));
  Object.defineProperty(document, "elementFromPoint", { configurable: true, writable: true, value: () => null });
}
