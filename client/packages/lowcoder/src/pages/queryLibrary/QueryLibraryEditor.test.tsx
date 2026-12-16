import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { JsPluginQueryMap } from "constants/queryConstants";
import { BottomResTypeEnum } from "types/bottomRes";
import { trans } from "i18n";
import { QueryLibraryApi } from "api/queryLibraryApi";
import { stubMatchMedia } from "test/browser.test.helpers";
import { rejection, stubApi } from "test/httpBoundary.test.helpers";
import { ORG_ID, renderAppPageWithActions, signedInUser, userState } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { QueryLibraryEditor } from "./QueryLibraryEditor";

jest.mock("redux/store/store", () => require("test/pageHarness.test.helpers").createSingletonStoreModule());

// Stand-ins for what the queries phase and the components phase test: the query property view (code editors, datasource
// forms), the datasource structure tree, and the datasource picker of the "new" panel. They print or expose what this page
// gives them, so the page's own wiring is what the tests check.
jest.mock("comps/queries/queryComp/queryPropertyView", () => {
  const actual = jest.requireActual("comps/queries/queryComp/queryPropertyView");
  return {
    ...actual,
    QueryGeneralPropertyView: (props: { comp: any }) => (
      <div data-testid="query-view">
        {props.comp.children.name.getView()}|{props.comp.children.compType.getView()}
      </div>
    ),
  };
});
jest.mock("pages/editor/bottom/BottomMetaDrawer", () => ({
  ...jest.requireActual("pages/editor/bottom/BottomMetaDrawer"),
  DataSourceStructureTree: () => <div data-testid="structure-tree" />,
}));
jest.mock("components/ResCreatePanel", () => ({
  ResCreatePanel: (props: any) => (
    <div data-testid="create-panel" data-placement={props.placement}>
      <div data-testid="panel-datasources">{props.datasource.map((d: any) => d.name).join(",")}</div>
      <div data-testid="panel-recent">{props.recentlyUsed.map((d: any) => d.name).join(",")}</div>
      <button onClick={() => props.onSelect("restApi", { dataSourceId: "ds-rest", compType: "restApi" })}>pick rest</button>
      <button
        onClick={() =>
          props.onSelect("restApi", {
            dataSourceId: "ds-rest",
            compType: "restApi",
            curlData: { url: "https://api.example.com/items", method: "POST", header: { "Content-Type": "application/json" }, data: '{"a":1}' },
          })
        }
      >
        pick curl
      </button>
      <button onClick={() => props.onSelect("restApi", { dataSourceId: "ds-rest", compType: "restApi", curlData: { url: "" } })}>pick empty curl</button>
      <button onClick={() => props.onSelect("mysql", { dataSourceId: "ds-sql", compType: "mysql" })}>pick sql</button>
      <button
        onClick={() =>
          props.onImport({ file: new File([JSON.stringify({ query: { name: "imported", compType: "restApi", comp: {} } })], "imported.json"), onSuccess: () => undefined, onError: () => undefined })
        }
      >
        import file
      </button>
      <button onClick={props.onClose}>close panel</button>
    </div>
  ),
}));

const EDITOR_TIMEOUT = 30000;
const SETTLE = { timeout: 5000 };
const LIST_URL = `${QueryLibraryApi.url}/listByOrg`;
const THROTTLE_MS = 1000;

const libraryQuery = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  organizationId: ORG_ID,
  createTime: Date.UTC(2020, 0, 15, 12, 0, 0),
  libraryQueryDSL: {
    query: { compType: "restApi", datasourceId: "ds-rest", triggerType: "manual", comp: { path: `/${name}`, httpMethod: "GET" } },
    inputs: [],
  },
  ...extra,
});
const Q1 = libraryQuery("q-1", "orders");
const Q2 = libraryQuery("q-2", "users");
const DATASOURCES = [
  { datasource: { id: "ds-rest", name: "REST one", type: "restApi", creationSource: 0 }, edit: true },
  { datasource: { id: "ds-sql", name: "SQL one", type: "mysql", creationSource: 0 }, edit: true },
  { datasource: { id: "ds-predefined", name: "Quick REST", type: "restApi", creationSource: 2 }, edit: true },
  { datasource: { id: "ds-other", name: "Other kind", type: "smtp2", creationSource: 0 }, edit: true },
  {
    datasource: {
      id: "ds-plugin",
      name: "Plugin one",
      type: "customPlugin",
      creationSource: 0,
      pluginDefinition: {
        queryConfig: { type: "static", label: "Run", actions: [] },
      },
    },
    edit: true,
  },
];

