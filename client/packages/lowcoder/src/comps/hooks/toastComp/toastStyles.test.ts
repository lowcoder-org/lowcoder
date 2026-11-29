import { toastTextWhiteSpaceRule } from "./toastStyles";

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

describe("toastTextWhiteSpaceRule", () => {
  const rule = toastTextWhiteSpaceRule(INSTANCE_ID);

  test("keeps the line breaks of the text", () => {
    console.log(rule);
    expect(rule).toContain("white-space: pre-line;");
  });

  test("targets title and description of this toast instance only", () => {
    expect(selectorsOf(rule)).toEqual(TEXT_CLASSES.map((cls) => `${TOAST_SCOPE} ${cls}`));
  });
});
