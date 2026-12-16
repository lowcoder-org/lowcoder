import "@testing-library/jest-dom";
import { restoreAllLocalStorage } from "test/queries/queries.test.helpers";
import { screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { QueryContext } from "util/context/QueryContext";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { ChangeSetComp } from "./changeSetComp";

const COLD_RENDER_TIMEOUT_MS = 20000;
// mounting a column dropdown writes its sort preference to localStorage: put the previous contents back after every test
beforeEach(() => {
  restoreAllLocalStorage();
});

const DATASOURCE_ID = "ds-1";
const TABLE = "orders";
const LABEL = "Insert List";
const STRUCTURE = { [DATASOURCE_ID]: [{ name: TABLE, type: "TABLE", keys: [], columns: [{ name: "id" }, { name: "status" }] }] };

function renderChangeSet(value: unknown) {
  const { store } = createTestStore({ preloadedState: { entities: { datasource: { structure: STRUCTURE } } } as any });
  const rendered = renderControl(ChangeSetComp as any, value, (comp: any) => comp.propertyView({ table: TABLE, label: LABEL, tooltip: "tip" }), {
    wrap: (tree) => (
      <Provider store={store}>
        <QueryContext.Provider value={{ datasourceId: DATASOURCE_ID }}>{tree}</QueryContext.Provider>
      </Provider>
    ),
  });
  return { ...rendered, user: setupUser() } as typeof rendered & { user: ReturnType<typeof setupUser>; comp: () => any };
}

describe("the change set of a GUI query", () => {
  test("is a list of columns and values by default, with one empty row", () => {
    const comp = new (ChangeSetComp as any)({ dispatch: () => undefined } as any);

    expect(comp.toJsonValue()).toEqual({ compType: "KEY_VALUE_PAIRS", comp: [{ column: "", value: "" }] });
  });

  test("gives the values of the expressions of its rows to the run", () => {
    const comp = evalAndReduce(
      new (ChangeSetComp as any)({
        dispatch: () => undefined,
        value: { compType: "KEY_VALUE_PAIRS", comp: [{ column: "id", value: "{{ a }}" }, { column: "status", value: "{{ b }}" }] },
      })
    ) as any;

    expect(Object.keys(comp.children.comp.getView()).map((key) => key.trim())).toEqual(["a", "b"]);
  });

  test(
    "a list of rows is labelled, and its rows are added and deleted",
    async () => {
      const { user, comp } = renderChangeSet({ compType: "KEY_VALUE_PAIRS", comp: [{ column: "id", value: "1" }] });
      await findCodeEditors(1);
      expect(screen.getByText(LABEL)).toBeInTheDocument();
      expect(screen.getByText(trans("sqlQuery.keyValuePairs"))).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /Add$/ }));
      await waitFor(() => expect(comp().toJsonValue().comp).toHaveLength(2));
      await user.click(screen.getAllByText("icon-recycle-bin.svg")[0]);

      await waitFor(() => expect(comp().toJsonValue().comp).toEqual([{ column: "", value: "" }]));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "switching to an object hides the rows, and switching back brings the same rows again",
    async () => {
      const { user, comp } = renderChangeSet({ compType: "KEY_VALUE_PAIRS", comp: [{ column: "id", value: "1" }] });
      await findCodeEditors(1);

      await user.click(screen.getByText(trans("sqlQuery.object")));

      await waitFor(() => expect(comp().toJsonValue().compType).toBe("OBJECT"));
      expect(screen.queryByText("icon-recycle-bin.svg")).not.toBeInTheDocument();

      await user.click(screen.getByText(trans("sqlQuery.keyValuePairs")));

      await waitFor(() => expect(comp().toJsonValue().compType).toBe("KEY_VALUE_PAIRS"));
      expect(comp().toJsonValue().comp).toEqual([{ column: "id", value: "1" }]);
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
