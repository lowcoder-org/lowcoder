// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { render, screen } from "@testing-library/react";
import { ReactNode, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { StringControl } from "comps/controls/codeControl";
import { TableCellContext } from "comps/comps/tableComp/tableContext";
import { evalAndReduce } from "comps/utils";
import type { CellProps } from "components/table/EditableCell";
import { setupUser } from "test/user.test.helpers";
import { ColumnTypeCompBuilder, __COLUMN_DISPLAY_VALUE_FN } from "./columnTypeCompBuilder";

const TEXT = "hello";
const EDITED = "edited";
const CHANGE_KEY = "changeValue";

const childrenMap = { text: StringControl };
const baseBuilder = () =>
  new ColumnTypeCompBuilder(
    childrenMap,
    (props) => <b data-testid="normal">{String(props.changeValue ?? props.text)}</b>,
    (nodeValue) => nodeValue.text.value,
    (props) => props.text
  );
const propertyView = () => <i data-testid="panel" />;

/** A column type comp of the builder, evaluated, whose dispatches reduce the comp itself, as the table's row comp does. */
function mountBuilt(Comp: any, text: string = TEXT) {
  let comp: any = new Comp({
    dispatch: (action: any) => {
      comp = evalAndReduce(comp.reduce(action));
    },
    value: { text },
  });
  comp = evalAndReduce(comp);
  return {
    comp: () => comp,
    changeValue: () => comp.children[CHANGE_KEY].getView(),
    cell: (cellProps: CellProps = {}) => comp.getView()(cellProps),
  };
}

function renderCell(mounted: ReturnType<typeof mountBuilt>, cellProps: CellProps = {}, startEditing = false) {
  function Host() {
    const [isEditing, setIsEditing] = useState(startEditing);
    return (
      <TableCellContext.Provider value={{ isEditing, setIsEditing }}>
        {mounted.cell(cellProps) as ReactNode}
      </TableCellContext.Provider>
    );
  }
  const wrap = () => (
    <MemoryRouter>
      <Host />
    </MemoryRouter>
  );
  const result = render(wrap());
  return { ...result, rerenderCell: () => result.rerender(wrap()) };
}

describe("ColumnTypeCompBuilder.build", () => {
  it("refuses to build a type that has no property view", () => {
    expect(() => baseBuilder().build()).toThrow("need property view fn");
  });

  it("builds a comp once a property view is set, and the setters chain", () => {
    const builder = baseBuilder();
    expect(builder.setPropertyViewFn(propertyView)).toBe(builder);
    expect(builder.setStylePropertyViewFn(propertyView)).toBe(builder);
    expect(typeof builder.build()).toBe("function");
  });
});

describe("built column type comp", () => {
  it("canBeEditable is true only for a type with an edit view", () => {
    const readOnly = baseBuilder().setPropertyViewFn(propertyView).build();
    const editable = baseBuilder()
      .setEditViewFn(() => <input />)
      .setPropertyViewFn(propertyView)
      .build();
    expect(readOnly.canBeEditable()).toBe(false);
    expect(editable.canBeEditable()).toBe(true);
  });

  it("adds the changeValue state to the children, empty at first", () => {
    const mounted = mountBuilt(baseBuilder().setPropertyViewFn(propertyView).build());
    expect(Object.keys(mounted.comp().children).sort()).toEqual(["changeValue", "text"]);
    expect(mounted.changeValue()).toBeNull();
  });

  it("evaluates the display value from the children, and has none before the first evaluation", () => {
    const Comp = baseBuilder().setPropertyViewFn(propertyView).build();
    const raw = new Comp({ dispatch: () => {}, value: { text: TEXT } } as any) as any;
    expect(raw.getDisplayValue()).toBeNull();
    const mounted = mountBuilt(Comp);
    expect(mounted.comp().getDisplayValue()).toBe(TEXT);
  });

  it("offers the display function to the evaluation under a fixed key", () => {
    const mounted = mountBuilt(baseBuilder().setPropertyViewFn(propertyView).build());
    const extra = mounted.comp().extraNode();
    expect(Object.keys(extra.node)).toEqual([__COLUMN_DISPLAY_VALUE_FN]);
    expect(extra.updateNodeFields({ [__COLUMN_DISPLAY_VALUE_FN]: () => "shown" })).toEqual({ displayValue: "shown" });
    expect(mounted.comp().getDisplayValue()).toBe("shown");
  });

  it("draws the type's view inside the cell, and the cell is not editable without an edit view", async () => {
    const user = setupUser();
    const mounted = mountBuilt(baseBuilder().setPropertyViewFn(propertyView).build());
    const { container } = renderCell(mounted, { editable: true });
    expect(screen.getByTestId("normal")).toHaveTextContent(TEXT);
    // no overlay: the cell has only its normal view
    expect(container.firstElementChild!.children).toHaveLength(1);
    await user.dblClick(screen.getByTestId("normal"));
    expect(screen.queryByTestId("edit")).toBeNull();
  });

  it("hands the cell props to the view function", () => {
    const Comp = new ColumnTypeCompBuilder(
      childrenMap,
      (props) => <b data-testid="normal">{String((props as any).tableSize)}</b>,
      (nodeValue) => nodeValue.text.value
    )
      .setPropertyViewFn(propertyView)
      .build();
    renderCell(mountBuilt(Comp), { tableSize: "small" });
    expect(screen.getByTestId("normal")).toHaveTextContent("small");
  });

  it("passes the base value to the edit view, and an edit saves into changeValue", async () => {
    const user = setupUser();
    const Comp = baseBuilder()
      .setEditViewFn(({ value, onChange, onChangeEnd }) => (
        <input data-testid="edit" defaultValue={String(value)} onChange={(e) => onChange(e.target.value)} onBlur={onChangeEnd} />
      ))
      .setPropertyViewFn(propertyView)
      .build();
    const mounted = mountBuilt(Comp);
    const onTableEvent = jest.fn();
    const rendered = renderCell(mounted, { editable: true, onTableEvent });
    await user.dblClick(rendered.container.firstElementChild!.lastElementChild as Element);
    expect(screen.getByTestId("edit")).toHaveValue(TEXT);
    await user.clear(screen.getByTestId("edit"));
    await user.type(screen.getByTestId("edit"), EDITED);
    await user.tab();
    expect(mounted.changeValue()).toBe(EDITED);
    expect(onTableEvent).toHaveBeenCalledWith("columnEdited");
    rendered.rerenderCell();
    expect(screen.getByTestId("normal")).toHaveTextContent(EDITED);
  });

  it("an edit view can commit a value directly, or cancel and leave the cell as it was", async () => {
    const user = setupUser();
    const Comp = baseBuilder()
      .setEditViewFn(({ onCommit, onCancel }) => (
        <>
          <button onClick={() => onCommit?.(EDITED)}>commit</button>
          <button onClick={() => onCancel?.()}>cancel</button>
        </>
      ))
      .setPropertyViewFn(propertyView)
      .build();
    const mounted = mountBuilt(Comp);
    const rendered = renderCell(mounted, { editable: true }, true);

    await user.click(screen.getByText("cancel"));
    expect(mounted.changeValue()).toBeNull();
    expect(screen.queryByText("commit")).toBeNull();
    expect(screen.getByTestId("normal")).toHaveTextContent(TEXT);

    // a new edit session: commit saves
    const second = renderCell(mounted, { editable: true }, true);
    await user.click(second.getByText("commit"));
    expect(mounted.changeValue()).toBe(EDITED);
    rendered.unmount();
  });

  it("renders when the cell props carry option and avatar lists whose icons are not part of the cache key", () => {
    const mounted = mountBuilt(baseBuilder().setPropertyViewFn(propertyView).build());
    const cellProps = {
      options: [{ value: "1", label: "One", prefixIcon: <i />, suffixIcon: <i /> }],
      avatars: [{ label: "A", AvatarIcon: <i /> }],
    } as unknown as CellProps;
    renderCell(mounted, cellProps);
    expect(screen.getByTestId("normal")).toHaveTextContent(TEXT);
  });

  it("the display value of a comp is reset by its cleanup", () => {
    const Comp = baseBuilder().setPropertyViewFn(propertyView).build();
    const raw = new Comp({ dispatch: () => {}, value: { text: TEXT } } as any) as any;
    raw.extraNode().updateNodeFields({ [__COLUMN_DISPLAY_VALUE_FN]: () => "shown" });
    expect(raw.getDisplayValue()).toBe("shown");
    raw.componentWillUnmount();
    expect(raw.getDisplayValue()).toBeNull();
  });

  it("shows the property view of the type", () => {
    const mounted = mountBuilt(baseBuilder().setPropertyViewFn(propertyView).build());
    const { getByTestId } = render(<>{mounted.comp().getPropertyView()}</>);
    expect(getByTestId("panel")).toBeInTheDocument();
  });

  it("a view that has no changeValue yet shows the base value, and the changed value afterwards", () => {
    const mounted = mountBuilt(baseBuilder().setPropertyViewFn(propertyView).build());
    const first = renderCell(mounted);
    expect(screen.getByTestId("normal")).toHaveTextContent(TEXT);
    first.unmount();
    mounted.comp().children[CHANGE_KEY].dispatchChangeValueAction(EDITED);
    renderCell(mounted);
    expect(screen.getByTestId("normal")).toHaveTextContent(EDITED);
  });
});
