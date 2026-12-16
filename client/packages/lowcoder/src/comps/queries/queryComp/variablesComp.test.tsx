import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { queryDsl, renderPanel, tab } from "test/queries/queryPanel.test.helpers";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const LOG = "[variablesComp]";
const COLD_RENDER_TIMEOUT_MS = 20000;

const variablesOf = (query: () => { children: { variables: { toJsonValue(): unknown } } }) => query().children.variables.toJsonValue() as { key: string; value: string }[];

async function openVariables(variables: { key: string; value: string }[], extraQueries: unknown[] = []) {
  const rendered = await renderPanel({ queries: [queryDsl({ variables }), ...extraQueries] });
  await rendered.user.click(tab(trans("query.variablesTab")));
  await screen.findByDisplayValue(variables[0].key);
  return rendered;
}

describe("the variables of a query", () => {
  test(
    "a new variable is named by the editor's name generator and starts empty",
    async () => {
      const { user, query } = await openVariables([{ key: "variable1", value: "a" }]);

      await user.click(screen.getByRole("button", { name: /Add$/ }));

      await waitFor(() => expect(variablesOf(query)).toHaveLength(2));
      console.log(LOG, "variables", JSON.stringify(variablesOf(query)));
      expect(variablesOf(query)[1].key).toBe("variable2");
      // the empty value is the default, which the saved form leaves out
      expect(variablesOf(query)[1].value ?? "").toBe("");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a variable is deleted from its row",
    async () => {
      const { user, query } = await openVariables([{ key: "first", value: "a" }, { key: "second", value: "b" }]);

      await user.click(screen.getAllByText("icon-recycle-bin.svg")[0]);

      await waitFor(() => expect(variablesOf(query)).toEqual([{ key: "second", value: "b" }]));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "leaving the name field with a new name renames the variable",
    async () => {
      const { user, query } = await openVariables([{ key: "first", value: "a" }]);
      const field = screen.getByDisplayValue("first");

      await user.clear(field);
      await user.type(field, "renamed");
      fireEvent.blur(field);

      await waitFor(() => expect(variablesOf(query)[0].key).toBe("renamed"));
      expect(variablesOf(query)[0].value).toBe("a");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "pressing Enter in the name field renames it too",
    async () => {
      const { user, query } = await openVariables([{ key: "first", value: "a" }]);
      const field = screen.getByDisplayValue("first");

      await user.clear(field);
      await user.type(field, "entered{Enter}");

      await waitFor(() => expect(variablesOf(query)[0].key).toBe("entered"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a name that another query's variable already has is refused: the variable keeps its name",
    async () => {
      const { user, query } = await openVariables([{ key: "first", value: "a" }], [queryDsl({ variables: [{ key: "taken", value: "x" }] }, "other")]);
      const field = screen.getByDisplayValue("first");

      await user.clear(field);
      await user.type(field, "taken");
      fireEvent.blur(field);

      await waitFor(() => expect(screen.getByText(trans("comp.nameExists", { name: "taken" }))).toBeInTheDocument());
      expect(variablesOf(query)[0].key).toBe("first");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "blurring the field without a change does not rename anything",
    async () => {
      const { user, query } = await openVariables([{ key: "first", value: "a" }]);

      await user.click(screen.getByDisplayValue("first"));
      await user.tab();

      expect(variablesOf(query)).toEqual([{ key: "first", value: "a" }]);
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
