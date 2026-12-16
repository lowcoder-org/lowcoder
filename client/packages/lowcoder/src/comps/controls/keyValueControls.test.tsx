import { screen, waitFor, within, cleanup } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { trans } from "i18n";
import { buildComp } from "test/compHarness.test.helpers";
import { findCodeEditors, editorText, renderControl, replaceEditorText } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { keyValueControl } from "./keyValueControl";
import { keyValueListControl } from "./keyValueListControl";
import {
  ParamsArrayStringControl,
  ParamsBooleanCodeControl,
  ParamsBooleanControl,
  ParamsJsonControl,
  ParamsNumberControl,
  ParamsPositiveNumberControl,
  ParamsStringControl,
  ParamsStringJsonControl,
  paramsMillisecondsControl,
} from "./paramsControl";
import { CodeTextControl } from "./codeTextControl";

const TYPES = [
  { label: "Text", value: "text" },
  { label: "Number", value: "number" },
] as const;

/** The bins of the rows: the test svg mock draws the file name of the icon as text. */
const binIcons = () => Array.from(document.querySelectorAll("svg")).filter((svg) => svg.textContent === "icon-recycle-bin.svg");

const callAll = (view: Record<string, (args?: Record<string, unknown>) => unknown>, args?: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(view).map(([key, fn]) => [key, fn(args)]));

