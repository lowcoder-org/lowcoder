import { act } from "@testing-library/react";
import ApplicationApi from "api/applicationApi";
import { RootComp } from "comps/comps/rootComp";
import { loadComps } from "comps/index-test";
import log from "loglevel";
import { executeQueryAction } from "lowcoder-core";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import {
  MODULE_LOADED_EVENT_NAME,
  MODULE_LOADED_HANDLER_FAILED_MESSAGE,
  shouldFireLoadedEvent,
} from "./moduleComp";
import {
  MODULE_APP_ID,
  MODULE_LOAD_TIMEOUT_MS,
  READ_OUTPUT_SCRIPT,
  moduleDsl,
  openHost,
  pageLoadQuery,
  sleep,
  waitUntil,
} from "./moduleReadinessFixtures";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  __esModule: true,
  default: "mockedDefaultExport",
  messageInstance: { info: jest.fn(), error: jest.fn(), success: jest.fn(), warning: jest.fn() },
}));

/** Long enough for a second firing or a queued handler to show up; the handlers of a test run within a few ms. */
const SETTLE_MS = 200;
const ERROR_SHOWN_TIMEOUT_MS = 3000;
const SERVER_ERROR_STATUS = 500;
const NO_ACCESS_MESSAGE = "no access";
const PRELOAD_FAILURE_MESSAGE = "preload failed";
const HANDLER_FAILURE_MESSAGE = "boom";
const LOADED_TEXT = "loaded";
const OTHER_MODULE_APP_ID = "456";
const USER_EVENT_NAME = "event1";
/** The default value of the module's input, which its output reads. */
const DEFAULT_OUTPUT = "hello";
const METHOD_OUTPUT = "hello method1";
const READ_QUERY_NAME = "readOut";
const OUTPUT_MESSAGE_PREFIX = "out=";

const loadedHandler = (handler: object) => ({ name: MODULE_LOADED_EVENT_NAME, handler });
const messageHandler = loadedHandler({ compType: "message", comp: { text: LOADED_TEXT } });
/** Shows the value the module's output has when the handler runs. */
const outputHandler = loadedHandler({ compType: "message", comp: { text: `${OUTPUT_MESSAGE_PREFIX}{{module1.out}}` } });
const methodHandler = loadedHandler({ compType: "executeComp", comp: { name: "module1", methodName: "method1" } });
const failingHandler = loadedHandler({
  compType: "runScript",
  comp: { script: `throw new Error("${HANDLER_FAILURE_MESSAGE}")` },
});

/** The fixture's module with one event of its own. */
const moduleDslWithEvent = {
  ...moduleDsl,
  ui: { ...moduleDsl.ui, comp: { ...moduleDsl.ui.comp, events: { list: [{ name: USER_EVENT_NAME }] } } },
};

/** A host query that reads the module's output when it is run. */
const manualReadQuery = { ...pageLoadQuery(READ_QUERY_NAME, READ_OUTPUT_SCRIPT), triggerType: "manual" };

type Host = Awaited<ReturnType<typeof openHost>>;

const firedCount = () => (messageInstance.info as jest.Mock).mock.calls.length;
const outputOf = (host: Host): unknown => host.moduleComp().exposingValues?.out;
const printInput = (input: unknown) => console.log(`[moduleLoadedEvent] input: ${JSON.stringify(input)}`);

/** Prints the state of the instance, so a failure shows it. */
const printState = (host: Host, step: string) =>
  console.log(
    `[moduleLoadedEvent] ${step}: fired=${firedCount()} isReady=${host.moduleComp().isReady} ` +
      `loadedAppId=${host.moduleComp().loadedAppId} out=${outputOf(host)}`
  );

const settle = () => act(() => sleep(SETTLE_MS));

/** Runs the manual host query and returns the data it read. */
async function readOutputByQuery(host: Host): Promise<unknown> {
  host.queryNamed(READ_QUERY_NAME).dispatch(executeQueryAction({}));
  // the data is null until the query has answered
  await waitUntil(() => host.stateOf(READ_QUERY_NAME).data !== null, MODULE_LOAD_TIMEOUT_MS);
  return host.stateOf(READ_QUERY_NAME).data;
}

