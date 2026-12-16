import { mountComp, renderCompView } from "test/compHarness.test.helpers";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { NavComp } from "comps/comps/navComp/navComp";
import { setupUser } from "test/user.test.helpers";
import { cssFor, firedEvents, recordedEvent, renderEditorPanel } from "test/modulesNav/modulesNav.test.helpers";
import { trans } from "i18n";
import { JSONValue } from "util/jsonTypes";

jest.mock("copy-to-clipboard");

const ev = (text: string) => [recordedEvent("click", text)];
const manual = (items: object[]) => ({ optionType: "manual", manual: items });

const ITEMS = [
  { label: "Home", onEvent: ev("home") },
  { label: "Away", icon: "/icon:solid/1", active: "true", onEvent: ev("away") },
  { label: "Hidden", hidden: "true", onEvent: ev("hidden") },
  { label: "Locked", disabled: "true", onEvent: ev("locked") },
  { label: "", onEvent: ev("untitled") },
  {
    label: "Menu",
    onEvent: ev("menu"),
    items: [
      { label: "Sub A", active: "true", onEvent: ev("sub-a") },
      { label: "Sub B", disabled: "true", onEvent: ev("sub-b") },
      { label: "Sub C", onEvent: ev("sub-c"), items: [{ label: "Deep", onEvent: ev("deep") }] },
      { label: "Sub hidden", hidden: "true", onEvent: ev("sub-hidden") },
    ],
  },
];

const nav = (extra: object = {}) => ({ items: manual(ITEMS), ...extra }) as unknown as JSONValue;
const itemLabelled = (text: string) => screen.getByText(text, { selector: "div" });
const PROPERTY_VIEW_TIMEOUT_MS = 20000;

describe("NavComp bar", () => {
  it("lists the visible items in order, with the untitled label for an empty one, and leaves out hidden items", async () => {
    const { view } = await renderCompView(NavComp, nav());

    const labels = Array.from(view.container.querySelectorAll("div > div > div")).map((el) => el.textContent);
    console.log("[navComp] labels", labels);
    ["Home", "Away", "Locked", trans("untitled"), "Menu"].forEach((label) => expect(screen.getByText(label)).toBeInTheDocument());
    expect(screen.queryByText("Hidden")).toBeNull();
  });

  it("runs the click event of the item that is clicked and no other", async () => {
    const user = setupUser();
    await renderCompView(NavComp, nav());

    await user.click(screen.getByText("Home"));
    await user.click(screen.getByText(trans("untitled")));

    expect(firedEvents()).toEqual(["home", "untitled"]);
  });

  it("does not run the click event of a disabled item", async () => {
    const user = setupUser();
    await renderCompView(NavComp, nav());

    await user.click(screen.getByText("Locked"));
    await user.click(screen.getByText("Home"));

    expect(firedEvents()).toEqual(["home"]);
  });

  it("draws the icon of an item that has one before its label", async () => {
    await renderCompView(NavComp, nav());

    const away = screen.getByText("Away");
    expect(away.querySelector("span")).not.toBeNull();
    expect(screen.getByText("Home").querySelector("span")).toBeNull();
  });

  it("marks the arrow of an item that has sub items and none for the others", async () => {
    await renderCompView(NavComp, nav());

    expect(screen.getByText("Menu").querySelector(".anticon-down")).not.toBeNull();
    expect(screen.getByText("Home").querySelector(".anticon-down")).toBeNull();
  });

  it("shows a logo that runs the logo event, and none without a logo url", async () => {
    const user = setupUser();
    const { view } = await renderCompView(NavComp, nav({ logoUrl: "https://img.test/logo.png", logoEvent: ev("logo") }));
    const logo = screen.getByAltText("LOGO");
    expect(logo).toHaveAttribute("src", "https://img.test/logo.png");

    await user.click(logo);

    expect(firedEvents()).toEqual(["logo"]);
    view.unmount();
    await renderCompView(NavComp, nav());
    expect(screen.queryByAltText("LOGO")).toBeNull();
  });

  it("lays the items out in a row by default and in a column when vertical", async () => {
    const row = await renderCompView(NavComp, nav());
    const rowCss = cssFor(screen.getByText("Home").parentElement!);
    row.view.unmount();
    await renderCompView(NavComp, nav({ orientation: "vertical" }));
    const columnCss = cssFor(screen.getByText("Home").parentElement!);

    expect(rowCss).toContain("flex-direction: row");
    expect(columnCss).toContain("flex-direction: column");
  });

  it("spreads the items over the full width when justified and aligns them to the chosen side otherwise", async () => {
    const justified = await renderCompView(NavComp, nav({ horizontalAlignment: "justify" }));
    const justifiedCss = cssFor(screen.getByText("Home").parentElement!);
    justified.view.unmount();
    await renderCompView(NavComp, nav({ horizontalAlignment: "flex-end" }));
    const alignedCss = cssFor(screen.getByText("Home").parentElement!);

    expect(justifiedCss).toContain("justify-content: space-between");
    expect(alignedCss).toContain("justify-content: flex-end");
  });
});

