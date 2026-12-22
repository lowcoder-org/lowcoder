import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { InputChangeSet } from "./inputChangeSet";

const LOG = "[InputChangeSet]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const ADD_BUTTON = /Add$/;
const DELETE_ICON = "icon-recycle-bin.svg";
const TWO_ROWS = {
  compType: "KEY_VALUE_PAIRS",
  comp: [
    { column: "name", value: "{{form.name}}" },
    { column: "age", value: "{{form.age}}" },
  ],
};

const rows = (comp: InstanceType<typeof InputChangeSet>) => (comp.toJsonValue() as { comp: { column: string; value: string }[] }).comp;
const renderRows = (value: unknown) =>
  renderControl(InputChangeSet, value, (comp) => comp.propertyView({ label: "Changes" }), { compName: "query1" });

describe("the key-value rows of a change set", () => {
  test(
    "give the {{ }} expressions of every row to the run",
    () => {
      const { comp } = renderRows(TWO_ROWS);

      const view = comp().children.comp.getView() as Record<string, unknown>;
      console.log(LOG, "expressions of the rows", Object.keys(view));
      expect(Object.keys(view)).toEqual(["form.name", "form.age"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "draw one field input and one value editor per row",
    async () => {
      renderRows(TWO_ROWS);

      await findCodeEditors(2);
      const fields = screen.getAllByPlaceholderText("field") as HTMLInputElement[];
      expect(fields.map((field) => field.value)).toEqual(["name", "age"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "get a new empty row when Add is pressed",
    async () => {
      const user = setupUser();
      const { comp } = renderRows(TWO_ROWS);
      await findCodeEditors(2);

      await user.click(screen.getByText(ADD_BUTTON));

      await waitFor(() => expect(rows(comp())).toHaveLength(3));
      expect(rows(comp()).slice(0, 2).map((row) => row.column)).toEqual(["name", "age"]);
      expect(rows(comp())[2].column).toBe("");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "lose the row whose bin is pressed",
    async () => {
      const user = setupUser();
      const { comp } = renderRows(TWO_ROWS);
      await findCodeEditors(2);

      await user.click(screen.getAllByText(DELETE_ICON)[0]);

      await waitFor(() => expect(rows(comp())).toHaveLength(1));
      expect(rows(comp())[0].column).toBe("age");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "keep the last row: its bin does nothing",
    async () => {
      const user = setupUser();
      const { comp } = renderRows({ compType: "KEY_VALUE_PAIRS", comp: [{ column: "only", value: "1" }] });
      await findCodeEditors(1);

      await user.click(screen.getByText(DELETE_ICON));

      expect(rows(comp())).toHaveLength(1);
      expect(screen.getByPlaceholderText("field")).toHaveValue("only");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "take the column the user types into the field of a row",
    async () => {
      const user = setupUser();
      const { comp } = renderRows({ compType: "KEY_VALUE_PAIRS", comp: [{ column: "", value: "1" }] });
      await findCodeEditors(1);

      await user.type(screen.getByPlaceholderText("field"), "nick");

      await waitFor(() => expect(rows(comp())[0].column).toBe("nick"));
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
