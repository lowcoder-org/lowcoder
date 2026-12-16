// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { buildComp, mountAppRoot } from "test/compHarness.test.helpers";
import { HookListComp } from "./hookListComp";
import {
  DRAWER_CHILD_NAME,
  DRAWER_NAME,
  hookNamed,
  MODAL_CHILD_NAME,
  MODAL_NAME,
  overlayHooksDsl,
  PAGE_BUTTON_NAME,
} from "test/hooks/hooks.test.helpers";

/** The hooks every application gets when its DSL does not have them (`defaultHookListValue`), type by name. */
const DEFAULT_HOOKS: Record<string, string> = {
  urlParams: "url",
  dayJsLib: "dayjs",
  lodashJsLib: "_",
  utils: "utils",
  message: "message",
  toast: "toast",
  localStorage: "localStorage",
  currentUser: "currentUser",
  screenInfo: "screenInfo",
  theme: "theme",
};

const emptyDsl = (hooks: unknown[]) => ({ ui: { items: {}, layout: {} }, hooks });

async function mountHooks(hooks: unknown[]) {
  const app = await mountAppRoot(emptyDsl(hooks) as any);
  const list = () => app.root().children.hooks as any;
  const typesByName = () =>
    Object.fromEntries(
      Object.values(list().children).map((hook: any) => [hook.children.name.getView(), hook.children.compType.getView()])
    );
  return { app, list, typesByName };
}

describe("HookListComp defaults", () => {
  test("an application without hooks gets every default hook under its default name", async () => {
    const { typesByName } = await mountHooks([]);

    expect(typesByName()).toEqual(Object.fromEntries(Object.entries(DEFAULT_HOOKS).map(([type, name]) => [name, type])));
  });

  test("keeps a hook of a default type under the name it has, and adds only the missing types", async () => {
    const { typesByName } = await mountHooks([{ compType: "utils", name: "myUtils", comp: {} }]);

    const result = typesByName();
    expect(result.myUtils).toBe("utils");
    expect(result.utils).toBeUndefined();
    expect(Object.keys(result)).toHaveLength(Object.keys(DEFAULT_HOOKS).length);
    expect(result.toast).toBe("toast");
  });

  test("does not add a second hook of a type that is present more than once", async () => {
    const { list, typesByName } = await mountHooks([
      { compType: "toast", name: "toastA", comp: {} },
      { compType: "toast", name: "toastB", comp: {} },
    ]);

    const result = typesByName();
    expect(Object.keys(result).filter((name) => result[name] === "toast").sort()).toEqual(["toastA", "toastB"]);
    expect(Object.keys(list().children)).toHaveLength(Object.keys(DEFAULT_HOOKS).length + 1);
  });

  test("keeps hooks of types that are not defaults and places them first", async () => {
    const { list, typesByName } = await mountHooks([{ compType: "title", name: "pageTitle", comp: {} }]);

    expect(typesByName().pageTitle).toBe("title");
    expect(list().children["0"].children.name.getView()).toBe("pageTitle");
    expect(Object.keys(list().children)).toHaveLength(Object.keys(DEFAULT_HOOKS).length + 1);
  });
});

describe("HookListComp without a value", () => {
  test.each([["null", null], ["undefined", undefined]])("a list built from %s holds the default hooks", (_label, value) => {
    const list = buildComp(HookListComp, value as any) as any;

    const types = Object.values(list.children).map((hook: any) => hook.children.compType.getView());
    expect(types).toEqual(Object.keys(DEFAULT_HOOKS));
  });
});

