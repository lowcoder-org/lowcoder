import { ValueAndMsg } from "../types/valueAndMsg";
import { transformWrapper } from "./codeNodeUtils";

const toNumber = (value: unknown) => {
  const n = Number(value);
  if (Number.isNaN(n)) {
    throw new TypeError(`not a number: ${String(value)}`);
  }
  return n;
};

describe("transformWrapper", () => {
  it("transforms the value and keeps msg, extra, and the source value as midValue", () => {
    const extra = { segments: [{ value: "{{1}}", success: true }] };
    const result = transformWrapper(toNumber)(new ValueAndMsg<unknown>("42", undefined, extra));
    expect(result.value).toBe(42);
    expect(result.msg).toBeUndefined();
    expect(result.extra).toBe(extra);
    expect(result.midValue).toBe("42");
    expect(result.hasError()).toBe(false);
  });

  it("keeps an existing message even when the transform succeeds", () => {
    const result = transformWrapper(toNumber)(new ValueAndMsg<unknown>("1", "upstream error"));
    expect(result.value).toBe(1);
    expect(result.msg).toBe("upstream error");
  });

  it("falls back to the given default and reports the transform error when the transform throws", () => {
    const result = transformWrapper(toNumber, 7)(new ValueAndMsg<unknown>("abc"));
    expect(result.value).toBe(7);
    expect(result.msg).toBe("TypeError: not a number: abc");
    expect(result.midValue).toBe("abc");
  });

  it("prefers the upstream message over the transform error", () => {
    const result = transformWrapper(toNumber, 7)(new ValueAndMsg<unknown>("abc", "upstream error"));
    expect(result.value).toBe(7);
    expect(result.msg).toBe("upstream error");
  });

  it("keeps a falsy default (0, empty string), it is not treated as missing", () => {
    expect(transformWrapper(toNumber, 0)(new ValueAndMsg<unknown>("abc")).value).toBe(0);
    const keepString = transformWrapper((v) => {
      if (v === "") return "from-empty";
      throw new Error("no");
    }, "");
    expect(keepString(new ValueAndMsg<unknown>("x")).value).toBe("");
  });

  it("without a default, transforms the empty string instead", () => {
    const transform = (v: unknown) => {
      if (v === "") return "empty-fallback";
      throw new Error("nope");
    };
    const result = transformWrapper(transform)(new ValueAndMsg<unknown>("x"));
    expect(result.value).toBe("empty-fallback");
    expect(result.msg).toBe("Error: nope");
  });

  it("a null default is treated as missing", () => {
    const transform = (v: unknown) => {
      if (v === "") return "empty-fallback";
      throw new Error("nope");
    };
    expect(transformWrapper(transform, null as any)(new ValueAndMsg<unknown>("x")).value).toBe("empty-fallback");
  });

  it("yields undefined when even the empty-string transform throws", () => {
    const alwaysFails = (value: unknown): number => {
      throw new TypeError(`cannot transform ${JSON.stringify(value)}`);
    };
    const result = transformWrapper(alwaysFails)(new ValueAndMsg<unknown>("abc"));
    expect(result.value).toBeUndefined();
    // the message reports the first failure, not the one of the fallback attempt
    expect(result.msg).toBe('TypeError: cannot transform "abc"');
  });

  it("reports a thrown non-Error as an unknown exception", () => {
    const result = transformWrapper(() => {
      throw "plain string";
    }, 1)(new ValueAndMsg<unknown>("x"));
    expect(result.value).toBe(1);
    expect(result.msg).toBe("UnknownError: unknown exception during eval");
  });

  it("returns a new ValueAndMsg and leaves the input untouched", () => {
    const input = new ValueAndMsg<unknown>("5");
    const result = transformWrapper(toNumber)(input);
    expect(result).not.toBe(input);
    expect(input.value).toBe("5");
    expect(input.midValue).toBeUndefined();
  });
});