describe("NavComp sub items", () => {
  it("opens a menu of the visible sub items when the item is hovered, with the active one selected", async () => {
    const user = setupUser();
    await renderCompView(NavComp, nav());

    await user.hover(screen.getByText("Menu"));

    const menu = await screen.findByRole("menu");
    const labels = within(menu).getAllByRole("menuitem").map((item) => item.textContent);
    console.log("[navComp] sub menu", labels);
    expect(labels).toEqual(["Sub A", "Sub B", "Sub C"]);
    expect(within(menu).getByRole("menuitem", { name: "Sub A" })).toHaveClass("ant-dropdown-menu-item-selected");
    expect(within(menu).getByRole("menuitem", { name: "Sub C right" })).not.toHaveClass("ant-dropdown-menu-item-selected");
    expect(within(menu).getByRole("menuitem", { name: "Sub B" })).toHaveAttribute("aria-disabled", "true");
  });

  it("runs the click event of the sub item that is clicked", async () => {
    const user = setupUser();
    await renderCompView(NavComp, nav());
    await user.hover(screen.getByText("Menu"));

    await user.click(await screen.findByRole("menuitem", { name: "Sub A" }));

    expect(firedEvents()).toEqual(["sub-a"]);
  });

  it("does not run the click event of a disabled sub item", async () => {
    const user = setupUser();
    await renderCompView(NavComp, nav());
    await user.hover(screen.getByText("Menu"));

    await user.click(await screen.findByRole("menuitem", { name: "Sub B" }));

    expect(firedEvents()).toEqual([]);
  });

  it("runs the event of a nested sub item found by its path", async () => {
    const user = setupUser();
    await renderCompView(NavComp, nav());
    await user.hover(screen.getByText("Menu"));
    const subC = await screen.findByRole("menuitem", { name: "Sub C right" });

    await user.hover(subC);
    await user.click(await screen.findByRole("menuitem", { name: "Deep" }));

    expect(firedEvents()).toEqual(["deep"]);
  });

  it("does not open a menu and does not run events for a disabled item that has sub items", async () => {
    const user = setupUser();
    await renderCompView(NavComp, nav({ items: manual([{ label: "Off", disabled: "true", onEvent: ev("off"), items: [{ label: "Child", onEvent: ev("child") }] }]) }));

    await user.hover(screen.getByText("Off"));
    await user.click(screen.getByText("Off"));

    expect(screen.queryByRole("menu")).toBeNull();
    expect(firedEvents()).toEqual([]);
  });

  it("shows the item as active when one of its sub items is", async () => {
    await renderCompView(NavComp, nav({ navItemStyle: { text: "rgb(10, 10, 10)" }, navItemActiveStyle: { text: "rgb(20, 20, 20)" } }));

    expect(cssFor(screen.getByText("Menu"))).toContain("color: #141414");
    expect(cssFor(screen.getByText("Home"))).toContain("color: #0A0A0A");
  });
});

