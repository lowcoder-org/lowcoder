import log from "loglevel";
import { AnyAction } from "redux";
import { runSaga, Saga } from "redux-saga";
import { ApplicationMeta, FolderMeta } from "constants/applicationConstants";
import { ReduxAction } from "constants/reduxActionConstants";
import { appReducer, AppState } from "redux/reducers";
import { initialAppState, PreloadedState } from "test/pageHarness.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

// Helpers shared by the redux suites of plans/client-coverage-p5-redux-plan.md. Only boundaries are replaced (logging,
// the browser location); the sagas, the reducers and the selectors under test are always the real ones.

/** Waits until every promise chain that is already pending, and the sagas that wait on it, have finished. */
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Resolves when `condition` holds, checked after every macrotask; rejects after `timeoutMs`. The condition is the
 * completion signal of the test (a state change, a callback that was called, a dispatched action), not a guess of time.
 * Not for fake timers: with them, advance the clock and await the signal instead.
 */
export async function until(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`until: the condition did not hold within ${timeoutMs} ms`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

/** Puts both web storages back to what they hold now, after the current test (the shared teardown runs it). */
export function restoreWebStorages() {
  const copy = (storage: Storage) => Object.keys(storage).map((key) => [key, storage.getItem(key) as string] as const);
  const stores = [localStorage, sessionStorage].map((storage) => ({ storage, entries: copy(storage) }));
  registerRestorer(() =>
    stores.forEach(({ storage, entries }) => {
      storage.clear();
      entries.forEach(([key, value]) => storage.setItem(key, value));
    })
  );
}

export type SagaRun = {
  /** Every action the saga put, in order. */
  dispatched: AnyAction[];
  /** The state after the real reducers have taken every dispatched action. */
  state: AppState;
};

/**
 * Runs one worker saga with `action` against the real root reducer: each action it puts is recorded and reduced, and
 * `select` effects read the reduced state. Resolves when the saga ends.
 */
export async function runWorker(
  saga: Saga<any[]>,
  action?: AnyAction,
  preloaded: PreloadedState = {}
): Promise<SagaRun> {
  let state = initialAppState(preloaded);
  const dispatched: AnyAction[] = [];
  await runSaga(
    {
      dispatch: (put: AnyAction) => {
        dispatched.push(put);
        state = appReducer(state, put as ReduxAction<any>) as AppState;
      },
      getState: () => state,
    },
    saga,
    ...(action ? [action] : [])
  ).toPromise();
  return { dispatched, state };
}

/** The state the real reducers hold after `actions`, from the initial state or from `from`. */
export function reduceAll(actions: AnyAction[], from?: AppState): AppState {
  return actions.reduce((state, action) => appReducer(state, action as ReduxAction<any>) as AppState, from ?? initialAppState());
}

/** Replaces the loglevel methods that the sagas write to, and gives the spies back; the shared teardown restores them. */
export function spyOnLog(methods: Array<"error" | "debug" | "warn" | "info"> = ["error", "debug"]) {
  const spies = methods.map((method) => jest.spyOn(log, method).mockImplementation(() => undefined));
  registerRestorer(() => spies.forEach((spy) => spy.mockRestore()));
  return Object.fromEntries(methods.map((method, index) => [method, spies[index]])) as Record<
    (typeof methods)[number],
    jest.SpyInstance
  >;
}

/**
 * Replaces `window.location` by a recording object (jsdom cannot navigate); the shared teardown puts the original
 * descriptor back. `replaced` lists every `replace(url)` call, `href` is the assignment target of `location.href = ...`.
 */
export function stubLocation(href = "http://localhost/apps") {
  const original = Object.getOwnPropertyDescriptor(window, "location");
  const replaced: string[] = [];
  const assigned: string[] = [];
  const reloaded: number[] = [];
  const stub = {
    get href() {
      return href;
    },
    set href(value: string) {
      assigned.push(String(value));
    },
    origin: "http://localhost",
    host: "localhost",
    protocol: "http:",
    pathname: "/apps",
    search: "",
    replace: (url: string) => replaced.push(String(url)),
    reload: () => reloaded.push(1),
  };
  delete (window as any).location;
  (window as any).location = stub;
  restoreProperty(window, "location", original);
  return { replaced, assigned, reloaded };
}

// ---- fixtures ------------------------------------------------------------------------------------------------------

const FIXTURE_ORG_ID = "org-1";
const FIXTURE_TIME = 1;

/** An application of the home list; `overrides` wins. */
export function appMeta(applicationId: string, overrides: Partial<ApplicationMeta> = {}): ApplicationMeta {
  return {
    name: `name-${applicationId}`,
    applicationType: 1,
    applicationId,
    createBy: "creator",
    createAt: FIXTURE_TIME,
    orgId: FIXTURE_ORG_ID,
    role: "owner",
    extra: {},
    lastModifyTime: FIXTURE_TIME,
    lastViewTime: FIXTURE_TIME,
    folderId: "",
    folder: false,
    applicationStatus: "NORMAL",
    editingUserId: null,
    lastEditedAt: FIXTURE_TIME,
    ...overrides,
  } as ApplicationMeta;
}

/** A folder of the home list; `overrides` wins. */
export function folderMeta(folderId: string, overrides: Partial<FolderMeta> = {}): FolderMeta {
  return {
    folderId,
    orgId: FIXTURE_ORG_ID,
    name: `folder-${folderId}`,
    createBy: "creator",
    createAt: FIXTURE_TIME,
    manageable: true,
    lastViewTime: FIXTURE_TIME,
    folder: true,
    ...overrides,
  };
}
