import { render, screen } from "@testing-library/react";
import { SearchTextContext, controlItem } from "lowcoder-design/src/components/control";
import {
  BaseSection,
  PropertySectionContext,
  PropertySectionContextType,
  Section,
  sectionNames,
} from "lowcoder-design/src/components/Section";
import { setupUser } from "test/user.test.helpers";

function withContext(value: Partial<PropertySectionContextType>, node: React.ReactNode) {
  const full = { toggle: jest.fn(), compName: "button1", state: {}, ...value } as PropertySectionContextType;
  return { toggle: full.toggle as jest.Mock, ...render(<PropertySectionContext.Provider value={full}>{node}</PropertySectionContext.Provider>) };
}

function contentBox(text: string) {
  return screen.getByText(text).parentElement as HTMLElement;
}

describe("[BaseSection]", () => {
  it("shows the name and the content, open by default", () => {
    render(
      <BaseSection name="Basic">
        <span>section content</span>
      </BaseSection>
    );
    expect(screen.getByText("Basic")).toBeInTheDocument();
    expect(contentBox("section content")).toHaveStyle({ display: "flex" });
  });

  it("has no header when it has no name, and is always open", () => {
    const { container } = render(
      <BaseSection>
        <span>content</span>
      </BaseSection>
    );
    expect(container.querySelector(".section-header")).toBeNull();
    expect(contentBox("content")).toHaveStyle({ display: "flex" });
  });

  it("reads open or closed from the provider state of its component", () => {
    withContext(
      { compName: "button1", state: { button1: { Basic: false, Layout: true } } },
      <>
        <BaseSection name="Basic">
          <span>basic content</span>
        </BaseSection>
        <BaseSection name="Layout">
          <span>layout content</span>
        </BaseSection>
        <BaseSection name="Other">
          <span>other content</span>
        </BaseSection>
      </>
    );
    expect(contentBox("basic content")).toHaveStyle({ display: "none" });
    expect(contentBox("layout content")).toHaveStyle({ display: "flex" });
    // a section the state does not mention is open
    expect(contentBox("other content")).toHaveStyle({ display: "flex" });
  });

  it("ignores the state of other components", () => {
    withContext(
      { compName: "button1", state: { text2: { Basic: false } } },
      <BaseSection name="Basic">
        <span>basic content</span>
      </BaseSection>
    );
    expect(contentBox("basic content")).toHaveStyle({ display: "flex" });
  });

  it("lets the open prop win over the provider state", () => {
    withContext(
      { state: { button1: { Basic: false } } },
      <BaseSection name="Basic" open>
        <span>basic content</span>
      </BaseSection>
    );
    expect(contentBox("basic content")).toHaveStyle({ display: "flex" });
  });

  it("asks the provider to toggle its own name for its component when the header is clicked", async () => {
    const user = setupUser();
    const { toggle } = withContext(
      { compName: "button1" },
      <BaseSection name="Basic">
        <span>content</span>
      </BaseSection>
    );
    await user.click(screen.getByText("Basic"));
    expect(toggle).toHaveBeenCalledTimes(1);
    expect(toggle).toHaveBeenCalledWith("button1", "Basic");
  });

  it("shows the additional button only while open", () => {
    const { rerender } = render(
      <BaseSection name="Basic" additionalButton={<button>extra</button>} open>
        <span>content</span>
      </BaseSection>
    );
    expect(screen.getByRole("button", { name: "extra" })).toBeInTheDocument();
    rerender(
      <BaseSection name="Basic" additionalButton={<button>extra</button>} open={false}>
        <span>content</span>
      </BaseSection>
    );
    expect(screen.queryByRole("button", { name: "extra" })).not.toBeInTheDocument();
  });

  it("applies the width, style and margin options", () => {
    const { container, rerender } = render(
      <BaseSection name="Basic" width={200} style={{ marginTop: "5px" }}>
        <span>content</span>
      </BaseSection>
    );
    expect(container.firstElementChild).toHaveStyle({ width: "200px", marginTop: "5px" });
    expect(contentBox("content")).toHaveStyle({ marginLeft: "16px" });
    rerender(
      <BaseSection name="Basic" noMargin>
        <span>content</span>
      </BaseSection>
    );
    expect(container.firstElementChild).toHaveStyle({ width: "312px" });
    expect(contentBox("content")).toHaveStyle({ marginLeft: "0px" });
  });

  it("explains the animation codes on hover when hasTooltip is set, inside the grid item that holds it", async () => {
    const user = setupUser();
    render(
      <div className="react-grid-item" data-testid="grid-item">
        <BaseSection name="Animation" hasTooltip>
          <span>content</span>
        </BaseSection>
      </div>
    );
    await user.hover(screen.getByText("content"));
    const tip = await screen.findByText(/Here you can enter the animation type codes/);
    expect(screen.getByTestId("grid-item")).toContainElement(tip);
  });

  it("puts the tooltip into the document body outside a grid item and shows none without hasTooltip", async () => {
    const user = setupUser();
    const { unmount } = render(
      <div data-testid="not-grid">
        <BaseSection name="Animation" hasTooltip>
          <span>content</span>
        </BaseSection>
      </div>
    );
    await user.hover(screen.getByText("content"));
    const tip = await screen.findByText(/Here you can enter the animation type codes/);
    expect(screen.getByTestId("not-grid")).not.toContainElement(tip);
    unmount();

    render(
      <BaseSection name="Animation">
        <span>content</span>
      </BaseSection>
    );
    await user.hover(screen.getByText("content"));
    expect(screen.queryByText(/Here you can enter the animation type codes/)).not.toBeInTheDocument();
  });
});

describe("[Section] as a searchable control item", () => {
  it("is shown with all its content when its name matches, and hidden when nothing in it matches", () => {
    const { rerender } = render(
      <SearchTextContext.Provider value="bas">
        <Section name="Basic">
          {controlItem({ filterText: "Inner" }, <span>section content</span>)}
        </Section>
      </SearchTextContext.Provider>
    );
    expect(screen.getByText("section content")).toBeInTheDocument();
    rerender(
      <SearchTextContext.Provider value="zzz">
        <Section name="Basic">
          {controlItem({ filterText: "Inner" }, <span>section content</span>)}
        </Section>
      </SearchTextContext.Provider>
    );
    // nothing matches: the section's own box is hidden and its content is not rendered at all
    expect(screen.getByText("Basic")).not.toBeVisible();
    expect(screen.queryByText("section content")).not.toBeInTheDocument();
  });

  it("shows a section whose child control matches the search, with that child only", () => {
    render(
      <SearchTextContext.Provider value="radius">
        <Section name="Style">
          {controlItem({ filterText: "Radius" }, <span>radius control</span>)}
          {controlItem({ filterText: "Color" }, <span>color control</span>)}
        </Section>
      </SearchTextContext.Provider>
    );
    expect(screen.getByText("radius control")).toBeVisible();
    expect(screen.queryByText("color control")).not.toBeInTheDocument();
  });
});

describe("[Section] sectionNames", () => {
  it("holds the translated names of the common sections", () => {
    expect(sectionNames.basic).toBe("Basic");
    expect(sectionNames.interaction).toBe("Interaction");
    expect(sectionNames.advanced).toBe("Advanced");
    expect(sectionNames.style).toBe("Style");
    expect(sectionNames.xAxisStyle).toBe("X-Axis Style");
  });
});
