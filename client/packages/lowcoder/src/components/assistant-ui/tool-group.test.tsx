import { render, screen } from "@testing-library/react";
import { ToolGroup, ToolGroupContent, ToolGroupRoot, ToolGroupTrigger } from "./tool-group";
import { Collapsible } from "./ui/collapsible";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

describe("[ToolGroupTrigger]", () => {
  it("shows the number of tool calls and no loader or shimmer when idle", () => {
    render(<Collapsible><ToolGroupTrigger count={3} /></Collapsible>);
    expect(screen.getByText(trans("automator.chat.toolCalls", { count: 3 }))).toBeTruthy();
    expect(document.querySelector(".aui-tool-group-trigger-loader")).toBeNull();
    expect(document.querySelector(".aui-tool-group-trigger-shimmer")).toBeNull();
  });

  it("shows a loader and an aria-hidden shimmer copy while active", () => {
    render(<Collapsible><ToolGroupTrigger count={1} active /></Collapsible>);
    expect(document.querySelector(".aui-tool-group-trigger-loader")).not.toBeNull();
    const shimmer = document.querySelector(".aui-tool-group-trigger-shimmer")!;
    expect(shimmer.getAttribute("aria-hidden")).toBe("true");
    expect(shimmer.textContent).toBe(trans("automator.chat.toolCalls", { count: 1 }));
  });
});

describe("[ToolGroupRoot] open state", () => {
  it("uncontrolled: closed by default, toggled by the trigger, changes reported", async () => {
    const user = setupUser();
    const onOpenChange = jest.fn();
    render(
      <ToolGroupRoot onOpenChange={onOpenChange}>
        <ToolGroupTrigger count={2} />
        <ToolGroupContent>inner calls</ToolGroupContent>
      </ToolGroupRoot>
    );
    expect(screen.queryByText("inner calls")).toBeNull();
    await user.click(screen.getByRole("button"));
    expect(screen.getByText("inner calls")).toBeTruthy();
    await user.click(screen.getByRole("button"));
    expect(screen.queryByText("inner calls")).toBeNull();
    expect(onOpenChange.mock.calls.map((c) => c[0])).toEqual([true, false]);
  });

  it("defaultOpen starts open; controlled open ignores clicks but reports them", async () => {
    const user = setupUser();
    const onOpenChange = jest.fn();
    const { unmount } = render(
      <ToolGroupRoot defaultOpen>
        <ToolGroupContent>open at start</ToolGroupContent>
      </ToolGroupRoot>
    );
    expect(screen.getByText("open at start")).toBeTruthy();
    unmount();

    render(
      <ToolGroupRoot open onOpenChange={onOpenChange}>
        <ToolGroupTrigger count={1} />
        <ToolGroupContent>pinned open</ToolGroupContent>
      </ToolGroupRoot>
    );
    await user.click(screen.getByRole("button"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.getByText("pinned open")).toBeTruthy();
  });

  it.each([
    ["outline", "1px solid"],
    ["muted", "1px solid"],
    ["ghost", "0px"],
  ])("variant %s sets data-variant and the border rule", (variant, border) => {
    const { container } = render(<ToolGroupRoot variant={variant as any} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("data-variant")).toBe(variant);
    expect(getComputedStyle(root).borderTopWidth + (variant === "ghost" ? "" : " solid")).toContain(border.split(" ")[0]);
  });

  it("the muted variant is the only grey one", () => {
    const { container, rerender } = render(<ToolGroupRoot variant="muted" />);
    expect(getComputedStyle(container.firstElementChild as HTMLElement).backgroundColor).toBe("rgb(243, 244, 246)");
    rerender(<ToolGroupRoot variant="outline" />);
    expect(getComputedStyle(container.firstElementChild as HTMLElement).backgroundColor).toBe("transparent");
  });
});

describe("[ToolGroup] legacy wrapper", () => {
  it("counts the tools from the index range and renders its children when opened", async () => {
    const user = setupUser();
    const Group = ToolGroup as any;
    render(
      <Group startIndex={2} endIndex={5}>
        <span>tool bodies</span>
      </Group>
    );
    expect(screen.getByText(trans("automator.chat.toolCalls", { count: 4 }))).toBeTruthy();
    await user.click(screen.getByRole("button"));
    expect(screen.getByText("tool bodies")).toBeTruthy();
    expect(ToolGroup.displayName).toBe("ToolGroup");
    expect(ToolGroup.Root).toBe(ToolGroupRoot);
  });
});
