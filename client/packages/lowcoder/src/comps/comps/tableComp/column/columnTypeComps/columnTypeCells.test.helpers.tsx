// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { render, renderHook, RenderResult } from "@testing-library/react";
import { ReactNode, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { UserEvent } from "@testing-library/user-event";
import { TableCellContext } from "comps/comps/tableComp/tableContext";
import type { CellProps } from "components/table/EditableCell";
import { CellParams, MountedColumn, mountColumn, ROW_KEY } from "test/tableComp/columnCell.test.helpers";

// Shared by the tests of the column types that edit in the cell (number, password, progress, rating, select, status, switch,
// tags, time, text). Built on `test/tableComp/columnCell.test.helpers`.
//
// The cell node is built inside the host component, on every render: the view of some types reads a style control, whose
// `getView` uses a hook. Limit: no antd table around the cell, the host provides the `TableCellContext` of the editing state.

export const COLUMN_EDITED_EVENT = "columnEdited";
export const DOUBLE_CLICK_WINDOW_MS = 300;
/** An icon value that `hasIcon` accepts and that draws an `img` without loading the icon table. */
export const ICON_IMAGE_URI = "data:image/png;base64,iVBORw0KGgo=";

/** An editable column of the given type, as the table builds it. */
export function editableColumn(
  compType: string,
  comp: Record<string, unknown>,
  extra: Record<string, unknown> = {}
): MountedColumn {
  return mountColumn({ compType, comp }, { editable: true, ...extra });
}

export function renderLiveCell(
  mounted: MountedColumn,
  params: CellParams,
  options: { cellProps?: CellProps; editing?: boolean; key?: string } = {}
): RenderResult & { rerenderCell: () => void } {
  function Host() {
    const [isEditing, setIsEditing] = useState(options.editing ?? false);
    const view = mounted.rowComp(params, options.key ?? ROW_KEY).getView().view(options.cellProps ?? {});
    return <TableCellContext.Provider value={{ isEditing, setIsEditing }}>{view as ReactNode}</TableCellContext.Provider>;
  }
  const wrap = () => (
    <MemoryRouter>
      <Host />
    </MemoryRouter>
  );
  const result = render(wrap());
  return { ...result, rerenderCell: () => result.rerender(wrap()) };
}

/** `displayValue` of the mounted column, read inside a render: the type comp's view may read a style control (a hook). */
export function liveDisplayValue(mounted: MountedColumn, params: CellParams, key: string = ROW_KEY) {
  return renderHook(() => mounted.rowComp(params, key).getView().value).result.current;
}

/** The element that takes the double click of an editable cell: the last child of the cell's wrapper. */
export function overlayOf(rendered: RenderResult): HTMLElement {
  return rendered.container.firstElementChild!.lastElementChild as HTMLElement;
}

/** Double-clicks the overlay of an editable cell, which switches it to its edit view. */
export async function enterEdit(user: UserEvent, rendered: RenderResult) {
  await user.dblClick(overlayOf(rendered));
}

/** The saved change of the row, `null` when the row has none (the row has no entry in the change set before it is edited). */
export function changeOf(mounted: MountedColumn, key: string = ROW_KEY) {
  return mounted.changeSet()[key] ?? null;
}
