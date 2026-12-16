import { default as AntdMenu } from "antd/es/menu";
import { render, screen } from "@testing-library/react";
import { DropdownMenu, DropDownSubMenu, Menu, MenuItemWithDelete } from "lowcoder-design/src/components/Menu";
import { MenuItem, FormItem } from "lowcoder-design/src/components/MenuItem";
import { setupUser } from "test/user.test.helpers";

describe("[Menu]", () => {
  const items = [
    { key: "a", label: "Alpha" },
    { key: "b", label: "Bravo" },
  ];

  it("lists its items and reports the selected key", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(<Menu items={items} onClick={onClick} />);
    await user.click(screen.getByText("Bravo"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].key).toBe("b");
  });

  it("shows a create button only when configured and calls its handler", async () => {
    const user = setupUser();
    const onCreate = jest.fn();
    const { rerender } = render(<Menu items={items} />);
    expect(screen.queryByText("New item")).not.toBeInTheDocument();
    rerender(<Menu items={items} createBtnConfig={{ text: "New item", onClick: onCreate }} />);
    await user.click(screen.getByRole("button", { name: /New item/ }));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });

  it("DropdownMenu lists its items too", () => {
    render(<DropdownMenu items={items} />);
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  it("DropDownSubMenu opens its sub items on hover and reports the one clicked", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(
      <DropdownMenu mode="vertical" onClick={onClick}>
        <DropDownSubMenu key="group" title="Group">
          <AntdMenu.Item key="child">Child entry</AntdMenu.Item>
        </DropDownSubMenu>
      </DropdownMenu>
    );
    expect(screen.queryByText("Child entry")).not.toBeInTheDocument();
    await user.hover(screen.getByText("Group"));
    await user.click(await screen.findByText("Child entry"));
    expect(onClick.mock.calls[0][0].key).toBe("child");
  });
});

describe("[MenuItemWithDelete]", () => {
  it("shows the content and, only when asked, a delete icon that calls onDelete", async () => {
    const user = setupUser();
    const onDelete = jest.fn();
    const { rerender } = render(
      <MenuItemWithDelete onDelete={onDelete}>
        <span>entry</span>
      </MenuItemWithDelete>
    );
    expect(screen.getByText("entry")).toBeInTheDocument();
    expect(screen.queryByText("icon-recycle-bin.svg")).not.toBeInTheDocument();
    rerender(
      <MenuItemWithDelete showDelete onDelete={onDelete}>
        <span>entry</span>
      </MenuItemWithDelete>
    );
    await user.click(screen.getByText("icon-recycle-bin.svg"));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});

describe("[MenuItem]", () => {
  it("shows its label with a drag handle", () => {
    render(<MenuItem label="Row" />);
    expect(screen.getByText("Row")).toBeInTheDocument();
    expect(screen.getByText("icon-drag.svg")).toBeInTheDocument();
  });

  it("uses the default width and colour, or the ones given", () => {
    const { container, rerender } = render(<MenuItem label="Row" />);
    expect(container.firstElementChild).toHaveStyle({ width: "280px", background: "#f5f5f6" });
    rerender(<MenuItem label="Row" width={150} colorChange={1} />);
    expect(container.firstElementChild).toHaveStyle({ width: "150px", background: "#E1E3EB" });
  });

  it("FormItem lists a title and label per configured entry", () => {
    render(
      <FormItem
        config={[
          { title: "Name", label: "Ada" },
          { title: "Role", label: "Admin" },
        ]}
      />
    );
    for (const text of ["Name", "Ada", "Role", "Admin"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getAllByText("icon-three-point.svg")).toHaveLength(2);
  });
});
