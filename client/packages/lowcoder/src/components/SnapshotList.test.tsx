import { render, screen } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import { SnapshotItemProps, SnapshotList } from "./SnapshotList";

function item(overrides: Partial<SnapshotItemProps> = {}): SnapshotItemProps {
  return { title: "Snapshot 1", timeInfo: "2 hours ago", userName: "alice", onClick: jest.fn(), ...overrides };
}

describe("[SnapshotList]", () => {
  it("renders nothing for an empty list", () => {
    const { container } = render(<SnapshotList items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders title, author and time of every item", () => {
    render(
      <SnapshotList
        items={[item(), item({ title: "Snapshot 2", timeInfo: "yesterday", userName: "bob" })]}
      />
    );
    expect(screen.getByText("Snapshot 1")).toHaveAttribute("title", "Snapshot 1");
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByText("2 hours ago")).toBeInTheDocument();
    expect(screen.getByText("Snapshot 2")).toBeInTheDocument();
    expect(screen.getByText("bob")).toBeInTheDocument();
    expect(screen.getByText("yesterday")).toBeInTheDocument();
  });

  it("reports a click on the clicked item only", async () => {
    const first = item();
    const second = item({ title: "Snapshot 2" });
    render(<SnapshotList items={[first, second]} />);
    await setupUser().click(screen.getByText("Snapshot 2"));
    expect(second.onClick).toHaveBeenCalledTimes(1);
    expect(first.onClick).not.toHaveBeenCalled();
  });

  it("can be focused with the keyboard", () => {
    render(<SnapshotList items={[item()]} />);
    expect(screen.getByText("Snapshot 1").closest("[tabindex]")).toHaveAttribute("tabindex", "0");
  });

  it("styles the selected item differently from the others", () => {
    const { container } = render(<SnapshotList items={[item({ selected: true }), item({ title: "Snapshot 2" })]} />);
    const [selected, plain] = Array.from(container.children) as HTMLElement[];
    expect(selected.className).not.toEqual(plain.className);
  });
});
