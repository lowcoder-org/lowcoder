import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { changeChildAction } from "lowcoder-core";
import copy from "copy-to-clipboard";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { stubMatchMedia, stubElementSizes } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { recordedEvents, firedEvents } from "test/tableComp/tableEvents.test.helpers";
import { bodyRows, col, headerTitles, mountTable, PEOPLE, Rendered, rowOf } from "test/tableComp/tableView.test.helpers";
import { saveDataAsFile } from "util/fileUtils";

jest.mock("copy-to-clipboard");
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  ...jest.requireActual("lowcoder-design/src/components/GlobalInstances"),
  messageInstance: { warning: jest.fn() },
}));
jest.mock("util/fileUtils", () => ({ ...jest.requireActual("util/fileUtils"), saveDataAsFile: jest.fn() }));

describe("rows and header", () => {
  test("shows a header cell per visible column and a row per record", async () => {
    const t = await mountTable({ columns: [col("id"), col("name", { title: "Full name" }), col("team", { hide: true })] });
    expect(headerTitles(t.view.container)).toEqual(["id", "Full name"]);
    expect(bodyRows(t.view.container)).toEqual([["1", "Alice"], ["2", "Bob"], ["3", "Carol"], ["4", "Dan"], ["5", "Eve"]]);
  });

  test("hideHeader removes the header row", async () => {
    const t = await mountTable({ hideHeader: true });
    expect(t.view.container.querySelector("thead")).toBeNull();
    expect(bodyRows(t.view.container)).toHaveLength(5);
  });

  test("a table without visible columns says so, with the toolbar below or above it", async () => {
    const ONLY_HIDDEN = { data: JSON.stringify([{ id: 1 }]), columns: [col("id", { hide: true })] };
    const below = await mountTable({ ...ONLY_HIDDEN, toolbar: { position: "below" } });
    expect(below.view.container.textContent).toContain("No Columns");
    expect(below.view.container.querySelector(".ant-pagination")).not.toBeNull();
    below.view.unmount();
    const above = await mountTable({ ...ONLY_HIDDEN, toolbar: { position: "above" }, hideToolbar: true });
    expect(above.view.container.textContent).toContain("No Columns");
    expect(above.view.container.querySelector(".ant-pagination")).toBeNull();
  });

  test("a table flagged hidden is still drawn in the editor, where it is only faded", async () => {
    // Limit: the fade is `opacity: 50%` on a wrapper, which jsdom's CSS parser drops, so only the drawing is asserted.
    const hidden = await mountTable({ hidden: "true" });
    expect((hidden.comp() as any).children.hidden.getView()).toBe(true);
    expect(bodyRows(hidden.view.container)).toHaveLength(5);
  });

  test("className and data-testid reach the wrapper", async () => {
    const t = await mountTable({ className: "my-table", dataTestId: "people" });
    const wrapper = t.view.container.querySelector('[data-testid="people"]') as HTMLElement;
    expect(wrapper).not.toBeNull();
    expect(wrapper.classList.contains("my-table")).toBe(true);
  });
});


