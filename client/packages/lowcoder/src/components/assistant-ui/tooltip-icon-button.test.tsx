import { render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { TooltipIconButton } from "./tooltip-icon-button";
import { setupUser } from "test/user.test.helpers";

describe("[TooltipIconButton]", () => {
  it("uses the tooltip text as accessible name, ghost icon-sm defaults and forwards the ref", () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <TooltipIconButton tooltip="Copy it" ref={ref}>
        <span>icon</span>
      </TooltipIconButton>
    );
    const button = screen.getByRole("button", { name: "Copy it" });
    expect(ref.current).toBe(button);
    expect(button.getAttribute("data-variant")).toBe("ghost");
    expect(button.getAttribute("data-size")).toBe("icon-sm");
    expect(button.className).toContain("aui-tooltip-icon-button");
  });

  it("prefers an explicit aria-label, keeps variant, size and extra class overrides", () => {
    render(
      <TooltipIconButton tooltip="Tip" aria-label="Explicit" variant="outline" size="icon" className="mine">
        x
      </TooltipIconButton>
    );
    const button = screen.getByRole("button", { name: "Explicit" });
    expect(button.getAttribute("data-variant")).toBe("outline");
    expect(button.getAttribute("data-size")).toBe("icon");
    expect(button.className).toContain("mine");
  });

  it("shows the tooltip text on hover and still delivers clicks", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(
      <TooltipIconButton tooltip="Hover text" onClick={onClick}>
        x
      </TooltipIconButton>
    );
    const button = screen.getByRole("button", { name: "Hover text" });
    await user.hover(button);
    await waitFor(() => expect(screen.getAllByText("Hover text").length).toBeGreaterThan(0));
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
