import { screen, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { QRCodeComp } from "comps/comps/qrCodeComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";

const MAX_QR_LENGTH = 2953;
const svg = () => document.querySelector("svg") as SVGElement | null;

describe("QRCodeComp view", () => {
  it("draws an svg code for the value", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "https://example.com" } });
    expect(svg()).not.toBeNull();
    expect(svg()!.querySelectorAll("path").length).toBeGreaterThan(0);
  });

  it("draws a different code for a different value", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "first" } });
    const first = svg()!.innerHTML;
    cleanup();
    await renderCompView(QRCodeComp, { value: { defaultValue: "second" } });
    expect(svg()!.innerHTML).not.toBe(first);
  });

  it("accepts a value of exactly the maximum length", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "a".repeat(MAX_QR_LENGTH) } });
    expect(svg()).not.toBeNull();
  });

  it("shows the too-long message instead of a code above the maximum length", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "a".repeat(MAX_QR_LENGTH + 1) } });
    expect(screen.getByText(trans("QRCode.maxLength"))).toBeInTheDocument();
    expect(svg()).toBeNull();
  });

  it("paints the code with the style colours", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "x" }, style: { background: "#ffffff", color: "#ff0000" } });
    const fills = Array.from(document.querySelectorAll("svg path")).map((path) => path.getAttribute("fill")?.toLowerCase());
    expect(fills).toEqual(["#ffffff", "#ff0000"]);
  });

  it("pads the box only when the margin is included", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "x" }, style: { padding: "9px" } });
    expect(svg()!.parentElement).toHaveStyle({ padding: "9px" });
    cleanup();

    await renderCompView(QRCodeComp, { value: { defaultValue: "x" }, includeMargin: false, style: { padding: "9px" } });
    expect(svg()!.parentElement).toHaveStyle({ padding: "0" });
  });

  it("falls back to a 1px border when no border width is set and uses the given one otherwise", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "x" }, style: { border: "#00ff00" } });
    expect(svg()!.parentElement).toHaveStyle({ border: "1px solid #00ff00" });
    cleanup();

    await renderCompView(QRCodeComp, { value: { defaultValue: "x" }, style: { border: "#00ff00", borderWidth: "4px" } });
    expect(svg()!.parentElement).toHaveStyle({ border: "4px solid #00ff00" });
  });

  it("draws a logo in the middle when an image is given", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "x" }, image: "http://logo.jpg" });
    const logo = document.querySelector("svg image")!;
    expect(logo.getAttribute("href") ?? logo.getAttribute("xlink:href")).toBe("http://logo.jpg");
  });

  it("draws no logo without an image", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "x" } });
    expect(document.querySelector("svg image")).toBeNull();
  });

  it("uses more modules for a higher error correction level", async () => {
    await renderCompView(QRCodeComp, { value: { defaultValue: "some value to encode" }, level: "L" });
    const low = svg()!.getAttribute("viewBox");
    cleanup();
    await renderCompView(QRCodeComp, { value: { defaultValue: "some value to encode" }, level: "H" });
    expect(svg()!.getAttribute("viewBox")).not.toBe(low);
  });
});

describe("QRCodeComp model and property view", () => {
  it("exposes the value and never grows with its content", async () => {
    const mounted = await mountComp(QRCodeComp, { value: { defaultValue: "abc" } });
    expect(mounted.comp().exposingValues.value).toBe("abc");
    expect(mounted.comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.advanced, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.advanced },
  ])("shows $shown and not $hidden in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(QRCodeComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
