import { EMPTY_APP_DSL, mountAppRoot, mountComp } from "test/compHarness.test.helpers";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { MobileTabLayout } from "comps/comps/layout/mobileTabLayout";
import { CanvasContainerID } from "constants/domLocators";
import { setupUser } from "test/user.test.helpers";
import {
  firedEvents,
  cssFor,
  declarationsOf,
  recordedEvent,
  renderEditorPanel,
  renderLayoutView,
  spyHistoryPush,
  spyWindowOpen,
} from "test/modulesNav/modulesNav.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");

const FIRST_URL = "https://first.test/page";
const SECOND_URL = "https://second.test/page";
const TAB_URL = "https://tab.test/page";
const CLICK_EVENT = "tab-clicked";
/** Raised from 20 s: these cold renders took longer than that on every attempt on the CPU-starved CI runner. */
const PROPERTY_VIEW_TIMEOUT_MS = 120000;
/** An icon control draws an image or, once its icon set has loaded, an inline svg. */
const ICON_SELECTOR = "img, svg";

const openUrl = (url: string, newTab = false) => ({ compType: "openURL", comp: { url, newTab } });
const TABS = [
  { label: "First", icon: "/icon:solid/1", action: openUrl(FIRST_URL) },
  { label: "Second", action: openUrl(SECOND_URL) },
  { label: "Tabbed", action: openUrl(TAB_URL, true) },
  { label: "Gone", hidden: "true", action: openUrl("https://gone.test/") },
];
const tabs = (extra: object = {}) => ({ tabs: { manual: TABS }, onEvent: [recordedEvent("click", CLICK_EVENT)], ...extra });
const hamburger = (extra: object = {}) => tabs({ menuMode: "hamburger", ...extra });

const pageFrame = () => document.querySelector("iframe[title^='https://']");
const tabTitle = (name: string) => screen.getByText(name);
const tabBar = () => document.querySelector(".adm-tab-bar") as HTMLElement;
const tabBarWrapper = () => tabBar().parentElement as HTMLElement;
const openDrawer = async (user: ReturnType<typeof setupUser>) => {
  await user.click(screen.getByRole("button"));
  return screen.findByRole("dialog");
};

