import { PresetStatusColorType } from "antd/es/_util/colors";
import _ from "lodash";
import { changeChildAction, DispatchType } from "lowcoder-core";
import React, { ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import styled from "styled-components";
import { JSONValue } from "util/jsonTypes";
import ColumnTypeView from "./columnTypeView";
import { TableCellContext } from "comps/comps/tableComp/tableContext";
import Tooltip from "antd/es/tooltip";
import { useParams } from "react-router-dom";
import type { AppPathParams } from "constants/applicationConstants";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";

type StatusType = PresetStatusColorType | "none";
export const TABLE_EDITABLE_SWITCH_ON = true;
export const TagsContext = React.createContext<string[]>([]);
export const StatusContext = React.createContext<{ text: string; status: StatusType }[]>([]);
export type UpdateChangeSet<T> = (value: T) => void;

// a top-right triangle chip
const EditableChip = styled.div`
  position: absolute;
  top: 2px;
  right: 2px;
  z-index: 2;

  width: 0px;
  height: 0px;
  border: 4.5px solid transparent;
  border-radius: 2px;
  border-top-color: #5589F2;
  border-right-color: #5589F2;
`;

const EditableOverlay = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
`;

/**
 * The link elements of the editable column views (the link column and markdown links). Every other control in an editable
 * cell is covered by the editing overlay.
 */
const LINK_CELL_CONTENT_SELECTOR = "a";

/** The app routes on which a link in an editable cell stays covered, so that the cell can be edited there. */
const EDITOR_LIKE_VIEW_MODES: ReadonlySet<string> = new Set(["edit", "admin"]);

/**
 * Whether a link in an editable cell takes the pointer instead of the cell's editing overlay: on an app route
 * (`/apps/:applicationId/:viewMode`) in every mode but the editor-like ones, and on a surface without such a route only
 * when it is read-only. The route is asked first, because a module inside the editor is read-only itself. Not covered: any
 * other route with a `viewMode` param is read like an app route.
 */
export function editableCellLinkWins(viewMode: string | undefined, readOnly: boolean | undefined): boolean {
  return viewMode !== undefined ? !EDITOR_LIKE_VIEW_MODES.has(viewMode) : readOnly === true;
}

/**
 * The rule for the surface the cell is rendered on. Needs a React Router, as the table that renders the cell already does
 * (`useUserViewMode` in the table view and `ResizeableTable`).
 */
function useEditableCellLinkWins(): boolean {
  const { viewMode } = useParams<Partial<AppPathParams>>();
  const { readOnly } = useContext(ExternalEditorContext);
  return editableCellLinkWins(viewMode, readOnly);
}

export interface CellProps {
  editable?: boolean;
  tableSize?: string;
  candidateTags?: string[];
  candidateStatus?: { text: string; status: StatusType }[];
  textOverflow?: boolean;
  cellTooltip?: string;
  editMode?: string;
  onTableEvent?: (eventName: any) => void;
  cellIndex?: string;
}

export type CellViewReturn = (props: CellProps) => ReactNode;
export type EditViewFn<T> = (props: {
  value: T;
  onChange: (value: T) => void;
  onChangeEnd: () => void;
  onCommit?: (value: T) => void;
  onCancel?: () => void;
  onImmediateSave?: (value: T) => void;
  otherProps?: Record<string, any>;
}) => ReactNode;

/** The normal view above the editing overlay: only its links take the pointer, every other press reaches the overlay. */
const LinkFirstView = styled.div`
  position: relative;
  z-index: 1;
  pointer-events: none;

  ${LINK_CELL_CONTENT_SELECTOR} {
    pointer-events: auto;
  }
`;

/** A pointer press on a link focuses nothing, so it does not open the editor; keyboard focus still does. */
function keepLinkPressFromFocusing(event: React.MouseEvent<HTMLDivElement>) {
  const link = (event.target as Element).closest(LINK_CELL_CONTENT_SELECTOR);
  if (link && event.currentTarget.contains(link)) {
    event.preventDefault();
  }
}

const BorderDiv = styled.div`
  position: absolute;
  border: 1.5px solid #315efb;
  height: 100%;
  width: 100%;
  top: 0;
  left: 0;
`;

const CellWrapper = React.memo(({
  children,
  tooltipTitle,
}: {
  children: ReactNode,
  tooltipTitle?: string,
}) => {
  if (tooltipTitle) {
    return (
      <Tooltip title={tooltipTitle} placement="topLeft">
        {children}
      </Tooltip>
    )
  }
  return (
    <>{children}</>
  )
});

interface EditableCellProps<T> extends CellProps {
  normalView: ReactNode;
  dispatch: DispatchType;

  editViewFn?: EditViewFn<T>;
  baseValue?: T;
  changeValue?: T | null;
}

function EditableCellComp<T extends JSONValue>(props: EditableCellProps<T>) {
  const {
    dispatch,
    normalView,
    editViewFn,
    changeValue,
    baseValue,
    candidateTags,
    // tagColors
    candidateStatus,
    editMode,
    onTableEvent,
    tableSize,
    textOverflow,
    cellTooltip,
    cellIndex,
    ...otherProps
  } = props;

  const status = _.isNil(changeValue) ? "normal" : "toSave";
  const editable = editViewFn ? props.editable : false;
  const { isEditing, setIsEditing } = useContext(TableCellContext);
  const value = changeValue ?? baseValue!;
  const [tmpValue, setTmpValue] = useState<T | null>(value);
  const singleClickEdit = editMode === 'single';
  const linkWins = useEditableCellLinkWins();
  
  // Use refs to track component mount state and previous values
  const mountedRef = useRef(true);
  const prevValueRef = useRef(value);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      mountedRef.current = false;
      setTmpValue(null);
      setIsEditing(false);
    };
  }, [setIsEditing]);

  // Update tmpValue when value changes
  useEffect(() => {
    if (!mountedRef.current) return;
    
    if (!_.isEqual(value, prevValueRef.current)) {
      setTmpValue(value);
      prevValueRef.current = value;
    }
  }, [value]);

  const onChange = useCallback(
    (value: T) => {
      if (!mountedRef.current) return;
      setTmpValue(value);
    },
    []
  );

  const commitValue = useCallback((finalValue: T | null) => {
    if (!mountedRef.current) return;

    setIsEditing(false);
    const newValue = _.isNil(finalValue) || _.isEqual(finalValue, baseValue) ? null : finalValue;
    dispatch(
      changeChildAction(
        "changeValue",
        newValue,
        false
      )
    );
    if(!_.isEqual(finalValue, value)) {
      onTableEvent?.('columnEdited');
    }
  }, [dispatch, baseValue, value, onTableEvent, setIsEditing]);

  const onChangeEnd = useCallback(() => {
    commitValue(tmpValue);
  }, [commitValue, tmpValue]);

  const onCommit = useCallback((nextValue: T) => {
    if (!mountedRef.current) return;
    setTmpValue(nextValue);
    commitValue(nextValue);
  }, [commitValue]);

  const onCancel = useCallback(() => {
    if (!mountedRef.current) return;
    setIsEditing(false);
    setTmpValue(value);
  }, [setIsEditing, value]);

  const onImmediateSave = useCallback((newValue: T) => {
    if (!mountedRef.current) return;
    
    setTmpValue(newValue);
    const changeValue = _.isNil(newValue) || _.isEqual(newValue, baseValue) ? null : newValue;
    dispatch(
      changeChildAction(
        "changeValue",
        changeValue,
        false
      )
    );
    if(!_.isEqual(newValue, value)) {
      onTableEvent?.('columnEdited');
    }
  }, [dispatch, baseValue, value, onTableEvent]);

  const editView = useMemo(
    () => editViewFn?.({ value, onChange, onChangeEnd, onCommit, onCancel, onImmediateSave, otherProps }) ?? <></>,
    [editViewFn, value, onChange, onChangeEnd, onCommit, onCancel, onImmediateSave, otherProps]
  );

  const enterEditFn = useCallback(() => {
    if (!mountedRef.current || !editable) return;
    setIsEditing(true);
  }, [editable, setIsEditing]);

  // Memoize context values to prevent unnecessary re-renders
  const tagsContextValue = useMemo(() => candidateTags ?? [], [candidateTags]);
  const statusContextValue = useMemo(() => candidateStatus ?? [], [candidateStatus]);
  
  if (isEditing) {
    return (
      <>
        <BorderDiv className="editing-border" />
        <TagsContext.Provider value={tagsContextValue}>
          <StatusContext.Provider value={statusContextValue}>
            <div className="editing-wrapper">
              {editView}
            </div>
          </StatusContext.Provider>
        </TagsContext.Provider>
      </>
    );
  }
  
  const linkFirst = Boolean(editable) && linkWins;
  const NormalView = linkFirst ? LinkFirstView : "div";

  const normalViewElement = (
    <CellWrapper tooltipTitle={props.cellTooltip}>
      <NormalView
        key={`normal-view-${cellIndex}`}
        tabIndex={editable ? 0 : -1 }
        onFocus={enterEditFn}
        onMouseDown={linkFirst ? keepLinkPressFromFocusing : undefined}
      >
        {normalView}
      </NormalView>
    </CellWrapper>
  );

  // overlay on normal view to handle double click for editing
  const overlayElement = editable && (
    <CellWrapper tooltipTitle={props.cellTooltip}>
      <EditableOverlay
        key={`editable-view-${cellIndex}`}
        onDoubleClick={!singleClickEdit ? enterEditFn : undefined}
        onClick={singleClickEdit ? enterEditFn : undefined}
      />
    </CellWrapper>
  );

  return (
    <ColumnTypeView
      textOverflow={props.textOverflow}
    >
      {status === "toSave" && !isEditing && <EditableChip key={`editable-chip-${cellIndex}`}/>}
      {/* the overlay comes first where the link wins, so that it lies under the content */}
      {linkFirst ? overlayElement : normalViewElement}
      {linkFirst ? normalViewElement : overlayElement}
    </ColumnTypeView>
  );
}

export const EditableCell = React.memo(EditableCellComp) as typeof EditableCellComp;
