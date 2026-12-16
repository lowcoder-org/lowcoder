import { CompInfo } from "comps/editorState";
import { checkCursorInBinding, transformCompInfoIntoRecord } from "./codeEditorUtils";
import { contextFor } from "test/codeEditor/codeEditor.test.helpers";

// the cursor is the `|` in the text
function inBinding(docWithCursor: string, isFunction?: boolean) {
  return checkCursorInBinding(contextFor(docWithCursor).context, isFunction);
}

describe("checkCursorInBinding", () => {
  it("is true everywhere for a Function editor, whatever the text", () => {
    expect(inBinding("plain text|", true)).toBe(true);
    expect(inBinding("", true)).toBe(true);
  });

  it("is false in plain text and in an empty document", () => {
    expect(inBinding("abc|")).toBe(false);
    expect(inBinding("|")).toBe(false);
    expect(inBinding("|abc {{x}}")).toBe(false);
  });

  it("is true inside an open binding, right after the opening braces", () => {
    expect(inBinding("{{|")).toBe(true);
    expect(inBinding("{{ab|")).toBe(true);
    expect(inBinding("abc {{a|")).toBe(true);
  });

  it("is false between the braces' characters, before the binding starts", () => {
    expect(inBinding("{|{")).toBe(false);
    expect(inBinding("abc |{{x}}")).toBe(false);
    expect(inBinding("abc {|{x}}")).toBe(false);
  });

  it("is true inside a closed binding and on its closing braces boundary", () => {
    expect(inBinding("{{a|b}}")).toBe(true);
    expect(inBinding("{{ab|}}")).toBe(true);
  });

  it("is false after a closed binding", () => {
    expect(inBinding("{{a}}|")).toBe(false);
    expect(inBinding("{{a}} tail|")).toBe(false);
  });

  it("is true again inside a second binding after the first one was closed", () => {
    expect(inBinding("{{a}} and {{b|")).toBe(true);
    expect(inBinding("{{a}} and {{b|}} z")).toBe(true);
  });

  it("is false between two bindings", () => {
    expect(inBinding("{{a}} mid| {{b}}")).toBe(false);
  });

  it("only looks at the text before the cursor, so a later closing brace does not matter", () => {
    expect(inBinding("{{a|}} x {{b}}")).toBe(true);
  });
});

describe("transformCompInfoIntoRecord", () => {
  const info = (name: string, data: Record<string, unknown>): CompInfo => ({ name, type: "x", data, dataDesc: {} });

  it("maps component names to their exposed data", () => {
    const input1 = { value: "a" };
    const table1 = { data: [1] };
    const record = transformCompInfoIntoRecord([info("input1", input1), info("table1", table1)]);
    expect(record).toEqual({ input1, table1 });
    expect(record.input1).toBe(input1);
  });

  it("is empty for no components and keeps the last of two components with the same name", () => {
    expect(transformCompInfoIntoRecord([])).toEqual({});
    expect(transformCompInfoIntoRecord([info("a", { v: 1 }), info("a", { v: 2 })])).toEqual({ a: { v: 2 } });
  });
});
