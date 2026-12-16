// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { buildComp, mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { notificationInstance, sectionNames } from "lowcoder-design";
import { screen } from "@testing-library/react";
import { ServerStyleSheet } from "styled-components";
import { trans } from "i18n";
import { ToastComp } from "./toastComp";
import { ToastRuntimeView } from "./ToastRuntimeView";
import { COLD_RENDER_TIMEOUT_MS, runMethod } from "test/hooks/hooks.test.helpers";

jest.mock("lowcoder-design", () => ({
  ...jest.requireActual("lowcoder-design"),
  notificationInstance: {
    info: jest.fn(),
    success: jest.fn(),
    warning: jest.fn(),
    error: jest.fn(),
    destroy: jest.fn(),
  },
}));

// The browser build of react-dom/server needs a TextEncoder that the jsdom environment lacks; the node build does not.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { renderToString } = require("react-dom/server.node");

const antd = notificationInstance as unknown as Record<string, jest.Mock>;
const TITLE = "Order 42";
const DEFAULT_PADDING = "20px";

describe("toast methods that map to a level", () => {
  test.each([
    ["info", "info"],
    ["success", "success"],
    ["warn", "warning"],
    ["error", "error"],
    ["open", "info"],
  ])("%s shows its text at the antd level %s with the configured defaults", async (method, level) => {
    const mounted = await mountComp(ToastComp, { placement: "topLeft", duration: 7, notificationId: "n-known" });

    const key = runMethod(mounted.comp() as any, method, TITLE);

    expect(key).toBe("n-known");
    expect(antd[level]).toHaveBeenCalledTimes(1);
    const args = antd[level].mock.calls[0][0];
    expect(args).toMatchObject({ message: TITLE, placement: "topLeft", duration: 7, key: "n-known" });
    Object.keys(antd)
      .filter((name) => name !== level)
      .forEach((name) => expect(antd[name]).not.toHaveBeenCalled());
  });

  test("destroy closes the notification with the given key and no other", async () => {
    const mounted = await mountComp(ToastComp, {});

    runMethod(mounted.comp() as any, "destroy", "n9");

    expect(antd.destroy.mock.calls).toEqual([["n9"]]);
  });

  test("exposes info, success, warn, error, open, close, destroy and show", async () => {
    const mounted = await mountComp(ToastComp, {});

    expect((mounted.comp() as any).getMethodConfig().map((method: any) => method.name)).toEqual([
      "show",
      "info",
      "success",
      "warn",
      "error",
      "close",
      "destroy",
      "open",
    ]);
  });
});

describe("ToastRuntimeView", () => {
  test("gives the comp an id of its own without colons, and show uses it as the class of the notification", async () => {
    const rendered = await renderCompView(ToastComp, { title: TITLE });

    const instanceId = rendered.comp().children.instanceId.getView() as string;
    runMethod(rendered.comp() as any, "show");

    expect(instanceId).toMatch(/^[^:]+$/);
    expect(instanceId.length).toBeGreaterThan(0);
    expect(antd.info.mock.calls[0][0].className).toBe(`lowcoder-toast-${instanceId}`);
  });

  test("two toast comps get different ids", async () => {
    const first = await renderCompView(ToastComp, { title: TITLE });
    const second = await renderCompView(ToastComp, { title: TITLE });

    expect(first.comp().children.instanceId.getView()).not.toBe(second.comp().children.instanceId.getView());
  });

  /** The rules the runtime view of this comp writes, as the text the browser would get. */
  function renderedCss(value: Record<string, unknown>): string {
    const sheet = new ServerStyleSheet();
    try {
      renderToString(sheet.collectStyles(<ToastRuntimeView comp={buildComp(ToastComp, value as any)} />));
      return sheet.getStyleTags();
    } finally {
      sheet.seal();
    }
  }

  test("writes the style, the width and the progress height of the comp into its rules", () => {
    const css = renderedCss({
      width: "480px",
      progressHeight: "6px",
      style: { background: "#112233", border: "#445566", radius: "9px", borderWidth: "3px", padding: "11px", margin: "2px" },
    });

    expect(css).toContain("background:#112233;");
    expect(css).toContain("border-color:#445566;");
    expect(css).toContain("border-radius:9px;");
    expect(css).toContain("border-width:3px;");
    expect(css).toContain("padding:11px;");
    expect(css).toContain("margin:2px;");
    expect(css).toMatch(/\.ant-notification-notice\{[^}]*[{;]width:480px;/);
    expect(css).toMatch(/[{;]height:6px;/);
  });

  test("uses a padding of 20px when the style has none, and sets no width and no progress height", () => {
    const css = renderedCss({ style: { padding: "" } });

    expect(css).toContain(`padding:${DEFAULT_PADDING};`);
    expect(css).toMatch(/\.ant-notification-notice\{background:transparent;\}/);
    expect(css).not.toMatch(/[{;]width:/);
    expect(css).not.toMatch(/[{;]height:/);
  });
});

describe("ToastPropertyView", () => {
  test("shows the sections and the settings of a toast", async () => {
    await renderPropertyView(ToastComp, {});

    for (const label of ["title", "description", "textFormat", "type", "notificationId", "duration", "placement", "dismissible", "showProgress", "pauseOnHover", "width", "progressHeight"]) {
      expect(await screen.findByText(trans(`toastComp.${label}`))).toBeInTheDocument();
    }
    for (const section of [trans("toastComp.behavior"), sectionNames.layout, sectionNames.interaction, sectionNames.style]) {
      expect((await screen.findAllByText(section)).length).toBeGreaterThan(0);
    }
  }, COLD_RENDER_TIMEOUT_MS);
});
