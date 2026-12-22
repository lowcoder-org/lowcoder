import { mountComp } from "test/compHarness.test.helpers";
import { screen } from "@testing-library/react";
import { LayoutMenuItemComp, LayoutMenuItemListComp } from "comps/comps/layout/layoutMenuItemComp";
import { setupUser } from "test/user.test.helpers";
import { renderEditorPanel } from "test/modulesNav/modulesNav.test.helpers";
import { reduxStore } from "redux/store/store";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { AppTypeEnum } from "constants/applicationConstants";
import { trans } from "i18n";

const labelsOf = (list: InstanceType<typeof LayoutMenuItemListComp>) => list.getView().map((item) => item.children.label.getView());
const keysOf = (list: InstanceType<typeof LayoutMenuItemListComp>) => list.getView().map((item) => item.getItemKey());

describe("LayoutMenuItemListComp", () => {
  it("adds a numbered default item with a generated key", async () => {
    const { comp } = await mountComp(LayoutMenuItemListComp, [{ label: "First", itemKey: "k1" }]);

    comp().addItem();

    expect(labelsOf(comp())).toEqual(["First", `${trans("menuItem")} 2`]);
    const [, added] = keysOf(comp());
    expect(added).toMatch(/\S+/);
    expect(added).not.toBe("k1");
  });

  it("adds a given item keeping its key, or generating one when the value has none", async () => {
    const { comp } = await mountComp(LayoutMenuItemListComp, []);

    comp().addItem({ label: "With key", itemKey: "mine" });
    comp().addItem({ label: "Without key" });

    expect(labelsOf(comp())).toEqual(["With key", "Without key"]);
    const [kept, generated] = keysOf(comp());
    expect(kept).toBe("mine");
    expect(generated).toMatch(/\S+/);
    expect(generated).not.toBe("mine");
  });

  it("deletes and moves items by index", async () => {
    const { comp } = await mountComp(LayoutMenuItemListComp, [
      { label: "A", itemKey: "a" },
      { label: "B", itemKey: "b" },
      { label: "C", itemKey: "c" },
    ]);

    comp().moveItem(0, 2);
    expect(labelsOf(comp())).toEqual(["B", "C", "A"]);

    comp().deleteItem(1);
    expect(labelsOf(comp())).toEqual(["B", "A"]);
  });

  it("migrates an item saved with an app into an open-app action keyed by the app id", async () => {
    const { comp } = await mountComp(LayoutMenuItemListComp, [
      {
        label: "Old",
        app: { appId: "legacy-app" },
        queryParam: [{ key: "q", value: "1" }],
        hashParam: [],
        hideWhenNoPermission: false,
      },
    ]);

    const [item] = comp().getView();
    const json = item.toJsonValue() as any;
    console.log("[layoutMenuItemComp] migrated", JSON.stringify(json.action));
    expect(item.getItemKey()).toBe("legacy-app");
    expect(json.action.compType).toBe("openApp");
    expect(json.action.comp.app.appId).toBe("legacy-app");
    expect(json.action.comp.queryParam).toEqual([{ key: "q", value: "1" }]);
    expect(json.action.comp.hideWhenNoPermission).toBe(false);
    expect(json).not.toHaveProperty("app");
    expect(json).not.toHaveProperty("queryParam");
  });

  it("gives a migrated item a generated key when its app has no id", async () => {
    const { comp } = await mountComp(LayoutMenuItemListComp, [{ label: "Old", app: {} }]);

    expect(comp().getView()[0].getItemKey()).toMatch(/\S+/);
  });

  it("leaves an item that has no app untouched", async () => {
    const { comp } = await mountComp(LayoutMenuItemListComp, [
      { label: "New", itemKey: "n1", action: { compType: "openURL", comp: { url: "https://x.test", newTab: true } } },
    ]);

    const json = comp().getView()[0].toJsonValue() as any;
    expect(json.itemKey).toBe("n1");
    expect(json.action).toEqual({ compType: "openURL", comp: expect.objectContaining({ url: "https://x.test", newTab: true }) });
  });
});

describe("LayoutMenuItemComp", () => {
  it("exposes its children as a view and the item key", async () => {
    const { comp } = await mountComp(LayoutMenuItemComp, { label: "Home", itemKey: "home", hidden: "true" });

    const view = comp().getView();
    expect(view.label).toBe("Home");
    expect(view.itemKey).toBe("home");
    expect(view.hidden).toBe(true);
    expect(comp().getItemKey()).toBe("home");
  });

  it("keeps a nested item list: a sub item is appended under the item", async () => {
    const { comp } = await mountComp(LayoutMenuItemComp, { label: "Parent", itemKey: "p" });

    comp().addSubItem({ label: "Child", itemKey: "c" });

    expect(comp().children.items.getView().map((child) => child.getItemKey())).toEqual(["c"]);
  });

  it("stores the collapsed state of the tree editor", async () => {
    const { comp } = await mountComp(LayoutMenuItemComp, { label: "Parent", itemKey: "p" });
    expect(comp().getCollapsed()).toBe(false);

    comp().setCollapsed(true);

    expect(comp().getCollapsed()).toBe(true);
  });

  it("sets the label from the chosen app in its property view", async () => {
    const user = setupUser();
    reduxStore.dispatch({
      type: ReduxActionTypes.FETCH_ALL_APPLICATIONS_SUCCESS,
      payload: [{ applicationId: "app-hr", name: "HR portal", applicationType: AppTypeEnum.Application, applicationStatus: "NORMAL" }],
    });
    const { mounted } = await renderEditorPanel(LayoutMenuItemComp, { label: "", itemKey: "x" }, (comp) => comp.getPropertyView());

    const [, appSelect] = screen.getAllByRole("combobox"); // the first one chooses the action type
    await user.click(appSelect);
    await user.click(await screen.findByRole("option", { name: "HR portal" }));

    expect(mounted.comp().children.label.getView()).toBe("HR portal");
    expect((mounted.comp().children.action.children.comp.children as any).app.getAppId()).toBe("app-hr");
  });
});
