import { act, screen, waitFor } from "@testing-library/react";
import { changeChildAction } from "lowcoder-core";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { InputComp } from "comps/comps/textInputComp/inputComp";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { callMethod, installEventRecorder, mountLinked, scriptedEvents } from "test/inputComps/inputEvents.test.helpers";

const LABEL = "Name";
const CUSTOM_RULE_MESSAGE = "custom rule failed";
const TYPED = "hello";
const MIN_LENGTH = 3;
const MAX_LENGTH = 5;
const INPUT_DEBOUNCE_MS = 50; // INPUT_DEFAULT_ONCHANGE_DEBOUNCE of lowcoder-design's Input, which the comp's field is
const HOOK_DEBOUNCE_MS = 100; // the commit debounce of useTextInputProps
const DEBOUNCE_DRAIN_MS = (INPUT_DEBOUNCE_MS + HOOK_DEBOUNCE_MS) * 2;

const exposed = (rendered: { comp: () => any }) => rendered.comp().exposingValues;
const textbox = () => screen.getByRole("textbox") as HTMLInputElement;

describe("InputComp model", () => {
  it("exposes an empty value, the placeholder and required flag", async () => {
    const mounted = await mountLinked(InputComp, { placeholder: "type here", required: true });
    expect(mounted.comp().exposingValues).toMatchObject({ value: "", placeholder: "type here", required: true });
  });

  it("follows the default value and migrates an old value-only DSL into it", async () => {
    expect((await mountLinked(InputComp, { defaultValue: "abc" })).comp().exposingValues.value).toBe("abc");
    expect((await mountLinked(InputComp, { value: "old" })).comp().exposingValues.value).toBe("old");
  });

  it("setValue, clearValue and the ref methods are exposed", async () => {
    const mounted = await mountLinked(InputComp, {});
    callMethod(mounted.dispatch, "setValue", TYPED);
    expect(mounted.comp().exposingValues.value).toBe(TYPED);
    callMethod(mounted.dispatch, "clearValue");
    expect(mounted.comp().exposingValues.value).toBe("");
    const names = (mounted.comp() as any).getMethodConfig().map((method: { name: string }) => method.name);
    expect(names).toEqual(expect.arrayContaining(["focus", "blur", "select", "setSelectionRange", "click", "setRangeText"]));
  });

  it.each([
    { name: "empty and required", config: { required: true }, invalid: true },
    { name: "empty and optional", config: {}, invalid: false },
    { name: "shorter than minLength", config: { defaultValue: "ab", minLength: MIN_LENGTH }, invalid: true },
    { name: "exactly minLength", config: { defaultValue: "abc", minLength: MIN_LENGTH }, invalid: false },
    { name: "longer than maxLength", config: { defaultValue: "abcdef", maxLength: MAX_LENGTH }, invalid: true },
    { name: "exactly maxLength", config: { defaultValue: "abcde", maxLength: MAX_LENGTH }, invalid: false },
    { name: "not an email", config: { defaultValue: "nobody", validationType: "Email" }, invalid: true },
    { name: "an email", config: { defaultValue: "me@example.com", validationType: "Email" }, invalid: false },
    { name: "not a URL", config: { defaultValue: "nope", validationType: "URL" }, invalid: true },
    { name: "a URL", config: { defaultValue: "https://example.com", validationType: "URL" }, invalid: false },
    { name: "not matching the regex", config: { defaultValue: "abc", validationType: "Regex", regex: "^\\d+$" }, invalid: true },
    { name: "matching the regex", config: { defaultValue: "123", validationType: "Regex", regex: "^\\d+$" }, invalid: false },
    { name: "with a custom rule message", config: { defaultValue: "fine", customRule: CUSTOM_RULE_MESSAGE }, invalid: true },
  ])("is invalid=$invalid when the value is $name", async ({ config, invalid }) => {
    const mounted = await mountLinked(InputComp, config);
    expect(mounted.comp().exposingValues.invalid).toBe(invalid);
  });
});

