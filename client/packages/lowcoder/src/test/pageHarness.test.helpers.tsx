import { render, RenderResult } from "@testing-library/react";
import _ from "lodash";
import { ReactElement } from "react";
import { Provider, useSelector } from "react-redux";
import { MemoryRouter, Route } from "react-router-dom";
import { AnyAction, applyMiddleware, createStore, Reducer, Store } from "redux";
import createSagaMiddleware, { Saga, Task } from "redux-saga";
import { appReducer, AppState } from "redux/reducers";
import StoreRegistry from "redux/store/storeRegistry";
import { onEveryTeardown, registerRestorer } from "test/teardown.test.helpers";

// Page-level rendering with the REAL reducers (P0c §3, §3.3 items 10, 11, 15). Not the production store module
// (`redux/store/store.ts`): importing that starts every real saga (`:16`) and registers itself for non-React callers.
// Sagas are opt-in. The unit under test, the reducers and the selectors are always the real ones.

export const RESET_TEST_STORE = "@@test/RESET_STORE";
export const DEFAULT_ROUTE = "/";

type DeepPartial<T> = T extends (infer U)[] ? U[] : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

/** A slice of the real state: any subset of `AppState`, checked down the tree. */
export type PreloadedState = DeepPartial<AppState>;

/** What the real reducers hold before any action, overlaid with `preloaded` (deep merge, `preloaded` wins). */
export function initialAppState(preloaded: PreloadedState = {}): AppState {
  const initial = (appReducer as Reducer<AppState, AnyAction>)(undefined, { type: "@@test/INIT" });
  return _.merge({}, initial, preloaded);
}

type TestStoreOptions = {
  preloadedState?: PreloadedState;
  /** Sagas to run against this store (opt-in): a page that only dispatches and leaves the work to a saga needs them. */
  sagas?: Saga[];
  /** Make this the store `StoreRegistry.getStore()` returns, for code that dispatches outside React (`api/apiUtils.ts`). */
  register?: boolean;
  /**
   * Undo what this call did (cancel the sagas, give the registry its previous store back) after the current test, which
   * is the default. Only a store that lives for the whole file, such as the singleton of `createSingletonStoreModule`,
   * is made with `perTest: false`.
   */
  perTest?: boolean;
};

/**
 * A store built from the real `appReducer`, without devtools and without the production saga middleware.
 * Dispatching `RESET_TEST_STORE` puts the state back to its initial one. `createTestStore()` is the entry for
 * `renderHook` tests and for the factory of a `jest.mock` of `redux/store/store` (see `createSingletonStoreModule`).
 */
export function createTestStore(options: TestStoreOptions = {}) {
  const initial = initialAppState(options.preloadedState);
  const reducer: Reducer<AppState, AnyAction> = (state, action) =>
    action.type === RESET_TEST_STORE ? initial : (appReducer as Reducer<AppState, AnyAction>)(state, action);
  const sagaMiddleware = createSagaMiddleware();
  // the state type is large enough for the enhancer typing of createStore to give up (TS2589), so the reducer is widened here
  const store = createStore(reducer as Reducer<any, AnyAction>, initial, applyMiddleware(sagaMiddleware)) as unknown as Store<AppState>;
  const previousStore = StoreRegistry.getStore();
  // registered first, so that a saga that reads the registry before its first yield already sees this store
  if (options.register) {
    StoreRegistry.registerStore(store);
  }
  const tasks: Task[] = (options.sagas ?? []).map((saga) => sagaMiddleware.run(saga));
  if (options.perTest !== false) {
    registerRestorer(() => {
      tasks.forEach((task) => task.cancel());
      if (options.register) {
        StoreRegistry.registerStore(previousStore);
      }
    });
  }
  return { store, tasks };
}

/**
 * Renders `ui` inside a redux `Provider` with a fresh store, and a router at `route` (a `Route` at `path` when given, so
 * `useParams` works). Everything the test changes is undone after it: running sagas are cancelled and the store registry
 * gets its previous store back.
 */
export function renderPage(
  ui: ReactElement,
  options: {
    preloadedState?: PreloadedState;
    route?: string;
    path?: string;
    sagas?: Saga[];
    /**
     * Use this store instead of a new one: the singleton `reduxStore` of a suite that mocks `redux/store/store` with
     * `createSingletonStoreModule`, so that the Provider, the singleton and the registry stay one store.
     */
    store?: Store<AppState>;
  } = {}
): RenderResult & { store: Store<AppState>; tasks: Task[] } {
  if (options.store && (options.sagas || options.preloadedState)) {
    throw new Error("renderPage: `sagas` and `preloadedState` build a new store; they cannot be combined with `store`");
  }
  let created: { store: Store<AppState>; tasks: Task[] };
  if (options.store) {
    // the supplied store is the registry store for the render, and the previous one comes back at teardown
    const previousStore = StoreRegistry.getStore();
    StoreRegistry.registerStore(options.store);
    registerRestorer(() => StoreRegistry.registerStore(previousStore));
    created = { store: options.store, tasks: [] };
  } else {
    created = createTestStore({ preloadedState: options.preloadedState, sagas: options.sagas, register: true });
  }
  const { store, tasks } = created;
  const routed = options.path ? <Route path={options.path}>{ui}</Route> : ui;
  const result = render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[options.route ?? DEFAULT_ROUTE]}>{routed}</MemoryRouter>
    </Provider>
  );
  return Object.assign(result, { store, tasks });
}

// ---- the production store as a singleton -------------------------------------------------------------------------

/**
 * The body of a `jest.mock("redux/store/store", factory)` factory: the module's exports (`reduxStore` and
 * `useSelector`) backed by one test store that is also the `StoreRegistry` store, so the singleton, the registry and a
 * `Provider` given `reduxStore` are one store. The factory must be inline in the test file (babel-plugin-jest-hoist
 * hoists the `jest.mock` call itself, not a helper that makes it), and it must `require` this module inside:
 *
 *   jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());
 *
 * The store is reset to its initial state by the shared teardown after every test of the file.
 */
export function createSingletonStoreModule(preloadedState: PreloadedState = {}) {
  const { store } = createTestStore({ preloadedState, register: true, perTest: false });
  onEveryTeardown(() => store.dispatch({ type: RESET_TEST_STORE }));
  return { reduxStore: store, useSelector };
}
