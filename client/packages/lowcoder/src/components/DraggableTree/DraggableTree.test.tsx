import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { DraggableTree } from "./DraggableTree";
import { DraggableTreeNode, DraggableTreeNodeItemRenderProps } from "./types";

// dnd-kit decides where a dragged item lands from element rectangles, and jsdom has no layout: every rectangle is empty.
// The stub below lays the rows out one under the other (ROW_PITCH apart, ROW_HEIGHT high, in document order) and puts the
// drop line of a row at the top of it, which is what the styles of DroppablePlaceholder do. It is a browser capability the
// tests supply, not part of the tree. A pointer drag also needs `PointerEvent` (with `isPrimary`), which jsdom lacks.

const ROW_PITCH = 40;
const ROW_HEIGHT = 30;
const PLACEHOLDER_HEIGHT = 18; // 60 % of the row height
const PLACEHOLDER_OFFSET = 4;
const ROW_WIDTH = 200;
const DRAG_ACTIVATION_PX = 8;
const NESTING_SEPARATION_PX = 12;

function* parents(element: Element) {
  for (let el = element.parentElement; el; el = el.parentElement) {
    yield el;
  }
}

function rect(top: number, height: number) {
  return { x: 0, y: top, top, left: 0, right: ROW_WIDTH, bottom: top + height, width: ROW_WIDTH, height, toJSON: () => ({}) } as DOMRect;
}

/** The rows of the tree (not those of the drag overlay), in document order. */
function rowsOf(container: HTMLElement) {
  // dnd-kit adds its own hidden "DndDescribedBy" and "DndLiveRegion" elements with ids
  return Array.from(container.querySelectorAll<HTMLElement>("div[id]")).filter(
    (row) => !row.id.startsWith("Dnd") && !row.closest("[style*='position: fixed']")
  );
}

/** The row that is being dragged: the drag overlay takes its place on screen when the drag starts. */
let draggedRow = 0;

function stubLayout(container: HTMLElement) {
  restoreProperty(Element.prototype, "getBoundingClientRect", Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect"));
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const rows = rowsOf(container);
    const rowIndex = rows.indexOf(this as HTMLElement);
    if (rowIndex >= 0) {
      return rect(rowIndex * ROW_PITCH, ROW_HEIGHT);
    }
    if ((this as HTMLElement).closest?.("[style*='position: fixed']")) {
      // the drag overlay (dnd-kit measures its first child): it starts where the dragged row is
      return rect(draggedRow * ROW_PITCH, ROW_HEIGHT);
    }
    if (this.querySelector(":scope > .position-line")) {
      // a drop line: before the next row that follows it, or after the last row that precedes it
      const next = rows.find((row) => this.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING);
      const previous = rows.filter((row) => this.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING);
      const sameItem = next && this.parentElement?.contains(next);
      // the trailing line of a sub list and the line of the next row would coincide on screen: the stub moves a trailing
      // line up by NESTING_SEPARATION_PX per nesting level so that each of them can be aimed at on its own
      const depth = sameItem ? 0 : Array.from(parents(this)).filter((el) => el.classList.contains("sub-menu-list")).length;
      const top = (sameItem ? rows.indexOf(next!) : previous.length) * ROW_PITCH - depth * NESTING_SEPARATION_PX;
      return rect(top - PLACEHOLDER_OFFSET, PLACEHOLDER_HEIGHT);
    }
    return rect(0, 0);
  };
}

function stubPointerEvent() {
  class FakePointerEvent extends MouseEvent {
    isPrimary: boolean;
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.isPrimary = init.isPrimary ?? true;
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? "mouse";
    }
  }
  restoreProperty(window, "PointerEvent", Object.getOwnPropertyDescriptor(window, "PointerEvent"));
  Object.defineProperty(window, "PointerEvent", { configurable: true, writable: true, value: FakePointerEvent });
}

// ---- the tree under test ---------------------------------------------------------------------------------------------

type Data = string;
type Spies = {
  addItem: jest.Mock;
  addSubItem: jest.Mock;
  deleteItem: jest.Mock;
  moveItem: jest.Mock;
};

