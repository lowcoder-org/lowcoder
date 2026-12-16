import { mountComp } from "test/compHarness.test.helpers";
import { NavItemComp, navListComp } from "comps/comps/navComp/navItemComp";
import { trans } from "i18n";

const NavList = navListComp();

describe("NavItemComp", () => {
  it("exposes its children as a view", async () => {
    const { comp } = await mountComp(NavItemComp, { label: "Home", hidden: "true", disabled: "false", active: "true" });

    const view = comp().getView();
    expect(view.label).toBe("Home");
    expect(view.hidden).toBe(true);
    expect(view.disabled).toBe(false);
    expect(view.active).toBe(true);
  });

  it("adds a sub item to its own list", async () => {
    const { comp } = await mountComp(NavItemComp, { label: "Parent" });

    comp().addSubItem({ label: "Child" });

    expect(comp().children.items.getView().map((item) => item.children.label.getView())).toEqual(["Child"]);
  });

  it("stores the collapsed state of the tree editor", async () => {
    const { comp } = await mountComp(NavItemComp, { label: "Parent" });
    expect(comp().getCollapsed()).toBe(false);

    comp().setCollapsed(true);

    expect(comp().getCollapsed()).toBe(true);
  });

  it("exposes the label, icon, flags and sub items to the app, nested", async () => {
    const { comp } = await mountComp(NavItemComp, {
      label: "Parent",
      hidden: "false",
      disabled: "true",
      active: "false",
      items: [{ label: "Child", active: "true" }],
    });

    const node = comp().exposingNode();
    const exposed = (node as any).evaluate();
    console.log("[navItemComp] exposed", JSON.stringify(exposed));
    expect(exposed.label).toBe("Parent");
    expect(exposed.disabled).toBe(true);
    expect(exposed.items).toHaveLength(1);
    expect(exposed.items[0].label).toBe("Child");
    expect(exposed.items[0].active).toBe(true);
  });
});

describe("NavItemListComp", () => {
  it("adds a numbered default item, or the given one", async () => {
    const { comp } = await mountComp(NavList, [{ label: "First" }]);

    comp().addItem();
    comp().addItem({ label: "Given" });

    expect(comp().getView().map((item) => item.children.label.getView())).toEqual(["First", `${trans("menuItem")} 2`, "Given"]);
  });

  it("deletes and moves items by index", async () => {
    const { comp } = await mountComp(NavList, [{ label: "A" }, { label: "B" }, { label: "C" }]);

    comp().moveItem(2, 0);
    expect(comp().getView().map((item) => item.children.label.getView())).toEqual(["C", "A", "B"]);

    comp().deleteItem(1);
    expect(comp().getView().map((item) => item.children.label.getView())).toEqual(["C", "B"]);
  });

  it("drops the removed item key from every level of a saved item", async () => {
    const { comp } = await mountComp(NavList, [{ label: "Old", itemKey: "k1", items: [{ label: "Older", itemKey: "k2" }] }]);

    const json = comp().toJsonValue() as any[];
    expect(json[0].label).toBe("Old");
    expect(json[0].items[0].label).toBe("Older");
    expect(JSON.stringify(json)).not.toContain("itemKey");
  });

  it("keeps an empty saved item as it is", async () => {
    const { comp } = await mountComp(NavList, [null]);

    expect(comp().getView()).toHaveLength(1);
  });
});
