import copy from "copy-to-clipboard";
import { act, screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf, mountColumn } from "test/tableComp/columnCell.test.helpers";
import { liveDisplayValue, renderLiveCell as renderCell } from "./columnTypeComps.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { ColumnDropdownComp } from "./columnDropdownComp";

jest.mock("copy-to-clipboard");

const DOUBLE_CLICK_WINDOW_MS = 300;
const LABEL = "Actions";
const DEFAULT_LABEL = "Menu";
const PREFIX_ICON = "/icon:solid/AngleUp";
const SUFFIX_ICON = "/icon:solid/AngleDown";
const OPTION_EDIT = "Edit row";
const OPTION_DELETE = "Delete row";
const OPTION_HIDDEN = "Hidden entry";
const OPTION_DISABLED = "Locked entry";

const copyHandler = (value: string) => [
  { name: "click", handler: { compType: "copyToClipboard", comp: { value } } },
];
const option = (label: string, extra: Record<string, unknown> = {}) => ({ label, ...extra });
const dropdownColumn = (comp: Record<string, unknown> = {}) =>
  mountColumn({ compType: "dropdown", comp: { label: LABEL, ...comp } });
const manualOptions = (options: Record<string, unknown>[]) => ({ optionType: "manual", manual: { manual: options } });
const triggerButton = () => screen.getAllByRole("button")[0];

async function openMenu(user: ReturnType<typeof setupUser>) {
  await user.click(triggerButton());
  return screen.findByRole("menu");
}

describe("dropdown column view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("draws a button with the configured label and exports that label as the display value", () => {
    const mounted = dropdownColumn();
    const params = cellParamsOf("ignored");
    renderCell(mounted, params);
    console.log("[columnDropdownComp] button", triggerButton().outerHTML);
    expect(triggerButton().textContent).toBe(LABEL);
    expect(liveDisplayValue(mounted, params)).toBe(LABEL);
    expect(ColumnDropdownComp.canBeEditable()).toBe(false);
  });

  it("labels the button 'Menu' when no label is configured", () => {
    renderCell(mountColumn({ compType: "dropdown", comp: {} }), cellParamsOf("ignored"));
    expect(triggerButton().textContent).toBe(DEFAULT_LABEL);
  });

  it("keeps a blank label, but none when an icon takes its place", () => {
    renderCell(dropdownColumn({ label: "" }), cellParamsOf("x"));
    expect(triggerButton().textContent).toBe(" ");
    renderCell(dropdownColumn({ label: "", prefixIcon: PREFIX_ICON }), cellParamsOf("x"));
    expect(screen.getAllByRole("button")[1].textContent).toBe("");
  });

  it("draws the label between the prefix and the suffix icon", () => {
    renderCell(dropdownColumn({ prefixIcon: PREFIX_ICON, suffixIcon: SUFFIX_ICON }), cellParamsOf("x"));
    const button = triggerButton();
    const spans = Array.from(button.children) as HTMLElement[];
    console.log("[columnDropdownComp] icon spans", spans.map((s) => s.outerHTML.slice(0, 120)));
    expect(button.textContent).toContain(LABEL);
    expect(spans).toHaveLength(3);
    expect(spans[0].style.marginRight).toBe("3px");
    expect(spans[1].textContent).toBe(LABEL);
    expect(spans[2].style.marginLeft).toBe("3px");
  });

  it("puts no label gap beside an icon that stands alone", () => {
    renderCell(dropdownColumn({ label: "", prefixIcon: PREFIX_ICON }), cellParamsOf("x"));
    const prefix = triggerButton().children[0] as HTMLElement;
    expect(prefix.style.marginRight).not.toBe("3px");
    renderCell(dropdownColumn({ label: "", suffixIcon: SUFFIX_ICON }), cellParamsOf("x"));
    const suffix = screen.getAllByRole("button")[1].children[0] as HTMLElement;
    expect(suffix.style.marginLeft).not.toBe("3px");
  });

  it("lists the visible options in the menu and leaves out the hidden ones", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = dropdownColumn({
      options: manualOptions([option(OPTION_EDIT), option(OPTION_HIDDEN, { hidden: "true" }), option(OPTION_DELETE)]),
    });
    renderCell(mounted, cellParamsOf("x"));
    const menu = await openMenu(user);
    const items = within(menu).getAllByRole("menuitem").map((item) => item.textContent);
    console.log("[columnDropdownComp] menu items", JSON.stringify(items));
    expect(items).toEqual([OPTION_EDIT, OPTION_DELETE]);
  });

  it("draws the prefix icon of an option in front of its label in the menu", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = dropdownColumn({
      options: manualOptions([option(OPTION_EDIT, { prefixIcon: PREFIX_ICON }), option(OPTION_DELETE)]),
    });
    renderCell(mounted, cellParamsOf("x"));
    const menu = await openMenu(user);
    const [withIcon, withoutIcon] = within(menu).getAllByRole("menuitem");
    expect(withIcon.querySelector("img")?.getAttribute("src")).toBe(PREFIX_ICON);
    expect(withoutIcon.querySelector("img")).toBeNull();
  });

  it("draws the button in the configured type", () => {
    renderCell(dropdownColumn({ buttonType: "default" }), cellParamsOf("x"));
    expect(triggerButton()).toHaveClass("ant-btn-default");
    renderCell(dropdownColumn({ buttonType: "primary" }), cellParamsOf("x"));
    expect(screen.getAllByRole("button")[1]).toHaveClass("ant-btn-primary");
  });

  it("ignores the choice of an option in a torn-down menu (see renderLiveCell)", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = dropdownColumn({
      options: manualOptions([option(OPTION_EDIT, { onEvent: copyHandler("edit") })]),
      onEvent: recordedEvents("click"),
    });
    renderCell(mounted, cellParamsOf("x"), { tornDown: true });
    const menu = await openMenu(user);

    await user.click(within(menu).getByText(OPTION_EDIT));
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual([]);
  });

  it("marks a disabled option as disabled and does not run its handler", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = dropdownColumn({
      options: manualOptions([option(OPTION_DISABLED, { disabled: "true", onEvent: copyHandler("locked") })]),
    });
    renderCell(mounted, cellParamsOf("x"));
    const menu = await openMenu(user);
    const item = within(menu).getByRole("menuitem");
    expect(item).toHaveAttribute("aria-disabled", "true");
    await user.click(item);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual([]);
  });

  it("runs the handler of the chosen option at once and the dropdown's own click event after the double-click window", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = dropdownColumn({
      options: manualOptions([
        option(OPTION_EDIT, { onEvent: copyHandler("edit") }),
        option(OPTION_DELETE, { onEvent: copyHandler("delete") }),
      ]),
      onEvent: recordedEvents("click"),
    });
    renderCell(mounted, cellParamsOf("x"));
    const menu = await openMenu(user);

    await user.click(within(menu).getByText(OPTION_DELETE));
    expect(firedEvents()).toEqual(["delete"]);
    act(() => {
      jest.advanceTimersByTime(DOUBLE_CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["delete", "click"]);
    expect(copy).toHaveBeenCalledTimes(2);
  });

  it("works with the options of a map-data dropdown", async () => {
    const user = setupUser({ fakeTimers: true });
    const mounted = dropdownColumn({
      options: {
        optionType: "map",
        mapData: { data: JSON.stringify(["one", "two"]), mapData: { label: "{{item}}" } },
      },
    });
    renderCell(mounted, cellParamsOf("x"));
    const menu = await openMenu(user);
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["one", "two"]);
  });
});

