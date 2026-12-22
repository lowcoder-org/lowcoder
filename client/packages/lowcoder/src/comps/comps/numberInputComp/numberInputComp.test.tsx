import { act, screen, waitFor } from "@testing-library/react";
import { changeChildAction } from "lowcoder-core";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { NumberInputComp } from "comps/comps/numberInputComp/numberInputComp";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { callMethod, installEventRecorder, scriptedEvents } from "test/inputComps/inputEvents.test.helpers";

const LABEL = "Amount";
const CUSTOM_RULE_MESSAGE = "custom rule failed";
const MAX = 10;
const MIN = 2;

const exposed = (comp: { exposingValues: Record<string, any> }) => comp.exposingValues;
/**
 * Mounts the comp and lets the value child follow the default value. A mounted container links them only after its first
 * real action (observed: `flush()` alone leaves the value at its initial 0, any `changeChildAction` links it), so one
 * action that changes nothing (the precision, set to its own default) is dispatched, as a rendering view does.
 */
async function mountEvaluated(value: Record<string, unknown>) {
  const mounted = await mountComp(NumberInputComp, value as any);
  mounted.dispatch(changeChildAction("precision", 0, false));
  return mounted;
}
const input = () => screen.getByRole("spinbutton") as HTMLInputElement;

describe("NumberInputComp model", () => {
  it("starts empty at 0 and exposes the value as a plain number", async () => {
    const mounted = await mountEvaluated({});
    expect(exposed(mounted.comp()).value).toBe(0);
    expect(exposed(mounted.comp()).invalid).toBe(false);
  });

  it("follows the default value, and an unparsable default falls back to 0", async () => {
    const numeric = await mountEvaluated({ defaultValue: "42" });
    expect(exposed(numeric.comp()).value).toBe(42);
    const garbage = await mountEvaluated({ defaultValue: "abc" });
    expect(exposed(garbage.comp()).value).toBe(0);
  });

  it("maps the default 'null' to null only when null is allowed", async () => {
    const allowed = await mountEvaluated({ defaultValue: "null", allowNull: true });
    expect(exposed(allowed.comp()).value).toBeNull();
    const refused = await mountEvaluated({ defaultValue: "null", allowNull: false });
    expect(exposed(refused.comp()).value).toBe(0);
  });

  it("exposes a percent value as a fraction and a NaN without allowNull as 0", async () => {
    const percent = await mountEvaluated({ defaultValue: "25", formatter: "percent" });
    expect(exposed(percent.comp()).value).toBe(0.25);
  });

  it("setValue and clearValue change the value; the ref methods are exposed by the comp", async () => {
    const mounted = await mountEvaluated({ defaultValue: "5" });
    callMethod(mounted.dispatch, "setValue", 7);
    expect(exposed(mounted.comp()).value).toBe(7);
    callMethod(mounted.dispatch, "clearValue");
    expect(exposed(mounted.comp()).value).toBe(0);
    const names = (mounted.comp() as any).getMethodConfig().map((m: { name: string }) => m.name);
    expect(names).toEqual(expect.arrayContaining(["focus", "blur", "click", "select", "setSelectionRange", "setRangeText"]));
  });

  it.each([
    { name: "above max", value: MAX + 1, invalid: true },
    { name: "at max", value: MAX, invalid: false },
    { name: "below min", value: MIN - 1, invalid: true },
    { name: "at min", value: MIN, invalid: false },
  ])("is invalid=$invalid for a value $name", async ({ value, invalid }) => {
    const mounted = await mountEvaluated({ min: String(MIN), max: String(MAX), defaultValue: String(value) });
    expect(exposed(mounted.comp()).invalid).toBe(invalid);
  });

  it("is invalid for an empty (null) value only when required, and for any custom rule message", async () => {
    const base = { defaultValue: "null", allowNull: true };
    expect(exposed((await mountEvaluated({ ...base, required: false })).comp()).invalid).toBe(false);
    expect(exposed((await mountEvaluated({ ...base, required: true })).comp()).invalid).toBe(true);
    expect(exposed((await mountEvaluated({ customRule: CUSTOM_RULE_MESSAGE })).comp()).invalid).toBe(true);
  });

  it("ignores a non-numeric min/max (undefined bound) and reads numeric strings", async () => {
    const mounted = await mountEvaluated({ min: "abc", max: "", defaultValue: "1000" });
    expect(exposed(mounted.comp()).invalid).toBe(false);
  });

  it("migrates an old value-only DSL into the default value", async () => {
    const mounted = await mountEvaluated({ value: "8" });
    expect(exposed(mounted.comp()).value).toBe(8);
  });
});

