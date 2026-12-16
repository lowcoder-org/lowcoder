import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { drawnLabels, openSelect, selectLabeled } from "test/queries/queryPanel.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { resetQueryApiTokens, silenceConsole, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { configToComp, toPluginQuery, unionConfigToComp } from "./pluginQuery";

const LOG = "[pluginQuery.configs]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";
const HEADERS_LABEL = "Headers";

const param = (type: string, key: string, extra: Record<string, unknown> = {}) => ({ type, key, label: `Label ${key}`, ...extra });
const singleAction = (params: unknown[], extra: Record<string, unknown> = {}) => ({
  type: "query",
  label: "Action",
  actions: [{ actionName: "run", label: "Run it", params, ...extra }],
});

const query = (config: unknown, value: Record<string, unknown> = {}, options?: { showHeaders?: boolean }) => {
  const Comp = toPluginQuery(config as any, options);
  return new Comp({ dispatch: () => undefined, value: { actionName: (config as any).actions[0].actionName, action: {}, ...value } } as any);
};

/** The comp whose view is the record of the {{ }} expressions (what `toPluginQuery` wraps into the run function). */
const union = (config: unknown, value: Record<string, unknown> = {}) => {
  const Comp = unionConfigToComp(config as any);
  return new Comp({ dispatch: () => undefined, value: { actionName: (config as any).actions[0].actionName, action: {}, ...value } } as any);
};

