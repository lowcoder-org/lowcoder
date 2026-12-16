import "@testing-library/jest-dom";
import { screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { GraphqlQuery, VariablesControl } from "./graphqlQuery";

const LOG = "[graphqlQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";
const ANSWER = { success: true, code: 1, message: "", data: { items: [] }, runTime: 1, queryCode: QUERY_EXECUTION_OK };

describe("the request of a GraphQL query", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("sends the values of the expressions of the variables, the headers, the parameters, the path and the query", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    const comp = evalAndReduce(
      new GraphqlQuery({
        dispatch: () => undefined,
        value: {
          path: "/graphql/{{ version }}",
          body: "query { items(first: {{ first }}) { id } }",
          variables: [{ key: "first", value: "{{ first }}" }],
          headers: [{ key: "Authorization", value: "Bearer {{ token }}" }],
          params: [{ key: "trace", value: "{{ trace }}" }],
        },
      } as any)
    );

    const result = await comp.getView()({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", version: "v2", first: 10, token: "t0k", trace: true },
      variables: {},
      timeout: timeoutControl(1000),
    } as any);

    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    console.log(LOG, "params", JSON.stringify(params));
    expect(result).toMatchObject({ success: true, data: { items: [] } });
    expect(params.map((p) => [p.key.trim(), p.value]).sort()).toEqual(
      [
        ["version", "v2"],
        ["first", 10],
        ["first", 10],
        ["token", "t0k"],
        ["trace", true],
      ].sort()
    );
  });
});

describe("the variables of a GraphQL query", () => {
  test("a variable row is its name and a value that may be an expression; only the value takes part in a request", () => {
    const variables = evalAndReduce(
      new VariablesControl({
        dispatch: () => undefined,
        value: [{ key: "id", value: "{{ row.id }}" }, { key: "plain", value: 5 }],
      } as any)
    );

    expect(variables.getQueryParams().map((p) => p.key)).toEqual([" row.id "]);
  });
});

describe("the property view of a GraphQL query", () => {
  function renderGraphql(value: Record<string, unknown> = {}, compName: string | null = "graphql1") {
    const { store } = createTestStore();
    const rendered = renderControl(GraphqlQuery, value, (comp) => comp.propertyView({ datasourceId: "" }), {
      // no name at all (a default parameter would replace `undefined`)
      compName: compName ?? undefined,
      wrap: (tree) => <Provider store={store}>{tree}</Provider>,
    });
    return { ...rendered, user: setupUser() };
  }

  test(
    "shows the URL, the query, the variables, the parameters and the headers",
    async () => {
      renderGraphql();

      for (const label of ["URL", "Query", "Variables", "Parameters", "Headers"]) {
        expect(screen.getByText(label)).toBeInTheDocument();
      }
      await findCodeEditors(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a variable is added with the add button and its name is typed into the field",
    async () => {
      const { user, comp } = renderGraphql({ variables: [{ key: "first", value: "1" }] });
      await screen.findByDisplayValue("first");
      // the block of the "Variables" label is the nearest ancestor that holds an add button
      let block: HTMLElement | null = screen.getByText("Variables");
      while (block && !block.querySelector("button")) {
        block = block.parentElement;
      }

      await user.click(within(block as HTMLElement).getByRole("button", { name: /Add$/ }));

      await waitFor(() => expect(comp().children.variables.toJsonValue()).toHaveLength(2));
      const [nameField] = screen.getAllByPlaceholderText("name");
      await user.clear(nameField);
      await user.type(nameField, "after");
      await waitFor(() => expect((comp().children.variables.toJsonValue() as { key: string }[])[0].key).toBe("after"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a variable is removed with the bin of its row",
    async () => {
      const { user, comp } = renderGraphql({ variables: [{ key: "first", value: "1" }, { key: "second", value: "2" }] });
      await screen.findByDisplayValue("first");
      let block: HTMLElement | null = screen.getByText("Variables");
      while (block && !block.querySelector("button")) {
        block = block.parentElement;
      }

      await user.click(within(block as HTMLElement).getAllByText("icon-recycle-bin.svg")[0]);

      await waitFor(() => expect(comp().children.variables.toJsonValue()).toHaveLength(1));
      expect((comp().children.variables.toJsonValue() as { key: string }[])[0].key).toBe("second");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "is drawn for a query that has no name yet",
    async () => {
      renderGraphql({}, null);

      expect(screen.getByText("Query")).toBeInTheDocument();
      await findCodeEditors(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
