import { act, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { buildComp } from "test/compHarness.test.helpers";
import { alignControl, alignWithJustifyControl } from "./alignControl";
import { AutoHeightControl } from "./autoHeightControl";
import {
  AlignWithStretchControl,
  dropdownControl,
  HorizontalAlignmentControl,
  LeftRightControl,
  PositionControl,
} from "./dropdownControl";
import { dropdownInputSimpleControl } from "./dropdownInputSimpleControl";
import { multiSelectControl } from "./multiSelectControl";
import { TextOverflowControl } from "./textOverflowControl";

const OPTIONS = [
  { label: "Alpha", value: "a" },
  { label: "Bravo", value: "b" },
  { label: "Charlie", value: "c" },
] as const;
const LABEL = "Pick one";

const optionTexts = () =>
  Array.from(document.querySelectorAll(".ant-select-item-option")).map((option) => option.textContent);
const segments = () => Array.from(document.querySelectorAll(".ant-segmented-item"));
const selectedSegment = () => document.querySelector(".ant-segmented-item-selected");

async function chooseFromSelect(user: ReturnType<typeof setupUser>, text: string) {
  await user.click(screen.getByRole("combobox"));
  const dropdown = document.querySelector(".ant-select-dropdown") as HTMLElement;
  await user.click(within(dropdown).getByText(text));
}

describe("dropdownControl", () => {
  const Control = dropdownControl(OPTIONS, "b");

  it("starts at the default value and keeps a stored value", () => {
    expect(buildComp(Control, null as any).getView()).toBe("b");
    expect(buildComp(Control, "c" as any).getView()).toBe("c");
  });

  it("changes the value when an option is picked from the list", async () => {
    const user = setupUser();
    const host = renderControl(Control, "a", (comp) => comp.propertyView({ label: LABEL }));

    expect(screen.getByText(LABEL)).toBeInTheDocument();
    await chooseFromSelect(user, "Charlie");

    expect(host.comp().getView()).toBe("c");
    expect(host.actions()).toHaveLength(1);
  });

  it("lists the options of the control in their order", async () => {
    const user = setupUser();
    renderControl(Control, "a", (comp) => comp.propertyView({ label: LABEL }));
    await user.click(screen.getByRole("combobox"));
    expect(optionTexts()).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("calls onChange with the new value, and leaves the model alone when the parent batches the dispatch", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const host = renderControl(Control, "a", (comp) =>
      comp.propertyView({ label: LABEL, onChange, disableDispatchValueChange: true })
    );

    await chooseFromSelect(user, "Bravo");

    expect(onChange).toHaveBeenCalledWith("b");
    expect(host.actions()).toEqual([]);
    expect(host.comp().getView()).toBe("a");
  });

  it("shows the options as radio segments with radioButton, and a click changes the value", async () => {
    const user = setupUser();
    const host = renderControl(Control, "a", (comp) => comp.propertyView({ label: LABEL, radioButton: true }));

    expect(segments()).toHaveLength(3);
    expect(selectedSegment()?.textContent).toBe("Alpha");
    await user.click(segments()[2]);

    expect(host.comp().getView()).toBe("c");
    expect(selectedSegment()?.textContent).toBe("Charlie");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("takes the options from the call when the control was built with none", async () => {
    const user = setupUser();
    const Empty = dropdownControl([] as unknown as typeof OPTIONS, "a");
    renderControl(Empty, "a", (comp) => comp.propertyView({ label: LABEL, options: OPTIONS }));
    await user.click(screen.getByRole("combobox"));
    expect(optionTexts()).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("loads options given as an async function once, and shows them", async () => {
    const user = setupUser();
    const load = jest.fn(async () => [...OPTIONS]);
    const Lazy = dropdownControl(load as any, "a");

    renderControl(Lazy, "a", (comp) => comp.propertyView({ label: LABEL }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("combobox"));
    await waitFor(() => expect(optionTexts()).toEqual(["Alpha", "Bravo", "Charlie"]));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("offers the ready-made controls with their own defaults", () => {
    expect(buildComp(HorizontalAlignmentControl, null as any).getView()).toBe("left");
    expect(buildComp(PositionControl, null as any).getView()).toBe("right");
    expect(buildComp(LeftRightControl, null as any).getView()).toBe("right");
    expect(buildComp(AlignWithStretchControl, null as any).getView()).toBe("stretch");
  });
});

describe("alignControl", () => {
  it("defaults to left, or to the given default, and offers left, center and right", async () => {
    const user = setupUser();
    expect(buildComp(alignControl(), null as any).getView()).toBe("left");
    const Control = alignControl("right");
    const host = renderControl(Control, null, (comp) => comp.propertyView({ label: "Align", radioButton: true }));

    expect(host.comp().getView()).toBe("right");
    expect(segments()).toHaveLength(3);
    await user.click(segments()[1]);
    expect(host.comp().getView()).toBe("center");
  });

  it("adds justify to the options of alignWithJustifyControl", async () => {
    const user = setupUser();
    const host = renderControl(alignWithJustifyControl(), null, (comp) => comp.propertyView({ label: "Align", radioButton: true }));

    expect(segments()).toHaveLength(4);
    await user.click(segments()[3]);
    expect(host.comp().getView()).toBe("justify");
  });
});

describe("AutoHeightControl", () => {
  it("is auto-height only for the value auto", () => {
    expect(buildComp(AutoHeightControl, null as any).getView()).toBe(true);
    expect(buildComp(AutoHeightControl, "auto" as any).getView()).toBe(true);
    expect(buildComp(AutoHeightControl, "fixed" as any).getView()).toBe(false);
  });

  it("reads the old boolean data: true is auto, false is fixed", () => {
    expect(buildComp(AutoHeightControl, true as any).getView()).toBe(true);
    expect(buildComp(AutoHeightControl, false as any).getView()).toBe(false);
    expect(buildComp(AutoHeightControl, false as any).toJsonValue()).toBe("fixed");
    expect(buildComp(AutoHeightControl, true as any).toJsonValue()).toBe("auto");
  });

  it("shows the two heights as radio segments under the height label and switches between them", async () => {
    const user = setupUser();
    const host = renderControl(AutoHeightControl, "auto", (comp) => comp.getPropertyView());

    expect(screen.getByText(trans("prop.height"))).toBeInTheDocument();
    expect(segments().map((segment) => segment.textContent)).toEqual([trans("autoHeightProp.auto"), trans("autoHeightProp.fixed")]);
    await user.click(segments()[1]);
    expect(host.comp().getView()).toBe(false);
    expect(host.comp().toJsonValue()).toBe("fixed");
  });

  it("lets the caller override the radio layout in propertyView", () => {
    renderControl(AutoHeightControl, "auto", (comp) => comp.propertyView({ label: "Custom height", radioButton: false } as any));
    expect(screen.getByText("Custom height")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });
});

describe("TextOverflowControl", () => {
  it("wraps only for the value wrap", () => {
    expect(buildComp(TextOverflowControl, null as any).getView()).toBe(false);
    expect(buildComp(TextOverflowControl, "ellipsis" as any).getView()).toBe(false);
    expect(buildComp(TextOverflowControl, "wrap" as any).getView()).toBe(true);
  });

  it("shows ellipsis and wrap as radio segments and switches between them", async () => {
    const user = setupUser();
    const host = renderControl(TextOverflowControl, "ellipsis", (comp) => comp.getPropertyView());

    expect(screen.getByText(trans("prop.textOverflow"))).toBeInTheDocument();
    expect(segments().map((segment) => segment.textContent)).toEqual([
      trans("textOverflowProp.ellipsis"),
      trans("textOverflowProp.wrap"),
    ]);
    await user.click(segments()[1]);
    expect(host.comp().getView()).toBe(true);
  });
});

describe("dropdownInputSimpleControl", () => {
  const CHOICES = [
    { label: "Auto", value: "auto" },
    { label: "Wide", value: "1920" },
    { label: "Custom", value: "custom" },
  ] as const;
  const Control = dropdownInputSimpleControl(CHOICES, "custom", "1920", 640);

  it("views the dropdown choice, or the typed number as text when the user-defined choice is picked", () => {
    expect(buildComp(Control, { dropdown: "auto" } as any).getView()).toBe("auto");
    expect(buildComp(Control, { dropdown: "custom", input: 777 } as any).getView()).toBe("777");
    expect(buildComp(Control, { dropdown: "custom" } as any).getView()).toBe("640");
    expect(buildComp(Control, {} as any).getView()).toBe("1920");
  });

  it("changes input and dropdown together when a preset is chosen, and keeps the input for the custom choice", async () => {
    const user = setupUser();
    const host = renderControl(Control, { dropdown: "custom", input: 777 }, (comp) =>
      comp.propertyView({ dropdownLabel: "Max width", inputLabel: "Custom width", inputPlaceholder: "px", min: 1 })
    );

    expect(screen.getByText("Max width")).toBeInTheDocument();
    expect(screen.getByText("Custom width")).toBeInTheDocument();
    await chooseFromSelect(user, "Wide");

    expect(host.comp().children.dropdown.getView()).toBe("1920");
    expect(String(host.comp().children.input.getView())).toBe("1920");
    expect(host.comp().getView()).toBe("1920");
    // only the dropdown is drawn for a preset
    expect(screen.queryByText("Custom width")).toBeNull();

    await chooseFromSelect(user, "Custom");
    expect(host.comp().children.dropdown.getView()).toBe("custom");
    expect(String(host.comp().children.input.getView())).toBe("1920");
    expect(screen.getByText("Custom width")).toBeInTheDocument();
  });
});

describe("multiSelectControl", () => {
  const Control = multiSelectControl(OPTIONS, ["a"]);

  it("starts with the default selection", () => {
    expect(buildComp(Control, null as any).value).toEqual(["a"]);
    expect(buildComp(Control, ["b", "c"] as any).value).toEqual(["b", "c"]);
  });

  it("selects several options from the list and reports the change", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const host = renderControl(Control, ["a"], (comp) => comp.propertyView({ label: LABEL, onChange }));

    expect(screen.getByText(LABEL)).toBeInTheDocument();
    await user.click(screen.getByRole("combobox"));
    const dropdown = document.querySelector(".ant-select-dropdown") as HTMLElement;
    await user.click(within(dropdown).getByText("Charlie"));

    expect(host.comp().value).toEqual(["a", "c"]);
    expect(onChange).toHaveBeenCalledWith(["a", "c"]);
  });

  it("leaves the model alone when the parent batches the dispatch", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const host = renderControl(Control, ["a"], (comp) =>
      comp.propertyView({ label: LABEL, onChange, disableDispatchValueChange: true })
    );
    await user.click(screen.getByRole("combobox"));
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("Bravo"));

    expect(onChange).toHaveBeenCalledWith(["a", "b"]);
    expect(host.actions()).toEqual([]);
  });

  it("filters the list by what is typed, ignoring case in the labels", async () => {
    const user = setupUser();
    renderControl(Control, [], (comp) => comp.propertyView({ label: LABEL }));
    await user.click(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "ch");
    await waitFor(() => expect(optionTexts()).toEqual(["Charlie"]));
  });

  // COV-DEF-256: the search text is not lower-cased, so a capital letter never matches (plans/coverage-defects.md)
  describe("COV-DEF-256 capital letters in the search text", () => {
    // render and typing are done here, outside the inverted test
    beforeEach(async () => {
      const user = setupUser();
      renderControl(Control, [], (comp) => comp.propertyView({ label: LABEL }));
      await user.click(screen.getByRole("combobox"));
      await user.type(screen.getByRole("combobox"), "CH");
    });

    it("precondition: the search field got the text and the list is open", () => {
      expect(screen.getByRole("combobox")).toHaveValue("CH");
      expect(document.querySelector(".ant-select-dropdown")).not.toBeNull();
    });

    it.failing("COV-DEF-256 finds a label whatever the case of the typed text", async () => {
      await waitFor(() => expect(optionTexts()).toEqual(["Charlie"]), { timeout: 500 });
    });
  });

  it("draws a tooltip target without a label, and refuses the generic property view", () => {
    const comp = buildComp(Control, null as any);
    expect(() => comp.getPropertyView()).toThrow("Method not implemented.");
    renderControl(Control, [], (c) => c.propertyView({ tooltip: "hint" }));
    expect(screen.queryByText(LABEL)).toBeNull();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });
});
