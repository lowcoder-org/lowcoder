import { evalAndReduce } from "comps/utils";
import { changeChildAction } from "lowcoder-core";
import { getPageSize, PaginationControl } from "./paginationControl";

describe("getPageSize", () => {
  test.each([
    // [showSizeChanger, pageSize, pageSizeOptions, changeablePageSize, expected]
    [true, 7, [10, 20], 20, 20],
    [true, 7, [10, 20], 0, 10],
    [true, 7, [], 0, 5],
    [false, 7, [10, 20], 20, 7],
    [false, 0, [10, 20], 20, 5],
  ])("showSizeChanger=%p pageSize=%p options=%p changeable=%p -> %p", (showSizeChanger, pageSize, options, changeable, expected) => {
    expect(getPageSize(showSizeChanger, pageSize, options, changeable)).toBe(expected);
  });
});

describe("PaginationControl", () => {
  const build = (value: Record<string, unknown> = {}) => {
    const dispatch = jest.fn();
    const comp: any = evalAndReduce(new PaginationControl({ dispatch, value } as any));
    return { dispatch, comp };
  };

  test("the view exposes the current page and the page size in use", () => {
    const { comp } = build({ pageSize: "20", pageNo: 3, total: "100", showQuickJumper: true, hideOnSinglePage: true });
    expect(comp.getView()).toMatchObject({ pageSize: 20, current: 3, total: 100, showQuickJumper: true, hideOnSinglePage: true });
    expect(comp.getView().pageSizeOptions).toEqual([5, 10, 20, 50]);
  });

  test("getOffset is the number of rows before the current page", () => {
    expect(build({ pageSize: "20", pageNo: 3 }).comp.getOffset()).toBe(40);
    expect(build({ pageNo: 1 }).comp.getOffset()).toBe(0);
  });

  test("changing the page dispatches the page number, and only when it differs", () => {
    const { comp, dispatch } = build({ pageNo: 2 });
    comp.getView().onChange(3, 5);
    expect(dispatch).toHaveBeenCalledWith(changeChildAction("pageNo", 3, false));
    dispatch.mockClear();
    comp.getView().onChange(2, 5);
    expect(dispatch).not.toHaveBeenCalled();
  });

  test("a changed page size is dispatched only while the size changer is shown", () => {
    const withChanger = build({ showSizeChanger: true, changeablePageSize: 10, pageNo: 1 });
    withChanger.comp.getView().onChange(1, 20);
    expect(withChanger.dispatch).toHaveBeenCalledWith(changeChildAction("changeablePageSize", 20, true));
    withChanger.dispatch.mockClear();
    withChanger.comp.getView().onChange(1, 10);
    expect(withChanger.dispatch).not.toHaveBeenCalled();
    const without = build({ showSizeChanger: false, pageNo: 1 });
    without.comp.getView().onChange(1, 50);
    expect(without.dispatch).not.toHaveBeenCalled();
  });

  test("an old changeable page size stored as text is read as a number", () => {
    expect(build({ showSizeChanger: true, changeablePageSize: "20" }).comp.getView().pageSize).toBe(20);
  });
});
