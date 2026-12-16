import { fireEvent, screen, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { FileViewerComp } from "comps/comps/fileViewerComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";

const DOC_URL = "https://files.example.com/report.pdf";
const viewerFrame = () => document.querySelector("iframe") as HTMLIFrameElement | null;

describe("FileViewerComp view", () => {
  it("says the url is invalid, without a viewer, when there is no src", async () => {
    await renderCompView(FileViewerComp, {});
    expect(screen.getByText(trans("fileViewer.invalidURL"))).toBeInTheDocument();
    expect(viewerFrame()).toBeNull();
  });

  it("embeds the document of the src", async () => {
    await renderCompView(FileViewerComp, { src: DOC_URL });
    expect(screen.queryByText(trans("fileViewer.invalidURL"))).toBeNull();
    expect(viewerFrame()).toHaveAttribute("src", DOC_URL);
  });

  it("lets pointer events through only after a click on the viewer, and blocks them again when the mouse leaves", async () => {
    await renderCompView(FileViewerComp, { src: DOC_URL });
    const host = document.getElementById("fileViewer")!;
    expect(viewerFrame()).toHaveStyle({ pointerEvents: "none" });

    fireEvent.click(host);
    expect(viewerFrame()).toHaveStyle({ pointerEvents: "auto" });

    fireEvent.mouseLeave(host);
    expect(viewerFrame()).toHaveStyle({ pointerEvents: "none" });
  });

  it("paints the frame with the style, defaulting to a 1px border", async () => {
    await renderCompView(FileViewerComp, { src: DOC_URL, style: { border: "#00ff00", background: "#eeeeee" } });
    expect(document.getElementById("fileViewer")).toHaveStyle({ border: "1px solid #00ff00", background: "#eeeeee" });
    cleanup();

    await renderCompView(FileViewerComp, { src: DOC_URL, style: { border: "#00ff00", borderWidth: "5px" } });
    expect(document.getElementById("fileViewer")).toHaveStyle({ border: "5px solid #00ff00" });
  });

  it("paints the invalid-url message with the style as well", async () => {
    await renderCompView(FileViewerComp, { style: { background: "#eeeeee" } });
    expect(screen.getByText(trans("fileViewer.invalidURL"))).toHaveStyle({ background: "#eeeeee" });
  });
});

describe("FileViewerComp model and property view", () => {
  it("exposes the src and follows the auto height setting", async () => {
    const mounted = await mountComp(FileViewerComp, { src: DOC_URL });
    expect(mounted.comp().exposingValues.src).toBe(DOC_URL);
    expect(mounted.comp().autoHeight()).toBe(true);

    const fixed = await mountComp(FileViewerComp, { autoHeight: "fixed" });
    expect(fixed.comp().autoHeight()).toBe(false);
  });

  it("offers the scrollbar option only when the height is fixed", async () => {
    await renderPropertyView(FileViewerComp, {}, { editorModeStatus: "both" });
    expect(screen.queryByText(trans("prop.showVerticalScrollbar"))).toBeNull();
    cleanup();

    await renderPropertyView(FileViewerComp, { autoHeight: "fixed" }, { editorModeStatus: "both" });
    expect(screen.getByText(trans("prop.showVerticalScrollbar"))).toBeInTheDocument();
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.style },
    { mode: "layout" as const, shown: sectionNames.style, hidden: sectionNames.interaction },
  ])("shows $shown and not $hidden in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(FileViewerComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });
});
