import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { buildComp } from "test/compHarness.test.helpers";
import { findCodeEditors, renderControl, stackDragRows } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { MultiCompBuilder } from "comps/generators/multi";
import { StringControl } from "./codeControl";
import {
  ColoredTagOptionControl,
  ColumnOptionControl,
  DropdownOptionControl,
  SelectInputOptionControl,
  SelectOptionControl,
  SplitColumnOptionControl,
  StepOptionControl,
  TabsOptionControl,
  TagsCompOptionsControl,
  TagsOptionControl,
  manualOptionsControl,
  optionsControl,
} from "./optionsControl";

const POINT_ICON = "icon-three-point.svg";
const DRAG_ICON = "icon-drag.svg";
const WARNING_ICON = "icon-warning-white.svg";

/** The titles of the option rows, read from the row text elements next to the drag handles. */
const optionRowTitles = () =>
  screen.queryAllByText(DRAG_ICON).map((handle) => handle.parentElement?.textContent?.replace(DRAG_ICON, "").replace(POINT_ICON, "").replace(WARNING_ICON, "") ?? "");

/** A control built the way a parent comp builds it: without a value, so that the default one applies. */
const fresh = <C extends new (params: any) => any>(Control: C): InstanceType<C> => evalAndReduce(new Control({})) as InstanceType<C>;

const OPTION = (i: number) => trans("optionsControl.optionI", { i });

async function openRowMenu(user: ReturnType<typeof setupUser>, index: number, action: string) {
  await user.click(screen.getAllByText(POINT_ICON)[index]);
  await user.click(await screen.findByText(action));
}

// the first code editor of a worker loads lazily; under a coverage run with every suite in parallel this test needs more than the default 5 s
const COLD_EDITOR_TEST_TIMEOUT_MS = 20000;

describe("manual options (SelectInputOptionControl)", () => {
  it("starts with the two initial options, evaluated into plain views", () => {
    const comp = fresh(SelectInputOptionControl);
    expect(comp.getView()).toEqual([
      { value: "1", label: OPTION(1), disabled: false, hidden: false },
      { value: "2", label: OPTION(2), disabled: false, hidden: false },
    ]);
  });

  it("keeps only the first option of those that share a value", () => {
    const comp = buildComp(SelectInputOptionControl, {
      manual: { manual: [{ label: "A", value: "x" }, { label: "B", value: "x" }, { label: "C", value: "y" }] },
    } as any);
    expect(comp.getView().map((option) => option.label)).toEqual(["A", "C"]);
  });

  it("views an empty list for an empty manual list", () => {
    const comp = buildComp(SelectInputOptionControl, { manual: { manual: [] } } as any);
    expect(comp.getView()).toEqual([]);
  });

  it("lists the options of the control, and adds a new one with the next free name", async () => {
    const user = setupUser();
    const host = renderControl(SelectInputOptionControl, undefined, (comp) => comp.propertyView({}));

    expect(screen.getByText(trans("optionsControl.optionList"))).toBeInTheDocument();
    expect(optionRowTitles()).toEqual([OPTION(1), OPTION(2)]);
    await user.click(screen.getByRole("button", { name: /Add/ }));

    expect(host.comp().getView().map((option) => option.label)).toEqual([OPTION(1), OPTION(2), `${trans("optionsControl.option")} 3`]);
    expect(optionRowTitles()).toHaveLength(3);
  });

  it("uses the title and the new option name the caller gives", async () => {
    const user = setupUser();
    const host = renderControl(SelectInputOptionControl, undefined, (comp) => comp.propertyView({ title: "Choices", newOptionLabel: "Choice " }));

    expect(screen.getByText("Choices")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Add/ }));
    expect(host.comp().getView().map((option) => option.label)).toContain("Choice 1");
  });

  it("deletes an option from its menu", async () => {
    const user = setupUser();
    const host = renderControl(SelectInputOptionControl, undefined, (comp) => comp.propertyView({}));

    await openRowMenu(user, 0, "Delete");

    expect(host.comp().getView().map((option) => option.label)).toEqual([OPTION(2)]);
    expect(optionRowTitles()).toEqual([OPTION(2)]);
  });

  it("duplicates an option and warns that two options now share a value", async () => {
    const user = setupUser();
    const host = renderControl(SelectInputOptionControl, undefined, (comp) => comp.propertyView({}));

    await openRowMenu(user, 1, "Duplicate");

    expect(optionRowTitles()).toEqual([OPTION(1), OPTION(2), OPTION(2)]);
    expect(screen.getAllByText(WARNING_ICON)).toHaveLength(2);
    // the view keeps one of the two
    expect(host.comp().getView()).toHaveLength(2);
  });

  it("moves an option when its row is dragged onto another row", async () => {
    stackDragRows();
    const user = setupUser();
    const host = renderControl(SelectInputOptionControl, undefined, (comp) => comp.propertyView({}));

    screen.getAllByText(DRAG_ICON)[0].focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");

    await waitFor(() => expect(host.comp().getView().map((option) => option.label)).toEqual([OPTION(2), OPTION(1)]));
  });

  it("opens the editor of an option from its row, with the label, value and the flags", async () => {
    const user = setupUser();
    renderControl(SelectInputOptionControl, undefined, (comp) => comp.propertyView({}));

    await user.click(screen.getByText(OPTION(1)));

    const popover = (await screen.findByText(trans("edit"))).closest("[role='tooltip']") as HTMLElement;
    for (const label of [trans("label"), trans("value"), trans("prop.disabled"), trans("prop.hide")]) {
      expect(within(popover).getAllByText(label).length).toBeGreaterThan(0);
    }
    await findCodeEditors(2);
  });

  it("chooses between manual and mapped options with the radio at the top, and a mapped list has the data editor", async () => {
    const user = setupUser();
    const host = renderControl(SelectInputOptionControl, undefined, (comp) => comp.propertyView({}));

    await user.click(screen.getByText(trans("prop.map")));

    expect(host.comp().children.optionType.getView()).toBe("map");
    expect(screen.getByText(trans("data"))).toBeInTheDocument();
    await findCodeEditors(3);
    expect(screen.queryByRole("button", { name: /Add/ })).toBeNull();
  });
});

