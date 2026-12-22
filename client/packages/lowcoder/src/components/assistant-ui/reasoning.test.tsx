import { render, screen } from "@testing-library/react";
import {
  ReasoningContent,
  ReasoningFade,
  ReasoningRoot,
  ReasoningText,
  ReasoningTrigger,
  Reasoning,
} from "./reasoning";
import { Collapsible } from "./ui/collapsible";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

describe("[ReasoningTrigger]", () => {
  it("shows the plain label without duration and no shimmer when idle", () => {
    render(<Collapsible><ReasoningTrigger /></Collapsible>);
    expect(screen.getByText(trans("automator.chat.reasoning"))).toBeTruthy();
    expect(document.querySelector(".aui-reasoning-trigger-shimmer")).toBeNull();
  });

  it("shows the duration label when a duration is given", () => {
    render(<Collapsible><ReasoningTrigger duration={12} /></Collapsible>);
    expect(screen.getByText(trans("automator.chat.reasoningDuration", { seconds: 12 }))).toBeTruthy();
    expect(screen.queryByText(trans("automator.chat.reasoning"))).toBeNull();
  });

  it("adds an aria-hidden shimmer copy while active", () => {
    render(<Collapsible><ReasoningTrigger active /></Collapsible>);
    const shimmer = document.querySelector(".aui-reasoning-trigger-shimmer")!;
    expect(shimmer.getAttribute("aria-hidden")).toBe("true");
    expect(shimmer.textContent).toBe(trans("automator.chat.reasoning"));
  });

  it("merges a custom class", () => {
    render(<Collapsible><ReasoningTrigger className="mine" /></Collapsible>);
    expect(screen.getByRole("button").className).toContain("mine");
    expect(screen.getByRole("button").className).toContain("aui-reasoning-trigger");
  });
});

describe("[ReasoningRoot]", () => {
  it("is closed by default and the trigger opens and closes the content", async () => {
    const user = setupUser();
    const onOpenChange = jest.fn();
    render(
      <ReasoningRoot onOpenChange={onOpenChange}>
        <ReasoningTrigger />
        <ReasoningContent>
          <ReasoningText>thinking</ReasoningText>
        </ReasoningContent>
      </ReasoningRoot>
    );
    expect(screen.queryByText("thinking")).toBeNull();
    await user.click(screen.getByRole("button"));
    expect(screen.getByText("thinking")).toBeTruthy();
    await user.click(screen.getByRole("button"));
    expect(screen.queryByText("thinking")).toBeNull();
    expect(onOpenChange.mock.calls.map((c) => c[0])).toEqual([true, false]);
  });

  it("defaultOpen starts open; a controlled open prop is not changed by clicks", async () => {
    const user = setupUser();
    const onOpenChange = jest.fn();
    const first = render(
      <ReasoningRoot defaultOpen>
        <ReasoningContent>early</ReasoningContent>
      </ReasoningRoot>
    );
    expect(screen.getByText("early")).toBeTruthy();
    first.unmount();

    render(
      <ReasoningRoot open={false} onOpenChange={onOpenChange}>
        <ReasoningTrigger />
        <ReasoningContent>never shown</ReasoningContent>
      </ReasoningRoot>
    );
    await user.click(screen.getByRole("button"));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText("never shown")).toBeNull();
  });

  it.each([
    ["outline", "1px", "8px"],
    ["ghost", "0px", "0"],
    ["muted", "0px", "8px"],
  ])("variant %s sets border %s and radius %s", (variant, borderWidth, radius) => {
    const { container } = render(<ReasoningRoot variant={variant as any} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("data-variant")).toBe(variant);
    expect(getComputedStyle(root).borderTopWidth).toBe(borderWidth);
    expect(getComputedStyle(root).borderRadius).toBe(radius);
  });

  it("defaults to the outline variant", () => {
    const { container } = render(<ReasoningRoot />);
    expect((container.firstElementChild as HTMLElement).getAttribute("data-variant")).toBe("outline");
  });
});

describe("[Reasoning] parts", () => {
  it("content renders its children followed by the fade overlay", () => {
    render(
      <ReasoningRoot defaultOpen>
        <ReasoningContent className="c">
          <ReasoningText className="t">body</ReasoningText>
        </ReasoningContent>
      </ReasoningRoot>
    );
    expect(screen.getByText("body").className).toContain("t");
    expect(document.querySelector(".aui-reasoning-content")!.className).toContain("c");
    expect(document.querySelector(".aui-reasoning-fade")).not.toBeNull();
  });

  it("the fade can be rendered on its own with a custom class", () => {
    const { container } = render(<ReasoningFade className="extra" />);
    expect(container.firstElementChild!.className).toContain("aui-reasoning-fade");
    expect(container.firstElementChild!.className).toContain("extra");
  });

  it("the Reasoning part exposes its pieces as statics", () => {
    expect(Reasoning.Root).toBe(ReasoningRoot);
    expect(Reasoning.Trigger).toBe(ReasoningTrigger);
    expect(Reasoning.Content).toBe(ReasoningContent);
    expect(Reasoning.Text).toBe(ReasoningText);
    expect(Reasoning.Fade).toBe(ReasoningFade);
    expect(Reasoning.displayName).toBe("Reasoning");
  });
});
