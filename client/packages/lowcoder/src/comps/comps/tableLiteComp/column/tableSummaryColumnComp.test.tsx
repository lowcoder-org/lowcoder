// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { stubMatchMedia } from "test/browser.test.helpers";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";
import { columnChildrenMap, SummaryColumnComp } from "./tableSummaryColumnComp";

const build = (value: Record<string, unknown> = {}) => evalAndReduce(new SummaryColumnComp({ value } as any)) as SummaryColumnComp & Record<string, any>;

describe("the summary cell view", () => {
  test("carries the settings of the cell and the type of its render", () => {
    const view = build({ align: "right", cellColor: "#ff0000", cellTooltip: "sum", render: { compType: "number", comp: { text: "7" } } }).getView() as any;
    expect(view).toMatchObject({ align: "right", cellColor: "#ff0000", cellTooltip: "sum", columnType: "number" });
  });

  test("is a text cell with the default styles when nothing is set", () => {
    const view = build().getView() as any;
    expect(view).toMatchObject({ columnType: "text", textWeight: "normal", fontFamily: "sans-serif", fontStyle: "normal", linkColor: "#3377FF" });
  });

  test("the render of the cell draws and gives the value of its type", () => {
    const comp = build({ render: { compType: "text", comp: { text: "Total" } } });
    const cell = (comp.getView() as any).render({}, "");
    expect(cell.getView().value).toBe("Total");
    render(<>{cell.getView().view({})}</>);
    expect(screen.getByText("Total")).toBeInTheDocument();
  });
});

describe("a summary cell has no editing", () => {
  test("the change set is empty and clearing it does nothing", () => {
    const comp = build();
    expect(comp.getChangeSet()).toEqual({});
    expect(() => comp.dispatchClearChangeSet()).not.toThrow();
  });
});

describe("the exposing node", () => {
  test("is a record of the data index and the render", () => {
    const node = build().exposingNode() as any;
    expect(node.type).toBe("record");
    expect(Object.keys(node.children).sort()).toEqual(["dataIndex", "render"]);
  });
});

describe("selection", () => {
  test("the selection action selects a row of the render", () => {
    let comp: any = build();
    comp = evalAndReduce(comp.reduce(SummaryColumnComp.setSelectionAction("3")));
    expect(comp.children.render.getSelection()).toBe("3");
  });
});

describe("the property view", () => {
  async function renderPanel(value: Record<string, unknown>) {
    stubMatchMedia(false);
    const app = await mountAppRoot(EMPTY_APP_DSL);
    const comp = build(value);
    return render(app.wrap(() => comp.propertyView("0")));
  }
  const has = (text: string) => screen.queryAllByText(text).length > 0;

  test("lists the tooltip, the render, the alignment and the style of the cell", async () => {
    await renderPanel({});
    [trans("table.columnTooltip"), trans("table.align"), "Column Style", trans("style.background"), trans("style.border"), trans("style.borderRadius"), trans("style.textSize"), trans("style.textWeight"), trans("style.fontFamily"), trans("style.fontStyle"), trans("table.cellColor")].forEach(
      (label) => expect(has(label)).toBe(true)
    );
    expect(has("Link Style")).toBe(false);
  });

  test("offers the link style for the link types", async () => {
    const link = await renderPanel({ render: { compType: "link", comp: { text: "a" } } });
    expect(has("Link Style")).toBe(true);
    expect(has("Hover text")).toBe(true);
    expect(has("Active text")).toBe(true);
    link.unmount();
    await renderPanel({ render: { compType: "links", comp: {} } });
    expect(has("Link Style")).toBe(true);
  });

  test("a link has no text colour of its own, as every other type has", async () => {
    const link = await renderPanel({ render: { compType: "link", comp: { text: "a" } } });
    const linkTexts = screen.queryAllByText(trans("text")).length;
    link.unmount();
    await renderPanel({ render: { compType: "number", comp: { text: "1" } } });
    expect(screen.queryAllByText(trans("text")).length).toBeGreaterThan(0);
    expect(linkTexts).toBe(1);
  });

  test("shows the value of the cell for an image type through its source", async () => {
    await renderPanel({ render: { compType: "image", comp: { src: "{{currentCell}}" } } });
    expect(has(trans("table.imageSrc"))).toBe(true);
  });

});
