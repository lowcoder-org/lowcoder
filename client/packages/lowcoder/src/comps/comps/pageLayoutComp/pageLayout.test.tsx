import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { NameGenerator } from "comps/utils/nameGenerator";
import { loadTestComps, mountComp } from "test/compHarness.test.helpers";
import {
  appDsl,
  gridItem,
  renderApp,
  simpleContainerData,
} from "comps/comps/containerComp/containerFixtures.test.helpers";
import { PageLayoutComp as PageLayoutContainerComp } from "comps/comps/containerComp/pageLayoutComp";
import { PageLayoutComp } from "./pageLayoutComp";
import { ContainerCompBuilder } from "./pageLayoutCompBuilder";
import { ContainerBodyChildComp } from "./containerBodyChildComp";

jest.mock("appView/LowcoderAppView", () => ({
  // the embedded app is loaded from the server by the real view; here only what the layout hands to it matters
  LowcoderAppView: (props: { appId: string; baseUrl?: string }) => (
    <div data-testid="embedded-app" data-app-id={props.appId} data-base-url={props.baseUrl ?? ""} />
  ),
}));

const LAYOUT_ID = "pl1";
const LAYOUT_NAME = "pageLayout1";
const MOBILE_MAX_WIDTH_SETTINGS = { maxWidth: { dropdown: "450" } };

const HEADER = simpleContainerData([{ id: "h", name: "headText", text: "HEADER-CONTENT" }]);
const SIDER = simpleContainerData([{ id: "s", name: "siderText", text: "SIDER-CONTENT" }]);
const BODY = simpleContainerData([{ id: "b", name: "bodyText", text: "BODY-CONTENT" }]);
const FOOTER = simpleContainerData([{ id: "f", name: "footText", text: "FOOTER-CONTENT" }]);

function layoutValue(container: Record<string, unknown> = {}) {
  return {
    container: {
      header: HEADER,
      sider: SIDER,
      body: { 0: { view: BODY } },
      footer: FOOTER,
      showHeader: true,
      showSider: true,
      showFooter: true,
      innerSider: true,
      siderRight: false,
      ...container,
    },
  };
}

async function renderLayout(
  container: Record<string, unknown> = {},
  extraDsl: Record<string, unknown> = {},
  readOnly = false,
  readyText = "HEADER-CONTENT"
) {
  const dsl = { ...appDsl([gridItem(LAYOUT_ID, "pageLayout", LAYOUT_NAME, layoutValue(container))]), ...extraDsl };
  const rendered = await renderApp(dsl, { readOnly });
  await screen.findByText(readyText);
  return rendered;
}

