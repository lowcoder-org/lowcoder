import {
  ColumnType,
  FilterValue,
  SorterResult,
  TableCurrentDataSource,
  TablePaginationConfig,
} from "antd/es/table/interface";
import type { SortOrder } from "antd/es/table/interface";
import { __COLUMN_DISPLAY_VALUE_FN } from "comps/comps/tableComp/column/columnTypeCompBuilder";
import { CellColorViewType, RawColumnType, Render } from "comps/comps/tableComp/column/tableColumnComp";
import { TableFilter, tableFilterOperatorMap } from "comps/comps/tableComp/tableToolbarComp";
import { SortValue, TableOnEventView } from "comps/comps/tableComp/tableTypes";
import _ from "lodash";
import { changeChildAction, CompAction, NodeToValue } from "lowcoder-core";
import { EditableIcon } from "lowcoder-design";
import { tryToNumber } from "util/convertUtils";
import { JSONObject, JSONValue } from "util/jsonTypes";
import { StatusType } from "./column/columnTypeComps/columnStatusComp";
import { ColumnListComp, tableDataRowExample } from "./column/tableColumnListComp";
import { TableColumnLinkStyleType, TableColumnStyleType } from "comps/controls/styleControlConstants";
import Tooltip from "antd/es/tooltip";
import InfoCircleOutlined from "@ant-design/icons/InfoCircleOutlined";
import { EMPTY_ROW_KEY } from "./tableConstants";
import dayjs from "dayjs";

export const COLUMN_CHILDREN_KEY = "children";
export const OB_ROW_ORI_INDEX = "__ob_origin_index";
export const OB_ROW_RECORD = "__ob_origin_record";

export const COL_MIN_WIDTH = 55;
export const COL_MAX_WIDTH = 500;

/*

======================== Virtualization constants =========================

*/
export const VIRTUAL_ROW_HEIGHTS = {
  small: 32,
  middle: 48,
  large: 80
} as const;


export const VIRTUAL_THRESHOLD = 50;
export const MIN_VIRTUAL_HEIGHT = 200; // Minimum container height needed for virtualization
export const TOOLBAR_HEIGHT = 48;      // Standard toolbar height
export const HEADER_HEIGHT = 40;       // Standard header height

 /* ========================== End of Virtualization constants ==========================  */


/**
 * Add __originIndex__, mainly for the logic of the default key
 */
export type RecordType = JSONObject & { [OB_ROW_ORI_INDEX]: string };

export function filterData(
  data: Array<RecordType>,
  searchValue: string,
  filter: TableFilter,
  showFilter: boolean
) {
  let resultData = data;
  if (searchValue) {
    resultData = resultData.filter((row) => {
      let searchLower = searchValue?.toLowerCase();
      if (!searchLower) {
        return true;
      } else {
        return Object.values(row).find((v) => v?.toString().toLowerCase().includes(searchLower));
      }
    });
  }
  if (showFilter && filter.filters.length > 0) {
    resultData = resultData.filter((row) => {
      // filter
      for (let f of filter.filters) {
        const columnValue = row[f.columnKey];
        const result = tableFilterOperatorMap[f.operator].filter(f.filterValue, columnValue);
        if (filter.stackType === "or" && result) {
          // one condition is met
          return true;
        } else if (filter.stackType === "and" && !result) {
          // one condition is not met
          return false;
        }
      }
      if (filter.filters.length === 0) {
        return true;
      } else if (filter.stackType === "and") {
        return true;
      } else if (filter.stackType === "or") {
        return false;
      }
      return true;
    });
  }
  return resultData;
}

export function applyHeaderFilters(
  data: Array<RecordType>,
  headerFilters: Record<string, any[]>
) {
  if (!headerFilters || Object.keys(headerFilters).length === 0) {
    return data;
  }

  return data.filter((row) =>
    Object.entries(headerFilters).every(([columnKey, filterValues]) => {
      if (!Array.isArray(filterValues) || filterValues.length === 0) {
        return true;
      }

      const cellValue = row[columnKey];
      return filterValues.some((filterValue) => {
        if (cellValue == null) {
          return filterValue == null;
        }
        return String(cellValue) === String(filterValue);
      });
    })
  );
}

