import { screen, waitFor, cleanup } from "@testing-library/react";
import { renameAction } from "lowcoder-core";
import { evalAndReduce } from "comps/utils";
import { trans } from "i18n";
import { editorText, findCodeEditors, renderControl, replaceEditorText } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  ArrayControl,
  ArrayNumberControl,
  ArrayOrJSONObjectControl,
  ArrayStringControl,
  ArrayStringOrNumberControl,
  ArrowControl,
  BoolCodeControl,
  codeControl,
  ColorCodeControl,
  ColorOrBoolCodeControl,
  CSSCodeControl,
  CustomRuleControl,
  FunctionControl,
  HeightOrBoolCodeControl,
  jsonArrayControl,
  jsonControl,
  JSONObjectArrayControl,
  JSONObjectControl,
  jsonObjectControl,
  jsonValueControl,
  JSONValueControl,
  MaskControl,
  NumberControl,
  NumberOrJSONObjectArrayControl,
  ObjectControl,
  RadiusControl,
  RangeControl,
  RegexControl,
  stringUnionControl,
  StringControl,
  StringOrJSONObjectControl,
  StringOrNumberControl,
  TransformerCodeControl,
} from "./codeControl";

const evaluate = (Control: any, text: string) => {
  const comp = evalAndReduce(new Control({ value: text }));
  const valueAndMsg = comp.getValueAndMsg();
  return { comp, view: comp.getView(), error: valueAndMsg.hasError() ? String(valueAndMsg.msg) : undefined };
};

