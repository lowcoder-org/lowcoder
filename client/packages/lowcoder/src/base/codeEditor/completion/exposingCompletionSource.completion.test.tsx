import { EditorView } from "@codemirror/view";
import { Completion, CompletionResult } from "@codemirror/autocomplete";
import { ExposingCompletionSource } from "./exposingCompletionSource";
import { contextFor, labelsOf, mountView, optionNamed, stubRangeGeometry, syncResult } from "test/codeEditor/codeEditor.test.helpers";

const DATA = {
  input1: { value: "abc", text: "t", visible: true, other: 1 },
  table1: { selectedRow: { id: 1 }, data: [1, 2], setData: () => {}, pageSize: 10 },
  text2: "plain",
  "my-key": { inner: 1, "it's": 2, "a\\b": 3 },
  query1: { data: [1], runTime: 5 },
};

function sourceWith(data?: Record<string, unknown>, boost?: Record<string, unknown>, isFunction?: boolean) {
  const source = new ExposingCompletionSource();
  source.data = data;
  source.boostExposingData = boost;
  source.setIsFunction(isFunction);
  return source;
}

function complete(docWithCursor: string, source: ExposingCompletionSource, explicit = false) {
  const { context, state, pos } = contextFor(docWithCursor, { explicit });
  const result = syncResult(source.completionSource(context));
  console.log("[exposingCompletionSource]", JSON.stringify(docWithCursor), "->", labelsOf(result).slice(0, 8));
  return { result, state, pos };
}

describe("ExposingCompletionSource.completionSource", () => {
  it("offers the exposed names inside a binding, filtered by the typed prefix", () => {
    const { result } = complete("{{in", sourceWith(DATA));
    expect(result?.from).toBe(2);
    expect(labelsOf(result)).toContain("input1");
    expect(labelsOf(result)).not.toContain("table1");
  });

  it("offers every name right after the opening braces", () => {
    const { result } = complete("{{", sourceWith(DATA));
    expect(labelsOf(result)).toEqual(expect.arrayContaining(["input1", "table1", "text2", "my-key", "query1"]));
    expect(result?.from).toBe(2);
  });

  it("answers nothing without data", () => {
    expect(complete("{{in", sourceWith(undefined)).result).toBeNull();
  });

  it("answers nothing outside a binding", () => {
    expect(complete("in", sourceWith(DATA)).result).toBeNull();
    expect(complete("{{input1}} in", sourceWith(DATA)).result).toBeNull();
  });

  it("answers nothing inside a binding when no word and no opening braces are before the cursor", () => {
    expect(complete("{{ 1 + ", sourceWith(DATA)).result).toBeNull();
  });

  it("offers every name anywhere for a Function editor, but not without a word and braces", () => {
    expect(labelsOf(complete("in", sourceWith(DATA, undefined, true)).result)).toContain("input1");
    expect(complete("", sourceWith(DATA, undefined, true)).result).toBeNull();
    expect(complete("a + ", sourceWith(DATA, undefined, true)).result).toBeNull();
  });

  it("describes each option by the type of the exposed value", () => {
    const { result } = complete("{{", sourceWith(DATA));
    expect(optionNamed(result, "text2")).toMatchObject({ type: "string", detail: "String" });
    expect(optionNamed(result, "input1")).toMatchObject({ type: "object", detail: "Object" });
    const members = complete("{{table1.", sourceWith(DATA)).result;
    expect(optionNamed(members, "pageSize")).toMatchObject({ type: "number", detail: "Number" });
    expect(optionNamed(members, "data")).toMatchObject({ type: "array", detail: "Array" });
    expect(optionNamed(members, "setData")).toMatchObject({ type: "function", detail: "Function" });
    const input = complete("{{input1.", sourceWith(DATA)).result;
    expect(optionNamed(input, "visible")).toMatchObject({ type: "boolean", detail: "Boolean" });
  });

  it("ranks priority props above plain ones and boosted names above both", () => {
    const members = complete("{{table1.", sourceWith(DATA)).result;
    expect(optionNamed(members, "selectedRow").boost).toBe(3);
    expect(optionNamed(members, "data").boost).toBe(3);
    expect(optionNamed(members, "setData").boost).toBe(2);
    expect(optionNamed(members, "pageSize").boost).toBe(1);
    const top = complete("{{", sourceWith(DATA, { query1: true })).result;
    expect(optionNamed(top, "query1").boost).toBe(20);
    expect(optionNamed(top, "input1").boost).toBe(1);
  });

  it("applies the boost list to the top level only, not to members of the same name", () => {
    const members = complete("{{query1.", sourceWith(DATA, { data: true })).result;
    expect(optionNamed(members, "data").boost).toBe(3);
  });

  it("adds `<name>.<priority prop>` shortcuts for names that hold a priority prop", () => {
    const top = complete("{{", sourceWith(DATA)).result;
    expect(optionNamed(top, "input1.value")).toMatchObject({ boost: 10, detail: "String", type: "string" });
    expect(optionNamed(top, "input1.text").boost).toBe(10);
    expect(optionNamed(top, "table1.selectedRow")).toMatchObject({ type: "object", detail: "Object" });
    expect(optionNamed(top, "table1.data").detail).toBe("Array");
    expect(optionNamed(top, "query1.data").boost).toBe(10);
    expect(labelsOf(top)).not.toContain("input1.other");
    expect(labelsOf(top)).not.toContain("text2.value");
  });

  it("offers the shortcuts only for names that match the typed prefix", () => {
    const top = complete("{{tab", sourceWith(DATA)).result;
    expect(labelsOf(top)).toEqual(expect.arrayContaining(["table1", "table1.selectedRow"]));
    expect(labelsOf(top).some((label) => label.startsWith("input1"))).toBe(false);
  });

  it("skips falsy values when it builds the shortcuts", () => {
    const top = complete("{{", sourceWith({ empty: null, zero: 0, input1: { value: 1 } })).result;
    expect(labelsOf(top)).toContain("input1.value");
    expect(labelsOf(top).filter((label) => label.startsWith("empty.") || label.startsWith("zero."))).toEqual([]);
  });

  it("completes the members of a named object after a dot, starting after the dot", () => {
    const { result } = complete("{{input1.va", sourceWith(DATA));
    expect(result?.from).toBe("{{input1.".length);
    expect(labelsOf(result)).toEqual(["value"]);
  });

  it("completes the members of an object reached through an index", () => {
    const { result } = complete("{{list[1].na", sourceWith({ list: [{ id: 0 }, { name: "n", nick: "k" }] }));
    expect(labelsOf(result)).toEqual(["name"]);
    expect(result?.from).toBe("{{list[1].".length);
  });

  it("answers nothing after a dot when the left side is not an object", () => {
    expect(complete("{{text2.", sourceWith(DATA)).result).toBeNull();
    expect(complete("{{unknown.", sourceWith(DATA)).result).toBeNull();
    expect(complete("{{table1.data.", sourceWith(DATA)).result).toBeNull();
  });

  it("leaves the apply function unset for top-level names, which insert as typed", () => {
    const top = complete("{{", sourceWith(DATA)).result;
    expect(optionNamed(top, "input1").apply).toBeUndefined();
    expect(typeof optionNamed(complete("{{input1.", sourceWith(DATA)).result, "value").apply).toBe("function");
  });
});

