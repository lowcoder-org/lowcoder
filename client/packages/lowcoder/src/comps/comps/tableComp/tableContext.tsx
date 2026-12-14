import React from "react";
import _ from "lodash";

export const TableRowContext = React.createContext<{
  hover: boolean;
  selected: boolean;
}>({ hover: false, selected: false });

/**
 * True inside the expanded row of a table. It is declared here, in a module that imports no component, because the
 * container view reads it while the expansion control (which loads the container view) provides it.
 */
export const ExpandViewContext = React.createContext(false);

export const TableCellContext = React.createContext<{
  isEditing: boolean;
  setIsEditing: (e: boolean) => void;
}>({ isEditing: false, setIsEditing: _.noop });