describe("what a code control makes of its text", () => {
  it.each([
    ["StringControl", StringControl, "a{{1+1}}b", "a2b"],
    ["StringControl", StringControl, "{{[1,2]}}", "[1,2]"],
    ["StringControl", StringControl, "{{ ({a:1}) }}", '{"a":1}'],
    ["StringControl", StringControl, "{{null}}", ""],
    ["StringControl", StringControl, "{{undefined}}", ""],
    ["StringControl", StringControl, "", ""],
    ["NumberControl", NumberControl, "{{1+1}}", 2],
    ["NumberControl", NumberControl, "12", 12],
    ["NumberControl", NumberControl, "{{'7'}}", 7],
    ["NumberControl", NumberControl, "abc", 0],
    ["NumberControl", NumberControl, "", 0],
    ["StringOrNumberControl", StringOrNumberControl, "5", "5"],
    ["StringOrNumberControl", StringOrNumberControl, "{{5}}", 5],
    ["BoolCodeControl", BoolCodeControl, "true", true],
    ["BoolCodeControl", BoolCodeControl, "false", false],
    ["BoolCodeControl", BoolCodeControl, "{{1}}", true],
    ["BoolCodeControl", BoolCodeControl, "{{0}}", false],
    ["BoolCodeControl", BoolCodeControl, "", false],
    ["ArrayStringControl", ArrayStringControl, "[1,2]", ["1", "2"]],
    ["ArrayStringControl", ArrayStringControl, '["a"]', ["a"]],
    ["ArrayStringControl", ArrayStringControl, "{{[1,2]}}", ["1", "2"]],
    ["ArrayStringControl", ArrayStringControl, "", []],
    ["ArrayNumberControl", ArrayNumberControl, '["3", 4]', [3, 4]],
    ["ArrayStringOrNumberControl", ArrayStringOrNumberControl, '[1,"a"]', [1, "a"]],
    ["JSONObjectArrayControl", JSONObjectArrayControl, '[{"a":1}]', [{ a: 1 }]],
    ["NumberOrJSONObjectArrayControl", NumberOrJSONObjectArrayControl, "3", 3],
    ["NumberOrJSONObjectArrayControl", NumberOrJSONObjectArrayControl, '[{"a":1}]', [{ a: 1 }]],
    ["StringOrJSONObjectControl", StringOrJSONObjectControl, '{"a":1}', { a: 1 }],
    ["StringOrJSONObjectControl", StringOrJSONObjectControl, "hello", "hello"],
    ["ArrayControl", ArrayControl, "[1,2]", [1, 2]],
    ["JSONObjectControl", JSONObjectControl, '{"a":1}', { a: 1 }],
    ["JSONObjectControl", JSONObjectControl, "{{ ({b:2}) }}", { b: 2 }],
    ["JSONValueControl", JSONValueControl, "[1]", [1]],
    ["JSONValueControl", JSONValueControl, "x", "x"],
    ["JSONValueControl", JSONValueControl, "null", null],
    ["ObjectControl", ObjectControl, '{"a":1}', { a: 1 }],
    ["ArrayOrJSONObjectControl", ArrayOrJSONObjectControl, "[1]", [1]],
    ["ArrayOrJSONObjectControl", ArrayOrJSONObjectControl, '{"a":1}', { a: 1 }],
    ["ColorCodeControl", ColorCodeControl, "", ""],
    ["ColorCodeControl", ColorCodeControl, "red", "#FF0000"],
    ["ColorCodeControl", ColorCodeControl, "#abc", "#AABBCC"],
    ["ColorCodeControl", ColorCodeControl, "{{'blue'}}", "#0000FF"],
    ["ColorCodeControl", ColorCodeControl, "primary", "primary"],
    ["ColorCodeControl", ColorCodeControl, "linear-gradient(90deg, #fff 0%, #000 100%)", "linear-gradient(90deg, #fff 0%, #000 100%)"],
    ["ColorOrBoolCodeControl", ColorOrBoolCodeControl, "true", "red"],
    ["ColorOrBoolCodeControl", ColorOrBoolCodeControl, "false", ""],
    ["ColorOrBoolCodeControl", ColorOrBoolCodeControl, "", ""],
    ["ColorOrBoolCodeControl", ColorOrBoolCodeControl, "red", "#FF0000"],
    ["ColorOrBoolCodeControl", ColorOrBoolCodeControl, "canvas", "canvas"],
    ["ColorOrBoolCodeControl", ColorOrBoolCodeControl, "linear-gradient(0deg, #fff 0%, #000 100%)", "linear-gradient(0deg, #fff 0%, #000 100%)"],
    ["RadiusControl", RadiusControl, "", ""],
    ["RadiusControl", RadiusControl, "4", "4"],
    ["RadiusControl", RadiusControl, "4px", "4px"],
    ["RadiusControl", RadiusControl, "50%", "50%"],
    ["HeightOrBoolCodeControl", HeightOrBoolCodeControl, "true", "40px"],
    ["HeightOrBoolCodeControl", HeightOrBoolCodeControl, "false", ""],
    ["HeightOrBoolCodeControl", HeightOrBoolCodeControl, "", ""],
    ["HeightOrBoolCodeControl", HeightOrBoolCodeControl, "100%", "100%"],
    ["HeightOrBoolCodeControl", HeightOrBoolCodeControl, "12", "12"],
    ["CSSCodeControl", CSSCodeControl, "color: red", "color: red"],
    ["MaskControl", MaskControl, "true", true],
    ["MaskControl", MaskControl, "false", false],
    ["MaskControl", MaskControl, "", undefined],
    ["MaskControl", MaskControl, '{"color":"red"}', { color: "red" }],
    ["ArrowControl", ArrowControl, "true", true],
    ["ArrowControl", ArrowControl, '{"pointAtCenter":true}', { pointAtCenter: true }],
    ["stringUnionControl", stringUnionControl(["a", "b"] as const, "a"), "b", "b"],
    ["stringUnionControl", stringUnionControl(["a", "b"] as const, "a"), "z", "a"],
    ["stringUnionControl", stringUnionControl(["a", "b"] as const, "a"), "{{'b'}}", "b"],
  ])("%s turns %j into %j", (_name, Control, text, expected) => {
    const { view, error } = evaluate(Control, text);
    expect(error).toBeUndefined();
    expect(view).toEqual(expected);
  });

  it.each([
    ["ArrayStringControl", ArrayStringControl, "x", [], 'Type "Array" is required'],
    ["ArrayControl", ArrayControl, "{}", [], 'Type "Array" is required'],
    ["JSONObjectArrayControl", JSONObjectArrayControl, "[1]", [], 'Type "JSON Object" is required'],
    ["JSONObjectControl", JSONObjectControl, "[1]", {}, 'Type "JSON Object" is required'],
    ["JSONObjectControl", JSONObjectControl, "x", {}, 'Type "JSON Object" is required'],
    ["StringOrJSONObjectControl", StringOrJSONObjectControl, "[1]", "", 'Type "JSON Object" is required'],
    ["ObjectControl", ObjectControl, "[1]", {}, 'Type "Object" is required'],
    ["ArrayOrJSONObjectControl", ArrayOrJSONObjectControl, "3", {}, 'Type "JSON Object" is required'],
    ["ColorCodeControl", ColorCodeControl, "nope", "", "the argument must be type CSS color"],
    ["ColorOrBoolCodeControl", ColorOrBoolCodeControl, "x", "", "the argument must be type CSS color or Boolean"],
    ["RadiusControl", RadiusControl, "4em", "", "a number of pixels (4px), or a percent (50%)"],
    ["RadiusControl", RadiusControl, "-1", "", "a number of pixels (4px), or a percent (50%)"],
    ["HeightOrBoolCodeControl", HeightOrBoolCodeControl, "abc", "", "a number of pixels (4px), or a percent (50%)"],
    ["RegexControl", RegexControl, "[", undefined, "Unterminated character class"],
    ["RegexControl", RegexControl, "{{5}}", undefined, "must be a valid JavaScript regular expression"],
  ])("%s reports an error for %j and views %j", (_name, Control, text, fallback, snippet) => {
    const { view, error } = evaluate(Control, text);
    expect(error).toContain(snippet);
    if (fallback !== undefined) {
      expect(view).toEqual(fallback);
    }
  });

  describe("ranges", () => {
    it("closed range accepts both ends and falls back to the default for an empty text", () => {
      const Closed = RangeControl.closed(0, 10, 5);
      expect(evaluate(Closed, "").view).toBe(5);
      expect(evaluate(Closed, "7").view).toBe(7);
      expect(evaluate(Closed, "0").view).toBe(0);
      expect(evaluate(Closed, "10").view).toBe(10);
    });

    it("closed range refuses numbers outside, with the bounds in the message, and keeps the default", () => {
      const Closed = RangeControl.closed(0, 10, 5);
      for (const text of ["11", "-1"]) {
        const result = evaluate(Closed, text);
        expect(result.view).toBe(5);
        expect(result.error).toContain("Value must >= 0 and <= 10");
        expect(result.error).toContain(`Current value: "${text}"`);
      }
    });

    it("open-closed range refuses its left end but takes its right end", () => {
      const OpenClosed = RangeControl.openClosed(0, 10, 5);
      const zero = evaluate(OpenClosed, "0");
      expect(zero.view).toBe(5);
      expect(zero.error).toContain("Value must > 0 and <= 10");
      expect(evaluate(OpenClosed, "10").view).toBe(10);
      expect(evaluate(OpenClosed, "0.1").view).toBe(0.1);
      expect(evaluate(OpenClosed, "").view).toBe(5);
    });

    it("defaults to the range's own zero when no default is given", () => {
      expect(evaluate(RangeControl.closed(0, 10), "").view).toBe(0);
    });
  });

  describe("regular expressions", () => {
    it("anchors a text at both ends, ignores a leading caret, and takes everything for an empty text", () => {
      expect((evaluate(RegexControl, "abc").view as RegExp).source).toBe("^abc$");
      expect((evaluate(RegexControl, "^abc").view as RegExp).source).toBe("^abc$");
      expect((evaluate(RegexControl, "").view as RegExp).source).toBe("^.*$");
    });

    it("keeps a regular expression value as it is", () => {
      const view = evaluate(RegexControl, "{{/a+/i}}").view as RegExp;
      expect(view).toBeInstanceOf(RegExp);
      expect(view.source).toBe("a+");
      expect(view.flags).toBe("i");
    });
  });

  describe("functions", () => {
    it("FunctionControl runs the text as a function body", () => {
      const view = evaluate(FunctionControl, "return 1 + 1").view as () => unknown;
      expect(typeof view).toBe("function");
      expect(view()).toBe(2);
    });

    it("FunctionControl falls back to a function that does nothing for text that is not code", () => {
      const view = evaluate(FunctionControl, "").view as () => unknown;
      expect(view()).toBeUndefined();
    });

    it("TransformerCodeControl views the value its function returns", () => {
      expect(evaluate(TransformerCodeControl, "return 5").view).toBe(5);
      expect(evaluate(TransformerCodeControl, "return [1]").view).toEqual([1]);
      expect(evaluate(TransformerCodeControl, "").view).toBeUndefined();
    });
  });

  // COV-DEF-262: the mask and arrow controls call string methods on the value of a code part (plans/coverage-defects.md)
  it("takes the mask and arrow settings as text (fix-agnostic precondition)", () => {
    expect(evaluate(MaskControl, "true").view).toBe(true);
    expect(evaluate(ArrowControl, '{"pointAtCenter":true}').view).toEqual({ pointAtCenter: true });
  });

  describe("COV-DEF-262 code parts in mask and arrow settings", () => {
    // evaluated here, outside the inverted tests
    let mask: ReturnType<typeof evaluate>;
    let arrow: ReturnType<typeof evaluate>;
    beforeEach(() => {
      mask = evaluate(MaskControl, "{{ 1 > 0 }}");
      arrow = evaluate(ArrowControl, "{{ ({ pointAtCenter: true }) }}");
    });

    it("precondition: the same expressions evaluate in a control that takes any value", () => {
      expect(evaluate(BoolCodeControl, "{{ 1 > 0 }}").view).toBe(true);
      expect(evaluate(JSONObjectControl, "{{ ({ pointAtCenter: true }) }}").view).toEqual({ pointAtCenter: true });
    });

    it.failing("COV-DEF-262 MaskControl takes the boolean result of a code part", () => {
      expect(mask.error).toBeUndefined();
      expect(mask.view).toBe(true);
    });

    it.failing("COV-DEF-262 ArrowControl takes the object result of a code part", () => {
      expect(arrow.error).toBeUndefined();
      expect(arrow.view).toEqual({ pointAtCenter: true });
    });
  });

  it("ArrowControl refuses an object without pointAtCenter", () => {
    expect(evaluate(ArrowControl, '{"x":1}').error).toContain("Object or Boolean");
  });
});

