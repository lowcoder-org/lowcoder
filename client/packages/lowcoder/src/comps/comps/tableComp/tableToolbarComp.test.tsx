import { render, screen, within, waitFor, act, fireEvent } from "@testing-library/react";
import { ReactNode, useReducer, useRef } from "react";
import { MemoryRouter } from "react-router-dom";
import { evalAndReduce } from "comps/utils";
import { mountColumn } from "test/tableComp/columnCell.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { defaultTheme } from "@lowcoder-ee/constants/themeConstants";
import { TableToolbar, TableToolbarComp, tableFilterOperatorMap, TableFilter } from "./tableToolbarComp";

// ---- tableFilterOperatorMap ------------------------------------------------------------------------------------------

type Operator = keyof typeof tableFilterOperatorMap;
const OPERATOR_CASES: Array<{
  operator: Operator;
  filterValue: string;
  /** data value -> expected result */
  cases: Array<[unknown, boolean]>;
}> = [
  { operator: "contain", filterValue: "AB", cases: [["xaby", true], ["XABY", true], ["xy", false], [123, false], [null, false], [undefined, false], ["", false]] },
  { operator: "notContain", filterValue: "AB", cases: [["xaby", false], ["xy", true], [null, true], [undefined, true], [0, true]] },
  { operator: "equal", filterValue: "5", cases: [["5", true], [5, true], ["55", false], [null, false], [undefined, false], [false, false]] },
  { operator: "notEqual", filterValue: "5", cases: [["5", false], [5, false], [6, true], [null, true], [undefined, true]] },
  { operator: "isEmpty", filterValue: "ignored", cases: [["", true], [null, true], [undefined, true], [0, false], ["x", false], [false, false]] },
  { operator: "isNotEmpty", filterValue: "ignored", cases: [["", false], [null, false], [undefined, false], [0, true], ["x", true], [false, true]] },
  // numeric comparisons: the filter value is a string and data is compared as the number it is
  { operator: "gt", filterValue: "5", cases: [[6, true], [5, false], [4, false], [null, false], [undefined, false]] },
  { operator: "gte", filterValue: "5", cases: [[6, true], [5, true], [4, false], [null, false], [undefined, false]] },
  { operator: "lt", filterValue: "5", cases: [[4, true], [5, false], [6, false]] },
  { operator: "lte", filterValue: "5", cases: [[4, true], [5, true], [6, false]] },
];

describe("tableFilterOperatorMap", () => {
  test("has exactly the operators the filter editor offers", () => {
    expect(Object.keys(tableFilterOperatorMap).sort()).toEqual(OPERATOR_CASES.map((c) => c.operator).sort());
    Object.values(tableFilterOperatorMap).forEach((entry) => expect(entry.label).toBeTruthy());
  });

  describe.each(OPERATOR_CASES)("$operator (filter value $filterValue)", ({ operator, filterValue, cases }) => {
    test.each(cases)("data %p -> %p", (data, expected) => {
      expect(tableFilterOperatorMap[operator].filter(filterValue, data as any)).toBe(expected);
    });
  });

  test("lt and lte are the mirror of gt and gte at the boundary", () => {
    const at = (op: Operator, data: number) => tableFilterOperatorMap[op].filter("10", data);
    expect([at("lt", 10), at("lte", 10), at("gt", 10), at("gte", 10)]).toEqual([false, true, false, true]);
  });
});

// ---- the toolbar ---------------------------------------------------------------------------------------------------

const STYLE = {
  background: "#ffffff",
  margin: "0px",
  toolbarText: "#123456",
  border: "#cccccc",
  paginationText: "#111111",
  paginationBackground: "#fafafa",
  paginationActiveBackground: "#eeeeee",
  paginationActiveText: "#000000",
} as any;

const COLUMN_NAME = "Name";
const COLUMN_AGE = "Age";
const COLUMN_SECRET = "Secret";

function mountColumns(ageHiddenByUser = false) {
  const name = mountColumn({ compType: "text", comp: { text: "{{currentCell}}" } }, { title: COLUMN_NAME, dataIndex: "name" });
  const age = mountColumn({ compType: "text", comp: { text: "{{currentCell}}" } }, { title: COLUMN_AGE, dataIndex: "age", tempHide: ageHiddenByUser });
  const secret = mountColumn({ compType: "text", comp: { text: "{{currentCell}}" } }, { title: COLUMN_SECRET, dataIndex: "secret", hide: true });
  return { name, age, secret, all: () => [name.column(), age.column(), secret.column()] };
}

