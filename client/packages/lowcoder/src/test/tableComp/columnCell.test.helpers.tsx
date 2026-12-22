// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { render, RenderResult } from "@testing-library/react";
import { ReactNode, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { ColumnComp } from "comps/comps/tableComp/column/tableColumnComp";
import { TableCellContext } from "comps/comps/tableComp/tableContext";
import type { CellProps } from "components/table/EditableCell";
import { evalAndReduce } from "comps/utils";
import { JSONValue } from "util/jsonTypes";

// Helper of the table-column tests (phase 3): mounts one `ColumnComp` the way the table does and renders its cell.
// The column is the production comp: its dispatch is wired back into the helper, so an edit made in the cell (a
// `changeValue` of the row's type comp) reduces the column and shows in `changeSetOf()`, exactly as in the table.
//
// Limit: no antd table around the cell. `TableCellView` (the real `td`) owns the editing state in the table; here a
// small host provides the same `TableCellContext`.

export type ColumnRender = { compType: string; comp: Record<string, unknown> };
export type CellParams = {
  currentCell: JSONValue | undefined;
  currentRow: Record<string, JSONValue>;
  currentIndex: number;
  currentOriginalIndex: number | string;
};

export const COLUMN_DATA_INDEX = "value";
export const ROW_KEY = "0";

export function cellParamsOf(currentCell: JSONValue | undefined, row?: Record<string, JSONValue>): CellParams {
  return {
    currentCell,
    currentRow: row ?? { [COLUMN_DATA_INDEX]: currentCell as JSONValue },
    currentIndex: 0,
    currentOriginalIndex: 0,
  };
}

/** A column of the given render type (`compType` and its `comp` data) as the table builds it, evaluated. */
export function mountColumn(renderValue: ColumnRender, extra: Record<string, unknown> = {}) {
  let column: ColumnComp = new ColumnComp({
    dispatch: (action: any) => {
      column = evalAndReduce(column.reduce(action));
    },
    value: { title: "Value", dataIndex: COLUMN_DATA_INDEX, render: renderValue, ...extra },
  } as any);
  column = evalAndReduce(column);
  const viewOf = (params: CellParams, key: string = ROW_KEY) => column.getView().render(params, key).getView();
  return {
    column: () => column,
    /** The comp of one row's cell, as the table asks for it. */
    rowComp: (params: CellParams, key: string = ROW_KEY) => column.getView().render(params, key),
    /** The value the table puts in `displayData` for the row. */
    displayValue: (params: CellParams, key: string = ROW_KEY) => viewOf(params, key).value,
    /** The react node of the cell (an `EditableCell` element). */
    cellNode: (params: CellParams, cellProps: CellProps = {}, key: string = ROW_KEY): ReactNode =>
      viewOf(params, key).view(cellProps),
    /** `{ [rowKey]: changeValue }` of the column, the table's change set. */
    changeSet: () => column.getChangeSet()[COLUMN_DATA_INDEX],
  };
}

export type MountedColumn = ReturnType<typeof mountColumn>;

/**
 * Renders a cell of `mounted` inside a router and a `TableCellContext` host. `rerender()` rebuilds the cell node from the
 * current column (after a dispatch). `editing` starts the cell in edit mode.
 */
export function renderCell(
  mounted: MountedColumn,
  params: CellParams,
  options: { cellProps?: CellProps; editing?: boolean; key?: string } = {}
): RenderResult & { rerenderCell: () => void } {
  const nodeOf = () => mounted.cellNode(params, options.cellProps ?? {}, options.key ?? ROW_KEY);
  function Host({ children }: { children: ReactNode }) {
    const [isEditing, setIsEditing] = useState(options.editing ?? false);
    return <TableCellContext.Provider value={{ isEditing, setIsEditing }}>{children}</TableCellContext.Provider>;
  }
  const wrap = (node: ReactNode) => (
    <MemoryRouter>
      <Host>{node}</Host>
    </MemoryRouter>
  );
  const result = render(wrap(nodeOf()));
  return { ...result, rerenderCell: () => result.rerender(wrap(nodeOf())) };
}
