import { act, waitFor, within } from "@testing-library/react";
import copy from "copy-to-clipboard";
import { setupUser } from "test/user.test.helpers";
import { saveDataAsFile } from "util/fileUtils";
import { headerTitles, mountTable, PEOPLE, rowOf } from "./tableLite.test.helpers";
jest.mock("copy-to-clipboard");
jest.mock("util/fileUtils", () => ({ ...jest.requireActual("util/fileUtils"), saveDataAsFile: jest.fn() }));

/** The `onEvent` DSL value subscribing to the named events: each handler copies the name of its event when it fires. */
const recordedEvents = (...names: string[]) =>
  names.map((name) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } }));
const firedEvents = () => (copy as unknown as jest.Mock).mock.calls.map((args) => args[0] as string);

// five rows of check boxes are checked one click at a time: every click costs jsdom a style recalculation of the whole table
const SLOW_TEST_TIMEOUT_MS = 30000;

describe("selection", () => {
  const CLICK_WINDOW_MS = 300;
  const ONE_HOUR_MS = 3600 * 1000;
  // the click state of the selection control is module wide: every test starts its fake clock an hour after the last one
  let clock = Date.parse("2031-01-01T00:00:00Z");
  beforeEach(() => {
    clock += ONE_HOUR_MS;
    jest.useFakeTimers({ now: clock });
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

  test("clicking a cell stores which column it is in as the selected cell", async () => {
    const user = setupUser({ fakeTimers: true });
    const t = await mountTable();
    await user.click(within(rowOf(t.view.container, "1")).getByText("blue"));
    await t.settle();
    expect(t.values().selectedCell).toEqual({ name: "team", dataIndex: "team" });
  });

  test("mode close draws no selected row", async () => {
    const t = await mountTable({ selection: { mode: "close" } });
    expect(t.view.container.querySelector(".ant-table-row-selected")).toBeNull();
  });

  test("multiple mode selects rows by check box and fires rowSelectChange", async () => {
    const user = setupUser({ fakeTimers: true });
    const t = await mountTable({ selection: { mode: "multiple" }, onEvent: recordedEvents("rowSelectChange", "rowClick") });
    const boxes = () => Array.from(t.view.container.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]"));
    await user.click(boxes()[1]);
    await t.settle();
    await user.click(boxes()[3]);
    await t.settle();
    expect(t.values().selectedRows.map((r: any) => r.name)).toEqual(["Bob", "Dan"]);
    expect(firedEvents().filter((e) => e === "rowSelectChange")).toHaveLength(2);
    expect(t.table().children.selection.children.selectedRowKey.getView()).toBe("3");
    await user.click(t.view.container.querySelector<HTMLInputElement>("thead input[type=checkbox]") as HTMLElement);
    await t.settle();
    expect(t.values().selectedRows).toHaveLength(5);
  }, SLOW_TEST_TIMEOUT_MS);
});

describe("toolbar", () => {
  test("hideToolbar removes the toolbar, with its icons and its pagination", async () => {
    const t = await mountTable({ hideToolbar: true, toolbar: { showRefresh: true } });
    expect(t.view.container.querySelector("svg.refresh")).toBeNull();
    expect(t.view.container.querySelector(".ant-pagination")).toBeNull();
  });

  test("the icons are shown as the toolbar settings say", async () => {
    const none = await mountTable();
    expect(none.view.container.querySelector("svg.refresh, svg.download, svg.column-setting")).toBeNull();
    none.view.unmount();
    const all = await mountTable({ toolbar: { showRefresh: true, showDownload: true, columnSetting: true } });
    expect(all.view.container.querySelector("svg.refresh")).not.toBeNull();
    expect(all.view.container.querySelector("svg.download")).not.toBeNull();
    expect(all.view.container.querySelector("svg.column-setting")).not.toBeNull();
  });

  test("a toolbar fixed above or below the table is drawn outside the scroll area", async () => {
    const above = await mountTable({ toolbar: { position: "above", fixedToolbar: true } });
    const wrapper = above.view.container.firstElementChild as HTMLElement;
    expect(wrapper.firstElementChild?.querySelector(".ant-pagination")).not.toBeNull();
    above.view.unmount();
    const below = await mountTable({ toolbar: { position: "below", fixedToolbar: true } });
    expect((below.view.container.firstElementChild as HTMLElement).lastElementChild?.querySelector(".ant-pagination")).not.toBeNull();
  });

  test("a toolbar that is not fixed sits in the scroll area, above or below the table", async () => {
    const above = await mountTable({ toolbar: { position: "above" } });
    const toolbarAbove = above.view.container.querySelector(".ant-pagination") as HTMLElement;
    expect(above.view.container.querySelector("table")!.compareDocumentPosition(toolbarAbove) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect((above.view.container.firstElementChild as HTMLElement).children).toHaveLength(1);
    above.view.unmount();
    const below = await mountTable({ toolbar: { position: "below" } });
    const toolbarBelow = below.view.container.querySelector(".ant-pagination") as HTMLElement;
    expect(below.view.container.querySelector("table")!.compareDocumentPosition(toolbarBelow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("refresh on local data shows the loading state for a moment and fires refresh", async () => {
    jest.useFakeTimers();
    try {
      const user = setupUser({ fakeTimers: true });
      const t = await mountTable({ toolbar: { showRefresh: true }, onEvent: recordedEvents("refresh") });
      await user.click(t.view.container.querySelector("svg.refresh") as unknown as HTMLElement);
      expect(firedEvents()).toEqual(["refresh"]);
      expect(t.view.container.querySelectorAll("td .ant-skeleton").length).toBeGreaterThan(0);
      act(() => {
        jest.advanceTimersByTime(200);
      });
      expect(t.view.container.querySelector("td .ant-skeleton")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test("download saves the displayed rows as csv under the comp name", async () => {
    const user = setupUser();
    const t = await mountTable({ toolbar: { showDownload: true } });
    await user.click(t.view.container.querySelector("svg.download") as unknown as HTMLElement);
    expect(saveDataAsFile).toHaveBeenCalledTimes(1);
    const arg = (saveDataAsFile as jest.Mock).mock.calls[0][0];
    expect(arg.fileType).toBe("csv");
    expect(arg.data).toHaveLength(5);
    expect(arg.filename).toMatch(/-data$/);
  });

  // COV-DEF-278: one click on download raises the download event twice (plans/coverage-defects.md)
  describe("a click on download", () => {
    let events: string[] = [];
    // the click is the setup: a failure of it fails the hook, never the inverted test
    beforeEach(async () => {
      const user = setupUser();
      const t = await mountTable({ toolbar: { showDownload: true }, onEvent: recordedEvents("download") });
      await user.click(t.view.container.querySelector("svg.download") as unknown as HTMLElement);
      events = firedEvents();
    });

    test("raises the download event (precondition)", () => {
      expect(events).toContain("download");
    });

    it.failing("COV-DEF-278 raises the download event once", () => {
      expect(events).toEqual(["download"]);
    });
  });

  test("the column setting hides and shows columns of the table, and select all acts on all of them", async () => {
    const user = setupUser();
    const t = await mountTable({ toolbar: { columnSetting: true } });
    await user.click(t.view.container.querySelector("svg.column-setting") as unknown as HTMLElement);
    const panel = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(".ant-popover");
      if (!found) throw new Error("no popover");
      return found;
    });
    const boxes = () => Array.from(panel.querySelectorAll<HTMLInputElement>("input[type=checkbox]"));
    expect(boxes()).toHaveLength(4);
    await user.click(boxes()[1]);
    await t.settle();
    expect(headerTitles(t.view.container)).toEqual(["id", "team"]);
    // select all: the column that was unchecked is back
    await user.click(boxes()[3]);
    await t.settle();
    expect(headerTitles(t.view.container)).toEqual(["id", "name", "team"]);
    // select all again, now that all are checked: every column goes
    await user.click(boxes()[3]);
    await t.settle();
    expect(t.view.container.textContent).toContain("No Columns");
  });
});

