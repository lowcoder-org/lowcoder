import { EMPTY_APP_DSL, mountAppRoot, mountComp } from "test/compHarness.test.helpers";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { NavLayout } from "comps/comps/layout/navLayout";
import { setupUser } from "test/user.test.helpers";
import {
  declarationsOf,
  firedEvents,
  injectedCss,
  recordedEvent,
  recordStyleWrites,
  renderEditorPanel,
  renderLayoutView,
  spyHistoryPush,
  spyWindowOpen,
} from "test/modulesNav/modulesNav.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");

const HOME_URL = "https://home.test/page";
const EXTERNAL_URL = "https://external.test/page";
const SECRET_URL = "https://secret.test/page";
const CLICK_EVENT = "nav-clicked";
/** The property panel renders the sortable menu tree and every style control: about 3 s alone, more under load. */
const PROPERTY_VIEW_TIMEOUT_MS = 20000;

const openUrl = (url: string, newTab = false) => ({ compType: "openURL", comp: { url, newTab } });

/**
 * Home, Dashboard (an app with a query parameter) and Blog (a new tab) at the top level; Reports with Daily and External
 * under it; and a hidden item. The top level ones are clicked in most tests: a click on a nested leaf runs its handlers
 * once per ancestor (COV-DEF-301).
 */
const ITEMS = [
  { label: "Home", itemKey: "home", action: openUrl(HOME_URL) },
  {
    label: "Dashboard",
    itemKey: "dashboard",
    action: { compType: "openApp", comp: { app: { appId: "" }, queryParam: [{ key: "range", value: "day" }], hashParam: [] } },
  },
  { label: "Blog", itemKey: "blog", action: openUrl(EXTERNAL_URL, true) },
  {
    label: "Reports",
    itemKey: "reports",
    items: [
      { label: "Daily", itemKey: "daily", action: { compType: "openApp", comp: { app: { appId: "" }, queryParam: [], hashParam: [] } } },
      { label: "External", itemKey: "external", action: openUrl(EXTERNAL_URL, true) },
    ],
  },
  { label: "Secret", itemKey: "secret", hidden: "true", action: openUrl(SECRET_URL) },
];

const manual = (extra: object = {}) => ({ items: ITEMS, onEvent: [recordedEvent("click", CLICK_EVENT)], ...extra });

const JSON_ITEMS = [
  {
    label: "Docs",
    key: "docs",
    icon: "https://img.test/docs.png",
    action: { url: "https://docs.test/start", newTab: false },
    children: [
      { label: "Guide", key: "guide", action: { url: "https://docs.test/guide", newTab: false } },
      { label: "Blog", key: "blog", action: { url: "https://blog.test/", newTab: true } },
    ],
  },
  { label: "Hidden", key: "hidden", hidden: true, action: { url: "https://hidden.test/" } },
  { label: "Plain", key: "plain" },
];
const jsonMode = (extra: object = {}) => ({
  dataOptionType: "json",
  jsonItems: JSON.stringify(JSON_ITEMS),
  onEvent: [recordedEvent("click", CLICK_EVENT)],
  ...extra,
});

const menuItem = (name: string) => screen.getByRole("menuitem", { name });
const isSelected = (name: string) => menuItem(name).classList.contains("ant-menu-item-selected");
const pageFrame = () => document.querySelector("main iframe");