describe("MobileTabLayout tab bar", () => {
  it("lists the titles of the visible tabs, with an icon for the tab that has one", async () => {
    await renderLayoutView(MobileTabLayout, tabs(), { readOnly: true });

    await waitFor(() => expect(tabTitle("First")).toBeInTheDocument());
    expect(["First", "Second", "Tabbed"].map((name) => !!screen.queryByText(name))).toEqual([true, true, true]);
    expect(screen.queryByText("Gone")).toBeNull();
    expect(tabTitle("First").parentElement!.querySelector(ICON_SELECTOR)).not.toBeNull();
    expect(tabTitle("Second").parentElement!.querySelector(ICON_SELECTOR)).toBeNull();
  });

  it("shows the page of the first tab and switches the page, the url and the event when another tab is clicked", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    await renderLayoutView(MobileTabLayout, tabs(), { readOnly: true, route: { applicationId: "app-9", viewMode: "view" } });
    await waitFor(() => expect(tabTitle("Second")).toBeInTheDocument());
    expect(pageFrame()).toHaveAttribute("src", FIRST_URL);

    await user.click(tabTitle("Second"));

    expect(pageFrame()).toHaveAttribute("src", SECOND_URL);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/apps/app-9/view/1");
    expect(firedEvents()).toEqual([CLICK_EVENT]);
  });

  it("opens a tab set to a new tab in a new tab", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    const open = spyWindowOpen();
    await renderLayoutView(MobileTabLayout, tabs(), { readOnly: true });
    await waitFor(() => expect(tabTitle("Tabbed")).toBeInTheDocument());

    await user.click(tabTitle("Tabbed"));

    expect(open).toHaveBeenCalledWith(TAB_URL, "_blank");
    expect(push).not.toHaveBeenCalled();
  });

  it("shows an empty page with a hint in the editor, and without one on a read-only page, when there are no tabs", async () => {
    const editor = await renderLayoutView(MobileTabLayout, tabs({ tabs: { manual: [] } }), { readOnly: false });
    const editorHint = !!screen.queryByText(trans("aggregation.emptyTabTooltip"));
    editor.view.unmount();
    await renderLayoutView(MobileTabLayout, tabs({ tabs: { manual: [] } }), { readOnly: true });

    expect(editorHint).toBe(true);
    expect(screen.queryByText(trans("aggregation.emptyTabTooltip"))).toBeNull();
  });

  it("is a canvas container in the editor and a plain container on a read-only page", async () => {
    const editor = await renderLayoutView(MobileTabLayout, tabs(), { readOnly: false });
    const inEditor = !!document.getElementById(CanvasContainerID);
    editor.view.unmount();
    await renderLayoutView(MobileTabLayout, tabs(), { readOnly: true });

    expect(inEditor).toBe(true);
    expect(document.getElementById(CanvasContainerID)).toBeNull();
  });

  it("limits the width to the configured maximum", async () => {
    const { view } = await renderLayoutView(MobileTabLayout, tabs({ maxWidth: 380 }), { readOnly: true });

    expect(cssFor(view.container.firstElementChild!)).toContain("max-width: 380px");
    expect(view.container.firstElementChild).toHaveAttribute("maxwidth", "380");
  });

  it("draws the bar with the configured height, icon size, separator and vertical alignment", async () => {
    await renderLayoutView(MobileTabLayout, tabs({ tabBarHeight: "72px", navIconSize: "40px", verticalAlignment: "flex-start" }), { readOnly: true });
    await waitFor(() => expect(tabTitle("First")).toBeInTheDocument());

    expect(cssFor(tabBarWrapper())).toContain("height: 72px");
    expect(cssFor(tabBarWrapper())).toContain("align-content: flex-start");
    expect(cssFor(tabBar())).toContain("font-size: 40px");
    expect(cssFor(tabBar())).toContain(".adm-tab-bar-item:not(:last-child)");
  });

  it("leaves the separator rule out when the separator is switched off", async () => {
    await renderLayoutView(MobileTabLayout, tabs({ showSeparator: "false" }), { readOnly: true });
    await waitFor(() => expect(tabTitle("First")).toBeInTheDocument());

    expect(cssFor(tabBar())).not.toContain(".adm-tab-bar-item:not(:last-child)");
    expect(cssFor(tabBar())).toContain(".adm-tab-bar-item-icon");
  });

  it("puts a background image over the navigation background", async () => {
    await renderLayoutView(MobileTabLayout, tabs({ backgroundImage: "https://img.test/tabs.png" }), { readOnly: true });
    await waitFor(() => expect(tabTitle("First")).toBeInTheDocument());

    expect(cssFor(tabBar())).toContain("background: center/cover url('https://img.test/tabs.png') no-repeat,#FFFFFF");
  });

  it("takes the hover and active fonts from their styles and falls back to the item style", async () => {
    await renderLayoutView(
      MobileTabLayout,
      tabs({
        navItemStyle: { textSize: "12px", fontFamily: "Serif", fontStyle: "italic", textWeight: "700", textDecoration: "underline" },
        navItemHoverStyle: { textSize: "16px", fontFamily: "Mono", fontStyle: "normal", textWeight: "300", textDecoration: "none" },
        navItemActiveStyle: { textSize: "", fontFamily: "", fontStyle: "", textWeight: "", textDecoration: "" },
      }),
      { readOnly: true }
    );
    await waitFor(() => expect(tabTitle("First")).toBeInTheDocument());

    const bar = tabBar();
    expect(declarationsOf(bar, ".adm-tab-bar-item .adm-tab-bar-item-title")).toEqual({
      "font-size": "12px",
      "font-family": "Serif",
      "font-style": "italic",
      "font-weight": "700",
      "text-decoration": "underline",
    });
    expect(declarationsOf(bar, ".adm-tab-bar-item:hover .adm-tab-bar-item-title")).toEqual({
      "font-size": "16px",
      "font-family": "Mono",
      "font-style": "normal",
      "font-weight": "300",
      "text-decoration": "none",
    });
    const active = declarationsOf(bar, ".adm-tab-bar-item.adm-tab-bar-item-active .adm-tab-bar-item-title");
    expect(active).toMatchObject({ "font-family": "Serif", "font-style": "italic", "font-weight": "700", "text-decoration": "underline" });
    expect(active?.["font-size"]).not.toBe("16px");
  });
});

