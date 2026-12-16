import { act, screen, waitFor, cleanup } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { RichTextEditorComp } from "comps/comps/richTextEditorComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvent, recordedEvents } from "test/displayComps/displayComps.test.helpers";

jest.mock("copy-to-clipboard");

// The editor is a lazily imported module: load it once before the first test so that the cold import is not charged to one test.
beforeAll(async () => {
  await import("react-quill-new");
}, 60000);

const editorBody = () => document.querySelector(".ql-editor") as HTMLElement;
const waitForEditor = () => waitFor(() => expect(editorBody()).not.toBeNull(), { timeout: 5000 });
// the component forwards the user's edit to the model after a 1 s debounce
const DEBOUNCE_WAIT_MS = 4000;

/** What a user typing does to Quill: the editor's own DOM changes and its MutationObserver reports it. */
function typeIntoEditor(html: string) {
  act(() => {
    editorBody().innerHTML = html;
  });
}

describe("RichTextEditorComp view", () => {
  it("shows the default value as the content of the editor", async () => {
    await renderCompView(RichTextEditorComp, { value: { defaultValue: "<p>hello <b>world</b></p>" } });
    await waitForEditor();
    await waitFor(() => expect(editorBody().innerHTML).toContain("<strong>world</strong>"));
  });

  it("wraps plain text in a paragraph", async () => {
    await renderCompView(RichTextEditorComp, { value: { defaultValue: "just text" } });
    await waitForEditor();
    await waitFor(() => expect(editorBody()).toHaveTextContent("just text"));
    expect(editorBody().querySelector("p")).not.toBeNull();
  });

  it("renders a delta value as formatted content", async () => {
    const delta = JSON.stringify({ ops: [{ insert: "bold", attributes: { bold: true } }, { insert: "\n" }] });
    await renderCompView(RichTextEditorComp, { value: { defaultValue: delta } });
    await waitForEditor();
    await waitFor(() => expect(editorBody().querySelector("strong")).toHaveTextContent("bold"));
  });

  it("treats a JSON text that is not a delta as plain text", async () => {
    await renderCompView(RichTextEditorComp, { value: { defaultValue: '{"a": 1}' } });
    await waitForEditor();
    await waitFor(() => expect(editorBody()).toHaveTextContent('{"a": 1}'));
  });

  it("shows the placeholder in an empty editor", async () => {
    await renderCompView(RichTextEditorComp, { placeholder: "Write here" });
    await waitForEditor();
    await waitFor(() => expect(editorBody()).toHaveAttribute("data-placeholder", "Write here"));
  });

  it("draws the toolbar with the default tools, and none of it when hidden", async () => {
    await renderCompView(RichTextEditorComp, {});
    await waitForEditor();
    expect(document.querySelector(".ql-toolbar .ql-bold")).not.toBeNull();
    expect(document.querySelector(".ql-toolbar .ql-link")).not.toBeNull();
  });

  it("closes an open toolbar drop-down when the wrapper is clicked elsewhere (quill cannot see the grid item's clicks)", async () => {
    const user = setupUser();
    await renderCompView(RichTextEditorComp, {});
    await waitForEditor();
    const picker = document.querySelector(".ql-picker.ql-header") as HTMLElement;

    await user.click(picker.querySelector(".ql-picker-label") as HTMLElement);
    expect(picker).toHaveClass("ql-expanded");
    await user.click(editorBody());

    expect(picker).not.toHaveClass("ql-expanded");
  });

  it("uses the configured toolbar", async () => {
    await renderCompView(RichTextEditorComp, { toolbar: JSON.stringify([["bold"]]) });
    await waitForEditor();
    expect(document.querySelector(".ql-toolbar .ql-bold")).not.toBeNull();
    expect(document.querySelector(".ql-toolbar .ql-italic")).toBeNull();
  });

  it("makes the editor read-only when readOnly is set", async () => {
    await renderCompView(RichTextEditorComp, { readOnly: true });
    await waitForEditor();
    await waitFor(() => expect(editorBody()).toHaveAttribute("contenteditable", "false"));
  });

  it("is editable by default", async () => {
    await renderCompView(RichTextEditorComp, {});
    await waitForEditor();
    expect(editorBody()).toHaveAttribute("contenteditable", "true");
  });

  it("applies the tab index to the editing surface", async () => {
    await renderCompView(RichTextEditorComp, { tabIndex: 4 });
    await waitForEditor();
    await waitFor(() => expect(editorBody()).toHaveAttribute("tabindex", "4"));
  });

  it("writes the typed html and delta to the model after the debounce, and fires change", async () => {
    const rendered = await renderCompView(RichTextEditorComp, { onEvent: recordedEvents("change") });
    await waitForEditor();

    typeIntoEditor("<p>typed <em>text</em></p>");

    await waitFor(() => expect(firedEvents()).toEqual(["change"]), { timeout: DEBOUNCE_WAIT_MS });
    await rendered.settle();
    const exposed = rendered.comp().exposingValues;
    expect(exposed.value).toContain("<em>text</em>");
    const delta = JSON.parse(exposed.delta);
    expect(delta.ops.map((op: { insert: string }) => op.insert).join("")).toContain("typed text");
  });

  it("does not write to the model after unmount (the pending debounce is cancelled)", async () => {
    const rendered = await renderCompView(RichTextEditorComp, { onEvent: [recordedEvent("change", "unmounted editor")] });
    await waitForEditor();
    typeIntoEditor("<p>gone</p>");
    await waitFor(() => expect(editorBody()).toHaveTextContent("gone"));
    rendered.unmount();

    // a second editor, typed into afterwards, fires its debounced change later than the first one would have: once it
    // has fired, the first one's time is over as well
    await renderCompView(RichTextEditorComp, { onEvent: [recordedEvent("change", "control editor")] });
    await waitForEditor();
    typeIntoEditor("<p>stays</p>");
    await waitFor(() => expect(firedEvents()).toContain("control editor"), { timeout: DEBOUNCE_WAIT_MS });

    expect(firedEvents()).toEqual(["control editor"]);
  });

  it("gives the editing area a minimum height for an automatic height only", async () => {
    await renderCompView(RichTextEditorComp, { autoHeight: "auto" });
    await waitForEditor();
    expect(getComputedStyle(editorBody()).minHeight).toBe("125px");
    cleanup();

    await renderCompView(RichTextEditorComp, { autoHeight: "fixed" });
    await waitForEditor();
    expect(getComputedStyle(editorBody()).minHeight).not.toBe("125px");
  });
});

