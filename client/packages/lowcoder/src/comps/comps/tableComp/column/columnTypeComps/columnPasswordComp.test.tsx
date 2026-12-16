import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { cellParamsOf } from "test/tableComp/columnCell.test.helpers";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { ColumnPasswordComp } from "./columnPasswordComp";
import {
  changeOf,
  COLUMN_EDITED_EVENT,
  editableColumn,
  enterEdit,
  liveDisplayValue,
  renderLiveCell,
} from "./columnTypeCells.test.helpers";

const MASK_CHAR = "•";
const SECRET = "hunter2";
const LONG_SECRET = "abcdefghijklmnopqrstuvwxyz";
const MAX_MASK_LENGTH = 12;
const SHOW_LABEL = "Show password";
const HIDE_LABEL = "Hide password";

const passwordColumn = () => editableColumn("password", { text: "{{currentCell}}" });
const editInput = (container: HTMLElement) => container.querySelector("input") as HTMLInputElement;

describe("password column view", () => {
  it("masks the value, one bullet per character", () => {
    const { container } = renderLiveCell(passwordColumn(), cellParamsOf(SECRET));
    console.log("[columnPasswordComp] cell text", container.textContent);
    expect(container.textContent).toBe(MASK_CHAR.repeat(SECRET.length));
    expect(container.textContent).not.toContain(SECRET);
  });

  it("stops at twelve bullets and adds an ellipsis for a longer value", () => {
    const { container } = renderLiveCell(passwordColumn(), cellParamsOf(LONG_SECRET));
    expect(container.textContent).toBe(`${MASK_CHAR.repeat(MAX_MASK_LENGTH)}…`);
  });

  it("shows exactly twelve characters without an ellipsis", () => {
    const twelve = LONG_SECRET.slice(0, MAX_MASK_LENGTH);
    const { container } = renderLiveCell(passwordColumn(), cellParamsOf(twelve));
    expect(container.textContent).toBe(MASK_CHAR.repeat(MAX_MASK_LENGTH));
  });

  it("the eye button reveals the value and hides it again", async () => {
    const user = setupUser();
    const { container } = renderLiveCell(passwordColumn(), cellParamsOf(SECRET));
    await user.click(screen.getByRole("button", { name: SHOW_LABEL }));
    expect(container.textContent).toBe(SECRET);
    await user.click(screen.getByRole("button", { name: HIDE_LABEL }));
    expect(container.textContent).toBe(MASK_CHAR.repeat(SECRET.length));
  });

  it("hides a revealed value again when the same cell shows another value", async () => {
    const user = setupUser();
    const OTHER = "swordfish";
    const params = cellParamsOf(SECRET);
    const rendered = renderLiveCell(passwordColumn(), params);
    await user.click(screen.getByRole("button", { name: SHOW_LABEL }));
    expect(rendered.container.textContent).toBe(SECRET);

    params.currentCell = OTHER;
    rendered.rerenderCell();
    expect(rendered.container.textContent).toBe(MASK_CHAR.repeat(OTHER.length));
    expect(screen.getByRole("button", { name: SHOW_LABEL })).toBeInTheDocument();
  });

  it("draws nothing, not even the eye button, for an empty or missing value", () => {
    [cellParamsOf(""), cellParamsOf(null as any), cellParamsOf(undefined)].forEach((params) => {
      const { container, unmount } = renderLiveCell(passwordColumn(), params);
      expect(container.textContent).toBe("");
      expect(screen.queryByRole("button")).toBeNull();
      unmount();
    });
  });

  it("masks a number like its text", () => {
    const { container } = renderLiveCell(passwordColumn(), cellParamsOf(123456));
    expect(container.textContent).toBe(MASK_CHAR.repeat(6));
  });

  it("puts the masked text, never the secret, in displayData", () => {
    const mounted = passwordColumn();
    expect(liveDisplayValue(mounted, cellParamsOf(SECRET))).toBe(MASK_CHAR.repeat(SECRET.length));
    expect(liveDisplayValue(mounted, cellParamsOf(LONG_SECRET))).toBe(`${MASK_CHAR.repeat(MAX_MASK_LENGTH)}…`);
    expect(liveDisplayValue(mounted, cellParamsOf(""))).toBe("");
  });
});

describe("password column editing", () => {
  it("opens a password input holding the value", async () => {
    const user = setupUser();
    const rendered = renderLiveCell(passwordColumn(), cellParamsOf(SECRET), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    expect(editInput(rendered.container).type).toBe("password");
    expect(editInput(rendered.container).value).toBe(SECRET);
  });

  it("saves the typed value on blur and raises columnEdited once; the cell then shows its mask", async () => {
    const user = setupUser();
    const mounted = passwordColumn();
    const onTableEvent = jest.fn();
    const NEW_SECRET = "pa55word";
    const rendered = renderLiveCell(mounted, cellParamsOf(SECRET), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.clear(editInput(rendered.container));
    await user.type(editInput(rendered.container), NEW_SECRET);
    await user.tab();

    console.log("[columnPasswordComp] saved", changeOf(mounted), "events", onTableEvent.mock.calls);
    expect(changeOf(mounted)).toBe(NEW_SECRET);
    expect(onTableEvent.mock.calls).toEqual([[COLUMN_EDITED_EVENT]]);
    rendered.rerenderCell();
    expect(rendered.container.textContent).toBe(MASK_CHAR.repeat(NEW_SECRET.length));
  });

  it("Enter saves the value", async () => {
    const user = setupUser();
    const mounted = passwordColumn();
    const rendered = renderLiveCell(mounted, cellParamsOf(SECRET), { cellProps: { editable: true } });
    await enterEdit(user, rendered);
    await user.type(editInput(rendered.container), "!{Enter}");
    expect(changeOf(mounted)).toBe(`${SECRET}!`);
  });

  it("leaving the input untouched is no change and raises no event", async () => {
    const user = setupUser();
    const mounted = passwordColumn();
    const onTableEvent = jest.fn();
    const rendered = renderLiveCell(mounted, cellParamsOf(SECRET), { cellProps: { editable: true, onTableEvent } });
    await enterEdit(user, rendered);
    await user.tab();
    expect(changeOf(mounted)).toBeNull();
    expect(onTableEvent).not.toHaveBeenCalled();
  });
});

describe("password column property view", () => {
  it("offers only the column value", async () => {
    const { view } = await renderPropertyView(ColumnPasswordComp, { text: SECRET });
    expect(screen.getAllByText("Value").length).toBeGreaterThan(0);
    expect(screen.queryByText(trans("button.prefixIcon"))).toBeNull();
    expect(view.container.textContent).toContain("Value");
  });
});