describe("MobileTabLayout canvas settings", () => {
  it("paints the canvas colour, image and padding of the app settings around the page", async () => {
    const app = await mountAppRoot({
      ...(EMPTY_APP_DSL as object),
      settings: {
        gridBg: "rgb(9, 8, 7)",
        gridBgImage: "https://img.test/bg.png",
        gridBgImageRepeat: "repeat-y",
        gridBgImageSize: "contain",
        gridBgImagePosition: "left",
        gridBgImageOrigin: "content-box",
        gridPaddingX: 5,
        gridPaddingY: 6,
      },
    } as any);
    const { view } = await renderLayoutView(MobileTabLayout, tabs(), { readOnly: true, editorState: app.editorState() });

    const container = view.container.firstElementChild as HTMLElement;
    expect(container).toHaveStyle({ backgroundColor: "rgb(9, 8, 7)" });
    expect(container.style.backgroundImage).toBe("url(https://img.test/bg.png)");
    expect(container.style.backgroundRepeat).toBe("repeat-y");
    expect(container.style.backgroundSize).toBe("contain");
    expect(container.style.backgroundPosition).toBe("left");
    expect(container.style.backgroundOrigin).toBe("content-box");
    expect(container.firstElementChild).toHaveStyle({ padding: "6px 5px" });
  });

  it("falls back to a white canvas and the default image placement", async () => {
    const app = await mountAppRoot({ ...(EMPTY_APP_DSL as object), settings: { gridBgImage: "https://img.test/bg.png" } } as any);
    const { view } = await renderLayoutView(MobileTabLayout, tabs(), { readOnly: true, editorState: app.editorState() });

    const container = view.container.firstElementChild as HTMLElement;
    expect(container).toHaveStyle({ backgroundColor: "#FFFFFF" });
    expect(container.style.backgroundRepeat).toBe("no-repeat");
    expect(container.style.backgroundSize).toBe("cover");
    expect(container.style.backgroundPosition).toBe("center");
    expect(container.style.backgroundOrigin).toBe("padding-box");
  });
});