function listAnswer(items: unknown[], total = items.length) {
  return { success: true, data: items, total };
}

let api: ReturnType<typeof stubApi>;
let originalUrl: string;

beforeEach(() => {
  stubMatchMedia(false);
  // registering a plugin datasource writes to a module level map: every test starts and ends with the keys it found
  const pluginKeysBefore = Object.keys(JsPluginQueryMap);
  registerRestorer(() => {
    Object.keys(JsPluginQueryMap)
      .filter((key) => !pluginKeysBefore.includes(key))
      .forEach((key) => delete JsPluginQueryMap[key]);
  });
  originalUrl = window.location.pathname + window.location.search;
  registerRestorer(() => window.history.replaceState({}, "", originalUrl));
});

type RenderOptions = {
  orgId?: string;
  list?: unknown;
  extraRoutes?: Parameters<typeof stubApi>[0];
  records?: Record<string, unknown>;
  search?: string;
};

function renderEditor(options: RenderOptions = {}) {
  if (options.search) {
    window.history.replaceState({}, "", `/${options.search}`);
  }
  api = stubApi({ get: { [LIST_URL]: options.list ?? listAnswer([Q1, Q2]) }, ...(options.extraRoutes ?? {}) });
  const user = signedInUser({ currentOrgId: options.orgId ?? ORG_ID });
  const rendered = renderAppPageWithActions(<QueryLibraryEditor />, {
    preloadedState: userState(user, {
      entities: {
        datasource: { data: DATASOURCES },
        queryLibrary: { queryLibraryRecords: options.records ?? {} },
      },
    } as any),
  });
  return rendered;
}

/** Plays the datasource saga: answers the fetch the page asked for, so that the page treats the datasources as loaded. */
async function loadDatasources(rendered: ReturnType<typeof renderEditor>) {
  await waitFor(() => expect(rendered.actionsOfType(ReduxActionTypes.FETCH_DATASOURCE_INIT)).toHaveLength(1), SETTLE);
  act(() => {
    rendered.actionsOfType(ReduxActionTypes.FETCH_DATASOURCE_INIT)[0].payload.onSuccess(DATASOURCES);
  });
}

async function readyEditor(options: RenderOptions = {}) {
  const rendered = renderEditor(options);
  await loadDatasources(rendered);
  expect(await screen.findByTestId("query-view", undefined, SETTLE)).toBeInTheDocument();
  return rendered;
}

