import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EmptyItem from "./EmptyItem";

describe("[EmptyItem]", () => {
  it("shows its children and reports clicks", async () => {
    const onClick = jest.fn();
    render(<EmptyItem onClick={onClick}>Add the first one</EmptyItem>);
    await userEvent.setup().click(screen.getByText("Add the first one"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("can be clicked without a handler", async () => {
    render(<EmptyItem>Just text</EmptyItem>);
    await userEvent.setup().click(screen.getByText("Just text"));
    expect(screen.getByText("Just text")).toBeInTheDocument();
  });
});
