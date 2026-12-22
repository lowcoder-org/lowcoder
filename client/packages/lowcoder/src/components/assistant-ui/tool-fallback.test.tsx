import { render, screen } from "@testing-library/react";
import { useState } from "react";
import {
  ToolFallback,
  ToolFallbackArgs,
  ToolFallbackContent,
  ToolFallbackError,
  ToolFallbackResult,
  ToolFallbackRoot,
  ToolFallbackTrigger,
} from "./tool-fallback";
import { Collapsible } from "./ui/collapsible";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

const USED = trans("automator.chat.usedTool");
const CANCELLED = trans("automator.chat.cancelledTool");

describe("[ToolFallbackTrigger] status", () => {
  it("labels a completed call 'used tool' with the tool name and no shimmer", () => {
    render(<Collapsible><ToolFallbackTrigger toolName="place_component" status={{ type: "complete" }} /></Collapsible>);
    expect(screen.getByText("place_component").closest("span")!.textContent).toBe(`${USED}: place_component`);
    expect(document.querySelector(".aui-tool-fallback-trigger-shimmer")).toBeNull();
    expect(document.querySelector(".aui-tool-fallback-trigger-icon-running")).toBeNull();
  });

  it("defaults to the complete look without a status", () => {
    render(<Collapsible><ToolFallbackTrigger toolName="tool" /></Collapsible>);
    expect(document.querySelector(".lucide-check")).not.toBeNull();
  });

  it("shows a spinner icon and an aria-hidden shimmer copy of the label while running", () => {
    render(<Collapsible><ToolFallbackTrigger toolName="tool" status={{ type: "running" }} /></Collapsible>);
    expect(document.querySelector(".lucide-loader")).not.toBeNull();
    expect(document.querySelector(".aui-tool-fallback-trigger-icon-running")).not.toBeNull();
    const shimmer = document.querySelector(".aui-tool-fallback-trigger-shimmer")!;
    expect(shimmer.getAttribute("aria-hidden")).toBe("true");
    expect(shimmer.textContent).toBe(`${USED}: tool`);
  });

  it("marks a cancelled call with the cancelled label and classes", () => {
    render(<Collapsible><ToolFallbackTrigger toolName="tool" status={{ type: "incomplete", reason: "cancelled" }} /></Collapsible>);
    expect(screen.getByText("tool").closest("span")!.textContent).toBe(`${CANCELLED}: tool`);
    expect(document.querySelector(".aui-tool-fallback-trigger-icon-cancelled")).not.toBeNull();
    expect(document.querySelector(".aui-tool-fallback-trigger-label-cancelled")).not.toBeNull();
    expect(document.querySelector(".lucide-circle-x")).not.toBeNull();
  });

  it("an incomplete call that was not cancelled keeps the normal label", () => {
    render(<Collapsible><ToolFallbackTrigger toolName="tool" status={{ type: "incomplete", reason: "error" }} /></Collapsible>);
    expect(screen.getByText("tool").closest("span")!.textContent).toBe(`${USED}: tool`);
    expect(document.querySelector(".aui-tool-fallback-trigger-icon-cancelled")).toBeNull();
  });

  it("a call that requires action shows the alert icon", () => {
    render(<Collapsible><ToolFallbackTrigger toolName="tool" status={{ type: "requires-action", reason: "interrupt" }} /></Collapsible>);
    expect(document.querySelector(".lucide-circle-alert")).not.toBeNull();
  });
});

