import { changeChildAction } from "lowcoder-core";
import { mountComp } from "test/compHarness.test.helpers";
import { OB_ROW_ORI_INDEX } from "./tableUtils";
import { getSelectedRowKeys, SelectionControl } from "./selectionControl";

const ROW_A: any = { [OB_ROW_ORI_INDEX]: "3", name: "a" };
const ROW_B: any = { [OB_ROW_ORI_INDEX]: "4", name: "b" };
const DOUBLE_CLICK_THRESHOLD_MS = 300;

async function mountSelection(value: Record<string, unknown> = {}) {
  const mounted = await mountComp(SelectionControl as any, value as any);
  const comp = () => mounted.comp() as any;
  const onEvent = jest.fn();
  return { ...mounted, comp, onEvent, props: () => comp().getView()(onEvent) };
}

describe("getSelectedRowKeys", () => {
  test("is the single key in single mode, the list in multiple mode and nothing when closed", async () => {
    const single = await mountSelection({ mode: "single", selectedRowKey: "2", selectedRowKeys: ["1", "2"] });
    expect(getSelectedRowKeys(single.comp())).toEqual(["2"]);
    const multiple = await mountSelection({ mode: "multiple", selectedRowKey: "2", selectedRowKeys: ["1", "2"] });
    expect(getSelectedRowKeys(multiple.comp())).toEqual(["1", "2"]);
    const closed = await mountSelection({ mode: "close", selectedRowKey: "2" });
    expect(getSelectedRowKeys(closed.comp())).toEqual([]);
  });
});

describe("table props of the selection", () => {
  test("single mode keys rows by origin index and marks the selected row only", async () => {
    const s = await mountSelection({ mode: "single", selectedRowKey: "3" });
    const props = s.props();
    expect(props.rowKey(ROW_A)).toBe("3");
    expect(props.rowClassName(ROW_A, 0, 0)).toBe("ant-table-row-selected");
    expect(props.rowClassName(ROW_B, 1, 0)).toBe("");
    expect(props).not.toHaveProperty("rowSelection");
  });

  test("closed mode never marks a row", async () => {
    const s = await mountSelection({ mode: "close", selectedRowKey: "3" });
    expect(s.props().rowClassName(ROW_A, 0, 0)).toBe("");
  });

  test("multiple mode gives checkbox selection with the selected keys and no row class", async () => {
    const s = await mountSelection({ mode: "multiple", selectedRowKeys: ["3"] });
    const props = s.props();
    expect(props.rowSelection).toMatchObject({ type: "checkbox", selectedRowKeys: ["3"], preserveSelectedRowKeys: true });
    expect(props).not.toHaveProperty("rowClassName");
    expect(props.rowKey(ROW_B)).toBe("4");
  });

  test("a change of the checkboxes stores the keys and fires rowSelectChange", async () => {
    const s = await mountSelection({ mode: "multiple" });
    s.props().rowSelection.onChange(["3", "4"]);
    expect(s.comp().children.selectedRowKeys.getView()).toEqual(["3", "4"]);
    expect(s.onEvent.mock.calls).toEqual([["rowSelectChange"]]);
  });

  test("ticking a row makes it the selected row and fires rowClick; the same row dispatches nothing", async () => {
    const s = await mountSelection({ mode: "multiple", selectedRowKey: "4" });
    s.props().rowSelection.onSelect(ROW_A);
    expect(s.comp().children.selectedRowKey.getView()).toBe("3");
    s.props().rowSelection.onSelect(ROW_A);
    expect(s.onEvent.mock.calls).toEqual([["rowClick"], ["rowClick"]]);
    expect(s.changes().length).toBe(1);
  });
});

describe("clicking a row", () => {
  // the module keeps the time of the last click: every test starts an hour after the one before, far past the window
  const ONE_HOUR_MS = 3600 * 1000;
  let clock = Date.parse("2030-01-01T00:00:00Z");
  beforeEach(() => {
    clock += ONE_HOUR_MS;
    jest.useFakeTimers({ now: clock });
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test("a single click waits out the double click window, then selects the row and fires rowClick and rowSelectChange", async () => {
    const s = await mountSelection({ mode: "single", selectedRowKey: "4" });
    s.props().onRow(ROW_A, 0).onClick();
    expect(s.onEvent).not.toHaveBeenCalled();
    jest.advanceTimersByTime(DOUBLE_CLICK_THRESHOLD_MS - 1);
    expect(s.onEvent).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(s.comp().children.selectedRowKey.getView()).toBe("3");
    expect(s.onEvent.mock.calls).toEqual([["rowClick"], ["rowSelectChange"]]);
  });

  test("a click on the row that is already selected fires rowClick only", async () => {
    const s = await mountSelection({ mode: "single", selectedRowKey: "3" });
    s.props().onRow(ROW_A, 0).onClick();
    jest.advanceTimersByTime(DOUBLE_CLICK_THRESHOLD_MS);
    expect(s.onEvent.mock.calls).toEqual([["rowClick"]]);
    expect(s.changes()).toHaveLength(0);
  });

  test("two clicks within the window make a double click: no rowClick, the row is selected at once", async () => {
    const s = await mountSelection({ mode: "single", selectedRowKey: "4" });
    const click = s.props().onRow(ROW_A, 0).onClick;
    click();
    jest.advanceTimersByTime(DOUBLE_CLICK_THRESHOLD_MS - 100);
    click();
    expect(s.comp().children.selectedRowKey.getView()).toBe("3");
    expect(s.onEvent.mock.calls).toEqual([["doubleClick"], ["rowSelectChange"]]);
    jest.advanceTimersByTime(10 * DOUBLE_CLICK_THRESHOLD_MS);
    // the pending single click was cancelled
    expect(s.onEvent).toHaveBeenCalledTimes(2);
  });

  test("a double click on the selected row fires doubleClick only", async () => {
    const s = await mountSelection({ mode: "single", selectedRowKey: "3" });
    const click = s.props().onRow(ROW_A, 0).onClick;
    click();
    click();
    expect(s.onEvent.mock.calls).toEqual([["doubleClick"]]);
  });

  test("multiple mode rows react to clicks the same way", async () => {
    const s = await mountSelection({ mode: "multiple", selectedRowKey: "4" });
    s.props().onRow(ROW_A).onClick();
    jest.advanceTimersByTime(DOUBLE_CLICK_THRESHOLD_MS);
    expect(s.comp().children.selectedRowKey.getView()).toBe("3");
    expect(s.onEvent.mock.calls).toEqual([["rowClick"], ["rowSelectChange"]]);
  });

  test("the selection can be set from outside", async () => {
    const s = await mountSelection({ mode: "single" });
    s.dispatch(changeChildAction("selectedRowKey", "4", false));
    expect(s.props().rowClassName(ROW_B, 1, 0)).toBe("ant-table-row-selected");
  });
});
