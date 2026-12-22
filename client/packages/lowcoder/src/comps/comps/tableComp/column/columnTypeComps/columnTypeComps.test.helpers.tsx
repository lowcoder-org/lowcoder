// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { render, renderHook, RenderResult } from "@testing-library/react";
import { ReactNode, StrictMode, useCallback, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { TableCellContext } from "comps/comps/tableComp/tableContext";
import type { CellProps } from "components/table/EditableCell";
import { MountedColumn, CellParams, ROW_KEY } from "test/tableComp/columnCell.test.helpers";

// Shared by the tests of the column types in this folder. `renderCell` of `test/tableComp/columnCell.test.helpers` builds the
// cell node outside a React render; a column type whose view reads a style control (`useThemeStyles` is a hook) needs the
// node to be built while rendering. This variant builds it inside the host component, on every render.
//
// Limit: no antd table around the cell, as in `renderCell`; the host provides the `TableCellContext` of the editing state.
//
// `tornDown: true` renders the cell in React's `StrictMode`. Its effect replay runs every effect cleanup once while the view
// stays on screen; the views of this folder (and `EditableCell`) set `mountedRef.current = false` in that cleanup and never
// set it back. The host ignores `EditableCell`'s cleanup `setIsEditing(false)` so that an editor stays mounted.
// What it proves: a guard that acts BEFORE any `EditableCell` code (an avatar/dropdown/image click, an editor's local text
// state, a mouse-press `preventDefault`) really stops its handler once the view is torn down.
// What it does not prove: a guard whose handler would only call a prop of `EditableCell` (change/blur/Enter commits). That
// call is blocked by `EditableCell`'s own flag, so removing the column's guard would not fail the test; no such test is kept.
// A handler cannot be called after a real unmount (React drops the props of an unmounted node), so this is the only route.

export function renderLiveCell(
  mounted: MountedColumn,
  params: CellParams,
  options: { cellProps?: CellProps; editing?: boolean; key?: string; tornDown?: boolean } = {}
): RenderResult & { rerenderCell: () => void } {
  function Host() {
    const [isEditing, setEditing] = useState(options.editing ?? false);
    // stable: `EditableCell` runs its cleanup (which marks it unmounted for good) whenever this function changes
    const setIsEditing = useCallback((editing: boolean) => {
      if (!(options.tornDown && !editing)) {
        setEditing(editing);
      }
    }, []);
    const view = mounted.rowComp(params, options.key ?? ROW_KEY).getView().view(options.cellProps ?? {});
    return <TableCellContext.Provider value={{ isEditing, setIsEditing }}>{view as ReactNode}</TableCellContext.Provider>;
  }
  const wrap = () => {
    const host = (
      <MemoryRouter>
        <Host />
      </MemoryRouter>
    );
    return options.tornDown ? <StrictMode>{host}</StrictMode> : host;
  };
  const result = render(wrap());
  return { ...result, rerenderCell: () => result.rerender(wrap()) };
}

/** `displayValue` of the mounted column, read inside a render: the type comp's view may read a style control (a hook). */
export function liveDisplayValue(mounted: MountedColumn, params: CellParams, key: string = ROW_KEY) {
  return renderHook(() => mounted.rowComp(params, key).getView().value).result.current;
}