describe("[ToolFallbackArgs / Result / Error]", () => {
  it("Args renders the text and nothing for empty text", () => {
    const { rerender, container } = render(<ToolFallbackArgs argsText='{"a":1}' />);
    expect(container.querySelector(".aui-tool-fallback-args-value")!.textContent).toBe('{"a":1}');
    rerender(<ToolFallbackArgs argsText="" />);
    expect(container.firstChild).toBeNull();
  });

  it("Result prints a string as is, an object as indented JSON, and nothing for undefined", () => {
    const { rerender, container } = render(<ToolFallbackResult result="plain" />);
    expect(container.querySelector(".aui-tool-fallback-result-content")!.textContent).toBe("plain");
    expect(screen.getByText(trans("automator.chat.result"))).toBeTruthy();

    rerender(<ToolFallbackResult result={{ ok: true }} />);
    expect(container.querySelector(".aui-tool-fallback-result-content")!.textContent).toBe(JSON.stringify({ ok: true }, null, 2));

    rerender(<ToolFallbackResult result={0} />);
    expect(container.querySelector(".aui-tool-fallback-result-content")!.textContent).toBe("0");

    rerender(<ToolFallbackResult result={undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it("Error shows a string reason, a serialized object reason and a cancel header for cancelled calls", () => {
    const { rerender, container } = render(<ToolFallbackError status={{ type: "incomplete", reason: "error", error: "boom" }} />);
    expect(screen.getByText(trans("automator.chat.error"))).toBeTruthy();
    expect(screen.getByText("boom")).toBeTruthy();

    rerender(<ToolFallbackError status={{ type: "incomplete", reason: "error", error: { code: 7 } }} />);
    expect(screen.getByText('{"code":7}')).toBeTruthy();

    rerender(<ToolFallbackError status={{ type: "incomplete", reason: "cancelled", error: "stopped" }} />);
    expect(screen.getByText(trans("automator.chat.cancelReason"))).toBeTruthy();
    expect(screen.queryByText(trans("automator.chat.error"))).toBeNull();
    expect(container.querySelector(".aui-tool-fallback-error-reason")!.textContent).toBe("stopped");
  });

  it("Error renders nothing for complete calls, running calls, a missing status or an incomplete call without an error", () => {
    const statuses: any[] = [{ type: "complete" }, { type: "running" }, undefined, { type: "incomplete", reason: "error" }];
    for (const status of statuses) {
      const { container, unmount } = render(<ToolFallbackError status={status} />);
      expect(container.firstChild).toBeNull();
      unmount();
    }
  });
});

describe("[ToolFallbackRoot] open state", () => {
  it("uncontrolled: starts closed, opens and closes through the trigger and reports changes", async () => {
    const user = setupUser();
    const onOpenChange = jest.fn();
    render(
      <ToolFallbackRoot onOpenChange={onOpenChange}>
        <ToolFallbackTrigger toolName="tool" />
        <ToolFallbackContent>details</ToolFallbackContent>
      </ToolFallbackRoot>
    );
    const trigger = screen.getByRole("button");
    expect(screen.queryByText("details")).toBeNull();
    await user.click(trigger);
    expect(screen.getByText("details")).toBeTruthy();
    await user.click(trigger);
    expect(screen.queryByText("details")).toBeNull();
    expect(onOpenChange.mock.calls.map((c) => c[0])).toEqual([true, false]);
  });

  it("defaultOpen shows the content at once", () => {
    render(
      <ToolFallbackRoot defaultOpen>
        <ToolFallbackContent>details</ToolFallbackContent>
      </ToolFallbackRoot>
    );
    expect(screen.getByText("details")).toBeTruthy();
  });

  it("controlled: the open prop decides, a click only reports the request", async () => {
    const user = setupUser();
    const onOpenChange = jest.fn();
    render(
      <ToolFallbackRoot open={false} onOpenChange={onOpenChange}>
        <ToolFallbackTrigger toolName="tool" />
        <ToolFallbackContent>details</ToolFallbackContent>
      </ToolFallbackRoot>
    );
    await user.click(screen.getByRole("button"));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText("details")).toBeNull();
  });

  it("a controlled parent can open it", async () => {
    const user = setupUser();
    function Parent() {
      const [open, setOpen] = useState(false);
      return (
        <ToolFallbackRoot open={open} onOpenChange={setOpen}>
          <ToolFallbackTrigger toolName="tool" />
          <ToolFallbackContent>details</ToolFallbackContent>
        </ToolFallbackRoot>
      );
    }
    render(<Parent />);
    await user.click(screen.getByRole("button"));
    expect(screen.getByText("details")).toBeTruthy();
  });

  it("the cancelled flag is accepted and the root keeps its slot and class", () => {
    const { container } = render(<ToolFallbackRoot cancelled className="mine" />);
    const root = container.firstElementChild!;
    expect(root.getAttribute("data-slot")).toBe("tool-fallback-root");
    expect(root.className).toContain("aui-tool-fallback-root");
    expect(root.className).toContain("mine");
  });
});

describe("[ToolFallback] composite", () => {
  it("the default tool UI renders only the trigger and exposes the parts as statics", () => {
    const Component = ToolFallback as any;
    render(<Component toolName="set_properties" status={{ type: "complete" }} />);
    expect(screen.getByText("set_properties")).toBeTruthy();
    expect(ToolFallback.Root).toBe(ToolFallbackRoot);
    expect(ToolFallback.Trigger).toBe(ToolFallbackTrigger);
    expect(ToolFallback.Content).toBe(ToolFallbackContent);
    expect(ToolFallback.Args).toBe(ToolFallbackArgs);
    expect(ToolFallback.Result).toBe(ToolFallbackResult);
    expect(ToolFallback.Error).toBe(ToolFallbackError);
    expect(ToolFallback.displayName).toBe("ToolFallback");
  });

  it("a cancelled tool call passes the cancelled state to the root", () => {
    const Component = ToolFallback as any;
    render(<Component toolName="t" status={{ type: "incomplete", reason: "cancelled" }} />);
    expect(screen.getByText("t").closest("span")!.textContent).toBe(`${CANCELLED}: t`);
  });
});
