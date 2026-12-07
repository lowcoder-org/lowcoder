import type { SorterResult } from "antd/es/table/interface";
import type { fetchFolderRequestType, ServerSortOrder } from "../../util/pagination/type";
import {
  HOME_LIST_SORT_COLUMNS,
  HomeListSort,
  HomeListSortColumn,
  HomeListSortOrder,
} from "../../util/localStorageUtil";

/** The id of the row of a folder's table that leads to the parent folder. */
export const PARENT_FOLDER_ROW_ID = "__parent_folder__";

/** antd's sort orders as the `sortOrder` parameter of `/folders/elements` names them. */
export const SERVER_SORT_ORDER: Record<HomeListSortOrder, ServerSortOrder> = { ascend: "asc", descend: "desc" };

/**
 * The sort parameters of a `/folders/elements` request, none without a sort. The column names are the server's
 * (`AppListSort.Column`).
 */
export function folderElementsSortParams(sort: HomeListSort | null): Pick<fetchFolderRequestType, "sortBy" | "sortOrder"> {
  return sort ? { sortBy: sort.column, sortOrder: SERVER_SORT_ORDER[sort.order] } : {};
}

/** The sort that antd's `onChange` reports; `null` for a cleared sort. The table never sorts by several columns. */
export function homeListSortFromSorter<T>(sorter: SorterResult<T> | SorterResult<T>[]): HomeListSort | null {
  const { columnKey, order } = Array.isArray(sorter) ? sorter[0] ?? {} : sorter;
  const column = HOME_LIST_SORT_COLUMNS.find((candidate) => candidate === columnKey);
  return column && order ? { column, order } : null;
}

/** The order a column shows under the given sort. `null`, not `undefined`: antd then takes the column as controlled. */
export function sortOrderOf(sort: HomeListSort | null, column: HomeListSortColumn): HomeListSortOrder | null {
  return sort?.column === column ? sort.order : null;
}

/** The order the elements are shown in: with a sort, as the server sent them; without one, folders first. */
export function displayOrder<T extends { folder?: boolean }>(elements: T[], sort: HomeListSort | null): T[] {
  if (sort) {
    return elements;
  }
  return [...elements].sort((a, b) => Number(Boolean(b.folder)) - Number(Boolean(a.folder)));
}
