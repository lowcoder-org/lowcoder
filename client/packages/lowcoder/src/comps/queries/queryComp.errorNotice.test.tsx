import { evalAndReduce } from "comps/utils";
import { executeQueryAction } from "lowcoder-core";
import { SECRET_MARKER, timeoutAxiosError } from "api/datasourceFailureFixtures";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { QueryComp } from "./queryComp";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const QUERY_SCRIPT = "return 1";
const HANDLER_FAILURE_MESSAGE = "timeout of 30000ms exceeded";
const flushPromises = () => new Promise((resolve) => setTimeout(resolve));

afterEach(() => jest.restoreAllMocks());

describe("a query whose result handling throws", () => {
  test("the notification shows the error message, not the error as JSON", async () => {
    // an error that carries the request (as an axios error does) is serialized with it by JSON.stringify
    const failure = timeoutAxiosError();
    jest.spyOn(QueryComp.prototype as any, "processResult").mockImplementation(() => {
      throw failure;
    });
    let comp = evalAndReduce(
      new QueryComp({
        dispatch: (action: any) => {
          comp = comp.reduce(action);
        },
        value: { compType: "js", comp: { script: QUERY_SCRIPT }, id: "q1", name: "q1", triggerType: "manual" },
      } as any)
    );

    comp = comp.reduce(executeQueryAction({}));
    await flushPromises();

    console.log("[queryComp.errorNotice] notification arguments", JSON.stringify((messageInstance.error as jest.Mock).mock.calls));
    expect(messageInstance.error).toHaveBeenCalledTimes(1);
    expect(messageInstance.error).toHaveBeenCalledWith(HANDLER_FAILURE_MESSAGE);
    expect(JSON.stringify((messageInstance.error as jest.Mock).mock.calls)).not.toContain(SECRET_MARKER);
  });
});
