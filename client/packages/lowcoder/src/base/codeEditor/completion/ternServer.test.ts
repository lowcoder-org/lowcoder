import { AutocompleteDataType, getDataType, TernServer } from "./ternServer";
import { contextFor, labelsOf, optionNamed, syncResult } from "test/codeEditor/codeEditor.test.helpers";

function complete(docWithCursor: string, isFunction?: boolean) {
  const server = new TernServer();
  server.setIsFunction(isFunction);
  const { context } = contextFor(docWithCursor);
  const result = syncResult(server.completionSource(context));
  console.log("[ternServer]", JSON.stringify(docWithCursor), "isFunction", isFunction, "->", labelsOf(result).slice(0, 6));
  return result;
}

describe("getDataType", () => {
  it.each([
    ["?", AutocompleteDataType.UNKNOWN],
    ["number", AutocompleteDataType.NUMBER],
    ["string", AutocompleteDataType.STRING],
    ["bool", AutocompleteDataType.BOOLEAN],
    ["array", AutocompleteDataType.ARRAY],
    ["fn(a: number) -> string", AutocompleteDataType.FUNCTION],
    ["[number]", AutocompleteDataType.ARRAY],
    ["Date", AutocompleteDataType.OBJECT],
    ["", AutocompleteDataType.OBJECT],
  ])("maps the tern type %j to %s", (ternType, expected) => {
    expect(getDataType(ternType)).toBe(expected);
  });
});

describe("TernServer", () => {
  it("offers the ECMAScript members of Math after `Math.` inside a binding", () => {
    const result = complete("{{Math.ma");
    expect(result).not.toBeNull();
    const labels = labelsOf(result);
    expect(labels).toEqual(expect.arrayContaining(["max"]));
    expect(result?.from).toBe("{{Math.".length);
    const max = optionNamed(result, "max");
    expect(max.type).toBe(AutocompleteDataType.FUNCTION);
    expect(max.detail).toBe(AutocompleteDataType.FUNCTION);
    expect(max.boost).toBe(-1);
  });

  it("types constants and describes the documentation of an option as a DOM info card", () => {
    const result = complete("{{Math.PI");
    const pi = optionNamed(result, "PI");
    expect(pi.type).toBe(AutocompleteDataType.NUMBER);
    expect(typeof pi.info).toBe("function");
    const dom = (pi.info as (c: unknown) => HTMLElement)(pi);
    expect(dom.querySelector(".hintName")?.textContent).toBe("PI");
    expect(dom.querySelector(".hintType")?.textContent).toBe("number");
    expect(dom.querySelector(".hintDoc")?.textContent).toMatch(/\S/);
  });

  it("gives a keyword, which has no documentation, no info card, and a documented global one", () => {
    const result = complete("{{");
    expect(optionNamed(result, "break").info).toBeUndefined();
    expect(typeof optionNamed(result, "parseInt").info).toBe("function");
  });

  it("completes a global identifier while it is typed in a binding", () => {
    const labels = labelsOf(complete("{{par"));
    expect(labels).toEqual(expect.arrayContaining(["parseInt", "parseFloat"]));
  });

  it("answers nothing outside a binding for a plain string editor", () => {
    expect(complete("Math.ma")).toBeNull();
    expect(complete("abc {{x}} Math.ma")).toBeNull();
  });

  it("completes everywhere for a Function editor (isFunction)", () => {
    const labels = labelsOf(complete("Math.ma", true));
    expect(labels).toContain("max");
  });

  it("answers nothing for a Function editor when no identifier precedes the cursor", () => {
    expect(complete("", true)).toBeNull();
    expect(complete("a + ", true)).toBeNull();
  });

  it("answers nothing in a binding with no word and no opening braces right before the cursor", () => {
    expect(complete("{{ 1 + ")).toBeNull();
  });

  it("offers the globals right after the opening braces", () => {
    const result = complete("{{");
    expect(result).not.toBeNull();
    expect(labelsOf(result)).toContain("Math");
  });

  it("answers nothing when tern finds no completion for the word", () => {
    expect(complete("{{zzzzqqqq")).toBeNull();
    expect(complete("{{Math.zzzzqqqq")).toBeNull();
  });
});