export function sortData(
  data: Array<JSONObject>,
  columns: Record<string, { sortable: boolean }>, // key: dataIndex
  sorter: Array<SortValue>
): Array<RecordType> {
  let resultData: Array<RecordType> = data.map((row, index) => ({
    ...row,
    [OB_ROW_ORI_INDEX]: index + "",
  }));
  if (sorter.length > 0) {
    const [sortColumns, sortMethods] = _(sorter)
      .filter((s) => {
        return !!s.column && columns[s.column]?.sortable;
      })
      .map((s) => [s.column, s.desc ? "desc" : "asc"] as const)
      .unzip()
      .value() as [string[], ("desc" | "asc")[]];
    resultData = _.orderBy(
      resultData,
      sortColumns.map((colName) => {
        return (obj) => {
          const val = obj[colName];
          if (typeof val === "string") {
            return val.toLowerCase();
          } else {
            return val;
          }
        };
      }),
      sortMethods
    );
  }
  return resultData;
}

export function columnHide({
  hide,
  tempHide,
  enableColumnSetting,
}: {
  hide: boolean;
  tempHide: boolean;
  enableColumnSetting: boolean;
}) {
  if (enableColumnSetting) {
    return tempHide || hide;
  } else {
    return hide;
  }
}

export function buildOriginIndex(index: string, childIndex: string) {
  return index + "-" + childIndex;
}

export function tranToTableRecord(dataObj: JSONObject, index: string | number): RecordType {
  const indexString = index + "";
  if (Array.isArray(dataObj[COLUMN_CHILDREN_KEY])) {
    return {
      ...dataObj,
      [OB_ROW_ORI_INDEX]: indexString,
      children: dataObj[COLUMN_CHILDREN_KEY].map((child: any, i: number) =>
        tranToTableRecord(child, buildOriginIndex(indexString, i + ""))
      ),
    };
  }
  return {
    ...dataObj,
    [OB_ROW_ORI_INDEX]: indexString,
  };
}

export function getOriDisplayData(
  data: Array<RecordType>,
  pageSize: number,
  columns: Array<{ dataIndex: string; render: NodeToValue<ReturnType<Render["node"]>> }>
) {
  return data.map((row, idx) => {
    const displayData: RecordType = { [OB_ROW_ORI_INDEX]: row[OB_ROW_ORI_INDEX] };
    columns.forEach((col) => {
      // if (!row.hasOwnProperty(col.dataIndex)) return;
      const node = col.render.wrap({
        currentCell: row[col.dataIndex],
        currentRow: _.omit(row, OB_ROW_ORI_INDEX),
        currentIndex: idx % pageSize,
        currentOriginalIndex: row[OB_ROW_ORI_INDEX],
      }) as any;
      if (Array.isArray(row[COLUMN_CHILDREN_KEY])) {
        displayData[COLUMN_CHILDREN_KEY] = getOriDisplayData(
          row[COLUMN_CHILDREN_KEY] as Array<RecordType>,
          pageSize,
          columns
        );
      }
      const colValue = node.comp[__COLUMN_DISPLAY_VALUE_FN](node.comp);
      if (colValue !== null) {
        displayData[col.dataIndex] = colValue;
      }
    });
    return displayData;
  });
}

export function transformDispalyData(
  oriDisplayData: JSONObject[],
  dataIndexTitleDict: _.Dictionary<string>
): JSONObject[] {
  return oriDisplayData.map((row) => {
    const transData = _(row)
      .omit(OB_ROW_ORI_INDEX)
      .pickBy((value, key) => key in dataIndexTitleDict) // Only include columns in the dictionary
      .mapKeys((value, key) => dataIndexTitleDict[key])
      .value();
    if (Array.isArray(row[COLUMN_CHILDREN_KEY])) {
      return {
        ...transData,
        [COLUMN_CHILDREN_KEY]: transformDispalyData(
          row[COLUMN_CHILDREN_KEY] as JSONObject[],
          dataIndexTitleDict
        ),
      };
    }
    return transData;
  });
}

