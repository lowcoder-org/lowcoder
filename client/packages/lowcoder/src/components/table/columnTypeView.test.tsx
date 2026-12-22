import { act, fireEvent, render, screen } from "@testing-library/react";
import { restoreProperty } from "test/teardown.test.helpers";
import ColumnTypeView from "./columnTypeView";

const HOVER_DELAY_MS = 300;
const CONTENT_TEXT = "a long cell text";
const PARENT_Z_INDEX = "999";

type Box = { x: number; y: number; width: number; height: number };
const rectOf = ({ x, y, width, height }: Box) =>
  ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) }) as DOMRect;

function setSize(element: Element, sizes: Partial<Record<"clientWidth" | "scrollWidth" | "clientHeight" | "scrollHeight" | "offsetWidth" | "offsetHeight", number>>) {
  Object.entries(sizes).forEach(([name, value]) => Object.defineProperty(element, name, { configurable: true, value }));
}

/** The css the styled element generated for itself; the class names of the element select the rules. */
function rulesOf(element: Element) {
  const css = Array.from(document.querySelectorAll("style")).map((tag) => tag.textContent ?? "").join("\n");
  return element.className
    .toString()
    .split(" ")
    .filter(Boolean)
    .flatMap((name) => css.match(new RegExp(`\\.${name}[^{]*\\{[^}]*\\}`, "g")) ?? [])
    .join("")
    .replace(/\s+/g, "");
}

type Setup = { inTable?: boolean; overflow?: "wrapper" | "first-child" | "second-child" | "none"; textOverflow?: boolean };

function mount({ inTable = true, overflow = "wrapper", textOverflow }: Setup = {}) {
  const Content = (
    <>
      <span data-testid="first">{CONTENT_TEXT}</span>
      <span data-testid="second">second</span>
    </>
  );
  const view = render(
    inTable ? (
      <div className="ant-table-content" data-testid="table">
        <div data-testid="cell">
          <ColumnTypeView textOverflow={textOverflow}>{Content}</ColumnTypeView>
        </div>
      </div>
    ) : (
      <div data-testid="cell">
        <ColumnTypeView textOverflow={textOverflow}>{Content}</ColumnTypeView>
      </div>
    )
  );
  const cell = screen.getByTestId("cell");
  const wrapper = cell.firstElementChild as HTMLElement;
  if (overflow === "wrapper") setSize(wrapper, { clientWidth: 50, scrollWidth: 200 });
  if (overflow === "first-child") setSize(screen.getByTestId("first"), { clientWidth: 50, scrollWidth: 200 });
  if (overflow === "second-child") setSize(screen.getByTestId("second"), { clientWidth: 50, scrollWidth: 200 });
  return {
    ...view,
    cell,
    wrapper,
    table: inTable ? screen.getByTestId("table") : null,
    hoverView: () => (wrapper.nextElementSibling as HTMLElement | null),
  };
}

function enter(element: Element) {
  fireEvent.mouseEnter(element);
  act(() => {
    jest.advanceTimersByTime(HOVER_DELAY_MS);
  });
}

/** Lays out the table and the hover view as the browser would, for the position calculation. */
function stubBoxes(setup: ReturnType<typeof mount>, table: Box, hover: Box) {
  restoreProperty(Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect"));
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this === setup.table) return rectOf(table);
    if (this === setup.hoverView()) return rectOf(hover);
    return rectOf({ x: 0, y: 0, width: 0, height: 0 });
  };
  setSize(setup.table!, { offsetWidth: table.width, offsetHeight: table.height });
}

