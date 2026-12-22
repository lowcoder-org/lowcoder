import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { customAction } from "lowcoder-core";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { LibraryQuery } from "./libraryQuery";

const LOG = "[libraryQuery.view]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const QUERY_ID = "lib-1";
const OTHER_QUERY_ID = "lib-2";
const RECORD_ID = "rec-7";
const EXECUTE_URL = "query/execute";

const meta = (id: string, name: string, records: { id: string; tag: string }[] = []) => ({
  libraryQueryMetaView: { id, name, datasourceType: "js" },
  recordMetaViewList: records.map((record) => ({ ...record, datasourceType: "js" })),
});

const jsDsl = (inputs: { name: string; description: string }[] = [], script = "return base") => ({
  query: { compType: "js", comp: { script } },
  inputs,
});

type Fixture = {
  value?: Record<string, unknown>;
  dropdown?: Record<string, unknown>;
  records?: Record<string, Record<string, unknown>>;
};

function renderLibrary({ value = {}, dropdown = {}, records = {} }: Fixture = {}) {
  const { store } = createTestStore({
    preloadedState: { entities: { queryLibrary: { queryLibraryDropdownInfo: dropdown, queryLibraryRecordsDSL: records } } } as any,
  });
  const dispatched: any[] = [];
  const originalDispatch = store.dispatch;
  const dispatchSpy = jest.spyOn(store, "dispatch").mockImplementation(((action: any) => {
    dispatched.push(action);
    return originalDispatch(action);
  }) as any);
  registerRestorer(() => dispatchSpy.mockRestore());
  const rendered = renderControl(LibraryQuery, { libraryQueryId: "", libraryQueryRecordId: "latest", libraryQueryDSL: null, inputs: {}, ...value }, (comp) => comp.getPropertyView(), {
    wrap: (tree) => <Provider store={store}>{tree}</Provider>,
  });
  // the panel's first effect dispatches before the host of `renderControl` has subscribed to changes: one no-op change shows it
  rendered.dispatch(rendered.comp().changeChildAction("error", ""));
  const fetches = () => dispatched.filter((action) => action.type === ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_INIT);
  return { ...rendered, store, fetches, user: setupUser() };
}