export type ColumnsAggrData = Record<string, Record<string, JSONValue> & { compType: string }>;

export function getColumnsAggr(
  oriDisplayData: JSONObject[],
  dataIndexWithParamsDict: NodeToValue<
    ReturnType<InstanceType<typeof ColumnListComp>["withParamsNode"]>
  >,
  columnChangeSets?: Record<string, Record<string, any>>
): ColumnsAggrData {
  return _.mapValues(dataIndexWithParamsDict, (withParams, dataIndex) => {
    const compType = (withParams.wrap() as any).compType;
    const res: Record<string, JSONValue> & { compType: string } = { compType };
    
    if (compType === "tag") {
      const originalTags = _(oriDisplayData)
        .map((row) => row[dataIndex]!)
        .filter((tag) => !!tag)
        .value();
      
      const pendingChanges = columnChangeSets?.[dataIndex] || {};
      const pendingTags = _(pendingChanges)
        .values()
        .filter((value) => !!value)
        .value();
      
      const extractTags = (value: any): string[] => {
        if (!value) return [];
        if (_.isArray(value)) return value.map(String);
        if (typeof value === "string") {
          // Handle comma-separated tags
          if (value.includes(",")) {
            return value.split(",").map(tag => tag.trim()).filter(tag => tag);
          }
          return [value];
        }
        return [String(value)];
      };
      
      const allTags = [
        ...originalTags.flatMap(extractTags),
        ...pendingTags.flatMap(extractTags)
      ];
      
      res.uniqueTags = _(allTags)
        .uniq()
        .value();
        
    } else if (compType === "badgeStatus") {
      res.uniqueStatus = _(oriDisplayData)
        .map((row) => {
          const value = row[dataIndex] as any;
          if (value.split(" ")[1]) {
            return {
              status: value.slice(0, value.indexOf(" ")),
              text: value.slice(value.indexOf(" ") + 1),
            };
          } else {
            return {
              status: value,
              text: "",
            };
          }
        })
        .uniqBy("text")
        .value();
    }

    res.uniqueValues = _(oriDisplayData)
      .map((row) => row[dataIndex])
      .filter((value): value is JSONValue => value !== undefined && value !== null && value !== "")
      .uniqWith(_.isEqual)
      .slice(0, 100)
      .value();

    return res;
  });
}

function renderTitle(props: { title: string; tooltip: string; editable: boolean }) {
  const { title, tooltip, editable } = props;
  return (
    <div>
      <Tooltip title={tooltip}>
        <span style={{borderBottom: tooltip ? '1px dotted' : ''}}>
          {title}
        </span>
      </Tooltip>
      {editable && <EditableIcon style={{ verticalAlign: "baseline", marginLeft: "4px" }} />}
    </div>
  );
}

function getInitialColumns(
  columnsAggrData: ColumnsAggrData,
  customColumns: string[],
) {
  let initialColumns = [];
  Object.keys(columnsAggrData).forEach(column => {
    if(customColumns.includes(column)) return;
    initialColumns.push({
      label: column,
      value: `{{currentRow.${column}}}`
    });
  });
  initialColumns.push({
    label: 'Select with handlebars',
    value: '{{currentCell}}',
  })
  return initialColumns;
}

export type CustomColumnType<RecordType> = ColumnType<RecordType> & {
  onWidthResize?: (width: number) => void;
  titleText: string;
  style: TableColumnStyleType;
  linkStyle: TableColumnLinkStyleType;
  cellColorFn: CellColorViewType;
  columnClassName?: string;
  columnDataTestId?: string;
};