describe("NavLayout menu (manual items)", () => {
  it("lists the visible items with their sub items and leaves out the hidden one", async () => {
    await renderLayoutView(NavLayout, manual({ position: "left" }), { route: { appPageId: "external" } });

    const names = screen.getAllByRole("menuitem").map((item) => item.textContent);
    console.log("[navLayout] menu items", names);
    expect(names).toEqual(["Home", "Dashboard", "Blog", "Reports", "Daily", "External"]);
  });

  it("selects the first visible leaf and shows its page when the url names no page", async () => {
    await renderLayoutView(NavLayout, manual());

    expect(isSelected("Home")).toBe(true);
    expect(screen.queryByRole("menuitem", { name: "Daily" })).toBeNull(); // the submenu is closed
    expect(pageFrame()).toHaveAttribute("src", HOME_URL);
  });

  it("selects the page named in the url, opens its parent submenu and shows its page", async () => {
    await renderLayoutView(NavLayout, manual(), { route: { appPageId: "external" } });

    expect(isSelected("External")).toBe(true);
    expect(isSelected("Home")).toBe(false);
    expect(screen.getByText("Reports").closest("li")).toHaveClass("ant-menu-submenu-open");
    expect(pageFrame()).toHaveAttribute("src", EXTERNAL_URL);
  });

  it("keeps the submenu closed when the selected page is a top level item", async () => {
    await renderLayoutView(NavLayout, manual(), { route: { appPageId: "home" } });

    expect(screen.getByText("Reports").closest("li")).not.toHaveClass("ant-menu-submenu-open");
  });

  it.each([
    ["a hidden item", "secret"],
    ["an unknown page", "no-such-page"],
  ])("shows an empty page when the url names %s", async (_label, appPageId) => {
    await renderLayoutView(NavLayout, manual(), { route: { appPageId } });

    expect(pageFrame()).toBeNull();
    expect(screen.queryByText("Secret")).toBeNull();
  });

  it("runs the click event and navigates with the query parameters of an app item", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    const open = spyWindowOpen();
    await renderLayoutView(NavLayout, manual(), { route: { applicationId: "app-42", viewMode: "view" } });

    await user.click(menuItem("Dashboard"));

    expect(firedEvents()).toEqual([CLICK_EVENT]);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/apps/app-42/view/dashboard?range=day");
    expect(open).not.toHaveBeenCalled();
  });

  it("opens an item set to a new tab in a new tab and does not navigate", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    const open = spyWindowOpen();
    await renderLayoutView(NavLayout, manual());

    await user.click(menuItem("Blog"));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(EXTERNAL_URL, "_blank");
    expect(push).not.toHaveBeenCalled();
    expect(firedEvents()).toEqual([CLICK_EVENT]);
  });

  it("runs the action of a nested leaf", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    await renderLayoutView(NavLayout, manual(), { route: { appPageId: "external" } });

    await user.click(menuItem("Daily"));

    expect(push).toHaveBeenCalledWith("/apps/app1/edit/daily");
  });

  it("runs the click event and the action of the parent when the title of a submenu is clicked", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    await renderLayoutView(NavLayout, manual());

    await user.click(screen.getByText("Reports"));

    expect(firedEvents()).toEqual([CLICK_EVENT]);
    expect(push).toHaveBeenCalledWith("/apps/app1/edit/reports");
  });

  it("shows the menu of a newly added item without touching the others", async () => {
    const view = await renderLayoutView(NavLayout, manual());

    view.comp().children.items.addItem({ label: "Added", itemKey: "added" });

    await waitFor(() => expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toContain("Added"));
    expect(isSelected("Home")).toBe(true);
  });
});

