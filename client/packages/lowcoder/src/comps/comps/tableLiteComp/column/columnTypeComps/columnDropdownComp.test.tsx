import copy from "copy-to-clipboard";
import { screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ColumnDropdownComp } from "./columnDropdownComp";

jest.mock("copy-to-clipboard");

const CLICK_WINDOW_MS = 300;
const LABEL = "Actions";
const DEFAULT_LABEL = "Menu";
const PREFIX_ICON = "/icon:solid/AngleUp";
const SUFFIX_ICON = "/icon:solid/AngleDown";
const OPTION_EDIT = "Edit row";
const OPTION_DELETE = "Delete row";
const OPTION_HIDDEN = "Hidden entry";
const OPTION_DISABLED = "Locked entry";

const copied = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);
const copyHandler = (value: string) => [{ name: "click", handler: { compType: "copyToClipboard", comp: { value } } }];
const option = (label: string, extra: Record<string, unknown> = {}) => ({ label, ...extra });
const dropdownColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "dropdown", comp: { label: LABEL, ...comp } });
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
    expect(triggerButton().textContent).toBe(LABEL);
    expect(displayValueOf(mounted, params)).toBe(LABEL);
  });

  it("labels the button 'Menu' when no label is configured", () => {
    renderCell(mountColumn({ compType: "dropdown", comp: {} }), cellParamsOf("ignored"));
    expect(triggerButton().textContent).toBe(DEFAULT_LABEL);
  });

  it("keeps a blank label as a space, but none when an icon takes its place", () => {
    renderCell(dropdownColumn({ label: "" }), cellParamsOf("x"));
    expect(triggerButton().textContent).toBe(" ");
    renderCell(dropdownColumn({ label: "", prefixIcon: PREFIX_ICON }), cellParamsOf("x"));
    expect(screen.getAllByRole("button")[1].textContent).toBe("");
  });

  it("draws the label between the prefix and the suffix icon", () => {
    renderCell(dropdownColumn({ prefixIcon: PREFIX_ICON, suffixIcon: SUFFIX_ICON }), cellParamsOf("x"));
    const spans = Array.from(triggerButton().children) as HTMLElement[];
    expect(spans).toHaveLength(3);
    expect(spans[0].style.marginRight).toBe("3px");
    expect(spans[1].textContent).toBe(LABEL);
    expect(spans[2].style.marginLeft).toBe("3px");
  });

  it("puts no label gap beside an icon that stands alone", () => {
    renderCell(dropdownColumn({ label: "", prefixIcon: PREFIX_ICON }), cellParamsOf("x"));
    expect((triggerButton().children[0] as HTMLElement).style.marginRight).not.toBe("3px");
    renderCell(dropdownColumn({ label: "", suffixIcon: SUFFIX_ICON }), cellParamsOf("x"));
    expect((screen.getAllByRole("button")[1].children[0] as HTMLElement).style.marginLeft).not.toBe("3px");
  });

  it("draws the button in the configured type", () => {
    renderCell(dropdownColumn({ buttonType: "default" }), cellParamsOf("x"));
    expect(triggerButton()).toHaveClass("ant-btn-default");
    renderCell(dropdownColumn({ buttonType: "primary" }), cellParamsOf("x"));
    expect(screen.getAllByRole("button")[1]).toHaveClass("ant-btn-primary");
  });

  it("lists the visible options in the menu and leaves out the hidden ones", async () => {
    const user = setupUser({ fakeTimers: true });
    renderCell(
      dropdownColumn({ options: manualOptions([option(OPTION_EDIT), option(OPTION_HIDDEN, { hidden: "true" }), option(OPTION_DELETE)]) }),
      cellParamsOf("x")
    );
    const menu = await openMenu(user);
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([OPTION_EDIT, OPTION_DELETE]);
  });

  it("draws the prefix icon of an option in front of its label in the menu", async () => {
    const user = setupUser({ fakeTimers: true });
    renderCell(dropdownColumn({ options: manualOptions([option(OPTION_EDIT, { prefixIcon: PREFIX_ICON }), option(OPTION_DELETE)]) }), cellParamsOf("x"));
    const menu = await openMenu(user);
    const [withIcon, withoutIcon] = within(menu).getAllByRole("menuitem");
    expect(withIcon.querySelector("img")?.getAttribute("src")).toBe(PREFIX_ICON);
    expect(withoutIcon.querySelector("img")).toBeNull();
  });

  it("runs the handler of the chosen option and then the handler of the column, after the double click window", async () => {
    const user = setupUser({ fakeTimers: true });
    renderCell(
      dropdownColumn({
        onEvent: copyHandler("column"),
        options: manualOptions([option(OPTION_EDIT, { onEvent: copyHandler("edit") }), option(OPTION_DELETE, { onEvent: copyHandler("delete") })]),
      }),
      cellParamsOf("x")
    );
    const menu = await openMenu(user);
    await user.click(within(menu).getByText(OPTION_DELETE));
    expect(copied()).toEqual(["delete"]);
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual(["delete", "column"]);
  });

  it("a disabled option cannot be chosen", async () => {
    const user = setupUser({ fakeTimers: true });
    renderCell(dropdownColumn({ options: manualOptions([option(OPTION_DISABLED, { disabled: "true", onEvent: copyHandler("locked") })]) }), cellParamsOf("x"));
    const menu = await openMenu(user);
    expect(within(menu).getByRole("menuitem")).toHaveAttribute("aria-disabled", "true");
    await user.click(within(menu).getByText(OPTION_DISABLED));
    jest.advanceTimersByTime(CLICK_WINDOW_MS);
    expect(copied()).toEqual([]);
  });

  it("a mouse press in the menu does not move the focus or reach the cell", async () => {
    const user = setupUser({ fakeTimers: true });
    renderCell(dropdownColumn({ options: manualOptions([option(OPTION_EDIT)]) }), cellParamsOf("x"));
    const menu = await openMenu(user);
    const outside = jest.fn();
    document.body.addEventListener("mousedown", outside);
    try {
      const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      menu.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
      expect(outside).not.toHaveBeenCalled();
    } finally {
      document.body.removeEventListener("mousedown", outside);
    }
  });
});

