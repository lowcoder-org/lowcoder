import { act } from "@testing-library/react";
import ApplicationApi from "api/applicationApi";
import { API_STATUS_CODES } from "constants/apiConstants";
import { RootComp } from "comps/comps/rootComp";
import { loadComps } from "comps/index-test";
import log from "loglevel";
import {
  CALL_MODULE_SCRIPT,
  MODULE_APP_ID,
  PLAIN_SCRIPT,
  moduleDsl,
  MODULE_LOAD_TIMEOUT_MS,
  READ_OUTPUT_SCRIPT,
  openHost,
  pageLoadQuery,
  sleep,
  waitUntil,
} from "./moduleReadinessFixtures";

const NO_ACCESS_MESSAGE = "no access";
const SERVER_ERROR_STATUS = 500;
const ERROR_SHOWN_TIMEOUT_MS = 3000;
const NO_APP_ID = "";
const OTHER_MODULE_APP_ID = "456";
const FIRST_APP_MARKER = "first-app-marker";
const OTHER_APP_MARKER = "other-app-marker";
const SETTLE_MS = 50;
const PRELOAD_FAILURE_MESSAGE = "preload failed";
const MODULE_PRELOAD_LOG_MESSAGE = "the module could not be loaded, module app:";

/** The module definition with an extra output whose name tells the apps apart. */
const markedModuleDsl = (marker: string) => ({
  ...moduleDsl,
  ui: {
    ...moduleDsl.ui,
    comp: {
      ...moduleDsl.ui.comp,
      io: { inputs: [], outputs: [{ description: "", value: "1", name: marker }] },
    },
  },
});

const hostQueries = () => [
  pageLoadQuery("jsCallsModule", CALL_MODULE_SCRIPT),
  pageLoadQuery("jsReadsOutput", READ_OUTPUT_SCRIPT),
  pageLoadQuery("plain", PLAIN_SCRIPT),
];

/** Prints one line per query so a failure shows the whole state. */
const readiness = (host: Awaited<ReturnType<typeof openHost>>, label: string) => {
  const ready = Object.fromEntries(
    ["jsCallsModule", "jsReadsOutput", "plain"].map((name) => [name, host.stateOf(name).isDepReady])
  );
  console.log(`[moduleReadiness] ${label}: isDepReady ${JSON.stringify(ready)}`);
  return ready;
};

