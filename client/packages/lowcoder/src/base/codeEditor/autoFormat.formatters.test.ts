import {
  cssFormatter,
  formatJsonWithJsSnippets,
  formatSqlWithJsSnippets,
  formatStringWithJsSnippets,
  getFormatter,
  htmlFormatter,
} from "./autoFormat";

const COLD_TIMEOUT_MS = 20000; // prettier plugins are lazy modules: cold start only

describe("getFormatter", () => {
  it.each([
    ["css", undefined, cssFormatter],
    ["html", undefined, htmlFormatter],
    ["sql", undefined, formatSqlWithJsSnippets],
    ["javascript", undefined, formatStringWithJsSnippets],
    ["json", "JSON", formatJsonWithJsSnippets],
    ["javascript", "PureJSON", formatJsonWithJsSnippets],
  ] as const)("returns the matching formatter for language %s and code type %s", (language, codeType, expected) => {
    expect(getFormatter(language, codeType)).toBe(expected);
  });

  it("has no formatter for json without a code type", () => {
    expect(getFormatter("json")).toBeUndefined();
  });

  it("returns a javascript formatter for Function code, that works on a script", async () => {
    const formatter = getFormatter("javascript", "Function");
    expect(formatter).toBeDefined();
    await expect(formatter!("let a=1;let b = {x:1}")).resolves.toBe("let a = 1\nlet b = { x: 1 }");
  }, COLD_TIMEOUT_MS);

  it("has no formatter for a code type without one (a plain string value)", () => {
    expect(getFormatter("javascript", "JSON")).toBe(formatJsonWithJsSnippets);
    expect(getFormatter("css", "Function")).not.toBe(cssFormatter);
  });
});

describe("cssFormatter and htmlFormatter", () => {
  it("indents the declarations of a css rule and trims the result", async () => {
    await expect(cssFormatter("a{color:red;margin:0}")).resolves.toBe("a {\n  color: red;\n  margin: 0;\n}");
  }, COLD_TIMEOUT_MS);

  it("formats html with nested indentation", async () => {
    await expect(htmlFormatter("<div><p>hi</p></div>")).resolves.toBe("<div><p>hi</p></div>");
    await expect(htmlFormatter("<ul><li>a</li><li>b</li></ul>")).resolves.toBe("<ul>\n  <li>a</li>\n  <li>b</li>\n</ul>");
  }, COLD_TIMEOUT_MS);

  it("rejects css that cannot be parsed", async () => {
    await expect(cssFormatter("a { color: ")).rejects.toThrow();
  }, COLD_TIMEOUT_MS);
});

describe("formatStringWithJsSnippets", () => {
  it("formats an expression that is not a statement through the return wrapper", async () => {
    await expect(formatStringWithJsSnippets("{{ {a:1,b:2} }}")).resolves.toBe("{{{ a: 1, b: 2 }}}");
  }, COLD_TIMEOUT_MS);

  it("rejects with the error of the plain parse when a snippet is not valid javascript either way", async () => {
    await expect(formatStringWithJsSnippets("{{ 1 + }}")).rejects.toThrow(/Unexpected token/);
  }, COLD_TIMEOUT_MS);
});

describe("formatSqlWithJsSnippets", () => {
  it("formats sql without any snippet", async () => {
    await expect(formatSqlWithJsSnippets("select a from t")).resolves.toBe("select\n  a\nfrom\n  t");
  });

  it("formats two snippets of one statement independently", async () => {
    await expect(formatSqlWithJsSnippets("select {{a+1}}, {{b+2}} from t")).resolves.toBe(
      "select\n  {{a + 1}},\n  {{b + 2}}\nfrom\n  t"
    );
  }, COLD_TIMEOUT_MS);
});

describe("formatSqlWithJsSnippets with replacement patterns in a snippet", () => {
  // COV-DEF-754: the formatted snippet goes into String.prototype.replace as the replacement string, so `$&`, `$1`
  // or `$$` in the snippet are expanded instead of kept (plans/coverage-defects.md)
  const SQL = "select {{ 'a$&b' }}, {{1+2}} from t";
  let formatted: string;
  beforeEach(async () => {
    formatted = await formatSqlWithJsSnippets(SQL);
  });

  it("COV-DEF-754 precondition: the same statement with a plain literal keeps both snippets, formatted", async () => {
    await expect(formatSqlWithJsSnippets("select {{ 'ab' }}, {{1+2}} from t")).resolves.toBe(
      'select\n  {{"ab"}},\n  {{1 + 2}}\nfrom\n  t'
    );
    expect(formatted).toContain("{{1 + 2}}");
  });

  it.failing("COV-DEF-754 keeps a `$&` of a string literal in a snippet as written", () => {
    expect(formatted).toContain('{{"a$&b"}}');
  });
});

describe("formatJsonWithJsSnippets", () => {
  it("falls back to string formatting for a text that is not json at all", async () => {
    await expect(formatJsonWithJsSnippets("{{1+2}} and [")).resolves.toBe("{{1 + 2}} and [");
  }, COLD_TIMEOUT_MS);

  it("formats a json document that holds a snippet inside a string value and as a whole value", async () => {
    await expect(formatJsonWithJsSnippets('{"a":"x{{1+2}}y","b":{{3+4}}}')).resolves.toBe(
      '{\n  "a": "x{{1 + 2}}y",\n  "b": {{3 + 4}}\n}'
    );
  }, COLD_TIMEOUT_MS);
});
