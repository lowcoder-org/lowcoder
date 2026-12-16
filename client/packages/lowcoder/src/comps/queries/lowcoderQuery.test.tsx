import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { renderControl } from "test/controls/controls.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { LowcoderQuery } from "./lowcoderQuery";

const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";

describe("a Lowcoder (workspace) query", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("runs the workspace users command without parameters", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: [{ name: "Ann" }], runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(new LowcoderQuery({ dispatch: () => undefined, value: { compType: "queryOrgUsers", comp: {} } } as any));

    const result = await (comp.getView() as any)({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q" },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true, data: [{ name: "Ann" }] });
    expect((api.callsTo("post", EXECUTE_URL)[0].body as any).params).toEqual([]);
  });

  test(
    "offers its one command, labelled as the method",
    async () => {
      const user = setupUser();
      const { comp } = renderControl(LowcoderQuery, { compType: "queryOrgUsers", comp: {} }, (c) => c.getPropertyView(), { compName: "lowcoder1" });
      expect(screen.getByText(trans("query.method"))).toBeInTheDocument();

      await user.click(screen.getByText(trans("lowcoderQuery.queryOrgUsers"), { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select-selector") as HTMLElement);

      await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));
      expect(Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent)).toEqual([trans("lowcoderQuery.queryOrgUsers")]);
      expect(comp().children.compType.getView()).toBe("queryOrgUsers");
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
