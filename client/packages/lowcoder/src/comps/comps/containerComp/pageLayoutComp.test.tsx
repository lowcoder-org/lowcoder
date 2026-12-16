import { act, screen, waitFor } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { NameGenerator } from "comps/utils/nameGenerator";
import { trans } from "i18n";
import { buildComp, loadTestComps, renderPropertyView } from "test/compHarness.test.helpers";
import { appDsl, gridItem, presentTexts, renderApp, simpleContainerData } from "./containerFixtures.test.helpers";
import { defaultPageLayoutData, PageLayoutComp } from "./pageLayoutComp";

const LAYOUT_ID = "pl";

describe("page layout comp: old data", () => {
  it("reads a container with layout and items as the body of a layout with header and sider, no footer", () => {
    loadTestComps();
    const old = { container: simpleContainerData([{ id: "t", name: "oldText", text: "OLD" }]), autoHeight: "fixed", scrollbars: true };
    const container = buildComp(PageLayoutComp, old as any).children.container as any;
    expect(Object.keys(container.getCompTree().items)).toEqual(["t"]);
    expect(container.children.showHeader.getView()).toBe(true);
    expect(container.children.showSider.getView()).toBe(true);
    expect(container.children.showFooter.getView()).toBe(false);
    expect(container.children.autoHeight.getView()).toBe(false);
    expect(container.children.contentScrollbars.getView()).toBe(true);
  });

  it("reads the oldest format (layout and items beside the settings) the same way", () => {
    loadTestComps();
    const old = simpleContainerData([{ id: "t", name: "oldText", text: "OLD" }]);
    const container = buildComp(PageLayoutComp, old as any).children.container as any;
    expect(Object.keys(container.getCompTree().items)).toEqual(["t"]);
  });

  it("reads the current format as it is", () => {
    loadTestComps();
    const container = buildComp(PageLayoutComp, { container: { showHeader: false, showSider: false } } as any).children.container as any;
    expect(container.children.showHeader.getView()).toBe(false);
    expect(container.children.showSider.getView()).toBe(false);
  });
});

describe("page layout comp: the sider state", () => {
  async function renderLayout(container: Record<string, unknown> = {}) {
    const rendered = await renderApp(
      appDsl([gridItem(LAYOUT_ID, "pageLayout", "pageLayout1", { container: { siderCollapsible: true, siderCollapsedWidth: "55", ...container, body: { 0: { view: simpleContainerData([{ id: "b", name: "bodyText", text: "PL-BODY" }]) } } } })])
    );
    await screen.findByText("PL-BODY");
    return { ...rendered, comp: () => rendered.app.root().children.ui.getAllCompItems()[LAYOUT_ID].children.comp as any };
  }

  it("exposes whether the sider is collapsed", async () => {
    const { comp } = await renderLayout({ siderCollapsed: true });
    expect(comp().exposingValues.siderCollapsed).toBe(true);
  });

  it("the setSiderCollapsed method collapses and expands the sider", async () => {
    const { comp } = await renderLayout();
    const call = (collapsed: boolean) =>
      act(() => {
        comp().dispatch(customAction({ type: "execute", methodName: "setSiderCollapsed", params: [collapsed] }, false));
      });
    expect(comp().exposingValues.siderCollapsed).toBe(false);
    await call(true);
    await waitFor(() => expect(comp().exposingValues.siderCollapsed).toBe(true));
    expect(document.querySelector(".ant-layout-sider")!.classList.contains("ant-layout-sider-collapsed")).toBe(true);
    await call(false);
    await waitFor(() => expect(comp().exposingValues.siderCollapsed).toBe(false));
    expect(document.querySelector(".ant-layout-sider")!.classList.contains("ant-layout-sider-collapsed")).toBe(false);
  });

  it("describes the method it exposes", async () => {
    const { comp } = await renderLayout();
    expect(comp().getMethodConfig().map((method: any) => [method.name, method.params.map((param: any) => param.type)])).toEqual([
      ["setSiderCollapsed", ["boolean"]],
    ]);
  });
});

describe("page layout comp property view", () => {
  const probe = () =>
    presentTexts({
      showApp: trans("prop.showApp"),
      appId: trans("prop.appID"),
      baseUrl: trans("prop.baseURL"),
      headerStyle: "Header Style",
      siderStyle: "Sider Style",
      bodyStyle: "Body Style",
      footerStyle: "Footer Style",
    });

  it("in logic mode offers the app selector and no style sections", async () => {
    await renderPropertyView(PageLayoutComp, { container: {} } as any, { editorModeStatus: "logic" });
    expect(probe()).toMatchObject({ showApp: true, appId: false, baseUrl: false, bodyStyle: false });
  });

  it("asks for the app id and base url once the app is switched on", async () => {
    await renderPropertyView(PageLayoutComp, { container: { showApp: true } } as any, { editorModeStatus: "logic" });
    expect(probe()).toMatchObject({ showApp: true, appId: true, baseUrl: true });
  });

  it("in layout mode shows the style of the areas that are shown", async () => {
    await renderPropertyView(PageLayoutComp, { container: { showHeader: true, showSider: true, showFooter: true } } as any, { editorModeStatus: "layout" });
    expect(probe()).toMatchObject({ showApp: false, headerStyle: true, siderStyle: true, bodyStyle: true, footerStyle: true });
  });

  it("leaves out the style of the areas that are off, but always has the body style", async () => {
    await renderPropertyView(PageLayoutComp, { container: { showHeader: false, showSider: false, showFooter: false } } as any, { editorModeStatus: "layout" });
    expect(probe()).toMatchObject({ headerStyle: false, siderStyle: false, bodyStyle: true, footerStyle: false });
  });
});

describe("defaultPageLayoutData", () => {
  it("is a header with a navigation of three entries, the middle one with two sub-entries", () => {
    const data = defaultPageLayoutData("pageLayout1", new NameGenerator()) as any;
    const header = Object.values(data.container.header.items) as any[];
    expect(header).toHaveLength(1);
    expect(header[0].compType).toBe("navigation");
    expect(header[0].name).toBe("pageNavigation1");
    expect(header[0].comp.items.map((item: any) => item.label)).toEqual(["Home", "Services", "About"]);
    expect(header[0].comp.items[1].items.map((item: any) => item.label)).toEqual(["Lowcode Platform", "App Development"]);
    expect(Object.values(data.container.header.layout)[0]).toMatchObject({ h: 6, w: 24 });
  });
});
