import type { JSONValue } from "util/jsonTypes";
import "@testing-library/jest-dom";
import { act, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { changeValueAction, CompAction } from "lowcoder-core";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { HttpQuery } from "./httpQuery";

const LOG = "[httpQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";
const ANSWER = { success: true, code: 1, message: "", data: "ok", runTime: 1, queryCode: QUERY_EXECUTION_OK };
const DATASOURCE_ID = "ds-http";
/** The code editors of the URL and of the key and the value of the one header row and the one parameter row. */
const EDITORS_WITHOUT_BODY = 5;

const httpValue = (extra: Record<string, unknown> = {}) => ({ httpMethod: "GET", path: "", ...extra });

describe("the request an HTTP query sends", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("sends the values of the expressions of the path, the headers, the parameters, the form data and the body", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    const comp = evalAndReduce(
      new HttpQuery({
        dispatch: () => undefined,
        value: httpValue({
          httpMethod: "POST",
          path: "https://api.example.test/items/{{ itemId }}",
          headers: [{ key: "X-{{ headerName }}", value: "Bearer {{ token }}" }],
          params: [{ key: "page", value: "{{ page }}" }],
          bodyType: "multipart/form-data",
          bodyFormData: [{ key: "field", value: "{{ formValue }}", type: "text" }],
          body: "",
        }),
      } as any)
    );
    const args = { $queryName: "q", itemId: 7, headerName: "Auth", token: "t0k", page: 2, formValue: "fv" };

    await comp.getView()({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args,
      variables: {},
      timeout: timeoutControl(1000),
    } as any);

    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    console.log(LOG, "params", JSON.stringify(params));
    expect(params.map((p) => [p.key.trim(), p.value]).sort()).toEqual(
      [
        ["itemId", 7],
        ["headerName", "Auth"],
        ["token", "t0k"],
        ["page", 2],
        ["formValue", "fv"],
      ].sort()
    );
  });

  test("sends the value of the expressions of a JSON body", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: ANSWER } });
    const comp = evalAndReduce(
      new HttpQuery({
        dispatch: () => undefined,
        value: httpValue({ httpMethod: "POST", bodyType: "application/json", body: '{ "count": {{ count }} }' }),
      } as any)
    );

    await comp.getView()({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", count: 3 },
      variables: {},
      timeout: timeoutControl(1000),
    } as any);

    expect((api.callsTo("post", EXECUTE_URL)[0].body as any).params).toEqual([{ key: " count ", value: 3 }]);
  });
});

describe("what makes an HTTP query write", () => {
  const action = (path: string[], value: unknown) => ({ ...changeValueAction(value as JSONValue, true), path }) as CompAction;
  const comp = new HttpQuery({ dispatch: () => undefined, value: httpValue() } as any);

  test.each([
    ["POST", true],
    ["PUT", true],
    ["DELETE", true],
    ["PATCH", true],
    ["GET", false],
  ])("changing the method to %s: %s", (method, writes) => {
    expect(comp.isWrite(action(["comp", "httpMethod"], method))).toBe(writes);
  });

  test("an edit of anything else, even one with the value POST, is not a write", () => {
    expect(comp.isWrite(action(["comp", "path"], "POST"))).toBe(false);
  });

  test("an action without a value is not a write", () => {
    expect(comp.isWrite({ type: "multi", path: ["httpMethod"] } as unknown as CompAction)).toBe(false);
  });

  test("the method the query uses is readable", () => {
    expect(new HttpQuery({ dispatch: () => undefined, value: httpValue({ httpMethod: "PUT" }) } as any).getHttpMethod()).toBe("PUT");
  });
});

