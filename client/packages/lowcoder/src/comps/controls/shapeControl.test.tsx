import { render, screen, waitFor, within } from "@testing-library/react";
import { shapes } from "coolshapes-react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { ShapeControl } from "./shapeControl";

const SHAPE_TYPE = Object.keys(shapes)[0];
const SHAPE_VALUE = `0_${SHAPE_TYPE}`;
const ICON_REFERENCE = "/icon:solid/star";
const IMAGE_URL = "https://example.test/shape.png";
const LABEL = "Shape";

const deleteIcon = () => Array.from(document.querySelectorAll("svg")).find((svg) => svg.textContent === "icon-deleteinput.svg")!;
const jsSwitch = () => Array.from(document.querySelectorAll("svg")).find((svg) => /icon-Js/i.test(svg.textContent ?? ""))!;

function modelOf(value: string) {
  return evalAndReduce(new ShapeControl({ value }));
}

describe("ShapeControl model", () => {
  it("shows the stored value as an image address when it is not a shape the design library knows", () => {
    const { container } = render(<>{modelOf(IMAGE_URL).getView()}</>);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(IMAGE_URL);
  });

  it("is in select mode for an empty value or an icon reference, and in code mode for anything else", () => {
    // select mode saves the evaluated value only when it is an icon reference; code mode saves the code text
    expect(modelOf("").toJsonValue()).toBe("");
    expect(modelOf(ICON_REFERENCE).toJsonValue()).toBe(ICON_REFERENCE);
    expect(modelOf(IMAGE_URL).toJsonValue()).toBe(IMAGE_URL);
    expect(modelOf("{{ 1 + 1 }}").toJsonValue()).toBe("{{ 1 + 1 }}");
  });

  it("switching to code mode wraps a stored icon reference into code, and an empty value stays empty", () => {
    const withIcon = modelOf(ICON_REFERENCE);
    const code = evalAndReduce(withIcon.reduce(withIcon.changeModeAction()));
    expect(code.toJsonValue()).toBe(`{{ "${ICON_REFERENCE}" }}`);

    const empty = modelOf("");
    expect(evalAndReduce(empty.reduce(empty.changeModeAction())).toJsonValue()).toBe("");
  });

  it("switching back to select mode keeps the value the code produces", () => {
    const withIcon = modelOf(ICON_REFERENCE);
    const code = evalAndReduce(withIcon.reduce(withIcon.changeModeAction()));
    const back = evalAndReduce(code.reduce(code.changeModeAction()));
    expect(back.toJsonValue()).toBe(ICON_REFERENCE);
  });

  it("moves to code mode when a value that is not an icon reference is stored, and stays there", () => {
    const comp = modelOf(ICON_REFERENCE);
    const typed = evalAndReduce(comp.reduce(comp.changeValueAction(IMAGE_URL)));
    expect(typed.toJsonValue()).toBe(IMAGE_URL);
    const again = evalAndReduce(typed.reduce(typed.changeValueAction(ICON_REFERENCE)));
    expect(again.toJsonValue()).toBe(ICON_REFERENCE);
  });

  it("leaves the instance as it was for an action that is not its own", () => {
    const comp = modelOf(ICON_REFERENCE);
    expect(comp.reduce({ type: "unrelated" } as any)).toBe(comp);
  });

  it("dispatches through the dispatch it is moved to", () => {
    const first = jest.fn();
    const second = jest.fn();
    const comp = new ShapeControl({ value: "", dispatch: first });
    const moved = comp.changeDispatch(second);
    moved.dispatchChangeValueAction(IMAGE_URL);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("exposes the evaluated text node of its code control", () => {
    const comp = modelOf("{{ 'a' + 'b' }}");
    expect(comp.exposingNode()).toBeDefined();
    expect(comp.nodeWithoutCache()).toBeDefined();
    expect(comp.IGNORABLE_DEFAULT_VALUE).toBe("");
  });
});

describe("ShapeControl property view", () => {
  it("invites the user to pick a shape while none is stored", () => {
    renderControl(ShapeControl, "", (comp) => comp.propertyView({ label: LABEL }));
    expect(screen.getByText(LABEL)).toBeInTheDocument();
    expect(screen.getByText(trans("shapeControl.selectShape"))).toBeInTheDocument();
    expect(deleteIcon()).toBeUndefined();
  });

  it("draws the stored shape with a clear button, and the clear button empties the value", async () => {
    const user = setupUser();
    const host = renderControl(ShapeControl, SHAPE_VALUE, (comp) => comp.propertyView({ label: LABEL }));

    expect(screen.queryByText(trans("shapeControl.selectShape"))).toBeNull();
    await user.click(deleteIcon());

    expect(host.comp().toJsonValue()).toBe("");
    expect(screen.getByText(trans("shapeControl.selectShape"))).toBeInTheDocument();
    // the click did not open the shape list
    expect(screen.queryByText("shape-list-title")).toBeNull();
  });

  it("opens the list of shapes, and the shape that is clicked becomes the value", async () => {
    const user = setupUser();
    const host = renderControl(ShapeControl, "", (comp) => comp.propertyView({ label: LABEL }));

    await user.click(screen.getByRole("button"));
    const typeLabel = await screen.findAllByText(SHAPE_TYPE);
    await user.click(typeLabel[0].closest("div")!);

    expect(host.comp().toJsonValue()).toBe(SHAPE_VALUE);
    expect(screen.queryByText(trans("shapeControl.selectShape"))).toBeNull();
  });

  it("shows the code switch lit for a stored shape and unlit after a click", async () => {
    const user = setupUser();
    renderControl(ShapeControl, SHAPE_VALUE, (comp) => comp.propertyView({ label: LABEL }));

    const before = jsSwitch().textContent;
    await user.click(jsSwitch());

    await waitFor(() => expect(jsSwitch().textContent).not.toBe(before));
  });

  it("draws the generic property view as the shape itself", () => {
    const { container } = render(<>{modelOf(IMAGE_URL).getPropertyView()}</>);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(IMAGE_URL);
  });

  // COV-DEF-258: the view of a stored shape is an image with the shape's index as address (plans/coverage-defects.md)
  describe("COV-DEF-258 view of a stored shape", () => {
    let container: HTMLElement;
    beforeEach(() => {
      container = render(<>{modelOf(SHAPE_VALUE).getView()}</>).container;
    });

    it("precondition: the view draws something for a stored shape", () => {
      expect(container.firstChild).not.toBeNull();
    });

    it.failing("COV-DEF-258 draws a stored shape as the shape, not as an image address", () => {
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("svg")).not.toBeNull();
    });
  });
});

describe("ShapeControl stored values the picker cannot take", () => {
  // COV-DEF-259: a shape value is not an icon reference, so the control treats every picked shape as code (plans/coverage-defects.md)
  it("stores a shape picked from the list (fix-agnostic precondition)", async () => {
    const user = setupUser();
    const host = renderControl(ShapeControl, "", (comp) => comp.propertyView({ label: LABEL }));
    await user.click(screen.getByRole("button"));
    await user.click((await screen.findAllByText(SHAPE_TYPE))[0].closest("div")!);
    expect(host.comp().toJsonValue()).toBe(SHAPE_VALUE);
  });

  describe("COV-DEF-259 mode switch after picking a shape", () => {
    let picked: ReturnType<typeof modelOf>;
    let toSelect: ReturnType<typeof modelOf>;
    beforeEach(() => {
      const comp = modelOf("");
      picked = evalAndReduce(comp.reduce(comp.changeValueAction(SHAPE_VALUE)));
      toSelect = evalAndReduce(picked.reduce(picked.changeModeAction()));
    });

    it("precondition: the picked shape is stored as it was picked", () => {
      expect(picked.toJsonValue()).toBe(SHAPE_VALUE);
    });

    it.failing("COV-DEF-259 saves a shape picked in select mode after the code switch is toggled twice", () => {
      expect(toSelect.toJsonValue()).toBe(SHAPE_VALUE);
    });
  });

  // COV-DEF-260: the picker button reads the index of a shape from a value that may be an icon reference (plans/coverage-defects.md)
  it("draws the picker for a value that is a shape (fix-agnostic precondition)", () => {
    renderControl(ShapeControl, SHAPE_VALUE, (comp) => comp.propertyView({ label: LABEL }));
    expect(screen.getByRole("button")).toBeInTheDocument();
  });

  describe("COV-DEF-260 stored icon reference", () => {
    let crash: unknown;
    beforeEach(() => {
      // React logs the render error it rethrows: keep the output quiet, and put the spy back
      const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
      registerRestorer(() => consoleError.mockRestore());
      crash = undefined;
      try {
        renderControl(ShapeControl, ICON_REFERENCE, (comp) => comp.propertyView({ label: LABEL }));
      } catch (error) {
        crash = error;
      }
    });

    it.failing("COV-DEF-260 draws the picker for a stored icon reference without crashing", () => {
      expect(crash).toBeUndefined();
      expect(screen.getByRole("button")).toBeInTheDocument();
    });
  });
});
