import { render, screen } from "@testing-library/react";
import { AddLine, HighContainer } from "lowcoder-design/src/components/eventHandler";
import { setupUser } from "test/user.test.helpers";

describe("[eventHandler] AddLine", () => {
  it("shows the title and calls add once per click on the add button", async () => {
    const user = setupUser();
    const add = jest.fn();
    render(<AddLine title="Events" add={add} />);
    expect(screen.getByText("Events")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Add/ }));
    await user.click(screen.getByRole("button", { name: /Add/ }));
    expect(add).toHaveBeenCalledTimes(2);
  });
});

describe("[eventHandler] HighContainer", () => {
  it("puts the advanced heading before its children", () => {
    render(
      <HighContainer>
        <span>inner setting</span>
      </HighContainer>
    );
    const heading = screen.getByText("Advanced");
    const inner = screen.getByText("inner setting");
    expect(heading.compareDocumentPosition(inner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
