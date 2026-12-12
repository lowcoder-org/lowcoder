import { Action, StoreEnhancer } from "redux";
import log from "loglevel";
import { DatasourceApi } from "api/datasourceApi";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { REDACTED_VALUE } from "constants/apiConstants";
import { createDatasource } from "redux/reduxActions/datasourceActions";
import {
  datasourceRequest,
  datasourceRequestConfig,
  outcomeOfInterceptor,
  SECRET_MARKER,
  timeoutAxiosError,
} from "api/datasourceFailureFixtures";
import { sanitizeDevToolsAction } from "./devToolsSanitizer";
import { reduxStore } from "./store";

type ActionSanitizer = <A extends Action>(action: A) => A;
type MockedDevToolsModule = {
  mockDevTools: { actionSanitizer?: ActionSanitizer; recorded: unknown[] };
};

const { mockDevTools } = jest.requireMock<MockedDevToolsModule>(
  "redux-devtools-extension/logOnlyInProduction",
);

/**
 * The mocked extension keeps what it received in a plain object (not jest.fn, which resetMocks clears) that it exports
 * itself: the store module runs its `createStore` at import time, before this file's own variables exist.
 */
jest.mock("redux-devtools-extension/logOnlyInProduction", () => {
  const mockDevTools: {
    actionSanitizer?: ActionSanitizer;
    recorded: unknown[];
  } = { recorded: [] };
  return {
    mockDevTools,
    composeWithDevTools:
      (options: { actionSanitizer: ActionSanitizer }) =>
      (...enhancers: StoreEnhancer[]) => {
        mockDevTools.actionSanitizer = options.actionSanitizer;
        // what the extension does: it sees every action through the sanitizer, before the real one moves on
        const monitor: StoreEnhancer =
          (createStore) => (reducer, preloaded) => {
            const store = createStore(reducer, preloaded);
            return {
              ...store,
              dispatch: ((action: Action) => {
                mockDevTools.recorded.push(mockDevTools.actionSanitizer?.(action));
                return store.dispatch(action as never);
              }) as typeof store.dispatch,
            };
          };
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        return require("redux").compose(...enhancers, monitor);
      },
  };
});

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: {
    open: jest.fn(),
    destroy: jest.fn(),
    error: jest.fn(),
    success: jest.fn(),
  },
  notificationInstance: {},
  modalInstance: {},
}));

const REQUEST = datasourceRequest();

test("the store supplies the sanitizer, the DevTools monitor records a redacted datasourceConfig, and the API receives the original request", async () => {
  jest.spyOn(log, "error").mockImplementation(() => undefined);
  const { value: rejection } = await outcomeOfInterceptor(timeoutAxiosError());
  const api = jest
    .spyOn(DatasourceApi, "createDatasource")
    .mockImplementation((datasource) => {
      // what Api.post puts into the Axios config
      return Promise.reject({
        ...(rejection as object),
        config: { ...datasourceRequestConfig(), data: datasource },
      });
    });
  const action = createDatasource(REQUEST, jest.fn(), jest.fn());

  await new Promise((resolve) => {
    action.onErrorCallback = resolve as () => void;
    reduxStore.dispatch(action);
  });

  const recorded = mockDevTools.recorded.find(
    (a) => (a as Action).type === ReduxActionTypes.CREATE_DATASOURCE_INIT,
  ) as { payload: { datasourceConfig: unknown } };
  console.log("[store.devTools] recorded action", JSON.stringify(recorded));
  expect(mockDevTools.actionSanitizer).toBe(sanitizeDevToolsAction);
  expect(recorded.payload.datasourceConfig).toBe(REDACTED_VALUE);
  expect(JSON.stringify(recorded)).not.toContain(SECRET_MARKER);
  expect(action.payload.datasourceConfig).toBe(REQUEST.datasourceConfig);
  expect(JSON.stringify(action.payload)).toContain(SECRET_MARKER);
  expect(api).toHaveBeenCalledTimes(1);
  expect(api.mock.calls[0][0]).toBe(REQUEST);
  expect(JSON.stringify(api.mock.calls[0][0])).toContain(SECRET_MARKER);
});
