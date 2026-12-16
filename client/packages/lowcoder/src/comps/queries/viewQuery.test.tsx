import "@testing-library/jest-dom";
import { render } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { stubApi } from "test/httpBoundary.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { ViewQuery } from "./viewQuery";

const EXECUTE_URL = "query/execute";

describe("the query the server hands out in view mode", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1", isViewMode: true });
  });

  test("runs with the values of the expressions of every field the server kept, in view mode", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: [3], runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(new ViewQuery({ dispatch: () => undefined, value: { fields: ["{{ first }}", "text {{ second }}"] } } as any));

    const result = await (comp.getView() as any)({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", first: 1, second: 2 },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true, data: [3] });
    const sent = api.callsTo("post", EXECUTE_URL)[0].body as any;
    expect(sent.viewMode).toBe(true);
    expect(sent.params.map((p: { key: string; value: unknown }) => [p.key.trim(), p.value])).toEqual([["first", 1], ["second", 2]]);
  });

  test("has nothing to edit", () => {
    const comp = new ViewQuery({ dispatch: () => undefined, value: { fields: [] } } as any);

    const { container } = render(<>{comp.getPropertyView()}</>);

    expect(container).toBeEmptyDOMElement();
  });
});
