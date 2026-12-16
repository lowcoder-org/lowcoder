import alasql from "alasql";
// Phase-local helpers for the chat tests (client-coverage P14). Shared boundaries come from test/*.test.helpers.
import type { ChatMessage, ChatStorage, ChatThread } from "comps/comps/chatComp/types/chatTypes";
import { SubscriptionProductsEnum } from "constants/subscriptionConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { getPromiseParams } from "util/promiseUtils";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import { createChatStorage } from "comps/comps/chatComp/utils/storageFactory";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";

type ConsoleMethod = "log" | "error" | "warn";

/** Silences a console method for the current test and returns the spy; put back by the shared teardown. */
export function silenceConsole(method: ConsoleMethod) {
  const spy = jest.spyOn(console, method).mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

export const FIXED_DATE_MS = 1_700_000_000_000;

export function textMessage(
  id: string,
  role: "user" | "assistant",
  text: string,
  createdAtMs: number = FIXED_DATE_MS
): ChatMessage {
  return { id, role, content: [{ type: "text", text }], createdAt: new Date(createdAtMs) };
}

export function thread(threadId: string, title: string, updatedAt: number, status: "regular" | "archived" = "regular"): ChatThread {
  return { threadId, status, title, createdAt: updatedAt - 1, updatedAt };
}

export type FakeStorage = ChatStorage & {
  threads: Map<string, ChatThread>;
  messages: Map<string, ChatMessage[]>;
};

/**
 * An in-memory ChatStorage. It is the injected boundary of ChatProvider (the real one is alasql over localStorage and
 * is tested on its own in storageFactory.test.ts); `failOn` makes the named methods reject.
 */
export function createFakeStorage(failOn: Array<keyof ChatStorage> = []): FakeStorage {
  const threads = new Map<string, ChatThread>();
  const messages = new Map<string, ChatMessage[]>();
  const guard = async (name: keyof ChatStorage) => {
    if (failOn.includes(name)) throw new Error(`storage ${String(name)} failed`);
  };
  return {
    threads,
    messages,
    initialize: async () => guard("initialize"),
    saveThread: async (t) => {
      await guard("saveThread");
      threads.set(t.threadId, t);
    },
    getThread: async (id) => {
      await guard("getThread");
      return threads.get(id) ?? null;
    },
    getAllThreads: async () => {
      await guard("getAllThreads");
      return [...threads.values()];
    },
    deleteThread: async (id) => {
      await guard("deleteThread");
      threads.delete(id);
      messages.delete(id);
    },
    saveMessage: async (m, id) => {
      await guard("saveMessage");
      messages.set(id, [...(messages.get(id) ?? []), m]);
    },
    saveMessages: async (list, id) => {
      await guard("saveMessages");
      messages.set(id, list);
    },
    getMessages: async (id) => {
      await guard("getMessages");
      return messages.get(id) ?? [];
    },
    deleteMessages: async (id) => {
      await guard("deleteMessages");
      messages.delete(id);
    },
    clearAllData: async () => guard("clearAllData"),
    resetDatabase: async () => guard("resetDatabase"),
    cleanup: async () => guard("cleanup"),
  };
}

export const AI_DEPLOYMENT_ID = "deploy-chat";
export const AI_ORG_ID = "org-chat";

/**
 * A real store (real reducers, registered in StoreRegistry) in which the current user may use the AI robot, so that
 * `assertAiRobotAccess` passes. `revokeAccess()` replaces the subscriptions with none: access is gone from then on.
 */
export function registerAiRobotStore() {
  const preloadedState = {
    ui: {
      users: { user: { isAnonymous: false, currentOrgId: AI_ORG_ID, orgDev: false, orgRoleMap: new Map([[AI_ORG_ID, "admin"]]) } },
      config: { deploymentId: AI_DEPLOYMENT_ID },
    },
  } as unknown as PreloadedState;
  const { store } = createTestStore({ preloadedState, register: true });
  const setSubscriptions = (subscriptions: unknown[]) =>
    store.dispatch({ type: ReduxActionTypes.FETCH_SUBSCRIPTIONS_SUCCESS, payload: subscriptions });
  setSubscriptions([
    { product: SubscriptionProductsEnum.AIROBOT, status: "active", hostId: AI_DEPLOYMENT_ID, orgId: AI_ORG_ID },
  ]);
  return { store, revokeAccess: () => setSubscriptions([]) };
}

/**
 * A comp-tree `dispatch` for the query handlers: it answers the promise of every dispatched action with `answer` and
 * records the actions. `answer` returning a rejected promise or throwing rejects the handler's promise.
 */
export function createQueryDispatch(answer: (action: any) => unknown | Promise<unknown>) {
  const actions: any[] = [];
  const dispatch = (action: any) => {
    actions.push(action);
    const params = getPromiseParams(action);
    Promise.resolve()
      .then(() => answer(action))
      .then((value) => params?.resolve(value), (error) => params?.reject(error));
  };
  return { dispatch, actions };
}

/** jsdom has no `Element.scrollTo`, which the assistant-ui viewport calls on content resize; a recorder stands in for it. */
export function stubElementScrollTo() {
  const scrollTo = jest.fn();
  const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTo");
  Object.defineProperty(Element.prototype, "scrollTo", { configurable: true, writable: true, value: scrollTo });
  restoreProperty(Element.prototype, "scrollTo", original);
  return scrollTo;
}

/** A promise that the test settles by hand, to hold an asynchronous boundary open. */
export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * The shared jest config maps `react-markdown` to a pass-through mock (client/config/test/mocks/react-markdown.js). Tests
 * that look at rendered markdown restore the real renderer with
 * `jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown())`.
 */
export const realReactMarkdown = () => jest.requireActual("../../../../../node_modules/react-markdown");

const ALASQL_CATALOG_KEY = "alasql";

/** The name `createChatStorage(tableName)` gives its alasql database. */
export const chatDatabaseName = (tableName: string) => `ChatDB_${tableName}`;

/**
 * Drops the alasql localStorage database of a real chat storage after the test (the tests build storages by table name)
 * and detaches it: `DROP LOCALSTORAGE DATABASE` leaves the database object in alasql's module-wide `databases` registry.
 */
export async function dropChatDatabase(tableName: string) {
  await createChatStorage(tableName).cleanup();
  delete (alasql.databases as Record<string, unknown>)[chatDatabaseName(tableName)];
  // alasql keeps its catalog of localStorage databases under the key "alasql"; an empty catalog is removed as well
  const catalog = localStorage.getItem(ALASQL_CATALOG_KEY);
  if (catalog !== null && Object.keys(JSON.parse(catalog).databases ?? {}).length === 0) {
    localStorage.removeItem(ALASQL_CATALOG_KEY);
  }
}

export function registerRestorerForStorage(tableName: string) {
  registerRestorer(() => {
    void dropChatDatabase(tableName);
  });
}

/**
 * The app-root test set (`comps/index-test`) does not include the chat comps. This registers the production manifests of
 * the given component types for the current test, from the full registry (`comps/index`), and removes them afterwards.
 */
export function registerProductionComps(...compTypes: string[]) {
  // loaded here so that suites that only use the other helpers do not import the whole component registry
  const { uiCompMap } = require("comps/index");
  const { registerComp, uiCompRegistry } = require("comps/uiCompRegistry");
  for (const compType of compTypes) {
    const had = Object.prototype.hasOwnProperty.call(uiCompRegistry, compType);
    const before = uiCompRegistry[compType];
    registerComp(compType, uiCompMap[compType]);
    registerRestorer(() => {
      if (had) uiCompRegistry[compType] = before;
      else delete uiCompRegistry[compType];
    });
  }
}