beforeAll(async () => {
  await loadComps();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("queries that use a module", () => {
  test("wait until the module has loaded; a query that does not use it does not wait", async () => {
    const host = await openHost(hostQueries());

    expect(readiness(host, "before the module loads")).toEqual({
      jsCallsModule: false,
      jsReadsOutput: false,
      plain: true,
    });

    await host.loadModule();

    expect(readiness(host, "after the module has loaded")).toEqual({
      jsCallsModule: true,
      jsReadsOutput: true,
      plain: true,
    });
  });

  test("do not wait for a module whose definition cannot be loaded", async () => {
    jest.spyOn(ApplicationApi, "getApplicationDetail").mockResolvedValue({
      status: SERVER_ERROR_STATUS,
      data: { message: NO_ACCESS_MESSAGE },
    } as any);
    const host = await openHost(hostQueries(), { moduleDefinitions: {} });
    readiness(host, "before the module is asked for its definition");

    host.startModule();
    const failed = await waitUntil(() => host.moduleComp().children.error.getView() !== "", ERROR_SHOWN_TIMEOUT_MS);

    expect(failed).toBe(true);
    expect(host.moduleComp().children.error.getView()).toBe(NO_ACCESS_MESSAGE);
    expect(readiness(host, "after the definition failed to load").jsCallsModule).toBe(true);
  });

  test("do not wait for a module instance with no app chosen", async () => {
    const host = await openHost(hostQueries(), { moduleAppId: NO_APP_ID });

    expect(readiness(host, "module without an app")).toEqual({
      jsCallsModule: true,
      jsReadsOutput: true,
      plain: true,
    });
  });

  test("wait again when the module instance is pointed to another module app", async () => {
    const host = await openHost(hostQueries(), {
      moduleDefinitions: { [MODULE_APP_ID]: moduleDsl, [OTHER_MODULE_APP_ID]: moduleDsl },
    });
    await host.loadModule();
    expect(readiness(host, "first module loaded").jsCallsModule).toBe(true);

    host.moduleComp().children.appId.dispatchChangeValueAction(OTHER_MODULE_APP_ID);
    host.startModule();

    expect(host.moduleComp().loadedAppId).toBe(OTHER_MODULE_APP_ID);
    expect(readiness(host, "pointed to another app, not loaded yet")).toEqual({
      jsCallsModule: false,
      jsReadsOutput: false,
      plain: true,
    });

    const ready = await waitUntil(() => host.moduleComp().isReady, MODULE_LOAD_TIMEOUT_MS);

    expect(ready).toBe(true);
    expect(readiness(host, "the other module loaded")).toEqual({
      jsCallsModule: true,
      jsReadsOutput: true,
      plain: true,
    });
  });

  test("ignore a late completion of the previous module app after another app was asked for", async () => {
    let finishOtherDefinition: (response: unknown) => void = () => undefined;
    jest.spyOn(ApplicationApi, "getApplicationDetail").mockReturnValue(
      new Promise((resolve) => {
        finishOtherDefinition = resolve;
      }) as any
    );
    const preloads: Promise<unknown>[] = [];
    const preload = RootComp.prototype.preload;
    jest.spyOn(RootComp.prototype, "preload").mockImplementation(function (this: RootComp, ...args: any[]) {
      const pending = preload.apply(this, args as any);
      preloads.push(pending);
      return pending;
    });
    const host = await openHost(hostQueries(), {
      moduleDefinitions: { [MODULE_APP_ID]: markedModuleDsl(FIRST_APP_MARKER) },
    });
    const holdsMarker = (marker: string) =>
      JSON.stringify(host.moduleComp().moduleRootComp?.toJsonValue() ?? null).includes(marker);

    // the first app starts loading, and before its preload finishes the instance is pointed to the other app
    host.startModule();
    expect(preloads).toHaveLength(1);
    host.moduleComp().children.appId.dispatchChangeValueAction(OTHER_MODULE_APP_ID);
    host.startModule();
    expect(host.moduleComp().loadedAppId).toBe(OTHER_MODULE_APP_ID);

    // the first app finishes after the other one was asked for
    await act(async () => {
      await preloads[0];
      await sleep(SETTLE_MS);
    });
    console.log(
      `[moduleReadiness] first app finished late: isReady ${host.moduleComp().isReady}, ` +
        `first app installed ${holdsMarker(FIRST_APP_MARKER)}`
    );
    expect(host.moduleComp().isReady).toBe(false);
    expect(holdsMarker(FIRST_APP_MARKER)).toBe(false);
    expect(readiness(host, "late first app ignored").jsCallsModule).toBe(false);

    // the other app finishes: it is the one installed
    finishOtherDefinition({
      status: API_STATUS_CODES.SUCCESS,
      data: { data: { applicationDSL: markedModuleDsl(OTHER_APP_MARKER), moduleDSL: {} } },
    });
    const ready = await waitUntil(() => host.moduleComp().isReady, MODULE_LOAD_TIMEOUT_MS);
    console.log(
      `[moduleReadiness] other app finished: isReady ${ready}, other app installed ${holdsMarker(OTHER_APP_MARKER)}`
    );
    expect(ready).toBe(true);
    expect(holdsMarker(OTHER_APP_MARKER)).toBe(true);
    expect(holdsMarker(FIRST_APP_MARKER)).toBe(false);
    expect(readiness(host, "other app installed").jsCallsModule).toBe(true);
  });

  test("ignore a late definition response of the previous module app after the other app is installed", async () => {
    const lateResponses: Record<string, (response: unknown) => void> = {};
    jest.spyOn(ApplicationApi, "getApplicationDetail").mockImplementation(
      ({ applicationId }: any) =>
        new Promise((resolve) => {
          lateResponses[applicationId] = resolve;
        }) as any
    );
    const response = (marker: string) => ({
      status: API_STATUS_CODES.SUCCESS,
      data: { data: { applicationDSL: markedModuleDsl(marker), moduleDSL: { [marker]: markedModuleDsl(marker) } } },
    });
    const host = await openHost(hostQueries(), { moduleDefinitions: {} });
    const holdsMarker = (marker: string) =>
      JSON.stringify(host.moduleComp().moduleRootComp?.toJsonValue() ?? null).includes(marker);

    // the first app asks for its definition, and the instance is pointed to the other app before it arrives
    host.startModule();
    host.moduleComp().children.appId.dispatchChangeValueAction(OTHER_MODULE_APP_ID);
    host.startModule();
    lateResponses[OTHER_MODULE_APP_ID](response(OTHER_APP_MARKER));
    const ready = await waitUntil(() => host.moduleComp().isReady, MODULE_LOAD_TIMEOUT_MS);
    expect(ready).toBe(true);
    expect(holdsMarker(OTHER_APP_MARKER)).toBe(true);

    // the response of the first app arrives after that
    await act(async () => {
      lateResponses[MODULE_APP_ID](response(FIRST_APP_MARKER));
      await sleep(MODULE_LOAD_TIMEOUT_MS / 50);
    });
    console.log(
      `[moduleReadiness] first app responded late: isReady ${host.moduleComp().isReady}, ` +
        `first app installed ${holdsMarker(FIRST_APP_MARKER)}, other app installed ${holdsMarker(OTHER_APP_MARKER)}, ` +
        `module definitions ${JSON.stringify(Object.keys(host.moduleComp().moduleDsl ?? {}))}`
    );
    expect(host.moduleComp().loadedAppId).toBe(OTHER_MODULE_APP_ID);
    expect(host.moduleComp().isReady).toBe(true);
    expect(holdsMarker(OTHER_APP_MARKER)).toBe(true);
    expect(holdsMarker(FIRST_APP_MARKER)).toBe(false);
    expect(Object.keys(host.moduleComp().moduleDsl ?? {})).toEqual([OTHER_APP_MARKER]);
    expect(readiness(host, "late first response ignored").jsCallsModule).toBe(true);
  });

  test("log a module whose preload fails, and do not mark the module ready", async () => {
    const preloadFailure = new Error(PRELOAD_FAILURE_MESSAGE);
    const preloads: Promise<unknown>[] = [];
    jest.spyOn(RootComp.prototype, "preload").mockImplementation(() => {
      const failing = Promise.reject(preloadFailure);
      preloads.push(failing.catch(() => undefined));
      return failing;
    });
    const logError = jest.spyOn(log, "error").mockImplementation(() => undefined);
    const host = await openHost(hostQueries());

    host.startModule();
    expect(preloads).toHaveLength(1);
    await act(async () => {
      await preloads[0];
      await sleep(SETTLE_MS);
    });

    console.log(
      `[moduleReadiness] preload failed: isReady ${host.moduleComp().isReady}, ` +
        `log.error calls ${JSON.stringify(logError.mock.calls.map((call) => call.slice(0, 2)))}`
    );
    expect(logError).toHaveBeenCalledWith(MODULE_PRELOAD_LOG_MESSAGE, MODULE_APP_ID, preloadFailure);
    expect(host.moduleComp().isReady).toBe(false);
    expect(host.moduleComp().moduleRootComp).toBeNull();
    expect(readiness(host, "preload failed").jsCallsModule).toBe(false);
  });
});
