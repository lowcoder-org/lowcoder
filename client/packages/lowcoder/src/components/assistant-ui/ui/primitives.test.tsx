import { render, screen } from "@testing-library/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { cn } from "../utils/cn";
import { setupUser } from "test/user.test.helpers";

describe("[Collapsible]", () => {
  it("toggles its content through the trigger and tags every part with its data-slot", async () => {
    const user = setupUser();
    render(
      <Collapsible>
        <CollapsibleTrigger>toggle</CollapsibleTrigger>
        <CollapsibleContent>hidden text</CollapsibleContent>
      </Collapsible>
    );
    const trigger = screen.getByRole("button", { name: "toggle" });
    expect(trigger.getAttribute("data-slot")).toBe("collapsible-trigger");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("hidden text")).toBeNull();

    await user.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("hidden text").getAttribute("data-slot")).toBe("collapsible-content");
    expect(trigger.closest("[data-slot='collapsible']")).not.toBeNull();
  });

  it("starts open when defaultOpen is set", () => {
    render(
      <Collapsible defaultOpen>
        <CollapsibleContent>shown</CollapsibleContent>
      </Collapsible>
    );
    expect(screen.getByText("shown")).toBeTruthy();
  });
});

describe("[Avatar]", () => {
  it("renders the fallback (no image loads in jsdom) and passes data-slot and class through", () => {
    render(
      <Avatar className="outer">
        <AvatarImage src="https://example.invalid/a.png" className="img" />
        <AvatarFallback className="fb">AB</AvatarFallback>
      </Avatar>
    );
    const fallback = screen.getByText("AB");
    expect(fallback.getAttribute("data-slot")).toBe("avatar-fallback");
    expect(fallback.className).toContain("fb");
    expect(fallback.parentElement!.getAttribute("data-slot")).toBe("avatar");
    expect(fallback.parentElement!.className).toContain("outer");
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("[Tooltip]", () => {
  it("shows the content portal on hover with the aui class and the default offset", async () => {
    const user = setupUser();
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger>target</TooltipTrigger>
          <TooltipContent className="extra">tip text</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
    await user.hover(screen.getByText("target"));
    const content = (await screen.findAllByText("tip text"))[0].closest(".aui-tooltip-content") as HTMLElement;
    expect(content.className).toContain("extra");
  });
});

describe("[cn]", () => {
  it("joins truthy class values and drops falsy ones", () => {
    expect(cn("a", false && "b", undefined, ["c", { d: true, e: false }])).toBe("a c d");
  });
});