function buildHeaderFilterProps(
  dataIndex: string,
  filterable: boolean,
  uniqueValues: any[],
  headerFilters: Record<string, any[]> = {}
) {
  if (!filterable || uniqueValues.length === 0) {
    return {};
  }

  return {
    filters: uniqueValues.map((value) => ({
      text: String(value),
      value,
    })),
    filteredValue: headerFilters[dataIndex] ?? null,
    filterSearch: true,
    filterMultiple: true,
  } as const;
}

/**
 * convert column in raw format into antd format
 */
export function columnsToAntdFormat(
  columns: Array<RawColumnType>,
  sort: SortValue[],
  enableColumnSetting: boolean,
  size: string,
  dynamicColumn: boolean,
  dynamicColumnConfig: Array<string>,
  columnsAggrData: ColumnsAggrData,
  editMode: string,
  onTableEvent: (eventName: any) => void,
  headerFilters: Record<string, any[]> = {},
): Array<CustomColumnType<RecordType>> {
  const customColumns = columns.filter(col => col.isCustom).map(col => col.dataIndex);
  const initialColumns = getInitialColumns(columnsAggrData, customColumns);
  const sortMap: Map<string | undefined, SortOrder> = new Map(
    sort.map((s) => [s.column, s.desc ? "descend" : "ascend"])
  );
  const sortedColumns = _.sortBy(columns, (c) => {
    if (c.fixed === "left") {
      return -1;
    } else if (c.fixed === "right") {
      return Number.MAX_SAFE_INTEGER;
    } else if (dynamicColumnConfig.length > 0) {
      // sort by dynamic config array
      const index = dynamicColumnConfig.indexOf(c.isCustom ? c.title : c.dataIndex);
      if (index >= 0) {
        return index;
      }
    }
    return 0;
  });
  return sortedColumns.flatMap((column, mIndex) => {
    if (
      columnHide({
        hide: column.hide,
        tempHide: column.tempHide,
        enableColumnSetting: enableColumnSetting,
      })
    ) {
      return [];
    }
    if (
      dynamicColumn &&
      dynamicColumnConfig.length > 0 &&
      !dynamicColumnConfig.includes(column.isCustom ? column.title : column.dataIndex)
    ) {
      return [];
    }
    const tags = ((columnsAggrData[column.dataIndex] ?? {}).uniqueTags ?? []) as string[];
    const status = ((columnsAggrData[column.dataIndex] ?? {}).uniqueStatus ?? []) as {
      text: string;
      status: StatusType;
    }[];
    const uniqueValues = ((columnsAggrData[column.dataIndex] ?? {}).uniqueValues ?? []) as any[];
    const columnKey = column.dataIndex || `custom-${mIndex}`;
    const title = renderTitle({ title: column.title, tooltip: column.titleTooltip, editable: column.editable });
    const filterProps = buildHeaderFilterProps(
      column.dataIndex,
      column.filterable,
      uniqueValues,
      headerFilters
    );

    return {
      key: columnKey,
      title: column.showTitle ? title : '',
      titleText: column.title,
      dataIndex: column.dataIndex,
      align: column.align,
      width: column.autoWidth === "auto" ? 0 : column.width,
      fixed: column.fixed === "close" ? false : column.fixed,
      columnClassName: column.className,
      columnDataTestId: column.dataTestId,
      style: {
        background: column.background,
        margin: column.margin,
        text: column.text,
        border: column.border,
        radius: column.radius,
        textSize: column.textSize,
        textWeight: column.textWeight,
        fontStyle:column.fontStyle,
        fontFamily: column.fontFamily,
        borderWidth: column.borderWidth,
      },
      linkStyle: {
        text: column.linkColor,
        hoverText: column.linkHoverColor,
        activeText: column.linkActiveColor,
      },
      cellColorFn: column.cellColor,
      onWidthResize: column.onWidthResize,
      render: (value: any, record: RecordType, index: number) => {
        const row = _.omit(record, OB_ROW_ORI_INDEX);
        return column
          .render(
            {
              currentCell: value,
              currentRow: row,
              currentIndex: index,
              currentOriginalIndex: tryToNumber(record[OB_ROW_ORI_INDEX]),
              initialColumns,
            },
            String(record[OB_ROW_ORI_INDEX])
          )
          .getView()
          .view({
            editable: record[OB_ROW_ORI_INDEX].startsWith(EMPTY_ROW_KEY) || column.editable,
            tableSize: size,
            candidateTags: tags,
            candidateStatus: status,
            textOverflow: column.textOverflow,
            cellTooltip: column.cellTooltip({
              currentCell: value,
              currentRow: row,
              currentIndex: index,
            }),
            editMode,
            onTableEvent,
            cellIndex: `${column.dataIndex}-${record?.[OB_ROW_ORI_INDEX] ?? index}`,
          });
      },
      ...(column.sortable
        ? {
            sorter: {
              multiple: (sortedColumns.length - mIndex) + 1,
              compare: column.columnType === 'date' || column.columnType === 'dateTime'
                ? (a,b) => {
                  return dayjs(a[column.dataIndex] as string).unix() - dayjs(b[column.dataIndex] as string).unix();
                }
              : undefined
            },
            sortOrder: sortMap.get(column.dataIndex),
            showSorterTooltip: false,
          }
        : {}),
      ...filterProps,
    };
  });
}