describe("controls with a default", () => {
  it("jsonObjectControl, jsonValueControl and jsonControl start at their default, written as formatted JSON", () => {
    const withObject = evalAndReduce(new (jsonObjectControl({ a: 1 }))({} as any));
    expect(withObject.getView()).toEqual({ a: 1 });
    expect(withObject.toJsonValue()).toBe(JSON.stringify({ a: 1 }, null, 2));
    const withValue = evalAndReduce(new (jsonValueControl([1, 2]))({} as any));
    expect(withValue.getView()).toEqual([1, 2]);
    const generic = evalAndReduce(new (jsonControl((value) => Number(value) as any, 7))({} as any));
    expect(generic.getView()).toBe(7);
    expect(evalAndReduce(new (jsonControl((value) => String(value) as any))({ value: "x" } as any)).getView()).toBe("x");
  });

  it("the control without a default is the plain control", () => {
    expect(jsonObjectControl()).toBe(JSONObjectControl);
    expect(jsonValueControl()).toBe(JSONValueControl);
  });

  it("jsonArrayControl with a default is an array-of-objects control", () => {
    const comp = evalAndReduce(new (jsonArrayControl([{ a: 1 }]))({} as any));
    expect(comp.getView()).toEqual([{ a: 1 }]);
  });

  // COV-DEF-263: jsonArrayControl without a default returns the object control (plans/coverage-defects.md)
  describe("COV-DEF-263 jsonArrayControl without a default", () => {
    const ARRAY_TEXT = '[{"a":1}]';
    let withoutDefault: ReturnType<typeof evaluate>;
    beforeEach(() => {
      withoutDefault = evaluate(jsonArrayControl(), ARRAY_TEXT);
    });

    it("precondition: an array-of-objects control with a default takes the same text", () => {
      const { view, error } = evaluate(jsonArrayControl([{ b: 2 }]), ARRAY_TEXT);
      expect(error).toBeUndefined();
      expect(view).toEqual([{ a: 1 }]);
    });

    it.failing("COV-DEF-263 jsonArrayControl without a default takes an array of objects", () => {
      expect(withoutDefault.error).toBeUndefined();
      expect(withoutDefault.view).toEqual([{ a: 1 }]);
    });
  });

  it("CustomRuleControl shows the custom-rule label and tooltip, which the caller can override", async () => {
    renderControl(CustomRuleControl, "", (comp) => comp.propertyView({}));
    expect(screen.getByText(trans("prop.customRule"))).toBeInTheDocument();
    await findCodeEditors(1);
    cleanup();

    renderControl(CustomRuleControl, "", (comp) => comp.propertyView({ label: "Own label" }));
    expect(screen.getByText("Own label")).toBeInTheDocument();
    expect(screen.queryByText(trans("prop.customRule"))).toBeNull();
  });
});