describe("dropdown column with two options of the same label", () => {
  const SAME_LABEL = "Run";
  const FIRST = "first";
  const SECOND = "second";
  const twoRuns = () =>
    renderCell(
      dropdownColumn({ options: manualOptions([option(SAME_LABEL, { onEvent: copyHandler(FIRST) }), option(SAME_LABEL, { onEvent: copyHandler(SECOND) })]) }),
      cellParamsOf("x")
    );

  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("lists them as two separate items (precondition of COV-DEF-284)", async () => {
    const user = setupUser({ fakeTimers: true });
    twoRuns();
    const menu = await openMenu(user);
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([SAME_LABEL, SAME_LABEL]);
  });

  it("runs the first option's handler when the first is chosen (precondition of COV-DEF-284)", async () => {
    const user = setupUser({ fakeTimers: true });
    twoRuns();
    const menu = await openMenu(user);
    await user.click(within(menu).getAllByRole("menuitem")[0]);
    expect(copied()).toEqual([FIRST]);
  });

  // COV-DEF-284: choosing the second of two options with the same label runs the first one's handler (plans/coverage-defects.md)
  describe("when the second of them is chosen", () => {
    let runs: string[] = [];
    // the choice is the setup: a failure of it fails the hook, never the inverted test
    beforeEach(async () => {
      const user = setupUser({ fakeTimers: true });
      twoRuns();
      const menu = await openMenu(user);
      await user.click(within(menu).getAllByRole("menuitem")[1]);
      runs = copied();
    });

    it("runs a handler of the column (precondition of COV-DEF-284)", () => {
      expect(runs).toHaveLength(1);
    });

    it.failing("COV-DEF-284 runs the second option's handler", () => {
      expect(runs).toEqual([SECOND]);
    });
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
    expect((mounted.comp().toJsonValue() as any).options.manual.manual.length).toBeGreaterThan(2);
  });
});
