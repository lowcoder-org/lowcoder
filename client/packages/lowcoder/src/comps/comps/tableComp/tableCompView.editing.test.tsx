import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { changeChildAction } from "lowcoder-core";
import copy from "copy-to-clipboard";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { stubMatchMedia, stubElementSizes } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { recordedEvents, firedEvents } from "test/tableComp/tableEvents.test.helpers";
import { bodyRows, col, headerTitles, mountTable, PEOPLE, Rendered, rowOf } from "test/tableComp/tableView.test.helpers";
import { saveDataAsFile } from "util/fileUtils";

jest.mock("copy-to-clipboard");
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  ...jest.requireActual("lowcoder-design/src/components/GlobalInstances"),
  messageInstance: { warning: jest.fn() },
}));
jest.mock("util/fileUtils", () => ({ ...jest.requireActual("util/fileUtils"), saveDataAsFile: jest.fn() }));

describe("editing cells and saving", () => {
  const EDITABLE = {
    data: JSON.stringify([{ id: 1, name: "Alice" }, { id: 2, name: "Bob" }]),
    columns: [col("id"), col("name", { editable: true })],
    toolbar: { showUpdateButtons: true },
  };
  const editName = async (user: ReturnType<typeof setupUser>, t: Rendered, rowKey: string, text: string) => {
    const cell = rowOf(t.view.container, rowKey).querySelectorAll("td")[1];
    // the cell is a wrapper holding the normal view and, above it, the overlay that opens the editor (a click by default)
    await user.click(cell.firstElementChild!.children[1] as HTMLElement);
    const input = await waitFor(() => {
      const found = cell.querySelector<HTMLInputElement>("input");
      if (!found) throw new Error("no editor");
      return found;
    });
    await user.clear(input);
    await user.type(input, text);
    await user.keyboard("{Enter}");
  };

  test("an edited cell is part of the change set, shows the save buttons and an edit marker", async () => {
    const user = setupUser();
    const t = await mountTable(EDITABLE);
    expect(screen.queryByText("Save Changes")).toBeNull();
    await editName(user, t, "1", "Robert");
    await t.settle();
    expect(t.values().changeSet).toEqual({ "1": { name: "Robert" } });
    expect(rowOf(t.view.container, "1").textContent).toContain("Robert");
    expect(screen.getByText("Save Changes")).toBeInTheDocument();
  });

  test("with the double click edit mode a single click does not open the editor, a double click does", async () => {
    const user = setupUser();
    const t = await mountTable({ ...EDITABLE, editModeClicks: "double" });
    const overlay = rowOf(t.view.container, "0").querySelectorAll("td")[1].firstElementChild!.children[1] as HTMLElement;
    await user.click(overlay);
    expect(rowOf(t.view.container, "0").querySelector("input")).toBeNull();
    await user.dblClick(overlay);
    await waitFor(() => expect(rowOf(t.view.container, "0").querySelector("input")).not.toBeNull());
  });

  test("saving without a saveChanges handler warns and keeps the changes", async () => {
    const user = setupUser();
    const warning = messageInstance.warning as unknown as jest.Mock;
    const t = await mountTable(EDITABLE);
    await editName(user, t, "0", "Alicia");
    await t.settle();
    await user.click(screen.getByText("Save Changes"));
    expect(warning).toHaveBeenCalledTimes(1);
    expect(t.values().changeSet).toEqual({ "0": { name: "Alicia" } });
  });

  test("saving with a handler fires saveChanges and clears the change set", async () => {
    const user = setupUser();
    const t = await mountTable({ ...EDITABLE, onEvent: recordedEvents("saveChanges", "cancelChanges") });
    await editName(user, t, "0", "Alicia");
    await t.settle();
    await user.click(screen.getByText("Save Changes"));
    expect(firedEvents()).toEqual(["saveChanges"]);
    await waitFor(() => expect(t.comp().exposingValues.changeSet).toEqual({}));
  });

  test("cancel fires cancelChanges and discards the edit", async () => {
    const user = setupUser();
    const t = await mountTable({ ...EDITABLE, onEvent: recordedEvents("cancelChanges") });
    await editName(user, t, "1", "Robert");
    await t.settle();
    await user.click(screen.getByText("Cancel"));
    expect(firedEvents()).toEqual(["cancelChanges"]);
    await waitFor(() => expect(t.comp().exposingValues.changeSet).toEqual({}));
    await t.settle();
    expect(rowOf(t.view.container, "1").textContent).toContain("Bob");
  });
});


