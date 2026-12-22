import { render, screen, waitFor } from "@testing-library/react";
import { CustomPopover, EditPopover, SimplePopover } from "lowcoder-design/src/components/popover";
import { ActiveTextColor } from "lowcoder-design/src/constants/style";
import { setupUser } from "test/user.test.helpers";

const TRIGGER = "trigger";
const BOX_TITLE = "Box title";
const BOX_CONTENT = "box content";
const CLOSE_ICON = "icon-flokclose.svg";
const POINT_ICON = "icon-three-point.svg";

describe("[popover] SimplePopover", () => {
  it("is controlled: a click on the child asks the owner to open it, and `visible` shows the box", async () => {
    const user = setupUser();
    const setVisible = jest.fn();
    const { rerender } = render(
      <SimplePopover title={BOX_TITLE} content={BOX_CONTENT} visible={false} setVisible={setVisible}>
        <button>{TRIGGER}</button>
      </SimplePopover>
    );
    expect(screen.queryByText(BOX_TITLE)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: TRIGGER }));
    expect(setVisible.mock.calls[0][0]).toBe(true);
    // the owner has not changed `visible`, so nothing is shown
    expect(screen.queryByText(BOX_TITLE)).not.toBeInTheDocument();

    rerender(
      <SimplePopover title={BOX_TITLE} content={BOX_CONTENT} visible setVisible={setVisible}>
        <button>{TRIGGER}</button>
      </SimplePopover>
    );
    expect(await screen.findByText(BOX_TITLE)).toBeInTheDocument();
    expect(screen.getByText(BOX_CONTENT)).toBeInTheDocument();
  });

  it("asks the owner to close it from the close icon of the box", async () => {
    const user = setupUser();
    const setVisible = jest.fn();
    render(
      <SimplePopover title={BOX_TITLE} content={BOX_CONTENT} visible setVisible={setVisible}>
        <button>{TRIGGER}</button>
      </SimplePopover>
    );
    await user.click(await screen.findByText(CLOSE_ICON));
    expect(setVisible).toHaveBeenCalledWith(false);
  });

  it("does not fail when the owner gave no setVisible", async () => {
    const user = setupUser();
    render(
      <SimplePopover title={BOX_TITLE} content={BOX_CONTENT} visible scrollable>
        <button>{TRIGGER}</button>
      </SimplePopover>
    );
    await user.click(await screen.findByText(CLOSE_ICON));
    expect(screen.getByText(BOX_CONTENT)).toBeInTheDocument();
  });
});

describe("[popover] CustomPopover", () => {
  it("keeps its own state: opens on click and closes from the close icon", async () => {
    const user = setupUser();
    render(
      <CustomPopover title={BOX_TITLE} content={BOX_CONTENT} defaultVisible={false}>
        <button>{TRIGGER}</button>
      </CustomPopover>
    );
    expect(screen.queryByText(BOX_TITLE)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: TRIGGER }));
    expect(await screen.findByText(BOX_CONTENT)).toBeInTheDocument();
    await user.click(screen.getByText(CLOSE_ICON));
    await waitFor(() => expect(screen.queryByText(BOX_CONTENT)).not.toBeVisible());
  });

  it("starts open when defaultVisible is set, for both placements", async () => {
    const { rerender } = render(
      <CustomPopover title={BOX_TITLE} content={BOX_CONTENT} defaultVisible>
        <button>{TRIGGER}</button>
      </CustomPopover>
    );
    expect(await screen.findByText(BOX_TITLE)).toBeInTheDocument();
    rerender(
      <CustomPopover title="Query box" content={BOX_CONTENT} defaultVisible type="query" scrollable>
        <button>{TRIGGER}</button>
      </CustomPopover>
    );
    expect(await screen.findByText("Query box")).toBeInTheDocument();
  });
});

