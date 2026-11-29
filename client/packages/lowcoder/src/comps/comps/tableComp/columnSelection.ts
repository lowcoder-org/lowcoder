/**
 * The columns the column chooser offers: those whose "hide" setting is false right now. A permanently hidden column cannot
 * be shown by the user, so offering it would do nothing. Whether the user has hidden a column (`tempHide`) does not matter:
 * that is the choice the chooser makes. This module imports nothing, so both table toolbars can use it without a cycle.
 */
export function userSelectableColumns<C extends { getView(): { hide: boolean } }>(columns: readonly C[]): C[] {
  return columns.filter((column) => !column.getView().hide);
}