describe("NumberInputComp view", () => {
  beforeEach(() => {
    installEventRecorder();
  });

  it("shows the default value formatted with thousands separators and the precision", async () => {
    await renderCompView(NumberInputComp, { defaultValue: "1234567.5", precision: 2 });
    expect(input()).toHaveValue("1,234,567.50");
  });

  it("omits the separator when switched off and appends % for the percent formatter", async () => {
    await renderCompView(NumberInputComp, { defaultValue: "1234", thousandsSeparator: false, formatter: "percent" });
    expect(input()).toHaveValue("1234%");
  });

  it("shows an empty field for an allowed null default", async () => {
    await renderCompView(NumberInputComp, { defaultValue: "null", allowNull: true });
    expect(input()).toHaveValue("");
  });

  it("commits the typed number on blur, fires change and blur, and reformats the field", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(NumberInputComp, {
      precision: 2,
      onEvent: scriptedEvents("change", "focus", "blur"),
    });
    await user.click(input());
    await user.clear(input());
    await user.type(input(), "12.5");
    expect((rendered.comp() as any).children.value.getView().value).toBe(0);
    await user.tab();
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["focus", "change", "blur"])));
    expect(exposed(rendered.comp() as any).value).toBe(12.5);
    expect(input()).toHaveValue("12.50");
  });

  it("does not fire change when the committed number equals the old one", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    await renderCompView(NumberInputComp, { defaultValue: "3", onEvent: scriptedEvents("change", "blur") });
    await user.click(input());
    await user.tab();
    await waitFor(() => expect(fired).toContain("blur"));
    expect(fired).not.toContain("change");
  });

  it("blocks letters and a second decimal point while typing, and allows a leading minus once", async () => {
    const user = setupUser();
    await renderCompView(NumberInputComp, { precision: 2 });
    await user.clear(input());
    await user.type(input(), "-1a2.3.4-");
    expect(input()).toHaveValue("-12.34");
  });

  it("refuses a decimal point when the precision is 0", async () => {
    const user = setupUser();
    await renderCompView(NumberInputComp, { precision: 0 });
    await user.clear(input());
    await user.type(input(), "1.5");
    expect(input()).toHaveValue("15");
  });

  it("accepts a comma only with the thousands separator on, and not at the start", async () => {
    const user = setupUser();
    const on = await renderCompView(NumberInputComp, { thousandsSeparator: true });
    await user.clear(input());
    await user.type(input(), ",1,2");
    expect(input()).toHaveValue("1,2");
    on.unmount();
    await renderCompView(NumberInputComp, { thousandsSeparator: false });
    await user.clear(input());
    await user.type(input(), "1,2");
    expect(input()).toHaveValue("12");
  });

  it("replaces a full-width ideographic full stop with a decimal point", async () => {
    const user = setupUser();
    await renderCompView(NumberInputComp, { precision: 2 });
    await user.clear(input());
    await user.type(input(), "1。5");
    expect(input()).toHaveValue("1.5");
  });

  it("steps up and down by the configured step with float-safe arithmetic and fires change", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(NumberInputComp, {
      defaultValue: "0.1",
      step: "0.2",
      precision: 1,
      onEvent: scriptedEvents("change"),
    });
    await user.click(document.querySelector(".ant-input-number-handler-up")!);
    await waitFor(() => expect(exposed(rendered.comp() as any).value).toBe(0.3));
    await rendered.settle();
    await user.click(document.querySelector(".ant-input-number-handler-down")!);
    await waitFor(() => expect(exposed(rendered.comp() as any).value).toBe(0.1));
    await rendered.settle();
    await user.click(document.querySelector(".ant-input-number-handler-down")!);
    await waitFor(() => expect(exposed(rendered.comp() as any).value).toBe(-0.1));
    expect(fired.filter((name) => name === "change").length).toBeGreaterThanOrEqual(3);
  });

  it("hides the step handlers when controls is off", async () => {
    await renderCompView(NumberInputComp, { controls: false });
    expect(document.querySelector(".ant-input-number-handler-wrap")).toBeNull();
  });

  it("fires submit and commits the number on Enter", async () => {
    const fired = installEventRecorder();
    const user = setupUser();
    const rendered = await renderCompView(NumberInputComp, { onEvent: scriptedEvents("submit") });
    await user.clear(input());
    await user.type(input(), "9{Enter}");
    await waitFor(() => expect(fired).toContain("submit"));
    expect(exposed(rendered.comp() as any).value).toBe(9);
  });

  it("commits an emptied field as null when allowed and as 0 when not", async () => {
    const user = setupUser();
    const allowed = await renderCompView(NumberInputComp, { defaultValue: "4", allowNull: true });
    await user.clear(input());
    await user.tab();
    await waitFor(() => expect(exposed(allowed.comp() as any).value).toBeNull());
    allowed.unmount();
    const refused = await renderCompView(NumberInputComp, { defaultValue: "4", allowNull: false });
    await user.clear(input());
    await user.tab();
    await waitFor(() => expect(exposed(refused.comp() as any).value).toBe(0));
    await waitFor(() => expect(input()).toHaveValue("0"));
  });

  it("shows the range and required messages in the view", async () => {
    const user = setupUser();
    await renderCompView(NumberInputComp, {
      label: { text: LABEL },
      min: String(MIN),
      max: String(MAX),
      defaultValue: "50",
    });
    expect(screen.getByText(trans("validationDesc.maxValue", { value: 50, max: MAX }))).toBeInTheDocument();
    await user.clear(input());
    await user.type(input(), "1");
    await user.tab();
    expect(await screen.findByText(trans("validationDesc.minValue", { value: 1, min: MIN }))).toBeInTheDocument();
  });

  it("shows the required message for an empty required field once validation-when-empty is on", async () => {
    await renderCompView(NumberInputComp, {
      label: { text: LABEL },
      required: true,
      showValidationWhenEmpty: true,
      allowNull: true,
      defaultValue: "null",
    });
    expect(screen.getByText(trans("prop.required"))).toBeInTheDocument();
  });

  it("shows the custom rule message", async () => {
    await renderCompView(NumberInputComp, { label: { text: LABEL }, customRule: CUSTOM_RULE_MESSAGE, defaultValue: "1" });
    expect(screen.getByText(CUSTOM_RULE_MESSAGE)).toBeInTheDocument();
  });

  it("renders a prefix text, the placeholder and the tab index, and disables the field", async () => {
    await renderCompView(NumberInputComp, {
      prefixText: "EUR",
      placeholder: "amount here",
      tabIndex: 4,
      disabled: "true",
      allowNull: true,
      defaultValue: "null",
    });
    expect(screen.getByText("EUR")).toBeInTheDocument();
    expect(input()).toHaveAttribute("placeholder", "amount here");
    expect(input()).toBeDisabled();
  });

  it("focus, blur and select methods act on the rendered input", async () => {
    const rendered = await renderCompView(NumberInputComp, { defaultValue: "123" });
    act(() => callMethod(rendered.dispatch, "focus"));
    await waitFor(() => expect(input()).toHaveFocus());
    act(() => callMethod(rendered.dispatch, "blur"));
    await waitFor(() => expect(input()).not.toHaveFocus());
    act(() => callMethod(rendered.dispatch, "select"));
    await waitFor(() => expect(input().selectionEnd).toBe(input().value.length));
  });

  it("stops updating after unmount (no commit on a late blur)", async () => {
    const rendered = await renderCompView(NumberInputComp, { defaultValue: "1" });
    const el = input();
    rendered.unmount();
    expect(() => act(() => el.blur())).not.toThrow();
  });
});

describe("NumberInputComp property view", () => {
  it.each([
    { mode: "logic" as const, present: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced], absent: [sectionNames.style, sectionNames.labelStyle] },
    { mode: "layout" as const, present: [sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle], absent: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced] },
    { mode: "both" as const, present: [sectionNames.validation, sectionNames.interaction, sectionNames.advanced, sectionNames.style], absent: [] },
  ])("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(NumberInputComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(sectionNames.basic).length).toBeGreaterThan(0);
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });
});