type NodeSpec = {
  id?: string;
  data: Data;
  items?: NodeSpec[];
  canDropIn?: DraggableTreeNode["canDropIn"];
  canDropBefore?: DraggableTreeNode["canDropBefore"];
  canDropAfter?: DraggableTreeNode["canDropAfter"];
};

const registry = new Map<string, Spies>();

function build(spec: NodeSpec): DraggableTreeNode<Data> {
  const spies: Spies = { addItem: jest.fn(), addSubItem: jest.fn(), deleteItem: jest.fn(), moveItem: jest.fn() };
  registry.set(spec.data, spies);
  return {
    id: spec.id,
    data: spec.data,
    canDropIn: spec.canDropIn,
    canDropBefore: spec.canDropBefore,
    canDropAfter: spec.canDropAfter,
    items: (spec.items ?? []).map(build),
    ...spies,
  };
}

const ROOT = "root";
const calls = (data: string, spy: keyof Spies) => registry.get(data)![spy].mock.calls;

function renderContent(p: DraggableTreeNodeItemRenderProps<Data>) {
  return (
    <div data-testid={`content-${p.node.data}${p.isOverlay ? "-overlay" : ""}`}>
      <span>{p.node.data}</span>
      <output data-testid={`state-${p.node.data}${p.isOverlay ? "-overlay" : ""}`}>
        {JSON.stringify({ path: p.path, dragging: p.dragging, isOver: p.isOver, isFolded: !!p.isFolded, hasChildren: p.hasChildren })}
      </output>
      <button onClick={p.onDelete}>{`delete ${p.node.data}`}</button>
      <button onClick={p.onToggleFold}>{`fold ${p.node.data}`}</button>
    </div>
  );
}

function mount(specs: NodeSpec[], treeProps: Partial<Parameters<typeof DraggableTree<Data>>[0]> = {}) {
  registry.clear();
  const node = build({ data: ROOT, items: specs });
  const view = render(<DraggableTree<Data> node={node} renderItemContent={renderContent} {...treeProps} />);
  return { ...view, node };
}

const stateOf = (data: string, overlay = false) => JSON.parse(screen.getByTestId(`state-${data}${overlay ? "-overlay" : ""}`).textContent!);
const handleOf = (data: string) => screen.getByTestId(`content-${data}`).parentElement!.parentElement!.firstElementChild as HTMLElement;

/** Presses on the handle of `data` and moves the pointer by `dy`, in steps, without releasing it. */
function pressAndMove(data: string, dy: number) {
  const handle = handleOf(data);
  draggedRow = rowsOf(document.body).indexOf(handle);
  const start = { clientX: 10, clientY: 10 };
  fireEvent.pointerDown(handle, { ...start, button: 0, isPrimary: true });
  act(() => {
    document.dispatchEvent(new (window as any).PointerEvent("pointermove", { clientX: 10, clientY: 10 + DRAG_ACTIVATION_PX + 2, bubbles: true }));
  });
  act(() => {
    document.dispatchEvent(new (window as any).PointerEvent("pointermove", { clientX: 10, clientY: 10 + dy, bubbles: true }));
  });
}

function release(dy: number) {
  act(() => {
    document.dispatchEvent(new (window as any).PointerEvent("pointerup", { clientX: 10, clientY: 10 + dy, bubbles: true }));
  });
}

function drag(data: string, dy: number) {
  pressAndMove(data, dy);
  release(dy);
}

const FLAT = () => [{ data: "A" }, { data: "B" }, { data: "C" }];

