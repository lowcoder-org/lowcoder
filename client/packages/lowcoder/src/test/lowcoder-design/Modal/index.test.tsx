import { render, screen } from "@testing-library/react";
import { Modal } from "lowcoder-design/src/components/Modal";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

const OBSERVED_WIDTH_PX = 500;
const DRAG_START = { clientX: 10, clientY: 10 };
const DRAG_DX = 50;

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes(OBSERVED_WIDTH_PX);
});

function modalBox() {
  return document.querySelector(".ant-modal") as HTMLElement;
}

function modalBody() {
  return document.querySelector(".ant-modal-body") as HTMLElement;
}

function handles() {
  return Array.from(document.querySelectorAll(".react-resizable-handle")) as HTMLElement[];
}

async function dragBy(user: ReturnType<typeof setupUser>, handle: HTMLElement, dx: number, dy = 0) {
  await user.pointer([
    { keys: "[MouseLeft>]", target: handle, coords: DRAG_START },
    { coords: { clientX: DRAG_START.clientX + dx, clientY: DRAG_START.clientY + dy } },
    { keys: "[/MouseLeft]" },
  ]);
}

describe("[Modal] content and sizing", () => {
  it("shows title and content when open and nothing when closed", () => {
    const { rerender } = render(
      <Modal open={false} title="Resizable" width={400}>
        modal content
      </Modal>
    );
    expect(screen.queryByText("modal content")).not.toBeInTheDocument();
    rerender(
      <Modal open title="Resizable" width={400}>
        modal content
      </Modal>
    );
    expect(screen.getByText("Resizable")).toBeInTheDocument();
    expect(screen.getByText("modal content")).toBeInTheDocument();
  });

  it("applies the given width and body height, merged with the body style", () => {
    render(
      <Modal open width={420} height={300} styles={{ body: { padding: "7px" } }}>
        content
      </Modal>
    );
    expect(modalBox()).toHaveStyle({ width: "420px" });
    expect(modalBody()).toHaveStyle({ height: "300px", padding: "7px" });
  });

  it("offers the south-east corner handle by default and none for an empty list", () => {
    const { rerender } = render(
      <Modal open width={400}>
        content
      </Modal>
    );
    expect(handles()).toHaveLength(1);
    expect(handles()[0]).toHaveStyle({ cursor: "se-resize" });
    rerender(
      <Modal open width={400} resizeHandles={[]}>
        content
      </Modal>
    );
    expect(handles()).toHaveLength(0);
  });

  it("renders one handle per requested side or corner", () => {
    render(
      <Modal open width={400} resizeHandles={["n", "e", "s", "w", "ne", "nw", "se", "sw"]}>
        content
      </Modal>
    );
    expect(handles()).toHaveLength(8);
  });
});

describe("[Modal] resizing", () => {
  it("grows by the drag distance, reports start, move and stop with the size, and shows the new width", async () => {
    const user = setupUser();
    const onResizeStart = jest.fn();
    const onResize = jest.fn();
    const onResizeStop = jest.fn();
    render(
      <Modal
        open
        width={400}
        resizeHandles={["e"]}
        onResizeStart={onResizeStart}
        onResize={onResize}
        onResizeStop={onResizeStop}
      >
        content
      </Modal>
    );
    await dragBy(user, handles()[0], DRAG_DX);
    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(onResizeStart.mock.calls[0][2].width).toBe(OBSERVED_WIDTH_PX);
    expect(onResizeStart.mock.calls[0][3]).toBe("e");
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize.mock.calls[0][2].width).toBe(OBSERVED_WIDTH_PX + DRAG_DX);
    expect(onResizeStop).toHaveBeenCalledTimes(1);
    expect(onResizeStop.mock.calls[0][2].width).toBe(OBSERVED_WIDTH_PX + DRAG_DX);
    expect(modalBox()).toHaveStyle({ width: `${OBSERVED_WIDTH_PX + DRAG_DX}px` });
  });

  it("shrinks when the west handle is dragged to the right", async () => {
    const user = setupUser();
    const onResize = jest.fn();
    render(
      <Modal open width={400} resizeHandles={["w"]} onResize={onResize}>
        content
      </Modal>
    );
    await dragBy(user, handles()[0], DRAG_DX);
    expect(onResize.mock.calls[0][2].width).toBe(OBSERVED_WIDTH_PX - DRAG_DX);
    expect(onResize.mock.calls[0][3]).toBe("w");
  });

  it("works without any resize callbacks", async () => {
    const user = setupUser();
    render(
      <Modal open width={400} resizeHandles={["e"]}>
        content
      </Modal>
    );
    await dragBy(user, handles()[0], DRAG_DX);
    expect(modalBox()).toHaveStyle({ width: `${OBSERVED_WIDTH_PX + DRAG_DX}px` });
  });

  it("goes back to the width of the prop when the prop changes after a drag", async () => {
    const user = setupUser();
    const { rerender } = render(
      <Modal open width={400} resizeHandles={["e"]}>
        content
      </Modal>
    );
    await dragBy(user, handles()[0], DRAG_DX);
    expect(modalBox()).toHaveStyle({ width: `${OBSERVED_WIDTH_PX + DRAG_DX}px` });
    rerender(
      <Modal open width={640} resizeHandles={["e"]}>
        content
      </Modal>
    );
    expect(modalBox()).toHaveStyle({ width: "640px" });
  });
});

describe("[Modal] resize handles", () => {
  it.each([
    ["n", "row-resize"],
    ["s", "row-resize"],
    ["e", "col-resize"],
    ["w", "col-resize"],
    ["ne", "ne-resize"],
    ["nw", "nw-resize"],
    ["se", "se-resize"],
    ["sw", "sw-resize"],
  ] as const)("the %s handle shows the %s cursor", (axis, cursor) => {
    render(
      <Modal open width={400} resizeHandles={[axis]}>
        content
      </Modal>
    );
    expect(handles()).toHaveLength(1);
    expect(handles()[0]).toHaveStyle({ cursor });
  });
});