describe("the property view of an HTTP query", () => {
  function renderHttp(value: Record<string, unknown> = {}, props: Record<string, unknown> = {}, datasourceConfig?: unknown) {
    const { store } = createTestStore({
      preloadedState: {
        entities: {
          datasource: { data: datasourceConfig ? [{ edit: true, datasource: { id: DATASOURCE_ID, name: "api", type: "restApi", creationSource: 0, datasourceConfig } }] : [] },
        },
      } as any,
    });
    const rendered = renderControl(HttpQuery, httpValue(value), (comp) => comp.propertyView({ datasourceId: DATASOURCE_ID, ...props }), {
      compName: "query1",
      wrap: (tree) => <Provider store={store}>{tree}</Provider>,
    });
    return { ...rendered, user: setupUser() };
  }

  const select = (shown: string) => (screen.getByText(shown, { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select") as HTMLElement);
  async function pick(user: ReturnType<typeof setupUser>, shown: string, option: string) {
    await user.click(select(shown).querySelector(".ant-select-selector") as HTMLElement);
    const found = await waitFor(() => {
      const el = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === option);
      if (!el) {
        throw new Error(`no option ${option}`);
      }
      return el;
    });
    await user.click(found);
  }

  test(
    "shows the method, the URL, the headers, the parameters and the body type of the request",
    async () => {
      renderHttp({ httpMethod: "PUT" });

      expect(screen.getByText("HTTP Method")).toBeInTheDocument();
      expect(screen.getByText("PUT")).toBeInTheDocument();
      expect(screen.getByText("URL")).toBeInTheDocument();
      expect(screen.getByText("Headers")).toBeInTheDocument();
      expect(screen.getByText("Parameters")).toBeInTheDocument();
      expect(screen.getByText("Body")).toBeInTheDocument();
      await findCodeEditors(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing a method changes the method of the query",
    async () => {
      const { user, comp } = renderHttp();

      await pick(user, "GET", "DELETE");

      await waitFor(() => expect(comp().getHttpMethod()).toBe("DELETE"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "only the methods the caller supports are offered",
    async () => {
      const { user } = renderHttp({}, { supportHttpMethods: ["GET", "POST"] });

      await user.click(select("GET").querySelector(".ant-select-selector") as HTMLElement);

      await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));
      expect(Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent)).toEqual(["GET", "POST"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing a body type puts its Content-Type header first, and choosing none takes it away",
    async () => {
      const { user, comp } = renderHttp({ headers: [{ key: "X-Keep", value: "1" }, { key: "Content-Type", value: "text/old" }] });

      await pick(user, "None", "JSON");

      await waitFor(() => expect(comp().children.bodyType.getView()).toBe("application/json"));
      expect(comp().children.headers.toJsonValue()).toEqual([
        { key: "Content-Type", value: "application/json" },
        { key: "X-Keep", value: "1" },
      ]);

      await pick(user, "JSON", "None");

      await waitFor(() => expect(comp().children.bodyType.getView()).toBe("none"));
      expect(comp().children.headers.toJsonValue()).toEqual([{ key: "X-Keep", value: "1" }]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "only the body types the caller supports are offered",
    async () => {
      const { user } = renderHttp({}, { supportBodyTypes: ["none", "text/plain"] });

      await user.click(select("None").querySelector(".ant-select-selector") as HTMLElement);

      await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));
      expect(Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent)).toEqual(["Raw", "None"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each([
    ["application/json", true],
    ["text/plain", true],
    ["none", false],
  ])(
    "the body type %s shows a body editor: %s",
    async (bodyType, editor) => {
      renderHttp({ bodyType, body: "payload" });
      await findCodeEditors(1);

      await waitFor(() => expect(document.querySelectorAll(".cm-editor").length).toBe(EDITORS_WITHOUT_BODY + (editor ? 1 : 0)));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each([
    ["application/x-www-form-urlencoded", false],
    ["multipart/form-data", true],
  ])(
    "the body type %s shows the form fields, with their types: %s",
    async (bodyType, withTypes) => {
      renderHttp({ bodyType, bodyFormData: [{ key: "k", value: "v", type: "text" }] });
      await findCodeEditors(1);

      // the type dropdown of a form field has the Text / File options
      await waitFor(() => expect(screen.queryByText("Text") !== null).toBe(withTypes));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "shows the base URL of the data source in front of the path",
    async () => {
      renderHttp({}, {}, { url: "https://base.example.test" });

      expect(await screen.findByText("https://base.example.test")).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
