import "@testing-library/jest-dom";
import { changeValueAction } from "lowcoder-core";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { drawnLabels } from "test/queries/queryPanel.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { SMTPQuery } from "./smtpQuery";

const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";

describe("an email (SMTP) query", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test(
    "asks for the sender, the recipients, the subject, the content and the attachments",
    async () => {
      renderControl(SMTPQuery, {}, (comp) => comp.getPropertyView(), { compName: "mail1" });
      await findCodeEditors(1);

      expect(drawnLabels()).toEqual(
        [
          "smtpQuery.sender",
          "smtpQuery.recipient",
          "smtpQuery.carbonCopy",
          "smtpQuery.blindCarbonCopy",
          "smtpQuery.subject",
          "smtpQuery.content",
          "smtpQuery.attachment",
        ].map((key) => trans(key))
      );
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test("sends the values of the expressions of every field", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: "sent", runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(
      new SMTPQuery({
        dispatch: () => undefined,
        value: {
          from: "{{ sender }}",
          to: "{{ recipients }}",
          cc: "",
          bcc: "",
          subject: "Hello {{ name }}",
          content: "Body {{ body }}",
          attachmentsType: "OBJECT",
          attachments: "{{ files }}",
        },
      } as any)
    );

    const result = await (comp.getView() as any)({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", sender: "a@x.test", recipients: ["b@x.test"], name: "Ann", body: "text", files: [] },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true, data: "sent" });
    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    expect(params.map((p) => p.key.trim()).sort()).toEqual(["body", "files", "name", "recipients", "sender"]);
    expect(params.find((p) => p.key.trim() === "recipients")?.value).toEqual(["b@x.test"]);
  });

  test("is never taken for a write, whatever changed", () => {
    const comp = new SMTPQuery({ dispatch: () => undefined, value: {} } as any);

    expect(comp.isWrite()).toBe(false);
    expect((comp as any).isWrite(changeValueAction("x", true))).toBe(false);
  });
});
