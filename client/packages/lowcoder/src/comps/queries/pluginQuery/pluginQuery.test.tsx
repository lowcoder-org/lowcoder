import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import React from "react";
import { toPluginQuery } from "./pluginQuery";

/** The "Headers" block of a plugin query's configuration. */
// the code editors of the fields read the editor's store, which exists only inside the editor
jest.mock("comps/editorStore/context", () => ({
  useEditorStore: () => undefined,
  EditorStoreSelector: () => null,
}));
// the query's view is the function that runs it; here it hands back the parameters that function would send
jest.mock("../queryCompUtils", () => ({
  ...jest.requireActual("../queryCompUtils"),
  toQueryView: (params: unknown) => params,
}));
const CONFIG = { type: "query", label: "Action", actions: [{ actionName: "read", label: "Read", params: [] }] } as const;
const SAVED = [{ key: "X-Saved", value: "v" }];

function queryComp(showHeaders?: boolean) {
  const Comp = toPluginQuery(CONFIG as any, showHeaders === undefined ? {} : { showHeaders });
  return new Comp({ dispatch: () => undefined, value: { actionName: "read", action: {}, headers: SAVED } as any });
}

describe("toPluginQuery and the Headers block", () => {
  test.each([
    ["by default", undefined, true],
    ["when shown", true, true],
    ["when the plugin can send none", false, false],
  ])("%s", (_label, showHeaders, shown) => {
    const comp = queryComp(showHeaders);
    render(<>{comp.getPropertyView()}</>);
    expect(screen.queryByText("Headers") !== null).toBe(shown);
    // the saved value stays in the query either way
    expect((comp.toJsonValue() as { headers: unknown }).headers).toEqual(SAVED);
  });
});

describe("toPluginQuery and the parameters sent with a run", () => {
  const ACTION_EXPRESSION = "table1.id";
  const HEADER_NAME_EXPRESSION = "input1.value";
  const HEADER_VALUE_EXPRESSION = "input2.value";
  const WITH_PARAM = {
    type: "query",
    label: "Action",
    actions: [{ actionName: "read", label: "Read", params: [{ key: "id", type: "textInput", label: "Id" }] }],
  } as const;

  test("include the values of the {{ }} expressions of the action and of the query's headers", () => {
    const Comp = toPluginQuery(WITH_PARAM as any);
    const comp = evalAndReduce(
      new Comp({
        dispatch: () => undefined,
        value: {
          actionName: "read",
          action: { id: `{{${ACTION_EXPRESSION}}}` },
          headers: [{ key: `X-{{${HEADER_NAME_EXPRESSION}}}`, value: `{{${HEADER_VALUE_EXPRESSION}}}` }],
        } as any,
      })
    );
    const keys = (comp.getView() as unknown as { key: string; value: unknown }[]).map((param) => {
      expect(typeof param.value).toBe("function");
      return param.key;
    });
    console.log("parameter keys:", keys);
    expect(keys.sort()).toEqual([HEADER_NAME_EXPRESSION, HEADER_VALUE_EXPRESSION, ACTION_EXPRESSION].sort());
  });
});
