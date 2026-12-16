import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { fetchCommonSettings, setCommonSettings } from "redux/reduxActions/commonSettingsActions";
import { getCommonSettings, getDefaultTheme, getIsCommonSettingFetched } from "redux/selectors/commonSettingSelectors";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { runWorker, settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import commonSettingsSagas, { fetchCommonSettingsSaga, setCommonSettingsSaga } from "./commonSettingsSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const ORG_ID = "org-1";
const URL = `/organizations/${ORG_ID}/common-settings`;
const REFUSAL = "settings refused";
const SERVER_REFUSES = 500;
const refused = { success: false, message: REFUSAL };
const ok = (data?: unknown) => ({ success: true, data });

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["debug"]);
});

describe("fetchCommonSettingsSaga", () => {
  test("hands the settings to onSuccess and stores them with the organization of the request", async () => {
    stubApi({ get: { [URL]: ok({ defaultTheme: "dark", themeList: [] }) } });
    const onSuccess = jest.fn();

    const { state } = await runWorker(fetchCommonSettingsSaga, fetchCommonSettings({ orgId: ORG_ID, onSuccess }));

    expect(onSuccess).toHaveBeenCalledWith({ defaultTheme: "dark", themeList: [] });
    expect(getDefaultTheme(state)).toBe("dark");
    expect(getIsCommonSettingFetched(state)).toBe(true);
  });

  test("the success action carries the organization of the request, so the settings of the home organization are refreshed", async () => {
    stubApi({ get: { [URL]: ok({ npmRegistries: "fresh" }) } });
    const homeOrg = { id: ORG_ID, name: "Home", createdBy: "me", commonSettings: { defaultTheme: "dark" } };

    const { dispatched, state } = await runWorker(fetchCommonSettingsSaga, fetchCommonSettings({ orgId: ORG_ID }), {
      ui: { application: { homeOrg } },
    } as any);

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]).toMatchObject({ type: ReduxActionTypes.FETCH_COMMON_SETTING_SUCCESS, payload: { orgId: ORG_ID, data: { npmRegistries: "fresh" } } });
    expect(state.ui.application.homeOrg?.commonSettings).toEqual({ npmRegistries: "fresh", defaultTheme: "dark" });
  });

  test("the settings of another organization than the home organization leave the home organization alone", async () => {
    stubApi({ get: { "/organizations/other-org/common-settings": ok({ npmRegistries: "fresh" }) } });
    const homeOrg = { id: ORG_ID, name: "Home", createdBy: "me", commonSettings: { defaultTheme: "dark" } };

    const { state } = await runWorker(fetchCommonSettingsSaga, fetchCommonSettings({ orgId: "other-org" }), { ui: { application: { homeOrg } } } as any);

    expect(state.ui.application.homeOrg?.commonSettings).toEqual({ defaultTheme: "dark" });
  });

  test("an answer without data gives onSuccess an empty list", async () => {
    stubApi({ get: { [URL]: { success: true } } });
    const onSuccess = jest.fn();

    await runWorker(fetchCommonSettingsSaga, fetchCommonSettings({ orgId: ORG_ID, onSuccess }));

    expect(onSuccess).toHaveBeenCalledWith([]);
  });

  test("a failure shows the message of the error and logs the loggable error at debug level", async () => {
    stubApi({ get: { [URL]: failure(axiosError(SERVER_REFUSES, refused)) } });
    const onSuccess = jest.fn();

    const { dispatched } = await runWorker(fetchCommonSettingsSaga, fetchCommonSettings({ orgId: ORG_ID, onSuccess }));

    expect(dispatched).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(log.debug.mock.calls[0][0]).toBe("fetch event type error: ");
    expect(log.debug.mock.calls[0][1]).toMatchObject({ message: REFUSAL });
  });
});

describe("setCommonSettingsSaga", () => {
  const change = { orgId: ORG_ID, data: { key: "defaultTheme", value: "light" } };

  test("puts the one changed setting, calls onSuccess and stores the setting under its key", async () => {
    const api = stubApi({ put: { [URL]: ok(true) } });
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(setCommonSettingsSaga, setCommonSettings({ ...change, onSuccess }), {
      ui: { commonSettings: { settings: { defaultHomePage: "kept" } } },
    });

    expect(api.calls()[0]).toMatchObject({ method: "put", url: URL, body: change.data });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(dispatched).toEqual([{ type: ReduxActionTypes.SET_COMMON_SETTING_SUCCESS, payload: { defaultTheme: "light" } }]);
    expect(getCommonSettings(state)).toMatchObject({ defaultTheme: "light", defaultHomePage: "kept" });
  });

  test("a change without onSuccess is still stored", async () => {
    stubApi({ put: { [URL]: ok(true) } });

    const { state } = await runWorker(setCommonSettingsSaga, setCommonSettings(change));

    expect(getDefaultTheme(state)).toBe("light");
  });

  test("in a public application the setting is kept locally and no request is sent", async () => {
    const api = stubApi({});
    const onSuccess = jest.fn();

    const { state } = await runWorker(setCommonSettingsSaga, setCommonSettings({ ...change, isPublicApp: true, onSuccess }));

    expect(api.calls()).toEqual([]);
    expect(getDefaultTheme(state)).toBe("light");
    expect(onSuccess).not.toHaveBeenCalled();
  });

  test("a refused change shows the message, keeps the settings and never calls onSuccess", async () => {
    stubApi({ put: { [URL]: refused } });
    const onSuccess = jest.fn();

    const { dispatched, state } = await runWorker(setCommonSettingsSaga, setCommonSettings({ ...change, onSuccess }), {
      ui: { commonSettings: { settings: { defaultTheme: "dark" } } },
    });

    expect(dispatched).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
    expect(getDefaultTheme(state)).toBe("dark");
  });
});

describe("the watchers of commonSettingsSagas", () => {
  test("fetch and set actions reach their sagas", async () => {
    const api = stubApi({ get: { [URL]: ok({ defaultTheme: "dark" }) }, put: { [URL]: ok(true) } });
    const { store } = createTestStore({ sagas: [commonSettingsSagas] });

    store.dispatch(fetchCommonSettings({ orgId: ORG_ID }));
    await settle();
    expect(getDefaultTheme(store.getState())).toBe("dark");

    store.dispatch(setCommonSettings({ orgId: ORG_ID, data: { key: "defaultTheme", value: "light" } }));
    await settle();

    expect(getDefaultTheme(store.getState())).toBe("light");
    expect(api.calls().map((call) => call.method)).toEqual(["get", "put"]);
  });
});
