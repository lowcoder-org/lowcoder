import { fromValue } from "lowcoder-core";
import { evalAndReduce } from "comps/utils";
import { SECRET_MARKER, timeoutAxiosError } from "api/datasourceFailureFixtures";
import { wrapWithPromiseHandling } from "util/promiseUtils";
import { eventHandlerControl } from "./eventHandlerControl";

const CLICK = "click";
const LABEL = "Error in event handler:";
const EVENTS = [{ label: "Click", value: CLICK, description: "" }] as const;
const RUN_FAILING_SCRIPT = "await gate.fail()";

let consoleError: jest.SpyInstance;

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here
  consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

function eventHandlerOf(failure: Error) {
  const Control = eventHandlerControl(EVENTS);
  const exposing = { gate: fromValue({}) };
  const methods = { gate: { fail: () => Promise.reject(failure) } };
  let comp: InstanceType<typeof Control>;
  // a dispatch that reduces into the control, so that the action's promise settles as it does in an app
  const dispatch = wrapWithPromiseHandling((action) => {
    comp = comp.reduce(action);
  });
  comp = evalAndReduce(
    new Control({
      dispatch,
      value: [
        {
          name: CLICK,
          handler: { compType: "runScript", comp: { script: RUN_FAILING_SCRIPT }, condition: "", slowdown: "debounce", delay: "" },
        },
      ],
    } as any),
    exposing,
    methods
  );
  return comp;
}

describe("an event handler that fails", () => {
  test("by rejecting: logs the message and request line only, and the caller still gets the original error", async () => {
    const failure = timeoutAxiosError();

    const rejection = await eventHandlerOf(failure).getView()(CLICK).then(
      () => undefined,
      (error: unknown) => error
    );

    console.log("[eventHandlerControl.errorLog] rejecting handler, console.error arguments", JSON.stringify(consoleError.mock.calls));
    expect(rejection).toBe(failure);
    expect(consoleError).toHaveBeenCalledWith(LABEL, expect.anything());
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SECRET_MARKER);
  });

  test("by throwing at once: logs the message and request line only, and the caller still gets the original error", async () => {
    const failure = timeoutAxiosError();
    const comp = eventHandlerOf(failure);
    const [single] = Object.values(comp.children) as any[];
    jest.spyOn(single.children.handler, "getView").mockReturnValue(() => {
      throw failure;
    });

    const rejection = await comp.getView()(CLICK).then(
      () => undefined,
      (error: unknown) => error
    );

    console.log("[eventHandlerControl.errorLog] throwing handler, console.error arguments", JSON.stringify(consoleError.mock.calls));
    expect(rejection).toBe(failure);
    expect(consoleError).toHaveBeenCalledWith(LABEL, expect.anything());
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SECRET_MARKER);
  });
});
