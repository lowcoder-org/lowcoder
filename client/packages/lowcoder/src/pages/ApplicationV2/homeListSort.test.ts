import { displayOrder, folderElementsSortParams, homeListSortFromSorter, sortOrderOf } from "./homeListSort";
import { HOME_LIST_SORT_COLUMNS } from "../../util/localStorageUtil";

/** The sort of the app list: between antd's table, the stored value and the server's request (#887). */
const log = (step: string, value: unknown) => console.log(`[homeListSort] ${step}`, value);

describe("homeListSortFromSorter", () => {
  test.each(["ascend", "descend"] as const)("reports a %s sort", (order) => {
    const sort = homeListSortFromSorter({ columnKey: "name", order });
    log(order, sort);
    expect(sort).toEqual({ column: "name", order });
  });

  test("answers null for a cleared sort", () => {
    expect(homeListSortFromSorter({ columnKey: "name", order: undefined })).toBeNull();
    expect(homeListSortFromSorter({ columnKey: "name", order: null })).toBeNull();
  });

  test("answers null for a column that is not sorted", () => {
    expect(homeListSortFromSorter({ columnKey: "operation", order: "ascend" })).toBeNull();
    expect(homeListSortFromSorter({ order: "ascend" })).toBeNull();
  });

  test("takes the first of several sorters", () => {
    const sort = homeListSortFromSorter([
      { columnKey: "creator", order: "descend" },
      { columnKey: "name", order: "ascend" },
    ]);
    log("array", sort);
    expect(sort).toEqual({ column: "creator", order: "descend" });
    expect(homeListSortFromSorter([])).toBeNull();
  });
});

describe("sortOrderOf", () => {
  test("gives the order to the sorted column, and null to every other", () => {
    expect(sortOrderOf({ column: "name", order: "descend" }, "name")).toBe("descend");
    expect(sortOrderOf({ column: "name", order: "descend" }, "type")).toBeNull();
    expect(sortOrderOf(null, "name")).toBeNull();
  });
});

describe("folderElementsSortParams", () => {
  test("adds no parameter without a sort", () => {
    const params = folderElementsSortParams(null);
    log("no sort", params);
    expect(Object.keys(params)).toEqual([]);
  });

  test.each([
    ["ascend", "asc"],
    ["descend", "desc"],
  ] as const)("names a %s sort as the server does", (order, sortOrder) => {
    const params = folderElementsSortParams({ column: "name", order });
    log(order, params);
    expect(params).toEqual({ sortBy: "name", sortOrder });
  });

  // the same list as `AppListSortTest` of the server asserts for `AppListSort.Column`
  test("sorts by the columns the server knows", () => {
    expect(HOME_LIST_SORT_COLUMNS).toEqual(["name", "type", "creator", "description", "lastModifyTime"]);
  });
});

describe("displayOrder", () => {
  const elements = [{ id: "a1" }, { id: "f1", folder: true }, { id: "a2", folder: false }, { id: "f2", folder: true }];
  const ids = (list: { id: string }[]) => list.map((element) => element.id);

  test("without a sort puts folders first, each group in its order", () => {
    const shown = ids(displayOrder(elements, null));
    log("unsorted", shown);
    expect(shown).toEqual(["f1", "f2", "a1", "a2"]);
    expect(ids(elements)).toEqual(["a1", "f1", "a2", "f2"]);
  });

  test("with a sort keeps the server's order", () => {
    const shown = ids(displayOrder(elements, { column: "name", order: "ascend" }));
    log("sorted", shown);
    expect(shown).toEqual(["a1", "f1", "a2", "f2"]);
  });
});