describe("NavLayout position and collapse", () => {
  it.each([
    ["left", "aside", "inline"],
    ["right", "aside", "inline"],
    ["top", "header", "horizontal"],
    ["bottom", "footer", "horizontal"],
  ])("puts the %s menu in a %s and lays it out %s", async (position, tag, mode) => {
    const { view } = await renderLayoutView(NavLayout, manual({ position }), { route: { appPageId: "home" } });

    const holder = view.container.querySelector(tag);
    expect(holder).not.toBeNull();
    expect(holder!.querySelector("ul.ant-menu")).toHaveClass(`ant-menu-${mode}`);
    expect(view.container.querySelector("main")).not.toBeNull();
  });

  it("puts a right menu after the content and a left menu before it", async () => {
    const left = await renderLayoutView(NavLayout, manual({ position: "left" }));
    const leftChildren = Array.from(left.view.container.querySelector("main")!.parentElement!.children).map((el) => el.tagName);
    left.view.unmount();
    const right = await renderLayoutView(NavLayout, manual({ position: "right" }));
    const rightChildren = Array.from(right.view.container.querySelector("main")!.parentElement!.children).map((el) => el.tagName);

    expect(leftChildren).toEqual(["ASIDE", "MAIN"]);
    expect(rightChildren).toEqual(["MAIN", "ASIDE"]);
  });

  it("uses the configured width and collapses the side menu to icons", async () => {
    const { view } = await renderLayoutView(NavLayout, manual({ position: "left", width: "300", collapse: true }));

    const side = view.container.querySelector("aside")!;
    expect(side).toHaveClass("ant-layout-sider-collapsed");
    expect(side).toHaveStyle({ width: "80px" });
    expect(side.querySelector("ul.ant-menu")).toHaveClass("ant-menu-inline-collapsed");
  });

  it("gives the side menu the configured width when it is not collapsed", async () => {
    const { view } = await renderLayoutView(NavLayout, manual({ position: "left", width: "300" }));

    expect(view.container.querySelector("aside")).toHaveStyle({ width: "300px" });
  });

  it.each([
    ["left", "borderRight"],
    ["right", "borderLeft"],
    ["top", "borderBottom"],
    ["bottom", "borderTop"],
  ] as const)("with the menu at the %s, borders only its %s: the side that touches the content", async (position, bordered) => {
    const { view } = await renderLayoutView(NavLayout, manual({ position }));

    const menu = view.container.querySelector("ul.ant-menu") as HTMLElement;
    const sides = ["borderRight", "borderLeft", "borderTop", "borderBottom"] as const;
    sides.forEach((side) => {
      if (side === bordered) {
        expect(menu.style[side]).toContain("1px solid");
      } else {
        // jsdom reads the written `none` back as an empty value
        expect(menu.style[side]).not.toContain("solid");
      }
    });
  });
});

describe("NavLayout canvas settings and view mode", () => {
  const canvas = async (settings: object) => {
    const app = await mountAppRoot({ ...(EMPTY_APP_DSL as object), settings } as any);
    return renderLayoutView(NavLayout, manual(), { editorState: app.editorState() });
  };

  it("applies the canvas background, image and padding of the app settings", async () => {
    const { view } = await canvas({
      gridBg: "rgb(1, 2, 3)",
      gridBgImage: "https://img.test/bg.png",
      gridBgImageRepeat: "repeat-x",
      gridBgImageSize: "contain",
      gridBgImagePosition: "top",
      gridBgImageOrigin: "border-box",
      gridPaddingX: 7,
      gridPaddingY: 9,
    });

    const content = view.container.querySelector("main") as HTMLElement;
    const layout = content.parentElement as HTMLElement;
    expect(content).toHaveStyle({ padding: "9px 7px", backgroundColor: "rgb(1, 2, 3)" });
    expect(content.style.backgroundImage).toBe("url(https://img.test/bg.png)");
    expect(content.style.backgroundRepeat).toBe("repeat-x");
    expect(content.style.backgroundSize).toBe("contain");
    expect(content.style.backgroundPosition).toBe("top");
    expect(content.style.backgroundOrigin).toBe("border-box");
    expect(layout).toHaveStyle({ backgroundColor: "rgb(1, 2, 3)" });
  });

  it("uses the default image placement and no padding when the settings name none", async () => {
    const { view } = await canvas({ gridBgImage: "https://img.test/bg.png" });

    const content = view.container.querySelector("main") as HTMLElement;
    expect(content).toHaveStyle({ padding: "0px 0px" });
    expect(content.style.backgroundRepeat).toBe("no-repeat");
    expect(content.style.backgroundSize).toBe("cover");
    expect(content.style.backgroundPosition).toBe("center");
    expect(content.style.backgroundOrigin).toBe("padding-box");
  });

  it("paints no canvas background when the settings have no color and no image", async () => {
    const { view } = await canvas({});

    const content = view.container.querySelector("main") as HTMLElement;
    expect(content.style.backgroundImage).toBe("");
    expect(content.style.backgroundColor).toBe("");
  });

  it("fills the viewport in the editor and leaves the height to the page in the preview", async () => {
    const editor = await renderLayoutView(NavLayout, manual(), { route: { viewMode: "edit" } });
    const editorHeight = (editor.view.container.querySelector("main")!.parentElement as HTMLElement).style.height;
    editor.view.unmount();
    const preview = await renderLayoutView(NavLayout, manual(), { route: { viewMode: "preview" } });
    const previewHeight = (preview.view.container.querySelector("main")!.parentElement as HTMLElement).style.height;

    expect(editorHeight).toBe("100vh");
    expect(previewHeight).toBe("");
  });

  it("draws the menu with a background image on top of the navigation background", async () => {
    const backgrounds = recordStyleWrites(["background"]);

    await renderLayoutView(NavLayout, manual({ backgroundImage: "https://img.test/nav.png" }));

    expect(backgrounds.background.some((value) => value.startsWith("center / cover url('https://img.test/nav.png') no-repeat, "))).toBe(true);
  });
});

