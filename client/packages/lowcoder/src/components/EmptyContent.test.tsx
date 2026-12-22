import { render, screen } from "@testing-library/react";
import { EmptyContent } from "./EmptyContent";

describe("[EmptyContent]", () => {
  it("shows the text and passes the remaining props to the container", () => {
    render(<EmptyContent text="Nothing here" data-testid="empty" title="hint" />);
    const container = screen.getByTestId("empty");
    expect(container).toHaveAttribute("title", "hint");
    expect(container).toHaveTextContent("Nothing here");
  });

  it("does not leak the text prop to the dom as an attribute", () => {
    render(<EmptyContent text="Nothing here" data-testid="empty" />);
    expect(screen.getByTestId("empty")).not.toHaveAttribute("text");
  });

  it("accepts a node as text", () => {
    render(<EmptyContent text={<b>bold hint</b>} />);
    expect(screen.getByText("bold hint").tagName).toBe("B");
  });
});
