/**
 * Key prefix of a row the user adds in the table (`empty_row_<n>`). It lives in a module that imports nothing: the column
 * modules need it, and importing it from the table view would make them load the view, which loads them.
 */
export const EMPTY_ROW_KEY = 'empty_row';

/**
 * The row of the context a column hands to its cell color and tooltip while no row is rendered. One shared object: the
 * context is compared by reference (`withContext`), so a new `{}` on every evaluation replaced the column, and with it
 * every column of the table whenever one of them changed. It is frozen: the evaluator freezes a context object only when
 * an expression first reads it, and until then any caller could write into the object every column shares.
 */
export const EMPTY_ROW: Readonly<Record<string, never>> = Object.freeze({});

/** The "configure expanded view" modal is at least this share of the viewport wide: it holds a whole canvas to edit. */
export const EXPAND_MODAL_MIN_VIEWPORT_WIDTH = "75vw";

/** Width of the "configure expanded view" modal: 75% of the viewport, or the table's own width when that is larger. */
export const expandModalWidth = (tableWidth?: number): string =>
  tableWidth ? `max(${EXPAND_MODAL_MIN_VIEWPORT_WIDTH}, ${tableWidth}px)` : EXPAND_MODAL_MIN_VIEWPORT_WIDTH;
