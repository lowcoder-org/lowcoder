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

/**
 * Width of the "configure expanded view" modal: the whole canvas container. The container has `contain: paint`
 * (`CanvasContainer` in gridLayoutComp/canvasView.tsx), so the modal's wrap is sized to it, not to the window: a width in
 * `vw` is wider than the space between the side panels of the editor and is cut off at the container's edges.
 */
export const EXPAND_MODAL_WIDTH = "100%";