describe("NavLayout menu margins (height and width of the menu)", () => {
  const writesFor = async (margin: string) => {
    const writes = recordStyleWrites(["height", "width"]);
    await renderLayoutView(NavLayout, manual({ position: "left", navStyle: { margin } }));
    // the menu is the only element that gets a calc() height
    return {
      height: writes.height.find((value) => value.startsWith("calc(100% - ")),
      width: writes.width.find((value) => value.startsWith("calc(100% - ")),
    };
  };

  it.each([
    ["two values (vertical, horizontal)", "4px 6px", "calc(100% - (4px + 4px))", "calc(100% - (6px + 6px))"],
    ["four values (top, right, bottom, left)", "1px 2px 3px 5px", "calc(100% - (1px + 3px))", "calc(100% - (2px + 5px))"],
  ])("subtracts the margins of %s", async (_label, margin, height, width) => {
    const { height: h, width: w } = await writesFor(margin);

    console.log(`[navLayout] margin ${margin} -> height ${h}, width ${w}`);
    expect(h).toBe(height);
    expect(w).toBe(width);
  });

  it("subtracts the horizontal margin twice for a single value", async () => {
    const { width } = await writesFor("5px");

    expect(width).toBe("calc(100% - (5px + 5px))");
  });

  describe("a single margin value", () => {
    let height: string | undefined;
    beforeEach(async () => {
      ({ height } = await writesFor("5px"));
    });

    it("sets a calc() height for the menu", () => {
      expect(height).toMatch(/^calc\(100% - .+\)$/);
    });

    // COV-DEF-303: a single margin value is subtracted once from the height (plans/coverage-defects.md)
    it.failing("COV-DEF-303 is subtracted from the height once for the top and once for the bottom", () => {
      expect(height).toBe("calc(100% - (5px + 5px))");
    });
  });

  describe("a margin of three values", () => {
    let width: string | undefined;
    beforeEach(async () => {
      ({ width } = await writesFor("1px 2px 3px"));
    });

    it("sets a calc() width for the menu", () => {
      expect(width).toMatch(/^calc\(100% - .+\)$/);
    });

    // COV-DEF-304: three margin values give an undefined left margin (plans/coverage-defects.md)
    it.failing("COV-DEF-304 uses the second value for both sides", () => {
      expect(width).toBe("calc(100% - (2px + 2px))");
    });
  });
});

