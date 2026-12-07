import { javascript } from "@codemirror/lang-javascript";
import { Diagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  ASYNC_BODY_LINT_PREFIX,
  ASYNC_BODY_LINT_PREFIX_LINES,
  ASYNC_BODY_LINT_SUFFIX,
  asyncBodyLinter,
  EsLintMessage,
  unwrapAsyncBodyLintMessages,
  wrapAsyncBodyForLint,
} from "./asyncBodyLint";
import { esLintSourceFor } from "./extensions";

/** Loading the ESLint bundle takes seconds on a cold jest worker. */
const REAL_ESLINT_TIMEOUT_MS = 30000;
const SEVERITY_ERROR = 2;

function messageAt(patch: Partial<EsLintMessage>): EsLintMessage {
  return { line: 1, column: 1, message: "probe", ruleId: null, severity: SEVERITY_ERROR, ...patch };
}

describe("wrapAsyncBodyForLint", () => {
  test("the code becomes the body of an async function", () => {
    const code = "const v = await q.run();\nreturn v;";
    const wrapped = wrapAsyncBodyForLint(code);
    console.log("input:", JSON.stringify(code), "result:", JSON.stringify(wrapped));
    expect(wrapped).toBe("(async function () {\nconst v = await q.run();\nreturn v;\n})");
    expect(wrapped).toBe(ASYNC_BODY_LINT_PREFIX + code + ASYNC_BODY_LINT_SUFFIX);
    expect(ASYNC_BODY_LINT_PREFIX.split("\n").length - 1).toBe(ASYNC_BODY_LINT_PREFIX_LINES);
  });
});

describe("unwrapAsyncBodyLintMessages", () => {
  const CODE = "const a = 1;\nfoo(";

  function unwrap(message: EsLintMessage, code: string = CODE) {
    const result = unwrapAsyncBodyLintMessages([message], code);
    console.log("input:", { code, message }, "result:", result);
    return result;
  }

  test("lines shift back to the code's lines, columns stay", () => {
    const result = unwrap(messageAt({ line: 2, column: 7, endLine: 3, endColumn: 4 }));
    expect(result).toEqual([messageAt({ line: 1, column: 7, endLine: 2, endColumn: 4 })]);
  });

  test("a message on the wrapper's closing line moves to the end of the code", () => {
    const result = unwrap(messageAt({ line: 4, column: 1, endLine: 4, endColumn: 2 }));
    expect(result).toEqual([messageAt({ line: 2, column: 5 })]);
  });

  test("an end behind the code is cut at the end of the code", () => {
    const result = unwrap(messageAt({ line: 2, column: 1, endLine: 4, endColumn: 2 }));
    expect(result).toEqual([messageAt({ line: 1, column: 1, endLine: 2, endColumn: 5 })]);
  });

  test("a message on the wrapper's opening line moves to 1:1", () => {
    const result = unwrap(messageAt({ line: 1, column: 9, endLine: 1, endColumn: 12 }));
    expect(result).toEqual([messageAt({ line: 1, column: 1 })]);
  });

  test("a fix is dropped, its offsets are those of the wrapped text", () => {
    const result = unwrap(messageAt({ line: 2, fix: { range: [20, 21], text: ";" } }));
    expect(result).toEqual([messageAt({ line: 1 })]);
    expect(result[0]).not.toHaveProperty("fix");
  });
});

describe("asyncBodyLinter", () => {
  test("hands the wrapped code and the config to the linter and unwraps its messages", () => {
    const received: [string, unknown][] = [];
    const rules = new Map([["no-undef", {}]]);
    const fake = {
      verify(code: string, config: unknown) {
        received.push([code, config]);
        return [messageAt({ line: 2, column: 3 })];
      },
      getRules: () => rules,
    };
    const config = { rules: {} };
    const linter = asyncBodyLinter(fake);
    const messages = linter.verify("await x;", config);
    const linterRules = linter.getRules();
    console.log("input:", "await x;", "result:", { received, messages, linterRules });
    expect(received).toEqual([[wrapAsyncBodyForLint("await x;"), config]]);
    expect(messages).toEqual([messageAt({ line: 1, column: 3 })]);
    expect(linterRules).toBe(rules);
  });
});

describe("the editor's lint source with the real ESLint", () => {
  const AWAIT_CODE = "const unusedMarker = 1; const v = await Promise.resolve(21); return v * 2";

  async function lint(code: string, isAsync: boolean): Promise<Diagnostic[]> {
    const state = EditorState.create({ doc: code, extensions: [javascript()] });
    const diagnostics = [...(await esLintSourceFor(isAsync)({ state } as EditorView))];
    console.log(
      "input:",
      { code, isAsync },
      "result:",
      diagnostics.map(({ from, to, source, message }) => ({ from, to, source, message }))
    );
    return diagnostics;
  }

  test(
    "an async body with a top-level await gets only its real findings, at their places",
    async () => {
      const diagnostics = await lint(AWAIT_CODE, true);
      expect(diagnostics.map((d) => d.source)).toEqual(["eslint:no-unused-vars"]);
      expect(AWAIT_CODE.slice(diagnostics[0].from, diagnostics[0].to)).toBe("unusedMarker");
    },
    REAL_ESLINT_TIMEOUT_MS
  );

  test(
    "a body that is not async keeps the parsing error for a top-level await",
    async () => {
      const diagnostics = await lint(AWAIT_CODE, false);
      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0].message).toContain("Parsing error");
    },
    REAL_ESLINT_TIMEOUT_MS
  );

  test(
    "an unclosed bracket of an async body is reported inside the code",
    async () => {
      const code = "await Promise.resolve(1);\nfoo(";
      const diagnostics = await lint(code, true);
      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0].message).toContain("Parsing error");
      expect(diagnostics[0].from).toBe(code.length);
    },
    REAL_ESLINT_TIMEOUT_MS
  );
});