describe("[DraggableTree] rendering", () => {
  it("renders the content of every item in order with its path", () => {
    mount([{ data: "A" }, { data: "B", items: [{ data: "B1" }, { data: "B2" }] }, { data: "C" }]);
    expect(Array.from(document.querySelectorAll("[data-testid^='content-']")).map((n) => n.textContent?.match(/^[A-Z0-9]+/)?.[0])).toEqual(["A", "B", "B1", "B2", "C"]);
    expect(stateOf("A")).toMatchObject({ path: [0], hasChildren: false, isFolded: false, dragging: false, isOver: false });
    expect(stateOf("B")).toMatchObject({ path: [1], hasChildren: true });
    expect(stateOf("B2")).toMatchObject({ path: [1, 1], hasChildren: false });
  });

  it("renders nothing for a tree without items", () => {
    const { container } = mount([]);
    expect(container.querySelectorAll("[data-testid^='content-']")).toHaveLength(0);
  });

  it("renders an item without content as an empty row", () => {
    const node = build({ data: ROOT, items: [{ data: "A" }] });
    const { container } = render(<DraggableTree<Data> node={node} renderItemContent={() => undefined} />);
    expect(rowsOf(container)).toHaveLength(1);
  });

  it("folds and unfolds the children of an item and keeps the fold state per item", async () => {
    const user = setupUser();
    mount([{ data: "A", items: [{ data: "A1" }] }, { data: "B", items: [{ data: "B1" }] }]);
    await user.click(screen.getByText("fold A"));
    expect(screen.queryByTestId("content-A1")).not.toBeInTheDocument();
    expect(stateOf("A").isFolded).toBe(true);
    expect(screen.getByTestId("content-B1")).toBeInTheDocument();

    await user.click(screen.getByText("fold A"));
    expect(screen.getByTestId("content-A1")).toBeInTheDocument();
    expect(stateOf("A").isFolded).toBe(false);
  });

  it("keys the fold state by the id of the node when it has one", async () => {
    const user = setupUser();
    mount([{ id: "first", data: "A", items: [{ data: "A1" }] }]);
    await user.click(screen.getByText("fold A"));
    expect(screen.queryByTestId("content-A1")).not.toBeInTheDocument();
    expect(document.getElementById("first")).toBeInTheDocument();
  });

  it("shows every child when unfoldAll is set, folded or not", async () => {
    const user = setupUser();
    mount([{ data: "A", items: [{ data: "A1" }] }], { unfoldAll: true });
    await user.click(screen.getByText("fold A"));
    expect(screen.getByTestId("content-A1")).toBeInTheDocument();
    expect(stateOf("A").isFolded).toBe(false);
  });

  it("reports a delete with the list the item is in and its index", async () => {
    const user = setupUser();
    mount([{ data: "A" }, { data: "B", items: [{ data: "B1" }, { data: "B2" }] }]);
    await user.click(screen.getByText("delete A"));
    expect(calls(ROOT, "deleteItem")).toEqual([[0]]);

    await user.click(screen.getByText("delete B2"));
    expect(calls("B", "deleteItem")).toEqual([[1]]);
    expect(calls(ROOT, "deleteItem")).toEqual([[0]]);
  });

  it("reports a delete of an item two levels down to its own parent", async () => {
    const user = setupUser();
    mount([{ data: "A", items: [{ data: "A1", items: [{ data: "A1a" }, { data: "A1b" }] }] }]);
    await user.click(screen.getByText("delete A1b"));
    expect(calls("A1", "deleteItem")).toEqual([[1]]);
  });
});

