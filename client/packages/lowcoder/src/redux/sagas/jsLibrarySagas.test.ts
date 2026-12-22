import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { fetchJSLibraryMetasAction, fetchJSLibraryRecommendsAction } from "redux/reduxActions/jsLibraryActions";
import { jsLibrarySelector, recommendJSLibrarySelector } from "redux/selectors/jsLibrarySelector";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import { jsLibrarySagas } from "./jsLibrarySagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const METAS_URL = "/misc/js-library/metas";
const RECOMMENDS_URL = "/misc/js-library/recommendations";
const REFUSAL = "library refused";
const SERVER_REFUSES = 500;
const refused = { success: false, message: REFUSAL };
const ok = (data?: unknown) => ({ success: true, data });
const meta = (name: string) => ({ name, latestVersion: "1.0.0" });

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error"]);
});

describe("fetching the metas of libraries", () => {
  test("asks for the comma-joined names and indexes the metas by name, next to the ones already known", async () => {
    const api = stubApi({ get: { [METAS_URL]: ok([meta("lodash"), meta("dayjs")]) } });
    const { store } = createTestStore({ sagas: [jsLibrarySagas], preloadedState: { jsLibrary: { meta: { known: meta("known") } } } });

    store.dispatch(fetchJSLibraryMetasAction(["lodash", "dayjs"]));
    await settle();

    expect(api.calls()[0].params).toEqual({ name: "lodash,dayjs" });
    expect(Object.keys(jsLibrarySelector(store.getState())).sort()).toEqual(["dayjs", "known", "lodash"]);
  });

  test("a failure shows the message, logs it and keeps the known metas", async () => {
    stubApi({ get: { [METAS_URL]: failure(axiosError(SERVER_REFUSES, refused)) } });
    const { store } = createTestStore({ sagas: [jsLibrarySagas], preloadedState: { jsLibrary: { meta: { known: meta("known") } } } });

    store.dispatch(fetchJSLibraryMetasAction(["lodash"]));
    await settle();

    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch js library metas error: ");
    expect(Object.keys(jsLibrarySelector(store.getState()))).toEqual(["known"]);
  });
});

describe("fetching the recommended libraries", () => {
  const recommended = { ...meta("moment"), downloadUrl: "https://cdn.example/moment.js" };

  test("stores the list", async () => {
    stubApi({ get: { [RECOMMENDS_URL]: ok([recommended]) } });
    const { store } = createTestStore({ sagas: [jsLibrarySagas] });

    store.dispatch(fetchJSLibraryRecommendsAction());
    await settle();

    expect(recommendJSLibrarySelector(store.getState())).toEqual([recommended]);
  });

  test("a refusal shows the message, logs it and stores nothing", async () => {
    stubApi({ get: { [RECOMMENDS_URL]: refused } });
    const { store } = createTestStore({ sagas: [jsLibrarySagas] });

    store.dispatch(fetchJSLibraryRecommendsAction());
    await settle();

    expect(recommendJSLibrarySelector(store.getState())).toEqual([]);
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.error.mock.calls[0][0]).toBe("fetch js library recommends error: ");
  });
});
