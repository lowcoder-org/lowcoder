import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { trans } from "i18n";
import { renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { QueryContext } from "util/context/QueryContext";
import { TableNameComp } from "./tableNameComp";

const COLD_RENDER_TIMEOUT_MS = 20000;
const DATASOURCE_ID = "ds-1";
const table = (name: string) => ({ name, type: "TABLE", keys: [], columns: [] });

function renderTable(value: string, structure: Record<string, unknown[]> = { [DATASOURCE_ID]: [table("users"), table("orders")] }) {
  const { store } = createTestStore({ preloadedState: { entities: { datasource: { structure } } } as any });
  const rendered = renderControl(TableNameComp, value, (comp) => comp.getPropertyView(), {
    wrap: (tree) => (
      <Provider store={store}>
        <QueryContext.Provider value={{ datasourceId: DATASOURCE_ID }}>{tree}</QueryContext.Provider>
      </Provider>
    ),
  });
  return { ...rendered, user: setupUser() };
}

const optionNamed = (text: string) => {
  const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === text);
  if (!found) {
    throw new Error(`no option ${text}`);
  }
  return found;
};
const open = async (user: ReturnType<typeof setupUser>) => {
  await user.click(document.querySelector(".ant-select-selector") as HTMLElement);
  await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));
};

describe("the table name of a GUI query", () => {
  test(
    "offers the tables of the data source under the table label",
    async () => {
      const { user } = renderTable("");
      expect(screen.getByText(trans("sqlQuery.table"))).toBeInTheDocument();

      await open(user);

      expect(Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent)).toEqual(["users", "orders"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing a table sets the name, and clearing it empties the name",
    async () => {
      const { user, comp } = renderTable("users");
      await open(user);

      await user.click(optionNamed("orders"));

      await waitFor(() => expect(comp().getView()).toBe("orders"));
      await user.hover(document.querySelector(".ant-select") as HTMLElement);
      await user.click(document.querySelector(".ant-select-clear") as HTMLElement);
      await waitFor(() => expect(comp().getView()).toBeFalsy());
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "offers no table when the data source has no structure",
    async () => {
      const { user } = renderTable("", {});

      await user.click(document.querySelector(".ant-select-selector") as HTMLElement);

      expect(document.querySelectorAll(".ant-select-item-option")).toHaveLength(0);
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