describe("HookListComp lookups", () => {
  async function mountOverlays() {
    const app = await mountAppRoot(overlayHooksDsl(false) as any);
    return { app, list: () => app.root().children.hooks as any };
  }

  test("getAllCompItems holds the hooks and the comps inside their containers, by key", async () => {
    const { list } = await mountOverlays();

    const items = list().getAllCompItems();
    const namesOf = Object.values(items).map((item: any) => item.children.name.getView());

    expect(namesOf).toEqual(expect.arrayContaining([DRAWER_NAME, MODAL_NAME, DRAWER_CHILD_NAME, MODAL_CHILD_NAME, "toast"]));
    expect(namesOf).not.toContain(PAGE_BUTTON_NAME);
    // the comps inside an overlay keep the key they have in its grid (`d1`, `m1` of the DSL)
    expect(items.d1.children.name.getView()).toBe(DRAWER_CHILD_NAME);
    expect(items.m1.children.name.getView()).toBe(MODAL_CHILD_NAME);
  });

  test("nameAndExposingInfo has one entry per named comp, with the exposed property values", async () => {
    const { list } = await mountOverlays();

    const info = list().nameAndExposingInfo();

    expect(Object.keys(info)).toEqual(expect.arrayContaining([DRAWER_NAME, MODAL_NAME, DRAWER_CHILD_NAME, "localStorage", "utils"]));
    expect(info[DRAWER_NAME].propertyValue).toEqual({ visible: false });
    expect(info.localStorage.propertyValue).toEqual({ values: {} });
    expect(Object.keys(info.utils.methods)).toEqual(
      expect.arrayContaining(["isEditMode", "openUrl", "openApp", "copyToClipboard", "downloadFile", "logoutUser", "resetPassword"])
    );
  });

  test("nameAndExposingInfo leaves out a comp that has no name", async () => {
    const dsl = overlayHooksDsl(false);
    dsl.hooks.push({ compType: "toast", name: "", comp: {} } as any);
    const app = await mountAppRoot(dsl as any);

    const info = (app.root().children.hooks as any).nameAndExposingInfo();

    // the nameless toast is the only toast hook (a default is added only for a missing type), so no entry names a toast
    expect(Object.keys(info)).not.toContain("");
    expect(info.toast).toBeUndefined();
    expect(info[DRAWER_NAME]).toBeDefined();
  });

  test("getUITree keeps the ui hooks only, with the trees of the ones that hold comps", async () => {
    const { list } = await mountOverlays();

    const tree = list().getUITree();

    const itemNames = Object.values(tree.items).map((item: any) => item.children.name.getView());
    expect(itemNames.sort()).toEqual([DRAWER_NAME, MODAL_NAME, "toast"].sort());
    const childOf = (name: string) => {
      const key = Object.keys(tree.items).find((candidate) => (tree.items[candidate] as any).children.name.getView() === name) as string;
      return tree.children[key];
    };
    expect(Object.values(childOf(DRAWER_NAME).items).map((item: any) => item.children.name.getView())).toEqual([DRAWER_CHILD_NAME]);
    expect(Object.values(childOf(MODAL_NAME).items).map((item: any) => item.children.name.getView())).toEqual([MODAL_CHILD_NAME]);
    expect(Object.keys(tree.children)).toHaveLength(2);
  });

  test("findContainer returns the hook that holds the grid item, and nothing for an unknown key", async () => {
    const { app, list } = await mountOverlays();
    const drawerComp = hookNamed(app.root(), DRAWER_NAME).children.comp;
    const [drawerItemKey] = Object.keys(drawerComp.children.container.children.items.children);

    expect(list().findContainer(drawerItemKey)).toBe(drawerComp);
    expect(list().findContainer("noSuchItem")).toBeUndefined();
  });

  test("findParentContainer names the hook a comp sits in, and finds none for a hook itself", async () => {
    const { list } = await mountOverlays();

    expect(list().findParentContainer(MODAL_CHILD_NAME).children.name.getView()).toBe(MODAL_NAME);
    expect(list().findParentContainer(DRAWER_CHILD_NAME).children.name.getView()).toBe(DRAWER_NAME);
    expect(list().findParentContainer(DRAWER_NAME)).toBeUndefined();
  });

  test("findParentContainer with a container type only finds a parent of that type", async () => {
    const { list } = await mountOverlays();

    expect(list().findParentContainer(MODAL_CHILD_NAME, "modal").children.name.getView()).toBe(MODAL_NAME);
    expect(list().findParentContainer(MODAL_CHILD_NAME, "drawer")).toBeUndefined();
  });
});
