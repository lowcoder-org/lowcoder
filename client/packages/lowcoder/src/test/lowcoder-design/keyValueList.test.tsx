import { render, screen } from "@testing-library/react";
import { KeyValueList } from "lowcoder-design/src/components/keyValueList";
import { setupUser } from "test/user.test.helpers";

const BIN_ICON = "icon-recycle-bin.svg";
const rows = (labels: string[]) => labels.map((label) => <span key={label}>{label}</span>);

describe("[KeyValueList]", () => {
  it("renders every row with a delete icon and one add button", () => {
    render(<KeyValueList list={rows(["one", "two"])} onAdd={jest.fn()} onDelete={jest.fn()} />);
    expect(screen.getByText("one")).toBeInTheDocument();
    expect(screen.getByText("two")).toBeInTheDocument();
    expect(screen.getAllByText(BIN_ICON)).toHaveLength(2);
    expect(screen.getByRole("button", { name: /Add/ })).toBeInTheDocument();
  });

  it("calls onAdd from the add button", async () => {
    const user = setupUser();
    const onAdd = jest.fn();
    render(<KeyValueList list={rows(["one"])} onAdd={onAdd} onDelete={jest.fn()} />);
    await user.click(screen.getByRole("button", { name: /Add/ }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("deletes the clicked row with its item and index", async () => {
    const user = setupUser();
    const onDelete = jest.fn();
    const list = rows(["one", "two", "three"]);
    render(<KeyValueList list={list} onAdd={jest.fn()} onDelete={onDelete} />);
    await user.click(screen.getAllByText(BIN_ICON)[1]);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith(list[1], 1);
  });

  it("refuses to delete the last remaining row", async () => {
    const user = setupUser();
    const onDelete = jest.fn();
    render(<KeyValueList list={rows(["only"])} onAdd={jest.fn()} onDelete={onDelete} />);
    await user.click(screen.getByText(BIN_ICON));
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("deletes the last remaining row when allowDeletingAll is set", async () => {
    const user = setupUser();
    const onDelete = jest.fn();
    const list = rows(["only"]);
    render(<KeyValueList list={list} onAdd={jest.fn()} onDelete={onDelete} allowDeletingAll />);
    await user.click(screen.getByText(BIN_ICON));
    expect(onDelete).toHaveBeenCalledWith(list[0], 0);
  });

  it("is read only when static: no delete icons and no add button", () => {
    render(<KeyValueList list={rows(["one", "two"])} onAdd={jest.fn()} onDelete={jest.fn()} isStatic />);
    expect(screen.getByText("one")).toBeInTheDocument();
    expect(screen.queryByText(BIN_ICON)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
  });

  it("wraps every row in its own branch indicator only when indicatorForAll is set", () => {
    const { container, rerender } = render(
      <KeyValueList list={rows(["one", "two"])} onAdd={jest.fn()} onDelete={jest.fn()} />
    );
    // without indicators the rows sit directly in the list container, next to each other and the add button
    expect((screen.getByText("one").parentElement as HTMLElement).parentElement).toBe(container.firstElementChild?.parentElement ?? container);
    rerender(<KeyValueList list={rows(["one", "two"])} onAdd={jest.fn()} onDelete={jest.fn()} indicatorForAll />);
    const indicator = (screen.getByText("one").parentElement as HTMLElement).parentElement as HTMLElement;
    expect(indicator).not.toBe(container);
    expect(indicator.children).toHaveLength(1);
    expect((screen.getByText("two").parentElement as HTMLElement).parentElement).not.toBe(indicator);
  });
});
