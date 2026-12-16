import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { ReactNode } from "react";
import { green, red, yellow } from "@ant-design/colors/es";
import { trans } from "i18n";
import { buildComp } from "test/compHarness.test.helpers";
import { renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { LabelControl } from "./labelControl";

const STYLE = {
  radius: "4px",
  rotation: "0deg",
  boxShadow: "0px 0px 0px",
  boxShadowColor: "#000000",
  borderWidth: "1px",
  borderStyle: "solid",
  border: "#cccccc",
  textSize: "18px",
};
const LABEL_STYLE = {
  fontFamily: "Arial",
  textWeight: "bold",
  fontStyle: "italic",
  textTransform: "uppercase",
  textDecoration: "underline",
  textSize: "15px",
  label: "#112233",
  validate: "#aa0000",
  border: "#445566",
  borderWidth: "2px",
  borderStyle: "dashed",
  radius: "3px",
  padding: "1px",
  margin: "2px",
  rotation: "10deg",
};
const INPUT_FIELD_STYLE = { margin: "10px 20px", rotation: "5deg", label: "#778899", validate: "#bb0000" };

function show(value: Record<string, unknown>, args: Record<string, unknown> = {}, child: ReactNode = <input defaultValue="" aria-label="field" />) {
  const View = buildComp(LabelControl, value as any).getView();
  return render(<>{View({ style: STYLE, labelStyle: LABEL_STYLE, children: child, ...args } as any)}</>);
}

const labelWrapper = (text: string) => screen.getByText(text).closest("div") as HTMLElement;
const childrenWrapper = () => screen.getByLabelText("field").parentElement as HTMLElement;

describe("LabelControl model", () => {
  it("starts with the label text, 33 percent of the row and the label on the left", () => {
    const comp = buildComp(LabelControl, null as any);
    expect(comp.children.text.getView()).toBe(trans("label"));
    expect(comp.children.width.getView()).toBe(33);
    expect(comp.children.widthUnit.getView()).toBe("%");
    expect(comp.children.position.getView()).toBe("row");
    expect(comp.children.align.getView()).toBe("left");
    expect(comp.children.hidden.getView()).toBe(false);
    expect(comp.children.tooltip.getView()).toBe("");
  });
});

describe("LabelControl view", () => {
  it("draws the label text next to the input, with the label style", () => {
    show({ text: "Name" });

    const label = screen.getByText("Name");
    expect(label).toBeInTheDocument();
    expect(screen.getByLabelText("field")).toBeInTheDocument();
    const style = getComputedStyle(label);
    expect(style.fontFamily).toBe("Arial");
    expect(style.fontWeight).toBe("bold");
    expect(style.textTransform).toBe("uppercase");
    expect(style.color).toBe("rgb(17, 34, 51)");
  });

  it("colours the label with the validation colour while the field has an error", () => {
    show({ text: "Name" }, { validateStatus: "error" });
    expect(getComputedStyle(screen.getByText("Name")).color).toBe("rgb(170, 0, 0)");
  });

  it("keeps the normal label colour for a warning", () => {
    show({ text: "Name" }, { validateStatus: "warning" });
    expect(getComputedStyle(screen.getByText("Name")).color).toBe("rgb(17, 34, 51)");
  });

  it("draws no label when it is hidden or its text is empty, and the input still fills the row", () => {
    show({ text: "Name", hidden: true });
    expect(screen.queryByText("Name")).toBeNull();
    expect(screen.getByLabelText("field")).toBeInTheDocument();
    cleanup();

    show({ text: "" });
    expect(document.querySelector("span")).toBeNull();
    expect(screen.getByLabelText("field")).toBeInTheDocument();
  });

  it("marks a required field with a star after the label", () => {
    show({ text: "Name" }, { required: true });
    expect(labelWrapper("Name").querySelector("svg")).not.toBeNull();
    cleanup();
    show({ text: "Name" });
    expect(labelWrapper("Name").querySelector("svg")).toBeNull();
  });

  it("splits the row by the label width in percent or pixels, and gives the label the whole width above the input", () => {
    show({ text: "Name", width: 40, widthUnit: "%" });
    expect(labelWrapper("Name")).toHaveStyle({ width: "40%", maxWidth: "70%" });
    expect(childrenWrapper()).toHaveStyle({ width: "calc(100% - 40% - 8px)", height: "100%" });
    cleanup();

    show({ text: "Name", width: 120, widthUnit: "px" });
    expect(labelWrapper("Name")).toHaveStyle({ width: "120px" });
    expect(childrenWrapper()).toHaveStyle({ width: "calc(100% - 120px - 8px)" });
    cleanup();

    show({ text: "Name", position: "column" });
    expect(labelWrapper("Name")).toHaveStyle({ width: "100%", maxWidth: "100%" });
    expect(childrenWrapper()).toHaveStyle({ width: "100%", height: "calc(100% - 22px)" });
  });

  it("gives the label no width when the width is zero, negative or not a number", () => {
    show({ text: "Name", width: 0 });
    expect(labelWrapper("Name")).toHaveStyle({ width: "0%" });
    cleanup();
    show({ text: "Name", width: -5, widthUnit: "px" });
    expect(labelWrapper("Name")).toHaveStyle({ width: "0%" });
    cleanup();
    show({ text: "Name", width: "{{ 'x' }}" });
    expect(labelWrapper("Name")).toHaveStyle({ width: "0%" });
  });

  it("sizes the field row by the margin of the input-field style", () => {
    show({ text: "Name" }, { inputFieldStyle: INPUT_FIELD_STYLE });
    const main = screen.getByLabelText("field").closest("div")!.parentElement as HTMLElement;
    expect(main).toHaveStyle({ margin: "10px 20px", width: "calc(100% - 40px)", height: "calc(100% - 20px)" });
  });

  it("explains a tooltip on hover of the label", async () => {
    const user = setupUser();
    show({ text: "Name", tooltip: "Your full name" });

    await user.hover(screen.getByText("Name"));

    expect(await screen.findByText("Your full name")).toBeInTheDocument();
  });

  describe("the help text under the field", () => {
    it("is shown for a field that has a value, in the colour of its status", () => {
      show({ text: "Name" }, { help: "too short", validateStatus: "error" }, <input aria-label="field" value="ab" readOnly />);
      expect(screen.getByText("too short")).toHaveStyle({ color: red.primary });
      cleanup();

      show({ text: "Name" }, { help: "check it", validateStatus: "warning" }, <input aria-label="field" value="ab" readOnly />);
      expect(screen.getByText("check it")).toHaveStyle({ color: yellow.primary });
      cleanup();

      show({ text: "Name" }, { help: "fine", validateStatus: "success" }, <input aria-label="field" value="ab" readOnly />);
      expect(screen.getByText("fine")).toHaveStyle({ color: green.primary });
    });

    it("is held back for an empty field unless the field asks to validate when empty", () => {
      show({ text: "Name" }, { help: "required" });
      expect(screen.queryByText("required")).toBeNull();
      cleanup();

      show({ text: "Name" }, { help: "required", showValidationWhenEmpty: true });
      expect(screen.getByText("required")).toBeInTheDocument();
    });

    /** A number box: its `value` prop is an object holding the number. */
    function NumberBox(props: { value: { value: number | string } }) {
      return <input aria-label="field" value={String(props.value.value)} readOnly />;
    }
    const helpShownFor = (child: ReactNode) => {
      show({ text: "Name" }, { help: "has value", children: child });
      const shown = screen.queryByText("has value") !== null;
      cleanup();
      return shown;
    };

    it("looks for the value in the input, in a wrapped number value, and in the input inside a text area's wrapper", () => {
      expect(helpShownFor(<input aria-label="field" value="ab" readOnly />)).toBe(true);
      expect(helpShownFor(<input aria-label="field" value="" readOnly />)).toBe(false);
      expect(helpShownFor(<NumberBox value={{ value: 7 }} />)).toBe(true);
      expect(helpShownFor(<NumberBox value={{ value: 0 }} />)).toBe(true);
      expect(helpShownFor(<NumberBox value={{ value: "" }} />)).toBe(false);
      expect(
        helpShownFor(
          <div>
            <textarea aria-label="field" value="text" readOnly />
          </div>
        )
      ).toBe(true);
      expect(
        helpShownFor(
          <div>
            <textarea aria-label="field" value="" readOnly />
          </div>
        )
      ).toBe(false);
    });

    it("sits under the input when the label is above it or absent, and after the label otherwise", () => {
      // jsdom cannot compute `calc(min())`, so the margin is read from the rule styled-components wrote for the help text
      const cssText = () => Array.from(document.querySelectorAll("style")).map((style) => style.textContent).join("\n");
      const helpMarginOf = (value: Record<string, unknown>) => {
        show(value, { help: "msg", showValidationWhenEmpty: true });
        const helpClass = Array.from(screen.getByText("msg").classList).find((name) => cssText().includes(`.${name}{`) && cssText().includes("margin-left"))!;
        const rule = cssText().match(new RegExp(`\\.${helpClass}\\{[^}]*\\}`))![0];
        cleanup();
        return rule.match(/margin-left:([^;}]*)/)![1];
      };

      expect(helpMarginOf({ text: "Name", position: "column" })).toBe("0");
      expect(helpMarginOf({ text: "", position: "row" })).toBe("0");
      expect(helpMarginOf({ text: "Name", hidden: true })).toBe("0");
      expect(helpMarginOf({ text: "Name", width: 20, widthUnit: "%" })).toBe("calc(min(20% , 70%) + 8px)");
      expect(helpMarginOf({ text: "Name", width: 90, widthUnit: "%" })).toBe("calc(min(90% , 70%) + 8px)");
    });
  });

  it("passes a mouse press on the whole field to the caller", async () => {
    const user = setupUser();
    const onMouseDown = jest.fn();
    show({ text: "Name" }, { onMouseDown });
    await user.pointer({ keys: "[MouseLeft>]", target: screen.getByText("Name") });
    expect(onMouseDown).toHaveBeenCalledTimes(1);
  });

  // COV-DEF-257: the view crashes without `style`, which its props type marks optional (plans/coverage-defects.md)
  describe("COV-DEF-257 view arguments without a style", () => {
    let crash: unknown;
    let consoleError: jest.SpyInstance;
    beforeEach(() => {
      consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
      const View = buildComp(LabelControl, { text: "Name" } as any).getView();
      crash = undefined;
      try {
        render(<>{View({ children: <input aria-label="field" /> } as any)}</>);
      } catch (error) {
        crash = error;
      }
    });
    afterEach(() => consoleError.mockRestore());

    it("precondition: with the arguments a parent gives, the same label is drawn", () => {
      cleanup();
      show({ text: "Name" });
      expect(screen.getByText("Name")).toBeInTheDocument();
    });

    it.failing("COV-DEF-257 draws a label when the view arguments carry no style", () => {
      expect(crash).toBeUndefined();
      expect(screen.getByText("Name")).toBeInTheDocument();
    });
  });
});

describe("LabelControl property view", () => {
  it("offers the text, tooltip, position, align and width, and edits the position", async () => {
    const user = setupUser();
    const host = renderControl(LabelControl, { text: "Name" }, (comp) => comp.getPropertyView());

    expect(screen.getAllByText(trans("labelProp.text")).length).toBeGreaterThan(0);
    expect(screen.getByText(trans("labelProp.tooltip"))).toBeInTheDocument();
    expect(screen.getByText(trans("labelProp.position"))).toBeInTheDocument();
    expect(screen.getByText(trans("labelProp.align"))).toBeInTheDocument();
    expect(screen.getByText(trans("labelProp.width"))).toBeInTheDocument();

    await user.click(screen.getByText(trans("labelProp.top")));
    expect(host.comp().children.position.getView()).toBe("column");
    // above the input the label is as wide as the input: the width setting goes away
    await waitFor(() => expect(screen.queryByText(trans("labelProp.width"))).toBeNull());
  });
});