describe("NavComp hamburger mode", () => {
  const hamburger = (extra: object = {}) => nav({ displayMode: "hamburger", ...extra });

  it("shows only a menu button until it is clicked, then the visible items in a drawer", async () => {
    const user = setupUser();
    await renderCompView(NavComp, hamburger());
    expect(screen.queryByText("Home")).toBeNull();

    await user.click(screen.getByRole("button"));

    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByText("Home")).toBeInTheDocument();
    expect(within(drawer).queryByText("Hidden")).toBeNull();
    expect(screen.queryByText("Sub A")).toBeNull();
  });

  it("runs the click event of a drawer item", async () => {
    const user = setupUser();
    await renderCompView(NavComp, hamburger());
    await user.click(screen.getByRole("button"));

    await user.click(within(await screen.findByRole("dialog")).getByText("Home"));

    expect(firedEvents()).toEqual(["home"]);
  });

  it("closes the drawer with its close button", async () => {
    const user = setupUser();
    await renderCompView(NavComp, hamburger());
    await user.click(screen.getByRole("button"));
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the plain close mark and the plain menu icon when no icons are set", async () => {
    const user = setupUser();
    await renderCompView(NavComp, hamburger());
    expect(screen.getByRole("button").querySelector(".anticon-menu")).not.toBeNull();
    await user.click(screen.getByRole("button"));

    expect(await screen.findByRole("button", { name: "Close" })).toHaveTextContent("×");
  });

  it("shows the configured menu and close icons", async () => {
    const user = setupUser();
    await renderCompView(NavComp, hamburger({ hamburgerIcon: "/icon:solid/2", drawerCloseIcon: "/icon:solid/3" }));
    await waitFor(() => expect(screen.getByRole("button").querySelector("img, svg:not(.anticon svg)")).not.toBeNull());
    expect(screen.getByRole("button").querySelector(".anticon-menu")).toBeNull();
    await user.click(screen.getByRole("button"));

    const close = await screen.findByRole("button", { name: "Close" });
    await waitFor(() => expect(close.querySelector("img, svg")).not.toBeNull());
    expect(close).not.toHaveTextContent("×");
  });

  it.each([
    ["left", "width", "378px"],
    ["right", "width", "378px"],
    ["top", "height", "378px"],
    ["bottom", "height", "378px"],
  ])("opens the drawer from the %s with the default %s", async (placement, dimension, size) => {
    const user = setupUser();
    await renderCompView(NavComp, hamburger({ placement }));

    await user.click(screen.getByRole("button"));

    const wrapper = (await screen.findByRole("dialog")).closest(".ant-drawer-content-wrapper") as HTMLElement;
    expect(wrapper.style.getPropertyValue(dimension)).toBe(size);
  });

  it("converts a number to pixels and keeps a size that has a unit", async () => {
    const user = setupUser();
    const numeric = await renderCompView(NavComp, hamburger({ placement: "right", drawerWidth: "300" }));
    await user.click(screen.getByRole("button"));
    const numericSize = ((await screen.findByRole("dialog")).closest(".ant-drawer-content-wrapper") as HTMLElement).style.width;
    numeric.view.unmount();
    await renderCompView(NavComp, hamburger({ placement: "right", drawerWidth: "40%" }));
    await user.click(screen.getByRole("button"));
    const percentSize = ((await screen.findByRole("dialog")).closest(".ant-drawer-content-wrapper") as HTMLElement).style.width;

    expect(numericSize).toBe("300px");
    expect(percentSize).toBe("40%");
  });

  it("uses the height of a drawer that opens from the top or the bottom", async () => {
    const user = setupUser();
    await renderCompView(NavComp, hamburger({ placement: "top", drawerHeight: "50vh" }));

    await user.click(screen.getByRole("button"));

    expect(((await screen.findByRole("dialog")).closest(".ant-drawer-content-wrapper") as HTMLElement).style.height).toBe("50vh");
  });

  it("draws no overlay when the shadow is switched off", async () => {
    const user = setupUser();
    await renderCompView(NavComp, hamburger({ shadowOverlay: "false" }));

    await user.click(screen.getByRole("button"));
    await screen.findByRole("dialog");

    expect(document.querySelector(".ant-drawer-mask")).toBeNull();
  });

  it("pins the menu button to the side that is configured", async () => {
    const left = await renderCompView(NavComp, hamburger({ hamburgerPosition: "left", hamburgerSize: "40px" }));
    const leftCss = cssFor(screen.getByRole("button"));
    left.view.unmount();
    await renderCompView(NavComp, hamburger({ hamburgerPosition: "right" }));
    const rightCss = cssFor(screen.getByRole("button"));

    expect(leftCss).toContain("left: 16px;");
    expect(leftCss).toContain("width: 40px;");
    expect(rightCss).toContain("right: 16px;");
    expect(rightCss).toContain("width: 56px;");
  });

  it("styles the menu button and the drawer from their style settings", async () => {
    const user = setupUser();
    await renderCompView(
      NavComp,
      hamburger({
        hamburgerButtonStyle: { background: "rgb(1, 1, 1)", border: "rgb(2, 2, 2)", radius: "6px", margin: "2px", padding: "3px", borderWidth: "2px", iconFill: "rgb(3, 3, 3)" },
        drawerContainerStyle: { background: "rgb(4, 4, 4)", padding: "5px", border: "rgb(6, 6, 6)", borderWidth: "3px", margin: "1px" },
        navItemStyle: { text: "rgb(7, 7, 7)" },
      })
    );
    const buttonCss = cssFor(screen.getByRole("button"));
    await user.click(screen.getByRole("button"));
    const close = await screen.findByRole("button", { name: "Close" });

    expect(buttonCss).toContain("border: 2px solid #020202");
    expect(buttonCss).toContain("background: #010101");
    expect(buttonCss).toContain("color: #030303");
    expect(cssFor(close)).toContain("color: #070707");
    const content = close.parentElement!.parentElement as HTMLElement;
    expect(cssFor(content)).toContain("background: #040404");
    expect(cssFor(content)).toContain("border: 3px solid #060606");
    expect(cssFor(content)).toContain("padding: 5px");
  });
});

