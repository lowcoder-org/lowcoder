import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { changeValueAction, CompAction, multiChangeAction } from "lowcoder-core";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { EsQuery } from "./esQuery";

const LOG = "[esQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";

const esValue = (extra: Record<string, unknown> = {}) => ({ esMethod: "SEARCH", httpMethod: "GET", path: "_search", prefix: "", suffix: "", ...extra });
const es = (extra: Record<string, unknown> = {}) => new (EsQuery as any)({ dispatch: () => undefined, value: esValue(extra) });

function renderEs(extra: Record<string, unknown> = {}) {
  const { store } = createTestStore();
  const rendered = renderControl(EsQuery as any, esValue(extra), (comp: any) => comp.propertyView({ datasourceId: "es-1" }), {
    compName: "es1",
    wrap: (tree) => <Provider store={store}>{tree}</Provider>,
  });
  return { ...rendered, user: setupUser() };
}

const select = (shown: string) => screen.getByText(shown, { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select") as HTMLElement;
const optionsOpen = () => Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option"));
async function open(user: ReturnType<typeof setupUser>, shown: string) {
  await user.click(select(shown).querySelector(".ant-select-selector") as HTMLElement);
  await waitFor(() => expect(optionsOpen().length).toBeGreaterThan(0));
}
async function pick(user: ReturnType<typeof setupUser>, shown: string, option: string) {
  await open(user, shown);
  await user.click(
    await waitFor(() => {
      const found = optionsOpen().find((o) => o.textContent === option);
      if (!found) {
        throw new Error(`no option ${option}: ${optionsOpen().map((o) => o.textContent)}`);
      }
      return found;
    })
  );
}

describe("the property view of an Elasticsearch query", () => {
  test(
    "a search shows its one request and the target prefix input, and its path read-only",
    async () => {
      renderEs();
      await findCodeEditors(1);

      expect(screen.getByText("GET")).toBeInTheDocument();
      expect(screen.getByText("<target>/_search")).toBeInTheDocument();
      // the path of a search is fixed text, not an editor
      expect(screen.getByText("_search").closest(".cm-editor")).toBeNull();
      expect(screen.queryByText("HTTP Method")).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing an operation sets the first request of it and clears the prefix and suffix",
    async () => {
      const { user, comp } = renderEs({ prefix: "logs", suffix: "1" });

      await pick(user, "Search", "Create");

      await waitFor(() => expect(comp().children.esMethod.getView()).toBe("CREATE"));
      expect(comp().children.httpMethod.getView()).toBe("PUT");
      expect(comp().children.path.toJsonValue()).toBe("_doc");
      expect(comp().children.prefix.toJsonValue()).toBe("");
      expect(comp().children.suffix.toJsonValue()).toBe("");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the requests of an operation are listed with their methods and paths, and choosing one sets them",
    async () => {
      const { user, comp } = renderEs({ esMethod: "CREATE", httpMethod: "PUT", path: "_doc", suffix: "5" });

      await open(user, "PUT");
      const labels = optionsOpen().map((o) => o.textContent);
      console.log(LOG, "create requests", JSON.stringify(labels));
      expect(labels).toEqual(["PUT<target>/_doc/<_id>", "POST<target>/_doc", "PUT<target>/_create/<_id>", "POST<target>/_create/<_id>"]);
      await user.click(optionsOpen()[1]);

      await waitFor(() => expect(comp().children.httpMethod.getView()).toBe("POST"));
      expect(comp().children.path.toJsonValue()).toBe("_doc");
      expect(comp().children.suffix.toJsonValue()).toBe("");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "a request with an id has an input for it after the path",
    async () => {
      renderEs({ esMethod: "UPDATE", httpMethod: "POST", path: "_update" });
      await findCodeEditors(1);

      // prefix (`<index>`), the fixed path and the suffix (`<_id>`) each have their place in the URL row
      expect(screen.getByText("_update")).toBeInTheDocument();
      await waitFor(() => expect(document.querySelectorAll(".cm-editor").length).toBeGreaterThanOrEqual(3));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "the raw command asks for the HTTP method and writes its path itself",
    async () => {
      const { comp } = renderEs({ esMethod: "RAW", httpMethod: "POST", path: "_bulk" });
      await findCodeEditors(1);

      expect(screen.getByText("HTTP Method")).toBeInTheDocument();
      // the path is typed into a code editor, not shown as fixed text
      expect(screen.getByText("_bulk").closest(".cm-editor")).not.toBeNull();
      expect(comp().children.path.toJsonValue()).toBe("_bulk");
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "every other operation has no HTTP method row of its own",
    async () => {
      renderEs({ esMethod: "DELETE", httpMethod: "DELETE", path: "_doc", suffix: "1" });
      await findCodeEditors(1);

      expect(screen.queryByText("HTTP Method")).not.toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("what makes an Elasticsearch query write", () => {
  const switchTo = (esMethod: string) => multiChangeAction({ esMethod: changeValueAction(esMethod, true) });

  test.each([
    ["CREATE", true],
    ["UPDATE", true],
    ["DELETE", true],
    ["RAW", true],
    ["SEARCH", false],
    ["GET", false],
  ])("switching the operation to %s: %s", (method, writes) => {
    expect(es().isWrite(switchTo(method))).toBe(writes);
  });

  test("an action that changes something else, or nothing, is not a write", () => {
    expect(es().isWrite(multiChangeAction({ path: changeValueAction("_doc", true) }))).toBeFalsy();
    expect(es().isWrite(changeValueAction("RAW", true) as CompAction)).toBeFalsy();
  });
});

describe("an Elasticsearch query run", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("sends the values of the expressions of the target, the path and the body", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: {}, runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(
      es({ prefix: "logs-{{ day }}", suffix: "{{ docId }}", dsl: '{ "size": {{ size }} }' })
    ) as any;

    const result = await comp.getView()({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", day: "2024", docId: "d1", size: 3 },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true });
    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    expect(params.map((p) => [p.key.trim(), p.value]).sort()).toEqual([["day", "2024"], ["docId", "d1"], ["size", 3]].sort());
  });
});
