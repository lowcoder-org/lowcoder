import { render } from "@testing-library/react";
import { MultiIconDisplay } from "comps/comps/multiIconDisplay";
import { registerRestorer } from "test/teardown.test.helpers";

const ICON_STYLE = { color: "#123456" };
const silenceConsoleError = () => {
  const spy = jest.spyOn(console, "error").mockImplementation(() => undefined);
  registerRestorer(() => spy.mockRestore());
  return spy;
};

describe("MultiIconDisplay", () => {
  it("draws a Font Awesome solid icon with the given size and style", () => {
    const { container } = render(<MultiIconDisplay identifier="/icon:solid/house" width="30px" height="31px" style={ICON_STYLE} />);
    const svg = container.querySelector("svg") as SVGElement;
    expect(svg).toHaveAttribute("data-icon", "house");
    expect(svg).toHaveAttribute("data-prefix", "fas");
    expect(svg).toHaveStyle({ width: "30px", height: "31px", color: "#123456" });
  });

  it("uses the regular set for a '/icon:regular/' identifier", () => {
    const { container } = render(<MultiIconDisplay identifier="/icon:regular/bell" />);
    expect(container.querySelector("svg")).toHaveAttribute("data-prefix", "far");
  });

  it("reports a Font Awesome icon that does not exist and draws nothing", () => {
    const errors = silenceConsoleError();
    const { container } = render(<MultiIconDisplay identifier="/icon:solid/no-such-icon" />);
    expect(container).toBeEmptyDOMElement();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining("no-such-icon"));
  });

  it("draws a single-word Ant Design icon, sized by its font size", () => {
    const { container } = render(<MultiIconDisplay identifier="/icon:antd/homefilled" width="28px" />);
    const icon = container.querySelector(".anticon-home") as HTMLElement;
    expect(icon).not.toBeNull();
    expect(icon).toHaveStyle({ fontSize: "28px" });
  });

  it.each([
    { identifier: "/icon:antd/appstoreoutlined", cls: "anticon-appstore" },
    { identifier: "/icon:antd/bell-outlined", cls: "anticon-bell" },
    { identifier: "/icon:antd/hearttwotone", cls: "anticon-heart" },
  ])("draws the Ant Design icon of $identifier", ({ identifier, cls }) => {
    const { container } = render(<MultiIconDisplay identifier={identifier} />);
    expect(container.querySelector(`.${cls}`)).not.toBeNull();
  });

  it("reports an unknown Ant Design icon and draws nothing", () => {
    const errors = silenceConsoleError();
    const { container } = render(<MultiIconDisplay identifier="/icon:antd/nothinghereoutlined" />);
    expect(container).toBeEmptyDOMElement();
    expect(errors).toHaveBeenCalledWith(expect.stringContaining("nothinghere"));
  });

  it.each([
    { name: "a url", identifier: "https://img.example/a.png", src: "https://img.example/a.png" },
    { name: "a data url", identifier: "data:image/png;base64,AAAA", src: "data:image/png;base64,AAAA" },
  ])("draws $name as an image of the given size", ({ identifier, src }) => {
    const { container } = render(<MultiIconDisplay identifier={identifier} width="40px" height="41px" />);
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img).toHaveAttribute("src", src);
    expect(img).toHaveStyle({ width: "40px", height: "41px" });
  });

  it("uses a 24px default size", () => {
    const { container } = render(<MultiIconDisplay identifier="https://img.example/a.png" />);
    expect(container.querySelector("img")).toHaveStyle({ width: "24px", height: "24px" });
  });

  it("draws nothing for an identifier it does not know", () => {
    const { container } = render(<MultiIconDisplay identifier="something-else" />);
    expect(container).toBeEmptyDOMElement();
  });

  // COV-DEF-101: a multi-word Ant Design identifier cannot be resolved (plans/coverage-defects.md)
  describe("a multi-word Ant Design icon identifier as the icon picker stores it", () => {
    const IDENTIFIER = "/icon:antd/questioncircleoutlined";
    let rendered: ReturnType<typeof render>;
    beforeEach(() => {
      silenceConsoleError();
      rendered = render(<MultiIconDisplay identifier={IDENTIFIER} />);
    });

    it("draws a single-word Ant Design icon of the same family (fix-agnostic precondition)", () => {
      rendered.unmount();
      const { container } = render(<MultiIconDisplay identifier="/icon:antd/homeoutlined" />);
      expect(container.querySelector(".anticon-home")).not.toBeNull();
    });

    it.failing("COV-DEF-101 draws the question-circle icon for /icon:antd/questioncircleoutlined", () => {
      expect(rendered.container.querySelector(".anticon-question-circle")).not.toBeNull();
    });
  });
});