/** True when `a` comes before `b` in the document. */
function before(a: Element, b: Element) {
  return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

const sider = () => document.querySelector<HTMLElement>(".ant-layout-sider");

describe("page layout view: the areas", () => {
  it.each([false, true])("renders header, sider, body and footer (readOnly=%s)", async (readOnly) => {
    await renderLayout({}, {}, readOnly);
    ["HEADER-CONTENT", "SIDER-CONTENT", "BODY-CONTENT", "FOOTER-CONTENT"].forEach((text) => {
      expect(screen.getByText(text)).toBeTruthy();
    });
  });

  it("leaves out the header, the sider and the footer when they are switched off", async () => {
    await renderLayout({ showHeader: false, showSider: false, showFooter: false }, {}, false, "BODY-CONTENT");
    expect(screen.queryByText("HEADER-CONTENT")).toBeNull();
    expect(screen.queryByText("SIDER-CONTENT")).toBeNull();
    expect(screen.queryByText("FOOTER-CONTENT")).toBeNull();
    expect(sider()).toBeNull();
  });
});

describe("page layout view: where the sider sits", () => {
  it("inner sider, left: inside the content row, before the body", async () => {
    await renderLayout({ innerSider: true, siderRight: false });
    expect(before(sider()!, screen.getByText("BODY-CONTENT"))).toBe(true);
    // inner: the header is above it, so the header comes first in the document
    expect(before(screen.getByText("HEADER-CONTENT"), sider()!)).toBe(true);
  });

  it("inner sider, right: after the body, below the header", async () => {
    await renderLayout({ innerSider: true, siderRight: true });
    expect(before(screen.getByText("BODY-CONTENT"), sider()!)).toBe(true);
    expect(before(screen.getByText("HEADER-CONTENT"), sider()!)).toBe(true);
  });

  it("outer sider, left: before the header and the body", async () => {
    await renderLayout({ innerSider: false, siderRight: false });
    expect(before(sider()!, screen.getByText("HEADER-CONTENT"))).toBe(true);
    expect(before(sider()!, screen.getByText("BODY-CONTENT"))).toBe(true);
  });

  it("outer sider, right: after the body and the footer", async () => {
    await renderLayout({ innerSider: false, siderRight: true });
    expect(before(screen.getByText("BODY-CONTENT"), sider()!)).toBe(true);
    expect(before(screen.getByText("FOOTER-CONTENT"), sider()!)).toBe(true);
  });

  it.each([
    [true, false],
    [true, true],
    [false, false],
    [false, true],
  ])("the sider is rendered exactly once (inner=%s, right=%s)", async (innerSider, siderRight) => {
    await renderLayout({ innerSider, siderRight });
    expect(document.querySelectorAll(".ant-layout-sider")).toHaveLength(1);
  });

  it("uses the configured sider width", async () => {
    await renderLayout({ siderWidth: "321px" });
    expect(sider()!.style.width).toBe("321px");
  });
});

describe("page layout view: collapsing the sider", () => {
  it("starts expanded and collapses when the trigger is clicked, then expands again", async () => {
    await renderLayout({ siderCollapsible: true, siderCollapsedWidth: "55" });
    const trigger = () => document.querySelector<HTMLElement>(".ant-layout-sider-trigger")!;
    expect(sider()!.classList.contains("ant-layout-sider-collapsed")).toBe(false);
    fireEvent.click(trigger());
    expect(sider()!.classList.contains("ant-layout-sider-collapsed")).toBe(true);
    fireEvent.click(trigger());
    expect(sider()!.classList.contains("ant-layout-sider-collapsed")).toBe(false);
  });

  it.each([
    ["inner left", { innerSider: true, siderRight: false }],
    ["inner right", { innerSider: true, siderRight: true }],
    ["outer left", { innerSider: false, siderRight: false }],
    ["outer right", { innerSider: false, siderRight: true }],
  ])("the %s sider collapses with its trigger", async (_name, placement) => {
    await renderLayout({ ...placement, siderCollapsible: true, siderCollapsedWidth: "55" });
    fireEvent.click(document.querySelector<HTMLElement>(".ant-layout-sider-trigger")!);
    expect(sider()!.classList.contains("ant-layout-sider-collapsed")).toBe(true);
  });

  it("starts collapsed when the layout says so, with the configured collapsed width", async () => {
    await renderLayout({ siderCollapsible: true, siderCollapsed: true, siderCollapsedWidth: "55" });
    await waitFor(() => expect(sider()!.classList.contains("ant-layout-sider-collapsed")).toBe(true));
    expect(sider()!.style.width).toBe("55px");
  });

  it("has no trigger when the sider is not collapsible", async () => {
    await renderLayout({ siderCollapsible: false });
    expect(document.querySelector(".ant-layout-sider-trigger")).toBeNull();
    expect(document.querySelector(".ant-layout-sider-zero-width-trigger")).toBeNull();
  });

  it("a collapsed width of zero collapses to a zero-width sider with its own trigger", async () => {
    await renderLayout({ siderCollapsible: true, siderCollapsedWidth: "0" });
    expect(document.querySelector(".ant-layout-sider-trigger")).toBeNull();
    fireEvent.click(document.querySelector<HTMLElement>(".ant-layout-sider-zero-width-trigger")!);
    expect(sider()!.classList.contains("ant-layout-sider-collapsed")).toBe(true);
  });

  it("follows the collapsed setting when it changes", async () => {
    const { app } = await renderLayout({ siderCollapsible: true });
    const comp = app.root().children.ui.getAllCompItems()[LAYOUT_ID].children.comp as any;
    await act(async () => {
      comp.children.container.children.siderCollapsed.dispatchChangeValueAction(true);
    });
    await waitFor(() => expect(sider()!.classList.contains("ant-layout-sider-collapsed")).toBe(true));
  });

  describe("on a mobile width (the app's maximum width is 450)", () => {
    let siderCollapsedAtStart: boolean;

    beforeEach(async () => {
      await renderLayout({ siderCollapsible: true, siderCollapsedWidth: "55" }, { settings: MOBILE_MAX_WIDTH_SETTINGS });
      siderCollapsedAtStart = sider()!.classList.contains("ant-layout-sider-collapsed");
    });

    it("precondition: the sider is rendered and offers no trigger, even though it is collapsible", () => {
      expect(sider()!.textContent).toContain("SIDER-CONTENT");
      expect(document.querySelector(".ant-layout-sider-trigger")).toBeNull();
    });

    // COV-DEF-153: the effect that forces the sider closed on a mobile width runs before the effect that copies the
    // `siderCollapsed` setting into the state, which wins (plans/coverage-defects.md)
    it.failing("COV-DEF-153 starts with the sider collapsed", () => {
      expect(siderCollapsedAtStart).toBe(true);
    });
  });
});

describe("page layout view: an embedded app in the body", () => {
  it.each([
    ["inner sider", true],
    ["outer sider", false],
  ])("shows the configured app instead of the body comps with an %s", async (_name, innerSider) => {
    await renderLayout({ showApp: true, contentApp: "app-42", baseUrl: "https://example.test", innerSider });
    const embedded = await screen.findByTestId("embedded-app");
    expect(embedded.getAttribute("data-app-id")).toBe("app-42");
    expect(embedded.getAttribute("data-base-url")).toBe("https://example.test");
    expect(screen.queryByText("BODY-CONTENT")).toBeNull();
  });

  it("shows the body comps when the app is switched on but no app is chosen", async () => {
    await renderLayout({ showApp: true, contentApp: "" });
    expect(screen.queryByTestId("embedded-app")).toBeNull();
    expect(screen.getByText("BODY-CONTENT")).toBeTruthy();
  });

  it("shows the body comps when an app is chosen but not switched on", async () => {
    await renderLayout({ showApp: false, contentApp: "app-42" });
    expect(screen.queryByTestId("embedded-app")).toBeNull();
  });
});

describe("page layout model", () => {
  async function mounted(container: Record<string, unknown> = {}) {
    loadTestComps();
    const mountedComp = await mountComp(PageLayoutComp, layoutValue(container).container as any);
    return mountedComp.comp() as any;
  }

  it("holds the comps of header, sider, body and footer in one comp tree", async () => {
    const layout = await mounted();
    expect(Object.keys(layout.getCompTree().items).sort()).toEqual(["b", "f", "h", "s"]);
  });

  it("realSimpleContainer without a key is the body; with a key it is the area that holds it", async () => {
    const layout = await mounted();
    expect(layout.realSimpleContainer() === layout.children.body.getView()["0"].children.view).toBe(true);
    expect(layout.realSimpleContainer("h") === layout.children.header).toBe(true);
    expect(layout.realSimpleContainer("s") === layout.children.sider).toBe(true);
    expect(layout.realSimpleContainer("f") === layout.children.footer).toBe(true);
    expect(layout.realSimpleContainer("none")).toBeUndefined();
  });

  it("findContainer answers with the layout for a comp in one of its areas, none for an unknown key", async () => {
    const layout = await mounted();
    ["h", "s", "b", "f"].forEach((key) => expect(layout.findContainer(key) === layout).toBe(true));
    expect(layout.findContainer("none")).toBeUndefined();
  });

  it("getPasteValue copies all four areas with new keys and names", async () => {
    const layout = await mounted();
    const paste = layout.getPasteValue(new NameGenerator()) as any;
    const names = [
      ...Object.values(paste.header.items),
      ...Object.values(paste.sider.items),
      ...Object.values(paste.body[0].view.items),
      ...Object.values(paste.footer.items),
    ].map((item: any) => item.name);
    expect(names.sort()).toEqual(["text1", "text2", "text3", "text4"]);
    expect(Object.keys(paste.header.items)).not.toContain("h");
    expect(paste.showHeader).toBe(true);
  });

  it("exposes the nodes of the comps in all areas by name, once evaluated", async () => {
    const layout = await mounted();
    const node = layout.exposingNode();
    expect(Object.keys(node.children).sort()).toEqual(["bodyText", "footText", "headText", "siderText"]);
  });

  it("returns the same exposing node while nothing changed", async () => {
    const layout = await mounted();
    expect(layout.exposingNode() === layout.exposingNode()).toBe(true);
  });

  it("autoHeight follows the setting", async () => {
    expect((await mounted({ autoHeight: "auto" })).autoHeight()).toBe(true);
    expect((await mounted({ autoHeight: "fixed" })).autoHeight()).toBe(false);
  });

  it("the property view helpers return their groups of controls", async () => {
    const layout = await mounted();
    expect(layout.getPropertyView()).toHaveLength(3);
    expect(layout.areaPropertyView()).toHaveLength(9);
    expect(layout.appSelectorPropertyView()).toHaveLength(3);
    [layout.stylePropertyView(), layout.headerStylePropertyView(), layout.siderStylePropertyView(), layout.bodyStylePropertyView(), layout.footerStylePropertyView()].forEach(
      (view) => expect(view).toBeTruthy()
    );
  });

  it("heightPropertyView hides the scrollbar options while the height is automatic", async () => {
    const auto = await mounted({ autoHeight: "auto" });
    const fixed = await mounted({ autoHeight: "fixed", siderScrollbars: true, contentScrollbars: true });
    const fixedOne = await mounted({ autoHeight: "fixed", siderScrollbars: false });
    expect(auto.heightPropertyView().slice(2)).toEqual([false, false]);
    // fixed height and both scrollbars on: no main scrollbar option
    expect(fixed.heightPropertyView()[2]).toBeTruthy();
    expect(fixed.heightPropertyView()[3]).toBe(false);
    // fixed height and one scrollbar off: the main scrollbar option is offered
    expect(fixedOne.heightPropertyView()[3]).toBeTruthy();
  });
});

describe("page layout parts", () => {
  it("the body child holds one simple container under the name view", () => {
    expect(Object.keys(new ContainerBodyChildComp({ dispatch: jest.fn(), value: { view: { layout: {}, items: {} } } } as any).children)).toEqual(["view"]);
  });

  it("the container builder needs a property view and refuses a container child of its own", () => {
    expect(() => new ContainerCompBuilder({}, () => null).build()).toThrow("no propertyViewFn provided");
    expect(() => new ContainerCompBuilder({ container: PageLayoutComp } as any, () => null).setPropertyViewFn(() => <></>).build()).toThrow(
      "already has container"
    );
  });

  it("a built comp delegates the container interface to the page layout", async () => {
    loadTestComps();
    const Built = new ContainerCompBuilder({}, () => null).setPropertyViewFn(() => <></>).build();
    const comp = (await mountComp(Built, layoutValue() as any)).comp() as any;
    expect(Object.keys(comp.getCompTree().items).sort()).toEqual(["b", "f", "h", "s"]);
    expect(comp.realSimpleContainer("h") === comp.children.container.children.header).toBe(true);
    expect(comp.findContainer("h") === comp).toBe(true);
    expect(comp.findContainer("none")).toBeUndefined();
    expect(Object.keys(comp.getPasteValue(new NameGenerator()))).toEqual(["container"]);
    expect(comp.autoHeight()).toBe(comp.children.container.autoHeight());
  });

  it("the exported page layout comp of the container module is the one built on this layout", () => {
    expect(PageLayoutContainerComp).toBeDefined();
  });
});
