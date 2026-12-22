import "@testing-library/jest-dom";
import { restoreAllLocalStorage } from "test/queries/queries.test.helpers";
import { screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { QueryContext } from "util/context/QueryContext";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { FilterComp, OptionalFilterComp } from "./FilterComp";

const COLD_RENDER_TIMEOUT_MS = 20000;
// mounting a column dropdown writes its sort preference to localStorage: put the previous contents back after every test
beforeEach(() => {
  restoreAllLocalStorage();
});

const DATASOURCE_ID = "ds-1";
const TABLE = "orders";
const STRUCTURE = { [DATASOURCE_ID]: [{ name: TABLE, type: "TABLE", keys: [], columns: [{ name: "id" }, { name: "status" }] }] };
const CONDITIONS = ["=", "!=", ">", "<", ">=", "<=", "IS", "IS NOT", "IN", "NOT IN"];

function renderFilter(Filter: typeof FilterComp | typeof OptionalFilterComp, value?: unknown) {
  const { store } = createTestStore({ preloadedState: { entities: { datasource: { structure: STRUCTURE } } } as any });
  const rendered = renderControl(Filter as any, value, (comp: any) => comp.propertyView({ table: TABLE }), {
    wrap: (tree) => (
      <Provider store={store}>
        <QueryContext.Provider value={{ datasourceId: DATASOURCE_ID }}>{tree}</QueryContext.Provider>
      </Provider>
    ),
  });
  return { ...rendered, user: setupUser() } as typeof rendered & { user: ReturnType<typeof setupUser>; comp: () => any };
}

describe("the filter rules of a GUI query", () => {
  test("a required filter starts with one empty rule, an optional one with none", () => {
    expect(new FilterComp({ dispatch: () => undefined } as any).toJsonValue()).toEqual([{ column: "", condition: "=", value: "" }]);
    expect(new OptionalFilterComp({ dispatch: () => undefined } as any).toJsonValue()).toEqual([]);
  });

  test("give the values of the expressions of every rule's value to the run", () => {
    const comp = evalAndReduce(
      new FilterComp({
        dispatch: () => undefined,
        value: [{ column: "id", condition: "=", value: "{{ a }}" }, { column: "status", condition: "IN", value: "{{ b }}" }],
      } as any)
    );

    expect(Object.keys(comp.getView()).map((key) => key.trim())).toEqual(["a", "b"]);
  });

  test(
    "a rule is a column, a condition and a value; the condition is chosen among the ten SQL comparisons",
    async () => {
      const { user, comp } = renderFilter(FilterComp, [{ column: "id", condition: "=", value: "1" }]);
      await findCodeEditors(1);
      expect(screen.getByText("id", { selector: ".ant-select-selection-item *, .ant-select-selection-item" })).toBeInTheDocument();

      await user.click(screen.getByText("=", { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select-selector") as HTMLElement);
      await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));
      expect(Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent)).toEqual(CONDITIONS);
      await user.click(Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === "IS NOT") as HTMLElement);

      await waitFor(() => expect(comp().toJsonValue()[0].condition).toBe("IS NOT"));
      expect(comp().toJsonValue()[0].column).toBe("id");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "rules are added with the add button; the last rule of a required filter cannot be deleted, the others can",
    async () => {
      const { user, comp } = renderFilter(FilterComp, [{ column: "id", condition: "=", value: "1" }]);
      await findCodeEditors(1);

      await user.click(screen.getAllByText("icon-recycle-bin.svg")[0]);
      expect(comp().toJsonValue()).toHaveLength(1);

      await user.click(screen.getByRole("button", { name: /Add$/ }));
      await waitFor(() => expect(comp().toJsonValue()).toHaveLength(2));
      await user.click(screen.getAllByText("icon-recycle-bin.svg")[0]);

      await waitFor(() => expect(comp().toJsonValue()).toHaveLength(1));
      expect(comp().toJsonValue()[0].column).toBe("");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "every rule of an optional filter can be deleted, down to none",
    async () => {
      const { user, comp } = renderFilter(OptionalFilterComp, [{ column: "id", condition: "=", value: "1" }]);
      await findCodeEditors(1);

      await user.click(screen.getAllByText("icon-recycle-bin.svg")[0]);

      await waitFor(() => expect(comp().toJsonValue()).toEqual([]));
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
