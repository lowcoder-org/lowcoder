import { render } from "@testing-library/react";
import { GridLines } from "./gridLines";
import { DEFAULT_POSITION_PARAMS } from "./calculateUtils";
import Handle from "./handler";

const LINE_COLOR = "rgb(1, 2, 3)";

describe("GridLines", () => {
  it("draws an absolutely positioned div at the given position", () => {
    const params = { ...DEFAULT_POSITION_PARAMS, containerWidth: 240, cols: 24, rowHeight: 8 };
    const { container } = render(
      <GridLines
        position={{ left: 5, top: 6, width: 240, height: 100 }}
        positionParams={params}
        lineColor={LINE_COLOR}
      />
    );
    const div = container.firstElementChild as HTMLElement;
    expect(div.style.transform).toBe("translate(5px,6px)");
    expect(div.style.width).toBe("240px");
    expect(div.style.height).toBe("100px");
    expect(div.style.position).toBe("absolute");
    // jsdom's CSS parser drops the multi-gradient backgroundImage, so the line colour cannot be read back here
  });
});

describe("resize Handle", () => {
  const CURSORS = {
    s: "row-resize",
    n: "row-resize",
    e: "col-resize",
    w: "col-resize",
    se: "se-resize",
    sw: "sw-resize",
    ne: "ne-resize",
    nw: "nw-resize",
  } as const;
  it.each(Object.entries(CURSORS))("renders a %s handle with the %s cursor, attached to the given ref", (axis, cursor) => {
    const ref = { current: null as HTMLDivElement | null };
    const { container } = render(Handle(axis as keyof typeof CURSORS, ref as any));
    const el = container.firstElementChild as HTMLElement;
    expect(el.className).toContain("react-resizable-handle");
    expect(ref.current).toBe(el);
    expect(getComputedStyle(el).cursor).toBe(cursor);
  });
});