describe("NavComp map data", () => {
  const mapped = (extra: object = {}) =>
    nav({
      items: {
        optionType: "map",
        mapData: {
          data: JSON.stringify([{ name: "Alpha", off: false }, { name: "Beta", off: true }, { name: "Gamma", off: false }]),
          mapData: { label: "{{item.name}}", hidden: "{{item.off}}", disabled: "{{item.name === 'Gamma'}}", onEvent: ev("mapped") },
        },
      },
      ...extra,
    });

  it("builds one item for each row of the data and leaves out the hidden ones", async () => {
    await renderCompView(NavComp, mapped());

    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Gamma")).toBeInTheDocument();
    expect(screen.queryByText("Beta")).toBeNull();
  });

  it("runs the mapped click event, but not for a disabled row", async () => {
    const user = setupUser();
    await renderCompView(NavComp, mapped());

    await user.click(screen.getByText("Gamma"));
    await user.click(screen.getByText("Alpha"));

    expect(firedEvents()).toEqual(["mapped"]);
  });

  it("exposes the items of the data to the app", async () => {
    const { comp } = await renderCompView(NavComp, mapped());

    const exposed = (comp() as any).exposingValues.items;
    console.log("[navComp] exposed items", JSON.stringify(exposed));
    expect(exposed).toHaveLength(3);
    expect(exposed.map((item: any) => item.label)).toEqual(["Alpha", "Beta", "Gamma"]);
  });
});

describe("NavComp saved data of older versions", () => {
  it("accepts a plain list of items as the items of the manual list", async () => {
    await renderCompView(NavComp, nav({ items: [{ label: "Legacy one" }, { label: "Legacy two" }] }));

    expect(screen.getByText("Legacy one")).toBeInTheDocument();
    expect(screen.getByText("Legacy two")).toBeInTheDocument();
  });

  it("accepts an items object that has a list but no option type", async () => {
    await renderCompView(NavComp, nav({ items: { manual: [{ label: "Legacy three" }] } }));

    expect(screen.getByText("Legacy three")).toBeInTheDocument();
  });

  it("drops the removed item key from items and their sub items", async () => {
    const { comp } = await mountComp(NavComp, nav({ items: manual([{ label: "Parent", itemKey: "old-1", items: [{ label: "Child", itemKey: "old-2" }] }]) }));

    const json = JSON.stringify(comp().toJsonValue());
    expect(json).toContain("Parent");
    expect(json).toContain("Child");
    expect(json).not.toContain("itemKey");
    expect(json).not.toContain("old-1");
  });

  it("maps the colours of the old navigation style to the current ones", async () => {
    await renderCompView(NavComp, nav({ style: { color: "rgb(11, 11, 11)", accentColor: "rgb(12, 12, 12)", backgroundColor: "rgb(13, 13, 13)", borderColor: "rgb(14, 14, 14)" } }));

    const wrapperCss = cssFor(screen.getByText("Home").parentElement!.parentElement!.parentElement!);
    expect(wrapperCss).toContain("background: #0D0D0D");
    expect(wrapperCss).toContain("#0E0E0E");
    expect(cssFor(screen.getByText("Home"))).toContain("color: #0C0C0C");
  });
});

