/**
 * The id of the editable canvas of the app or module editor (also of the mobile navigation layout and the component
 * playground). Overlays (drawer, modal, the slot modal, the mobile date and time pickers) are drawn into it so they
 * stay inside the canvas and leave the editor's panels usable. A read-only canvas (view, preview, a module instance)
 * has none, and each reader then falls back on its own: the drawer, the modal, the slot modal and the pickers use the
 * page; the navigation menu uses the element with `PreviewContainerID` first and then the page; the mobile tab layout
 * looks for `PreviewContainerID` before this id. `useScreenInfo` measures this element, else the first element with the
 * class of the root container. Not covered: the meeting controller of lowcoder-comps keeps its own copy of the string.
 */
export const CanvasContainerID = "__canvas_container__";
export const CodeEditorTooltipContainerID = "__code_editor_tooltip__";
export const PreviewContainerID = "__preview_container__";