describe("[popover] EditPopover", () => {
  const ITEM_CLICK = jest.fn();

  it("shows the default three point trigger and opens an empty menu when no action is given", async () => {
    const user = setupUser();
    render(<EditPopover />);
    await user.click(screen.getByText(POINT_ICON));
    // no action: the menu holds only its two spacers, so none of the action labels exist
    for (const label of ["Add", "Edit", "Duplicate", "Rename", "Delete"]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("offers the actions that were given, in order, and each one runs once and closes the menu", async () => {
    const user = setupUser();
    const actions = { add: jest.fn(), edit: jest.fn(), copy: jest.fn(), rename: jest.fn(), del: jest.fn() };
    render(<EditPopover {...actions} />);

    const order = ["Add", "Edit", "Duplicate", "Rename", "Delete"] as const;
    const fns = [actions.add, actions.edit, actions.copy, actions.rename, actions.del];
    for (let i = 0; i < order.length; i++) {
      await user.click(screen.getByText(POINT_ICON));
      const labels = (await screen.findAllByText(/^(Add|Edit|Duplicate|Rename|Delete)$/)).map((el) => el.textContent);
      expect(labels).toEqual([...order]);
      await user.click(screen.getByText(order[i]));
      // the clicked action ran once; the ones after it have not run
      expect(fns[i]).toHaveBeenCalledTimes(1);
      fns.slice(i + 1).forEach((fn) => expect(fn).not.toHaveBeenCalled());
      await waitFor(() => expect(screen.queryByText(order[i])).not.toBeVisible());
    }
  });

  it("uses addText for the add action when given", async () => {
    const user = setupUser();
    const add = jest.fn();
    render(<EditPopover add={add} addText="New row" />);
    await user.click(screen.getByText(POINT_ICON));
    await user.click(await screen.findByText("New row"));
    expect(add).toHaveBeenCalledTimes(1);
  });

  it("lists custom items first, marks delete items red and runs their handler", async () => {
    const user = setupUser();
    ITEM_CLICK.mockReset();
    render(
      <EditPopover
        items={[
          { text: "Move up", onClick: ITEM_CLICK },
          { text: "Remove", onClick: ITEM_CLICK, type: "delete" },
        ]}
        edit={jest.fn()}
      />
    );
    await user.click(screen.getByText(POINT_ICON));
    const labels = (await screen.findAllByText(/^(Move up|Remove|Edit)$/)).map((el) => el.textContent);
    expect(labels).toEqual(["Move up", "Remove", "Edit"]);
    expect(screen.getByText("Remove")).toHaveStyle({ color: "#F73131" });
    expect(screen.getByText("Move up")).toHaveStyle({ color: "#333333" });
    await user.click(screen.getByText("Remove"));
    expect(ITEM_CLICK).toHaveBeenCalledTimes(1);
  });

  it("does not let a click on the trigger or on a menu entry reach the surrounding element", async () => {
    const user = setupUser();
    const outer = jest.fn();
    const del = jest.fn();
    render(
      <div onClick={outer}>
        <EditPopover del={del} />
      </div>
    );
    await user.click(screen.getByText(POINT_ICON));
    expect(outer).not.toHaveBeenCalled();
    await user.click(await screen.findByText("Delete"));
    expect(del).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it("colors its trigger with the active color while the menu is open and keeps the child's own style", async () => {
    const user = setupUser();
    render(
      <EditPopover del={jest.fn()}>
        <button style={{ color: "rgb(1, 2, 3)", width: "40px" }}>custom trigger</button>
      </EditPopover>
    );
    const trigger = screen.getByRole("button", { name: "custom trigger" });
    expect(trigger).toHaveStyle({ color: "rgb(1, 2, 3)", width: "40px" });
    await user.click(trigger);
    await screen.findByText("Delete");
    expect(trigger).toHaveStyle({ color: ActiveTextColor, width: "40px" });
  });

  it("lets popover props such as `open` override its own state", async () => {
    render(<EditPopover open del={jest.fn()} />);
    expect(await screen.findByText("Delete")).toBeInTheDocument();
  });
});
