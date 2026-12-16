import { render, screen } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import { TabTitle, Tabs } from "./Tabs";

describe("[Tabs]", () => {
  it("switches the visible pane when another tab is clicked", async () => {
    const onChange = jest.fn();
    render(
      <Tabs
        onChange={onChange}
        items={[
          { key: "one", label: "First", children: <div>pane one</div> },
          { key: "two", label: "Second", children: <div>pane two</div> },
        ]}
      />
    );
    expect(screen.getByText("pane one")).toBeVisible();
    await setupUser().click(screen.getByRole("tab", { name: "Second" }));
    expect(onChange).toHaveBeenCalledWith("two");
    expect(await screen.findByText("pane two")).toBeVisible();
  });
});

describe("[TabTitle]", () => {
  it("renders the icon beside the text", () => {
    render(<TabTitle icon={<svg data-testid="tab-icon" />} text="Title" />);
    expect(screen.getByText("Title")).toContainElement(screen.getByTestId("tab-icon"));
  });

  it("renders only the text without an icon", () => {
    render(<TabTitle text="Title" />);
    expect(screen.getByText("Title").children).toHaveLength(0);
  });
});