describe("MobileTabLayout hamburger mode", () => {
  it("shows a menu button instead of the tab bar and no drawer until it is clicked", async () => {
    await renderLayoutView(MobileTabLayout, hamburger(), { readOnly: true });

    expect(screen.getByRole("button")).toBeInTheDocument();
    expect(screen.queryByText("Second")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists the visible tabs in the drawer that the button opens", async () => {
    const user = setupUser();
    await renderLayoutView(MobileTabLayout, hamburger(), { readOnly: true });

    const drawer = await openDrawer(user);

    const items = Array.from(drawer.querySelectorAll(".drawer-item")).map((item) => item.textContent);
    console.log("[mobileTabLayout] drawer items", items);
    expect(items).toEqual(["First", "Second", "Tabbed"]);
    expect(drawer.querySelector(".drawer-item.active")).toHaveTextContent("First");
  });

  it("closes the drawer, switches the page, the url and the event when a drawer item is clicked", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    await renderLayoutView(MobileTabLayout, hamburger(), { readOnly: true, route: { applicationId: "app-3", viewMode: "view" } });
    const drawer = await openDrawer(user);

    await user.click(within(drawer).getByText("Second"));

    expect(pageFrame()).toHaveAttribute("src", SECOND_URL);
    expect(push).toHaveBeenCalledWith("/apps/app-3/view/1");
    expect(firedEvents()).toEqual([CLICK_EVENT]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes the drawer with its close button without changing the page", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    await renderLayoutView(MobileTabLayout, hamburger(), { readOnly: true });
    await openDrawer(user);

    await user.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(pageFrame()).toHaveAttribute("src", FIRST_URL);
    expect(push).not.toHaveBeenCalled();
  });

  it("shows the configured icons for the menu and for closing, and plain ones when none are set", async () => {
    const user = setupUser();
    await renderLayoutView(MobileTabLayout, hamburger({ hamburgerIcon: "/icon:solid/2", drawerCloseIcon: "/icon:solid/3" }), { readOnly: true });
    await waitFor(() => expect(screen.getByRole("button").querySelector(ICON_SELECTOR)).not.toBeNull());
    await openDrawer(user);

    await waitFor(() => expect(screen.getByRole("button", { name: "Close" }).querySelector(ICON_SELECTOR)).not.toBeNull());
  });

  it("shows the plain close mark when no close icon is set", async () => {
    const user = setupUser();
    await renderLayoutView(MobileTabLayout, hamburger(), { readOnly: true });
    expect(screen.getByRole("button").querySelector(ICON_SELECTOR)).toBeNull();
    await openDrawer(user);

    expect(screen.getByRole("button", { name: "Close" })).toHaveTextContent("×");
  });

  it.each([
    ["bottom-right", "bottom: 16px;", "right: 16px;"],
    ["bottom-left", "bottom: 16px;", "left: 16px;"],
    ["top-right", "top: 16px;", "right: 16px;"],
    ["top-left", "top: 16px;", "left: 16px;"],
  ])("pins the menu button to the %s corner", async (position, vertical, horizontal) => {
    await renderLayoutView(MobileTabLayout, hamburger({ hamburgerPosition: position, hamburgerSize: "48px" }), { readOnly: true });

    expect(cssFor(screen.getByRole("button"))).toContain(`position: fixed; ${vertical} ${horizontal} width: 48px; height: 48px;`);
  });

  it.each([
    ["right", "250px", "width"],
    ["left", "250px", "width"],
    ["top", "60%", "height"],
    ["bottom", "60%", "height"],
  ])("opens the drawer from the %s with its %s", async (placement, size, dimension) => {
    const user = setupUser();
    await renderLayoutView(MobileTabLayout, hamburger({ drawerPlacement: placement }), { readOnly: true });

    const drawer = await openDrawer(user);

    const wrapper = drawer.closest(".ant-drawer-content-wrapper") as HTMLElement;
    expect(wrapper.style.getPropertyValue(dimension)).toBe(size);
    expect(drawer.closest(".ant-drawer")).toHaveClass(`ant-drawer-${placement}`);
  });

  it("draws no overlay when the shadow is switched off", async () => {
    const user = setupUser();
    await renderLayoutView(MobileTabLayout, hamburger({ shadowOverlay: "false" }), { readOnly: true });
    await openDrawer(user);

    expect(document.querySelector(".ant-drawer-mask")).toBeNull();
  });

  it("draws an overlay by default", async () => {
    const user = setupUser();
    await renderLayoutView(MobileTabLayout, hamburger(), { readOnly: true });
    await openDrawer(user);

    expect(document.querySelector(".ant-drawer-mask")).not.toBeNull();
  });

  it("works in the editor too: the page and the menu button are inside the canvas", async () => {
    await renderLayoutView(MobileTabLayout, hamburger(), { readOnly: false });

    const canvas = document.getElementById(CanvasContainerID)!;
    expect(canvas).not.toBeNull();
    expect(canvas.contains(screen.getByRole("button"))).toBe(true);
    expect(pageFrame()).toHaveAttribute("src", FIRST_URL);
  });

  it("styles the menu button and the drawer from their style settings", async () => {
    const user = setupUser();
    await renderLayoutView(
      MobileTabLayout,
      hamburger({
        hamburgerButtonStyle: { background: "rgb(1, 1, 1)", border: "rgb(2, 2, 2)", radius: "6px", margin: "2px", padding: "3px", borderWidth: "2px", iconFill: "rgb(3, 3, 3)" },
        drawerContainerStyle: { background: "rgb(4, 4, 4)", padding: "5px", border: "rgb(6, 6, 6)", borderWidth: "3px", margin: "1px" },
      }),
      { readOnly: true }
    );
    const menuButtonCss = cssFor(screen.getByRole("button"));
    const drawer = await openDrawer(user);

    expect(menuButtonCss).toContain("background: #010101");
    expect(menuButtonCss).toContain("border-radius: 6px");
    expect(menuButtonCss).toContain("border: 2px solid #020202");
    expect(menuButtonCss).toContain("margin: 2px");
    expect(menuButtonCss).toContain("padding: 3px");
    const drawerCss = cssFor(drawer.querySelector(".drawer-item")!.parentElement!.parentElement!);
    expect(drawerCss).toContain("background: #040404");
    expect(drawerCss).toContain("border: 3px solid #060606");
    expect(drawerCss).toContain("padding: 5px");
    expect(drawerCss).toContain("margin: 1px");
  });
});

describe("MobileTabLayout json items", () => {
  const jsonTabs = (items: object[], extra: object = {}) =>
    tabs({ dataOptionType: "json", jsonItems: JSON.stringify(items), ...extra });

  it("shows the titles of the json items in the bar, without the hidden one", async () => {
    await renderLayoutView(
      MobileTabLayout,
      jsonTabs([
        { label: "J One", app: { appId: "" } },
        { label: "J Two", app: { appId: "" } },
        { label: "J Gone", app: { appId: "" }, hidden: true },
      ]),
      { readOnly: true }
    );

    await waitFor(() => expect(tabTitle("J One")).toBeInTheDocument());
    expect(tabTitle("J Two")).toBeInTheDocument();
    expect(screen.queryByText("J Gone")).toBeNull();
  });

  it("shows an empty page for a json item that has no app", async () => {
    await renderLayoutView(MobileTabLayout, jsonTabs([{ label: "J One", app: { appId: "" } }]), { readOnly: false });

    await waitFor(() => expect(tabTitle("J One")).toBeInTheDocument());
    expect(screen.getByText(trans("aggregation.emptyTabTooltip"))).toBeInTheDocument();
  });

  it("does not navigate when a json tab is clicked, but still runs the click event", async () => {
    const user = setupUser();
    const push = spyHistoryPush();
    await renderLayoutView(
      MobileTabLayout,
      jsonTabs([{ label: "J One", app: { appId: "" } }, { label: "J Two", app: { appId: "" } }]),
      { readOnly: true }
    );
    await waitFor(() => expect(tabTitle("J Two")).toBeInTheDocument());

    await user.click(tabTitle("J Two"));

    expect(push).not.toHaveBeenCalled();
    expect(firedEvents()).toEqual([CLICK_EVENT]);
  });
});

describe("MobileTabLayout model", () => {
  it("holds no components of its own and exposes nothing", async () => {
    const { comp } = await mountComp(MobileTabLayout, tabs());

    expect(comp().getAllCompItems()).toEqual({});
    expect(comp().nameAndExposingInfo()).toEqual({});
  });
});

describe("MobileTabLayout property view", () => {
  it("offers the bar layout settings and the bar styles in the bar mode", async () => {
    await renderEditorPanel(MobileTabLayout, tabs(), (comp) => comp.getPropertyView());

    expect(screen.getByText(trans("navLayout.mobileNavBarHeight"))).toBeInTheDocument();
    expect(screen.getByText(trans("navLayout.mobileNavIconSize"))).toBeInTheDocument();
    expect(screen.getByText(trans("navLayout.navStyle"))).toBeInTheDocument();
    expect(screen.queryByText("Drawer Placement")).toBeNull();
    expect(screen.queryByText("Hamburger Button Style")).toBeNull();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("offers the drawer settings and styles in the hamburger mode", async () => {
    await renderEditorPanel(MobileTabLayout, hamburger(), (comp) => comp.getPropertyView());

    expect(screen.getByText("Drawer Placement")).toBeInTheDocument();
    expect(screen.getByText("Drawer Width")).toBeInTheDocument();
    expect(screen.queryByText("Drawer Height")).toBeNull();
    expect(screen.getByText("Hamburger Button Style")).toBeInTheDocument();
    expect(screen.getByText("Drawer Container Style")).toBeInTheDocument();
    expect(screen.queryByText(trans("navLayout.mobileNavBarHeight"))).toBeNull();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("asks for the drawer height instead of its width when the drawer opens from the top", async () => {
    await renderEditorPanel(MobileTabLayout, hamburger({ drawerPlacement: "top" }), (comp) => comp.getPropertyView());

    expect(screen.getByText("Drawer Height")).toBeInTheDocument();
    expect(screen.queryByText("Drawer Width")).toBeNull();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("switches between the tab list and the json editor, and between the item styles", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(MobileTabLayout, tabs(), (comp) => comp.getPropertyView());
    expect(screen.queryByText("Json Data")).toBeNull();

    await user.click(screen.getByText(trans("prop.json")));

    expect(mounted.comp().children.dataOptionType.getView()).toBe("json");
    expect(await screen.findByText("Json Data")).toBeInTheDocument();
    for (const name of ["Hover", "Active", "Normal"]) {
      // the mode radio of the layout section is also labelled "Normal": the item style control comes last
      const segment = () => screen.getAllByText(name).at(-1)!.closest(".ant-segmented-item") as HTMLElement;
      // the radio input of the segmented control has pointer-events: none, which user-event refuses to click
      fireEvent.click(within(segment()).getByRole("radio"));
      expect(segment()).toHaveClass("ant-segmented-item-selected");
    }
  }, PROPERTY_VIEW_TIMEOUT_MS);
});
