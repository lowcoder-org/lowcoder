import ApplicationApi from "api/applicationApi";
import { loadComps } from "comps/index-test";
import {
  CALL_MODULE_SCRIPT,
  PLAIN_SCRIPT,
  READ_OUTPUT_SCRIPT,
  openHost,
  pageLoadQuery,
  waitUntil,
} from "./moduleReadinessFixtures";

const NO_ACCESS_MESSAGE = "no access";
const SERVER_ERROR_STATUS = 500;
const ERROR_SHOWN_TIMEOUT_MS = 3000;
const NO_APP_ID = "";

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
});
