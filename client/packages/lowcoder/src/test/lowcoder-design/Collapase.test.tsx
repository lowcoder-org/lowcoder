import { render, screen } from "@testing-library/react";
import { Collapse, PadDiv, UnShow } from "lowcoder-design/src/components/Collapase";
import { setupUser } from "test/user.test.helpers";

const CONFIG = [
  { key: "one", title: "First", data: <p>first body</p> },
  { key: "two", title: "Second", data: <p>second body</p> },
];

describe("[Collapse]", () => {
  it("shows the panel titles and keeps the bodies closed by default", () => {
    render(<Collapse config={CONFIG} />);
    expect(screen.getByText("First")).toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(screen.queryByText("first body")).not.toBeInTheDocument();
  });

  it("opens a body when its title is clicked and closes it on a second click", async () => {
    const user = setupUser();
    render(<Collapse config={CONFIG} />);
    await user.click(screen.getByText("Second"));
    expect(await screen.findByText("second body")).toBeVisible();
    expect(screen.queryByText("first body")).not.toBeInTheDocument();
    await user.click(screen.getByText("Second"));
    expect(screen.getByText("second body").closest(".ant-collapse-content")).toHaveClass("ant-collapse-content-inactive");
  });

  it("opens the first panel when isOpen is set", () => {
    render(<Collapse config={CONFIG} isOpen />);
    expect(screen.getByText("first body")).toBeVisible();
    expect(screen.queryByText("second body")).not.toBeInTheDocument();
  });

  it("shows the folded icon for a closed panel and the unfolded one for an open panel", async () => {
    const user = setupUser();
    render(<Collapse config={[CONFIG[0]]} />);
    expect(screen.getByText("icon-unfold.svg")).toBeInTheDocument();
    await user.click(screen.getByText("First"));
    expect(await screen.findByText("icon-folded.svg")).toBeInTheDocument();
  });

  it("applies the class name, the selected background and the simple padding", () => {
    const { container, rerender } = render(<Collapse config={CONFIG} className="my-collapse" />);
    expect(container.firstElementChild).toHaveClass("my-collapse");
    expect(container.firstElementChild).toHaveStyle({ paddingLeft: "2px" });
    rerender(<Collapse config={CONFIG} simple isSelected />);
    expect(container.firstElementChild).toHaveStyle({ paddingLeft: "0" });
  });

  it("really opens the panel on a click on its title (so the onChange check below is reached)", async () => {
    const user = setupUser();
    render(<Collapse config={CONFIG} />);
    await user.click(screen.getByText("First"));
    expect(await screen.findByText("first body")).toBeVisible();
  });

  describe("onChange", () => {
    const onChange = jest.fn();
    let user: ReturnType<typeof setupUser>;
    beforeEach(() => {
      user = setupUser();
      onChange.mockReset();
      render(<Collapse config={CONFIG} onChange={onChange} />);
    });

    // COV-DEF-579: Collapse accepts `onChange(keys)` but never passes it to the antd collapse (the handler is commented
    // out), so the owner is never told that a panel was opened or closed (plans/coverage-defects.md)
    it.failing("COV-DEF-579 reports the open panel keys through onChange", async () => {
      await user.click(screen.getByText("First"));
      expect(onChange).toHaveBeenCalledWith(["one"]);
    });
  });
});

describe("[Collapase] helpers", () => {
  it("UnShow shows the count of hidden entries", () => {
    render(<UnShow num={7} />);
    expect(screen.getByText(/7/)).toBeInTheDocument();
    expect(screen.getByText("icon-omit.svg")).toBeInTheDocument();
  });

  it("PadDiv wraps content", () => {
    render(<PadDiv>padded</PadDiv>);
    expect(screen.getByText("padded")).toBeInTheDocument();
  });
});