describe("mapped options", () => {
  const MAPPED = {
    optionType: "map",
    mapData: {
      data: JSON.stringify([
        { id: "a", name: "Alpha" },
        { id: "b", name: "Bravo" },
        { id: "a", name: "Again" },
      ]),
      mapData: { label: "{{item.name}}", value: "{{item.id}}" },
    },
  };

  it("builds one option per data row from the mapping, and keeps the first of equal values", () => {
    const comp = evalAndReduce(new SelectInputOptionControl({ value: MAPPED } as any));
    expect(comp.getView().map((option) => [option.label, option.value])).toEqual([
      ["Alpha", "a"],
      ["Bravo", "b"],
    ]);
  });

  it("exposes the mapped rows as plain values", () => {
    const comp = evalAndReduce(new SelectInputOptionControl({ value: MAPPED } as any));
    const exposed = comp.exposingNode().evaluate() as Array<{ label: string; value: string }>;
    expect(exposed.map((option) => [option.label, option.value])).toEqual([
      ["Alpha", "a"],
      ["Bravo", "b"],
      ["Again", "a"],
    ]);
  });

  it("exposes the manual options as plain values while the type is manual", () => {
    const comp = evalAndReduce(new SelectInputOptionControl({ value: {} } as any));
    const exposed = comp.exposingNode().evaluate() as Array<{ label: string; value: string }>;
    expect(exposed.map((option) => option.label)).toEqual([OPTION(1), OPTION(2)]);
  });

  it("keeps the first data row as the example of the mapping, and takes a new one when the data changes", () => {
    let comp: any;
    const dispatch = (action: any) => {
      comp = evalAndReduce(comp.reduce(action));
    };
    comp = evalAndReduce(new SelectInputOptionControl({ value: MAPPED, dispatch } as any));
    expect(comp.children.mapData.lastDataExample).toEqual({ id: "a", name: "Alpha" });

    comp.children.mapData.children.data.dispatchChangeValueAction(JSON.stringify([{ id: "z", name: "Zulu" }]));

    expect(comp.children.mapData.lastDataExample).toEqual({ id: "z", name: "Zulu" });
    expect(comp.getView().map((option: any) => option.label)).toEqual(["Zulu"]);
  });

  it("draws the mapping editor with the item placeholder and the data editor", async () => {
    renderControl(SelectInputOptionControl, MAPPED, (comp) => comp.propertyView({}));
    await findCodeEditors(4);
    expect(document.querySelector("[aria-placeholder='{{item}}']")).not.toBeNull();
  });
});

