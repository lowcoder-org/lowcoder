import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { MentionComp } from "comps/comps/textInputComp/mentionComp";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { callMethod, installEventRecorder, mountLinked, scriptedEvents } from "test/inputComps/inputEvents.test.helpers";

const LABEL = "Comment";
const CUSTOM_RULE_MESSAGE = "custom rule failed";
const MIN_LENGTH = 4;

const area = () => screen.getByRole("textbox") as HTMLTextAreaElement;
/**
 * The field is controlled by the comp's value, which reaches the view one debounced render after each change (50 ms,
 * ROOT_VIEW_UPDATE_DEBOUNCE). user-event types faster than a person, so each character waits for the view to catch up.
 */
async function typeSlowly(user: ReturnType<typeof setupUser>, rendered: { settle: () => Promise<void> }, text: string) {
  for (const character of text) {
    await user.type(area(), character);
    await rendered.settle();
  }
}
const exposed = (rendered: { comp: () => any }) => rendered.comp().exposingValues;

describe("MentionComp model", () => {
  it("exposes value, placeholder, hidden, disabled and the invalid state, empty by default", async () => {
    const mounted = await mountLinked(MentionComp, { placeholder: "say" });
    expect(mounted.comp().exposingValues).toMatchObject({ value: "", placeholder: "say", invalid: false, hidden: false, disabled: false });
  });

  it("follows the default value and offers setValue and clearValue", async () => {
    const mounted = await mountLinked(MentionComp, { defaultValue: "hi @Ann" });
    expect(mounted.comp().exposingValues.value).toBe("hi @Ann");
    callMethod(mounted.dispatch, "setValue", "x");
    expect(mounted.comp().exposingValues.value).toBe("x");
    callMethod(mounted.dispatch, "clearValue");
    expect(mounted.comp().exposingValues.value).toBe("");
    const names = (mounted.comp() as any).getMethodConfig().map((method: { name: string }) => method.name);
    expect(names).toEqual(expect.arrayContaining(["focus", "blur"]));
  });

  it("autoHeight follows the height option", async () => {
    expect(((await mountLinked(MentionComp, { autoHeight: "auto" })).comp() as any).autoHeight()).toBe(true);
    expect(((await mountLinked(MentionComp, { autoHeight: "fixed" })).comp() as any).autoHeight()).toBe(false);
  });
});

describe("MentionComp view", () => {
  it("shows the default value and the placeholder", async () => {
    await renderCompView(MentionComp, { label: { text: LABEL }, defaultValue: "hello", placeholder: "say" });
    expect(area()).toHaveValue("hello");
    expect(screen.getByText(LABEL)).toBeInTheDocument();
  });

  it("commits typed text, fires focus, change and blur, and stores the text", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(MentionComp, { onEvent: scriptedEvents("focus", "change", "blur") });
    await user.click(area());
    await typeSlowly(user, rendered, "hi @Ann");
    await waitFor(() => expect(exposed(rendered).value).toBe("hi @Ann"));
    expect(fired).toEqual(expect.arrayContaining(["focus", "change"]));
    act(() => area().blur());
    await waitFor(() => expect(fired).toContain("blur"));
  });

  it("fires submit on Shift+Enter only", async () => {
    const fired = installEventRecorder();
    await renderCompView(MentionComp, { onEvent: scriptedEvents("submit") });
    fireEvent.keyDown(area(), { key: "Enter", keyCode: 13, which: 13 });
    expect(fired).toEqual([]);
    fireEvent.keyDown(area(), { key: "Enter", keyCode: 13, which: 13, shiftKey: true });
    await waitFor(() => expect(fired).toEqual(["submit"]));
  });

  it("validates only after the field was focused and publishes invalid with the error status", async () => {
    const user = setupUser();
    const rendered = await renderCompView(MentionComp, { label: { text: LABEL }, minLength: MIN_LENGTH, defaultValue: "ab" });
    expect(document.querySelector(".ant-mentions-status-error")).toBeNull();
    expect(exposed(rendered).invalid).toBe(false);
    await user.click(area());
    await typeSlowly(user, rendered, "c");
    await waitFor(() => expect(exposed(rendered).invalid).toBe(true));
    expect(document.querySelector(".ant-mentions-status-error")).not.toBeNull();
    await typeSlowly(user, rendered, "d");
    await waitFor(() => expect(exposed(rendered).invalid).toBe(false));
    expect(document.querySelector(".ant-mentions-status-error")).toBeNull();
  });

  it("applies a custom rule as the error status once the field was focused", async () => {
    const user = setupUser();
    const rendered = await renderCompView(MentionComp, { customRule: CUSTOM_RULE_MESSAGE, defaultValue: "x" });
    expect(document.querySelector(".ant-mentions-status-error")).toBeNull();
    await user.click(area());
    await typeSlowly(user, rendered, "y");
    await waitFor(() => expect(exposed(rendered).invalid).toBe(true));
    expect(document.querySelector(".ant-mentions-status-error")).not.toBeNull();
  });

  it("is read-only and disabled when configured", async () => {
    await renderCompView(MentionComp, { readOnly: true, disabled: "true" });
    expect(area()).toHaveAttribute("readonly");
    expect(area()).toBeDisabled();
  });

});

describe("MentionComp focus methods", () => {
  let rendered: Awaited<ReturnType<typeof renderCompView>>;

  beforeEach(async () => {
    rendered = await renderCompView(MentionComp, {});
    callMethod(rendered.dispatch, "focus");
    await rendered.settle();
  });

  it("exposes focus and blur as methods of the component", () => {
    const names = (rendered.comp() as any).getMethodConfig().map((method: { name: string }) => method.name);
    expect(names).toEqual(expect.arrayContaining(["focus", "blur"]));
  });

  // COV-DEF-034: the mention field is never bound to the comp's viewRef, so focus() does nothing (plans/coverage-defects.md)
  it.failing("COV-DEF-034 focus() puts the keyboard focus into the mention field", async () => {
    await waitFor(() => expect(area()).toHaveFocus());
  });
});

describe("MentionComp property view", () => {
  it.each([
    { mode: "logic" as const, present: [sectionNames.interaction, sectionNames.validation, trans("mention.mentionList")], absent: [sectionNames.style] },
    { mode: "layout" as const, present: [sectionNames.style, sectionNames.animationStyle], absent: [sectionNames.interaction, sectionNames.validation, trans("mention.mentionList")] },
    { mode: "both" as const, present: [sectionNames.interaction, sectionNames.validation, sectionNames.style, trans("mention.mentionList")], absent: [] },
  ])("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(MentionComp, {}, { editorModeStatus: mode });
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });
});

describe("MentionComp validation message", () => {
  beforeEach(async () => {
    const user = setupUser();
    const rendered = await renderCompView(MentionComp, { label: { text: LABEL }, minLength: MIN_LENGTH, defaultValue: "ab" });
    await user.click(area());
    await typeSlowly(user, rendered, "c");
    await waitFor(() => expect(exposed(rendered).invalid).toBe(true));
    await rendered.settle();
  });

  it("marks the field invalid while the message is not asserted here", () => {
    expect(document.querySelector(".ant-mentions-status-error")).not.toBeNull();
  });

  // COV-DEF-035: the mention comp never shows the validation message under the field (plans/coverage-defects.md)
  it.failing("COV-DEF-035 shows the minimum length message under a mention field that is invalid", () => {
    expect(screen.getByText(trans("validationDesc.minLength", { length: 3, minLength: MIN_LENGTH }))).toBeInTheDocument();
  });
});
