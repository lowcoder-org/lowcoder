import { runSaga, stdChannel } from "redux-saga";
import log from "loglevel";
import ApplicationApi from "api/applicationApi";
import { ERROR_CODES } from "constants/apiConstants";
import { PUBLIC_APP_ID } from "@lowcoder-ee/constants/publicApp";
import { updateApplication } from "redux/reduxActions/applicationActions";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import {
  EDITING_DSL_RETRY_DELAYS_MS,
  EDITING_DSL_SAVE_NOTICE_KEY,
  saveEditingDslSaga,
} from "./applicationSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const APP_A = "app-a";
const APP_B = "app-b";
const DSL1 = { ui: { n: 1 } };
const DSL2 = { ui: { n: 2 } };
const DSL3 = { ui: { n: 3 } };
const REFUSAL_MESSAGE = "the server said no";
const STATUS_BAD_REQUEST = 400;
const STATUS_CONFLICT = 409;
const CODE_EDITING_DSL_OUTDATED = 5310;
const CODE_EDITING_DSL_SAVE_MARKER_INVALID = 5311;
const OUTDATED_MESSAGE = "a later change is already saved";
const MARKER_INVALID_MESSAGE = "the save order parameters are invalid";
const STATUS_UNAVAILABLE = 503;
const STATUS_REQUEST_TIMEOUT = 408;
const STATUS_TOO_EARLY = 425;
const STATUS_TOO_MANY_REQUESTS = 429;
const STATUS_NOT_FOUND = 404;
const STATUS_OK = 200;
/** A wait far longer than the longest retry delay: a send that was going to happen has happened. */
const LONG_WAIT_MS = 5 * 60 * 1000;

const saved = () => Promise.resolve({ status: STATUS_OK, data: { success: true } });
const rejected = (error: object) => () => Promise.reject(error);
const resolved = (answer: unknown) => () => Promise.resolve(answer);

type Answer = () => Promise<unknown>;

let sentAt: number[] = [];
let sentDsl: unknown[] = [];
let sentApp: string[] = [];
let sentMarker: any[] = [];
let answers: Answer[] = [];
let task: ReturnType<typeof runSaga> | undefined;
let channel: ReturnType<typeof stdChannel>;
const start = Date.now();

function begin() {
  channel = stdChannel();
  task = runSaga({ channel, dispatch: () => {}, getState: () => ({}) }, saveEditingDslSaga);
}

function put(applicationId: string, dsl: object) {
  channel.put(updateApplication({ applicationId, editingApplicationDSL: dsl }));
}

async function run(ms: number) {
  await jest.advanceTimersByTimeAsync(ms);
}

function dslOf(index: number) {
  return JSON.stringify(sentDsl[index]);
}

beforeEach(() => {
  log.setLevel("silent");
  jest.useFakeTimers();
  sentAt = [];
  sentDsl = [];
  sentApp = [];
  sentMarker = [];
  answers = [];
  (messageInstance.open as jest.Mock).mockClear();
  (messageInstance.destroy as jest.Mock).mockClear();
  jest.spyOn(ApplicationApi, "updateApplication").mockImplementation(((request: any, marker?: any) => {
    sentAt.push(Date.now() - start);
    sentMarker.push(marker);
    sentDsl.push(request.editingApplicationDSL);
    sentApp.push(request.applicationId);
    const answer = answers.shift() ?? saved;
    return answer();
  }) as any);
  begin();
});

