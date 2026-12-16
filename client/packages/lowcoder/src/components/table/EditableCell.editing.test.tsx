import { act, fireEvent, render, screen } from "@testing-library/react";
import { changeChildAction } from "lowcoder-core";
import { useCallback, useContext, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { TableCellContext } from "comps/comps/tableComp/tableContext";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { EditableCell, EditViewFn, StatusContext, TagsContext } from "./EditableCell";

const BASE = "alpha";
const NORMAL = "normal view";

type EditProps = Parameters<EditViewFn<string>>[0];

/** An editor that exposes the callbacks it is given, and the tags and statuses of the cell, through buttons. */
function makeEditor(capture: (props: EditProps) => void): EditViewFn<string> {
  return (props) => {
    capture(props);
    return <EditorBody value={props.value} />;
  };
}

function EditorBody({ value }: { value: string }) {
  const tags = useContext(TagsContext);
  const status = useContext(StatusContext);
  return (
    <div data-testid="editor">
      <output data-testid="value">{value}</output>
      <output data-testid="tags">{tags.join(",")}</output>
      <output data-testid="status">{status.map((s) => `${s.text}:${s.status}`).join(",")}</output>
    </div>
  );
}

type Options = Partial<Parameters<typeof EditableCell>[0]> & { startEditing?: boolean };

function mount(options: Options = {}) {
  stubMatchMedia(false);
  const dispatch = jest.fn();
  const onTableEvent = jest.fn();
  const setEditingSpy = jest.fn();
  let editProps!: EditProps;
  const editViewFn = options.editViewFn === undefined && "editViewFn" in options ? undefined : makeEditor((p) => (editProps = p));

  function Host({ children }: { children: React.ReactNode }) {
    const [isEditing, setEditing] = useState(options.startEditing ?? false);
    // stable, as the state setter of the table cell is in the table: the cell takes it as a dependency of its cleanup
    const setIsEditing = useCallback((value: boolean) => {
      setEditingSpy(value);
      setEditing(value);
    }, []);
    return (
      <TableCellContext.Provider value={{ isEditing, setIsEditing }}>
        {children}
      </TableCellContext.Provider>
    );
  }
  const element = (extra: Options = {}) => (
    <MemoryRouter>
      <Host>
        <EditableCell
          dispatch={dispatch}
          editable
          editMode="single"
          baseValue={BASE}
          normalView={<span>{NORMAL}</span>}
          onTableEvent={onTableEvent}
          {...({ editViewFn } as any)}
          {...options}
          {...extra}
        />
      </Host>
    </MemoryRouter>
  );
  const view = render(element());
  // new props for the cell that is already there: the host (and with it the editing state) stays the same instance
  const update = (extra: Options) => view.rerender(element(extra));
  return { ...view, update, dispatch, onTableEvent, setEditingSpy, editProps: () => editProps, user: setupUser() };
}

const editor = () => screen.queryByTestId("editor");
const valueShown = () => screen.getByTestId("value").textContent;
const commitAction = (value: string | null) => changeChildAction("changeValue", value, false);

describe("[EditableCell] editing", () => {
  it("shows the normal view and no editor while not editing", () => {
    mount();
    expect(screen.getByText(NORMAL)).toBeInTheDocument();
    expect(editor()).toBeNull();
  });

  it("replaces the normal view by the editor with a border while editing, and gives it the stored value", () => {
    const { container } = mount({ startEditing: true });
    expect(editor()).not.toBeNull();
    expect(screen.queryByText(NORMAL)).not.toBeInTheDocument();
    expect(container.querySelector(".editing-border")).toBeInTheDocument();
    expect(valueShown()).toBe(BASE);
  });

  it("gives the editor the tags and statuses of the column", () => {
    mount({ startEditing: true, candidateTags: ["red", "blue"], candidateStatus: [{ text: "ok", status: "success" }, { text: "bad", status: "error" }] });
    expect(screen.getByTestId("tags")).toHaveTextContent("red,blue");
    expect(screen.getByTestId("status")).toHaveTextContent("ok:success,bad:error");
  });

  it("gives the editor empty tags and statuses by default", () => {
    mount({ startEditing: true });
    expect(screen.getByTestId("tags")).toBeEmptyDOMElement();
    expect(screen.getByTestId("status")).toBeEmptyDOMElement();
  });

  it("passes the remaining props to the editor as other props", () => {
    const { editProps } = mount({ startEditing: true, ...({ extra: "x" } as any) });
    expect(editProps().otherProps).toMatchObject({ editable: true, extra: "x" });
  });

  it("opens the editor from a click on the overlay in single click mode", () => {
    const { container } = mount();
    const overlay = Array.from(container.querySelectorAll("div")).find((d) => d.childNodes.length === 0)!;
    fireEvent.click(overlay);
    expect(editor()).not.toBeNull();
  });

  it("cannot be edited without an edit view and shows no overlay", () => {
    const { container, setEditingSpy } = mount({ editViewFn: undefined, editable: true } as any);
    const cell = screen.getByText(NORMAL).closest("div[tabindex]") as HTMLElement;
    expect(cell).toHaveAttribute("tabindex", "-1");
    fireEvent.focus(cell);
    expect(editor()).toBeNull();
    expect(setEditingSpy).not.toHaveBeenCalledWith(true);
    expect(Array.from(container.querySelectorAll("div")).find((d) => d.childNodes.length === 0)).toBeUndefined();
  });

  it("cannot be edited when it is not editable even with an edit view", () => {
    const { setEditingSpy } = mount({ editable: false });
    const cell = screen.getByText(NORMAL).closest("div[tabindex]") as HTMLElement;
    expect(cell).toHaveAttribute("tabindex", "-1");
    fireEvent.focus(cell);
    expect(setEditingSpy).not.toHaveBeenCalledWith(true);
    expect(editor()).toBeNull();
  });

  it("marks a cell with a pending change and shows the pending value", () => {
    const { container } = mount({ startEditing: true, changeValue: "beta" });
    expect(valueShown()).toBe("beta");
    // the chip is not part of the editing view: leave the editor and look at the normal view
    expect(container.querySelector(".editing-border")).toBeInTheDocument();
  });

  it("shows the chip of a pending change in the normal view only", () => {
    const pending = mount({ changeValue: "beta" });
    const chip = (c: HTMLElement) => Array.from(c.querySelectorAll("div")).find((d) => d.childNodes.length === 0 && d.style.length === 0 && d.className && getComputedStyle(d).position === "absolute" && getComputedStyle(d).top === "2px");
    expect(chip(pending.container)).toBeDefined();
    pending.unmount();
    const plain = mount();
    expect(chip(plain.container)).toBeUndefined();
  });

  describe("committing", () => {
    it("stores the edited value and leaves the editor when editing ends", () => {
      const { dispatch, onTableEvent, setEditingSpy, editProps } = mount({ startEditing: true });
      act(() => editProps().onChange("beta"));
      expect(valueShown()).toBe(BASE);
      act(() => editProps().onChangeEnd());
      expect(dispatch).toHaveBeenCalledWith(commitAction("beta"));
      expect(onTableEvent).toHaveBeenCalledWith("columnEdited");
      expect(setEditingSpy).toHaveBeenLastCalledWith(false);
      expect(editor()).toBeNull();
    });

    it("stores nothing when the edited value equals the base value, and reports no edit when it equals the shown one", () => {
      const { dispatch, onTableEvent, editProps } = mount({ startEditing: true });
      act(() => editProps().onChange("beta"));
      act(() => editProps().onChange(BASE));
      act(() => editProps().onChangeEnd());
      expect(dispatch).toHaveBeenCalledWith(commitAction(null));
      expect(onTableEvent).not.toHaveBeenCalled();
    });

    it("stores nothing for an empty value", () => {
      const { dispatch, editProps } = mount({ startEditing: true });
      act(() => editProps().onChange(null as any));
      act(() => editProps().onChangeEnd());
      expect(dispatch).toHaveBeenCalledWith(commitAction(null));
    });

    it("works without a table event handler", () => {
      const { dispatch, editProps } = mount({ startEditing: true, onTableEvent: undefined });
      act(() => editProps().onChange("beta"));
      act(() => editProps().onChangeEnd());
      expect(dispatch).toHaveBeenCalledWith(commitAction("beta"));
    });

    it("commits a value in one step with onCommit", () => {
      const { dispatch, onTableEvent, setEditingSpy, editProps } = mount({ startEditing: true });
      act(() => editProps().onCommit!("gamma"));
      expect(dispatch).toHaveBeenCalledWith(commitAction("gamma"));
      expect(onTableEvent).toHaveBeenCalledWith("columnEdited");
      expect(setEditingSpy).toHaveBeenLastCalledWith(false);
    });

    it("cancels the edit: the editor is left, nothing is stored and the shown value is back", () => {
      const { dispatch, onTableEvent, setEditingSpy, editProps, user } = mount({ startEditing: true });
      act(() => editProps().onChange("beta"));
      act(() => editProps().onCancel!());
      expect(setEditingSpy).toHaveBeenLastCalledWith(false);
      expect(dispatch).not.toHaveBeenCalled();
      expect(onTableEvent).not.toHaveBeenCalled();
      expect(editor()).toBeNull();
      expect(screen.getByText(NORMAL)).toBeInTheDocument();
      expect(user).toBeDefined();
    });

    it("saves a value at once with onImmediateSave and stays in the editor", () => {
      const { dispatch, onTableEvent, setEditingSpy, editProps } = mount({ startEditing: true });
      setEditingSpy.mockClear();
      act(() => editProps().onImmediateSave!("delta"));
      expect(dispatch).toHaveBeenCalledWith(commitAction("delta"));
      expect(onTableEvent).toHaveBeenCalledWith("columnEdited");
      expect(setEditingSpy).not.toHaveBeenCalled();
      expect(editor()).not.toBeNull();
    });

    it("saves nothing at once when the value is the base value or empty, and reports an edit only when the shown value changes", () => {
      const { dispatch, onTableEvent, editProps } = mount({ startEditing: true });
      act(() => editProps().onImmediateSave!(BASE));
      expect(dispatch).toHaveBeenLastCalledWith(commitAction(null));
      expect(onTableEvent).not.toHaveBeenCalled();
      // clearing the cell is an edit: the value shown was not empty
      act(() => editProps().onImmediateSave!(null as any));
      expect(dispatch).toHaveBeenLastCalledWith(commitAction(null));
      expect(onTableEvent).toHaveBeenCalledTimes(1);
    });
  });

  it("takes a new value from outside while editing, in the same editor", () => {
    const { update } = mount({ startEditing: true });
    const editor = screen.getByTestId("editor");
    expect(valueShown()).toBe(BASE);
    update({ changeValue: "from outside" });
    expect(valueShown()).toBe("from outside");
    expect(screen.getByTestId("editor")).toBe(editor);
  });

  it("leaves the editing state when it is removed", () => {
    const { unmount, setEditingSpy } = mount({ startEditing: true });
    setEditingSpy.mockClear();
    unmount();
    expect(setEditingSpy).toHaveBeenCalledWith(false);
  });

  it("shows the tooltip text of the cell on hover", async () => {
    const { user } = mount({ cellTooltip: "full text of the cell" });
    await user.hover(screen.getByText(NORMAL));
    expect(await screen.findByText("full text of the cell")).toBeInTheDocument();
  });

  it("shows no tooltip without a tooltip text", async () => {
    const { user } = mount();
    await user.hover(screen.getByText(NORMAL));
    expect(document.querySelector(".ant-tooltip")).not.toBeInTheDocument();
  });
});