describe("pagination", () => {
  test("shows the rows of the current page only and moves to another page from the toolbar", async () => {
    const user = setupUser();
    const t = await mountTable({ pagination: { pageSize: "2" } });
    expect(bodyRows(t.view.container)).toEqual([["1", "Alice", "red"], ["2", "Bob", "blue"]]);
    await user.click(screen.getByTitle("2"));
    await waitFor(() => expect(t.values().pageNo).toBe(2));
    await t.settle();
    expect(bodyRows(t.view.container)).toEqual([["3", "Carol", "red"], ["4", "Dan", "blue"]]);
    await user.click(screen.getByTitle("3"));
    await t.settle();
    expect(bodyRows(t.view.container)).toEqual([["5", "Eve", "red"]]);
  });

  test("a page past the last one falls back to the first page", async () => {
    const t = await mountTable({ pagination: { pageSize: "2", pageNo: 9 } });
    expect(bodyRows(t.view.container)[0][1]).toBe("Alice");
    expect(t.view.container.querySelector(".ant-pagination-item-active")?.textContent).toBe("1");
  });

  test("a given total drives the page count while the rows stay as they are (server side paging)", async () => {
    const t = await mountTable({ pagination: { pageSize: "10", total: "100" } });
    expect(bodyRows(t.view.container)).toHaveLength(5);
    const lastPage = Array.from(t.view.container.querySelectorAll(".ant-pagination-item")).pop();
    expect(lastPage?.getAttribute("title")).toBe("10");
  });

  test("the size changer changes the number of rows and fires pageSizeChange", async () => {
    const user = setupUser();
    const t = await mountTable({ pagination: { showSizeChanger: true, pageSizeOptions: "[2, 4]", changeablePageSize: 2 }, onEvent: recordedEvents("pageSizeChange", "pageChange") });
    expect(bodyRows(t.view.container)).toHaveLength(2);
    await user.click(t.view.container.querySelector(".ant-pagination-options .ant-select-selector") as HTMLElement);
    const option = await waitFor(() => {
      const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === "4 / page");
      if (!found) throw new Error("no option");
      return found;
    });
    await user.click(option);
    await t.settle();
    expect(bodyRows(t.view.container)).toHaveLength(4);
    expect(firedEvents()).toContain("pageSizeChange");
    expect(t.values().pageSize).toBe(4);
  });
});


describe("sorting", () => {
  const SORTABLE = [col("id"), col("name", { sortable: true }), col("team")];

  test("clicking a sortable header sorts ascending, then descending, then clears, and fires sortChange", async () => {
    const user = setupUser();
    const t = await mountTable({ columns: SORTABLE, onEvent: recordedEvents("sortChange") });
    const header = () => within(t.view.container.querySelector("thead") as HTMLElement).getByText("name");
    await user.click(header());
    await t.settle();
    expect(t.values().sortColumns).toEqual([{ column: "name", desc: false }]);
    await user.click(header());
    await t.settle();
    expect(t.values().sortColumns).toEqual([{ column: "name", desc: true }]);
    expect(bodyRows(t.view.container).map((r) => r[1])).toEqual(["Eve", "Dan", "Carol", "Bob", "Alice"]);
    await user.click(header());
    await t.settle();
    expect(t.values().sortColumns).toEqual([]);
    expect(firedEvents()).toEqual(["sortChange", "sortChange", "sortChange"]);
  });

  test("a column that is not sortable has no sorter", async () => {
    const t = await mountTable({ columns: SORTABLE });
    expect(t.view.container.querySelectorAll("th.ant-table-column-has-sorters")).toHaveLength(1);
  });
});


describe("header filters", () => {
  test("a filterable column offers its values, and choosing one filters the rows and fires filterChange", async () => {
    const user = setupUser();
    const t = await mountTable({
      data: JSON.stringify(PEOPLE.map(({ id, team }) => ({ id, team }))),
      columns: [col("id"), col("team", { filterable: true })],
      onEvent: recordedEvents("filterChange"),
    });
    await user.click(t.view.container.querySelector(".ant-table-filter-trigger") as HTMLElement);
    const dropdown = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(".ant-table-filter-dropdown");
      if (!found) throw new Error("no filter dropdown");
      return found;
    });
    expect(within(dropdown).getAllByRole("checkbox").length).toBe(2);
    await user.click(within(dropdown).getByText("red"));
    await user.click(within(dropdown).getByText("OK"));
    await t.settle();
    expect(t.values().headerFilters).toEqual({ team: ["red"] });
    expect(bodyRows(t.view.container)).toEqual([["1", "red"], ["3", "red"], ["5", "red"]]);
    expect(firedEvents()).toContain("filterChange");
  });
});