describe("InputComp view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    // the field's own and the comp's debounced commits (COV-DEF-032) must land while the view is still mounted
    act(() => {
      jest.advanceTimersByTime(DEBOUNCE_DRAIN_MS);
    });
    jest.useRealTimers();
  });

  it("shows the default value, the placeholder and the label", async () => {
    await renderCompView(InputComp, { label: { text: LABEL }, defaultValue: "abc", placeholder: "type here" });
    expect(textbox()).toHaveValue("abc");
    expect(screen.getByText(LABEL)).toBeInTheDocument();
    expect(textbox()).toHaveAttribute("placeholder", "type here");
  });

  it("shows a value set from outside while the field is untouched", async () => {
    const rendered = await renderCompView(InputComp, {});
    callMethod(rendered.dispatch, "setValue", "from script");
    await waitFor(() => expect(textbox()).toHaveValue("from script"));
  });

  it("commits typed text on blur (flushing the debounce) and fires focus, change and blur in order", async () => {
    const fired = installEventRecorder();
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(InputComp, { onEvent: scriptedEvents("focus", "change", "blur") });
    await user.click(textbox());
    await user.type(textbox(), TYPED);
    await user.tab();
    await waitFor(() => expect(exposed(rendered).value).toBe(TYPED));
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["focus", "change", "blur"])));
    expect(fired.indexOf("focus")).toBeLessThan(fired.indexOf("change"));
  });

  it("fires submit on Enter", async () => {
    const fired = installEventRecorder();
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(InputComp, { onEvent: scriptedEvents("submit") });
    await user.type(textbox(), "x{Enter}");
    await waitFor(() => expect(fired).toContain("submit"));
    await waitFor(() => expect(exposed(rendered).value).toBe("x"));
  });

  it.each([
    { name: "too short", config: { minLength: MIN_LENGTH }, typed: "ab", message: trans("validationDesc.minLength", { length: 2, minLength: MIN_LENGTH }) },
    { name: "too long", config: { maxLength: MAX_LENGTH }, typed: "abcdef", message: trans("validationDesc.maxLength", { length: 6, maxLength: MAX_LENGTH }) },
    { name: "not an email", config: { validationType: "Email" }, typed: "nobody", message: trans("validationDesc.email") },
    { name: "not a URL", config: { validationType: "URL" }, typed: "nope", message: trans("validationDesc.url") },
    { name: "not matching the regex", config: { validationType: "Regex", regex: "^\\d+$" }, typed: "abc", message: trans("validationDesc.regex") },
  ])("shows the message for text that is $name once it is typed", async ({ config, typed, message }) => {
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(InputComp, { label: { text: LABEL }, ...config });
    await user.type(textbox(), typed);
    expect(await screen.findByText(message)).toBeInTheDocument();
    // let the debounced commits land before the view goes away (see COV-DEF-032)
    await waitFor(() => expect(exposed(rendered).value).toBe(typed));
  });

  it.each([
    { showValidationWhenEmpty: true, shown: true },
    { showValidationWhenEmpty: false, shown: false },
  ])("a cleared required field shows the required message: $shown (showValidationWhenEmpty=$showValidationWhenEmpty)", async ({ showValidationWhenEmpty, shown }) => {
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(InputComp, {
      label: { text: LABEL },
      required: true,
      showValidationWhenEmpty,
      defaultValue: "a",
    });
    await user.type(textbox(), "b");
    expect(screen.queryByText(trans("prop.required"))).toBeNull();
    await user.clear(textbox());
    await waitFor(() => expect(exposed(rendered).value).toBe(""));
    await rendered.settle();
    if (shown) {
      expect(await screen.findByText(trans("prop.required"))).toBeInTheDocument();
    } else {
      expect(screen.queryByText(trans("prop.required"))).toBeNull();
    }
  });

  it("re-validates a touched field when the custom rule changes", async () => {
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(InputComp, { label: { text: LABEL } });
    await user.type(textbox(), "a");
    await waitFor(() => expect(exposed(rendered).value).toBe("a"));
    await rendered.settle();
    rendered.dispatch(changeChildAction("customRule", CUSTOM_RULE_MESSAGE, false));
    expect(await screen.findByText(CUSTOM_RULE_MESSAGE)).toBeInTheDocument();
  });

  it("shows no message before the field is used, even for an invalid default", async () => {
    await renderCompView(InputComp, { label: { text: LABEL }, minLength: MAX_LENGTH, defaultValue: "a" });
    expect(screen.queryByText(/validationDesc|at least|least/i)).toBeNull();
    expect(textbox()).toHaveValue("a");
  });

  it("renders the count, a clear button, the prefix icon, the tab index, readOnly and disabled", async () => {
    await renderCompView(InputComp, {
      defaultValue: "abc",
      showCount: true,
      allowClear: true,
      prefixIcon: "/icon:solid/AngleUp",
      suffixIcon: "/icon:solid/AngleUp",
      tabIndex: 5,
    });
    expect(document.querySelector(".ant-input-show-count-suffix")?.textContent).toBe("3");
    expect(document.querySelector(".ant-input-clear-icon")).not.toBeNull();
    expect(document.querySelector(".ant-input-prefix svg, .ant-input-prefix .anticon")).not.toBeNull();
    expect(textbox()).toHaveAttribute("tabindex", "5");
  });

  it("is read-only and disabled when configured", async () => {
    await renderCompView(InputComp, { readOnly: true, disabled: "true" });
    expect(textbox()).toHaveAttribute("readonly");
    expect(textbox()).toBeDisabled();
  });

  it("focus and blur methods act on the rendered input", async () => {
    const rendered = await renderCompView(InputComp, { defaultValue: "abc" });
    callMethod(rendered.dispatch, "focus");
    await waitFor(() => expect(textbox()).toHaveFocus());
    callMethod(rendered.dispatch, "blur");
    await waitFor(() => expect(textbox()).not.toHaveFocus());
  });
});