describe("dropdown column defects", () => {
  const SAME_LABEL = "Open";
  const SECOND_HANDLER_VALUE = "second-open";
  const FIRST_HANDLER_VALUE = "first-open";
  let user: ReturnType<typeof setupUser>;

  beforeEach(async () => {
    jest.useFakeTimers();
    user = setupUser({ fakeTimers: true });
    const mounted = dropdownColumn({
      options: manualOptions([
        option(SAME_LABEL, { onEvent: copyHandler(FIRST_HANDLER_VALUE) }),
        option(SAME_LABEL, { onEvent: copyHandler(SECOND_HANDLER_VALUE) }),
      ]),
    });
    renderCell(mounted, cellParamsOf("x"));
    await openMenu(user);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("lists two options that share a label as two separate items (precondition of the defect)", () => {
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([SAME_LABEL, SAME_LABEL]);
  });

  it("runs the first option's handler when the first of two same-label options is chosen", async () => {
    await user.click(screen.getAllByRole("menuitem")[0]);
    expect(firedEvents()).toEqual([FIRST_HANDLER_VALUE]);
  });

  // COV-DEF-076: choosing the second of two options with the same label runs the first one's handler (plans/coverage-defects.md)
  it.failing("COV-DEF-076 runs the second option's handler when the second of two same-label options is chosen", async () => {
    await user.click(screen.getAllByRole("menuitem")[1]);
    expect(firedEvents()).toEqual([SECOND_HANDLER_VALUE]);
  });
});

describe("dropdown column property view", () => {
  it("shows the option list and switches the button type", async () => {
    const user = setupUser();
    const { mounted } = await renderPropertyView(ColumnDropdownComp, { label: LABEL });
    expect(screen.getByText(trans("optionsControl.optionList"))).toBeInTheDocument();
    expect(screen.getByText(trans("table.type"))).toBeInTheDocument();

    await user.click(screen.getByText(trans("table.defaultButton")));
    expect((mounted.comp().toJsonValue() as any).buttonType).toBe("default");
    await user.click(screen.getAllByText(trans("addItem"))[0]);
    const options = (mounted.comp().toJsonValue() as any).options.manual.manual;
    console.log("[columnDropdownComp] options after add", JSON.stringify(options));
    expect(options.length).toBeGreaterThan(2);
  });
});
