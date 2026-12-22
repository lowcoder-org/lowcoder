import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { fetchDataSourceTypes } from "redux/reduxActions/datasourceActions";
import { getDataSourceTypes, getDataSourceTypesMap, getIsDataSourceTypesFetched } from "redux/selectors/datasourceSelectors";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { settle, spyOnLog } from "redux/reduxTestHarness.test.helpers";
import { pluginSagas } from "./pluginSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const ORG_ID = "org-1";
const URL = `/organizations/${ORG_ID}/datasourceTypes`;
const REFUSAL = "types refused";
const SERVER_REFUSES = 500;
const types = [{ id: "mysql", name: "MySQL" }, { id: "", name: "unnamed" }];

let log: ReturnType<typeof spyOnLog>;
beforeEach(() => {
  log = spyOnLog(["error"]);
});

test("the types of the organization are stored, onSuccess receives them, and the types map skips an entry without an id", async () => {
  const api = stubApi({ get: { [URL]: { success: true, data: types } } });
  const { store } = createTestStore({ sagas: [pluginSagas] });
  const onSuccess = jest.fn();

  store.dispatch(fetchDataSourceTypes({ organizationId: ORG_ID, onSuccess }));
  await settle();

  expect(api.calls()).toHaveLength(1);
  expect(getDataSourceTypes(store.getState())).toEqual(types);
  expect(getIsDataSourceTypesFetched(store.getState())).toBe(true);
  expect(onSuccess).toHaveBeenCalledWith(types);
  expect(Object.keys(getDataSourceTypesMap(store.getState()) ?? {})).toEqual(["mysql"]);
});

test("a fetch without onSuccess still stores the types", async () => {
  stubApi({ get: { [URL]: { success: true, data: types } } });
  const { store } = createTestStore({ sagas: [pluginSagas] });

  store.dispatch(fetchDataSourceTypes({ organizationId: ORG_ID }));
  await settle();

  expect(getIsDataSourceTypesFetched(store.getState())).toBe(true);
});

test("a failure shows the message, logs it, never calls onSuccess and leaves the types unfetched", async () => {
  stubApi({ get: { [URL]: failure(axiosError(SERVER_REFUSES, { success: false, message: REFUSAL })) } });
  const { store } = createTestStore({ sagas: [pluginSagas] });
  const onSuccess = jest.fn();

  store.dispatch(fetchDataSourceTypes({ organizationId: ORG_ID, onSuccess }));
  await settle();

  expect(onSuccess).not.toHaveBeenCalled();
  expect(getIsDataSourceTypesFetched(store.getState())).toBe(false);
  expect(messageInstance.error).toHaveBeenCalledWith(REFUSAL);
  expect(log.error.mock.calls[0][0]).toBe("fetch data source type error: ");
});
