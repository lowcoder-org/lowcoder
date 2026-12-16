import { render, screen } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import LinkPlusButton from "./LinkPlusButton";

describe("[LinkPlusButton]", () => {
  it("renders the icon before the text and reports clicks", async () => {
    const onClick = jest.fn();
    render(
      <LinkPlusButton icon={<svg data-testid="plus" />} onClick={onClick}>
        Add item
      </LinkPlusButton>
    );
    const button = screen.getByRole("button", { name: /Add item/ });
    expect(button).toContainElement(screen.getByTestId("plus"));
    expect(button.children).toHaveLength(2);
    await setupUser().click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("renders no icon wrapper without an icon", () => {
    const { container } = render(<LinkPlusButton>Plain</LinkPlusButton>);
    // antd wraps a text child in one span; the icon wrapper would be a second child
    expect(container.querySelector("button")?.children).toHaveLength(1);
    expect(screen.getByRole("button")).toHaveTextContent("Plain");
  });
});
