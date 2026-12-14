/**
 * Linting of code that runs as the body of an async function, where top-level `await` is allowed (#1504).
 *
 * ESLint 7 (`eslint4b-prebuilt-2` 7.32.2) cannot parse a top-level `await` in script or module mode, so such a
 * body is linted wrapped in an async function and the findings are mapped back to the code.
 *
 * Limits: a rule that looks at the top level (none of the recommended set the editor enables) sees a function
 * body instead; code that closes the wrapper's braces itself is linted as the wrapped text reads.
 */
export const ASYNC_BODY_LINT_PREFIX = "(async function () {\n";
export const ASYNC_BODY_LINT_SUFFIX = "\n})";
/** The number of lines the prefix puts before the code. */
export const ASYNC_BODY_LINT_PREFIX_LINES = 1;

/** The fields of an ESLint message the editor uses. Lines and columns count from 1. */
export interface EsLintMessage {
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  message: string;
  ruleId: string | null;
  severity: number;
  fix?: unknown;
}

export function wrapAsyncBodyForLint(code: string): string {
  return ASYNC_BODY_LINT_PREFIX + code + ASYNC_BODY_LINT_SUFFIX;
}

/**
 * Maps the messages for the wrapped text back to `code`. A position on a wrapper line is moved to the nearest
 * position of the code (an unclosed bracket is reported on the closing line). Quick fixes are dropped: their
 * offsets are those of the wrapped text.
 */
export function unwrapAsyncBodyLintMessages(
  messages: EsLintMessage[],
  code: string
): EsLintMessage[] {
  const lines = code.split("\n");
  const lastLine = lines.length;
  const endOfCodeColumn = lines[lastLine - 1].length + 1;

  return messages.map(({ fix, endLine, endColumn, ...message }) => {
    const line = message.line - ASYNC_BODY_LINT_PREFIX_LINES;
    if (line < 1) {
      return { ...message, line: 1, column: 1 };
    }
    if (line > lastLine) {
      return { ...message, line: lastLine, column: endOfCodeColumn };
    }
    if (endLine === undefined) {
      return { ...message, line };
    }
    const shiftedEndLine = endLine - ASYNC_BODY_LINT_PREFIX_LINES;
    return shiftedEndLine > lastLine
      ? { ...message, line, endLine: lastLine, endColumn: endOfCodeColumn }
      : { ...message, line, endLine: shiftedEndLine, endColumn };
  });
}

/** Wraps an ESLint `Linter` into the object `esLint` of `@codemirror/lang-javascript` needs. */
export function asyncBodyLinter<R>(linter: {
  verify(code: string, config: unknown): EsLintMessage[];
  getRules(): R;
}) {
  return {
    verify: (code: string, config: unknown) =>
      unwrapAsyncBodyLintMessages(linter.verify(wrapAsyncBodyForLint(code), config), code),
    getRules: () => linter.getRules(),
  };
}
