import { toastMarkdownRule, toastTextWhiteSpaceRule } from "./toastStyles";

const INSTANCE_ID = "abc123";
const TOAST_SCOPE = `.ant-notification .ant-notification-notice-wrapper:has(.lowcoder-toast-${INSTANCE_ID})`;
const TEXT_CLASSES = [".ant-notification-notice-message", ".ant-notification-notice-description"];

/** The selectors of the rule, one per entry of its selector list. */
function selectorsOf(rule: string): string[] {
  return rule
    .slice(0, rule.indexOf("{"))
    .split(",")
    .map((selector) => selector.trim());
}

/** The rules of a style text as selector and declarations. */
function rulesOf(css: string): Record<string, string[]> {
  return Object.fromEntries(
    css
      .split("}")
      .filter((rule) => rule.includes("{"))
      .map((rule) => {
        const [selector, body] = rule.split("{");
        return [selector.trim(), body.split(";").map((declaration) => declaration.trim()).filter(Boolean)];
      })
  );
}

describe("toastTextWhiteSpaceRule", () => {
  const rule = toastTextWhiteSpaceRule(INSTANCE_ID);

  test("keeps the line breaks of the text", () => {
    console.log("input", INSTANCE_ID, "result", rule);
    expect(rule).toContain("white-space: pre-line;");
  });

  test("targets title and description of this toast instance only", () => {
    const result = selectorsOf(rule);
    console.log("input", INSTANCE_ID, "result", result);
    expect(result).toEqual(TEXT_CLASSES.map((cls) => `${TOAST_SCOPE} ${cls}`));
  });
});

describe("toastMarkdownRule", () => {
  test("lets Markdown take the toast's text style, with line breaks in its paragraphs only", () => {
    const result = rulesOf(toastMarkdownRule(INSTANCE_ID));
    console.log("input", INSTANCE_ID, "result", result);
    expect(result).toEqual({
      [`${TOAST_SCOPE} .markdown-body`]: [
        "color: inherit",
        "background-color: transparent",
        "font-size: inherit",
        "line-height: inherit",
        "white-space: normal",
      ],
      [`${TOAST_SCOPE} .markdown-body p`]: ["white-space: pre-line"],
    });
  });
});
