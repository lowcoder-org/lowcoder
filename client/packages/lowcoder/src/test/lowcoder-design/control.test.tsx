import { render, screen } from "@testing-library/react";
import {
  ControlPropertyViewWrapper,
  SearchTextContext,
  controlItem,
  wrapperToControlItem,
} from "lowcoder-design/src/components/control";
import { setupUser } from "test/user.test.helpers";

describe("[control] ControlPropertyViewWrapper", () => {
  it("renders the label, the children and every extra node in order", () => {
    render(
      <ControlPropertyViewWrapper
        label="Width"
        preInputNode={<i>pre</i>}
        extraChildren={<i>extra</i>}
        lastNode={<i>last</i>}
      >
        <i>child</i>
      </ControlPropertyViewWrapper>
    );
    const order = ["Width", "pre", "child", "extra", "last"].map((text) => screen.getByText(text));
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("omits the label and last node when none is given", () => {
    const { container } = render(
      <ControlPropertyViewWrapper>
        <i>child</i>
      </ControlPropertyViewWrapper>
    );
    expect(container.querySelector(".tooltipLabel")).toBeNull();
    // only the children wrapper remains inside the control
    expect(container.firstElementChild?.childElementCount).toBe(1);
  });

  it("shows the tooltip text when the label is hovered", async () => {
    const user = setupUser();
    render(
      <ControlPropertyViewWrapper label="Opacity" tooltip="how see-through it is">
        <i>child</i>
      </ControlPropertyViewWrapper>
    );
    expect(screen.queryByText("how see-through it is")).not.toBeInTheDocument();
    await user.hover(screen.getByText("Opacity"));
    expect(await screen.findByText("how see-through it is")).toBeInTheDocument();
  });

  it("applies the label and children styles", () => {
    render(
      <ControlPropertyViewWrapper label="Name" labelStyle={{ minWidth: "55px" }} childrenWrapperStyle={{ paddingTop: "3px" }}>
        <i>child</i>
      </ControlPropertyViewWrapper>
    );
    expect(screen.getByText("Name").closest("div")?.parentElement).toHaveStyle({ minWidth: "55px" });
    expect(screen.getByText("child").parentElement).toHaveStyle({ paddingTop: "3px", marginLeft: "0px" });
  });

  it.each(["Margin", "Padding"])("indents the children of the %s control by 6px", (label) => {
    render(
      <ControlPropertyViewWrapper label={label}>
        <i>child</i>
      </ControlPropertyViewWrapper>
    );
    expect(screen.getByText("child").parentElement).toHaveStyle({ marginLeft: "6px" });
  });

  it.each([
    ["horizontal", "right", "96px"],
    ["horizontal", "bottom", "112px"],
    ["horizontal", "modal", "136px"],
  ] as const)("gives the %s label of a %s placement a %s basis", (layout, placement, basis) => {
    render(
      <ControlPropertyViewWrapper label="Label" layout={layout} placement={placement}>
        <i>child</i>
      </ControlPropertyViewWrapper>
    );
    const labelBox = screen.getByText("Label").closest("div")?.parentElement as HTMLElement;
    expect(labelBox).toHaveStyle({ flex: `0 0 ${basis}` });
  });

  it("stacks label and children in the vertical layout", () => {
    const { container } = render(
      <ControlPropertyViewWrapper label="Label" layout="vertical" labelEllipsis>
        <i>child</i>
      </ControlPropertyViewWrapper>
    );
    expect(container.firstElementChild).toHaveStyle({ flexDirection: "column" });
  });
});

describe("[control] controlItem and the property search", () => {
  const color = controlItem({ filterText: "Color" }, <span>color control</span>);
  const size = controlItem({ filterText: "Size" }, <span>size control</span>);
  const group = controlItem({ filterText: "Group", searchChild: true }, (
    <div data-testid="group">
      {color}
      {size}
    </div>
  ));

  function withSearch(search: string, nodes: React.ReactNode) {
    return render(<SearchTextContext.Provider value={search}>{nodes}</SearchTextContext.Provider>);
  }

  it("marks the item as a control and keeps the key of the wrapped element", () => {
    const keyed = controlItem({ filterText: "Name" }, <span key="own-key">x</span>);
    expect(keyed.__control__).toBe(true);
    expect(keyed.key).toBe("own-key");
    expect(color.key).toBe("Color");
  });

  it("shows every item while no search text is set", () => {
    withSearch("", <>{color}{size}</>);
    expect(screen.getByText("color control")).toBeInTheDocument();
    expect(screen.getByText("size control")).toBeInTheDocument();
  });

  it("shows only the items whose filter text contains the search text, ignoring case", () => {
    withSearch("COL", <>{color}{size}</>);
    expect(screen.getByText("color control")).toBeInTheDocument();
    expect(screen.queryByText("size control")).not.toBeInTheDocument();
  });

  it("shows nothing when no item matches", () => {
    withSearch("zzz", <>{color}{size}</>);
    expect(screen.queryByText("color control")).not.toBeInTheDocument();
    expect(screen.queryByText("size control")).not.toBeInTheDocument();
  });

  it("clears the search for the content of a matched item", () => {
    const inner = controlItem({ filterText: "Inner" }, <span>inner control</span>);
    const outer = controlItem({ filterText: "Outer" }, <div>{inner}</div>);
    withSearch("Outer", outer);
    // "Inner" does not contain "Outer", but the matched item shows its whole content
    expect(screen.getByText("inner control")).toBeInTheDocument();
  });

  it("shows a group and only the matching child when a child matches", () => {
    withSearch("color", group);
    expect(screen.getByTestId("group")).toBeVisible();
    expect(screen.getByText("color control")).toBeInTheDocument();
    expect(screen.queryByText("size control")).not.toBeInTheDocument();
  });

  it("shows all children of a group that matches itself", () => {
    withSearch("Group", group);
    expect(screen.getByTestId("group")).toBeVisible();
    expect(screen.getByText("color control")).toBeInTheDocument();
    expect(screen.getByText("size control")).toBeInTheDocument();
  });

  it("hides a group when neither it nor a child matches, without dropping it from the document", () => {
    withSearch("zzz", group);
    expect(screen.getByTestId("group")).not.toBeVisible();
    expect(screen.queryByText("color control")).not.toBeInTheDocument();
  });

  it("tells every group on the way up when a nested child matches", () => {
    const leaf = controlItem({ filterText: "Leaf" }, <span>leaf control</span>);
    const inner = controlItem({ filterText: "Inner group", searchChild: true }, <div data-testid="inner">{leaf}</div>);
    const outer = controlItem({ filterText: "Outer group", searchChild: true }, <div data-testid="outer">{inner}</div>);
    withSearch("leaf", outer);
    expect(screen.getByTestId("outer")).toBeVisible();
    expect(screen.getByTestId("inner")).toBeVisible();
    expect(screen.getByText("leaf control")).toBeInTheDocument();
  });

  it("builds an item from a wrapper using its label as the filter text", () => {
    const item = wrapperToControlItem(
      <ControlPropertyViewWrapper label="Border radius">
        <span>radius control</span>
      </ControlPropertyViewWrapper>
    );
    const view = withSearch("radius", item);
    expect(screen.getByText("radius control")).toBeInTheDocument();
    view.unmount();
    withSearch("shadow", item);
    expect(screen.queryByText("radius control")).not.toBeInTheDocument();
  });
});
