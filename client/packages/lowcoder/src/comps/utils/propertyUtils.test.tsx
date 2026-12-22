import { render, screen } from "@testing-library/react";
import { language, trans } from "i18n";
import {
  allowClearPropertyView,
  disabledPropertyView,
  formatPropertyView,
  hiddenPropertyView,
  hourStepPropertyView,
  isCompWithPropertyView,
  loadingPropertyView,
  maxDatePropertyView,
  maxLengthPropertyView,
  maxTimePropertyView,
  minDatePropertyView,
  minLengthPropertyView,
  minTimePropertyView,
  minuteStepPropertyView,
  placeholderPropertyView,
  readOnlyPropertyView,
  regexPropertyView,
  requiredPropertyView,
  SecondStepPropertyView,
  showDataLoadingIndicatorsPropertyView,
  showLabelPropertyView,
  showSearchPropertyView,
} from "./propertyUtils";

/** A stand-in for a control: it records the parameters of its property view and returns a marker node. */
function fakeControl() {
  const calls: Array<Record<string, unknown>> = [];
  return {
    calls,
    propertyView: (params: Record<string, unknown>) => {
      calls.push(params);
      return `property view ${calls.length}`;
    },
  };
}

describe("isCompWithPropertyView", () => {
  it("is true for a comp that has a propertyView function", () => {
    expect(isCompWithPropertyView({ propertyView: () => null } as any)).toBe(true);
  });

  it.each([
    { label: "has no propertyView", comp: {} },
    { label: "has a propertyView that is not a function", comp: { propertyView: "text" } },
  ])("is false for a comp that $label", ({ comp }) => {
    expect(isCompWithPropertyView(comp as any)).toBe(false);
  });
});

describe("property views of the common controls", () => {
  // [function, name of the child it reads, the parameters it asks the control for]
  const simple: Array<[string, (children: any) => unknown, string, Record<string, unknown>]> = [
    ["showDataLoadingIndicatorsPropertyView", showDataLoadingIndicatorsPropertyView, "showDataLoadingIndicators", { label: trans("themeDetail.showDataLoadingIndicators") }],
    ["hiddenPropertyView", hiddenPropertyView, "hidden", { label: trans("prop.hide") }],
    ["loadingPropertyView", loadingPropertyView, "loading", { label: trans("prop.loading") }],
    ["disabledPropertyView", disabledPropertyView, "disabled", { label: trans("prop.disabled") }],
    ["placeholderPropertyView", placeholderPropertyView, "placeholder", { label: trans("prop.placeholder") }],
    ["allowClearPropertyView", allowClearPropertyView, "allowClear", { label: trans("prop.showClear") }],
    ["showSearchPropertyView", showSearchPropertyView, "showSearch", { label: trans("prop.showSearch") }],
    ["requiredPropertyView", requiredPropertyView, "required", { label: trans("prop.required") }],
    ["readOnlyPropertyView", readOnlyPropertyView, "readOnly", { label: trans("prop.readOnly"), tooltip: trans("prop.readOnlyTooltip") }],
    ["regexPropertyView", regexPropertyView, "regex", { label: trans("prop.regex"), placeholder: ".*" }],
    ["minLengthPropertyView", minLengthPropertyView, "minLength", { label: trans("prop.minLength") }],
    ["maxLengthPropertyView", maxLengthPropertyView, "maxLength", { label: trans("prop.maxLength") }],
    ["hourStepPropertyView", hourStepPropertyView, "hourStep", { label: trans("prop.hourStep") }],
    ["minuteStepPropertyView", minuteStepPropertyView, "minuteStep", { label: trans("prop.minuteStep") }],
    ["SecondStepPropertyView", SecondStepPropertyView, "secondStep", { label: trans("prop.secondStep") }],
    ["minDatePropertyView", minDatePropertyView, "minDate", { label: trans("prop.minDate"), tooltip: trans("date.formatTip") }],
    ["maxDatePropertyView", maxDatePropertyView, "maxDate", { label: trans("prop.maxDate"), tooltip: trans("date.formatTip") }],
    ["minTimePropertyView", minTimePropertyView, "minTime", { label: trans("prop.minTime"), tooltip: trans("time.formatTip") }],
    ["maxTimePropertyView", maxTimePropertyView, "maxTime", { label: trans("prop.maxTime"), tooltip: trans("time.formatTip") }],
    ["showLabelPropertyView", showLabelPropertyView, "showLabel", { label: trans("prop.showLabel") }],
  ];

  it.each(simple)("%s asks its own control for a property view with the right label", (_name, fn, childName, expected) => {
    const control = fakeControl();
    const other = fakeControl();

    const result = fn({ [childName]: control, unrelated: other });

    expect(result).toBe("property view 1");
    expect(control.calls).toEqual([expected]);
    expect(other.calls).toEqual([]);
  });
});

describe("formatPropertyView", () => {
  it("returns the property views of the format and the input format, each with a link to the format reference", () => {
    const format = fakeControl();
    const inputFormat = fakeControl();

    const result = formatPropertyView({ children: { format, inputFormat } as any, placeholder: "YYYY-MM-DD" });

    expect(result).toEqual(["property view 1", "property view 1"]);
    expect(format.calls[0]).toMatchObject({ label: trans("date.format"), placeholder: "YYYY-MM-DD" });
    expect(inputFormat.calls[0]).toMatchObject({ label: trans("date.inputFormat"), placeholder: "YYYY-MM-DD" });

    const expectedHref = `${language === "zh" ? "https://day.js.org/docs/zh-CN" : "https://day.js.org/docs/en"}/display/format`;
    [format, inputFormat].forEach((control) => {
      const { unmount } = render(<>{control.calls[0].tooltip as any}</>);
      const link = screen.getByRole("link", { name: "dayjs format" });
      expect(link).toHaveAttribute("href", expectedHref);
      expect(link).toHaveAttribute("target", "_blank");
      unmount();
    });
  });

  it("leaves the placeholder out when none is given", () => {
    const format = fakeControl();
    const inputFormat = fakeControl();

    formatPropertyView({ children: { format, inputFormat } as any });

    expect(format.calls[0].placeholder).toBeUndefined();
    expect(inputFormat.calls[0].placeholder).toBeUndefined();
  });
});