describe("keyValueControl", () => {
  it("views key and value as the templates they hold, with the results of their code parts", () => {
    const Control = keyValueControl(false, TYPES, "params");
    const comp = evalAndReduce(new Control({ value: { key: "id{{1+2}}", value: "{{x * 2}}" } } as any));

    const view = comp.getView();
    expect(Object.keys(view)).toEqual(["key", "value"]);
    expect(callAll(view.key as any)).toEqual({ "1+2": 3 });
    expect(callAll(view.value as any, { x: 21 })).toEqual({ "x * 2": 42 });
  });

  it("adds the type to the view only for a typed pair", () => {
    const Typed = keyValueControl(true, TYPES, "params");
    const Untyped = keyValueControl(false, TYPES, "params");
    expect(Object.keys(buildComp(Typed, { key: "k", value: "v", type: "number" } as any).getView())).toEqual(["key", "value", "type"]);
    expect(buildComp(Typed, { key: "k", value: "v", type: "number" } as any).getView().type).toBe("number");
    expect(buildComp(Typed, {} as any).getView().type).toBe("text");
    expect(Object.keys(buildComp(Untyped, { key: "k", value: "v" } as any).getView())).toEqual(["key", "value"]);
  });

  it("views plain strings for the string kind and a name plus a string for the variable kind", () => {
    const Strings = keyValueControl(false, TYPES, "string");
    expect(buildComp(Strings, { key: "a{{1+1}}", value: "b" } as any).getView()).toEqual({ key: "a2", value: "b" });
    const Variables = keyValueControl(false, TYPES, "variable");
    expect(buildComp(Variables, { key: "queryVar", value: "{{1+1}}" } as any).getView()).toEqual({ key: "queryVar", value: "2" });
  });

  it("draws an editor for the key and one for the value, with their placeholders", async () => {
    const Control = keyValueControl(false, TYPES, "params");
    renderControl(Control, { key: "k", value: "v" }, (comp) => comp.propertyView({}));

    const editors = await findCodeEditors(2);
    expect(editors.map(editorText)).toEqual(["k", "v"]);
    expect(document.querySelector("[aria-placeholder='key']")).not.toBeNull();
    expect(document.querySelector("[aria-placeholder='value']")).not.toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("draws the type dropdown only when the pair has a type and the caller asks for it, and stores the choice", async () => {
    const user = setupUser();
    const Control = keyValueControl(true, TYPES, "params");
    const host = renderControl(Control, { key: "k", value: "v", type: "text" }, (comp) => comp.propertyView({ showType: true }));

    await findCodeEditors(2);
    await user.click(screen.getByRole("combobox"));
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("Number"));

    expect(host.comp().getView().type).toBe("number");
  });

  it("draws no type dropdown when showType is off, or when the pair has no type", async () => {
    const Typed = keyValueControl(true, TYPES, "params");
    renderControl(Typed, { key: "k" }, (comp) => comp.propertyView({}));
    await findCodeEditors(2);
    expect(screen.queryByRole("combobox")).toBeNull();
    cleanup();

    const Untyped = keyValueControl(false, TYPES, "params");
    renderControl(Untyped, { key: "k" }, (comp) => comp.propertyView({ showType: true }));
    await findCodeEditors(1);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("shows a fixed key as plain text and leaves only the value editable", async () => {
    const Control = keyValueControl(false, TYPES, "variable");
    renderControl(Control, { key: "orderId", value: "7" }, (comp) => comp.propertyView({ keyFixed: true }));

    expect(screen.getByText("orderId")).toBeInTheDocument();
    const editors = await findCodeEditors(1);
    expect(editors.map(editorText)).toEqual(["7"]);
  });
});

describe("keyValueListControl", () => {
  const Params = keyValueListControl(false, [], "params");

  it("collects the code parts of every key and value as query parameters, in row order", () => {
    const comp = evalAndReduce(
      new Params({
        value: [
          { key: "a{{x}}", value: "{{1+1}}" },
          { key: "plain", value: "{{y}}" },
        ],
      } as any),
      undefined
    );

    const params = comp.getQueryParams();
    expect(params.map((param) => param.key)).toEqual(["x", "1+1", "y"]);
    expect((params[1].value as () => unknown)()).toBe(2);
  });

  it("has no query parameters for the string and variable kinds", () => {
    const Strings = keyValueListControl(false, [], "string");
    const Variables = keyValueListControl(false, [], "variable");
    const rows = [{ key: "a", value: "{{1+1}}" }];
    expect(evalAndReduce(new Strings({ value: rows } as any)).getQueryParams()).toEqual([]);
    expect(evalAndReduce(new Variables({ value: rows } as any)).getQueryParams()).toEqual([]);
  });

  it("draws a row per pair and adds an empty one with the add button", async () => {
    const user = setupUser();
    const host = renderControl(Params, [{ key: "a", value: "1" }, { key: "b", value: "2" }], (comp) => comp.propertyView({ label: "Params" }));

    expect(screen.getByText("Params")).toBeInTheDocument();
    expect((await findCodeEditors(4)).map(editorText)).toEqual(["a", "1", "b", "2"]);
    await user.click(screen.getByText(trans("addItem")));

    expect(host.comp().getView()).toHaveLength(3);
    await findCodeEditors(6);
  });

  it("deletes a row through its bin, and keeps the last row", async () => {
    const user = setupUser();
    const host = renderControl(Params, [{ key: "a", value: "1" }, { key: "b", value: "2" }], (comp) => comp.propertyView({}));
    await findCodeEditors(4);

    expect(binIcons()).toHaveLength(2);
    await user.click(binIcons()[0]);
    await waitFor(() => expect(host.comp().getView()).toHaveLength(1));
    // the row that is left is the second one
    expect(await findCodeEditors(2).then((editors) => editors.map(editorText))).toEqual(["b", "2"]);

    // one row left: its bin does nothing
    await user.click(binIcons()[0]);
    expect(host.comp().getView()).toHaveLength(1);
  });

  it("is read-only in static mode: no add button and no bins", async () => {
    const host = renderControl(Params, [{ key: "a", value: "1" }], (comp) => comp.propertyView({ isStatic: true }));
    await findCodeEditors(2);
    expect(screen.queryByText(trans("addItem"))).toBeNull();
    expect(binIcons()).toHaveLength(0);
    expect(host.comp().getView()).toHaveLength(1);
  });
});

describe("params controls", () => {
  it("views one function per code part of a string, evaluated with the arguments it is called with", () => {
    const comp = evalAndReduce(new ParamsStringControl({ value: "a{{x+1}}b{{y}}" } as any));
    expect(callAll(comp.getView(), { x: 1, y: "z" })).toEqual({ "x+1": 2, y: "z" });
    expect(comp.getQueryParams().map((param) => param.key)).toEqual(["x+1", "y"]);
  });

  it("views nothing for text without code parts", () => {
    const comp = evalAndReduce(new ParamsStringControl({ value: "just text" } as any));
    expect(comp.getView()).toEqual({});
    expect(comp.getQueryParams()).toEqual([]);
    expect(comp.toJsonValue()).toBe("just text");
  });

  it("keeps the same code functions while the text does not change", () => {
    const comp = evalAndReduce(new ParamsStringControl({ value: "{{1+1}}" } as any));
    expect(evalAndReduce(comp).getView()).toBe(comp.getView());
  });

  it("has no generic property view, as its code control has none, and passes propertyView on to it", async () => {
    const comp = buildComp(ParamsStringControl, "{{1}}" as any);
    expect(() => comp.getPropertyView()).toThrow("Method not implemented.");
    renderControl(ParamsStringControl, "{{1}}", (c) => c.propertyView({ label: "Param" }));
    expect(screen.getByText("Param")).toBeInTheDocument();
    expect((await findCodeEditors(1)).map(editorText)).toEqual(["{{1}}"]);
  });

  it.each([
    ["ParamsNumberControl", ParamsNumberControl, "{{2*3}}", 6],
    ["ParamsBooleanCodeControl", ParamsBooleanCodeControl, "{{1>0}}", true],
    ["ParamsArrayStringControl", ParamsArrayStringControl, '{{["a"]}}', ["a"]],
    ["ParamsJsonControl", ParamsJsonControl, "{{ ({a: 1}) }}", { a: 1 }],
    ["ParamsStringJsonControl", ParamsStringJsonControl, "{{ 'text' }}", "text"],
  ])("%s evaluates the code part of its text", (_name, Control, text, expected) => {
    const comp = evalAndReduce(new (Control as any)({ value: text }));
    const [fn] = Object.values(comp.getView()) as Array<() => unknown>;
    expect(fn()).toEqual(expected);
    expect(comp.toJsonValue()).toBe(text);
  });

  it("ParamsBooleanControl keeps the switch mode: its text is empty until it is switched to code", () => {
    const plain = evalAndReduce(new ParamsBooleanControl({ value: true } as any));
    expect(plain.getView()).toEqual({});
    expect(plain.toJsonValue()).toBe(true);
    const code = evalAndReduce(new ParamsBooleanControl({ value: "{{1>0}}" } as any));
    expect(Object.keys(code.getView())).toEqual(["1>0"]);
    expect(code.toJsonValue()).toBe("{{1>0}}");
  });

  it("ParamsPositiveNumberControl clamps negative and unreadable numbers to zero", () => {
    const view = (value: string) => evalAndReduce(new ParamsPositiveNumberControl({ value } as any)).children.text.getView();
    expect(view("7")).toBe(7);
    expect(view("-5")).toBe(0);
    expect(view("abc")).toBe(0);
    expect(view("0")).toBe(0);
  });

  it("paramsMillisecondsControl converts the text to milliseconds in its own text control", () => {
    const Control = paramsMillisecondsControl({ left: 0, right: 100_000, unit: "ms" });
    const comp = evalAndReduce(new Control({ value: "2s" } as any));
    expect(comp.children.text.getView()).toBe(2000);
  });
});

describe("CodeTextControl", () => {
  it("views the stored text, empty by default", () => {
    expect(buildComp(CodeTextControl, null as any).getView()).toBe("");
    expect(buildComp(CodeTextControl, "return 1" as any).getView()).toBe("return 1");
  });

  it("draws the stored text in a code editor with its label, and stores an edit after the typing delay", async () => {
    const host = renderControl(CodeTextControl, "alpha", (comp) => comp.propertyView({ label: "Script" }), {
      editorState: { nameAndExposingInfo: () => ({}) },
    });

    expect(screen.getByText("Script")).toBeInTheDocument();
    const [editor] = await findCodeEditors(1);
    expect(editorText(editor)).toBe("alpha");
    replaceEditorText(editor, "beta");

    await waitFor(() => expect(host.comp().getView()).toBe("beta"), { timeout: 3000 });
  });

  it("draws the bare editor without the property chrome", async () => {
    renderControl(CodeTextControl, "gamma", (comp) => comp.editorView({}), { editorState: { nameAndExposingInfo: () => ({}) } });
    const [editor] = await findCodeEditors(1);
    expect(editorText(editor)).toBe("gamma");
  });

  it("offers the names of the app to the editor when auto-completion is on", async () => {
    const nameAndExposingInfo = jest.fn(() => ({}));
    renderControl(
      CodeTextControl,
      "x",
      (comp) => comp.editorView({ enableExposingDataAutoCompletion: true } as any),
      { editorState: { nameAndExposingInfo } }
    );
    await findCodeEditors(1);
    expect(nameAndExposingInfo).toHaveBeenCalled();
  });

  it("has no generic property view", () => {
    expect(() => buildComp(CodeTextControl, null as any).getPropertyView()).toThrow("Method not implemented.");
  });
});