describe("NavLayout click on a nested leaf", () => {
  let push: jest.SpyInstance;
  let user: ReturnType<typeof setupUser>;
  beforeEach(async () => {
    user = setupUser();
    push = spyHistoryPush();
    await renderLayoutView(NavLayout, manual(), { route: { appPageId: "external" } });
  });

  it("navigates to the leaf and runs the click event at least once", async () => {
    await user.click(menuItem("Daily"));

    expect(push).toHaveBeenLastCalledWith("/apps/app1/edit/daily");
    expect(firedEvents()).toContain(CLICK_EVENT);
  });

  // COV-DEF-301: a click on a nested leaf runs the handlers once per ancestor level (plans/coverage-defects.md)
  it.failing("COV-DEF-301 runs the click event and the action once", async () => {
    await user.click(menuItem("Daily"));

    expect(firedEvents()).toEqual([CLICK_EVENT]);
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("NavLayout menu (json items)", () => {
  it("lists the json items with their children and shows an icon image for each", async () => {
    const { view } = await renderLayoutView(NavLayout, jsonMode(), { route: { appPageId: "guide" } });

    const labels = screen.getAllByRole("menuitem").map((item) => item.textContent);
    console.log("[navLayout] json menu items", labels);
    expect(labels).toEqual(["Docs", "Guide", "Blog", "Plain"]);
    expect(view.container.querySelectorAll("li img").length).toBeGreaterThanOrEqual(2);
  });

  it("does not show an item marked hidden", async () => {
    await renderLayoutView(NavLayout, jsonMode(), { route: { appPageId: "guide" } });

    // the item reaches the DOM with the hidden attribute, which is what keeps it out of sight
    expect(screen.getByText("Hidden").closest("li")).not.toBeVisible();
    expect(menuItem("Plain")).toBeVisible();
  });

  it("selects the page named in the url, opens its parent and shows the page url of the item in a frame", async () => {
    await renderLayoutView(NavLayout, jsonMode(), { route: { appPageId: "guide" } });

    expect(isSelected("Guide")).toBe(true);
    expect(screen.getByText("Docs").closest("li")).toHaveClass("ant-menu-submenu-open");
    expect(pageFrame()).toHaveAttribute("src", "https://docs.test/guide");
  });

  it("shows an empty page for a json item that has no page url", async () => {
    await renderLayoutView(NavLayout, jsonMode(), { route: { appPageId: "plain" } });

    expect(isSelected("Plain")).toBe(true);
    expect(pageFrame()).toBeNull();
  });

  it("runs the click event and navigates to the item key for an item that stays in the app", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    const open = spyWindowOpen();
    await renderLayoutView(NavLayout, jsonMode(), { route: { appPageId: "plain", applicationId: "app-7", viewMode: "preview" } });

    await user.click(menuItem("Plain"));

    expect(firedEvents()).toEqual([CLICK_EVENT]);
    expect(push).toHaveBeenCalledWith("/apps/app-7/preview/plain");
    expect(open).not.toHaveBeenCalled();
  });

  it("opens an item set to a new tab in a new tab and does not navigate", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    const open = spyWindowOpen();
    await renderLayoutView(
      NavLayout,
      jsonMode({ jsonItems: JSON.stringify([{ label: "Blog", key: "blog", action: { url: "https://blog.test/", newTab: true } }]) }),
      { route: { appPageId: "blog" } }
    );

    await user.click(menuItem("Blog"));

    expect(open).toHaveBeenCalledWith("https://blog.test/", "_blank");
    expect(push).not.toHaveBeenCalled();
  });

  describe("with no page named in the url", () => {
    beforeEach(async () => {
      await renderLayoutView(NavLayout, jsonMode({ jsonItems: JSON.stringify([{ label: "Start", key: "start", action: { url: "https://start.test/" } }]) }));
    });

    it("lists the item", () => {
      expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Start"]);
    });

    // COV-DEF-302: the default selection is taken from the manual items, which json mode ignores (plans/coverage-defects.md)
    it.failing("COV-DEF-302 selects the first json item and shows its page", () => {
      expect(isSelected("Start")).toBe(true);
      expect(pageFrame()).toHaveAttribute("src", "https://start.test/");
    });
  });
});

describe("NavLayout menu item styles", () => {

  it("takes the hover and active fonts from their own style, and the active one falls back to the item style where it has none", async () => {
    const { view } = await renderLayoutView(
      NavLayout,
      manual({
        navItemStyle: { textSize: "13px", fontFamily: "Serif", fontStyle: "italic", textWeight: "700", textDecoration: "underline" },
        navItemHoverStyle: { textSize: "15px", fontFamily: "Mono", fontStyle: "normal", textWeight: "300", textDecoration: "none" },
        navItemActiveStyle: { textSize: "", fontFamily: "", fontStyle: "", textWeight: "", textDecoration: "" },
      })
    );
    const menu = view.container.querySelector("ul.ant-menu") as HTMLElement;

    expect(declarationsOf(menu, ".ant-menu-title-content")).toEqual({
      "font-size": "13px",
      "font-family": "Serif",
      "font-style": "italic",
      "font-weight": "700",
      "text-decoration": "underline",
    });
    expect(declarationsOf(menu, ".ant-menu-item-active .ant-menu-title-content")).toEqual({
      "font-size": "15px",
      "font-family": "Mono",
      "font-style": "normal",
      "font-weight": "300",
      "text-decoration": "none",
    });
    const active = declarationsOf(menu, ".ant-menu-item-selected .ant-menu-title-content");
    expect(active).toMatchObject({ "font-family": "Serif", "font-style": "italic", "font-weight": "700", "text-decoration": "underline" });
    expect(active?.["font-size"]).not.toBe("15px");
  });

  it("gives the submenu titles the item style, and the submenu title that is hovered the hover style", async () => {
    const { view } = await renderLayoutView(
      NavLayout,
      manual({
        navItemStyle: { textSize: "13px", fontFamily: "Serif" },
        navItemHoverStyle: { textSize: "15px", fontFamily: "Mono" },
      })
    );
    const menu = view.container.querySelector("ul.ant-menu") as HTMLElement;

    expect(declarationsOf(menu, ".ant-menu-submenu .ant-menu-submenu-title")).toMatchObject({ "font-size": "13px", "font-family": "Serif" });
    expect(declarationsOf(menu, ".ant-menu-submenu.ant-menu-submenu-active >.ant-menu-submenu-title")).toMatchObject({
      "font-size": "15px",
      "font-family": "Mono",
    });
  });
});

describe("NavLayout model", () => {
  it("adds the history info of the nav layout to every change of the comp", async () => {
    const { comp, changes } = await mountComp(NavLayout, manual());

    comp().children.collapse.dispatchChangeValueAction(true);

    const actions = changes().flat();
    console.log("[navLayout] actions", JSON.stringify(actions.map((action: any) => action.extraInfo)));
    expect(actions.some((action: any) => action.extraInfo?.compInfos?.[0]?.compType === "nav" && action.extraInfo.compInfos[0].type === "modify")).toBe(true);
  });

  it("ignores a change when the comp has no dispatch function", () => {
    const comp = new NavLayout({ value: manual() as any });

    expect(() => comp.children.collapse.dispatchChangeValueAction(true)).not.toThrow();
  });

  it("holds no components of its own and exposes nothing", async () => {
    const { comp } = await mountComp(NavLayout, manual());

    expect(comp().getAllCompItems()).toEqual({});
    expect(comp().nameAndExposingInfo()).toEqual({});
  });
});

describe("NavLayout property view", () => {
  it("shows the menu editor in manual mode and the json editor in json mode", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavLayout, manual(), (comp) => comp.getPropertyView());
    expect(screen.getByText(trans("navigation.itemsDesc"))).toBeInTheDocument();
    expect(screen.queryByText("Json Data")).toBeNull();

    await user.click(screen.getByText(trans("prop.json")));

    expect(mounted.comp().children.dataOptionType.getView()).toBe("json");
    expect(await screen.findByText("Json Data")).toBeInTheDocument();
    expect(screen.queryByText(trans("navigation.itemsDesc"))).toBeNull();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("changes the position with the layout radio", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavLayout, manual(), (comp) => comp.getPropertyView());

    await user.click(screen.getByText("Top"));

    expect(mounted.comp().children.position.getView()).toBe("top");
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("switches the item style editor between the normal, hover and active styles", async () => {
    await renderEditorPanel(NavLayout, manual(), (comp) => comp.getPropertyView());
    const segmentOf = (name: string) => screen.getByText(name).closest(".ant-segmented-item") as HTMLElement;
    expect(segmentOf("Normal")).toHaveClass("ant-segmented-item-selected");

    for (const name of ["Hover", "Active", "Normal"]) {
      // the radio input of the segmented control has pointer-events: none, which user-event refuses to click
      fireEvent.click(within(segmentOf(name)).getByRole("radio"));
      expect(segmentOf(name)).toHaveClass("ant-segmented-item-selected");
    }
  }, PROPERTY_VIEW_TIMEOUT_MS);
});
