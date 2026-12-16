import { ServerStyleSheet } from "styled-components";
import { ToastGlobalStyle, ToastStyleProps } from "./toastStyles";

// The browser build of react-dom/server needs a TextEncoder that the jsdom environment lacks; the node build does not.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { renderToString } = require("react-dom/server.node");

const INSTANCE_ID = "inst-7";
const SCOPE = `.ant-notification .ant-notification-notice-wrapper:has(.lowcoder-toast-${INSTANCE_ID})`;
const TEXT_SELECTOR = `${SCOPE} .ant-notification-notice-message,${SCOPE} .ant-notification-notice-description`;
const PROGRESS = `${SCOPE} .ant-notification-notice-progress`;

type Rules = Record<string, string[]>;

/**
 * The CSS `ToastGlobalStyle` produces for these props, as selector to declarations. A global style rendered in jsdom leaves
 * nothing in `document.styleSheets` (observed: no sheet at all after rendering it), so the CSS is read from the server style
 * sheet, which gives the text the browser would be given.
 */
function renderRules(props: ToastStyleProps): Rules {
  const sheet = new ServerStyleSheet();
  try {
    renderToString(sheet.collectStyles(<ToastGlobalStyle {...props} />));
    const css = sheet.getStyleTags().replace(/<\/?style[^>]*>/g, "");
    const rules: Rules = {};
    for (const rule of css.split("/*!sc*/")) {
      const open = rule.indexOf("{");
      if (open < 0) continue;
      const selector = rule.slice(0, open).trim();
      // the library's own bookkeeping rule at the end of a sheet: `data-styled.g1[id="..."]{content:"..."}`
      if (selector.startsWith("data-styled")) continue;
      rules[selector] = [...(rules[selector] ?? []), ...rule.slice(open + 1, rule.lastIndexOf("}")).split(";").filter(Boolean)];
    }
    return rules;
  } finally {
    sheet.seal();
  }
}

const ALL_STYLES: ToastStyleProps = {
  $instanceId: INSTANCE_ID,
  $background: "#101010",
  $textColor: "#fafafa",
  $closeIconColor: "#aaaaaa",
  $infoIconColor: "#0000ff",
  $successIconColor: "#00ff00",
  $warningIconColor: "#ffff00",
  $errorIconColor: "#ff0000",
  $progressColor: "#123456",
  $progressBackground: "#654321",
  $progressHeight: "6px",
  $border: "#999999",
  $borderWidth: "2px",
  $borderStyle: "dashed",
  $radius: "12px",
  $margin: "4px 8px",
  $padding: "20px",
  $width: "480px",
};

const icon = (type: string) => `${SCOPE} .ant-notification-notice-icon-${type}.anticon`;

describe("ToastGlobalStyle with every property", () => {
  const rules = renderRules(ALL_STYLES);

  test("styles the wrapper of this instance's notification from the box properties", () => {
    expect(rules[SCOPE]).toEqual([
      "background:#101010",
      "border-color:#999999",
      "border-width:2px",
      "border-style:dashed",
      "border-radius:12px",
      "margin:4px 8px",
      "padding:20px",
    ]);
  });

  test("gives the notice the width and a transparent background", () => {
    expect(rules[`${SCOPE} .ant-notification-notice`]).toEqual(["background:transparent", "width:480px"]);
  });

  test("colours the text, the close icon and each type's icon", () => {
    expect(rules[`${SCOPE} .ant-notification-notice-message,${SCOPE} .ant-notification-notice-description`]).toEqual([
      "white-space:pre-line",
      "color:#fafafa",
    ]);
    expect(rules[`${SCOPE} .ant-notification-notice-close`]).toEqual(["color:#aaaaaa"]);
    expect(rules[icon("info")]).toEqual(["color:#0000ff"]);
    expect(rules[icon("success")]).toEqual(["color:#00ff00"]);
    expect(rules[icon("warning")]).toEqual(["color:#ffff00"]);
    expect(rules[icon("error")]).toEqual(["color:#ff0000"]);
  });

  test("styles the progress bar with the height, the background and the colour", () => {
    expect(rules[PROGRESS]).toEqual(["height:6px", "background:#654321"]);
    expect(rules[`${PROGRESS}::-webkit-progress-bar`]).toEqual(["background:#654321"]);
    expect(rules[`${PROGRESS}::-webkit-progress-value`]).toEqual(["background:#123456"]);
    expect(rules[`${PROGRESS}::-moz-progress-bar`]).toEqual(["background:#123456"]);
  });

  test("keeps the line breaks of the text and the Markdown rules of its own instance", () => {
    expect(rules[`${SCOPE} .markdown-body p`]).toEqual(["white-space:pre-line"]);
    expect(rules[`${SCOPE} .markdown-body`]).toContain("white-space:normal");
    expect(Object.keys(rules).every((selector) => selector.includes(`.lowcoder-toast-${INSTANCE_ID}`))).toBe(true);
  });
});

describe("ToastGlobalStyle with only the instance id", () => {
  const rules = renderRules({ $instanceId: INSTANCE_ID });

  test("uses the default box: inherited background, transparent solid border of zero width, 8px radius", () => {
    expect(rules[SCOPE]).toEqual([
      "background:inherit",
      "border-color:transparent",
      "border-width:0",
      "border-style:solid",
      "border-radius:8px",
    ]);
  });

  test("leaves the width unset and inherits the text and close icon colours", () => {
    expect(rules[`${SCOPE} .ant-notification-notice`]).toEqual(["background:transparent"]);
    expect(rules[TEXT_SELECTOR]).toEqual(["white-space:pre-line", "color:inherit"]);
    expect(rules[`${SCOPE} .ant-notification-notice-close`]).toEqual(["color:inherit"]);
  });

  test("uses the default icon colours of antd", () => {
    expect(rules[icon("info")]).toEqual(["color:#1890ff"]);
    expect(rules[icon("success")]).toEqual(["color:#52c41a"]);
    expect(rules[icon("warning")]).toEqual(["color:#faad14"]);
    expect(rules[icon("error")]).toEqual(["color:#ff4d4f"]);
  });

  test("uses the default progress colours and sets no progress height", () => {
    expect(rules[PROGRESS]).toBeUndefined();
    expect(rules[`${PROGRESS}::-webkit-progress-bar`]).toEqual(["background:#e8e8e8"]);
    expect(rules[`${PROGRESS}::-webkit-progress-value`]).toEqual(["background:#1890ff"]);
    expect(rules[`${PROGRESS}::-moz-progress-bar`]).toEqual(["background:#1890ff"]);
  });
});

describe("ToastGlobalStyle scope", () => {
  test("two instances produce rules that name only their own notifications", () => {
    const one = renderRules({ $instanceId: "one", $background: "#111111" });
    const two = renderRules({ $instanceId: "two", $background: "#222222" });

    expect(Object.keys(one).every((selector) => selector.includes("lowcoder-toast-one") && !selector.includes("lowcoder-toast-two"))).toBe(true);
    expect(Object.keys(two).every((selector) => selector.includes("lowcoder-toast-two") && !selector.includes("lowcoder-toast-one"))).toBe(true);
    expect(one[".ant-notification .ant-notification-notice-wrapper:has(.lowcoder-toast-one)"][0]).toBe("background:#111111");
    expect(two[".ant-notification .ant-notification-notice-wrapper:has(.lowcoder-toast-two)"][0]).toBe("background:#222222");
  });
});