describe("ExposingCompletionSource apply", () => {
  function applyOption(doc: string, label: string, data: Record<string, unknown>): string {
    stubRangeGeometry();
    const source = sourceWith(data);
    const { result, pos } = complete(doc, source);
    const option = optionNamed(result as CompletionResult, label);
    const { view, destroy } = mountView(doc, []);
    try {
      expect(typeof option.apply).toBe("function");
      (option.apply as (v: EditorView, c: Completion, from: number, to: number) => void)(view, option, (result as CompletionResult).from, pos);
      return view.state.doc.toString();
    } finally {
      destroy();
    }
  }

  it("keeps the dot for a member that is a plain identifier", () => {
    expect(applyOption("{{my.inn", "inner", { my: { inner: 1 } })).toBe("{{my.inner");
  });

  it("rewrites the dot access to a quoted index for a key that is not an identifier", () => {
    expect(applyOption("{{rec.na", "name-x", { rec: { "name-x": 1 } })).toBe("{{rec['name-x']");
  });

  it("escapes quotes and backslashes of the key in the quoted index", () => {
    expect(applyOption("{{rec.", "it's", { rec: { "it's": 1 } })).toBe("{{rec['it\\'s']");
    expect(applyOption("{{rec.", "a\\b", { rec: { "a\\b": 1 } })).toBe("{{rec['a\\\\b']");
  });

  it("replaces only the typed prefix of the member", () => {
    expect(applyOption("{{rec.na", "name", { rec: { name: 1 } })).toBe("{{rec.name");
  });
});
