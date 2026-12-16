import { fireEvent, render, screen } from "@testing-library/react";
import { ScrollBar } from "lowcoder-design/src/components/ScrollBar";

const contentWrapper = (container: HTMLElement) => container.querySelector(".simplebar-content-wrapper") as HTMLElement;

describe("[ScrollBar] scrolling area", () => {
  it("renders its children inside a scrollable area filling its parent", () => {
    const { container } = render(
      <ScrollBar>
        <p>scrolled content</p>
      </ScrollBar>
    );
    expect(contentWrapper(container)).toContainElement(screen.getByText("scrolled content"));
    expect(container.querySelector("[data-simplebar]")).toHaveStyle({ height: "100%" });
  });

  it("uses the height of the given style", () => {
    const { container } = render(
      <ScrollBar style={{ height: "120px", maxHeight: "200px" }}>
        <p>content</p>
      </ScrollBar>
    );
    expect(container.querySelector("[data-simplebar]")).toHaveStyle({ height: "120px", maxHeight: "200px" });
  });

  it("puts prefix and suffix nodes around the children, inside the scrolled area", () => {
    const { container } = render(
      <ScrollBar prefixNode={<i>before</i>} suffixNode={<i>after</i>}>
        <p>middle</p>
      </ScrollBar>
    );
    const order = ["before", "middle", "after"].map((text) => screen.getByText(text));
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(contentWrapper(container)).toContainElement(order[0]);
    expect(contentWrapper(container)).toContainElement(order[2]);
  });

  it("reports scroll events of the scrolled area to scrollableNodeProps.onScroll", () => {
    const onScroll = jest.fn();
    const { container } = render(
      <ScrollBar scrollableNodeProps={{ onScroll: onScroll as never }}>
        <p>content</p>
      </ScrollBar>
    );
    fireEvent.scroll(contentWrapper(container), { target: { scrollTop: 40 } });
    expect(onScroll).toHaveBeenCalledTimes(1);
  });

  it("applies the class name to the outer wrapper", () => {
    const { container } = render(
      <ScrollBar className="my-scroll">
        <p>content</p>
      </ScrollBar>
    );
    expect(container.firstElementChild).toHaveClass("my-scroll");
  });
});

describe("[ScrollBar] without scrollbar", () => {
  it("renders prefix, children and suffix directly, with no scroll area", () => {
    const { container } = render(
      <ScrollBar hideScrollbar prefixNode={<i>before</i>} suffixNode={<i>after</i>} className="plain">
        <p>middle</p>
      </ScrollBar>
    );
    expect(container.querySelector("[data-simplebar]")).toBeNull();
    expect(container.firstElementChild).toHaveClass("plain");
    expect(container.firstElementChild?.textContent).toBe("beforemiddleafter");
  });
});

describe("[ScrollBar] options that are accepted but not applied", () => {
  it("renders the simplebar placeholder and a full height wrapper by default (so the checks below are reached)", () => {
    const { container } = render(
      <ScrollBar>
        <p>content</p>
      </ScrollBar>
    );
    expect(container.querySelector(".simplebar-placeholder")).not.toBeNull();
    expect(container.firstElementChild).toHaveStyle({ height: "100%" });
  });

  // COV-DEF-578: `$hideplaceholder` and `overflow` are destructured in ScrollBar and never passed to the wrapper that
  // implements them (`$hideplaceholder`, `$overflow`), so neither has an effect (plans/coverage-defects.md)
  describe("$hideplaceholder", () => {
    let placeholder: HTMLElement;
    beforeEach(() => {
      const { container } = render(
        <ScrollBar $hideplaceholder>
          <p>content</p>
        </ScrollBar>
      );
      placeholder = container.querySelector(".simplebar-placeholder") as HTMLElement;
      expect(placeholder).not.toBeNull();
    });

    it.failing("COV-DEF-578 hides the simplebar placeholder when $hideplaceholder is set", () => {
      expect(getComputedStyle(placeholder).display).toBe("none");
    });
  });

  describe("overflow", () => {
    let outer: Element;
    beforeEach(() => {
      const { container } = render(
        <ScrollBar overflow="scroll">
          <p>content</p>
        </ScrollBar>
      );
      outer = container.firstElementChild as Element;
      expect(outer).not.toBeNull();
    });

    it.failing("COV-DEF-578 limits the wrapper to 300px for overflow=\"scroll\"", () => {
      expect(outer).toHaveStyle({ height: "300px", overflow: "scroll" });
    });
  });
});