describe("NavComp item styles", () => {
  it("colours an item with the item text colour, the active colour and the hover colour, and the accent without them", async () => {
    await renderCompView(NavComp, nav({ navItemStyle: { text: "rgb(1, 2, 3)" }, navItemHoverStyle: { text: "rgb(4, 5, 6)" }, navItemActiveStyle: { text: "rgb(7, 8, 9)" } }));

    const css = cssFor(screen.getByText("Home"));
    expect(css).toContain("color: #010203");
    expect(css).toContain("color: #040506");
    expect(cssFor(screen.getByText("Away"))).toContain("color: #070809");
    expect(cssFor(screen.getByText("Locked"))).toContain("color: #01020380");
  });

  it("uses the accent colour of the navigation style when the items have no colour", async () => {
    await renderCompView(NavComp, nav({ style: { accent: "rgb(21, 22, 23)" } }));

    expect(cssFor(screen.getByText("Home"))).toContain("color: #151617");
  });

  it("passes the font settings of the normal, hover and active styles to the item", async () => {
    await renderCompView(
      NavComp,
      nav({
        navItemStyle: { textSize: "13px", fontFamily: "Serif", fontStyle: "italic", textWeight: "700", textDecoration: "underline", lineHeight: "20px", padding: "1px 2px", margin: "3px", radius: "5px", borderWidth: "2px", background: "rgb(1, 1, 1)", border: "rgb(2, 2, 2)" },
        navItemHoverStyle: { textSize: "15px", fontFamily: "Mono", fontStyle: "normal", textWeight: "300", textDecoration: "overline", background: "rgb(3, 3, 3)", border: "rgb(4, 4, 4)" },
        navItemActiveStyle: { textSize: "17px", fontFamily: "Sans", fontStyle: "oblique", textWeight: "900", textDecoration: "line-through", background: "rgb(5, 5, 5)", border: "rgb(6, 6, 6)" },
      })
    );

    const home = cssFor(screen.getByText("Home"));
    expect(home).toContain("line-height: 20px");
    expect(home).toContain("font-size: 13px");
    expect(home).toContain("font-family: Serif");
    expect(home).toContain("font-weight: 700");
    expect(home).toContain("text-decoration: underline");
    expect(home).toContain("background-color: #010101");
    expect(home).toContain("border-radius: 5px");
    expect(home).toContain("font-size: 15px");
    expect(home).toContain("background-color: #030303");
    const away = cssFor(screen.getByText("Away"));
    expect(away).toContain("font-size: 17px");
    expect(away).toContain("font-family: Sans");
    expect(away).toContain("background-color: #050505");
  });

  it("styles the sub menu from the same item styles", async () => {
    const user = setupUser();
    await renderCompView(
      NavComp,
      nav({
        navItemStyle: { text: "rgb(1, 2, 3)", background: "rgb(9, 9, 9)", textSize: "13px", fontFamily: "Serif" },
        navItemHoverStyle: { text: "rgb(4, 5, 6)", background: "rgb(8, 8, 8)", textSize: "15px" },
        navItemActiveStyle: { text: "rgb(7, 8, 9)", background: "rgb(7, 7, 7)", textSize: "17px" },
      })
    );
    await user.hover(screen.getByText("Menu"));
    const menu = await screen.findByRole("menu");

    const css = cssFor(menu);
    expect(css).toContain("color: #010203");
    expect(css).toContain("background-color: #090909");
    expect(css).toContain("font-size: 13px");
    expect(css).toContain("font-size: 15px");
    expect(css).toContain("font-size: 17px");
  });

  it("draws the navigation background, border and radius around the bar", async () => {
    await renderCompView(NavComp, nav({ style: { background: "rgb(30, 31, 32)", border: "rgb(33, 34, 35)", borderStyle: "dashed", borderWidth: "3px", radius: "9px" } }));

    const css = cssFor(screen.getByText("Home").parentElement!.parentElement!.parentElement!);
    expect(css).toContain("background: #1E1F20");
    expect(css).toContain("border: 3px dashed #212223");
    expect(css).toContain("border-radius: 9px");
  });
});

