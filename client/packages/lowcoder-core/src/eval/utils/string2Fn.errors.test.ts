import { ValueAndMsg } from "../types/valueAndMsg";
import { evalDefault, evalFunction, evalFunctionResult, evalJson, string2Fn } from "./string2Fn";

describe("evalDefault: failures of a segment", () => {
  it("reports the error of a throwing segment and marks that segment as failed", () => {
    const code = "{{ (function(){ throw new Error('boom') })() }}";
    const result = evalDefault(code, {});
    expect(result.value).toBe("");
    expect(result.msg).toBe("Error: boom");
    expect(result.extra?.segments).toEqual([{ value: code, success: false }]);
  });

  it("reports a syntax error", () => {
    const result = evalDefault("{{1+}}", {});
    expect(result.msg).toMatch(/^SyntaxError: /);
    expect(result.extra?.segments).toEqual([{ value: "{{1+}}", success: false }]);
  });

  it("keeps the value of the good segments and reports the first message among several failures", () => {
    const result = evalDefault("a{{ ok }}b{{ throw1() }}c{{ throw2() }}", {
      ok: "OK",
      throw1: () => {
        throw new Error("first");
      },
      throw2: () => {
        throw new Error("second");
      },
    });
    expect(result.msg).toBe("Error: first");
    expect(result.extra?.segments?.map((s: { success: boolean }) => s.success)).toEqual([true, false, false]);
    // failed segments contribute an empty string to the joined text
    expect(result.value).toBe("aOKbc");
  });

  it("a text without dynamic segments has neither message nor segments", () => {
    const result = evalDefault("  plain text ", {});
    expect(result.value).toBe("plain text");
    expect(result.msg).toBeUndefined();
    expect(result.extra).toBeUndefined();
  });

  it("an empty segment evaluates to an empty string and counts as successful", () => {
    const result = evalDefault("{{ }}", {});
    expect(result.value).toBe("");
    expect(result.msg).toBeUndefined();
    expect(result.extra?.segments).toEqual([{ value: "{{ }}", success: true }]);
  });

  it("returns an error result instead of throwing when joining the parts fails", () => {
    const result = evalDefault("a{{sym}}", { sym: Symbol("s") });
    expect(result.value).toBe("");
    expect(result.msg).toBe("TypeError: Cannot convert a Symbol value to a string");
    expect(result.extra).toBeUndefined();
  });

  it("returns the error of a value whose toString throws", () => {
    const result = evalDefault("x{{o}}", {
      o: {
        toString() {
          throw new Error("no text");
        },
      },
    });
    expect(result.value).toBe("");
    expect(result.msg).toBe("Error: no text");
  });
});

describe("evalJson: escaped placeholders", () => {
  it("an escaped placeholder that points at no dynamic segment is not evaluated", () => {
    const outOfRange = evalJson('{ "k": "\\{\\{5\\}\\}" }', {});
    expect(outOfRange.msg).toBeUndefined();
    expect(outOfRange.extra).toBeUndefined();
    expect(outOfRange.value).toEqual({ k: "\\{\\{5\\}\\}" });
    // index 0 exists, but the segment at 0 is plain text
    const plainSegment = evalJson('{ "k": "\\{\\{0\\}\\}" }', {});
    expect(plainSegment.msg).toBeUndefined();
    expect(plainSegment.extra).toBeUndefined();
    expect(plainSegment.value).toEqual({ k: "\\{\\{0\\}\\}" });
  });

  it("an empty text gives an empty value without a message", () => {
    const result = evalJson("", {});
    expect(result.value).toBe("");
    expect(result.msg).toBeUndefined();
  });

  it("a failing segment inside a JSON structure is reported with its segment", () => {
    const result = evalJson("{ a: {{ boom() }} }", {
      boom: () => {
        throw new Error("bad");
      },
    });
    expect(result.msg).toBe("Error: bad");
    expect(result.extra?.segments?.some((s: { success: boolean }) => !s.success)).toBe(true);
  });
});

describe("evalFunction", () => {
  it("calls with the context and merges call arguments over it", () => {
    const fn = evalFunction("return a + b", { a: 1, b: 2 }).value;
    expect(fn()).toBe(3);
    expect(fn({ b: 10 })).toBe(11);
    expect(fn({ c: 5 })).toBe(3);
    // arguments never leak into the next call
    expect(fn()).toBe(3);
  });

  it("wraps a body without a leading return in a function so that return works inside", () => {
    const fn = evalFunction("const x = a * 2; return x + 1", { a: 4 }).value;
    expect(fn()).toBe(9);
  });

  it("produces no message when the code is only compiled lazily", () => {
    expect(evalFunction("this is not javascript", {}).hasError()).toBe(false);
  });

  it("a syntax error surfaces when the function is called", () => {
    const fn = evalFunction("this is not javascript", {}).value;
    expect(() => fn()).toThrow(SyntaxError);
  });
});

describe("evalFunctionResult", () => {
  it("resolves to the returned value", async () => {
    const result = await evalFunctionResult("return 1 + 1", {});
    expect(result).toEqual(new ValueAndMsg(2));
    expect(result.hasError()).toBe(false);
  });

  it("awaits promises, with context values available", async () => {
    const result = await evalFunctionResult("return await Promise.resolve(q.v)", { q: { v: 5 } });
    expect(result.value).toBe(5);
    expect(result.msg).toBeUndefined();
  });

  it("returns the error message and an empty value when the body throws", async () => {
    const result = await evalFunctionResult("throw new Error('x')", {});
    expect(result.value).toBe("");
    expect(result.msg).toBe("Error: x");
  });

  it("returns the error message when a promise rejects", async () => {
    const result = await evalFunctionResult("return await Promise.reject(new TypeError('rej'))", {});
    expect(result.value).toBe("");
    expect(result.msg).toBe("TypeError: rej");
  });

  it("returns a syntax error as a message too, instead of rejecting", async () => {
    const result = await evalFunctionResult("syntax error here(", {});
    expect(result.value).toBe("");
    expect(result.msg).toMatch(/^SyntaxError: /);
  });

  it("passes comp methods to the code", async () => {
    const setValue = jest.fn(async () => undefined);
    await evalFunctionResult("await input1.setValue(3); return 1", { input1: {} }, { input1: { setValue } });
    expect(setValue).toHaveBeenCalledWith(3);
  });
});

describe("string2Fn dispatch on the code type", () => {
  const context = { n: 2 };

  it("evaluates a default text for no type", () => {
    const result = string2Fn("v={{ n + 1 }}", undefined)(context) as ValueAndMsg<unknown>;
    expect(result.value).toBe("v=3");
  });

  it("evaluates a default text for the PureJSON type, which has no special handling", () => {
    // relaxed JSON parsing would turn this into the object { a: 2 }; default evaluation keeps the text
    const result = string2Fn("{ a: {{ n }} }", "PureJSON")(context) as ValueAndMsg<unknown>;
    expect(result.value).toBe("{ a: 2 }");
  });

  it("evaluates relaxed JSON for the JSON type", () => {
    const result = string2Fn("{ a: {{ n }} }", "JSON")(context) as ValueAndMsg<unknown>;
    expect(result.value).toEqual({ a: 2 });
  });

  it("returns a function for the Function type, using the given methods", async () => {
    const methods = { q: { run: async () => 7 } };
    const result = string2Fn("return await q.run()", "Function", methods, true)({ q: {} }) as ValueAndMsg<
      () => Promise<number>
    >;
    expect(typeof result.value).toBe("function");
    expect(await result.value()).toBe(7);
  });
});
