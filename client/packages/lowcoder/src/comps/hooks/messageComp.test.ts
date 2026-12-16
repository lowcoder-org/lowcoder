import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { MessageComp } from "./messageComp";
import { methodNamesOf, runMethod } from "test/hooks/hooks.test.helpers";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { info: jest.fn(), success: jest.fn(), loading: jest.fn(), warning: jest.fn(), error: jest.fn() },
}));

const DEFAULT_DURATION_S = 3;
/** The exposed method and the antd level it must reach. */
const LEVELS = [
  ["info", "info"],
  ["success", "success"],
  ["loading", "loading"],
  ["warn", "warning"],
  ["error", "error"],
] as const;

const antd = messageInstance as unknown as Record<string, jest.Mock>;
const messageComp = () => new MessageComp({}) as any;

describe("message hook component", () => {
  test("exposes exactly the five level methods", () => {
    expect(methodNamesOf(messageComp())).toEqual(LEVELS.map(([method]) => method));
  });

  test.each(LEVELS)("%s shows the text at the %s level with the default duration", (method, level) => {
    runMethod(messageComp(), method, "hello");

    expect(antd[level]).toHaveBeenCalledTimes(1);
    expect(antd[level]).toHaveBeenCalledWith("hello", DEFAULT_DURATION_S);
    const others = Object.keys(antd).filter((key) => key !== level);
    others.forEach((key) => expect(antd[key]).not.toHaveBeenCalled());
  });

  test("uses the duration of the options", () => {
    runMethod(messageComp(), "success", "saved", { duration: 10 });

    expect(antd.success).toHaveBeenCalledWith("saved", 10);
  });

  test("keeps the default duration when the options do not name one", () => {
    runMethod(messageComp(), "error", "failed", { other: 1 });

    expect(antd.error).toHaveBeenCalledWith("failed", DEFAULT_DURATION_S);
  });

  test.each([[[]], [[""]], [[undefined, { duration: 5 }]], [[null]]])(
    "shows nothing for the parameters %j (no text)",
    (params) => {
      runMethod(messageComp(), "info", ...(params as unknown[]));

      Object.values(antd).forEach((fn) => expect(fn).not.toHaveBeenCalled());
    }
  );
});
