import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Route } from "react-router-dom";
import { stubElementSizes } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import ResizeableTitle from "./ResizeableTitle";

const EDITOR_ROUTE = "/apps/app1/edit";
const VIEW_ROUTE = "/apps/app1/view";

function stubBoundingWidth(width: number) {
  const spy = jest.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width } as DOMRect);
  registerRestorer(() => spy.mockRestore());
  return spy;
}

function renderTitle(props: Record<string, unknown> = {}, route = EDITOR_ROUTE) {
  const onResize = jest.fn();
  const onResizeStop = jest.fn();
  const view = render(
    <MemoryRouter initialEntries={[route]}>
      <Route path="/apps/:applicationId/:viewMode">
        <table>
          <thead>
            <tr>
              <ResizeableTitle title="Name" width={120} onResize={onResize} onResizeStop={onResizeStop} viewModeResizable={false} {...props} />
            </tr>
          </thead>
        </table>
      </Route>
    </MemoryRouter>
  );
  const th = view.container.querySelector("th") as HTMLElement;
  return { view, th, onResize, onResizeStop, handle: () => th.querySelector("span") as HTMLElement | null };
}

describe("a header cell of a data column", () => {
  test("has a resize handle in the editor", () => {
    expect(renderTitle().handle()).not.toBeNull();
  });

  test("has no handle in a published app while viewModeResizable is off, in the editor route it keeps it", () => {
    expect(renderTitle({}, VIEW_ROUTE).handle()).toBeNull();
    expect(renderTitle({ viewModeResizable: true }, EDITOR_ROUTE).handle()).not.toBeNull();
  });

  // COV-DEF-281: `viewModeResizable` is taken out of the props and then read from the rest, so it is always undefined
  // (plans/coverage-defects.md)
  describe("in a published app with viewModeResizable on", () => {
    let published: ReturnType<typeof renderTitle>;
    beforeEach(() => {
      published = renderTitle({ viewModeResizable: true }, VIEW_ROUTE);
    });

    test("is drawn as a header cell (precondition: the cell is there, whatever it does about the handle)", () => {
      expect(published.view.container.querySelectorAll("th")).toHaveLength(1);
      expect(published.th.tagName).toBe("TH");
    });

    it.failing("COV-DEF-281 has a handle", () => {
      expect(published.handle()).not.toBeNull();
    });
  });

  test("never shows its title attribute, which would be a tooltip over the column", () => {
    expect(renderTitle().th.getAttribute("title")).toBe("");
  });

  test("the drag reports the new width while it moves and the final one when it ends", () => {
    const t = renderTitle();
    const handle = t.handle() as HTMLElement;
    fireEvent.mouseDown(handle, { clientX: 100 });
    fireEvent.mouseMove(document, { clientX: 135 });
    expect(t.onResize).toHaveBeenCalledWith(155);
    expect(t.onResizeStop).not.toHaveBeenCalled();
    fireEvent.mouseUp(document, { clientX: 135 });
    expect(t.onResizeStop).toHaveBeenCalledTimes(1);
  });

  test("a click on the handle does not reach the header (no sort)", () => {
    const onClick = jest.fn();
    const t = renderTitle({ onClick });
    fireEvent.click(t.handle() as HTMLElement);
    expect(onClick).not.toHaveBeenCalled();
  });

  test("a column that has no width yet is resized from the width the browser gave it", () => {
    stubElementSizes(88);
    stubBoundingWidth(88);
    const t = renderTitle({ width: 0 });
    const handle = t.handle() as HTMLElement;
    fireEvent.mouseDown(handle, { clientX: 10 });
    fireEvent.mouseMove(document, { clientX: 30 });
    expect(t.onResize).toHaveBeenCalledWith(108);
    fireEvent.mouseUp(document, { clientX: 30 });
  });
});

describe("a header cell that is not a data column", () => {
  beforeEach(() => {
    stubBoundingWidth(50);
  });

  test("a cell without a title (the selection column) has no handle and keeps its width", () => {
    const t = renderTitle({ title: undefined, width: 50 });
    expect(t.handle()).toBeNull();
    expect(t.th.tagName).toBe("TH");
  });

  test("the cell passes its other attributes to the element", () => {
    const t = renderTitle({ title: undefined, className: "extra", "data-testid": "head" });
    expect(t.th.classList.contains("extra")).toBe(true);
    expect(t.th.getAttribute("data-testid")).toBe("head");
  });
});

describe("observing the cell", () => {
  test("measures the cell on mount and again when the browser reports a new size", () => {
    const sizes = stubElementSizes();
    const spy = stubBoundingWidth(50);
    const t = renderTitle({ width: 0 });
    const before = spy.mock.calls.length;
    sizes.resize(t.th, 200);
    expect(spy.mock.calls.length).toBeGreaterThan(before);
  });

  test("stops observing when it goes away", () => {
    const sizes = stubElementSizes();
    stubBoundingWidth(50);
    const t = renderTitle();
    expect(sizes.observedCount()).toBeGreaterThan(0);
    t.view.unmount();
    expect(sizes.observedCount()).toBe(0);
  });
});