describe("the state of a code control", () => {
  const Plain = codeControl<string>((value) => String(value), { defaultCode: "start", defaultValue: "fallback" });

  it("starts from the default code when it has no value, and saves nothing special for it", () => {
    const comp = new Plain({} as any);
    expect(comp.unevaledValue).toBe("start");
    expect(comp.toJsonValue()).toBe("start");
    expect(comp.IGNORABLE_DEFAULT_VALUE).toBeUndefined();
    expect(new StringControl({} as any).IGNORABLE_DEFAULT_VALUE).toBe("");
  });

  it("makes a new instance for a new text, keeping the dispatch", () => {
    const dispatch = jest.fn();
    const comp = new StringControl({ value: "a", dispatch } as any);
    const changed = comp.reduce(comp.changeValueAction("b"));
    expect(changed).not.toBe(comp);
    expect(changed.unevaledValue).toBe("b");
    expect(changed.dispatch).toBe(dispatch);
  });

  it("keeps the same instance when an evaluation brings the value it already has", () => {
    const comp = evalAndReduce(new StringControl({ value: "a{{1}}" } as any));
    expect(evalAndReduce(comp)).toBe(comp);
  });

  it("follows the rename of a component that its code refers to", () => {
    const comp = new StringControl({ value: "{{button1.value}} and {{button10.value}}" } as any);
    const renamed = comp.reduce(renameAction("button1", "ok"));
    expect(renamed.unevaledValue).toBe("{{ok.value}} and {{button10.value}}");
    const untouched = comp.reduce(renameAction("other", "x"));
    expect(untouched).toBe(comp);
  });

  it("follows the rename inside a function body too", () => {
    const comp = new FunctionControl({ value: "return button1.value" } as any);
    const renamed = comp.reduce(renameAction("button1", "ok"));
    expect(renamed.unevaledValue).toBe("return ok.value");
  });

  it("ignores actions that are not its own", () => {
    const comp = new StringControl({ value: "a" } as any);
    expect(comp.reduce({ type: "unrelated" } as any)).toBe(comp);
  });

  it("moves to another dispatch and edits through it from then on", async () => {
    const first = jest.fn();
    const second = jest.fn();
    const comp = new StringControl({ value: "a", dispatch: first } as any).changeDispatch(second);
    expect(comp.dispatch).toBe(second);
    comp.dispatchChangeValueAction("b");
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });
});