const select = (shown: string | RegExp) => screen.getByText(shown, { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select") as HTMLElement;
async function pick(user: ReturnType<typeof setupUser>, shown: string | RegExp, option: string) {
  await user.click(select(shown).querySelector(".ant-select-selector") as HTMLElement);
  await user.click(
    await waitFor(() => {
      const el = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent?.endsWith(option));
      if (!el) {
        throw new Error(`no option ${option}`);
      }
      return el;
    })
  );
}

describe("the property view of a query from the query library", () => {
  test(
    "asks the library for the chosen query and version, and waits with a spinner",
    async () => {
      const { fetches } = renderLibrary({
        value: { libraryQueryId: QUERY_ID },
        dropdown: { [QUERY_ID]: meta(QUERY_ID, "Orders") },
      });

      await waitFor(() => expect(fetches()).toHaveLength(1));
      expect(fetches()[0].payload).toMatchObject({ libraryQueryId: QUERY_ID, libraryQueryRecordId: "latest" });
      expect(document.querySelector(".ant-spin")).not.toBeNull();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "takes the first query of the library when none is chosen yet",
    async () => {
      const { comp } = renderLibrary({ dropdown: { [QUERY_ID]: meta(QUERY_ID, "Orders"), [OTHER_QUERY_ID]: meta(OTHER_QUERY_ID, "Users") } });

      await waitFor(() => expect(comp().children.libraryQueryId.getView()).toBe(QUERY_ID));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "does not ask for anything when there is no query to choose",
    async () => {
      const { fetches, comp } = renderLibrary();

      expect(await screen.findByText(trans("queryLibrary.chooseQuery"))).toBeInTheDocument();
      expect(fetches()).toHaveLength(0);
      expect(comp().children.libraryQueryId.getView()).toBe("");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "shows the error the library gave for the query instead of the spinner",
    async () => {
      const { fetches } = renderLibrary({ value: { libraryQueryId: QUERY_ID }, dropdown: { [QUERY_ID]: meta(QUERY_ID, "Orders") } });
      await waitFor(() => expect(fetches()).toHaveLength(1));

      fetches()[0].onErrorCallback({ message: "record not found" });

      expect(await screen.findByText("record not found")).toBeInTheDocument();
      expect(document.querySelector(".ant-spin")).toBeNull();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "once the library answers, the inputs of the query are listed with their descriptions as tooltips",
    async () => {
      const { comp } = renderLibrary({
        value: { libraryQueryId: QUERY_ID },
        dropdown: { [QUERY_ID]: meta(QUERY_ID, "Orders") },
        records: { [QUERY_ID]: { latest: jsDsl([{ name: "base", description: "the base value" }, { name: "limit", description: "" }]) } },
      });

      expect(await screen.findByText("base")).toBeInTheDocument();
      expect(screen.getByText("limit")).toBeInTheDocument();
      await waitFor(() => expect((comp() as any).isReady).toBe(true));
      expect(Object.keys(comp().children.inputs.children)).toEqual(["base", "limit"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a query without inputs says so",
    async () => {
      renderLibrary({
        value: { libraryQueryId: QUERY_ID },
        dropdown: { [QUERY_ID]: meta(QUERY_ID, "Orders") },
        records: { [QUERY_ID]: { latest: jsDsl([]) } },
      });

      expect(await screen.findByText(trans("queryLibrary.noInput"))).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing another query resets the loaded definition and asks for the new one",
    async () => {
      const { user, comp, fetches } = renderLibrary({
        value: { libraryQueryId: QUERY_ID },
        dropdown: { [QUERY_ID]: meta(QUERY_ID, "Orders"), [OTHER_QUERY_ID]: meta(OTHER_QUERY_ID, "Users") },
        records: { [QUERY_ID]: { latest: jsDsl() } },
      });
      // a definition is loaded before the other query is chosen: only then does the reset mean something
      await waitFor(() => expect(comp().children.libraryQueryDSL.getView()).not.toBeNull());

      await pick(user, "Orders", "Users");

      await waitFor(() => expect(comp().children.libraryQueryId.getView()).toBe(OTHER_QUERY_ID));
      expect(comp().children.libraryQueryDSL.getView()).toBeNull();
      await waitFor(() => expect(fetches().map((a) => a.payload.libraryQueryId)).toEqual([QUERY_ID, OTHER_QUERY_ID]));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the versions of the chosen query are offered after Latest, and choosing one asks for that version",
    async () => {
      const { user, comp, fetches } = renderLibrary({
        value: { libraryQueryId: QUERY_ID },
        dropdown: { [QUERY_ID]: meta(QUERY_ID, "Orders", [{ id: RECORD_ID, tag: "v1.0" }]) },
        records: { [QUERY_ID]: { latest: jsDsl() } },
      });
      await waitFor(() => expect(comp().children.libraryQueryDSL.getView()).not.toBeNull());

      await pick(user, trans("queryLibrary.latest"), "v1.0");

      await waitFor(() => expect(comp().children.libraryQueryRecordId.getView()).toBe(RECORD_ID));
      expect(comp().children.libraryQueryDSL.getView()).toBeNull();
      await waitFor(() => expect(fetches().map((a) => a.payload.libraryQueryRecordId)).toEqual(["latest", RECORD_ID]));
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the definition of a library query arriving", () => {
  const withDefinition = (dsl: unknown) => {
    const comp = new LibraryQuery({ dispatch: () => undefined, value: { libraryQueryId: QUERY_ID, inputs: { stale: "x" } } as any });
    return comp.reduce(customAction({ type: "queryLibraryUpdate", dsl }, true)) as InstanceType<typeof LibraryQuery>;
  };

  test("a JavaScript definition is kept, and its inputs replace the old ones", () => {
    const comp = withDefinition(jsDsl([{ name: "base", description: "" }]));

    expect((comp as any).isReady).toBe(true);
    expect(comp.children.libraryQueryDSL.getView()).toMatchObject({ query: { compType: "js" } });
    expect(Object.keys(comp.children.inputs.children)).toEqual(["base"]);
  });

  test("a definition of another kind of query is not kept, but its inputs are", () => {
    const comp = withDefinition({ query: { compType: "mysql", comp: {} }, inputs: [{ name: "id", description: "" }] });

    expect(comp.children.libraryQueryDSL.getView()).toBeNull();
    expect(Object.keys(comp.children.inputs.children)).toEqual(["id"]);
  });

  test("a missing definition clears the query and its inputs", () => {
    const comp = withDefinition(undefined);

    expect(comp.children.libraryQueryDSL.getView()).toBeNull();
    expect(Object.keys(comp.children.inputs.children)).toEqual([]);
    expect((comp as any).isReady).toBe(true);
  });

  test("until a definition has arrived, the saved inputs are kept as they were saved", () => {
    const saved = { libraryQueryId: QUERY_ID, libraryQueryRecordId: "latest", libraryQueryDSL: null, inputs: { base: "{{ x }}" } };
    const comp = new LibraryQuery({ dispatch: () => undefined, value: saved as any });

    expect(comp.toJsonValue().inputs).toEqual({ base: "{{ x }}" });
  });
});

describe("running a library query", () => {
  const script = "return base";
  const input = (text: string) => ({ libraryQueryDSL: { query: { compType: "js", comp: { script } } }, inputs: { base: text } });
  const run = (value: Record<string, unknown>, args: Record<string, unknown> = {}) =>
    evalAndReduce(new LibraryQuery({ dispatch: () => undefined, value: value as any }))
      .getView()({ args } as any) as Promise<{ success: boolean; data: unknown }>;

  test("a plain input is handed to the script as it is typed", async () => {
    expect((await run(input("plain"))).data).toBe("plain");
  });

  test("a {{ path }} that the run's arguments hold is replaced by their value", async () => {
    const result = await run(input("{{user.name}}"), { user: { name: "Ann" } });

    console.log(LOG, "result", JSON.stringify(result));
    expect(result.data).toBe("Ann");
  });

  test("an expression the arguments cannot answer keeps the value it evaluates to", async () => {
    expect((await run(input("{{ 20 + 22 }}"))).data).toBe(42);
  });

  test("a path the arguments do not hold keeps its expression", async () => {
    const result = await run(input("{{user.name}}"), { other: 1 });

    expect(result.success).toBe(true);
    expect(result.data).not.toBe("Ann");
  });

  test("a query of another kind is executed by the server with the values of its inputs", async () => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: [1], runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(
      new LibraryQuery({
        dispatch: () => undefined,
        value: { libraryQueryDSL: { query: { compType: "mysql", comp: {} } }, inputs: { id: "{{ rowId }}" } } as any,
      })
    );

    const result = await (comp.getView() as any)({
      queryId: QUERY_ID,
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", rowId: 9 },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true, data: [1] });
    expect((api.callsTo("post", EXECUTE_URL)[0].body as any).params).toEqual([{ key: "id", value: 9 }]);
  });
});
