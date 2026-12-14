import { runSaga } from "redux-saga";
import log from "loglevel";
import ConfigApi from "api/configApi";
import { ReduxActionErrorTypes, ReduxActionTypes } from "constants/reduxActionConstants";
import { AUTH_LOGIN_URL } from "constants/routesURL";
import { fetchConfigAction } from "redux/reduxActions/configActions";
import history from "util/history";
import { LAST_WORKSPACE_STORAGE_KEY } from "util/localStorageUtil";
import { fetchConfigSaga } from "./configSagas";

/** A remembered workspace the server does not know any more leads to the general sign-in page (#1189). */

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { error: jest.fn(), destroy: jest.fn() },
}));

const REMEMBERED = "orgGone";
const OTHER_WORKSPACE = "orgB";
/** `BizError.UNABLE_TO_FIND_VALID_ORG`, as the server sends it. */
const UNABLE_TO_FIND_VALID_ORG = 5105;
const OTHER_ERROR_CODE = 500;
const STATUS_OK = 200;
const STATUS_ERROR = 500;
const STATUS_BAD_GATEWAY = 502;

const unknownWorkspace = {
  status: STATUS_ERROR,
  data: { success: false, code: UNABLE_TO_FIND_VALID_ORG, message: "UNABLE_TO_FIND_VALID_ORG" },
};

let replaced: unknown[];

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(LAST_WORKSPACE_STORAGE_KEY, REMEMBERED);
  replaced = [];
  jest.spyOn(history, "replace").mockImplementation((path: unknown) => {
    replaced.push(path);
  });
  jest.spyOn(log, "error").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

async function fetchConfig(orgId: string | undefined, answer: () => Promise<any>) {
  const fetch = jest.spyOn(ConfigApi, "fetchConfig").mockImplementation(answer);
  const dispatched: any[] = [];
  await runSaga(
    { dispatch: (action: any) => dispatched.push(action), getState: () => ({}) },
    fetchConfigSaga,
    fetchConfigAction(orgId) as any
  ).toPromise();
  const outcome = {
    asked: fetch.mock.calls[0]?.[0] ?? null,
    answer: await answer().catch((error: Error) => `rejected: ${error.message}`),
    remembered: localStorage.getItem(LAST_WORKSPACE_STORAGE_KEY),
    replaced,
    dispatched: dispatched.map((action) => action.type),
  };
  console.log("[lastWorkspace] config of", JSON.stringify(orgId), "outcome", JSON.stringify(outcome));
  return outcome;
}

test("the unknown remembered workspace is forgotten and leads to the general sign-in page", async () => {
  const outcome = await fetchConfig(REMEMBERED, () => Promise.resolve(unknownWorkspace));

  expect(outcome.dispatched).toEqual([ReduxActionErrorTypes.FETCH_SYS_CONFIG_ERROR]);
  expect(outcome.remembered).toBeNull();
  expect(outcome.replaced).toEqual([AUTH_LOGIN_URL]);
});

test.each([
  ["an unknown workspace that is not the remembered one", OTHER_WORKSPACE, () => Promise.resolve(unknownWorkspace)],
  ["an unknown-workspace answer for the configuration of no workspace", undefined, () => Promise.resolve(unknownWorkspace)],
  ["a network error", REMEMBERED, () => Promise.reject(new Error("Network Error"))],
  [
    "another error code",
    REMEMBERED,
    () => Promise.resolve({ status: STATUS_ERROR, data: { success: false, code: OTHER_ERROR_CODE, message: "internal" } }),
  ],
  ["an answer without data", REMEMBERED, () => Promise.resolve({ status: STATUS_BAD_GATEWAY })],
])("%s keeps the remembered workspace and the page", async (_description, orgId, answer) => {
  const outcome = await fetchConfig(orgId, answer);

  expect(outcome.dispatched).toEqual([ReduxActionErrorTypes.FETCH_SYS_CONFIG_ERROR]);
  expect(outcome.remembered).toBe(REMEMBERED);
  expect(outcome.replaced).toEqual([]);
});

test("a configuration that loads keeps the remembered workspace and the page", async () => {
  const outcome = await fetchConfig(REMEMBERED, () =>
    Promise.resolve({ status: STATUS_OK, data: { success: true, data: { authConfigs: [] } } })
  );

  expect(outcome.dispatched).toEqual([ReduxActionTypes.FETCH_SYS_CONFIG_SUCCESS]);
  expect(outcome.remembered).toBe(REMEMBERED);
  expect(outcome.replaced).toEqual([]);
});