describe("selection", () => {
  const CLICK_WINDOW_MS = 300;

  // the click state of the selection control is module wide: every test starts its fake clock well after the last click
  // of any earlier test, whatever the real time between them
  let fakeNow = 0;
  beforeEach(() => {
    jest.useFakeTimers();
    fakeNow = Math.max(fakeNow, Date.now()) + 10 * CLICK_WINDOW_MS;
    jest.setSystemTime(fakeNow);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  test("a click selects the row after the double click window and fires rowClick and rowSelectChange", async () => {
    const user = setupUser({ fakeTimers: true });
    const t = await mountTable({ onEvent: recordedEvents("rowClick", "rowSelectChange", "doubleClick") });
    expect(t.values().selectedIndex).toBe(0);
    await user.click(within(rowOf(t.view.container, "2")).getByText("Carol"));
    expect(firedEvents()).toEqual([]);
    act(() => {
      jest.advanceTimersByTime(CLICK_WINDOW_MS);
    });
    await t.settle();
    expect(t.table().children.selection.children.selectedRowKey.getView()).toBe("2");
    expect(firedEvents()).toEqual(["rowClick", "rowSelectChange"]);
    expect(rowOf(t.view.container, "2").className).toContain("ant-table-row-selected");
    expect(rowOf(t.view.container, "0").className).not.toContain("ant-table-row-selected");
  });

  test("two quick clicks select at once and fire doubleClick", async () => {
    const user = setupUser({ fakeTimers: true });
    const t = await mountTable({ onEvent: recordedEvents("rowClick", "rowSelectChange", "doubleClick") });
    const cell = within(rowOf(t.view.container, "3")).getByText("Dan");
    await user.click(cell);
    await user.click(cell);
    await t.settle();
    expect(t.table().children.selection.children.selectedRowKey.getView()).toBe("3");
    expect(firedEvents()).toEqual(["doubleClick", "rowSelectChange"]);
  });

  test("clicking the selected row again fires rowClick only", async () => {
    const user = setupUser({ fakeTimers: true });
    const t = await mountTable({ onEvent: recordedEvents("rowClick", "rowSelectChange") });
    await user.click(within(rowOf(t.view.container, "0")).getByText("Alice"));
    act(() => {
      jest.advanceTimersByTime(CLICK_WINDOW_MS);
    });
    expect(firedEvents()).toEqual(["rowClick"]);
  });

  test("mode close draws no selected row", async () => {
    const t = await mountTable({ selection: { mode: "close" } });
    expect(t.view.container.querySelector(".ant-table-row-selected")).toBeNull();
  });

  // COV-DEF-093: a click in selection mode "close" still stores the row as selected (plans/coverage-defects.md)
  describe("a click on a row in selection mode close", () => {
    let t: Rendered;
    beforeEach(async () => {
      t = await mountTable({ selection: { mode: "close" } });
    });

    test("the first row is the stored selection before the click (precondition)", () => {
      expect(t.table().children.selection.children.selectedRowKey.getView()).toBe("0");
    });

    test("the same click on another row is delivered as a rowClick (precondition)", async () => {
      const user = setupUser({ fakeTimers: true });
      const clicked = await mountTable({ selection: { mode: "close" }, onEvent: recordedEvents("rowClick") });
      await user.click(within(rowOf(clicked.view.container, "1")).getByText("Bob"));
      act(() => {
        jest.advanceTimersByTime(CLICK_WINDOW_MS);
      });
      expect(firedEvents()).toEqual(["rowClick"]);
    });

    it.failing("COV-DEF-093 does not change the selected row", async () => {
      const user = setupUser({ fakeTimers: true });
      await user.click(within(rowOf(t.view.container, "1")).getByText("Bob"));
      act(() => {
        jest.advanceTimersByTime(CLICK_WINDOW_MS);
      });
      expect(t.table().children.selection.children.selectedRowKey.getView()).toBe("0");
    });
  });

  test("multiple mode selects rows by check box and fires rowSelectChange", async () => {
    const user = setupUser({ fakeTimers: true });
    const t = await mountTable({ selection: { mode: "multiple" }, onEvent: recordedEvents("rowSelectChange", "rowClick") });
    const boxes = () => Array.from(t.view.container.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]"));
    // the view follows the model after the hook's debounce: wait for it, as a user's second click comes later
    await user.click(boxes()[1]);
    await t.settle();
    await user.click(boxes()[3]);
    await t.settle();
    expect(t.values().selectedRows.map((r: any) => r.name)).toEqual(["Bob", "Dan"]);
    expect(firedEvents().filter((e) => e === "rowSelectChange")).toHaveLength(2);
    expect(t.table().children.selection.children.selectedRowKey.getView()).toBe("3");
    // the header check box selects every row
    await user.click(t.view.container.querySelector<HTMLInputElement>("thead input[type=checkbox]") as HTMLElement);
    await t.settle();
    expect(t.values().selectedRows).toHaveLength(5);
  });
});


describe("expandable rows", () => {
  const EXPANDABLE = { expansion: { expandable: true } };
  const expandIcon = (container: HTMLElement, key: string) => rowOf(container, key).querySelector<HTMLElement>(".ant-table-row-expand-icon")!;

  test("the expand icon opens and closes a row, stores it and fires rowExpand and rowShrink", async () => {
    const user = setupUser();
    const t = await mountTable({ ...EXPANDABLE, onEvent: recordedEvents("rowExpand", "rowShrink") });
    await user.click(expandIcon(t.view.container, "1"));
    await t.settle();
    expect(t.values().currentExpandedRows).toEqual(["1"]);
    expect(t.view.container.querySelector("tr.ant-table-expanded-row")).not.toBeNull();
    await user.click(expandIcon(t.view.container, "2"));
    await t.settle();
    expect(t.values().currentExpandedRows).toEqual(["1", "2"]);
    await user.click(expandIcon(t.view.container, "1"));
    await t.settle();
    expect(t.values().currentExpandedRows).toEqual(["2"]);
    expect(firedEvents()).toEqual(["rowExpand", "rowExpand", "rowShrink"]);
  });

  test("single row expand keeps only the last opened row", async () => {
    const user = setupUser();
    const t = await mountTable({ expansion: { expandable: true, singleRowExpand: true } });
    await user.click(expandIcon(t.view.container, "1"));
    await t.settle();
    await user.click(expandIcon(t.view.container, "3"));
    await t.settle();
    expect(t.values().currentExpandedRows).toEqual(["3"]);
  });

  test("rows set from outside (setExpandedRows) are shown expanded", async () => {
    const t = await mountTable(EXPANDABLE);
    t.dispatch(changeChildAction("currentExpandedRows", ["0", "4"], false));
    await t.settle();
    expect(t.view.container.querySelectorAll("tr.ant-table-expanded-row").length).toBe(2);
  });

  test("without expansion there is no expand icon", async () => {
    const t = await mountTable();
    expect(t.view.container.querySelector(".ant-table-row-expand-icon")).toBeNull();
  });
});


describe("toolbar actions of the mounted table", () => {
  test("download saves the displayed rows as csv under the comp name when no download handler is bound", async () => {
    const user = setupUser();
    const t = await mountTable({ toolbar: { showDownload: true } });
    await user.click(t.view.container.querySelector("svg.download") as unknown as HTMLElement);
    expect(saveDataAsFile).toHaveBeenCalledTimes(1);
    const arg = (saveDataAsFile as jest.Mock).mock.calls[0][0];
    expect(arg.fileType).toBe("csv");
    expect(arg.data).toHaveLength(5);
    expect(arg.filename).toMatch(/-data$/);
  });

  test("a bound download event replaces the csv download", async () => {
    const user = setupUser();
    const t = await mountTable({ toolbar: { showDownload: true }, onEvent: recordedEvents("download") });
    await user.click(t.view.container.querySelector("svg.download") as unknown as HTMLElement);
    expect(firedEvents()).toEqual(["download"]);
    expect(saveDataAsFile).not.toHaveBeenCalled();
  });

  test("refresh on local data shows the loading state for a moment and fires refresh", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      const t = await mountTable({ toolbar: { showRefresh: true }, onEvent: recordedEvents("refresh") });
      await user.click(t.view.container.querySelector("svg.refresh") as unknown as HTMLElement);
      expect(firedEvents()).toEqual(["refresh"]);
      expect(t.view.container.querySelector(".ant-skeleton")).not.toBeNull();
      act(() => {
        jest.advanceTimersByTime(200);
      });
      expect(t.view.container.querySelector(".ant-skeleton")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test("hideToolbar removes the toolbar", async () => {
    const t = await mountTable({ hideToolbar: true, toolbar: { showRefresh: true } });
    expect(t.view.container.querySelector("svg.refresh")).toBeNull();
    expect(t.view.container.querySelector(".ant-pagination")).toBeNull();
  });

  test("a toolbar fixed above the table is drawn before the scroll area", async () => {
    const t = await mountTable({ toolbar: { position: "above", fixedToolbar: true } });
    const wrapper = t.view.container.firstElementChild as HTMLElement;
    expect(wrapper.firstElementChild?.querySelector(".ant-pagination")).not.toBeNull();
    const below = await mountTable({ toolbar: { position: "below", fixedToolbar: true } });
    expect((below.view.container.firstElementChild as HTMLElement).lastElementChild?.querySelector(".ant-pagination")).not.toBeNull();
  });
});


describe("tree data", () => {
  const TREE = [
    { id: 1, name: "root", children: [{ id: 11, name: "child a" }, { id: 12, name: "child b" }] },
    { id: 2, name: "leaf" },
  ];

  test("rows with children can be expanded in place, and the children are rows of the table", async () => {
    const user = setupUser();
    const t = await mountTable({ data: JSON.stringify(TREE), columns: [col("id"), col("name")] });
    expect(bodyRows(t.view.container).map((r) => r[1])).toEqual(["root", "leaf"]);
    await user.click(t.view.container.querySelector(".ant-table-row-expand-icon") as HTMLElement);
    await t.settle();
    expect(bodyRows(t.view.container).map((r) => r[1])).toEqual(["root", "child a", "child b", "leaf"]);
    expect(rowOf(t.view.container, "0-1")).not.toBeNull();
  });

  test("data without children has no tree icon", async () => {
    const t = await mountTable({ data: JSON.stringify([{ id: 1, name: "a" }]), columns: [col("id"), col("name")] });
    expect(t.view.container.querySelector(".ant-table-row-expand-icon")).toBeNull();
  });
});


describe("toolbar placement", () => {
  const toolbarIndex = (container: HTMLElement) => {
    const wrapper = container.firstElementChild as HTMLElement;
    return Array.from(wrapper.children).findIndex((child) => child.querySelector(".ant-pagination") && !child.querySelector("table"));
  };

  test("outside the scroll area only when fixed, or when the horizontal scrollbar is shown on an auto height table", async () => {
    const inside = await mountTable({ toolbar: { position: "below" } });
    expect(toolbarIndex(inside.view.container)).toBe(-1);
    inside.view.unmount();
    const fixed = await mountTable({ toolbar: { position: "below", fixedToolbar: true } });
    expect(toolbarIndex(fixed.view.container)).toBe(1);
    fixed.view.unmount();
    const withScrollbar = await mountTable({ toolbar: { position: "above" }, showHorizontalScrollbar: true, autoHeight: "auto" });
    expect(toolbarIndex(withScrollbar.view.container)).toBe(0);
    withScrollbar.view.unmount();
    const fixedHeight = await mountTable({ toolbar: { position: "above" }, showHorizontalScrollbar: true, autoHeight: "fixed" });
    expect(toolbarIndex(fixedHeight.view.container)).toBe(-1);
  });

  test("the toolbar is above the table in the scroll area when it is placed above", async () => {
    const t = await mountTable({ toolbar: { position: "above" } });
    const toolbar = t.view.container.querySelector(".ant-pagination") as HTMLElement;
    expect(t.view.container.querySelector("table")!.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });
});


describe("a fixed height table with many rows", () => {
  test("draws a virtual table when the container is tall enough", async () => {
    const rows = Array.from({ length: 80 }, (_, i) => ({ id: i, name: `n${i}` }));
    stubMatchMedia(false);
    const sizes = stubElementSizes();
    restoreProperty(Element.prototype, "clientHeight", Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight"));
    Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 900 });
    expect(sizes).toBeDefined();
    const t = await mountTable({ data: JSON.stringify(rows), autoHeight: "fixed", pagination: { pageSize: "80" } });
    await waitFor(() => expect(t.view.container.querySelector(".ant-table-tbody-virtual")).not.toBeNull());
  });
});

