import { render } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { keyValueControl } from "./keyValueControl";
import { ContextJsonControl } from "./contextCodeControl";
import { ParamsPositiveNumberControl, ParamsStringControl } from "./paramsControl";
import SimpleStringControl from "./simpleStringControl";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";

const NO_TYPES = [] as const;

describe("params and context controls report their text edits to the parent's dispatch", () => {
  it.each([
    ["ParamsStringControl", ParamsStringControl],
    ["ContextJsonControl", ContextJsonControl],
  ])("%s wraps an action of its text child in a child action", (_name, Control: any) => {
    const dispatch = jest.fn();
    const comp = new Control({ value: "a", dispatch });
    comp.children.text.dispatchChangeValueAction("b");
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject({ path: ["text"], value: "b" });
  });

  it.each([
    ["ParamsStringControl", ParamsStringControl],
    ["ContextJsonControl", ContextJsonControl],
  ])("%s without a parent dispatch drops the edit without failing", (_name, Control: any) => {
    const comp = new Control({ value: "a" });
    expect(() => comp.children.text.dispatchChangeValueAction("b")).not.toThrow();
  });
});

describe("ParamsPositiveNumberControl", () => {
  const build = (value: string) => evalAndReduce(new ParamsPositiveNumberControl({ value } as any));

  // the number the inner code control makes of the text
  it.each([
    ["{{5}}", 5],
    ["{{-5}}", 0],
    ["{{0}}", 0],
    ["7", 7],
    ["-7", 0],
    ["{{'7'}}", 7],
    ["{{'-7'}}", 0],
    ["{{'abc'}}", 0],
  ])("its number control makes %s into %s", (text, expected) => {
    expect(build(text).children.text.getView()).toBe(expected);
  });

  it("precondition: the params view hands over the evaluated expression under its source text", () => {
    expect(Object.keys(build("{{-5}}").getView())).toEqual(["-5"]);
    expect(build("{{5}}").getView()["5"]()).toBe(5);
  });

  // COV-DEF-266: ParamsPositiveNumberControl.getView() hands over the raw expression value, so a negative number is not made 0 (plans/coverage-defects.md)
  it.failing("COV-DEF-266: a negative expression is made 0 in the params view, as the control's own number is", () => {
    const view = build("{{-5}}").getView();
    // the entry is there and callable (the precondition above); only its value is in question
    expect(typeof view["-5"]).toBe("function");
    expect(view["-5"]()).toBe(0);
  });
});

describe("SimpleStringControl", () => {
  it("is empty when it has no value", () => {
    expect(new SimpleStringControl({} as any).getView()).toBe("");
  });
});

describe("keyValueControl defaults and layout", () => {
  it("the pair has no type unless it is asked for, and is made of code editors unless told otherwise", () => {
    const Pair = keyValueControl(undefined as any, NO_TYPES as any);
    const comp = evalAndReduce(new Pair({ value: { key: "{{1+1}}", value: "v" } } as any));
    expect(Object.keys(comp.getView())).toEqual(["key", "value"]);
    // params controls: the view of a key is the evaluated expressions of its text
    expect(Object.keys(comp.getView().key)).toEqual(["1+1"]);
  });

  it("the builder's own property view is empty", () => {
    const Pair = keyValueControl(false, NO_TYPES as any);
    const { container } = render(<>{new Pair({}).getPropertyView()}</>);
    expect(container).toBeEmptyDOMElement();
  });

  it("the key and value columns take the widths the caller gives, and share the row without them", async () => {
    const Pair = keyValueControl(false, NO_TYPES as any);
    const sized = renderControl(Pair, { key: "k", value: "v" }, (comp) =>
      comp.propertyView({ keyFlexBasics: 120, valueFlexBasics: 240 })
    );
    const [first] = await findCodeEditors(2);
    const basis = (editor: HTMLElement, level: number) => {
      let el: HTMLElement = editor;
      for (let i = 0; i < level; i++) el = el.parentElement as HTMLElement;
      return getComputedStyle(el).flexBasis;
    };
    const columns = Array.from(document.querySelectorAll<HTMLElement>("div")).filter((d) => getComputedStyle(d).flexBasis);
    expect(columns.map((c) => getComputedStyle(c).flexBasis)).toEqual(expect.arrayContaining(["120px", "240px"]));
    expect(basis(first, 0)).toBeDefined();
    sized.view.unmount();

    renderControl(Pair, { key: "k", value: "v" }, (comp) => comp.propertyView({}));
    await findCodeEditors(2);
    const shared = Array.from(document.querySelectorAll<HTMLElement>("div")).map((d) => getComputedStyle(d).flexBasis);
    expect(shared).toEqual(expect.arrayContaining(["0%"]));
    expect(shared).not.toContain("120px");
  });
});
