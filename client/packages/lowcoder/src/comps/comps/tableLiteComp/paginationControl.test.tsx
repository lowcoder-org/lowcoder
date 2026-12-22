import { changeChildAction } from "lowcoder-core";
import { mountComp } from "test/compHarness.test.helpers";
import { getPageSize, PaginationControl } from "./paginationControl";

const DEFAULT_PAGE_SIZE = 5;

describe("getPageSize", () => {
  test("without the size changer it is the page size setting", () => {
    expect(getPageSize(false, 20, [5, 10], 50)).toBe(20);
  });

  test("without the size changer a zero or missing page size falls back to the default of 5", () => {
    expect(getPageSize(false, 0, [5, 10], 50)).toBe(DEFAULT_PAGE_SIZE);
    expect(getPageSize(false, undefined as any, [], 0)).toBe(DEFAULT_PAGE_SIZE);
  });

  test("with the size changer it is the size the user picked", () => {
    expect(getPageSize(true, 20, [5, 10], 50)).toBe(50);
  });

  test("with the size changer and nothing picked it is the first option, then the default", () => {
    expect(getPageSize(true, 20, [10, 25], 0)).toBe(10);
    expect(getPageSize(true, 20, [], 0)).toBe(DEFAULT_PAGE_SIZE);
  });
});

describe("PaginationControl", () => {
  async function mountPagination(value: Record<string, unknown> = {}) {
    const mounted = await mountComp(PaginationControl as any, value as any);
    const comp = () => mounted.comp() as any;
    return { ...mounted, comp, view: () => comp().getView() };
  }

  test("exposes the settings, the current page and the effective page size", async () => {
    const p = await mountPagination({ pageSize: "7", pageNo: 3, showQuickJumper: true, hideOnSinglePage: true, total: "40" });
    expect(p.view()).toMatchObject({
      showQuickJumper: true,
      showSizeChanger: false,
      hideOnSinglePage: true,
      total: 40,
      pageSize: 7,
      current: 3,
      pageSizeOptions: [5, 10, 20, 50],
    });
  });

  test("the offset is the number of rows before the current page", async () => {
    const p = await mountPagination({ pageSize: "10", pageNo: 4 });
    expect(p.comp().getOffset()).toBe(30);
  });

  test("the default is page 1 with 5 rows", async () => {
    const p = await mountPagination();
    expect(p.view().current).toBe(1);
    expect(p.view().pageSize).toBe(DEFAULT_PAGE_SIZE);
    expect(p.comp().getOffset()).toBe(0);
  });

  test("a new page is stored, the same page dispatches nothing", async () => {
    const p = await mountPagination({ pageNo: 2 });
    const before = p.changes().length;
    p.view().onChange(2, 5);
    expect(p.changes().length).toBe(before);
    p.view().onChange(4, 5);
    expect(p.comp().children.pageNo.getView()).toBe(4);
  });

  test("a new page size is stored only while the size changer is on", async () => {
    const off = await mountPagination({ changeablePageSize: 5 });
    off.view().onChange(1, 20);
    expect(off.comp().children.changeablePageSize.getView()).toBe(5);
    const on = await mountPagination({ showSizeChanger: true, changeablePageSize: 5 });
    on.view().onChange(1, 20);
    expect(on.comp().children.changeablePageSize.getView()).toBe(20);
    expect(on.view().pageSize).toBe(20);
  });

  test("an old string value of the changeable page size is migrated to a number", async () => {
    const p = await mountPagination({ showSizeChanger: true, changeablePageSize: "20" });
    expect(p.comp().children.changeablePageSize.getView()).toBe(20);
  });

  test("the page can be set from outside", async () => {
    const p = await mountPagination();
    p.dispatch(changeChildAction("pageNo", 6, false));
    expect(p.view().current).toBe(6);
  });
});
