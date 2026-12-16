import { runSaga, stdChannel } from "redux-saga";
import { AxiosResponse } from "axios";
import { ERROR_CODES } from "constants/apiConstants";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { trans } from "i18n";
import { updateApplication } from "redux/reduxActions/applicationActions";
import { spyOnLog } from "redux/reduxTestHarness.test.helpers";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import {
  classifyEditingDslAnswer,
  classifyEditingDslFailure,
  EDITING_DSL_SAVE_NOTICE_KEY,
  saveEditingDslSaga,
} from "./applicationSagas";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const answer = (response: object | undefined) => classifyEditingDslAnswer(response as AxiosResponse<any> | undefined);

describe("classifyEditingDslAnswer", () => {
  test.each([
    ["no answer at all", undefined],
    ["an answer without status and without body", {}],
    ["a server error", { status: 500, data: { success: false } }],
    ["a bad gateway", { status: 502 }],
    ["a request timeout", { status: 408 }],
    ["too early", { status: 425 }],
    ["too many requests", { status: 429, data: { success: false, message: "slow down" } }],
  ])("%s may pass later and is sent again", (_name, response) => {
    expect(answer(response)).toEqual({ kind: "retry" });
  });

  test.each([
    ["the message of the body", { status: 404, statusText: "Not Found", data: { success: false, message: "gone" } }, "gone"],
    ["the status text when the body has no message", { status: 404, statusText: "Not Found", data: {} }, "Not Found"],
    ["the status when there is neither", { status: 403, data: {} }, "403"],
    ["the status when there is no body at all", { status: 404 }, "404"],
    ["the status of a non-error answer without a body", { status: 200 }, "200"],
    ["the message of a body that says success false", { status: 200, data: { success: false, message: "stale" } }, "stale"],
    ["the status of a body that says success false without a message", { status: 200, data: { success: false } }, "200"],
  ])("a refusal carries %s and is not sent again", (_name, response, message) => {
    expect(answer(response)).toEqual({ kind: "refused", message });
  });

  test.each([
    ["with a status", { status: 200, data: { success: true } }],
    ["without a status", { data: { success: true } }],
  ])("a body that says success true is saved %s", (_name, response) => {
    expect(answer(response)).toEqual({ kind: "saved" });
  });
});

describe("classifyEditingDslFailure", () => {
  test("a rejection for a missing sign-in is a sign-out and is not sent again", () => {
    expect(classifyEditingDslFailure({ code: ERROR_CODES.REQUEST_NOT_AUTHORISED })).toEqual({ kind: "signedOut" });
  });

  test.each([
    ["a timeout", { code: ERROR_CODES.REQUEST_TIMEOUT }],
    ["a server error", { code: ERROR_CODES.SERVER_ERROR }],
    ["an error without a code", new Error("offline")],
    ["a rejection with no value", undefined],
  ])("%s is sent again", (_name, error) => {
    expect(classifyEditingDslFailure(error)).toEqual({ kind: "retry" });
  });
});

describe("a change that arrives while a failing save is on the way", () => {
  const APP = "app-a";
  const NEWER_DSL = { ui: { n: 2 } };
  const OLDER_DSL = { ui: { n: 1 } };
  const STATUS_UNAVAILABLE = 503;
  let task: ReturnType<typeof runSaga>;

  beforeEach(() => {
    spyOnLog(["error", "debug"]);
    jest.useFakeTimers();
    registerRestorer(() => {
      task?.cancel();
      jest.useRealTimers();
    });
  });

  test("the newer DSL is sent at once instead of the failed one, and the warning is shown then closed by the save", async () => {
    const channel = stdChannel();
    let calls = 0;
    const api = stubApi({
      put: {
        [`/applications/${APP}`]: () => {
          calls += 1;
          if (calls === 1) {
            // the newer change arrives while the first request is on the way, and that request then fails with a 503
            channel.put(updateApplication({ applicationId: APP, editingApplicationDSL: NEWER_DSL }));
            return failure(axiosError(STATUS_UNAVAILABLE));
          }
          return { success: true };
        },
      },
    });
    task = runSaga({ channel, dispatch: () => undefined, getState: () => ({}) }, saveEditingDslSaga);

    channel.put(updateApplication({ applicationId: APP, editingApplicationDSL: OLDER_DSL }));
    await jest.advanceTimersByTimeAsync(0);

    const puts = api.callsTo("put", `/applications/${APP}`);
    expect(puts.map((request) => request.body)).toEqual([{ editingApplicationDSL: OLDER_DSL }, { editingApplicationDSL: NEWER_DSL }]);
    const [first, second] = puts.map((request) => request.params as { editingDslSession: string; editingDslSequence: number });
    expect(typeof first.editingDslSession).toBe("string");
    expect(first.editingDslSession.length).toBeGreaterThan(0);
    expect(second.editingDslSequence).toBe(first.editingDslSequence + 1);
    expect(second.editingDslSession).toBe(first.editingDslSession);
    expect(messageInstance.open).toHaveBeenCalledWith(
      expect.objectContaining({ key: EDITING_DSL_SAVE_NOTICE_KEY, type: "warning", content: trans("api.editingDslNotSaved") })
    );
    expect(messageInstance.destroy).toHaveBeenCalledWith(EDITING_DSL_SAVE_NOTICE_KEY);
  });
});
