import { screen } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { IFrameComp, getIframeSrc } from "comps/comps/iframeComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";

const frame = () => document.querySelector("iframe") as HTMLIFrameElement;
const BLANK = "about:blank";

describe("getIframeSrc", () => {
  it.each([
    { url: "https://example.com/page?a=1", expected: "https://example.com/page?a=1" },
    { url: "http://example.com", expected: "http://example.com" },
    { url: "HTTPS://EXAMPLE.COM", expected: "HTTPS://EXAMPLE.COM" },
    { url: "  https://example.com/trimmed  ", expected: "https://example.com/trimmed" },
    { url: "/relative/path", expected: "/relative/path" },
    { url: "./sibling", expected: "./sibling" },
    { url: "../parent", expected: "../parent" },
    { url: "//example.com/page", expected: "//example.com/page" },
  ])("keeps the allowed address $url", ({ url, expected }) => {
    expect(getIframeSrc(url)).toBe(expected);
  });

  it.each([
    { name: "an empty address", url: "" },
    { name: "a blank address", url: "   " },
    { name: "a javascript url", url: "javascript:alert(1)" },
    { name: "a data url", url: "data:text/html,<script>alert(1)</script>" },
    { name: "a file url", url: "file:///etc/passwd" },
    { name: "a mixed-case javascript url", url: "JaVaScRiPt:alert(1)" },
    { name: "an address without scheme", url: "example.com/page" },
    { name: "an ftp url", url: "ftp://example.com/file" },
  ])("replaces $name with a blank page", ({ url }) => {
    expect(getIframeSrc(url)).toBe(BLANK);
  });
});

describe("IFrameComp view", () => {
  it("loads the configured address", async () => {
    await renderCompView(IFrameComp, { url: "https://example.com/page" });
    expect(frame()).toHaveAttribute("src", "https://example.com/page");
  });

  it("shows a blank page for an address that is not allowed", async () => {
    await renderCompView(IFrameComp, { url: "javascript:alert(1)" });
    expect(frame()).toHaveAttribute("src", BLANK);
  });

  it("sandboxes the frame to scripts and same-origin by default, with no extra permissions", async () => {
    await renderCompView(IFrameComp, { url: "https://example.com" });
    expect(frame()).toHaveAttribute("sandbox", "allow-scripts allow-same-origin");
    expect(frame()).toHaveAttribute("allow", "");
  });

  it("adds each permission switch to the sandbox or allow list, in a fixed order", async () => {
    await renderCompView(IFrameComp, {
      url: "https://example.com",
      allowSubmitForm: true,
      allowDownload: true,
      allowPopup: true,
      allowCamera: true,
      allowMicrophone: true,
    });
    expect(frame()).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-downloads allow-popups");
    expect(frame()).toHaveAttribute("allow", "camera;microphone");
  });

  it.each([
    { setting: "allowSubmitForm", sandbox: "allow-scripts allow-same-origin allow-forms", allow: "" },
    { setting: "allowDownload", sandbox: "allow-scripts allow-same-origin allow-downloads", allow: "" },
    { setting: "allowPopup", sandbox: "allow-scripts allow-same-origin allow-popups", allow: "" },
    { setting: "allowCamera", sandbox: "allow-scripts allow-same-origin", allow: "camera" },
    { setting: "allowMicrophone", sandbox: "allow-scripts allow-same-origin", allow: "microphone" },
  ])("$setting alone changes only its own permission", async ({ setting, sandbox, allow }) => {
    await renderCompView(IFrameComp, { url: "https://example.com", [setting]: true });
    expect(frame()).toHaveAttribute("sandbox", sandbox);
    expect(frame()).toHaveAttribute("allow", allow);
  });

  it("applies the style border colour and background", async () => {
    await renderCompView(IFrameComp, { url: "https://example.com", style: { border: "#0000ff", background: "#fafafa", borderWidth: "3px" } });
    expect(frame().parentElement).toHaveStyle({ borderWidth: "3px" });
    expect(frame()).toHaveStyle({ background: "#fafafa" });
  });
});

describe("IFrameComp model and property view", () => {
  it("exposes the url and never sizes automatically", async () => {
    const mounted = await mountComp(IFrameComp, { url: "https://example.com" });
    expect(mounted.comp().exposingValues.url).toBe("https://example.com");
    expect(mounted.comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(IFrameComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("lists the five permission switches in the interaction section", async () => {
    await renderPropertyView(IFrameComp, {}, { editorModeStatus: "logic" });
    ["allowDownload", "allowSubmitForm", "allowMicrophone", "allowCamera", "allowPopup"].forEach((key) =>
      expect(screen.getByText(trans(`iframe.${key}`))).toBeInTheDocument()
    );
  });
});
