import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { BlueButton, LinkButton, RedButton, TacoButton, TacoButtonType } from "lowcoder-design/src/components/button";
import { setupUser } from "test/user.test.helpers";

const TYPES: TacoButtonType[] = ["normal", "primary", "blue", "link", "delete"];

describe("[TacoButton]", () => {
  it.each(TYPES)("tags a %s button with its type", (buttonType) => {
    render(<TacoButton buttonType={buttonType}>go</TacoButton>);
    expect(screen.getByRole("button", { name: "go" })).toHaveAttribute("data-button-type", buttonType);
  });

  it("is a normal button when no type is given", () => {
    render(<TacoButton>go</TacoButton>);
    expect(screen.getByRole("button", { name: "go" })).toHaveAttribute("data-button-type", "normal");
  });

  it("reports clicks and does nothing when disabled", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    const { rerender } = render(<TacoButton onClick={onClick}>go</TacoButton>);
    await user.click(screen.getByRole("button", { name: "go" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <TacoButton onClick={onClick} disabled>
        go
      </TacoButton>
    );
    await user.click(screen.getByRole("button", { name: "go" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("while loading shows a spinner, hides the label and ignores clicks", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(
      <TacoButton onClick={onClick} loading icon={<i>icon-in-button</i>}>
        saving
      </TacoButton>
    );
    const button = screen.getByRole("button");
    expect(button.querySelector(".ant-spin")).not.toBeNull();
    expect(screen.getByText("saving")).not.toBeVisible();
    expect(screen.getByText("icon-in-button")).not.toBeVisible();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("shows the label and no spinner when not loading", () => {
    render(<TacoButton>go</TacoButton>);
    expect(screen.getByText("go")).toBeVisible();
    expect(document.querySelector(".ant-spin")).toBeNull();
  });

  it("hands the button element to a ref", () => {
    const ref = createRef<HTMLButtonElement>();
    render(<TacoButton ref={ref}>go</TacoButton>);
    expect(ref.current).toBe(screen.getByRole("button", { name: "go" }));
  });
});

describe("[BlueButton] and [RedButton]", () => {
  it("BlueButton shows its label and reports clicks", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(<BlueButton label="Blue" onClick={onClick} />);
    await user.click(screen.getByRole("button", { name: "Blue" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("RedButton is a styled button that reports clicks", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(<RedButton onClick={onClick}>Red</RedButton>);
    await user.click(screen.getByRole("button", { name: "Red" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("[LinkButton]", () => {
  it("shows icon and text, applies class and style, and reports clicks", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(<LinkButton text="Add row" icon={<i>plus</i>} onClick={onClick} className="link-btn" style={{ marginLeft: "3px" }} />);
    const button = screen.getByRole("button", { name: /Add row/ });
    expect(screen.getByText("plus")).toBeInTheDocument();
    expect(button).toHaveClass("link-btn");
    expect(button).toHaveStyle({ marginLeft: "3px" });
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does not fail when clicked without a handler", async () => {
    const user = setupUser();
    render(<LinkButton text="Add row" />);
    await user.click(screen.getByRole("button", { name: "Add row" }));
    expect(screen.getByRole("button", { name: "Add row" })).toBeInTheDocument();
  });
});