describe("the option kinds", () => {
  it("TabsOption numbers new tabs with the lowest free id and keeps the ids of the others", async () => {
    const user = setupUser();
    const host = renderControl(TabsOptionControl, undefined, (comp) => comp.propertyView({}));
    expect(host.comp().getView().map((tab) => [tab.id, tab.key])).toEqual([
      [0, "Tab1"],
      [1, "Tab2"],
    ]);

    await openRowMenu(user, 0, "Delete");
    await user.click(screen.getByRole("button", { name: /Add/ }));

    expect(host.comp().getView().map((tab) => tab.id)).toEqual([1, 0]);
    await openRowMenu(user, 0, "Duplicate");
    // the copy takes the lowest free id; it has the same key as its original, so the view keeps only the original
    expect(host.comp().children.manual.getView().map((tab) => tab.getView().id)).toEqual([1, 0, 2]);
    expect(host.comp().getView().map((tab) => tab.id)).toEqual([1, 0]);
  });

  it("TabsOption views its two defaults with the icon position on the left", () => {
    const view = fresh(TabsOptionControl).getView();
    expect(view.map((tab) => tab.iconPosition)).toEqual(["left", "left"]);
    expect(view.map((tab) => tab.hidden)).toEqual([false, false]);
  });

  it("TagsOption, ColumnOption and SplitColumnOption start with their defaults", () => {
    expect(fresh(TagsOptionControl).getView().map((tag) => [tag.id, tag.label])).toEqual([
      [0, "Option 1"],
      [1, "Option 2"],
    ]);
    expect(fresh(ColumnOptionControl).getView().map((column) => [column.id, column.key, column.hidden])).toEqual([
      [0, "Column1", false],
      [1, "Column2", false],
    ]);
    expect(fresh(SplitColumnOptionControl).getView().map((area) => [area.key, area.width, area.collapsible])).toEqual([
      ["Area1", "50%", false],
      ["Area2", "50%", true],
    ]);
  });

  it("StepOption keeps four steps, and drops a step with the same title as an earlier one", () => {
    const steps = fresh(StepOptionControl).getView();
    expect(steps.map((step) => step.label)).toEqual(["Step 1", "Step 2", "Step 3", "Step 4"]);
    expect(steps.map((step) => step.status)).toEqual(["finish", "process", "wait", "wait"]);
    const twice = buildComp(StepOptionControl, { manual: { manual: [{ label: "S", value: "1" }, { label: "S", value: "2" }] } } as any);
    expect(twice.getView()).toHaveLength(1);
  });

  it("DropdownOption and SelectOption start with two options", () => {
    expect(fresh(DropdownOptionControl).getView().map((option) => option.label)).toEqual([OPTION(1), OPTION(2)]);
    expect(fresh(SelectOptionControl).getView().map((option) => option.value)).toEqual(["1", "2"]);
  });

  it("TagsCompOptions and ColoredTagOption start with the tag defaults of their colour type", () => {
    const tags = fresh(TagsCompOptionsControl).getView();
    expect(tags.map((tag) => [tag.label, tag.colorType, tag.presetColor, tag.borderStyle])).toEqual([
      ["Option 1", "default", "default", "solid"],
      ["Option 2", "default", "default", "solid"],
    ]);
    const colored = fresh(ColoredTagOptionControl).getView();
    expect(colored.map((tag) => [tag.label, tag.colorType, tag.presetColor])).toEqual([
      ["Tag1", "preset", "blue"],
      ["Tag2", "preset", "green"],
    ]);
  });

  it.each([
    ["SelectOptionControl", SelectOptionControl, OPTION(1), [trans("label"), trans("value"), trans("button.prefixIcon")]],
    ["DropdownOptionControl", DropdownOptionControl, OPTION(1), [trans("label"), trans("button.prefixIcon"), trans("eventHandler.eventHandlers")]],
    ["StepOptionControl", StepOptionControl, "Step 1", [trans("stepOptionsControl.value"), trans("stepOptionsControl.title"), trans("stepOptionsControl.status")]],
    ["TagsOptionControl", TagsOptionControl, "Option 1", [trans("label"), trans("icon"), trans("tabbedContainer.iconPosition")]],
    ["TabsOptionControl", TabsOptionControl, "Tab1", [trans("label"), trans("value"), trans("tabbedContainer.iconPosition")]],
    ["ColumnOptionControl", ColumnOptionControl, "Column1", [trans("responsiveLayout.minWidth"), trans("style.background"), trans("style.hideColumn")]],
    ["SplitColumnOptionControl", SplitColumnOptionControl, "Area 1", [trans("splitLayout.minWidth"), trans("splitLayout.maxWidth"), trans("splitLayout.collapsible")]],
    ["TagsCompOptionsControl", TagsCompOptionsControl, "Option 1", [trans("coloredTagOptionControl.tag"), trans("style.styleOptions"), trans("style.borderStyle")]],
    ["ColoredTagOptionControl", ColoredTagOptionControl, "Tag1", [trans("coloredTagOptionControl.tag"), trans("style.colorType"), trans("style.border")]],
  ])("%s offers the editor of an option from its row", async (_name, Control, firstTitle, labels) => {
    const user = setupUser();
    renderControl(Control as any, undefined, (comp: any) => comp.propertyView({}));

    await user.click(screen.getByText(firstTitle));

    const popover = (await screen.findByText(trans("edit"))).closest("[role='tooltip']") as HTMLElement;
    for (const label of labels) {
      expect(within(popover).getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it("TagsCompOptions shows the colour pickers only for the custom colour type, and the presets for the preset type", async () => {
    const user = setupUser();
    const host = renderControl(TagsCompOptionsControl, { manual: { manual: [{ label: "T", colorType: "custom" }] } }, (comp) => comp.propertyView({}));
    await user.click(screen.getByText("T"));
    const popover = (await screen.findByText(trans("edit"))).closest("[role='tooltip']") as HTMLElement;
    expect(within(popover).getByText(trans("coloredTagOptionControl.color"))).toBeInTheDocument();
    expect(within(popover).queryByText(trans("style.presetColor"))).toBeNull();
    expect(host.comp().getView()[0].colorType).toBe("custom");
}, COLD_EDITOR_TEST_TIMEOUT_MS);

  it("ColoredTagOption shows the preset colour for the preset type and the colours for the custom type", async () => {
    const user = setupUser();
    renderControl(ColoredTagOptionControl, { manual: { manual: [{ label: "T", colorType: "custom" }] } }, (comp) => comp.propertyView({}));
    await user.click(screen.getByText("T"));
    const popover = (await screen.findByText(trans("edit"))).closest("[role='tooltip']") as HTMLElement;
    expect(within(popover).getByText(trans("style.textColor"))).toBeInTheDocument();
    expect(within(popover).queryByText(trans("style.presetColor"))).toBeNull();
  }, COLD_EDITOR_TEST_TIMEOUT_MS);
});

describe("manualOptionsControl without initial options", () => {
  const PlainOption = new MultiCompBuilder({ label: StringControl, value: StringControl }, (props) => props)
    .setPropertyViewFn(() => <></>)
    .build();
  const Plain = manualOptionsControl(PlainOption, {});

  it("starts empty and shows the placeholder, and the placeholder adds the first option", async () => {
    const user = setupUser();
    const host = renderControl(Plain, null, (comp) => comp.propertyView({}));

    expect(host.comp().getView()).toEqual([]);
    await user.click(screen.getByText("No options"));

    expect(host.comp().getView().map((option) => option.label)).toEqual([`${trans("optionsControl.option")} 1`]);
  });

  it("gives a copy the id 0 when the list has no id field", async () => {
    const user = setupUser();
    const host = renderControl(Plain, { manual: [{ label: "A", value: "1" }] }, (comp) => comp.propertyView({}));

    await openRowMenu(user, 0, "Duplicate");

    expect(host.comp().getView().map((option) => option.label)).toEqual(["A", "A"]);
  });
});