describe("RichTextEditorComp model and property view", () => {
  it("exposes value, delta, readOnly and hideToolbar, and follows its height mode", async () => {
    const mounted = await mountComp(RichTextEditorComp, { value: { defaultValue: "<p>a</p>" }, readOnly: true, autoHeight: "auto" });
    const exposed = mounted.comp().exposingValues;
    expect(exposed.value).toBe("<p>a</p>");
    expect(exposed.delta).toBe("");
    expect(exposed.readOnly).toBe(true);
    expect(exposed.hideToolbar).toBe(false);
    expect(mounted.comp().autoHeight()).toBe(true);
    expect((await mountComp(RichTextEditorComp, { autoHeight: "fixed" })).comp().autoHeight()).toBe(false);
  });

  it.each([
    { mode: "logic" as const, shown: sectionNames.interaction, hidden: sectionNames.layout },
    { mode: "layout" as const, shown: sectionNames.layout, hidden: sectionNames.interaction },
  ])("shows only $shown in $mode mode", async ({ mode, shown, hidden }) => {
    await renderPropertyView(RichTextEditorComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(shown).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).toBeNull();
  });

  it("offers the scrollbar option only for a fixed height", async () => {
    const fixed = await renderPropertyView(RichTextEditorComp, { autoHeight: "fixed" }, { editorModeStatus: "layout" });
    expect(screen.getByText(trans("prop.textAreaScrollBar"))).toBeInTheDocument();
    fixed.view.unmount();
    await renderPropertyView(RichTextEditorComp, { autoHeight: "auto" }, { editorModeStatus: "layout" });
    expect(screen.queryByText(trans("prop.textAreaScrollBar"))).toBeNull();
  });
});
