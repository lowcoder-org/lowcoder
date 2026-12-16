import { render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import {
  ShapeSelect,
  ShapeSelectBase,
  removeShapeQuote,
  sharePrefix,
  useShape,
} from "lowcoder-design/src/components/shapeSelect";
import { setupUser } from "test/user.test.helpers";

const TRIGGER_LABEL = "pick a shape";
const TITLE = "Select shape";
const CLOSE_ICON_TEXT = "icon-close.svg";
// the picker lists every shape family of coolshapes-react; the family names are the captions under the shapes
const SHAPE_FAMILY_CAPTION = "star";


/** The module logs the (empty) catalog on every open; the output is not under test. */
beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe("[shapeSelect] removeShapeQuote", () => {
  it.each([
    ["undefined", undefined, ""],
    ["empty", "", ""],
    ["plain", "star", "star"],
    ["double quoted", '"star"', "star"],
    ["only a leading quote", '"star', '"star'],
    ["only a trailing quote", 'star"', 'star"'],
  ])("%s", (_name, input, expected) => {
    expect(removeShapeQuote(input)).toBe(expected);
  });
});

describe("[shapeSelect] useShape", () => {
  function ShapeProbe({ value }: { value?: string }) {
    const shape = useShape(value);
    return <div data-testid="probe">{shape ? "found" : "none"}</div>;
  }

  it("resolves nothing for a value without the prefix or without a value", async () => {
    const { rerender } = render(<ShapeProbe value="0_star" />);
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("none"));
    rerender(<ShapeProbe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("none");
  });

  // the key the picker emits for the first star, as the ShapeSelect tests below show
  const EMITTED_KEY = "0_star";

  // COV-DEF-580: a key the picker itself emits is never found again: `getAllIcons()` returns an empty map, so `useShape`
  // is always undefined and a stored selection cannot be shown (plans/coverage-defects.md)
  it.failing("COV-DEF-580 resolves a shape from the key the picker emitted", async () => {
    render(<ShapeProbe value={`${sharePrefix}${EMITTED_KEY}`} />);
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("found"), { timeout: 500 });
  });
});

describe("[shapeSelect] ShapeSelect", () => {
  it("opens on click and reports a clicked shape as <index>_<family>", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(
      <ShapeSelect onChange={onChange}>
        <button>{TRIGGER_LABEL}</button>
      </ShapeSelect>
    );
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: TRIGGER_LABEL }));
    const title = await screen.findByText(TITLE);
    const popup = title.closest("div")!.parentElement as HTMLElement;
    const captions = within(popup).getAllByText(SHAPE_FAMILY_CAPTION);
    expect(captions.length).toBeGreaterThan(0);

    // the caption sits in the clickable cell of the first star shape: that cell is index 0 of its family
    await user.click(captions[0]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("0_star");

    // a later cell of the same family reports its own index
    await user.click(captions[captions.length - 1]);
    expect(onChange).toHaveBeenLastCalledWith(`${captions.length - 1}_${SHAPE_FAMILY_CAPTION}`);
  });

  it("reports a click on the shape drawing itself", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(
      <ShapeSelect onChange={onChange}>
        <button>{TRIGGER_LABEL}</button>
      </ShapeSelect>
    );
    await user.click(screen.getByRole("button", { name: TRIGGER_LABEL }));
    const caption = (await screen.findAllByText(SHAPE_FAMILY_CAPTION))[0];
    const drawing = caption.previousElementSibling as Element;
    expect(drawing.tagName.toLowerCase()).toBe("svg");
    await user.click(drawing);
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.calls.every(([value]) => value === `0_${SHAPE_FAMILY_CAPTION}`)).toBe(true);
  });

  describe("one click on the drawing", () => {
    const onChange = jest.fn();
    let user: ReturnType<typeof setupUser>;
    let drawing: Element;

    beforeEach(async () => {
      user = setupUser();
      onChange.mockReset();
      render(
        <ShapeSelect onChange={onChange}>
          <button>{TRIGGER_LABEL}</button>
        </ShapeSelect>
      );
      await user.click(screen.getByRole("button", { name: TRIGGER_LABEL }));
      const caption = (await screen.findAllByText(SHAPE_FAMILY_CAPTION))[0];
      drawing = caption.previousElementSibling as Element;
      expect(drawing.tagName.toLowerCase()).toBe("svg");
    });

    // COV-DEF-576: a click on a shape drawing reports the selection twice, once from the drawing's own onClick and once
    // from the wrapping cell it bubbles to (plans/coverage-defects.md). The setup is in beforeEach; "reports a click on
    // the shape drawing itself" above shows the click reaches the picker.
    it.failing("COV-DEF-576 reports one selection for one click on the shape drawing", async () => {
      await user.click(drawing);
      expect(onChange).toHaveBeenCalledTimes(1);
    });
  });

  it("closes through the close icon", async () => {
    const user = setupUser();
    render(
      <ShapeSelect onChange={jest.fn()}>
        <button>{TRIGGER_LABEL}</button>
      </ShapeSelect>
    );
    await user.click(screen.getByRole("button", { name: TRIGGER_LABEL }));
    await user.click(await screen.findByText(CLOSE_ICON_TEXT));
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
  });
});

describe("[shapeSelect] ShapeSelectBase", () => {
  it("is controlled by `visible` and renders into the given parent", async () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    try {
      const { rerender } = render(
        <ShapeSelectBase onChange={jest.fn()} visible={false} parent={parent}>
          <button>{TRIGGER_LABEL}</button>
        </ShapeSelectBase>
      );
      expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
      rerender(
        <ShapeSelectBase onChange={jest.fn()} visible parent={parent}>
          <button>{TRIGGER_LABEL}</button>
        </ShapeSelectBase>
      );
      expect(await screen.findByText(TITLE)).toBeInTheDocument();
      expect(within(parent).getByText(TITLE)).toBeInTheDocument();
    } finally {
      document.body.removeChild(parent);
    }
  });

  it("asks the owner to hide it from the close icon, and tolerates a missing setVisible", async () => {
    const user = setupUser();
    const setVisible = jest.fn();
    const { unmount } = render(
      <ShapeSelectBase onChange={jest.fn()} visible setVisible={setVisible}>
        <button>{TRIGGER_LABEL}</button>
      </ShapeSelectBase>
    );
    await user.click(await screen.findByText(CLOSE_ICON_TEXT));
    expect(setVisible).toHaveBeenCalledWith(false);
    unmount();

    render(
      <ShapeSelectBase onChange={jest.fn()} visible>
        <button>{TRIGGER_LABEL}</button>
      </ShapeSelectBase>
    );
    await user.click(await screen.findByText(CLOSE_ICON_TEXT));
    expect(screen.getByText(TITLE)).toBeInTheDocument();
  });

  it("uses the latest onChange after the prop changed", async () => {
    const user = setupUser();
    const first = jest.fn();
    const second = jest.fn();
    function Host() {
      const [handler, setHandler] = useState(() => first);
      return (
        <>
          <button onClick={() => setHandler(() => second)}>swap</button>
          <ShapeSelectBase onChange={handler} visible>
            <button>{TRIGGER_LABEL}</button>
          </ShapeSelectBase>
        </>
      );
    }
    render(<Host />);
    const captions = await screen.findAllByText(SHAPE_FAMILY_CAPTION);
    await user.click(screen.getByRole("button", { name: "swap" }));
    await user.click(captions[0]);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(`0_${SHAPE_FAMILY_CAPTION}`);
  });
});
