import { mountComp } from "test/compHarness.test.helpers";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Section } from "lowcoder-design";
import { menuPropertyView } from "comps/comps/navComp/components/MenuItemList";
import { navListComp } from "comps/comps/navComp/navItemComp";
import { LayoutMenuItemListComp } from "comps/comps/layout/layoutMenuItemComp";
import { setupUser } from "test/user.test.helpers";
import { renderEditorPanel } from "test/modulesNav/modulesNav.test.helpers";
import { trans } from "i18n";

const NavList = navListComp();
type NavListInstance = InstanceType<typeof NavList>;

const ITEMS = [
  {
    label: "Parent",
    items: [{ label: "Child one" }, { label: "Child two", items: [{ label: "Grandchild" }] }],
  },
  { label: "Solo" },
];
const POINT_ICON = "icon-three-point.svg";
const COLLAPSE_BUTTON = ".dnd-sortable-tree_simple_tree-item-collapse_button";

const panel = (comp: NavListInstance | InstanceType<typeof LayoutMenuItemListComp>) => (
  <Section name="Menu">{menuPropertyView(comp as NavListInstance)}</Section>
);
const labelsOf = (list: NavListInstance) => list.getView().map((item) => item.children.label.getView());
const pointIconOf = (label: string) => {
  const content = screen.getByText(label);
  return within(content.closest("div[class]")!.parentElement as HTMLElement).getByText(POINT_ICON);
};

describe("menuPropertyView with navigation items", () => {
  it("lists the items with their sub items, each under its parent", async () => {
    await renderEditorPanel(NavList, ITEMS, panel);

    ["Parent", "Child one", "Child two", "Grandchild", "Solo"].forEach((label) => expect(screen.getByText(label)).toBeInTheDocument());
    expect(screen.getByText(trans("navigation.itemsDesc"))).toBeInTheDocument();
  });

  it("shows the untitled text for an item without a label", async () => {
    await renderEditorPanel(NavList, [{ label: "" }], panel);

    expect(screen.getByText(trans("untitled"))).toBeInTheDocument();
  });

  it("adds a numbered item at the end with the new-item button", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavList, ITEMS, panel);

    await user.click(screen.getByText(trans("newItem")));

    expect(labelsOf(mounted.comp())).toEqual(["Parent", "Solo", `${trans("menuItem")} 3`]);
    expect(await screen.findByText(`${trans("menuItem")} 3`)).toBeInTheDocument();
  });

  it("deletes the item whose menu offers delete, and only that one", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavList, ITEMS, panel);

    await user.click(pointIconOf("Solo"));
    await user.click(await screen.findByText(trans("delete")));

    expect(labelsOf(mounted.comp())).toEqual(["Parent"]);
    await waitFor(() => expect(screen.queryByText("Solo")).toBeNull());
  });

  it("deletes a nested item by its path", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavList, ITEMS, panel);

    await user.click(pointIconOf("Grandchild"));
    await user.click(await screen.findByText(trans("delete")));

    const parent = mounted.comp().getView()[0];
    expect(parent.children.items.getView().map((child) => child.children.label.getView())).toEqual(["Child one", "Child two"]);
    expect(parent.children.items.getView()[1].children.items.getView()).toHaveLength(0);
  });

  it("adds a numbered sub item under the item whose menu offers it", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavList, ITEMS, panel);

    await user.click(pointIconOf("Solo"));
    await user.click(await screen.findByText(trans("navigation.addText")));

    const solo = mounted.comp().getView()[1];
    expect(solo.children.items.getView().map((child) => child.children.label.getView())).toEqual(["Sub Menu 1"]);
  });

  it("counts the existing sub items when it numbers a new one", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavList, ITEMS, panel);

    await user.click(pointIconOf("Parent"));
    await user.click(await screen.findByText(trans("navigation.addText")));

    const parent = mounted.comp().getView()[0];
    expect(parent.children.items.getView().map((child) => child.children.label.getView())).toEqual(["Child one", "Child two", "Sub Menu 3"]);
  });

  it("adds a sub item under a nested item by its path", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavList, ITEMS, panel);

    await user.click(pointIconOf("Child two"));
    await user.click(await screen.findByText(trans("navigation.addText")));

    const childTwo = mounted.comp().getView()[0].children.items.getView()[1];
    expect(childTwo.children.items.getView().map((child) => child.children.label.getView())).toEqual(["Grandchild", "Sub Menu 2"]);
  });

  it("does not fold an item when the free area of its row is clicked", async () => {
    const { mounted } = await renderEditorPanel(NavList, ITEMS, panel);
    const row = screen.getByText("Parent").parentElement as HTMLElement;

    [fireEvent.click, fireEvent.mouseDown, fireEvent.pointerDown].forEach((fire) => fire(row));

    expect(mounted.comp().getView()[0].getCollapsed()).toBe(false);
    expect(screen.getByText("Child one")).toBeInTheDocument();
  });

  it("opens the editor of an item when its label is clicked, showing the label of that item", async () => {
    const user = setupUser();
    await renderEditorPanel(NavList, ITEMS, panel);
    expect(screen.queryByText(trans("edit"))).toBeNull();

    await user.click(screen.getByText("Solo"));

    expect(await screen.findByText(trans("edit"))).toBeInTheDocument();
    expect(screen.getByText(trans("label"))).toBeInTheDocument();
    expect(screen.getByText(trans("navItemComp.active"))).toBeInTheDocument();
  });

  it("keeps the collapsed state of an item when it is folded, and the other items as they are", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavList, ITEMS, panel);
    expect(mounted.comp().getView().map((item) => item.getCollapsed())).toEqual([false, false]);

    await user.click(document.querySelectorAll(COLLAPSE_BUTTON)[0]);

    await waitFor(() => expect(mounted.comp().getView().map((item) => item.getCollapsed())).toEqual([true, false]));
    expect(labelsOf(mounted.comp())).toEqual(["Parent", "Solo"]);
    expect(mounted.comp().getView()[0].children.items.getView()).toHaveLength(2);
  });
});

describe("menuPropertyView with layout menu items", () => {
  const LAYOUT_ITEMS = [{ label: "First", itemKey: "first" }, { label: "Second", itemKey: "second" }];

  it("adds an item with a generated key and deletes another", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(LayoutMenuItemListComp, LAYOUT_ITEMS, panel);

    await user.click(screen.getByText(trans("newItem")));
    await user.click(pointIconOf("First"));
    await user.click(await screen.findByText(trans("delete")));

    const items = mounted.comp().getView();
    expect(items.map((item) => item.children.label.getView())).toEqual(["Second", `${trans("menuItem")} 3`]);
    expect(items[1].getItemKey()).toMatch(/\S+/);
  });

  it("adds a sub item to a layout item", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(LayoutMenuItemListComp, LAYOUT_ITEMS, panel);

    await user.click(pointIconOf("Second"));
    await user.click(await screen.findByText(trans("navigation.addText")));

    expect(mounted.comp().getView()[1].children.items.getView().map((item) => item.children.label.getView())).toEqual(["Sub Menu 1"]);
  });
});

describe("menuPropertyView items that are empty", () => {
  it("shows only the header and the new-item button when there are no items", async () => {
    const { mounted } = await renderEditorPanel(NavList, [], panel);

    expect(screen.getByText(trans("newItem"))).toBeInTheDocument();
    expect(mounted.comp().getView()).toHaveLength(0);
  });

  it("is built from a list comp without a view", async () => {
    const { comp } = await mountComp(NavList, ITEMS);

    expect(() => panel(comp())).not.toThrow();
  });
});