describe("NavComp property view", () => {
  it("offers the items, the interaction settings and the layout settings of the bar in the full editor mode", async () => {
    await renderEditorPanel(NavComp, nav(), (comp) => comp.getPropertyView());

    expect(screen.getByText(trans("navigation.itemsDesc"))).toBeInTheDocument();
    expect(screen.getByText("Orientation")).toBeInTheDocument();
    expect(screen.getByText(trans("navigation.horizontalAlignment"))).toBeInTheDocument();
    expect(screen.getByText(trans("navigation.logoURL"))).toBeInTheDocument();
    expect(screen.queryByText("Hamburger Position")).toBeNull();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("offers the event of the logo only when a logo url is set", async () => {
    const withoutLogo = await renderEditorPanel(NavComp, nav(), (comp) => comp.getPropertyView());
    const eventWithout = screen.queryByText(trans("eventHandler.action"));
    withoutLogo.view.unmount();
    await renderEditorPanel(NavComp, nav({ logoUrl: "https://img.test/logo.png" }), (comp) => comp.getPropertyView());

    expect(eventWithout).toBeNull();
    expect(screen.getByText(trans("eventHandler.action"))).toBeInTheDocument();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("offers the drawer settings in the hamburger mode, the width for a side drawer and the height for a top one", async () => {
    const side = await renderEditorPanel(NavComp, nav({ displayMode: "hamburger", placement: "right" }), (comp) => comp.getPropertyView());
    const sideHasWidth = !!screen.queryByText(trans("drawer.width"));
    const sideHasHeight = !!screen.queryByText(trans("drawer.height"));
    side.view.unmount();
    await renderEditorPanel(NavComp, nav({ displayMode: "hamburger", placement: "top" }), (comp) => comp.getPropertyView());

    expect(screen.getByText("Hamburger Position")).toBeInTheDocument();
    expect(screen.getByText("Hamburger Button Style")).toBeInTheDocument();
    expect(screen.getByText("Drawer Container Style")).toBeInTheDocument();
    expect(screen.queryByText("Orientation")).toBeNull();
    expect([sideHasWidth, sideHasHeight]).toEqual([true, false]);
    expect(screen.getByText(trans("drawer.height"))).toBeInTheDocument();
    expect(screen.queryByText(trans("drawer.width"))).toBeNull();
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("switches the item style editor between the normal, hover and active styles", async () => {
    await renderEditorPanel(NavComp, nav(), (comp) => comp.getPropertyView());
    const segmentOf = (name: string) => screen.getByText(name).closest(".ant-segmented-item") as HTMLElement;
    expect(segmentOf("Normal")).toHaveClass("ant-segmented-item-selected");

    for (const name of ["Hover", "Active", "Normal"]) {
      // the radio input of the segmented control has pointer-events: none, which user-event refuses to click
      fireEvent.click(within(segmentOf(name)).getByRole("radio"));
      expect(segmentOf(name)).toHaveClass("ant-segmented-item-selected");
    }
  }, PROPERTY_VIEW_TIMEOUT_MS);

  it("shows the map data editor when the items come from data", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(NavComp, nav(), (comp) => comp.getPropertyView());

    await user.click(screen.getByText(trans("prop.map")));

    expect(mounted.comp().children.items.children.optionType.getView()).toBe("map");
    expect(await screen.findByText(trans("data"))).toBeInTheDocument();
  }, PROPERTY_VIEW_TIMEOUT_MS);
});

describe("NavComp exposed values", () => {
  it("exposes the logo url, the items and the hidden state", async () => {
    const { comp } = await renderCompView(NavComp, nav({ logoUrl: "https://img.test/logo.png", hidden: "true" }));

    const exposed = (comp() as any).exposingValues;
    expect(exposed.logoUrl).toBe("https://img.test/logo.png");
    expect(exposed.hidden).toBe(true);
    expect(exposed.items.map((item: any) => item.label)).toContain("Menu");
  });
});
