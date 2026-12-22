import { act, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import {
  appDsl,
  gridItem,
  presentTexts,
  renderApp,
  simpleContainerData,
} from "comps/comps/containerComp/containerFixtures.test.helpers";
import { SplitLayoutComp } from "./splitLayout";
import { SplitLayoutComp as SplitLayoutFromIndex } from "./index";

const LAYOUT_ID = "split1";

function splitValue(overrides: Record<string, unknown> = {}) {
  return {
    columns: {
      manual: [
        { id: 0, key: "area1", label: "Area 1", width: "30%", minWidth: "10%", maxWidth: "80%" },
        { id: 1, key: "area2", label: "Area 2", width: "70%", collapsible: true },
      ],
    },
    containers: {
      0: simpleContainerData([{ id: "a", name: "areaText1", text: "AREA-ONE" }]),
      1: simpleContainerData([{ id: "b", name: "areaText2", text: "AREA-TWO" }]),
    },
    ...overrides,
  };
}

async function renderSplit(overrides: Record<string, unknown> = {}, readOnly = false) {
  const rendered = await renderApp(appDsl([gridItem(LAYOUT_ID, "splitLayout", "split", splitValue(overrides))]), { readOnly });
  await screen.findByText("AREA-ONE");
  return rendered;
}

const panels = () => Array.from(document.querySelectorAll<HTMLElement>(".ant-splitter-panel"));

describe("split layout view", () => {
  it("is exported from its index", () => {
    expect(SplitLayoutFromIndex).toBe(SplitLayoutComp);
  });

  it.each([false, true])("renders the comps of every area in its own panel (readOnly=%s)", async (readOnly) => {
    await renderSplit({}, readOnly);
    expect(panels()).toHaveLength(2);
    expect(panels()[0].textContent).toContain("AREA-ONE");
    expect(panels()[1].textContent).toContain("AREA-TWO");
  });

  it("lays the areas out horizontally by default and vertically on request", async () => {
    await renderSplit();
    expect(document.querySelector(".ant-splitter-horizontal")).toBeTruthy();
    expect(document.querySelector(".ant-splitter-vertical")).toBeNull();
  });

  it("vertical orientation uses a vertical splitter", async () => {
    await renderSplit({ orientation: "vertical" });
    expect(document.querySelector(".ant-splitter-vertical")).toBeTruthy();
  });

  it("gives each panel the size configured on its area", async () => {
    await renderSplit();
    expect(panels().map((panel) => panel.style.flexBasis)).toEqual(["30%", "70%"]);
  });

  it("follows a change of the configured sizes", async () => {
    const { app } = await renderSplit();
    const comp = app.root().children.ui.getAllCompItems()[LAYOUT_ID].children.comp as any;
    const first = comp.children.columns.children.manual.getView()[0];
    await act(async () => {
      first.children.width.dispatchChangeValueAction("45%");
    });
    await waitFor(() => expect(panels().map((panel) => panel.style.flexBasis)).toEqual(["45%", "70%"]));
  });

  it("areas without a width have no configured size", async () => {
    await renderSplit({
      columns: { manual: [
        { id: 0, key: "area1", label: "Area 1" },
        { id: 1, key: "area2", label: "Area 2" },
      ] },
    });
    expect(panels()).toHaveLength(2);
    expect(panels().map((panel) => panel.style.flexBasis)).not.toContain("30%");
    expect(panels().map((panel) => panel.style.flexBasis.endsWith("%"))).toEqual([false, false]);
  });

  it("the vertical, auto-height layout is given a fixed height for the splitter", async () => {
    await renderSplit({ orientation: "vertical", autoHeight: "auto" });
    const splitter = document.querySelector<HTMLElement>(".ant-splitter")!;
    expect(splitter.style.height).toBe("500px");
  });

  it("the splitter fills its parent otherwise", async () => {
    await renderSplit({ orientation: "horizontal", autoHeight: "auto" });
    expect(document.querySelector<HTMLElement>(".ant-splitter")!.style.height).toBe("100%");
  });

  it("the main scrollbar switches the splitter overflow", async () => {
    await renderSplit({ mainScrollbar: true });
    expect(document.querySelector<HTMLElement>(".ant-splitter")!.style.overflow).toBe("auto");
  });

  it("without the main scrollbar the overflow is hidden", async () => {
    await renderSplit({ mainScrollbar: false });
    expect(document.querySelector<HTMLElement>(".ant-splitter")!.style.overflow).toBe("hidden");
  });
});

describe("split layout property view", () => {
  const LABELS = {
    basic: trans("splitLayout.column"),
    orientation: trans("splitLayout.orientation"),
    matchHeight: trans("splitLayout.matchColumnsHeight"),
    scrollbar: trans("prop.mainScrollbar"),
  };
  const probe = () => presentTexts({ basic: LABELS.basic, orientation: LABELS.orientation });

  it.each([
    ["logic", { basic: true, orientation: false }],
    ["layout", { basic: true, orientation: true }],
    ["both", { basic: true, orientation: true }],
  ] as const)("in %s mode it shows the sections of that mode", async (editorModeStatus, expected) => {
    await renderPropertyView(SplitLayoutComp, splitValue() as any, { editorModeStatus });
    console.log(`[splitLayout] mode ${editorModeStatus}: ${JSON.stringify(probe())}`);
    expect(probe()).toEqual(expected);
  });

  it("offers matching column heights only for the horizontal layout", async () => {
    const horizontal = await renderPropertyView(SplitLayoutComp, splitValue({ orientation: "horizontal" }) as any, { editorModeStatus: "layout" });
    expect(presentTexts({ match: LABELS.matchHeight }).match).toBe(true);
    horizontal.view.unmount();
    await renderPropertyView(SplitLayoutComp, splitValue({ orientation: "vertical" }) as any, { editorModeStatus: "layout" });
    expect(presentTexts({ match: LABELS.matchHeight }).match).toBe(false);
  });

  it("offers the main scrollbar only while the height is fixed", async () => {
    const fixed = await renderPropertyView(SplitLayoutComp, splitValue({ autoHeight: "fixed" }) as any, { editorModeStatus: "layout" });
    expect(presentTexts({ scrollbar: LABELS.scrollbar }).scrollbar).toBe(true);
    fixed.view.unmount();
    await renderPropertyView(SplitLayoutComp, splitValue({ autoHeight: "auto" }) as any, { editorModeStatus: "layout" });
    expect(presentTexts({ scrollbar: LABELS.scrollbar }).scrollbar).toBe(false);
  });
});
