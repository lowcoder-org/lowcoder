import { render, screen } from "@testing-library/react";
import { Tabs } from "lowcoder-design/src/components/Tab";
import { setupUser } from "test/user.test.helpers";

const TABS = [
  { key: "one", title: "First", icon: <i>icon-1</i>, content: <p>content one</p> },
  { key: "two", title: "Second", icon: <i>icon-2</i>, content: <p>content two</p> },
  { key: "three", title: "Third", icon: <i>icon-3</i>, content: <p>content three</p> },
];

describe("[Tabs]", () => {
  it("lists every tab with its icon and shows the content of the active one only", () => {
    render(<Tabs tabsConfig={TABS} activeKey="two" onChange={jest.fn()} />);
    expect(screen.getAllByRole("tab")).toHaveLength(TABS.length);
    for (const { title } of TABS) {
      expect(screen.getByRole("tab", { name: new RegExp(title) })).toBeInTheDocument();
    }
    expect(screen.getByText("icon-1")).toBeInTheDocument();
    expect(screen.getByText("content two")).toBeInTheDocument();
    expect(screen.queryByText("content one")).not.toBeInTheDocument();
    expect(screen.queryByText("content three")).not.toBeInTheDocument();
  });

  it("marks only the active tab as selected", () => {
    render(<Tabs tabsConfig={TABS} activeKey="three" onChange={jest.fn()} />);
    expect(screen.getByRole("tab", { name: /Third/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /First/ })).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tab", { name: /Second/ })).toHaveAttribute("aria-selected", "false");
  });

  it("falls back to the first tab when the active key matches none", () => {
    render(<Tabs tabsConfig={TABS} activeKey="missing" onChange={jest.fn()} />);
    expect(screen.getByRole("tab", { name: /First/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("content one")).toBeInTheDocument();
  });

  it("reports the key of the clicked tab, including the one that is already active", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<Tabs tabsConfig={TABS} activeKey="one" onChange={onChange} />);
    await user.click(screen.getByRole("tab", { name: /Third/ }));
    expect(onChange).toHaveBeenLastCalledWith("three");
    await user.click(screen.getByRole("tab", { name: /First/ }));
    expect(onChange).toHaveBeenLastCalledWith("one");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("shows the new content when the owner changes the active key", () => {
    const { rerender } = render(<Tabs tabsConfig={TABS} activeKey="one" onChange={jest.fn()} />);
    expect(screen.getByText("content one")).toBeInTheDocument();
    rerender(<Tabs tabsConfig={TABS} activeKey="two" onChange={jest.fn()} />);
    expect(screen.getByText("content two")).toBeInTheDocument();
    expect(screen.queryByText("content one")).not.toBeInTheDocument();
  });
});