type ToolbarSetup = {
  style?: Record<string, unknown>;
  ageHiddenByUser?: boolean;
  toolbar?: Record<string, unknown>;
  pagination?: Record<string, unknown>;
  hasChange?: boolean;
};

function renderToolbar(setup: ToolbarSetup = {}) {
  const dispatched: any[] = [];
  const mounted = mountColumns(setup.ageHiddenByUser);
  const handlers = {
    onRefresh: jest.fn(),
    onDownload: jest.fn(),
    onSaveChanges: jest.fn(),
    onCancelChanges: jest.fn(),
    onEvent: jest.fn(),
    onPageChange: jest.fn(),
  };
  const toolbarValue = { showRefresh: true, showFilter: true, showDownload: true, columnSetting: true, ...setup.toolbar };

  function Host() {
    const [, force] = useReducer((n: number) => n + 1, 0);
    const comp = useRef<any>(null);
    if (!comp.current) {
      comp.current = evalAndReduce(
        new TableToolbarComp({
          dispatch: (action: any) => {
            dispatched.push(action);
            comp.current = evalAndReduce(comp.current.reduce(action));
            force();
          },
          value: toolbarValue,
        } as any)
      );
    }
    (Host as any).comp = comp;
    return (
      <TableToolbar
        toolbar={comp.current.getView()}
        $style={{ ...STYLE, ...setup.style }}
        pagination={{ total: 25, current: 1, pageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20], onChange: handlers.onPageChange, ...setup.pagination }}
        columns={mounted.all() as any}
        onRefresh={handlers.onRefresh}
        onDownload={handlers.onDownload}
        hasChange={setup.hasChange ?? false}
        onSaveChanges={handlers.onSaveChanges}
        onCancelChanges={handlers.onCancelChanges}
        onEvent={handlers.onEvent}
      />
    );
  }
  const view = render(
    <MemoryRouter>
      <Host />
    </MemoryRouter>
  );
  const filterState = (): TableFilter => (Host as any).comp.current.children.filter.getView();
  const icon = (name: string) => view.container.querySelector(`svg.${name}`) as SVGElement | null;
  return { view, handlers, mounted, dispatched, filterState, icon };
}

/** Opens the ant select with the given index inside the open popover and picks the option with this text. */
async function chooseOption(user: ReturnType<typeof setupUser>, popover: HTMLElement, selectIndex: number, optionText: string) {
  const selector = popover.querySelectorAll(".ant-select-selector")[selectIndex] as HTMLElement;
  await user.click(selector);
  const option = await waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === optionText);
    if (!found) throw new Error(`option ${optionText} not shown; have ${Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent).join("|")}`);
    return found;
  });
  await user.click(option);
}

const popoverOf = async (): Promise<HTMLElement> => {
  const el = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(".ant-popover:not(.ant-popover-hidden)");
    if (!found) throw new Error("no popover");
    return found;
  });
  return el;
};

/** Every css rule of the document whose selector names a class of `element`, as text. */
function cssOf(element: Element): string {
  const classes = Array.from(element.classList);
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .map((rule) => rule.cssText)
    .filter((text) => classes.some((cls) => text.includes(`.${cls}`)))
    .join("\n");
}