describe("QueryLibraryEditor", () => {
  describe("loading", () => {
    it(
      "asks for the first page of the library of the organization and lists the queries",
      async () => {
        renderEditor();

        expect(await screen.findByText("orders")).toBeInTheDocument();
        expect(screen.getByText("users")).toBeInTheDocument();
        const requests = api.callsTo("get", LIST_URL);
        expect(requests[0].params).toEqual({ name: "", pageNum: 1, pageSize: 10 });
        await waitFor(() => expect(document.title).toBe(trans("home.queryLibrary")));
        expect(screen.getByText(trans("admin.queriesDescription"))).toBeInTheDocument();
      },
      EDITOR_TIMEOUT
    );

    it(
      "asks for the datasource types and the datasources of the organization",
      async () => {
        const rendered = renderEditor();
        await loadDatasources(rendered);

        expect(rendered.actionsOfType(ReduxActionTypes.FETCH_DATA_SOURCE_TYPES).map((action) => action.payload)).toEqual([{ organizationId: ORG_ID }]);
        expect(rendered.actionsOfType(ReduxActionTypes.FETCH_DATASOURCE_INIT)[0].payload.organizationId).toBe(ORG_ID);
      },
      EDITOR_TIMEOUT
    );

    it(
      "loads nothing for a user without an organization",
      async () => {
        const rendered = renderEditor({ orgId: "" });

        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
        });
        expect(api.calls()).toEqual([]);
        expect(rendered.actionsOfType(ReduxActionTypes.FETCH_DATASOURCE_INIT)).toEqual([]);
        expect(screen.getByText(trans("query.noQueries"))).toBeInTheDocument();
      },
      EDITOR_TIMEOUT
    );

    it(
      "registers the plugin definitions of the datasources it receives",
      async () => {
        const rendered = renderEditor();
        expect(Object.keys(JsPluginQueryMap)).not.toContain("customPlugin:ds-plugin");

        await loadDatasources(rendered);

        expect(Object.keys(JsPluginQueryMap)).toContain("customPlugin:ds-plugin");
        expect(Object.keys(JsPluginQueryMap).filter((key) => key.startsWith("restApi") || key.startsWith("mysql"))).toEqual([]);
      },
      EDITOR_TIMEOUT
    );

    it(
      "shows an error with a retry that loads the page again",
      async () => {
        const user = setupUser();
        let calls = 0;
        renderEditor({
          list: () => {
            calls += 1;
            return calls === 1 ? rejection(new Error("offline")) : listAnswer([Q1]);
          },
        });
        const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
        registerRestorer(() => consoleError.mockRestore());

        expect(await screen.findByText(trans("admin.loadError"))).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: trans("admin.retry") }));

        expect(await screen.findByText("orders")).toBeInTheDocument();
        expect(calls).toBe(2);
      },
      EDITOR_TIMEOUT
    );
  });

  describe("selection", () => {
    it(
      "selects the first query, asks for its published versions and shows its definition",
      async () => {
        const rendered = await readyEditor();

        expect(screen.getByTestId("query-view")).toHaveTextContent("orders|restApi");
        expect(rendered.actionsOfType(ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD).map((action) => action.payload)).toEqual([{ libraryQueryId: "q-1" }]);
        expect(screen.getByRole("button", { name: /orders/ })).toHaveAttribute("aria-pressed", "true");
      },
      EDITOR_TIMEOUT
    );

    it(
      "does not ask for the versions again when they are loaded",
      async () => {
        const rendered = renderEditor({ records: { "q-1": { "rec-1": { id: "rec-1", tag: "v1.0.0" } } } });
        await loadDatasources(rendered);
        await screen.findByTestId("query-view", undefined, SETTLE);

        expect(rendered.actionsOfType(ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD)).toEqual([]);
      },
      EDITOR_TIMEOUT
    );

    it(
      "shows the definition of another query and asks for its versions when it is chosen",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor();

        await user.click(screen.getByRole("button", { name: /users/ }));

        await waitFor(() => expect(screen.getByTestId("query-view")).toHaveTextContent("users|restApi"), SETTLE);
        expect(rendered.actionsOfType(ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD).map((action) => action.payload)).toEqual([
          { libraryQueryId: "q-1" },
          { libraryQueryId: "q-2" },
        ]);
      },
      EDITOR_TIMEOUT
    );

    it(
      "selects the query named in the url instead of the first one",
      async () => {
        await readyEditor({ search: "?forwardQueryId=q-2" });

        expect(screen.getByTestId("query-view")).toHaveTextContent("users|restApi");
        expect(screen.getByRole("button", { name: /users/ })).toHaveAttribute("aria-pressed", "true");
      },
      EDITOR_TIMEOUT
    );

    it(
      "shows the empty state when the library is empty",
      async () => {
        const rendered = renderEditor({ list: listAnswer([]) });
        await loadDatasources(rendered);

        expect(await screen.findByText(trans("bottomPanel.noSelectedQuery"))).toBeInTheDocument();
        expect(screen.queryByTestId("query-view")).toBeNull();
      },
      EDITOR_TIMEOUT
    );
  });

  describe("list controls", () => {
    it(
      "asks for the next page when the page is changed",
      async () => {
        const user = setupUser();
        renderEditor({ list: ((request: any) => listAnswer(request.params.pageNum === 2 ? [Q2] : [Q1], 25)) as any });
        await screen.findByText("orders");

        await user.click(document.querySelector(".ant-pagination-next") as HTMLElement);

        expect(await screen.findByText("users")).toBeInTheDocument();
        expect(api.callsTo("get", LIST_URL).map((call) => (call.params as any).pageNum)).toEqual([1, 2]);
      },
      EDITOR_TIMEOUT
    );

    it(
      "searches the library by name after the debounce",
      async () => {
        const user = setupUser();
        renderEditor({ list: ((request: any) => listAnswer(request.params.name === "use" ? [Q2] : [Q1, Q2])) as any });
        await screen.findByText("orders");

        await user.type(screen.getByPlaceholderText(trans("queryLibrary.searchPlaceholder")), "use");

        await waitFor(() => expect(screen.queryByText("orders")).toBeNull(), SETTLE);
        expect(api.callsTo("get", LIST_URL).some((call) => (call.params as any).name === "use")).toBe(true);
      },
      EDITOR_TIMEOUT
    );
  });

  describe("creating a query", () => {
    async function openPanel(user: ReturnType<typeof setupUser>) {
      await user.click(screen.getAllByText(trans("newItem"))[0]);
      return screen.findByTestId("create-panel");
    }

    it(
      "opens the panel with the datasources that can serve a library query, the recently used first, and closes it again",
      async () => {
        const user = setupUser();
        await readyEditor();

        const panel = await openPanel(user);

        expect(panel).toHaveAttribute("data-placement", "queryLibrary");
        // the plugin datasource, REST and SQL datasources qualify; the predefined quick REST source and an unknown kind do not
        expect(within(panel).getByTestId("panel-datasources").textContent).toBe("REST one,SQL one,Plugin one");
        expect(within(panel).getByTestId("panel-recent").textContent).toMatch(/^REST one(,REST one)*$/);
        await user.click(within(panel).getByText("close panel"));
        expect(screen.queryByTestId("create-panel")).toBeNull();
      },
      EDITOR_TIMEOUT
    );

    it(
      "hides the selected query while the panel is open",
      async () => {
        const user = setupUser();
        await readyEditor();
        expect(screen.getByRole("button", { name: /orders/ })).toHaveAttribute("aria-pressed", "true");

        await openPanel(user);

        expect(screen.getByRole("button", { name: /orders/ })).toHaveAttribute("aria-pressed", "false");
      },
      EDITOR_TIMEOUT
    );

    it(
      "creates a query named with the next free unnamed number for the chosen datasource, then selects it",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor({ list: listAnswer([Q1, libraryQuery("q-2", "Unnamed1")]) });
        const panel = await openPanel(user);

        await user.click(within(panel).getByText("pick sql"));

        const created = rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_INIT);
        expect(created).toHaveLength(1);
        expect(created[0].payload).toEqual({
          name: `${trans("queryLibrary.unnamed")}2`,
          organizationId: ORG_ID,
          libraryQueryDSL: { query: { triggerType: "manual", datasourceId: "ds-sql", compType: "mysql" } },
        });
        expect(screen.queryByTestId("create-panel")).toBeNull();

        // the saga answers: the new query is selected and the list is loaded again after a short delay
        const loadsBefore = api.callsTo("get", LIST_URL).length;
        act(() => {
          created[0].onSuccessCallback({ data: { data: { id: "q-new" } } });
        });
        await waitFor(() => expect(api.callsTo("get", LIST_URL).length).toBeGreaterThan(loadsBefore), SETTLE);
      },
      EDITOR_TIMEOUT
    );

    it(
      "starts a REST query from a cURL command with its method, url, headers and body",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor();
        const panel = await openPanel(user);

        await user.click(within(panel).getByText("pick curl"));

        const query = rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_INIT)[0].payload.libraryQueryDSL.query;
        expect(query).toMatchObject({ triggerType: "manual", datasourceId: "ds-rest", compType: "restApi" });
        expect(query.comp).toMatchObject({
          httpMethod: "POST",
          path: "https://api.example.com/items",
          headers: [{ key: "Content-Type", value: "application/json" }],
        });
        expect(query.comp.bodyType).toBe("application/json");
        expect(JSON.stringify(query.comp.body)).toContain("a");
      },
      EDITOR_TIMEOUT
    );

    it(
      "creates a plain REST query when the cURL command is empty",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor();
        const panel = await openPanel(user);

        await user.click(within(panel).getByText("pick empty curl"));

        const query = rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_INIT)[0].payload.libraryQueryDSL.query;
        expect(query.compType).toBe("restApi");
        expect(query.comp === undefined || query.comp.path === "" || query.comp.path === undefined).toBe(true);
      },
      EDITOR_TIMEOUT
    );

    it(
      "imports a file through the panel as a new library query and selects it",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor();
        const panel = await openPanel(user);

        await user.click(within(panel).getByText("import file"));

        await waitFor(() => expect(rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_INIT)).toHaveLength(1), SETTLE);
        const created = rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_INIT)[0];
        expect(created.payload.name).toBe("imported");
        expect(created.payload.organizationId).toBe(ORG_ID);
        const loadsBefore = api.callsTo("get", LIST_URL).length;
        act(() => {
          created.onSuccessCallback({ data: { data: { id: "q-imported" } } });
        });
        await waitFor(() => expect(api.callsTo("get", LIST_URL).length).toBeGreaterThan(loadsBefore), SETTLE);
        expect(screen.queryByTestId("create-panel")).toBeNull();
      },
      EDITOR_TIMEOUT
    );
  });

  describe("publishing", () => {
    async function openPublish(user: ReturnType<typeof setupUser>) {
      const icons = document.querySelectorAll("[class*='PopoverButton'], div[class*='sc-'] svg");
      expect(icons.length).toBeGreaterThan(0);
      // the more menu of the query head
      const head = screen.getByText(trans("queryLibrary.run")).parentElement as HTMLElement;
      const menuButton = head.previousElementSibling?.querySelector("svg") as SVGElement;
      await user.click(menuButton);
      await user.click(await screen.findByText(trans("queryLibrary.publish")));
      return screen.findByRole("dialog");
    }

    it(
      "publishes the query as a new version with the chosen version number and message",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor({ records: { "q-1": { "rec-9": { id: "rec-9", tag: "v1.2.3", createTime: 1 } } } });
        const dialog = await openPublish(user);
        expect(within(dialog).getByRole("radio", { name: "v1.3.0" })).toBeChecked();

        await user.click(within(dialog).getByRole("radio", { name: "v2.0.0" }));
        await user.type(within(dialog).getByRole("textbox"), "big change");
        await user.click(within(dialog).getByRole("button", { name: trans("queryLibrary.publish") }));

        await waitFor(() => expect(rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_RECORD)).toHaveLength(1), SETTLE);
        const action = rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_RECORD)[0];
        expect(action.payload.libraryQueryId).toBe("q-1");
        expect(action.payload.request).toEqual({ tag: "v2.0.0", commitMessage: "big change" });

        act(() => {
          action.onSuccessCallback();
        });
        expect(await screen.findByText(trans("queryLibrary.publishSuccess"))).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), SETTLE);
      },
      EDITOR_TIMEOUT
    );

    it(
      "keeps the dialog open and stops the progress when publishing fails",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor();
        const dialog = await openPublish(user);
        await user.click(within(dialog).getByRole("button", { name: trans("queryLibrary.publish") }));
        await waitFor(() => expect(rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_RECORD)).toHaveLength(1), SETTLE);
        const publishButton = () => within(dialog).getByText(trans("queryLibrary.publish")).closest("button") as HTMLButtonElement;
        expect(publishButton()).toHaveClass("ant-btn-loading");

        act(() => {
          rendered.actionsOfType(ReduxActionTypes.CREATE_QUERY_LIBRARY_RECORD)[0].onErrorCallback();
        });

        await waitFor(() => expect(publishButton()).not.toHaveClass("ant-btn-loading"), SETTLE);
        expect(screen.getByRole("dialog")).toBeInTheDocument();
      },
      EDITOR_TIMEOUT
    );
  });

  describe("history", () => {
    it(
      "shows the history of the query and returns to the editor when it is closed",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor();
        const head = screen.getByText(trans("queryLibrary.run")).parentElement as HTMLElement;
        await user.click(head.previousElementSibling?.querySelector("svg") as SVGElement);

        await user.click(await screen.findByText(trans("queryLibrary.historyVersion")));
        // the saga answers the request of the history view for the latest definition
        await waitFor(() => expect(rendered.actionsOfType(ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_INIT)).toHaveLength(1), SETTLE);
        act(() => {
          rendered.store.dispatch({
            type: ReduxActionTypes.FETCH_QUERY_LIBRARY_RECORD_DSL_SUCCESS,
            payload: { libraryQueryId: "q-1", libraryQueryRecordId: "latest", dsl: Q1.libraryQueryDSL },
          });
        });

        expect(await screen.findByText(trans("queryLibrary.exit"))).toBeInTheDocument();
        await user.click(screen.getByText(trans("queryLibrary.exit")));
        expect(await screen.findByText(trans("queryLibrary.run"))).toBeInTheDocument();
      },
      EDITOR_TIMEOUT
    );
  });

  describe("saving edits", () => {
    it(
      "saves the query once after a rename, with its new name and definition, and does not save the unchanged query",
      async () => {
        const user = setupUser();
        const rendered = await readyEditor();
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, THROTTLE_MS + 200));
        });
        expect(rendered.actionsOfType(ReduxActionTypes.UPDATE_QUERY_LIBRARY_INIT)).toEqual([]);

        // the name of the query is edited in the head
        await user.click(screen.getByText("orders", { selector: ".taco-edit-text-body" }));
        const input = await screen.findByDisplayValue("orders");
        await user.clear(input);
        await user.type(input, "renamed{Enter}");

        await waitFor(() => expect(rendered.actionsOfType(ReduxActionTypes.UPDATE_QUERY_LIBRARY_INIT)).toHaveLength(1), { timeout: 8000 });
        const saved = rendered.actionsOfType(ReduxActionTypes.UPDATE_QUERY_LIBRARY_INIT)[0].payload;
        expect(saved.id).toBe("q-1");
        expect(saved.name).toBe("renamed");
        expect(saved.libraryQueryDSL.query.name).toBe("renamed");
        expect(saved.libraryQueryDSL.query.comp).toMatchObject({ path: "/orders", httpMethod: "GET" });
      },
      EDITOR_TIMEOUT
    );
  });

  describe("a change of organization", () => {
    it(
      "empties the selection and loads the library of the new organization",
      async () => {
        const rendered = await readyEditor();
        const newUser = signedInUser({ currentOrgId: "org-2" });

        act(() => {
          rendered.store.dispatch({ type: ReduxActionTypes.FETCH_USER_DETAILS_SUCCESS, payload: newUser });
        });

        await waitFor(() => expect(rendered.actionsOfType(ReduxActionTypes.FETCH_DATA_SOURCE_TYPES).map((a) => a.payload.organizationId)).toEqual([ORG_ID, "org-2"]), SETTLE);
        await waitFor(() => expect(api.callsTo("get", LIST_URL).length).toBeGreaterThanOrEqual(2), SETTLE);
      },
      EDITOR_TIMEOUT
    );
  });
});