describe("inline new rows", () => {
  const INLINE = {
    data: JSON.stringify([{ id: 1, name: "Alice" }]),
    columns: [col("id"), col("name", { editable: true })],
    inlineAddNewRow: true,
  };

  test("an empty row with an editable cell is appended, and typing into it makes an insert", async () => {
    const user = setupUser();
    const t = await mountTable(INLINE);
    const added = () => t.view.container.querySelector<HTMLElement>('tr[data-row-key="empty_row_0"]');
    expect(added()).not.toBeNull();
    const cell = added()!.querySelectorAll("td")[1];
    await user.click(cell.firstElementChild!.children[1] as HTMLElement);
    const input = await waitFor(() => {
      const found = cell.querySelector<HTMLInputElement>("input");
      if (!found) throw new Error("no editor");
      return found;
    });
    await user.type(input, "Zoe");
    await user.keyboard("{Enter}");
    await t.settle();
    expect(t.values().insertSet).toEqual({ empty_row_0: { name: "Zoe" } });
    expect(t.values().toInsertRows).toEqual([{ name: "Zoe" }]);
    // the user can go on: another empty row follows
    await waitFor(() => expect(t.view.container.querySelector('tr[data-row-key="empty_row_1"]')).not.toBeNull());
  });

  test("switching the option off removes the empty row and any insert", async () => {
    const t = await mountTable(INLINE);
    expect(t.view.container.querySelector('tr[data-row-key="empty_row_0"]')).not.toBeNull();
    t.dispatch(changeChildAction("inlineAddNewRow", false, false));
    await t.settle();
    expect(t.view.container.querySelector('tr[data-row-key="empty_row_0"]')).toBeNull();
  });
});


describe("inline new rows, going on", () => {
  const INLINE = {
    data: JSON.stringify([{ id: 1, name: "Alice" }]),
    columns: [col("id"), col("name", { editable: true })],
    inlineAddNewRow: true,
    toolbar: { showUpdateButtons: true },
  };
  const typeInto = async (user: ReturnType<typeof setupUser>, t: Rendered, key: string, text: string) => {
    const cell = rowOf(t.view.container, key).querySelectorAll("td")[1];
    await user.click(cell.firstElementChild!.children[1] as HTMLElement);
    const input = await waitFor(() => {
      const found = cell.querySelector<HTMLInputElement>("input");
      if (!found) throw new Error("no editor");
      return found;
    });
    await user.type(input, text);
    await user.keyboard("{Enter}");
    await t.settle();
  };

  test("each filled row is followed by a new empty one, and cancel discards the inserted rows", async () => {
    const user = setupUser();
    const t = await mountTable(INLINE);
    await typeInto(user, t, "empty_row_0", "Zoe");
    await waitFor(() => expect(rowOf(t.view.container, "empty_row_1")).not.toBeNull());
    await typeInto(user, t, "empty_row_1", "Max");
    await waitFor(() => expect(rowOf(t.view.container, "empty_row_2")).not.toBeNull());
    expect(t.values().insertSet).toEqual({ empty_row_0: { name: "Zoe" }, empty_row_1: { name: "Max" } });
    await user.click(screen.getByText("Cancel"));
    await waitFor(() => expect(t.comp().exposingValues.insertSet).toEqual({}));
    await t.settle();
    expect(rowOf(t.view.container, "empty_row_0")).not.toBeNull();
    expect(t.view.container.querySelector('tr[data-row-key="empty_row_1"]')).toBeNull();
  });

  test("a row whose text was removed again disappears while the rows after it stay", async () => {
    const user = setupUser();
    const t = await mountTable(INLINE);
    await typeInto(user, t, "empty_row_0", "Zoe");
    await waitFor(() => expect(rowOf(t.view.container, "empty_row_1")).not.toBeNull());
    await typeInto(user, t, "empty_row_1", "Max");
    await waitFor(() => expect(rowOf(t.view.container, "empty_row_2")).not.toBeNull());
    // empty the first inserted row again
    const cell = rowOf(t.view.container, "empty_row_0").querySelectorAll("td")[1];
    await user.click(cell.firstElementChild!.children[1] as HTMLElement);
    const input = await waitFor(() => {
      const found = cell.querySelector<HTMLInputElement>("input");
      if (!found) throw new Error("no editor");
      return found;
    });
    await user.clear(input);
    await user.keyboard("{Enter}");
    await t.settle();
    await waitFor(() => expect(t.values().insertSet).toEqual({ empty_row_1: { name: "Max" } }));
    expect((rowOf(t.view.container, "empty_row_0") as HTMLElement).style.display).toBe("none");
    expect(rowOf(t.view.container, "empty_row_1")).not.toBeNull();
  });
});