function getSortValue(sortResult: SorterResult<RecordType>) {
  return sortResult.column?.dataIndex
    ? {
        column: sortResult.column.dataIndex.toString(),
        desc: sortResult.order === "descend",
      }
    : null;
}

export function onTableChange(
  pagination: TablePaginationConfig,
  filters: Record<string, FilterValue | null>,
  sorter: SorterResult<RecordType> | SorterResult<RecordType>[],
  extra: TableCurrentDataSource<RecordType>,
  dispatch: (action: CompAction<JSONValue>) => void,
  onEvent: TableOnEventView
) {
  if (extra.action === "sort") {
    let sortValues: SortValue[] = [];
    if (Array.isArray(sorter)) {
      // multi-column sort
      sorter.forEach((s) => {
        const v = getSortValue(s);
        v && sortValues.push(v);
      });
    } else {
      const v = getSortValue(sorter);
      v && sortValues.push(v);
    }
    dispatch(changeChildAction("sort", sortValues, true));
    onEvent("sortChange");
  }

  if (extra.action === "filter") {
    const headerFilters = _(filters)
      .pickBy((filterValues) => Array.isArray(filterValues) && filterValues.length > 0)
      .mapValues((filterValues) => filterValues as any[])
      .value();

    dispatch(changeChildAction("headerFilters", headerFilters, true));
    onEvent("filterChange");
  }
}

export function calcColumnWidth(columnKey: string, data: Array<JSONObject>) {
  const getWidth = (str: string) => {
    const byteLength = new Blob([str]).size;
    return str.length === byteLength ? str.length * 10 : str.length * 20;
  };
  const cellWidth =
    _.max(
      data.map((d) => {
        const cellValue = d[columnKey];
        if (!cellValue) {
          return COL_MIN_WIDTH;
        }
        return getWidth(cellValue.toString());
      })
    ) || 0;
  const titleWidth = getWidth(columnKey);
  return Math.max(Math.min(COL_MAX_WIDTH, Math.max(titleWidth, cellWidth) + 10), COL_MIN_WIDTH);
}

export function genSelectionParams(
  filterData: RecordType[],
  selection: string
): Record<string, unknown> | undefined {
  const idx = filterData?.findIndex((row) => row[OB_ROW_ORI_INDEX] === selection);
  if (!Boolean(filterData) || idx < 0) {
    return undefined;
  }
  const currentRow = filterData[idx];
  return {
    currentRow: _.omit(currentRow, OB_ROW_ORI_INDEX),
    currentIndex: idx,
    currentOriginalIndex: tryToNumber(currentRow[OB_ROW_ORI_INDEX]),
  };
}

export function supportChildrenTree(data: Array<JSONObject>) {
  const rowSample = tableDataRowExample(data) as any;
  return rowSample && Array.isArray(rowSample[COLUMN_CHILDREN_KEY]);
}
