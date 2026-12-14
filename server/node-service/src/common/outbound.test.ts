import {
  BODY_RESERVED_HEADERS,
  currentOutbound,
  headerRecordOf,
  OutboundSettings,
  runWithOutbound,
  userHeadersFor,
  withoutReserved,
} from "./outbound";

const settings = (datasourceHeaders: Record<string, string>, queryHeaders: Record<string, string> = {}): OutboundSettings => ({
  datasourceHeaders,
  queryHeaders,
});

describe("headerRecordOf", () => {
  test.each([undefined, null, "X-A: 1", { key: "X-A", value: "1" }, 5])("%p is not a list: no headers", (list) => {
    expect(headerRecordOf(list)).toEqual({});
  });

  test("entries that are not objects are dropped", () => {
    expect(headerRecordOf([null, "x", 3, { key: "X-A", value: "a" }])).toEqual({ "X-A": "a" });
  });

  test("a name is trimmed text, a number or a boolean; other names, blank and non-token names are dropped", () => {
    const list = [{ key: " X-A ", value: "a" }, { key: 7, value: "n" }, { key: true, value: "b" }];
    const dropped = [null, undefined, {}, [], "", "   ", "X A", "X:A", Symbol("s")].map((key) => ({ key, value: "v" }));
    expect(headerRecordOf([...list, ...dropped])).toEqual({ "X-A": "a", "7": "n", true: "b" });
  });

  test("a value is text (empty kept), a scalar, empty for null or nothing, or JSON for an object", () => {
    const values: [string, unknown, string][] = [
      ["S", "s", "s"], ["E", "", ""], ["N", 0, "0"], ["B", false, "false"], ["G", BigInt(12), "12"],
      ["Null", null, ""], ["Und", undefined, ""], ["O", { a: 1 }, '{"a":1}'], ["A", [1, 2], "[1,2]"],
    ];
    expect(headerRecordOf(values.map(([key, value]) => ({ key, value })))).toEqual(Object.fromEntries(values.map(([key, , sent]) => [key, sent])));
  });

  test("an entry that cannot be read is dropped, the others are kept", () => {
    const unreadable = {
      get key(): string {
        throw new Error("no");
      },
    };
    expect(headerRecordOf([unreadable, { key: "X-Good", value: "g" }])).toEqual({ "X-Good": "g" });
  });

  const circular: Record<string, unknown> = {};
  circular.self = circular;
  test.each([
    ["a symbol", Symbol("s")],
    ["a function", () => 1],
    ["a line break", "a\r\nX-Injected: 1"],
    ["a lone line feed", "a\nb"],
    ["a circular object", circular],
    ["a nested BigInt", { a: BigInt(1) }],
    ["a throwing toJSON", { toJSON() { throw new Error("no"); } }],
    ["a toJSON that returns nothing", { toJSON: () => undefined }],
  ])("%s as value drops only its own entry", (_label, value) => {
    expect(headerRecordOf([{ key: "X-Bad", value }, { key: "X-Good", value: "g" }])).toEqual({ "X-Good": "g" });
  });

  test("of two spellings the last one wins, with its spelling", () => {
    expect(headerRecordOf([{ key: "X-A", value: "1" }, { key: "x-a", value: "2" }])).toEqual({ "x-a": "2" });
  });

  test("a name that an object would treat specially stays an own entry", () => {
    expect(Object.keys(headerRecordOf([{ key: "__proto__", value: "p" }]))).toEqual(["__proto__"]);
  });
});

describe("withoutReserved and userHeadersFor", () => {
  test("transport headers are always left out, reserved names and prefixes on request", () => {
    const record = { Host: "h", "Content-Length": "1", "Transfer-Encoding": "t", Connection: "c", "X-Amz-Date": "d", "Content-Type": "ct", "X-A": "a" };
    expect(withoutReserved(record)).toEqual({ "X-Amz-Date": "d", "Content-Type": "ct", "X-A": "a" });
    expect(withoutReserved(record, { names: ["content-type"], prefixes: ["x-amz-"] })).toEqual({ "X-A": "a" });
  });

  test("outside a store there is nothing to add", () => {
    expect(userHeadersFor([])).toEqual({});
  });

  test("the query beats the data source, and the request's own names beat both, whatever their case", async () => {
    const added = await runWithOutbound(
      settings({ "X-Shared": "ds", "X-Ds": "ds", "X-Own": "ds", Host: "evil" }, { "x-shared": "q", "x-OWN": "q", "Content-Type": "q" }),
      async () => userHeadersFor(["X-own"], BODY_RESERVED_HEADERS)
    );
    expect(added).toEqual({ "X-Ds": "ds", "x-shared": "q" });
  });

  test("concurrent calls each see their own settings, and a failing call leaves none", async () => {
    const seen = (name: string) =>
      runWithOutbound(settings({ "X-Call": name }), async () => {
        await new Promise((resolve) => setImmediate(resolve));
        return userHeadersFor([]);
      });
    await expect(Promise.all([seen("one"), seen("two")])).resolves.toEqual([{ "X-Call": "one" }, { "X-Call": "two" }]);

    await expect(runWithOutbound(settings({}), async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(currentOutbound()).toBeUndefined();
  });
});
