import { render, screen } from "@testing-library/react";
import { Button } from "./button";
import { setupUser } from "test/user.test.helpers";

// jsdom applies the stylesheets styled-components injects, so computed styles show which branch of the style function ran.
// (the 24 px sizes tie with antd's own 32 px rule in specificity, so they are checked through padding instead)
const SIZE_HEIGHTS: Array<[string, string]> = [
  ["icon-sm", "32px"],
  ["icon", "36px"],
  ["icon-lg", "40px"],
  ["sm", "32px"],
  ["lg", "40px"],
  ["default", "36px"],
];

const VARIANT_BACKGROUNDS: Array<[string, string]> = [
  ["default", "rgb(22, 119, 255)"],
  ["destructive", "rgb(255, 77, 79)"],
  ["ghost", "transparent"],
  ["link", "transparent"],
  ["outline", "rgb(255, 255, 255)"],
  ["secondary", "rgb(255, 255, 255)"],
];

describe("[Button] size and variant", () => {
  it.each(SIZE_HEIGHTS)("size %s is %s high and carries its data attributes", (size, height) => {
    render(<Button size={size as any}>go</Button>);
    const button = screen.getByRole("button", { name: "go" });
    expect(button.getAttribute("data-size")).toBe(size);
    expect(getComputedStyle(button).height).toBe(height);
  });

  it.each(VARIANT_BACKGROUNDS)("variant %s paints a %s background", (variant, background) => {
    render(<Button variant={variant as any}>go</Button>);
    const button = screen.getByRole("button", { name: "go" });
    expect(button.getAttribute("data-variant")).toBe(variant);
    expect(getComputedStyle(button).backgroundColor).toBe(background);
  });

  it("the 24 px sizes: icon-xs has no padding, xs pads 8px on both sides", () => {
    render(
      <>
        <Button size="icon-xs">tiny icon</Button>
        <Button size="xs">tiny</Button>
      </>
    );
    expect(getComputedStyle(screen.getByRole("button", { name: "tiny icon" })).paddingLeft).toBe("0px");
    expect(getComputedStyle(screen.getByRole("button", { name: "tiny" })).paddingLeft).toBe("8px");
  });

  it("icon sizes have no horizontal padding, other sizes do", () => {
    render(
      <>
        <Button size="icon">icon</Button>
        <Button size="lg">large</Button>
      </>
    );
    expect(getComputedStyle(screen.getByRole("button", { name: "icon" })).padding).toBe("0px");
    expect(getComputedStyle(screen.getByRole("button", { name: "large" })).paddingLeft).toBe("20px");
  });
});

describe("[Button] behaviour", () => {
  it("defaults to a non-submitting button with the aui class and merges a custom class", () => {
    render(<Button className="extra">go</Button>);
    const button = screen.getByRole("button", { name: "go" });
    expect(button.getAttribute("type")).toBe("button");
    expect(button.className).toContain("aui-button");
    expect(button.className).toContain("extra");
    expect(button.getAttribute("data-variant")).toBe("default");
    expect(button.getAttribute("data-size")).toBe("default");
  });

  it("passes the submit type to the DOM and does not leak asChild", () => {
    render(<Button type="submit" asChild>go</Button>);
    const button = screen.getByRole("button", { name: "go" });
    expect(button.getAttribute("type")).toBe("submit");
    expect(button.hasAttribute("aschild")).toBe(false);
  });

  it("fires onClick and ignores clicks while disabled", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(
      <>
        <Button onClick={onClick}>live</Button>
        <Button onClick={onClick} disabled>
          dead
        </Button>
      </>
    );
    await user.click(screen.getByRole("button", { name: "live" }));
    await user.click(screen.getByRole("button", { name: "dead" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