describe("TableToolbar", () => {
  beforeEach(() => stubMatchMedia(false));

  describe("style", () => {
    const css = (setup: ToolbarSetup = {}) => {
      const t = renderToolbar(setup);
      const wrapper = t.icon("refresh")!.closest(".toolbar-icons")!.parentElement!.parentElement as HTMLElement;
      return cssOf(wrapper);
    };

    test("takes the background, the margin and the text colours of the toolbar style", () => {
      const text = css();
      expect(text).toContain("background: #ffffff");
      expect(text).toContain("margin: 0px !important");
      expect(text).toContain("stroke: #123456");
      expect(text).toContain("fill: #123456");
      expect(text).toContain("color: #111111");
      expect(text).toContain("background: #fafafa");
      expect(text).toContain("background: #eeeeee");
      expect(text).toContain("color: #000000");
    });

    test("the default text colour leaves the icons and the pagination as the theme draws them", () => {
      const text = css({ style: { toolbarText: defaultTheme.textDark, paginationText: "" } });
      expect(text).not.toContain("stroke: #123456");
      expect(text).toContain("fill: #8b8fa3");
    });

    test("empty pagination colours fall back to the toolbar text, the border and the active text to the theme", () => {
      const text = css({
        style: { paginationText: "", paginationBackground: "", paginationActiveBackground: "", paginationActiveText: "", border: "" },
      });
      expect(text).toContain("color: #123456");
      expect(text).toContain("background: transparent");
      expect(text).toContain("border-color: transparent");
    });

    test("an applied filter marks the filter icon with the primary colour", () => {
      // the hover rules use the same colour: the applied filter adds one more use of it
      const uses = (text: string) => text.split(`stroke: ${defaultTheme.primary}`).length - 1;
      const filtered = css({ toolbar: { filter: { stackType: "and", filters: [{ columnKey: "name", operator: "equal", filterValue: "x" }] } } });
      expect(uses(filtered)).toBe(uses(css()) + 1);
    });

    test("a fixed toolbar sticks to the top above the table and to the bottom below it", () => {
      expect(css({ toolbar: { fixedToolbar: true, position: "above" } })).toContain("top: 0");
      expect(css({ toolbar: { fixedToolbar: true, position: "below" } })).toContain("bottom: 0");
      expect(css({ toolbar: { fixedToolbar: false, position: "below" } })).not.toContain("bottom: 0");
    });
  });

  describe("icons", () => {
    test("shows the icons that are switched on and no others", () => {
      const all = renderToolbar();
      expect([all.icon("refresh"), all.icon("filter"), all.icon("download"), all.icon("column-setting")].map(Boolean)).toEqual([true, true, true, true]);
      all.view.unmount();
      const none = renderToolbar({ toolbar: { showRefresh: false, showFilter: false, showDownload: false, columnSetting: false } });
      expect([none.icon("refresh"), none.icon("filter"), none.icon("download"), none.icon("column-setting")]).toEqual([null, null, null, null]);
    });

    test("refresh runs the refresh callback and fires the refresh event", async () => {
      const user = setupUser();
      const t = renderToolbar();
      await user.click(t.icon("refresh")!);
      expect(t.handlers.onRefresh).toHaveBeenCalledTimes(1);
      expect(t.handlers.onEvent).toHaveBeenCalledWith("refresh");
    });

    test("download runs the download callback only", async () => {
      const user = setupUser();
      const t = renderToolbar();
      await user.click(t.icon("download")!);
      expect(t.handlers.onDownload).toHaveBeenCalledTimes(1);
      expect(t.handlers.onEvent).not.toHaveBeenCalled();
    });
  });

  describe("pagination", () => {
    test("a page change calls the pagination callback and fires pageChange, not pageSizeChange", async () => {
      const user = setupUser();
      const t = renderToolbar();
      await user.click(screen.getByTitle("2"));
      expect(t.handlers.onPageChange).toHaveBeenCalledWith(2, 10);
      expect(t.handlers.onEvent).toHaveBeenCalledWith("pageChange");
      expect(t.handlers.onEvent).not.toHaveBeenCalledWith("pageSizeChange");
    });

    test("a page size change fires pageSizeChange", async () => {
      const user = setupUser();
      const t = renderToolbar();
      const sizeChanger = t.view.container.querySelector(".ant-pagination-options .ant-select-selector") as HTMLElement;
      await user.click(sizeChanger);
      const option = await waitFor(() => {
        const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === "20 / page");
        if (!found) throw new Error("size option not shown");
        return found;
      });
      await user.click(option);
      expect(t.handlers.onPageChange).toHaveBeenCalledWith(1, 20);
      expect(t.handlers.onEvent).toHaveBeenCalledWith("pageSizeChange");
    });

    test("works without a pagination callback", async () => {
      const user = setupUser();
      const t = renderToolbar({ pagination: { onChange: undefined } });
      await user.click(screen.getByTitle("3"));
      expect(t.handlers.onEvent).toHaveBeenCalledWith("pageChange");
    });
  });

  describe("update buttons", () => {
    test("are shown only when there are changes and the buttons are switched on", () => {
      expect(renderToolbar({ hasChange: false }).view.queryByText("Save Changes")).toBeNull();
      const off = renderToolbar({ hasChange: true, toolbar: { showUpdateButtons: false } });
      expect(off.view.queryByText("Save Changes")).toBeNull();
    });

    test("save and cancel call their callbacks", async () => {
      const user = setupUser();
      const t = renderToolbar({ hasChange: true });
      await user.click(screen.getByText("Save Changes"));
      expect(t.handlers.onSaveChanges).toHaveBeenCalledTimes(1);
      expect(t.handlers.onCancelChanges).not.toHaveBeenCalled();
      await user.click(screen.getByText("Cancel"));
      expect(t.handlers.onCancelChanges).toHaveBeenCalledTimes(1);
    });
  });

  describe("filter editor", () => {
    test("offers the visible columns and builds a filter from column, operator and value", async () => {
      const user = setupUser();
      const t = renderToolbar();
      await user.click(t.icon("filter")!);
      const popover = await popoverOf();
      // the first select is the column select: hidden columns are not offered
      await user.click(popover.querySelectorAll(".ant-select-selector")[0] as HTMLElement);
      const offered = await waitFor(() => {
        const names = Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent);
        if (names.length === 0) throw new Error("no options");
        return names;
      });
      expect(offered).toEqual([COLUMN_NAME, COLUMN_AGE]);
      await user.click(Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === COLUMN_AGE)!);
      // an incomplete item is not applied
      expect(t.filterState().filters).toEqual([]);
      await chooseOption(user, popover, 1, tableFilterOperatorMap.gt.label);
      expect(t.filterState().filters).toEqual([]);
      await user.type(popover.querySelector("input.ant-input") as HTMLElement, "30");
      await waitFor(() => expect(t.filterState()).toEqual({ stackType: "and", filters: [{ columnKey: "age", operator: "gt", filterValue: "30" }] }));
      expect(t.handlers.onEvent).toHaveBeenCalledWith("filterChange");
    });

    test("an operator without a value (is empty) disables the input and applies the filter at once", async () => {
      const user = setupUser();
      const t = renderToolbar();
      await user.click(t.icon("filter")!);
      const popover = await popoverOf();
      await chooseOption(user, popover, 0, COLUMN_NAME);
      await chooseOption(user, popover, 1, tableFilterOperatorMap.isEmpty.label);
      await waitFor(() => expect(t.filterState().filters).toEqual([{ columnKey: "name", operator: "isEmpty", filterValue: "" }]));
      expect(popover.querySelector("input.ant-input")).toBeDisabled();
    });

    test("starts from the filter that is stored, adds a second row with a stack type and stores the changed stack type", async () => {
      const user = setupUser();
      const stored: TableFilter = { stackType: "and", filters: [{ columnKey: "name", operator: "equal", filterValue: "Bob" }] };
      const t = renderToolbar({ toolbar: { filter: stored } });
      expect(t.filterState()).toEqual(stored);
      await user.click(t.icon("filter")!);
      const popover = await popoverOf();
      expect(popover.querySelector<HTMLInputElement>("input.ant-input")!.value).toBe("Bob");
      await user.click(within(popover).getByText("Add"));
      await waitFor(() => expect(popover.querySelectorAll("input.ant-input")).toHaveLength(2));
      // selects in document order: row 1 column and operator, then row 2 stack type, column and operator
      await chooseOption(user, popover, 2, "Or");
      await waitFor(() => expect(t.filterState().stackType).toBe("or"));
      // the incomplete second item is not part of the stored filters
      expect(t.filterState().filters).toEqual(stored.filters);
    });

    test("removing the only item or clearing resets the editor and the stored filters", async () => {
      const user = setupUser();
      const stored: TableFilter = {
        stackType: "and",
        filters: [
          { columnKey: "name", operator: "equal", filterValue: "Bob" },
          { columnKey: "age", operator: "gte", filterValue: "3" },
        ],
      };
      const t = renderToolbar({ toolbar: { filter: stored } });
      await user.click(t.icon("filter")!);
      const popover = await popoverOf();
      expect(popover.querySelectorAll("input.ant-input")).toHaveLength(2);
      const deleteIcons = () => Array.from(popover.querySelectorAll("svg")).filter((icon) => icon.textContent === "icon-recycle-bin.svg");
      expect(deleteIcons()).toHaveLength(2);
      // remove the first item
      await user.click(deleteIcons()[0] as unknown as HTMLElement);
      await waitFor(() => expect(t.filterState().filters).toHaveLength(1));
      expect(t.filterState().filters[0].columnKey).toBe("age");
      // removing the last item leaves one blank item and no stored filter
      await user.click(deleteIcons()[0] as unknown as HTMLElement);
      await waitFor(() => expect(t.filterState().filters).toEqual([]));
      expect(popover.querySelectorAll("input.ant-input")).toHaveLength(1);
      expect(popover.querySelector<HTMLInputElement>("input.ant-input")!.value).toBe("");
      // clear on a filled editor
      await user.type(popover.querySelector("input.ant-input") as HTMLElement, "zzz");
      await user.click(within(popover).getByText("Clear"));
      await waitFor(() => expect(popover.querySelector<HTMLInputElement>("input.ant-input")!.value).toBe(""));
      expect(t.filterState().filters).toEqual([]);
    });

    test("OK closes the editor", async () => {
      const user = setupUser();
      const t = renderToolbar();
      await user.click(t.icon("filter")!);
      const popover = await popoverOf();
      await user.click(within(popover).getByText("OK"));
      await waitFor(() => expect(t.icon("filter")!.classList.contains("ant-popover-open")).toBe(false));
    });
  });

  describe("column setting", () => {
    test("lists the columns that can be shown, and a check box hides and shows a column", async () => {
      const user = setupUser();
      const t = renderToolbar();
      await user.click(t.icon("column-setting")!);
      const popover = await popoverOf();
      const labels = Array.from(popover.querySelectorAll("p")).map((p) => p.textContent);
      expect(labels).toEqual([COLUMN_NAME, COLUMN_AGE, "Select All"]);
      const [nameBox, ageBox, allBox] = Array.from(popover.querySelectorAll<HTMLInputElement>("input[type=checkbox]"));
      expect([nameBox.checked, ageBox.checked, allBox.checked]).toEqual([true, true, true]);
      await user.click(ageBox);
      expect(t.mounted.age.column().getView().tempHide).toBe(true);
      expect(t.mounted.name.column().getView().tempHide).toBe(false);
      // the hidden column ("hide" is permanent) is never touched
      expect(t.mounted.secret.column().getView().tempHide).toBe(false);
    });

    test("select all hides every column that is shown, and shows all again", async () => {
      const user = setupUser();
      const t = renderToolbar();
      await user.click(t.icon("column-setting")!);
      const popover = await popoverOf();
      const allBox = Array.from(popover.querySelectorAll<HTMLInputElement>("input[type=checkbox]")).pop()!;
      await user.click(allBox);
      expect([t.mounted.name, t.mounted.age].map((m) => m.column().getView().tempHide)).toEqual([true, true]);
      expect(t.mounted.secret.column().getView().tempHide).toBe(false);
    });

    test("select all shows the columns that the user hid, and is unchecked while one is hidden", async () => {
      const user = setupUser();
      const t = renderToolbar({ ageHiddenByUser: true });
      expect(t.mounted.age.column().getView().tempHide).toBe(true);
      await user.click(t.icon("column-setting")!);
      const popover = await popoverOf();
      const boxes = Array.from(popover.querySelectorAll<HTMLInputElement>("input[type=checkbox]"));
      expect(boxes.map((box) => box.checked)).toEqual([true, false, false]);
      await user.click(boxes[2]);
      expect(t.mounted.age.column().getView().tempHide).toBe(false);
      expect(t.mounted.name.column().getView().tempHide).toBe(false);
    });
  });

  describe("property view", () => {
    test("the toolbar settings are listed, and the column separator only while download is on", async () => {
      const withDownload = await renderPropertyView(TableToolbarComp as any, { showDownload: true });
      const text = withDownload.view.container.textContent!;
      ["Position", "Show Filter", "Show Refresh", "Show Download", "Show Columns Visibility Button", "Column Separator"].forEach((label) => expect(text).toContain(label));
      withDownload.view.unmount();
      const withoutDownload = await renderPropertyView(TableToolbarComp as any, { showDownload: false });
      expect(withoutDownload.view.container.textContent).toContain("Show Download");
      expect(withoutDownload.view.container.textContent).not.toContain("Column Separator");
    });
  });
});