describe("[DraggableTree] dragging", () => {
  let container: HTMLElement;

  // dnd-kit removes its document listeners a moment after a gesture ends: fake timers let the teardown run that removal
  // at once, so that a gesture that a test leaves pressed cannot influence the next test
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    release(0);
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  async function setup(specs: NodeSpec[], treeProps: Partial<Parameters<typeof DraggableTree<Data>>[0]> = {}) {
    stubPointerEvent();
    const view = mount(specs, treeProps);
    container = view.container;
    stubLayout(container);
    return view;
  }

  it("does not start a drag for a movement shorter than the activation distance", async () => {
    await setup(FLAT());
    fireEvent.pointerDown(handleOf("A"), { clientX: 10, clientY: 10, button: 0 });
    act(() => {
      document.dispatchEvent(new (window as any).PointerEvent("pointermove", { clientX: 10, clientY: 10 + DRAG_ACTIVATION_PX - 2, bubbles: true }));
    });
    expect(screen.queryByTestId("content-A-overlay")).not.toBeInTheDocument();
    expect(stateOf("A").dragging).toBe(false);
  });

  it("shows the dragged item twice while dragging, as dragging and as overlay", async () => {
    await setup([{ data: "A", items: [{ data: "A1" }] }, { data: "B" }]);
    pressAndMove("A", 20);
    expect(stateOf("A").dragging).toBe(true);
    // the children of the dragged item are shown twice: in the tree (dragging) and in the overlay (not)
    expect(screen.getAllByTestId("state-A1").map((n) => JSON.parse(n.textContent!).dragging).sort()).toEqual([false, true]);
    expect(stateOf("B").dragging).toBe(false);
    expect(stateOf("A", true)).toMatchObject({ path: [], dragging: false, hasChildren: true });
    release(20);
    await waitFor(() => expect(screen.queryByTestId("content-A-overlay")).not.toBeInTheDocument());
    expect(stateOf("A").dragging).toBe(false);
  });

  it("folds the children in the overlay when showSubInDragOverlay is false", async () => {
    await setup([{ data: "A", items: [{ data: "A1" }] }, { data: "B" }], { showSubInDragOverlay: false });
    pressAndMove("A", 20);
    expect(screen.getByTestId("content-A-overlay")).toBeInTheDocument();
    // A1 is shown by the tree only, the overlay holds A without its children
    expect(screen.getAllByTestId("state-A1")).toHaveLength(1);
    expect(stateOf("A", true).isFolded).toBe(true);
  });

  it("shows the children of the dragged item in the overlay by default", async () => {
    await setup([{ data: "A", items: [{ data: "A1" }] }, { data: "B" }]);
    pressAndMove("A", 20);
    expect(screen.getAllByTestId("state-A1")).toHaveLength(2);
    expect(stateOf("A", true).isFolded).toBe(false);
  });

  it("starts no drag when the tree is disabled", async () => {
    await setup(FLAT(), { disable: true });
    pressAndMove("A", 20);
    expect(screen.queryByTestId("content-A-overlay")).not.toBeInTheDocument();
  });

  // Geometry of the tests below: rows are 30 high and 40 apart in document order; a drop line before a row covers
  // [row - 4, row + 14]; the trailing line of a list is the line after its last row. A dragged row covers 30, and the
  // target with the largest share of overlap wins (dnd-kit's rectIntersection), so each test aims between two rows.

  it("moves an item down within its list to the position of the drop line it is released on", async () => {
    await setup(FLAT());
    // row A [0,30] moved by 60 covers [60,90], most of the drop line before C [76,94]
    drag("A", 60);
    expect(calls(ROOT, "moveItem")).toEqual([[0, 1]]);
    expect(calls(ROOT, "deleteItem")).toEqual([]);
    expect(calls(ROOT, "addItem")).toEqual([]);
  });

  it("moves an item up within its list", async () => {
    await setup(FLAT());
    // row C [80,110] moved by -60 covers [20,50], most of the drop line before B [36,54]
    drag("C", -60);
    expect(calls(ROOT, "moveItem")).toEqual([[2, 1]]);
  });

  it("moves an item to the end of its list through the trailing drop line", async () => {
    await setup(FLAT());
    // row A moved by 105 covers [105,135], the trailing line under C is [116,134]
    drag("A", 105);
    expect(calls(ROOT, "moveItem")).toEqual([[0, 2]]);
  });

  it("gives the position line settings of the tree to the indent function: the item and the drop line", async () => {
    const positionLineIndent = jest.fn(() => 20);
    await setup([{ data: "A" }, { data: "B" }], { positionLineIndent, itemHeight: 24, positionLineHeight: 2, showPositionLineDot: true, positionLineDotDiameter: 6 });
    expect(positionLineIndent).toHaveBeenCalledWith([0], true);
    expect(positionLineIndent).toHaveBeenCalledWith([1], true);
    pressAndMove("A", 20);
    // the drop lines are created while an item is dragged and ask for their own indent: a line is never a drop into
    expect(positionLineIndent).toHaveBeenCalledWith([0], false);
    expect(positionLineIndent).toHaveBeenCalledWith([2], false);
    release(20);
  });

  it("does nothing when an item is released where it was picked up", async () => {
    await setup(FLAT());
    drag("B", 0);
    expect(calls(ROOT, "moveItem")).toEqual([]);
    expect(calls(ROOT, "addItem")).toEqual([]);
    expect(calls(ROOT, "deleteItem")).toEqual([]);
  });

  it("drops an item on another one to make it a child of it", async () => {
    await setup([{ data: "A" }, { data: "B", items: [{ data: "B1" }] }, { data: "C" }]);
    // row A moved by 38 covers [38,68], nearly all of row B [40,70]
    drag("A", 38);
    expect(calls(ROOT, "deleteItem")).toEqual([[0]]);
    expect(calls("B", "addSubItem")).toEqual([["A"]]);
    // B reports one child (the spy added nothing), so the new child is moved from there to the first position
    expect(calls("B", "moveItem")).toEqual([[1, 0]]);
  });

  it("moves an item of a sub list out to the list of its parent through the drop line before the parent", async () => {
    await setup([{ data: "A" }, { data: "B", items: [{ data: "B1" }, { data: "B2" }] }]);
    // rows: A 0, B 40, B1 80, B2 120; row B1 moved by -60 covers [20,50], most of the drop line before B [36,54]
    drag("B1", -60);
    expect(calls("B", "deleteItem")).toEqual([[0]]);
    expect(calls(ROOT, "addItem")).toEqual([["B1"]]);
    // the root holds A and B: the new item is the third one and goes to index 1
    expect(calls(ROOT, "moveItem")).toEqual([[2, 1]]);
  });

  it("moves an item between two children of another item", async () => {
    await setup([{ data: "A" }, { data: "B", items: [{ data: "B1" }, { data: "B2" }] }]);
    // rows: A 0, B 40, B1 80, B2 120; row A moved by 100 covers [100,130], most of the drop line before B2 [116,134]
    drag("A", 100);
    expect(calls(ROOT, "deleteItem")).toEqual([[0]]);
    expect(calls("B", "addItem")).toEqual([["A"]]);
    // B holds two children: the new one is the third and goes to index 1
    expect(calls("B", "moveItem")).toEqual([[2, 1]]);
  });

  it("appends to the end of a sub list through its trailing drop line without moving afterwards", async () => {
    await setup([{ data: "A" }, { data: "B", items: [{ data: "B1" }] }]);
    // rows: A 0, B 40, B1 80; the trailing line of B's list is [104,122] (moved up by the nesting separation);
    // row A moved by 95 covers [95,125]
    drag("A", 95);
    expect(calls("B", "addItem")).toEqual([["A"]]);
    expect(calls("B", "moveItem")).toEqual([]);
    expect(calls(ROOT, "deleteItem")).toEqual([[0]]);
  });

  it("appends to the root list from a sub list through the trailing drop line of the root", async () => {
    await setup([{ data: "A", items: [{ data: "A1" }] }, { data: "B" }]);
    // rows: A 0, A1 40, B 80; the trailing root line is [116,134]; row A1 moved by 65 covers [105,135]
    drag("A1", 65);
    expect(calls("A", "deleteItem")).toEqual([[0]]);
    expect(calls(ROOT, "addItem")).toEqual([["A1"]]);
    expect(calls(ROOT, "moveItem")).toEqual([]);
  });

  it("does not take an item as a child when the item it is dropped on does not accept children", async () => {
    await setup([{ data: "A" }, { data: "B", canDropIn: () => false }, { data: "C" }]);
    drag("A", 38);
    expect(calls("B", "addSubItem")).toEqual([]);
    expect(calls(ROOT, "deleteItem")).toEqual([]);
    // row B is no target, the drop line before it is: A is moved to the position before B, which is where it was
    expect(calls(ROOT, "moveItem")).toEqual([[0, 0]]);
  });

  it("asks a canDropIn function with the data of the dragged item", async () => {
    const canDropIn = jest.fn((source: Data) => source !== "A");
    await setup([{ data: "A" }, { data: "B", canDropIn }]);
    drag("A", 38);
    expect(canDropIn).toHaveBeenCalledWith("A");
    expect(calls("B", "addSubItem")).toEqual([]);
  });

  it("accepts a drop into an item whose canDropIn function allows it", async () => {
    await setup([{ data: "A" }, { data: "B", canDropIn: (source: Data) => source === "A" }]);
    drag("A", 38);
    expect(calls("B", "addSubItem")).toEqual([["A"]]);
  });

  it("offers no drop line before an item whose canDropBefore function refuses", async () => {
    await setup([{ data: "A" }, { data: "B", canDropBefore: () => false }, { data: "C" }]);
    pressAndMove("A", 20);
    // lines: before A, before C and the trailing one; none before B
    expect(container.querySelectorAll(".position-line")).toHaveLength(3);
    release(20);
  });

  it("offers every drop line by default", async () => {
    await setup(FLAT());
    pressAndMove("A", 20);
    expect(container.querySelectorAll(".position-line")).toHaveLength(4);
    release(20);
  });

  it("offers no trailing drop line when the last item refuses items after it", async () => {
    await setup([{ data: "A" }, { data: "B", canDropAfter: () => false }]);
    pressAndMove("A", 20);
    expect(container.querySelectorAll(".position-line")).toHaveLength(2);
    release(20);
  });

  it("offers no drop lines before the drag has started", async () => {
    await setup(FLAT());
    expect(container.querySelectorAll(".position-line")).toHaveLength(0);
  });

  describe("literal false flags", () => {
    const specs = () => [{ data: "A" }, { data: "B", canDropIn: false, canDropBefore: false }, { data: "C" }];
    /** The drop line that is rendered right before the row of an item, if there is one. */
    const lineBefore = (data: string) => screen.getByTestId(`content-${data}`).closest(".ant-flex")!.previousElementSibling?.querySelector(".position-line") ?? null;

    describe("canDropBefore false", () => {
      beforeEach(async () => {
        await setup(specs());
        pressAndMove("A", 20);
      });

      it("has started the drag and offers the drop lines before the items that allow them", () => {
        expect(stateOf("A").dragging).toBe(true);
        expect(lineBefore("A")).not.toBeNull();
        expect(lineBefore("C")).not.toBeNull();
      });

      // COV-DEF-205: checkDroppableFlag treats a literal false as allowed (plans/coverage-defects.md)
      it.failing("COV-DEF-205 offers no drop line before an item with canDropBefore false", () => {
        expect(lineBefore("B")).toBeNull();
      });
    });

    describe("canDropIn false", () => {
      beforeEach(async () => {
        await setup(specs());
        pressAndMove("A", 38);
        expect(stateOf("A").dragging).toBe(true);
        release(38);
      });

      // COV-DEF-205: checkDroppableFlag treats a literal false as allowed (plans/coverage-defects.md)
      it.failing("COV-DEF-205 does not drop into an item with canDropIn false", () => {
        expect(calls("B", "addSubItem")).toEqual([]);
      });
    });

    it("drops into an item for the same gesture when the item takes items in (the gesture of the case above)", async () => {
      await setup([{ data: "A" }, { data: "B" }, { data: "C" }]);
      pressAndMove("A", 38);
      expect(stateOf("B").isOver).toBe(true);
      release(38);
      expect(calls("B", "addSubItem")).toEqual([["A"]]);
    });
  });

  it("does not let an item with children be dropped into another item", async () => {
    await setup([{ data: "A", items: [{ data: "A1" }] }, { data: "B" }]);
    // the rows after the dragged one only take it before or after them
    drag("A", 80);
    expect(calls("B", "addSubItem")).toEqual([]);
  });

  it("does not offer drop lines inside the item that is being dragged", async () => {
    await setup([{ data: "A", items: [{ data: "A1" }, { data: "A2" }] }, { data: "B" }]);
    pressAndMove("A", 20);
    // the lines of the dragged item and of its children are disabled, but they are still rendered: nothing is over them
    screen.getAllByTestId("state-A1").forEach((n) => expect(JSON.parse(n.textContent!).isOver).toBe(false));
    release(20);
    expect(calls("A", "moveItem")).toEqual([]);
  });

  it("marks the item the dragged one is over", async () => {
    await setup([{ data: "A" }, { data: "B" }, { data: "C" }]);
    pressAndMove("A", 38);
    expect(stateOf("B").isOver).toBe(true);
    expect(stateOf("C").isOver).toBe(false);
    release(38);
  });
});
