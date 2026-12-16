import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl, stackDragRows } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { editorStateDropdownControl, TourStepControl } from "./tourStepControl";

const POINT_ICON = "icon-three-point.svg";
const DRAG_ICON = "icon-drag.svg";

const compNamed = (name: string) => ({ children: { name: { getView: () => name } } });
const editorState = {
  nameAndExposingInfo: () => ({}),
  getAllUICompMap: () => ({ a: compNamed("button1"), b: compNamed("input1") }),
};

const titles = (comp: InstanceType<typeof TourStepControl>) => comp.getView().map((step) => step.title);

async function openRowMenu(user: ReturnType<typeof setupUser>, index: number, action: string) {
  await user.click(screen.getAllByText(POINT_ICON)[index]);
  await user.click(await screen.findByText(action));
}

describe("TourStepControl", () => {
  it("starts with a welcome step and a second step, with no target or placement", () => {
    // built as a parent comp builds it, without a value, so that the default steps apply
    const fresh = evalAndReduce(new TourStepControl({} as any));
    expect(fresh.getView().map((step) => [step.title, step.description, step.target, step.placement, step.type])).toEqual([
      ["Welcome", "Welcome to lowcoder", "", "", ""],
      ["Step 2", "This is a tutorial step", "", "", ""],
    ]);
  });

  it("lists the steps with their titles and the list title, and adds one with the add button", async () => {
    const user = setupUser();
    const host = renderControl(TourStepControl, undefined, (comp) => comp.propertyView({}), { editorState });

    expect(screen.getByText(trans("tour.section1Subtitle"))).toBeInTheDocument();
    expect(screen.getByText("Welcome")).toBeInTheDocument();
    expect(screen.getByText("Step 2")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Add/ }));

    expect(host.comp().getView()).toHaveLength(3);
  });

  // COV-DEF-261: a step added from the list has no title, because the name made for it goes into a field the step does not have (plans/coverage-defects.md)
  describe("COV-DEF-261 adding a step", () => {
    let host: ReturnType<typeof renderControl<typeof TourStepControl>>;
    beforeEach(async () => {
      const user = setupUser();
      host = renderControl(TourStepControl, undefined, (comp) => comp.propertyView({}), { editorState });
      await user.click(screen.getByRole("button", { name: /Add/ }));
    });

    it("precondition: a third step was added after the two default ones", () => {
      expect(titles(host.comp())).toHaveLength(3);
      expect(titles(host.comp()).slice(0, 2)).toEqual(["Welcome", "Step 2"]);
    });

    it.failing("COV-DEF-261 names a step added from the list", () => {
      const title = titles(host.comp())[2];
      expect(typeof title).toBe("string");
      expect(title).not.toBe("");
    });
  });

  it("uses the list title the caller gives", () => {
    renderControl(TourStepControl, undefined, (comp) => comp.propertyView({ title: "My steps" }), { editorState });
    expect(screen.getByText("My steps")).toBeInTheDocument();
  });

  it("deletes a step from its menu", async () => {
    const user = setupUser();
    const host = renderControl(TourStepControl, undefined, (comp) => comp.propertyView({}), { editorState });

    await openRowMenu(user, 0, "Delete");

    expect(titles(host.comp())).toEqual(["Step 2"]);
  });

  it("duplicates a step with its fields", async () => {
    const user = setupUser();
    const host = renderControl(TourStepControl, undefined, (comp) => comp.propertyView({}), { editorState });

    await openRowMenu(user, 1, "Duplicate");

    expect(host.comp().getView().map((step) => [step.title, step.description])).toEqual([
      ["Welcome", "Welcome to lowcoder"],
      ["Step 2", "This is a tutorial step"],
      ["Step 2", "This is a tutorial step"],
    ]);
  });

  it("moves a step when its row is dragged onto another", async () => {
    stackDragRows();
    const user = setupUser();
    const host = renderControl(TourStepControl, undefined, (comp) => comp.propertyView({}), { editorState });

    screen.getAllByText(DRAG_ICON)[0].focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");

    await waitFor(() => expect(titles(host.comp())).toEqual(["Step 2", "Welcome"]));
  });

  it("opens the editor of a step with all its settings", async () => {
    const user = setupUser();
    renderControl(TourStepControl, undefined, (comp) => comp.propertyView({}), { editorState });

    await user.click(screen.getByText("Welcome"));

    const popover = (await screen.findByText(trans("edit"))).closest("[role='tooltip']") as HTMLElement;
    for (const label of [
      "tour.options.title.label",
      "tour.options.description.label",
      "tour.options.target.label",
      "tour.placement.label",
      "tour.options.arrow.label",
      "tour.options.coverImage.label",
      "tour.options.mask.label",
      "tour.options.type.label",
    ]) {
      expect(within(popover).getAllByText(trans(label)).length).toBeGreaterThan(0);
    }
    expect(within(popover).getAllByText(trans("prop.hide")).length).toBeGreaterThan(0);
    await findCodeEditors(4);
  });

  it("offers the components of the app as the target of a step, and stores the one that is picked", async () => {
    const user = setupUser();
    const host = renderControl(TourStepControl, undefined, (comp) => comp.propertyView({}), { editorState });
    await user.click(screen.getByText("Welcome"));
    const popover = (await screen.findByText(trans("edit"))).closest("[role='tooltip']") as HTMLElement;

    const targetRow = within(popover).getByText(trans("tour.options.target.label")).closest("div")!.parentElement!.parentElement as HTMLElement;
    await user.click(within(targetRow).getByRole("combobox"));
    const options = Array.from(document.querySelectorAll(".ant-select-item-option")).map((option) => option.textContent);
    expect(options).toEqual(["button1", "input1"]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("input1"));

    expect(host.comp().getView()[0].target).toBe("input1");
  });
});

describe("editorStateDropdownControl", () => {
  const Control = editorStateDropdownControl((state: any) => Object.values(state.items as Record<string, string>).map((name) => ({ label: name, value: name })), "none");

  it("views its value, and starts at the default", () => {
    expect(new Control({} as any).getView()).toBe("none");
    expect(new Control({ value: "x" } as any).getView()).toBe("x");
  });

  it("builds its options from the editor state it is drawn in", async () => {
    const user = setupUser();
    const host = renderControl(Control, "a", (comp) => comp.propertyView({ label: "Pick" }), { editorState: { items: { a: "alpha", b: "bravo" } } });

    expect(screen.getByText("Pick")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox"));
    expect(Array.from(document.querySelectorAll(".ant-select-item-option")).map((option) => option.textContent)).toEqual(["alpha", "bravo"]);
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("bravo"));
    expect(host.comp().getView()).toBe("bravo");
  });

  it("leaves the model alone when the parent batches the dispatch, and tells it the new value", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const host = renderControl(
      Control,
      "a",
      (comp) => comp.propertyView({ label: "Pick", onChange, disableDispatchValueChange: true }),
      { editorState: { items: { a: "alpha", b: "bravo" } } }
    );
    await user.click(screen.getByRole("combobox"));
    await user.click(within(document.querySelector(".ant-select-dropdown") as HTMLElement).getByText("alpha"));

    expect(onChange).toHaveBeenCalledWith("alpha");
    expect(host.actions()).toEqual([]);
  });

  it("has no generic property view", () => {
    expect(() => new Control({} as any).getPropertyView()).toThrow("Method not implemented.");
  });
});
