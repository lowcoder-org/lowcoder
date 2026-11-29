import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import React, { useState } from "react";
import { MemoryRouter, Route } from "react-router-dom";
import { TableCellContext } from "comps/comps/tableComp/tableContext";
import { ExternalEditorContext, ExternalEditorContextState } from "util/context/ExternalEditorContext";
import { EditableCell, editableCellLinkWins } from "./EditableCell";

/**
 * A link in an editable cell. jsdom does no hit testing, so which element a real pointer reaches (`pointer-events`, stacking) is
 * covered by the e2e tests only; here the focus path is: a pointer press that is not default-prevented focuses the cell's normal
 * view, which opens the editor.
 */
interface CellOptions {
  /** The `viewMode` segment of an app route; without it the surface has no such route. */
  viewMode?: string;
  readOnly?: boolean;
  editable?: boolean;
  editMode?: "single" | "double";
}

const LINK_TEXT = "Link";
const BUTTON_TEXT = "Btn";
const PLAIN_TEXT = "plain text";

function Cell({ readOnly, editable = true, editMode = "double" }: CellOptions) {
  const [isEditing, setIsEditing] = useState(false);
  return (
    <ExternalEditorContext.Provider value={{ readOnly } as ExternalEditorContextState}>
      <TableCellContext.Provider value={{ isEditing, setIsEditing }}>
        <EditableCell
          dispatch={jest.fn()}
          editable={editable}
          editMode={editMode}
          baseValue="alpha"
          normalView={
            <>
              <a>
                <span>{LINK_TEXT}</span>
              </a>
              {PLAIN_TEXT}
              <button>{BUTTON_TEXT}</button>
            </>
          }
          editViewFn={() => <input data-testid="edit" />}
        />
      </TableCellContext.Provider>
    </ExternalEditorContext.Provider>
  );
}

function renderCell(options: CellOptions = {}) {
  return render(
    <MemoryRouter initialEntries={[options.viewMode ? `/apps/a/${options.viewMode}` : "/"]}>
      {options.viewMode ? (
        <Route path="/apps/:applicationId/:viewMode">
          <Cell {...options} />
        </Route>
      ) : (
        <Cell {...options} />
      )}
    </MemoryRouter>,
  );
}

/** The element that takes keyboard focus around the normal view. */
const normalView = () => screen.getByText(LINK_TEXT).closest("div[tabindex]") as HTMLElement;
/** The editing overlay: the one empty element of the cell. */
const overlay = (container: HTMLElement) => Array.from(container.querySelectorAll("div")).find((div) => div.childNodes.length === 0);
/** Whether a pointer press on the element is left alone (`fireEvent` answers false when the default was prevented). */
const pressPasses = (text: string) => fireEvent.mouseDown(screen.getByText(text));
const editor = () => screen.queryByTestId("edit");

/** The routes with whether their context is read-only, and whether the link wins there. */
const SURFACES = [
  { viewMode: "edit", readOnly: false, linkWins: false },
  // a module inside the editor has a read-only context of its own
  { viewMode: "edit", readOnly: true, linkWins: false },
  { viewMode: "admin", readOnly: false, linkWins: false },
  { viewMode: "admin", readOnly: true, linkWins: false },
  { viewMode: "preview", readOnly: true, linkWins: true },
  { viewMode: "view", readOnly: true, linkWins: true },
  { viewMode: "view_marketplace", readOnly: true, linkWins: true },
  // surfaces without an app route: the SDK view is read-only, the playground and the documentation are not
  { viewMode: undefined, readOnly: true, linkWins: true },
  { viewMode: undefined, readOnly: false, linkWins: false },
  { viewMode: undefined, readOnly: undefined, linkWins: false },
];

describe("editableCellLinkWins", () => {
  test.each(SURFACES)("route $viewMode, readOnly $readOnly: $linkWins", ({ viewMode, readOnly, linkWins }) => {
    expect(editableCellLinkWins(viewMode, readOnly)).toBe(linkWins);
  });
});

describe.each(SURFACES)("an editable cell on route $viewMode, readOnly $readOnly", ({ viewMode, readOnly, linkWins }) => {
  const surface = { viewMode, readOnly };

  test(`a pointer press on the link ${linkWins ? "is kept from" : "is not kept from"} focusing the cell`, () => {
    renderCell(surface);

    expect(pressPasses(LINK_TEXT)).toBe(!linkWins);
    expect(editor()).toBeNull();
  });

  test("a press on plain text or on a control that is no link is left alone", () => {
    renderCell(surface);

    expect(fireEvent.mouseDown(normalView())).toBe(true);
    expect(pressPasses(BUTTON_TEXT)).toBe(true);
  });

  test("the overlay lies under the content exactly when the link wins", () => {
    const { container } = renderCell(surface);

    const before = Boolean(overlay(container)!.compareDocumentPosition(normalView()) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before).toBe(linkWins);
    const style = getComputedStyle(normalView());
    expect(style.pointerEvents === "none").toBe(linkWins);
    expect(getComputedStyle(screen.getByText(LINK_TEXT).closest("a")!).pointerEvents === "auto").toBe(linkWins);
    expect(style.zIndex === "1").toBe(linkWins);
  });

  test("keyboard focus opens the editor", () => {
    renderCell(surface);

    fireEvent.focus(normalView());

    expect(editor()).not.toBeNull();
  });

  test.each([
    { editMode: "single" as const, opens: "click" as const, ignores: "dblClick" as const },
    { editMode: "double" as const, opens: "dblClick" as const, ignores: "click" as const },
  ])("in $editMode mode the overlay opens the editor on $opens only", ({ editMode, opens, ignores }) => {
    const { container } = renderCell({ ...surface, editMode });

    fireEvent[ignores](overlay(container)!);
    expect(editor()).toBeNull();
    fireEvent[opens](overlay(container)!);
    expect(editor()).not.toBeNull();
  });

  test("a cell that is not editable has no overlay and leaves every press alone", () => {
    const { container } = renderCell({ ...surface, editable: false });

    expect(overlay(container)).toBeUndefined();
    expect(pressPasses(LINK_TEXT)).toBe(true);
    expect(getComputedStyle(normalView()).pointerEvents).not.toBe("none");
  });
});
