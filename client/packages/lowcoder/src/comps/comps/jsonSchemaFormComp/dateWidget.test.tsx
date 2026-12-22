// DateWidget(showTime) is the RJSF widget for formats "date" and "date-time". It is rendered here with the props RJSF
// gives a widget, so readonly, disabled and the value formats are fed directly.
import "comps";
import { render, screen } from "@testing-library/react";
import type { WidgetProps } from "@rjsf/utils";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import DateWidget from "./dateWidget";

const ID = "root_when";
const DAY = "2026-03-04";

function widgetProps(overrides: Partial<WidgetProps> = {}) {
  const handlers = { onChange: jest.fn(), onBlur: jest.fn(), onFocus: jest.fn() };
  const props = { id: ID, formContext: {}, disabled: false, readonly: false, placeholder: "pick", ...handlers, ...overrides } as unknown as WidgetProps;
  return { props, handlers };
}
const mount = (showTime: boolean, overrides: Partial<WidgetProps> = {}) => {
  const Widget = DateWidget(showTime);
  const { props, handlers } = widgetProps(overrides);
  const view = render(<Widget {...props} />);
  return { ...view, handlers };
};
const input = () => document.getElementById(ID) as HTMLInputElement;

beforeEach(() => stubMatchMedia(false));

describe("DateWidget", () => {
  it("shows the value as a date and the placeholder when there is none", () => {
    const filled = mount(false, { value: DAY });
    expect(input().value).toBe(DAY);
    filled.unmount();
    mount(false, { value: undefined });
    expect(input().value).toBe("");
    expect(screen.getByPlaceholderText("pick")).toBe(input());
  });

  it("reports a picked day as YYYY-MM-DD", async () => {
    const user = setupUser();
    const { handlers } = mount(false, { value: "2026-03-01" });
    await user.click(input());
    await user.click(document.querySelector(`td[title="${DAY}"]`) as HTMLElement);
    expect(handlers.onChange).toHaveBeenCalledWith(DAY);
  });

  it("reports a picked moment as an ISO string for date-time", async () => {
    const user = setupUser();
    const { handlers } = mount(true, { value: "2026-03-01T10:00:00.000Z" });
    await user.click(input());
    await user.click(document.querySelector(`td[title="${DAY}"]`) as HTMLElement);
    // a day is only a pending choice until OK confirms it
    expect(handlers.onChange).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "OK" }));
    expect(handlers.onChange).toHaveBeenCalledTimes(1);
    expect(handlers.onChange.mock.calls[0][0]).toMatch(/^2026-03-04T\d\d:\d\d:\d\d\.\d{3}Z$/);
  });

  it("reports an empty value as it is when the date is cleared", async () => {
    const user = setupUser();
    const { handlers } = mount(false, { value: DAY });
    const picker = input().closest(".ant-picker") as HTMLElement;
    await user.hover(picker);
    await user.click(picker.querySelector(".ant-picker-clear") as HTMLElement);
    expect(handlers.onChange).toHaveBeenCalledWith(null);
  });

  it("passes focus and blur with the id and the value", async () => {
    const user = setupUser();
    const { handlers } = mount(false, { value: DAY });
    await user.click(input());
    expect(handlers.onFocus).toHaveBeenCalledWith(ID, DAY);
    await user.tab();
    expect(handlers.onBlur).toHaveBeenCalledWith(ID, DAY);
  });

  it("is disabled when the widget is disabled", () => {
    mount(false, { disabled: true });
    expect(input()).toBeDisabled();
  });

  it("is disabled when read only, because the form context asks for it by default and when it says so", () => {
    const byDefault = mount(false, { readonly: true });
    expect(input()).toBeDisabled();
    byDefault.unmount();
    const explicit = mount(false, { readonly: true, formContext: { readonlyAsDisabled: true } });
    expect(input()).toBeDisabled();
    explicit.unmount();
  });

  it("stays enabled but silent when read only and the form context does not want it disabled", async () => {
    const user = setupUser();
    const { handlers } = mount(false, { readonly: true, formContext: { readonlyAsDisabled: false }, value: DAY });
    expect(input()).not.toBeDisabled();
    await user.click(input());
    await user.tab();
    expect(handlers.onFocus).not.toHaveBeenCalled();
    expect(handlers.onBlur).not.toHaveBeenCalled();
    expect(handlers.onChange).not.toHaveBeenCalled();
  });
});