describe("the editor of a code control", () => {
  it("edits the stored text, and keeps editing after the control has been replaced by a new instance", async () => {
    const host = renderControl(StringControl, "a", (comp) => comp.propertyView({ label: "Text" }), {
      editorState: { nameAndExposingInfo: () => ({}) },
    });
    const [editor] = await findCodeEditors(1);

    replaceEditorText(editor, "b");
    await waitFor(() => expect(host.comp().unevaledValue).toBe("b"), { timeout: 3000 });
    replaceEditorText((await findCodeEditors(1))[0], "c");
    await waitFor(() => expect(host.comp().unevaledValue).toBe("c"), { timeout: 3000 });
    expect(editorText((await findCodeEditors(1))[0])).toBe("c");
  });

  it("lays a short single-line text out beside its label and a long or multi-line text below it", async () => {
    const directionOf = (label: string) => {
      const wrapper = screen.getByText(label).closest(".tooltipLabel")!.parentElement!.parentElement as HTMLElement;
      return getComputedStyle(wrapper).flexDirection;
    };
    const state = { editorState: { nameAndExposingInfo: () => ({}) } };

    renderControl(StringControl, "short", (comp) => comp.propertyView({ label: "Short" }), state);
    await findCodeEditors(1);
    expect(directionOf("Short")).toBe("row");
    cleanup();

    renderControl(StringControl, "a text that is longer than sixteen", (comp) => comp.propertyView({ label: "Long" }), state);
    await findCodeEditors(1);
    expect(directionOf("Long")).toBe("column");
    cleanup();

    renderControl(StringControl, "line1\nline2", (comp) => comp.propertyView({ label: "Lines" }), state);
    await findCodeEditors(1);
    expect(directionOf("Lines")).toBe("column");
    cleanup();

    renderControl(StringControl, "a text that is longer than sixteen", (comp) => comp.propertyView({ label: "Bottom", placement: "bottom" }), state);
    await findCodeEditors(1);
    expect(directionOf("Bottom")).toBe("row");
    cleanup();

    renderControl(StringControl, "short", (comp) => comp.propertyView({ label: "Forced", layout: "vertical" }), state);
    await findCodeEditors(1);
    expect(directionOf("Forced")).toBe("column");
  });

  it.each([
    ["a{{1+1}}b", StringControl, "string", '"a2b"'],
    ["{{1+1}}", NumberControl, "number", "2"],
    ["[1,2]", ArrayControl, "Array(2)", "[1,2]"],
    ['{"a":1,"b":2}', JSONObjectControl, "JSON(2 keys)", '{"a":1,"b":2}'],
    ["a+", RegexControl, "RegExp", "/^a+$/"],
    ["5", RangeControl.closed(0, 10), "number[0, 10]", "5"],
    ["red", ColorCodeControl, "CSS Color", '"red" → "#FF0000"'],
    ["{{1}}", BoolCodeControl, "boolean", "1 → true"],
  ])("shows what %j makes of %s in the card under the focused editor", async (text, Control, title, content) => {
    const user = setupUser();
    renderControl(Control as any, text, (comp: any) => comp.propertyView({ label: "Value" }), {
      editorState: { nameAndExposingInfo: () => ({}) },
    });
    const [editor] = await findCodeEditors(1);

    await user.click(editor.querySelector(".cm-content")!);

    const card = await screen.findByRole("alert");
    expect(card.textContent).toContain(title);
    await waitFor(() => expect(document.body.textContent).toContain(content));
  });

  it("shows the error of a text the control cannot take in the card", async () => {
    const user = setupUser();
    renderControl(RangeControl.closed(0, 10), "50", (comp: any) => comp.propertyView({ label: "Value" }), {
      editorState: { nameAndExposingInfo: () => ({}) },
    });
    const [editor] = await findCodeEditors(1);

    await user.click(editor.querySelector(".cm-content")!);

    await waitFor(() => expect(document.body.textContent).toContain("Value must >= 0 and <= 10"));
  });
});
