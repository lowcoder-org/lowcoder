import { act, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { TextAreaComp } from "comps/comps/textInputComp/textAreaComp";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { callMethod, installEventRecorder, mountLinked, scriptedEvents } from "test/inputComps/inputEvents.test.helpers";

const LABEL = "Notes";
const MAX_LENGTH = 5;
const TYPED = "hello";
const TEXTAREA_DEBOUNCE_MS = 50; // INPUT_DEFAULT_ONCHANGE_DEBOUNCE of the TextArea wrapper
const HOOK_DEBOUNCE_MS = 100; // the commit debounce of useTextInputProps
const DRAIN_MS = (TEXTAREA_DEBOUNCE_MS + HOOK_DEBOUNCE_MS) * 2;

const area = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const exposed = (rendered: { comp: () => any }) => rendered.comp().exposingValues;

describe("TextAreaComp model", () => {
  it("exposes value, placeholder and validation; autoHeight follows the height option", async () => {
    const fixed = await mountLinked(TextAreaComp, { defaultValue: "a\nb", placeholder: "notes" });
    expect(fixed.comp().exposingValues).toMatchObject({ value: "a\nb", placeholder: "notes", invalid: false });
    expect((fixed.comp() as any).autoHeight()).toBe(false);
    const auto = await mountLinked(TextAreaComp, { autoHeight: "auto" });
    expect((auto.comp() as any).autoHeight()).toBe(true);
  });

  it.each([
    { name: "above maxLength", config: { defaultValue: "abcdef", maxLength: MAX_LENGTH }, invalid: true },
    { name: "at maxLength", config: { defaultValue: "abcde", maxLength: MAX_LENGTH }, invalid: false },
    { name: "empty and required", config: { required: true }, invalid: true },
  ])("is invalid=$invalid for text $name", async ({ config, invalid }) => {
    const mounted = await mountLinked(TextAreaComp, config);
    expect(mounted.comp().exposingValues.invalid).toBe(invalid);
  });

  it("setValue, clearValue, focus and blur are exposed", async () => {
    const mounted = await mountLinked(TextAreaComp, {});
    callMethod(mounted.dispatch, "setValue", TYPED);
    expect(mounted.comp().exposingValues.value).toBe(TYPED);
    callMethod(mounted.dispatch, "clearValue");
    expect(mounted.comp().exposingValues.value).toBe("");
    const names = (mounted.comp() as any).getMethodConfig().map((method: { name: string }) => method.name);
    expect(names).toEqual(expect.arrayContaining(["focus", "blur"]));
  });
});

describe("TextAreaComp view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    act(() => {
      jest.advanceTimersByTime(DRAIN_MS);
    });
    jest.useRealTimers();
  });

  it("types multi-line text, commits it on blur and fires focus, change and blur", async () => {
    const fired = installEventRecorder();
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(TextAreaComp, { onEvent: scriptedEvents("focus", "change", "blur") });
    await user.type(area(), "ab{Enter}cd");
    await user.tab();
    await waitFor(() => expect(exposed(rendered).value).toBe("ab\ncd"));
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["focus", "change", "blur"])));
  });

  it("shows the maximum length message once the text is too long", async () => {
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(TextAreaComp, { label: { text: LABEL }, maxLength: MAX_LENGTH });
    await user.type(area(), "abcdef");
    expect(await screen.findByText(trans("validationDesc.maxLength", { length: 6, maxLength: MAX_LENGTH }))).toBeInTheDocument();
    await waitFor(() => expect(exposed(rendered).value).toBe("abcdef"));
  });

  it("shows the default value, a clear button, the tab index, and is disabled when configured", async () => {
    await renderCompView(TextAreaComp, { defaultValue: "abc", allowClear: true, tabIndex: 7, disabled: "true", readOnly: true });
    expect(area()).toHaveValue("abc");
    expect(area()).toBeDisabled();
    expect(area()).toHaveAttribute("readonly");
    expect(area()).toHaveAttribute("tabindex", "7");
    expect(document.querySelector(".ant-input-clear-icon")).not.toBeNull();
  });

  it("focus and blur methods act on the rendered textarea", async () => {
    const rendered = await renderCompView(TextAreaComp, {});
    callMethod(rendered.dispatch, "focus");
    await waitFor(() => expect(area()).toHaveFocus());
    callMethod(rendered.dispatch, "blur");
    await waitFor(() => expect(area()).not.toHaveFocus());
  });

  describe("unmounted right after typing", () => {
    let uncaught: string[];
    let comp: any;

    beforeEach(async () => {
      uncaught = [];
      registerRestorer(() => jest.useRealTimers());
      const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
      registerRestorer(() => consoleError.mockRestore());
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(TextAreaComp, {});
      await user.type(area(), TYPED);
      comp = rendered.comp();
      rendered.unmount();
      // fake timers rethrow what a timer callback throws out of the advance, as a browser reports it uncaught
      try {
        act(() => {
          jest.advanceTimersByTime(DRAIN_MS);
        });
      } catch (error) {
        uncaught.push((error as Error).message);
      }
    });

    it("never commits the abandoned text", () => {
      expect(comp.exposingValues.value).toBe("");
    });

    // COV-DEF-032: typing then unmounting inside the field's debounce window throws in the comp's change handler (plans/coverage-defects.md)
    it.failing("COV-DEF-032 raises no uncaught error when the textarea's pending change fires after the view unmounted", () => {
      console.log(`[textAreaComp] uncaught errors after unmount: ${JSON.stringify(uncaught)}`);
      expect(uncaught).toEqual([]);
    });
  });
});

describe("TextAreaComp property view", () => {
  it.each([
    { mode: "logic" as const, present: [sectionNames.interaction, sectionNames.layout, sectionNames.advanced, sectionNames.validation], absent: [sectionNames.style] },
    { mode: "layout" as const, present: [sectionNames.style, sectionNames.labelStyle], absent: [sectionNames.interaction, sectionNames.validation] },
    { mode: "both" as const, present: [sectionNames.interaction, sectionNames.validation, sectionNames.style], absent: [] },
  ])("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(TextAreaComp, {}, { editorModeStatus: mode });
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });

  it("offers the scroll bar option only for a fixed height", async () => {
    await renderPropertyView(TextAreaComp, { autoHeight: "fixed" }, { editorModeStatus: "logic" });
    expect(screen.getAllByText(trans("prop.textAreaScrollBar")).length).toBeGreaterThan(0);
    document.body.innerHTML = "";
    await renderPropertyView(TextAreaComp, { autoHeight: "auto" }, { editorModeStatus: "logic" });
    expect(screen.queryByText(trans("prop.textAreaScrollBar"))).toBeNull();
  });
});
