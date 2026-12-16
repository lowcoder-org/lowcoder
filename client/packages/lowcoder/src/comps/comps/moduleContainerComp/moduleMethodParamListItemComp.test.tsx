import { act, waitFor } from "@testing-library/react";
import { renderEditorPanel } from "test/modulesNav/modulesNav.test.helpers";
import { trans } from "i18n";
import ParamListItemComp, { getParamOptionLabel } from "./moduleMethodParamListItemComp";

const PARAM_NAME = "amount";

describe("getParamOptionLabel", () => {
  it.each([
    ["JSONValue", "module.data"],
    ["string", "module.string"],
    ["number", "module.number"],
    ["boolean", "module.boolean"],
  ])("labels the type %s with its translated name", (type, key) => {
    expect(getParamOptionLabel(type as any)).toBe(trans(key));
  });

  it("falls back to the type itself when it has no label", () => {
    expect(getParamOptionLabel("date" as any)).toBe("date");
  });
});

describe("ParamListItemComp test view", () => {
  it("makes the test value and the default value follow the declared type of the parameter", async () => {
    const { mounted } = await renderEditorPanel(
      ParamListItemComp as any,
      { name: PARAM_NAME, type: "number" } as any,
      (comp: any) => comp.getTestView()
    );

    await waitFor(() => {
      const comp = mounted.comp() as any;
      expect(comp.children.test.children.compType.getView()).toBe("number");
      expect(comp.children.defaultValue.children.compType.getView()).toBe("number");
    });
  });

  it("leaves both values alone when they already have the declared type", async () => {
    const { mounted } = await renderEditorPanel(
      ParamListItemComp as any,
      { name: PARAM_NAME, type: "JSONValue" } as any,
      (comp: any) => comp.getTestView()
    );
    const before = mounted.comp() as any;

    await act(async () => {});

    expect(before.children.test.children.compType.getView()).toBe("JSONValue");
    expect(before.children.defaultValue.children.compType.getView()).toBe("JSONValue");
    expect(mounted.comp()).toBe(before);
  });
});
