import { openSeededView, boundText, boundTextTestId } from "../../src/components/scenario";
import { button, eventHandler, jsQuery, runScript, stackItems, tempState } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";

/**
 * Top-level `await` in the script of a JavaScript query and of a "Run JavaScript" event handler (#1504): both run as the
 * body of an async function (`AsyncFunctionControl`, `client/packages/lowcoder/src/comps/controls/codeControl.tsx`).
 */

const DEFECT = { type: "defect", description: "D-128" };
/** What the awaited query returns; both scripts show twice this. */
const AWAITED_VALUE = 21;
const DOUBLED = AWAITED_VALUE * 2;
const QUIET = { showSuccess: false } as const;
const SOURCE_QUERY = jsQuery({ id: "q2", name: "query2", script: `return ${AWAITED_VALUE}`, notification: QUIET });

test(
  "a JavaScript query can await another query at the top level",
  { annotation: DEFECT },
  async ({ page, apiUser }) => {
    const view = await openSeededView(
      page,
      apiUser.orgId,
      "e2e-await-query",
      stackItems([boundText({ id: "result", name: "result", expression: "result: {{query1.data}}" })]),
      {
        queries: [
          jsQuery({
            id: "q1",
            name: "query1",
            script: "const v = await query2.run(); return v * 2",
            trigger: "automatic",
            notification: QUIET,
          }),
          SOURCE_QUERY,
        ],
      },
    );

    await expect(view.byTestId(boundTextTestId("result")), "the data of the awaiting query").toHaveText(`result: ${DOUBLED}`);
  },
);

test(
  "a Run JavaScript handler can await at the top level",
  { annotation: DEFECT },
  async ({ page, apiUser }) => {
    const view = await openSeededView(
      page,
      apiUser.orgId,
      "e2e-await-handler",
      stackItems([
        button({
          id: "b1",
          name: "button1",
          text: "Run",
          testId: "run",
          onEvent: [eventHandler("click", runScript("const v = await query2.run(); await state1.setValue(v * 2);"))],
        }),
        boundText({ id: "value", name: "value", expression: "value: {{state1.value}}" }),
      ]),
      { queries: [SOURCE_QUERY], tempStates: [tempState({ id: "s1", name: "state1", value: "0" })] },
    );
    const value = view.byTestId(boundTextTestId("value"));
    await expect(value, "before the click").toHaveText("value: 0");

    await view.buttonByTestId("run").click();

    await expect(value, "set after the awaited query").toHaveText(`value: ${DOUBLED}`);
  },
);