describe("[ColumnTypeView]", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("renders its children and no hover view before the pointer comes", () => {
    const view = mount();
    expect(screen.getByTestId("first")).toHaveTextContent(CONTENT_TEXT);
    expect(view.hoverView()).toBeNull();
  });

  it("does not show the hover view before the delay has passed", () => {
    const view = mount();
    fireEvent.mouseEnter(view.wrapper);
    act(() => {
      jest.advanceTimersByTime(HOVER_DELAY_MS - 1);
    });
    expect(view.hoverView()).toBeNull();
  });

  it("shows a second copy of the content in a hover view when the cell content overflows", () => {
    const view = mount();
    enter(view.wrapper);
    expect(view.hoverView()).not.toBeNull();
    expect(screen.getAllByText(CONTENT_TEXT)).toHaveLength(2);
  });

  it("shows no hover view when the content fits", () => {
    const view = mount({ overflow: "none" });
    enter(view.wrapper);
    expect(view.hoverView()).toBeNull();
    expect(screen.getAllByText(CONTENT_TEXT)).toHaveLength(1);
  });

  it("detects the overflow of the first child", () => {
    const view = mount({ overflow: "first-child" });
    enter(view.wrapper);
    expect(view.hoverView()).not.toBeNull();
  });

  it("detects the overflow of the height too", () => {
    const view = mount({ overflow: "none" });
    setSize(view.wrapper, { clientHeight: 10, scrollHeight: 90 });
    enter(view.wrapper);
    expect(view.hoverView()).not.toBeNull();
  });

  describe("an overflow in a later child", () => {
    let view: ReturnType<typeof mount>;
    beforeEach(() => {
      view = mount({ overflow: "second-child" });
      enter(view.wrapper);
    });

    // COV-DEF-206: childIsOverflow only looks at the first child (plans/coverage-defects.md)
    it.failing("COV-DEF-206 is detected as well", () => {
      expect(view.hoverView()).not.toBeNull();
    });
  });

  it("never shows a hover view when textOverflow is set", () => {
    const view = mount({ textOverflow: true });
    enter(view.wrapper);
    expect(view.hoverView()).toBeNull();
  });

  it("clips the cell content when textOverflow is false", () => {
    const clipped = mount({ textOverflow: false, overflow: "none" });
    expect(rulesOf(clipped.wrapper)).toContain("text-overflow:ellipsis");
    clipped.unmount();
    const plain = mount({ overflow: "none" });
    expect(rulesOf(plain.wrapper)).not.toContain("text-overflow:ellipsis");
  });

  it("hides the hover view when the pointer leaves the cell", () => {
    const view = mount();
    enter(view.wrapper);
    expect(view.hoverView()).not.toBeNull();
    fireEvent.mouseLeave(view.wrapper);
    expect(view.hoverView()).toBeNull();
  });

  it("does not show the hover view when the pointer left before the delay passed", () => {
    const view = mount();
    fireEvent.mouseEnter(view.wrapper);
    act(() => {
      jest.advanceTimersByTime(HOVER_DELAY_MS - 100);
    });
    fireEvent.mouseLeave(view.wrapper);
    act(() => {
      jest.advanceTimersByTime(HOVER_DELAY_MS);
    });
    expect(view.hoverView()).toBeNull();
  });

  it("restarts the delay when the pointer enters again", () => {
    const view = mount();
    fireEvent.mouseEnter(view.wrapper);
    act(() => {
      jest.advanceTimersByTime(HOVER_DELAY_MS - 100);
    });
    fireEvent.mouseEnter(view.wrapper);
    act(() => {
      jest.advanceTimersByTime(HOVER_DELAY_MS - 100);
    });
    expect(view.hoverView()).toBeNull();
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(view.hoverView()).not.toBeNull();
  });

  it("keeps the hover view while the pointer is on it and hides it when the pointer leaves it", () => {
    const view = mount();
    enter(view.wrapper);
    const hover = view.hoverView() as HTMLElement;
    fireEvent.mouseLeave(view.wrapper);
    expect(view.hoverView()).toBeNull();

    enter(view.wrapper);
    const again = view.hoverView() as HTMLElement;
    fireEvent.mouseEnter(again);
    expect(view.hoverView()).not.toBeNull();
    fireEvent.mouseLeave(again);
    expect(view.hoverView()).toBeNull();
    expect(hover).not.toBe(again);
  });

  it("raises the cell above its neighbours while the hover view is shown and puts it back afterwards", () => {
    const view = mount();
    enter(view.wrapper);
    expect(view.cell.style.zIndex).toBe(PARENT_Z_INDEX);
    fireEvent.mouseLeave(view.wrapper);
    expect(view.cell.style.zIndex).toBe("");
  });

  it("puts the cell back when the cell is removed while the hover view is shown", () => {
    const view = mount();
    enter(view.wrapper);
    expect(view.cell.style.zIndex).toBe(PARENT_Z_INDEX);
    view.unmount();
    expect(view.cell.style.zIndex).toBe("");
  });

  it("does not show the hover view after the cell was removed during the delay", () => {
    const view = mount();
    fireEvent.mouseEnter(view.wrapper);
    view.unmount();
    expect(() =>
      act(() => {
        jest.advanceTimersByTime(HOVER_DELAY_MS);
      })
    ).not.toThrow();
    expect(screen.queryByText(CONTENT_TEXT)).not.toBeInTheDocument();
  });

  describe("position of the hover view in the table", () => {
    // table box: x 100..500, y 50..250
    const TABLE: Box = { x: 100, y: 50, width: 400, height: 200 };

    it("stays hidden until its position is known, when the cell is not in a table", () => {
      const view = mount({ inTable: false });
      enter(view.wrapper);
      expect(rulesOf(view.hoverView()!)).toContain("visibility:hidden");
    });

    it("becomes visible once the position is calculated in a table", () => {
      const view = mount();
      stubBoxes(view, TABLE, { x: 150, y: 60, width: 120, height: 40 });
      enter(view.wrapper);
      const rules = rulesOf(view.hoverView()!);
      expect(rules).toContain("visibility:visible");
      expect(rules).toContain("width:120px");
      expect(rules).toContain("height:40px");
    });

    it("keeps the hover view where it is when it fits inside the table", () => {
      const view = mount();
      stubBoxes(view, TABLE, { x: 150, y: 60, width: 120, height: 40 });
      enter(view.wrapper);
      const rules = rulesOf(view.hoverView()!);
      expect(rules).toContain("left:0px");
      expect(rules).toContain("top:0px");
    });

    it("shifts the hover view right when it sticks out on the left of the table", () => {
      const view = mount();
      stubBoxes(view, TABLE, { x: 80, y: 60, width: 120, height: 40 });
      enter(view.wrapper);
      expect(rulesOf(view.hoverView()!)).toContain("left:20px");
    });

    it("shifts the hover view left when it sticks out on the right of the table", () => {
      const view = mount();
      stubBoxes(view, TABLE, { x: 450, y: 60, width: 100, height: 40 });
      enter(view.wrapper);
      // table right edge 500, hover right edge 550
      expect(rulesOf(view.hoverView()!)).toContain("left:-50px");
    });

    it("shifts the hover view up when it sticks out at the bottom of the table", () => {
      const view = mount();
      stubBoxes(view, TABLE, { x: 150, y: 220, width: 120, height: 100 });
      enter(view.wrapper);
      // table bottom edge 250, hover bottom edge 320
      expect(rulesOf(view.hoverView()!)).toContain("top:-70px");
    });

    it("is never wider or higher than the table", () => {
      const view = mount();
      stubBoxes(view, TABLE, { x: 100, y: 50, width: 900, height: 700 });
      enter(view.wrapper);
      const rules = rulesOf(view.hoverView()!);
      expect(rules).toContain("width:400px");
      expect(rules).toContain("height:200px");
    });

    it("forgets the position when the pointer leaves and calculates it again on the next visit", () => {
      const view = mount();
      stubBoxes(view, TABLE, { x: 80, y: 60, width: 120, height: 40 });
      enter(view.wrapper);
      expect(rulesOf(view.hoverView()!)).toContain("left:20px");
      fireEvent.mouseLeave(view.wrapper);
      enter(view.wrapper);
      expect(rulesOf(view.hoverView()!)).toContain("left:20px");
    });
  });
});