afterEach(() => {
  log.setLevel("warn");
  task?.cancel();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const failures: Array<[string, Answer]> = [
  ["a rejection with SERVER_ERROR", rejected({ code: ERROR_CODES.SERVER_ERROR, message: "bad gateway" })],
  ["a rejection with REQUEST_TIMEOUT", rejected({ code: ERROR_CODES.REQUEST_TIMEOUT, message: "timeout" })],
  ["an offline rejection", rejected({ message: "offline" })],
  ["a resolved status 503", resolved({ status: STATUS_UNAVAILABLE, data: { success: false, message: "unavailable" } })],
  ["a resolved error without a response", resolved(new Error("Network Error"))],
  ["a resolved status 408", resolved({ status: STATUS_REQUEST_TIMEOUT, data: { success: false, message: "timeout" } })],
  ["a resolved status 425", resolved({ status: STATUS_TOO_EARLY, data: { success: false, message: "too early" } })],
  ["a resolved status 429", resolved({ status: STATUS_TOO_MANY_REQUESTS, data: { success: false, message: "slow down" } })],
];

describe("saving the editing DSL", () => {
  test.each(failures)("a failed save (%s) is sent again until it succeeds", async (_name, failing) => {
    answers = [failing];
    put(APP_A, DSL1);
    await run(0);
    console.log("[editingDsl]", _name, "sent at", sentAt, "notice calls", (messageInstance.open as jest.Mock).mock.calls.length);
    expect(sentAt).toHaveLength(1);
    expect(messageInstance.open).toHaveBeenCalledWith(
      expect.objectContaining({ key: EDITING_DSL_SAVE_NOTICE_KEY, type: "warning" })
    );

    await run(EDITING_DSL_RETRY_DELAYS_MS[0] - 1);
    expect(sentAt).toHaveLength(1);
    await run(1);
    console.log("[editingDsl]", _name, "second send at", sentAt);
    expect(sentAt).toHaveLength(2);
    expect(dslOf(1)).toBe(JSON.stringify(DSL1));
    expect(messageInstance.destroy).toHaveBeenCalledWith(EDITING_DSL_SAVE_NOTICE_KEY);

    await run(LONG_WAIT_MS);
    expect(sentAt).toHaveLength(2);
  });

  test("a refused save is not sent again and shows the server's message", async () => {
    answers = [resolved({ status: STATUS_BAD_REQUEST, data: { success: false, message: REFUSAL_MESSAGE } })];
    put(APP_A, DSL1);
    await run(LONG_WAIT_MS);
    console.log("[editingDsl] refused: sends", sentAt.length, "notice", JSON.stringify((messageInstance.open as jest.Mock).mock.calls));
    expect(sentAt).toHaveLength(1);
    const notice = (messageInstance.open as jest.Mock).mock.calls.map(([arg]) => arg).find((arg) => arg.type === "error");
    expect(notice.key).toBe(EDITING_DSL_SAVE_NOTICE_KEY);
    expect(String(notice.content)).toContain(REFUSAL_MESSAGE);
  });

  test("a status 404 is refused like any other client error, not sent again", async () => {
    answers = [resolved({ status: STATUS_NOT_FOUND, data: { success: false, message: REFUSAL_MESSAGE } })];
    put(APP_A, DSL1);
    await run(LONG_WAIT_MS);
    expect(sentAt).toHaveLength(1);
    expect(messageInstance.open).toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
  });

  test("an answer with success false is refused, not sent again", async () => {
    answers = [resolved({ status: STATUS_OK, data: { success: false, message: REFUSAL_MESSAGE } })];
    put(APP_A, DSL1);
    await run(LONG_WAIT_MS);
    expect(sentAt).toHaveLength(1);
    expect(messageInstance.open).toHaveBeenCalledWith(expect.objectContaining({ type: "error" }));
  });

  test("a refused save is sent again with the next change, and a success then closes the notice", async () => {
    answers = [resolved({ status: STATUS_BAD_REQUEST, data: { success: false, message: REFUSAL_MESSAGE } })];
    put(APP_A, DSL1);
    await run(1000);
    put(APP_A, DSL2);
    await run(0);
    console.log("[editingDsl] refused then next change: sent", sentDsl);
    expect(sentAt).toHaveLength(2);
    expect(dslOf(1)).toBe(JSON.stringify(DSL2));
    expect(messageInstance.destroy).toHaveBeenCalledWith(EDITING_DSL_SAVE_NOTICE_KEY);
  });

  test("a 401 is not sent again and shows no notice", async () => {
    answers = [rejected({ code: ERROR_CODES.REQUEST_NOT_AUTHORISED, message: "sign in", show: false })];
    put(APP_A, DSL1);
    await run(LONG_WAIT_MS);
    expect(sentAt).toHaveLength(1);
    expect(messageInstance.open).not.toHaveBeenCalled();
  });

  test("a newer change replaces a failed one", async () => {
    answers = [rejected({ code: ERROR_CODES.SERVER_ERROR, message: "bad gateway" })];
    put(APP_A, DSL1);
    await run(0);
    await run(500);
    put(APP_A, DSL2);
    await run(0);
    console.log("[editingDsl] newer change: sent at", sentAt, "dsl", sentDsl);
    expect(sentAt).toHaveLength(2);
    expect([dslOf(0), dslOf(1)]).toEqual([JSON.stringify(DSL1), JSON.stringify(DSL2)]);
    expect(sentAt[1]).toBeLessThan(EDITING_DSL_RETRY_DELAYS_MS[0]);
    await run(LONG_WAIT_MS);
    expect(sentAt).toHaveLength(2);
  });

  test("saves go one at a time, and only the newest change of an app waits", async () => {
    let finish: (value: unknown) => void = () => {};
    answers = [() => new Promise((resolve) => (finish = resolve))];
    put(APP_A, DSL1);
    await run(0);
    put(APP_A, DSL2);
    put(APP_A, DSL3);
    await run(LONG_WAIT_MS);
    console.log("[editingDsl] one at a time: sent while the first is open", sentDsl.length);
    expect(sentAt).toHaveLength(1);
    finish({ status: STATUS_OK, data: { success: true } });
    await run(0);
    expect(sentAt).toHaveLength(2);
    expect([dslOf(0), dslOf(1)]).toEqual([JSON.stringify(DSL1), JSON.stringify(DSL3)]);
  });

  test("a failed save of one app survives a change of another", async () => {
    answers = [rejected({ code: ERROR_CODES.SERVER_ERROR, message: "bad gateway" })];
    put(APP_A, DSL1);
    await run(0);
    put(APP_B, DSL2);
    await run(0);
    await run(EDITING_DSL_RETRY_DELAYS_MS[0]);
    console.log("[editingDsl] two apps: sent", sentApp, "at", sentAt);
    expect(sentApp).toEqual([APP_A, APP_B, APP_A]);
    expect(messageInstance.destroy).toHaveBeenCalledWith(EDITING_DSL_SAVE_NOTICE_KEY);
  });

  test("the notice stays while another app's change is saved and the first still fails", async () => {
    answers = [rejected({ code: ERROR_CODES.SERVER_ERROR, message: "bad gateway" })];
    put(APP_A, DSL1);
    await run(0);
    put(APP_B, DSL2);
    await run(0);
    console.log("[editingDsl] notice while one app still fails: destroy calls", (messageInstance.destroy as jest.Mock).mock.calls.length);
    expect(sentApp).toEqual([APP_A, APP_B]);
    expect(messageInstance.destroy).not.toHaveBeenCalled();
  });

  test("two failed apps are sent again together: the notice stays until both are saved, then the backoff starts over", async () => {
    const failing = rejected({ code: ERROR_CODES.SERVER_ERROR, message: "bad gateway" });
    let finishSecond: (value: unknown) => void = () => {};
    answers = [failing, failing, saved, () => new Promise((resolve) => (finishSecond = resolve)), failing];
    put(APP_A, DSL1);
    await run(0);
    put(APP_B, DSL2);
    await run(0);
    expect(sentApp).toEqual([APP_A, APP_B]);

    await run(EDITING_DSL_RETRY_DELAYS_MS[1]);
    console.log("[editingDsl] both retried: sent", sentApp, "destroy calls", (messageInstance.destroy as jest.Mock).mock.calls.length);
    expect(sentApp).toEqual([APP_A, APP_B, APP_A, APP_B]);
    expect(messageInstance.destroy).not.toHaveBeenCalled();

    finishSecond({ status: STATUS_OK, data: { success: true } });
    await run(0);
    expect(messageInstance.destroy).toHaveBeenCalledWith(EDITING_DSL_SAVE_NOTICE_KEY);

    const before = sentAt.length;
    put(APP_A, DSL3);
    await run(0);
    expect(sentAt).toHaveLength(before + 1);
    await run(EDITING_DSL_RETRY_DELAYS_MS[0] - 1);
    expect(sentAt).toHaveLength(before + 1);
    await run(1);
    expect(sentAt).toHaveLength(before + 2);
  });

  test("when the first of two retried apps is saved and the other fails again, the wait goes on from the earlier failures", async () => {
    const failing = rejected({ code: ERROR_CODES.SERVER_ERROR, message: "bad gateway" });
    answers = [failing, failing, saved, failing];
    put(APP_A, DSL1);
    await run(0);
    put(APP_B, DSL2);
    await run(0);
    expect(sentApp).toEqual([APP_A, APP_B]);

    await run(EDITING_DSL_RETRY_DELAYS_MS[1]);
    expect(sentApp).toEqual([APP_A, APP_B, APP_A, APP_B]);
    expect(messageInstance.destroy).not.toHaveBeenCalled();

    const retried = sentAt.length;
    await run(EDITING_DSL_RETRY_DELAYS_MS[2] - 1);
    console.log("[editingDsl] second retry failed again: sends before the third wait ends", sentAt.length - retried);
    expect(sentAt).toHaveLength(retried);
    await run(1);
    expect(sentApp).toEqual([APP_A, APP_B, APP_A, APP_B, APP_B]);
    expect(messageInstance.destroy).toHaveBeenCalledWith(EDITING_DSL_SAVE_NOTICE_KEY);
  });

  test("a refused app does not keep the notice of a retried app open", async () => {
    answers = [
      rejected({ code: ERROR_CODES.SERVER_ERROR, message: "bad gateway" }),
      resolved({ status: STATUS_BAD_REQUEST, data: { success: false, message: REFUSAL_MESSAGE } }),
    ];
    put(APP_A, DSL1);
    await run(0);
    put(APP_B, DSL2);
    await run(0);
    await run(EDITING_DSL_RETRY_DELAYS_MS[0]);
    expect(sentApp).toEqual([APP_A, APP_B, APP_A]);
    expect(messageInstance.destroy).toHaveBeenCalledWith(EDITING_DSL_SAVE_NOTICE_KEY);
    await run(LONG_WAIT_MS);
    expect(sentApp).toEqual([APP_A, APP_B, APP_A]);
  });

  test("retries wait 2, 4, 8, 16, 30 and 30 seconds", async () => {
    const failing = rejected({ code: ERROR_CODES.SERVER_ERROR, message: "bad gateway" });
    answers = [failing, failing, failing, failing, failing, failing];
    put(APP_A, DSL1);
    await run(0);
    await run(2_000 + 4_000 + 8_000 + 16_000 + 30_000 + 30_000);
    const gaps = sentAt.slice(1).map((time, index) => time - sentAt[index]);
    console.log("[editingDsl] retry gaps", gaps, "attempts", sentAt.length);
    expect(sentAt).toHaveLength(7);
    expect(gaps).toEqual([2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
  });

  test("every send carries the next sequence of the page, a retry included", async () => {
    answers = [resolved({ status: STATUS_UNAVAILABLE, data: { success: false, message: "unavailable" } })];
    put(APP_A, DSL1);
    await run(0);
    await run(EDITING_DSL_RETRY_DELAYS_MS[0]);
    console.log("[editingDsl] markers", JSON.stringify(sentMarker));
    expect(sentAt).toHaveLength(2);
    expect(sentMarker[0]).toEqual({ editingDslSession: expect.any(String), editingDslSequence: expect.any(Number) });
    expect(sentMarker[1].editingDslSession).toBe(sentMarker[0].editingDslSession);
    expect(sentMarker[1].editingDslSequence).toBeGreaterThan(sentMarker[0].editingDslSequence);
  });

  test("an outdated save (409, code 5310) is not sent again", async () => {
    answers = [
      resolved({
        status: STATUS_CONFLICT,
        data: { success: false, code: CODE_EDITING_DSL_OUTDATED, message: OUTDATED_MESSAGE },
      }),
    ];
    put(APP_A, DSL1);
    await run(LONG_WAIT_MS);
    console.log("[editingDsl] outdated: sends", sentAt.length, "notice", JSON.stringify((messageInstance.open as jest.Mock).mock.calls));
    expect(sentAt).toHaveLength(1);
    const notice = (messageInstance.open as jest.Mock).mock.calls.map(([arg]) => arg).find((arg) => arg.type === "error");
    expect(notice.key).toBe(EDITING_DSL_SAVE_NOTICE_KEY);
    expect(String(notice.content)).toContain(OUTDATED_MESSAGE);
  });

  test("a refused save marker (400, code 5311) is not sent again", async () => {
    answers = [
      resolved({
        status: STATUS_BAD_REQUEST,
        data: { success: false, code: CODE_EDITING_DSL_SAVE_MARKER_INVALID, message: MARKER_INVALID_MESSAGE },
      }),
    ];
    put(APP_A, DSL1);
    await run(LONG_WAIT_MS);
    console.log("[editingDsl] marker refused: sends", sentAt.length);
    expect(sentAt).toHaveLength(1);
    const notice = (messageInstance.open as jest.Mock).mock.calls.map(([arg]) => arg).find((arg) => arg.type === "error");
    expect(String(notice.content)).toContain(MARKER_INVALID_MESSAGE);
  });

  test("the public app is never sent", async () => {
    put(PUBLIC_APP_ID, DSL1);
    await run(LONG_WAIT_MS);
    expect(sentAt).toHaveLength(0);
    put(APP_A, DSL2);
    await run(0);
    expect(sentApp).toEqual([APP_A]);
  });
});