describe("the parameters of a plugin action", () => {
  const TYPES: [string, Record<string, unknown>][] = [
    ["textInput", {}],
    ["numberInput", {}],
    ["booleanInput", {}],
    ["switch", {}],
    ["file", {}],
    ["jsonInput", {}],
    ["sqlInput", {}],
    ["graphqlInput", {}],
    ["keyValueInput", { valueType: "json" }],
    ["keyValueInput", { valueType: "string" }],
    ["select", { options: [{ label: "One", value: "1" }, { label: "Two", value: "2", description: "the second" }] }],
  ];

  test.each(TYPES)(
    "a %s parameter %j is drawn under its own label",
    async (type, extra) => {
      renderControl(
        toPluginQuery(singleAction([param(type, "p1", { tooltip: "help", placeholder: "hint", ...extra })]) as any),
        { actionName: "run", action: {} },
        (comp) => comp.getPropertyView(),
        { compName: "plugin1" }
      );

      expect(await screen.findByText("Label p1")).toBeInTheDocument();
      // the action chooser, the headers and then the parameter
      expect(drawnLabels().slice(-1)).toEqual(["Label p1"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "several parameters are drawn in the order of the configuration, after the headers",
    async () => {
      renderControl(
        toPluginQuery(singleAction([param("textInput", "first"), param("numberInput", "second"), param("jsonInput", "third")]) as any),
        { actionName: "run", action: {} },
        (comp) => comp.getPropertyView(),
        { compName: "plugin1" }
      );
      await findCodeEditors(1);

      expect(drawnLabels()).toEqual(["Action", HEADERS_LABEL, "Label first", "Label second", "Label third"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test("a parameter with a default value starts with it, and its expressions take part in a run", () => {
    const comp = evalAndReduce(union(singleAction([param("textInput", "p1", { defaultValue: "{{seed}}" })]), { action: {} }));

    expect(Object.keys(comp.getView() as Record<string, unknown>)).toEqual(["seed"]);
  });

  test("a select starts with its default value, or the first option when it has none", () => {
    const options = [{ label: "One", value: "1" }, { label: "Two", value: "2" }];
    const withDefault = query(singleAction([param("select", "choice", { options, defaultValue: "2" })]));
    const withoutDefault = query(singleAction([param("select", "choice", { options })]));

    expect((withDefault.toJsonValue() as any).action.choice).toBe("2");
    expect((withoutDefault.toJsonValue() as any).action.choice).toBe("1");
  });

  test(
    "a parameter of an unknown type is reported on the console and not drawn, while the known ones next to it are",
    async () => {
      const warned = silenceConsole("warn");

      renderControl(
        toPluginQuery(singleAction([param("textInput", "known"), param("mystery", "m1")]) as any),
        { actionName: "run", action: {} },
        (comp) => comp.getPropertyView(),
        { compName: "plugin1" }
      );

      expect(warned).toHaveBeenCalledWith("unknown config:", expect.objectContaining({ type: "mystery" }));
      expect(await screen.findByText("Label known")).toBeInTheDocument();
      expect(screen.queryByText("Label m1")).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test("only the parameters that are expressions are sent: a choice made in a select is not", () => {
    const comp = evalAndReduce(
      union(singleAction([param("textInput", "text"), param("select", "choice", { options: [{ label: "One", value: "1" }] })]), {
        action: { text: "{{id}}", choice: "1" },
      })
    );

    expect(Object.keys(comp.getView() as Record<string, unknown>)).toEqual(["id"]);
  });
});

describe("configToComp", () => {
  test("a list of parameters builds a comp that gives the expressions of all of them", () => {
    const Comp = configToComp([param("textInput", "a"), param("numberInput", "b")] as any);
    const comp = evalAndReduce(new Comp({ dispatch: () => undefined, value: { a: "{{x}}", b: "{{y}}" } } as any));

    expect(Object.keys((comp as any).getView())).toEqual(["x", "y"]);
  });
});

describe("the action chooser of a plugin query", () => {
  const ACTIONS = {
    type: "query",
    label: "Action",
    categories: {
      label: "Category",
      items: [
        { label: "Reading", value: "read" },
        { label: "Writing", value: "write" },
      ],
    },
    actions: [
      { actionName: "plain", label: "Plain action", params: [] },
      { actionName: "get", label: "Get item", category: ["read"], description: "reads one", params: [] },
      { actionName: "list", label: "List items", category: ["read"], description: "reads many", params: [] },
      { actionName: "put", label: "Put item", category: ["write"], description: "writes one", params: [] },
    ],
  };

  function renderChooser(actionName: string) {
    const Comp = toPluginQuery(ACTIONS as any);
    const rendered = renderControl(Comp, { actionName, action: {} }, (comp) => comp.getPropertyView(), { compName: "plugin1" });
    return { ...rendered, user: setupUser() };
  }

  const optionsOpen = () => Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option"));
  /** The open option whose text satisfies `matches`; throws until there is one, so that `waitFor` keeps waiting for the list. */
  const optionWhere = (matches: (text: string) => boolean) => {
    const found = optionsOpen().find((option) => matches(option.textContent ?? ""));
    if (!found) {
      throw new Error(`no matching option among ${optionsOpen().map((o) => o.textContent)}`);
    }
    return found;
  };

  test(
    "shows the category of the current action and offers only the actions of that category",
    async () => {
      const { user } = renderChooser("get");
      await waitFor(() => expect(screen.getAllByText("Reading").length).toBeGreaterThan(0));

      await openSelect(user, selectLabeled("Action"));

      await waitFor(() => expect(optionsOpen().length).toBeGreaterThan(0));
      const labels = optionsOpen().map((o) => o.textContent);
      console.log(LOG, "actions of the category", JSON.stringify(labels));
      expect(labels.some((l) => l?.includes("Get item"))).toBe(true);
      expect(labels.some((l) => l?.includes("List items"))).toBe(true);
      expect(labels.some((l) => l?.includes("Put item"))).toBe(false);
      expect(labels.some((l) => l?.includes("reads many"))).toBe(true);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing another category selects the first action of it",
    async () => {
      const { user, comp } = renderChooser("get");
      await waitFor(() => expect(screen.getAllByText("Reading").length).toBeGreaterThan(0));

      await openSelect(user, selectLabeled("Category"));
      await user.click(await waitFor(() => optionWhere((text) => text === "Writing")));

      await waitFor(() => expect((comp() as any).children.actionName.getView()).toBe("put"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing an action changes the action of the query",
    async () => {
      const { user, comp } = renderChooser("get");
      await waitFor(() => expect(screen.getAllByText("Reading").length).toBeGreaterThan(0));

      await openSelect(user, selectLabeled("Action"));
      await user.click(await waitFor(() => optionWhere((text) => text.includes("List items"))));

      await waitFor(() => expect((comp() as any).children.actionName.getView()).toBe("list"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a category without actions changes nothing",
    async () => {
      const Comp = toPluginQuery({
        ...ACTIONS,
        categories: { label: "Category", items: [{ label: "Reading", value: "read" }, { label: "Empty", value: "empty" }] },
      } as any);
      const user = setupUser();
      const { comp } = renderControl(Comp, { actionName: "get", action: {} }, (c) => c.getPropertyView(), { compName: "plugin1" });
      await waitFor(() => expect(screen.getAllByText("Reading").length).toBeGreaterThan(0));

      await openSelect(user, selectLabeled("Category"));
      await user.click(await waitFor(() => optionWhere((text) => text === "Empty")));

      expect((comp() as any).children.actionName.getView()).toBe("get");
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("a plugin query run", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("sends the values of the expressions of the action's parameters and of the headers", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: [1], runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(
      query(singleAction([param("textInput", "id")]), {
        action: { id: "{{ itemId }}" },
        headers: [{ key: "X-Trace", value: "{{ trace }}" }],
      })
    );

    const result = await (comp.getView() as any)({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", itemId: 12, trace: "t-1" },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true, data: [1] });
    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    expect(params.map((p) => [p.key.trim(), p.value]).sort()).toEqual([["itemId", 12], ["trace", "t-1"]].sort());
  });
});
