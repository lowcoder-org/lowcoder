import { act, screen, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { TextComp } from "comps/comps/textComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvent, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;


// the styled outer box: the only element that carries the alignment as inline style
const container = () => document.querySelector("div[style*='justify-content']") as HTMLElement;

describe("TextComp view", () => {
  // `react-markdown` is replaced by a pass-through in the shared jest config (config/test/mocks/react-markdown.js), so the
  // markdown mode is told apart from the text mode by what the component itself does: the whitespace styling of the text mode.
  it("preserves whitespace in text mode but not in the default markdown mode", async () => {
    await renderCompView(TextComp, { text: { defaultValue: "line one\n\nline two" } });
    expect(container()).not.toHaveStyle({ whiteSpace: "break-spaces" });
    cleanup();

    await renderCompView(TextComp, { type: "text", text: { defaultValue: "line one\n\nline two" } });
    expect(container()).toHaveStyle({ whiteSpace: "break-spaces" });
  });

  it("passes the markdown source to the renderer in markdown mode", async () => {
    await renderCompView(TextComp, { type: "markdown", text: { defaultValue: "# Title" } });
    expect(await screen.findByText("# Title")).toBeInTheDocument();
  });

  it("evaluates expressions inside the text", async () => {
    await renderCompView(TextComp, { type: "text", text: { defaultValue: "total: {{1 + 2}}" } });
    expect(screen.getByText("total: 3")).toBeInTheDocument();
  });

  it.each([
    { horizontalAlignment: "left", justifyContent: "left" },
    { horizontalAlignment: "center", justifyContent: "center" },
    { horizontalAlignment: "right", justifyContent: "right" },
  ])("aligns the text $horizontalAlignment", async ({ horizontalAlignment, justifyContent }) => {
    await renderCompView(TextComp, { type: "text", text: { defaultValue: "text-anchor" }, horizontalAlignment });
    expect(container()).toHaveStyle({ justifyContent });
  });

  it.each([
    { autoHeight: "fixed", verticalAlignment: "flex-end", alignItems: "flex-end" },
    { autoHeight: "auto", verticalAlignment: "flex-end", alignItems: "center" },
  ])("places the text vertically for height $autoHeight and alignment $verticalAlignment", async ({ autoHeight, verticalAlignment, alignItems }) => {
    await renderCompView(TextComp, { type: "text", text: { defaultValue: "text-anchor" }, autoHeight, verticalAlignment });
    expect(container()).toHaveStyle({ alignItems });
  });

  it("applies the style colour and background", async () => {
    await renderCompView(TextComp, { type: "text", text: { defaultValue: "text-anchor" }, style: { text: "#aa0000", background: "#00aa00" } });
    expect(container()).toHaveStyle({ color: "#aa0000", background: "#00aa00" });
  });

  it("falls back to a square 4px corner and no border when the style sets none", async () => {
    await renderCompView(TextComp, { type: "text", text: { defaultValue: "text-anchor" } });
    expect(container()).toHaveStyle({ borderRadius: "4px", borderWidth: "0px", borderStyle: "solid" });
  });

  it("uses the radius, border width, border style, text transform and decoration of the style", async () => {
    await renderCompView(TextComp, {
      type: "text",
      text: { defaultValue: "text-anchor" },
      style: { radius: "9px", borderWidth: "3px", borderStyle: "dashed", border: "#123456", textTransform: "uppercase", textDecoration: "underline" },
    });
    expect(container()).toHaveStyle({
      borderRadius: "9px",
      borderWidth: "3px",
      borderStyle: "dashed",
      borderColor: "#123456",
      textTransform: "uppercase",
      textDecoration: "underline",
    });
  });

  it("follows a change of the alignments and the type after it was first drawn", async () => {
    const rendered = await renderCompView(TextComp, { type: "text", autoHeight: "fixed", text: { defaultValue: "text-anchor" } });

    await act(async () => {
      rendered.comp().children.horizontalAlignment.dispatchChangeValueAction("center");
      rendered.comp().children.verticalAlignment.dispatchChangeValueAction("flex-end");
    });
    await rendered.settle();
    expect(container()).toHaveStyle({ justifyContent: "center", alignItems: "flex-end" });

    await act(async () => {
      rendered.comp().children.type.dispatchChangeValueAction("markdown");
    });
    await rendered.settle();
    expect(container()).not.toHaveStyle({ whiteSpace: "break-spaces" });
  });

  it("fires the click handler that is set now, not the one the text was first drawn with", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(TextComp, { type: "text", text: { defaultValue: "text-anchor" }, onEvent: recordedEvents("click") });
      const onEvent = rendered.comp().children.onEvent;
      await act(async () => {
        onEvent.dispatch(onEvent.changeValueAction([recordedEvent("click", "second handler")] as any));
      });
      await rendered.settle();

      await user.click(container());
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });

      expect(firedEvents()).toEqual(["second handler"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("fires click after the double-click window and doubleClick for two quick clicks", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      await renderCompView(TextComp, { type: "text", text: { defaultValue: "text-anchor" }, onEvent: recordedEvents("click", "doubleClick") });

      await user.click(container());
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });
      expect(firedEvents()).toEqual(["click"]);

      await user.dblClick(container());
      act(() => {
        jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
      });
      expect(firedEvents()).toEqual(["click", "doubleClick"]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("shows the changed text when the model's text changes", async () => {
    const rendered = await renderCompView(TextComp, { type: "text", text: { defaultValue: "before" } });
    expect(screen.getByText("before")).toBeInTheDocument();

    act(() => {
      rendered.comp().children.text.getView().onChange("after");
    });
    await rendered.settle();

    expect(screen.getByText("after")).toBeInTheDocument();
  });
});

describe("TextComp model and property view", () => {
  it("exposes the text and follows its height mode", async () => {
    const mounted = await mountComp(TextComp, { text: { defaultValue: "hello" }, autoHeight: "auto" });
    expect(mounted.comp().exposingValues.text).toBe("hello");
    expect(mounted.comp().autoHeight()).toBe(true);
    expect((await mountComp(TextComp, { autoHeight: "fixed" })).comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(TextComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the scrollbar and vertical alignment options only for a fixed height", async () => {
    const fixed = await renderPropertyView(TextComp, { autoHeight: "fixed" }, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("prop.contentScrollbar"))).toBeInTheDocument();
    expect(screen.getByText(trans("textShow.verticalAlignment"))).toBeInTheDocument();
    fixed.view.unmount();

    await renderPropertyView(TextComp, { autoHeight: "auto" }, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("prop.contentScrollbar"))).toBeNull();
    expect(screen.queryByText(trans("textShow.verticalAlignment"))).toBeNull();
    expect(screen.getByText(trans("textShow.horizontalAlignment"))).toBeInTheDocument();
  });
});
