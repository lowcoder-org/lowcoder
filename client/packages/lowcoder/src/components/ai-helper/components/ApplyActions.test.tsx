import { render, screen } from "@testing-library/react";
import { ApplyActions } from "./ApplyActions";
import { setupUser } from "test/user.test.helpers";

describe("[ApplyActions]", () => {
  it("renders nothing without actions", () => {
    const { container } = render(<ApplyActions actions={[]} onApply={jest.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("lists each action with its label, the value as tooltip, and applies the clicked one", async () => {
    const user = setupUser();
    const onApply = jest.fn();
    const actions = [
      { id: "a", label: "Replace SQL", value: "SELECT 1", mode: "replace" as const },
      { id: "b", label: "Append JSON", value: "{}", mode: "append" as const },
    ];
    render(<ApplyActions actions={actions} onApply={onApply} />);

    expect(screen.getByText("Generated value")).toBeTruthy();
    expect(screen.getByText("Replace SQL").getAttribute("title")).toBe("SELECT 1");
    const buttons = screen.getAllByRole("button", { name: "Apply" });
    expect(buttons).toHaveLength(2);

    await user.click(buttons[1]);
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(actions[1]);
  });
});