beforeAll(async () => {
  await loadComps();
});

beforeEach(() => {
  (messageInstance.info as jest.Mock).mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("the module loaded event of a module instance", () => {
  test("fires once when the module becomes ready", async () => {
    printInput({ events: [messageHandler] });
    const host = await openHost([], { moduleEvents: [messageHandler] });
    printState(host, "before the module loads");
    expect(firedCount()).toBe(0);

    await host.loadModule();
    await waitUntil(() => firedCount() > 0, MODULE_LOAD_TIMEOUT_MS);
    printState(host, "the module has loaded");
    expect(firedCount()).toBe(1);

    await settle();
    printState(host, `after a further ${SETTLE_MS} ms`);
    expect(firedCount()).toBe(1);
  });

  test("runs a handler that reads the value of the module's output", async () => {
    printInput({ events: [outputHandler] });
    const host = await openHost([], { moduleEvents: [outputHandler] });

    await host.loadModule();
    await waitUntil(() => firedCount() > 0, MODULE_LOAD_TIMEOUT_MS);
    const texts = (messageInstance.info as jest.Mock).mock.calls.map((call) => call[0]);
    printState(host, `the handler showed ${JSON.stringify(texts)}`);
    expect(texts).toEqual([`${OUTPUT_MESSAGE_PREFIX}${DEFAULT_OUTPUT}`]);
  });

  test("runs a handler that can call a method of the module", async () => {
    printInput({ events: [methodHandler], query: manualReadQuery.comp });
    const host = await openHost([manualReadQuery], { moduleEvents: [methodHandler] });

    await host.loadModule();
    await waitUntil(() => outputOf(host) === METHOD_OUTPUT, MODULE_LOAD_TIMEOUT_MS);
    const read = await readOutputByQuery(host);
    printState(host, `with the handler, ${READ_QUERY_NAME}=${read}`);
    expect(read).toBe(METHOD_OUTPUT);
  });

  test("leaves the module's output alone when the instance has no handler (control)", async () => {
    printInput({ events: [], query: manualReadQuery.comp });
    const host = await openHost([manualReadQuery]);

    await host.loadModule();
    await settle();
    const read = await readOutputByQuery(host);
    printState(host, `without a handler, ${READ_QUERY_NAME}=${read}`);
    expect(read).toBe(DEFAULT_OUTPUT);
  });

  test("fires again after the instance is pointed at another module app", async () => {
    const moduleDefinitions = { [MODULE_APP_ID]: moduleDsl, [OTHER_MODULE_APP_ID]: moduleDsl };
    printInput({ events: [messageHandler], apps: Object.keys(moduleDefinitions) });
    const host = await openHost([], { moduleDefinitions, moduleEvents: [messageHandler] });
    await host.loadModule();
    await settle();
    printState(host, "the first module has loaded");
    expect(firedCount()).toBe(1);

    host.moduleComp().children.appId.dispatchChangeValueAction(OTHER_MODULE_APP_ID);
    host.startModule();
    const ready = await waitUntil(() => host.moduleComp().isReady, MODULE_LOAD_TIMEOUT_MS);
    await settle();
    printState(host, `the other module has loaded, ready=${ready}`);
    expect(ready).toBe(true);
    expect(host.moduleComp().loadedAppId).toBe(OTHER_MODULE_APP_ID);
    expect(firedCount()).toBe(2);
  });

  test("does not fire when the definition cannot be loaded", async () => {
    const response = { status: SERVER_ERROR_STATUS, data: { message: NO_ACCESS_MESSAGE } };
    printInput({ events: [messageHandler], definitionResponse: response });
    jest.spyOn(ApplicationApi, "getApplicationDetail").mockResolvedValue(response as any);
    const host = await openHost([], { moduleDefinitions: {}, moduleEvents: [messageHandler] });

    host.startModule();
    const failed = await waitUntil(() => host.moduleComp().children.error.getView() !== "", ERROR_SHOWN_TIMEOUT_MS);
    await settle();
    printState(host, `the definition failed, error=${host.moduleComp().children.error.getView()}`);
    expect(failed).toBe(true);
    expect(firedCount()).toBe(0);
  });

  test("does not fire when the preload fails", async () => {
    printInput({ events: [messageHandler], preload: `rejects with ${PRELOAD_FAILURE_MESSAGE}` });
    const preloads: Promise<unknown>[] = [];
    jest.spyOn(RootComp.prototype, "preload").mockImplementation(() => {
      const failing = Promise.reject(new Error(PRELOAD_FAILURE_MESSAGE));
      preloads.push(failing.catch(() => undefined));
      return failing;
    });
    const logError = jest.spyOn(log, "error").mockImplementation(() => undefined);
    const host = await openHost([], { moduleEvents: [messageHandler] });

    host.startModule();
    await act(async () => {
      await preloads[0];
    });
    await settle();
    printState(host, `the preload failed, preloads=${preloads.length} log.error calls=${logError.mock.calls.length}`);
    expect(preloads).toHaveLength(1);
    expect(host.moduleComp().isReady).toBe(false);
    expect(firedCount()).toBe(0);
  });

  test("logs a failing handler instead of throwing", async () => {
    printInput({ events: [failingHandler] });
    const logError = jest.spyOn(log, "error").mockImplementation(() => undefined);
    // the event handler list also reports the failure on the console
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const host = await openHost([], { moduleEvents: [failingHandler] });
    const handlerFailures = () => logError.mock.calls.filter((call) => call[0] === MODULE_LOADED_HANDLER_FAILED_MESSAGE);

    await host.loadModule();
    await waitUntil(() => handlerFailures().length > 0, MODULE_LOAD_TIMEOUT_MS);
    await settle();
    printState(host, `the handler failed, logged=${handlerFailures().map((call) => call.map(String).join(" | "))}`);
    expect(host.moduleComp().isReady).toBe(true);
    expect(handlerFailures()).toHaveLength(1);
    expect(handlerFailures()[0][1]).toBe(MODULE_APP_ID);
    expect(String(handlerFailures()[0][2])).toContain(HANDLER_FAILURE_MESSAGE);
  });

  test("is listed after the module's own events", async () => {
    printInput({ moduleEvents: [USER_EVENT_NAME] });
    const host = await openHost([], { moduleDefinitions: { [MODULE_APP_ID]: moduleDslWithEvent } });
    const eventNames = () => host.moduleComp().getEventItems().map((item: { value: string }) => item.value);

    const before = eventNames();
    console.log(`[moduleLoadedEvent] event items before the module loads: ${JSON.stringify(before)}`);
    expect(before).toEqual([MODULE_LOADED_EVENT_NAME]);

    await host.loadModule();
    const after = eventNames();
    console.log(`[moduleLoadedEvent] event items of the loaded module: ${JSON.stringify(after)}`);
    expect(after).toEqual([USER_EVENT_NAME, MODULE_LOADED_EVENT_NAME]);
  });
});

describe("shouldFireLoadedEvent", () => {
  const ready = { isReady: true, loadedAppId: MODULE_APP_ID, loadedEventFired: false };

  test.each([
    ["a ready module of the same app whose event has not fired", ready, MODULE_APP_ID, true],
    ["the definition of another app", ready, OTHER_MODULE_APP_ID, false],
    ["a definition whose event has fired", { ...ready, loadedEventFired: true }, MODULE_APP_ID, false],
    ["a module that is not ready", { ...ready, isReady: false }, MODULE_APP_ID, false],
  ])("%s", (_case, state, appId, expected) => {
    const result = shouldFireLoadedEvent(state, appId);
    console.log(`[moduleLoadedEvent] input: state=${JSON.stringify(state)} appId=${appId} result=${result}`);
    expect(result).toBe(expected);
  });
});
