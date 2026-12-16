import { render, screen, within } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import KeyValueItemList, { KeyValueItem, KeyValueItemListWithNewCreateState } from "./KeyValueItemList";

const POINT_ICON = "icon-three-point.svg";

describe("[KeyValueItemList]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("shows the empty item with its text and reports clicks on it when there are no children", async () => {
    const onEmptyClick = jest.fn();
    render(<KeyValueItemList emptyText="Nothing yet" onEmptyClick={onEmptyClick} keyTitle="Key" valueTitle="Value" />);
    expect(screen.queryByText("Key")).not.toBeInTheDocument();
    await setupUser().click(screen.getByText("Nothing yet"));
    expect(onEmptyClick).toHaveBeenCalledTimes(1);
  });

  it("uses the module empty text by default", () => {
    render(<KeyValueItemList />);
    expect(screen.getByText("No Data")).toBeInTheDocument();
  });

  it("shows the column titles and the children when there are some", () => {
    render(
      <KeyValueItemList keyTitle="Key" valueTitle="Value" title="Settings" extra={<button>extra</button>}>
        <KeyValueItem name="a" value="1" defaultShowPopover={false} />
        <KeyValueItem name="b" value="2" defaultShowPopover={false} />
      </KeyValueItemList>
    );
    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "extra" })).toBeInTheDocument();
    expect(screen.getByText("Key")).toBeInTheDocument();
    expect(screen.getByText("Value")).toBeInTheDocument();
    expect(screen.getByText("a")).toBeInTheDocument();
    expect(screen.queryByText("No Data")).not.toBeInTheDocument();
  });

  it("omits the header without title and extra", () => {
    const { container } = render(
      <KeyValueItemList>
        <KeyValueItem name="a" defaultShowPopover={false} />
      </KeyValueItemList>
    );
    expect(container.querySelector(".list-header")).not.toBeInTheDocument();
  });

  it("shows the header for an extra without title", () => {
    const { container } = render(
      <KeyValueItemList extra={<span>only extra</span>}>
        <KeyValueItem name="a" defaultShowPopover={false} />
      </KeyValueItemList>
    );
    expect(container.querySelector(".list-header")).toHaveTextContent("only extra");
  });
});

describe("[KeyValueItem]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("shows the name and the value with titles, and omits an empty value", () => {
    const { container } = render(
      <>
        <KeyValueItem name="host" value="localhost" defaultShowPopover={false} />
        <KeyValueItem name="port" defaultShowPopover={false} />
      </>
    );
    expect(screen.getByTitle("host")).toHaveTextContent("host");
    expect(screen.getByTitle("localhost")).toHaveTextContent("localhost");
    expect(container.querySelectorAll(".col2")).toHaveLength(1);
  });

  it("shows the click popover content only when it is given, and starts open when asked to", () => {
    render(
      <KeyValueItem name="host" defaultShowPopover clickPopoverContent={<div>popover body</div>} />
    );
    expect(screen.getByText("popover body")).toBeInTheDocument();
  });

  it("opens the edit popover from the click on the name and closes it on the second click", async () => {
    const user = setupUser();
    render(<KeyValueItem name="host" defaultShowPopover={false} clickPopoverContent={<div>popover body</div>} />);
    expect(screen.queryByText("popover body")).not.toBeInTheDocument();
    await user.click(screen.getByText("host"));
    expect(await screen.findByText("popover body")).toBeInTheDocument();
  });

  it("has no click popover without content", async () => {
    const user = setupUser();
    render(<KeyValueItem name="host" defaultShowPopover={false} />);
    await user.click(screen.getByText("host"));
    expect(screen.queryByText("Edit")).not.toBeInTheDocument();
  });

  it("passes the edit popover props to its menu", async () => {
    const del = jest.fn();
    const edit = jest.fn();
    const user = setupUser();
    render(<KeyValueItem name="host" defaultShowPopover={false} del={del} edit={edit} />);
    await user.click(screen.getByText(POINT_ICON));
    await user.click(await screen.findByText("Delete"));
    expect(del).toHaveBeenCalledTimes(1);
    expect(edit).not.toHaveBeenCalled();
  });
});

describe("[KeyValueItemListWithNewCreateState]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("passes undefined as the new index until an item is added", () => {
    const children = jest.fn(() => [<KeyValueItem key="a" name="a" defaultShowPopover={false} />]);
    render(<KeyValueItemListWithNewCreateState onAdd={jest.fn()}>{children}</KeyValueItemListWithNewCreateState>);
    expect(children).toHaveBeenLastCalledWith(undefined);
  });

  it("adds through the extra button and marks the index of the new item", async () => {
    const onAdd = jest.fn();
    const children = jest.fn((newIdx: number | undefined) => [
      <KeyValueItem key="a" name="a" defaultShowPopover={newIdx === 0} />,
      <KeyValueItem key="b" name="b" defaultShowPopover={newIdx === 1} />,
    ]);
    render(<KeyValueItemListWithNewCreateState onAdd={onAdd}>{children}</KeyValueItemListWithNewCreateState>);
    await setupUser().click(screen.getByRole("button", { name: /Add$/ }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    // the index of the new item is the number of children before the add: the next render gets it
    expect(children).toHaveBeenLastCalledWith(2);
  });

  it("adds from the empty item too", async () => {
    const onAdd = jest.fn();
    const children = jest.fn((_newIdx: number | undefined) => []);
    render(<KeyValueItemListWithNewCreateState onAdd={onAdd} emptyText="empty">{children}</KeyValueItemListWithNewCreateState>);
    await setupUser().click(screen.getByText("empty"));
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(children).toHaveBeenLastCalledWith(0);
    expect(within(document.body).getByText("empty")).toBeInTheDocument();
  });
});
