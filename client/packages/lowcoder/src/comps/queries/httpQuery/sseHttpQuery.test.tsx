import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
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
import { SseHttpQuery } from "./sseHttpQuery";

const LOG = "[sseHttpQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";
const PLAIN_ANSWER = { success: true, code: 1, message: "", data: "ok", runTime: 1, queryCode: QUERY_EXECUTION_OK };
const ACCEPT_HEADER = { key: "Accept", value: "text/event-stream" };

const sseValue = (extra: Record<string, unknown> = {}) => ({ httpMethod: "GET", path: "", ...extra });

describe("the request of an SSE HTTP query", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("starts the stream with the values of its expressions and the streaming flags", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: PLAIN_ANSWER } });
    const comp = evalAndReduce(
      new SseHttpQuery({
        dispatch: () => undefined,
        value: sseValue({ path: "https://api.example.test/{{ topic }}", params: [{ key: "since", value: "{{ since }}" }] }),
      } as any)
    );

    await comp.getView()({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", topic: "news", since: 5 },
      variables: {},
      timeout: timeoutControl(1000),
    } as any);

    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    console.log(LOG, "params", JSON.stringify(params));
    expect(params).toEqual(
      expect.arrayContaining([
        { key: " topic ", value: "news" },
        { key: " since ", value: 5 },
        { key: "_streaming", value: "true" },
        { key: "_streamingEnabled", value: true },
        { key: "_sseInit", value: "true" },
      ])
    );
  });

  test("asks for an event stream by default", () => {
    const comp = new SseHttpQuery({ dispatch: () => undefined, value: sseValue() } as any);

    expect(comp.children.headers.toJsonValue()).toEqual([ACCEPT_HEADER]);
  });

  test.each([
    ["POST", true],
    ["GET", false],
  ])("changing the method to %s: write is %s", (method, writes) => {
    const comp = new SseHttpQuery({ dispatch: () => undefined, value: sseValue() } as any);
    const action = { ...changeValueAction(method, true), path: ["comp", "httpMethod"] } as CompAction;

    expect(comp.isWrite(action)).toBe(writes);
  });

  test("tells its method", () => {
    expect(new SseHttpQuery({ dispatch: () => undefined, value: sseValue({ httpMethod: "PATCH" }) } as any).getHttpMethod()).toBe("PATCH");
  });
});

describe("the property view of an SSE HTTP query", () => {
  function renderSse(value: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
    const { store } = createTestStore();
    const rendered = renderControl(SseHttpQuery, sseValue(value), (comp) => comp.propertyView({ datasourceId: "", ...props }), {
      compName: "stream1",
      wrap: (tree) => <Provider store={store}>{tree}</Provider>,
    });
    return { ...rendered, user: setupUser() };
  }

  const select = (shown: string) => screen.getByText(shown, { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select") as HTMLElement;
  async function pick(user: ReturnType<typeof setupUser>, shown: string, option: string) {
    await user.click(select(shown).querySelector(".ant-select-selector") as HTMLElement);
    await user.click(
      await waitFor(() => {
        const el = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === option);
        if (!el) {
          throw new Error(`no option ${option}`);
        }
        return el;
      })
    );
  }

  test(
    "shows the request settings and says that it opens a stream",
    async () => {
      renderSse();

      expect(screen.getByText("HTTP Method")).toBeInTheDocument();
      expect(screen.getByText("Streaming Options")).toBeInTheDocument();
      expect(screen.getByText(/Server-Sent Events connection/)).toBeInTheDocument();
      expect(screen.getByText("URL")).toBeInTheDocument();
      await findCodeEditors(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing a method changes the method of the query",
    async () => {
      const { user, comp } = renderSse();

      await pick(user, "GET", "POST");

      await waitFor(() => expect(comp().getHttpMethod()).toBe("POST"));
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing a body type puts its Content-Type first and keeps the event-stream Accept header",
    async () => {
      const { user, comp } = renderSse({ headers: [{ key: "Content-Type", value: "text/old" }] });

      await pick(user, "None", "JSON");

      await waitFor(() => expect(comp().children.bodyType.getView()).toBe("application/json"));
      // the old Content-Type is replaced, and the Accept header the user had removed comes back
      expect(comp().children.headers.toJsonValue()).toEqual([{ key: "Content-Type", value: "application/json" }, ACCEPT_HEADER]);

      await pick(user, "JSON", "None");

      await waitFor(() => expect(comp().children.bodyType.getView()).toBe("none"));
      expect(comp().children.headers.toJsonValue()).toEqual([ACCEPT_HEADER]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "does not add a second Accept header",
    async () => {
      const { user, comp } = renderSse({ headers: [{ key: "Accept", value: "application/x-ndjson" }] });

      await pick(user, "None", "Raw");

      await waitFor(() => expect(comp().children.bodyType.getView()).toBe("text/plain"));
      expect(comp().children.headers.toJsonValue()).toEqual([
        { key: "Content-Type", value: "text/plain" },
        { key: "Accept", value: "application/x-ndjson" },
      ]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "offers only the supported methods and body types",
    async () => {
      const { user } = renderSse({}, { supportHttpMethods: ["GET"], supportBodyTypes: ["none"] });

      await user.click(select("GET").querySelector(".ant-select-selector") as HTMLElement);
      await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(0));

      expect(Array.from(document.querySelectorAll(".ant-select-item-option")).map((o) => o.textContent)).toEqual(["GET"]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test.each([
    ["application/json", true],
    ["text/plain", true],
    ["application/x-www-form-urlencoded", false],
    ["multipart/form-data", false],
    ["none", false],
  ])(
    "the body type %s shows a body code editor: %s",
    async (bodyType, bodyEditor) => {
      renderSse({ bodyType, body: "payload", bodyFormData: [{ key: "k", value: "v", type: "text" }] });
      await findCodeEditors(1);

      // the URL, the one header and the one parameter row, each with key and value editors: 5; the form body rows add 2 more
      const base = 5;
      const formEditors = bodyType === "application/x-www-form-urlencoded" || bodyType === "multipart/form-data" ? 2 : 0;
      await waitFor(() => expect(document.querySelectorAll(".cm-editor").length).toBe(base + formEditors + (bodyEditor ? 1 : 0)));
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
