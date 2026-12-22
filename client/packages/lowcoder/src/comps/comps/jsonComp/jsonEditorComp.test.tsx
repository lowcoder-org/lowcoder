import { act, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { JsonEditorComp } from "./jsonEditorComp";
import { defaultData } from "./jsonConstants";
import { evalAndReduceWithExposing } from "comps/utils";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { createEventRecorder } from "test/inputComps/selectInput.test.helpers";

const RECORDER = "__jsonEditorTestRecord";
const DOC = { city: "Prague", tags: ["a"] };
const DOC_EXPRESSION = `{{${JSON.stringify(DOC)}}}`;

// jsdom has no layout: CodeMirror measures text through Range.getClientRects / getBoundingClientRect, which jsdom lacks.
// The empty rectangles make it measure nothing, which is all an edit through the keyboard needs.
function stubRangeGeometry() {
  const empty = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  restoreProperty(Range.prototype, "getClientRects", Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects"));
  restoreProperty(Range.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect"));
  Object.defineProperty(Range.prototype, "getClientRects", { configurable: true, writable: true, value: () => [] });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", { configurable: true, writable: true, value: () => empty });
}

const editor = () => document.querySelector(".cm-content") as HTMLElement;

describe("JsonEditorComp model", () => {
  it("a comp created without data holds the sample json", () => {
    const comp: any = evalAndReduceWithExposing(new JsonEditorComp({ dispatch: () => {} }));
    expect(comp.exposingValues.value).toEqual(defaultData);
  });

  it("migrates the old 'default' key to value and adds the missing label", async () => {
    const mounted = await mountComp(JsonEditorComp, { default: DOC_EXPRESSION });
    const comp: any = mounted.comp();
    expect(comp.children.value.getView().value).toEqual(DOC);
    expect(comp.children.label.getView).toBeDefined();
  });

  it("reports autoHeight from its control", async () => {
    const auto: any = (await mountComp(JsonEditorComp, { value: DOC_EXPRESSION, autoHeight: "auto" })).comp();
    const fixed: any = (await mountComp(JsonEditorComp, { value: DOC_EXPRESSION, autoHeight: "fixed" })).comp();
    expect(auto.autoHeight()).toBe(true);
    expect(fixed.autoHeight()).toBe(false);
  });
});

describe("JsonEditorComp view", () => {
  it("shows the json of the value pretty printed in the editor", async () => {
    await renderCompView(JsonEditorComp, { value: DOC_EXPRESSION });
    await waitFor(() => expect(editor()).not.toBeNull());
    expect(editor().textContent).toContain('"city": "Prague"');
    expect(editor().textContent).toContain('"tags"');
  });

  it("exposes a valid edit as the new value and records a change event", async () => {
    stubRangeGeometry();
    const user = setupUser();
    let rendered: Awaited<ReturnType<typeof renderCompView<typeof JsonEditorComp>>>;
    const recorder = createEventRecorder<unknown>(RECORDER, () => (rendered.comp().exposingValues as any).value);
    rendered = await renderCompView(JsonEditorComp, { value: "{{{}}}", onEvent: recorder.dsl("change") });
    await waitFor(() => expect(editor()).not.toBeNull());

    await user.click(editor());
    await user.keyboard("{Control>}a{/Control}");
    await user.paste('{"typed": 1}');
    await rendered.settle();

    await waitFor(() => expect(recorder.names()).toContain("change"));
    expect((rendered.comp().exposingValues as any).value).toEqual({ typed: 1 });
  });

  it("ignores an edit that is not valid json", async () => {
    stubRangeGeometry();
    const user = setupUser();
    const recorder = createEventRecorder(RECORDER);
    const rendered = await renderCompView(JsonEditorComp, { value: DOC_EXPRESSION, onEvent: recorder.dsl("change") });
    await waitFor(() => expect(editor()).not.toBeNull());

    await user.click(editor());
    await user.keyboard("{Control>}a{/Control}");
    await user.paste("{not json");
    await rendered.settle();

    expect(recorder.names()).toEqual([]);
    expect((rendered.comp().exposingValues as any).value).toEqual(DOC);
  });

  it("removes the editor from the page when the view is unmounted", async () => {
    const rendered = await renderCompView(JsonEditorComp, { value: DOC_EXPRESSION });
    await waitFor(() => expect(editor()).not.toBeNull());
    rendered.unmount();
    expect(document.querySelector(".cm-editor")).toBeNull();
  });

  it("rebuilds the editor when the vertical scrollbar switch changes", async () => {
    const rendered = await renderCompView(JsonEditorComp, { value: DOC_EXPRESSION, showVerticalScrollbar: false });
    await waitFor(() => expect(editor()).not.toBeNull());
    const before = document.querySelector(".cm-editor") as HTMLElement;
    await act(async () => {
      (rendered.comp() as any).children.showVerticalScrollbar.dispatchChangeValueAction(true);
    });
    await rendered.settle();
    await waitFor(() => expect(document.querySelector(".cm-editor")).not.toBe(before));
    expect(before.isConnected).toBe(false);
    expect(document.querySelectorAll(".cm-editor")).toHaveLength(1);
    expect(editor().textContent).toContain('"city": "Prague"');
  });
});

describe("JsonEditorComp property view", () => {
  it("shows the value, interaction, height, layout and style sections in the both mode", async () => {
    await renderPropertyView(JsonEditorComp, { value: DOC_EXPRESSION, autoHeight: "fixed" }, { editorModeStatus: "both" });
    [sectionNames.basic, sectionNames.interaction, sectionNames.layout, sectionNames.style, sectionNames.animationStyle].forEach((name) =>
      expect(screen.queryAllByText(name).length).toBeGreaterThan(0)
    );
    expect(screen.queryAllByText(trans("prop.showVerticalScrollbar")).length).toBeGreaterThan(0);
  });

  it("hides the style sections in the logic mode", async () => {
    await renderPropertyView(JsonEditorComp, { value: DOC_EXPRESSION }, { editorModeStatus: "logic" });
    expect(screen.queryAllByText(sectionNames.interaction).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(sectionNames.style)).toHaveLength(0);
  });

  it("hides the interaction section in the layout mode", async () => {
    await renderPropertyView(JsonEditorComp, { value: DOC_EXPRESSION }, { editorModeStatus: "layout" });
    expect(screen.queryAllByText(sectionNames.interaction)).toHaveLength(0);
    expect(screen.queryAllByText(sectionNames.style).length).toBeGreaterThan(0);
  });

  it("hides the vertical scrollbar switch for automatic height", async () => {
    await renderPropertyView(JsonEditorComp, { value: DOC_EXPRESSION, autoHeight: "auto" }, { editorModeStatus: "both" });
    expect(screen.queryAllByText(trans("prop.showVerticalScrollbar"))).toHaveLength(0);
  });
});