describe("InputComp property view", () => {
  it.each([
    { mode: "logic" as const, present: [sectionNames.interaction, sectionNames.validation, sectionNames.advanced], absent: [sectionNames.style, sectionNames.labelStyle] },
    { mode: "layout" as const, present: [sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle], absent: [sectionNames.interaction, sectionNames.validation, sectionNames.advanced] },
    { mode: "both" as const, present: [sectionNames.interaction, sectionNames.validation, sectionNames.style], absent: [] },
  ])("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(InputComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(sectionNames.basic).length).toBeGreaterThan(0);
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });

  it("offers the regex field only for the Regex text type", async () => {
    await renderPropertyView(InputComp, { validationType: "Text" }, { editorModeStatus: "logic" });
    expect(screen.queryByText(trans("prop.regex"))).toBeNull();
    document.body.innerHTML = "";
    await renderPropertyView(InputComp, { validationType: "Regex" }, { editorModeStatus: "logic" });
    expect(screen.getAllByText(trans("prop.regex")).length).toBeGreaterThan(0);
  });
});

describe("InputComp typing racing with unmount and blur", () => {
  describe("unmounted right after typing", () => {
    let uncaught: string[];
    let fired: string[];
    let comp: any;

    beforeEach(async () => {
      jest.useFakeTimers();
      uncaught = [];
      registerRestorer(() => jest.useRealTimers());
      const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
      registerRestorer(() => consoleError.mockRestore());
      fired = installEventRecorder();
      const user = setupUser({ fakeTimers: true });
      const rendered = await renderCompView(InputComp, { onEvent: scriptedEvents("change") });
      await user.type(textbox(), TYPED);
      comp = rendered.comp();
      rendered.unmount();
      // fake timers rethrow what a timer callback throws out of the advance, as a browser reports it uncaught
      try {
        act(() => {
          jest.advanceTimersByTime((INPUT_DEBOUNCE_MS + HOOK_DEBOUNCE_MS) * 2);
        });
      } catch (error) {
        uncaught.push((error as Error).message);
      }
    });

    it("never commits the abandoned text and fires no change event", () => {
      console.log(`[inputComp] after unmount: value=${JSON.stringify(comp.exposingValues.value)} fired=${JSON.stringify(fired)}`);
      expect(comp.exposingValues.value).toBe("");
      expect(fired).toEqual([]);
    });

    // COV-DEF-032: typing then unmounting inside the Input debounce window throws in the comp's change handler (plans/coverage-defects.md)
    it.failing("COV-DEF-032 raises no uncaught error when the input's pending change fires after the view unmounted", () => {
      console.log(`[inputComp] uncaught errors after unmount: ${JSON.stringify(uncaught)}`);
      expect(uncaught).toEqual([]);
    });
  });

  describe("tabbing away right after typing", () => {
    let rendered: Awaited<ReturnType<typeof renderCompView>>;

    beforeEach(async () => {
      const user = setupUser();
      rendered = await renderCompView(InputComp, {});
      await user.type(textbox(), "abc");
      await user.tab();
      await waitFor(() => expect((rendered.comp() as any).exposingValues.value).toBe("abc"));
      await rendered.settle();
      callMethod(rendered.dispatch, "setValue", "set from script");
      await rendered.settle();
    });

    it("commits the typed text to the comp", () => {
      expect((rendered.comp() as any).exposingValues.value).toBe("set from script");
    });

    // COV-DEF-033: a change delivered after blur keeps the field "touched" so later outside values are not shown (plans/coverage-defects.md)
    it.failing("COV-DEF-033 shows a value set from outside after the field was left", async () => {
      await waitFor(() => expect(textbox()).toHaveValue("set from script"));
    });
  });
});
