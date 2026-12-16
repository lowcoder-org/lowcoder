// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ColumnTypeComp, ColumnTypeCompMap } from "./columnTypeComp";

const KEPT_TEXT = "{{currentRow.name}}";
const DEFAULT_TEXT = "{{currentCell}}";
const TYPE_COUNT = 21;

/** The comp of a column's render type, evaluated, whose dispatches reduce the comp itself. */
function mountType(value: Record<string, unknown>) {
  let comp: any = new ColumnTypeComp({
    dispatch: (action: any) => {
      comp = evalAndReduce(comp.reduce(action));
    },
    value,
  } as any);
  comp = evalAndReduce(comp);
  return { comp: () => comp };
}

/** Picks a column type in the dropdown of the property panel. */
async function pickType(user: ReturnType<typeof setupUser>, label: string, container: HTMLElement) {
  await user.click(container.querySelector(".ant-select-selector") as HTMLElement);
  // the list is virtualised: searching brings the option into the drawn rows
  await user.type(screen.getByRole("combobox"), label);
  const matches = await screen.findAllByText(label);
  fireEvent.click(matches.find((match) => match.closest(".ant-select-item-option"))!);
}

describe("ColumnTypeCompMap", () => {
  it("registers every column type of the panel, each as a comp class that knows whether it can be edited", () => {
    const types = Object.keys(ColumnTypeCompMap);
    console.log("[columnTypeComp] registered types", types.join(","));
    expect(types).toHaveLength(TYPE_COUNT);
    expect(new Set(types).size).toBe(TYPE_COUNT);
    types.forEach((type) => {
      expect(typeof (ColumnTypeCompMap as any)[type].canBeEditable).toBe("function");
    });
  });

  it.each([
    ["text", true],
    ["number", true],
    ["tag", true],
    ["select", true],
    ["badgeStatus", true],
    ["switch", true],
    ["rating", true],
    ["progress", true],
    ["time", true],
    ["password", true],
    ["button", false],
  ])("the %s type is editable: %s", (type, editable) => {
    expect((ColumnTypeCompMap as any)[type].canBeEditable()).toBe(editable);
  });
});

describe("ColumnTypeComp view", () => {
  it("is a text column by default", () => {
    const mounted = mountType({});
    expect(mounted.comp().children.compType.getView()).toBe("text");
  });

  it("gives the cell view of its type and the display value of its type", () => {
    const mounted = mountType({ compType: "number", comp: { text: "3.7" } });
    const view = mounted.comp().getView();
    expect(view.value).toBe(3.7);
    const { container } = render(<MemoryRouter>{view.view({})}</MemoryRouter>);
    expect(container.textContent).toBe("3");
  });

  it("the display value follows the type that is selected", () => {
    // the view of some types reads a style control, a hook: read it inside a render
    const displayOf = (value: Record<string, unknown>) => {
      const mounted = mountType(value);
      return renderHook(() => mounted.comp().getView().value).result.current;
    };
    expect(displayOf({ compType: "text", comp: { text: "abc" } })).toBe("abc");
    expect(displayOf({ compType: "switch", comp: { switchState: "true" } })).toBe(true);
    expect(displayOf({ compType: "tag", comp: { text: "a,b" } })).toBe("a,b");
  });
});

describe("ColumnTypeComp property view", () => {
  it("shows the type dropdown and the property view of the selected type", async () => {
    const { view } = await renderPropertyView(ColumnTypeComp, { compType: "number", comp: { text: "1" } });
    expect(screen.getByText(trans("table.columnType"))).toBeInTheDocument();
    expect(view.container.querySelector(".ant-select-selection-item")?.textContent).toBe(trans("table.number"));
    // a property of the number type
    expect(screen.getAllByText(trans("table.numberStep")).length).toBeGreaterThan(0);
  });

  it("lists every column type in the dropdown", async () => {
    const user = setupUser();
    const { view } = await renderPropertyView(ColumnTypeComp, { compType: "text", comp: { text: "x" } });
    await user.click(view.container.querySelector(".ant-select-selector") as HTMLElement);
    await waitFor(() => expect(document.body.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));
    // the list is virtualised: the first rows are drawn, and its accessible list holds all of them
    const listbox = screen.getByRole("listbox");
    expect(listbox.querySelectorAll("[role=option]").length).toBe(TYPE_COUNT);
  });

  it("changing the type keeps the text of a type that has one", async () => {
    const user = setupUser();
    const { mounted, view } = await renderPropertyView(ColumnTypeComp, { compType: "text", comp: { text: KEPT_TEXT } });
    await pickType(user, trans("table.link"), view.container);
    const json = mounted.comp().toJsonValue() as any;
    console.log("[columnTypeComp] after text -> link", JSON.stringify(json));
    expect(json.compType).toBe("link");
    expect(json.comp.text).toBe(KEPT_TEXT);
  });

  it("changing the type of a column that has no text resets the text to the current cell", async () => {
    const user = setupUser();
    const { mounted, view } = await renderPropertyView(ColumnTypeComp, {
      compType: "switch",
      comp: { switchState: "true" },
    });
    await pickType(user, trans("table.text"), view.container);
    const json = mounted.comp().toJsonValue() as any;
    expect(json.compType).toBe("text");
    expect(json.comp.text).toBe(DEFAULT_TEXT);
  });
});
