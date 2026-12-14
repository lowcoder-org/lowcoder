import { notificationInstance } from "lowcoder-design";
import { customAction } from "lowcoder-core";
import type { ExecuteAction } from "comps/controls/actionSelector/executeCompTypes";
import { evalAndReduce } from "comps/utils";
import { getPromiseAfterDispatch, wrapWithPromiseHandling } from "util/promiseUtils";
import { ToastComp } from "./toastComp";
import { InvalidToastIdError } from "./toastUtils";

jest.mock("lowcoder-design", () => ({
  ...jest.requireActual("lowcoder-design"),
  notificationInstance: {
    info: jest.fn(),
    success: jest.fn(),
    warning: jest.fn(),
    error: jest.fn(),
    destroy: jest.fn(),
  },
}));

const antd = notificationInstance as unknown as Record<string, jest.Mock>;

/**
 * A toast comp outside an editor, with a dispatch that reduces into it. `call` runs a method the way a script does
 * (`getPromiseAfterDispatch`), so it resolves to the method's return value.
 */
function toastHarness(value: Record<string, unknown> = {}) {
  let comp: any;
  const dispatch = (action: any) => {
    comp = comp.reduce(action);
  };
  comp = evalAndReduce(new ToastComp({ dispatch, value } as any) as any);
  const onEvent = jest.fn();
  jest.spyOn(comp.children.onEvent, "getView").mockReturnValue(onEvent);
  const call = (methodName: string, ...params: any[]) =>
    getPromiseAfterDispatch(
      wrapWithPromiseHandling((action: any) => {
        comp.executeMethod(action);
      }) as any,
      customAction<ExecuteAction>({ type: "execute", methodName, params }, false)
    );
  return { call, onEvent, comp: () => comp };
}

describe("ToastComp methods", () => {
  test("show passes the configured notification id to antd and resolves to it", async () => {
    const harness = toastHarness({ title: "Order 42", notificationId: "n1" });
    const result = await harness.call("show");
    const args = antd.info.mock.calls[0]?.[0];
    const last = harness.comp().children.lastNotificationId.getView();
    console.log("input", { title: "Order 42", notificationId: "n1" }, "result", result, "antd", args, "last", last);
    expect(result).toBe("n1");
    expect(args.key).toBe("n1");
    expect(last).toBe("n1");
  });

  test.each([
    [{}, "string"],
    [{ textFormat: "markdown" }, "object"],
  ])("show with the properties %p passes antd a title of the type %p", async (format, type) => {
    const input = { title: "**Order 42**", ...format };
    await toastHarness(input).call("show");
    const result = antd.info.mock.calls[0][0].message;
    console.log("input", input, "result", result);
    expect(typeof result).toBe(type);
  });

  test("close(id) destroys that notification and raises no event of its own", async () => {
    const harness = toastHarness();
    await harness.call("close", "n1");
    console.log("input", "n1", "result", { destroy: antd.destroy.mock.calls, events: harness.onEvent.mock.calls });
    expect(antd.destroy.mock.calls).toEqual([["n1"]]);
    expect(harness.onEvent).not.toHaveBeenCalled();
  });

  test("close() closes the notification shown last", async () => {
    const harness = toastHarness({ title: "Order 42" });
    const shown = await harness.call("show");
    await harness.call("close");
    console.log("input", { shown }, "result", { destroy: antd.destroy.mock.calls, events: harness.onEvent.mock.calls });
    expect(antd.destroy.mock.calls).toEqual([[shown]]);
    expect(harness.onEvent).not.toHaveBeenCalled();
  });

  test("close() with nothing shown yet does nothing", async () => {
    const harness = toastHarness();
    await harness.call("close");
    console.log("input", "(no id)", "result", { destroy: antd.destroy.mock.calls, events: harness.onEvent.mock.calls });
    expect(antd.destroy).not.toHaveBeenCalled();
    expect(harness.onEvent).not.toHaveBeenCalled();
  });

  test("close with an id that is no text or number rejects", async () => {
    const harness = toastHarness();
    const input = { id: "n1" };
    const result = await harness.call("close", input).then(
      () => "resolved",
      (error) => error
    );
    console.log("input", input, "result", String(result), "destroy", antd.destroy.mock.calls);
    expect(result).toBeInstanceOf(InvalidToastIdError);
    expect(antd.destroy).not.toHaveBeenCalled();
  });

  test("exposes the three notification ids", async () => {
    const harness = toastHarness({ title: "Order 42", notificationId: "n1" });
    await harness.call("show");
    antd.info.mock.calls[0][0].onClose();
    const exposed = harness.comp().exposingNode().evaluate();
    console.log("input", "show, then close by the user", "result", exposed);
    expect(exposed).toMatchObject({ notificationId: "n1", lastNotificationId: "n1", eventNotificationId: "n1" });
    expect(harness.onEvent.mock.calls).toEqual([["close"]]);
  });
});
