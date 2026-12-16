import { waitFor } from "@testing-library/react";
import { executeQueryAction } from "lowcoder-core";
import { trans } from "i18n";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { mountAppRoot, EMPTY_APP_DSL } from "test/compHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { getPromiseAfterDispatch } from "util/promiseUtils";
import { undoKey } from "util/keyUtils";
import { BottomResTypeEnum } from "types/bottomRes";
import { JSONValue } from "util/jsonTypes";
import { QueryListComp } from "./queryComp";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const LOG = "[queryComp.list]";
const GENERATED_NAME = "query1";
const SERVER_HOST = "https://api.example.test";

const jsQuery = (name: string, extra: Record<string, unknown> = {}) => ({
  id: `id-${name}`,
  name,
  compType: "js",
  comp: { script: "return 1" },
  triggerType: "manual",
  ...extra,
});

/** An app root with the given queries and the list comp that holds them. */
async function mountQueries(queries: unknown[]) {
  const app = await mountAppRoot({ ...(EMPTY_APP_DSL as object), queries } as unknown as JSONValue);
  const list = () => app.root().children.queries as InstanceType<typeof QueryListComp>;
  const names = () => list().getView().map((query) => query.children.name.getView());
  const selected = () => app.store.getState().selectedBottomResName;
  return { app, list, names, selected };
}

describe("adding a query", () => {
  test("a JavaScript query is added as a manual query that is new, named by the generator and selected", async () => {
    const { app, list, names, selected } = await mountQueries([]);

    const name = list().add(app.editorState(), { dataSourceId: "ds-1" });

    expect(name).toBe(GENERATED_NAME);
    expect(names()).toEqual([GENERATED_NAME]);
    const added = list().getView()[0];
    console.log(LOG, "added", JSON.stringify(added.toJsonValue()).slice(0, 200));
    expect(added.children.compType.getView()).toBe("js");
    expect(added.children.triggerType.getView()).toBe("manual");
    expect(added.children.isNewCreate.getView()).toBe(true);
    expect(added.children.datasourceId.getView()).toBe("ds-1");
    expect(added.children.id.getView()).toBeTruthy();
    expect(selected()).toBe(GENERATED_NAME);
    expect(app.store.getState().selectedBottomResType).toBe(BottomResTypeEnum.Query);
  });

  test.each([
    ["restApi", "automatic"],
    ["mysql", "automatic"],
    ["smtp", "manual"],
  ])("a %s query starts with the %s trigger", async (compType, triggerType) => {
    const { app, list } = await mountQueries([]);

    list().add(app.editorState(), { compType });

    expect(list().getView()[0].children.triggerType.getView()).toBe(triggerType);
  });

  test("the names of the queries already in the app are not used again", async () => {
    const { app, list, names } = await mountQueries([jsQuery(GENERATED_NAME)]);

    const name = list().add(app.editorState());

    expect(name).toBe("query2");
    expect(names()).toEqual([GENERATED_NAME, "query2"]);
  });

  test("a REST API query from a cURL import starts with that request", async () => {
    const { app, list } = await mountQueries([]);
    const curlData = {
      url: `${SERVER_HOST}/items`,
      method: "POST",
      header: { "Content-Type": "application/json", "X-Key": "k" },
      data: { a: 1 },
    };

    list().add(app.editorState(), { compType: "restApi", curlData });

    const http = list().getView()[0].children.comp as any;
    console.log(LOG, "curl", JSON.stringify(http.toJsonValue()).slice(0, 300));
    expect(http.children.httpMethod.getView()).toBe("POST");
    expect(http.children.path.toJsonValue()).toBe(`${SERVER_HOST}/items`);
    expect(http.children.bodyType.getView()).toBe("application/json");
    expect(http.children.headers.toJsonValue()).toEqual([
      { key: "Content-Type", value: "application/json" },
      { key: "X-Key", value: "k" },
    ]);
  });

  test("a REST API query without cURL data, and a cURL import for another type, keep the defaults", async () => {
    const { app, list } = await mountQueries([]);

    list().add(app.editorState(), { compType: "restApi" });
    list().add(app.editorState(), { compType: "mysql", curlData: { url: SERVER_HOST } });

    const [rest, sql] = list().getView();
    expect((rest.children.comp as any).children.path.toJsonValue()).toBe("");
    expect(sql.children.compType.getView()).toBe("mysql");
  });
});

describe("copying a query", () => {
  test("the copy has a new id and name, is new and selected, and its variables get names that are not used yet", async () => {
    const { app, list, names, selected } = await mountQueries([
      jsQuery("source", { variables: [{ key: "var1", value: "a" }, { key: "var1", value: "b" }] }),
    ]);
    const originalId = list().getView()[0].children.id.getView();

    list().copy(app.editorState(), "source");

    expect(names()).toEqual(["source", GENERATED_NAME]);
    const [original, copy] = list().getView();
    expect(copy.children.id.getView()).not.toBe(originalId);
    expect(copy.children.isNewCreate.getView()).toBe(true);
    expect(copy.children.comp.toJsonValue()).toEqual(original.children.comp.toJsonValue());
    const keys = (copy.children.variables.toJsonValue() as { key: string }[]).map((variable) => variable.key);
    console.log(LOG, "variable names of the copy", JSON.stringify(keys));
    // `var1` exists in the original, so the copy's names start after it, and the two copies differ from each other
    expect(keys).toEqual(["var2", "var3"]);
    expect(selected()).toBe(GENERATED_NAME);
  });

  test("copying a name that does not exist changes nothing", async () => {
    const { app, list, names } = await mountQueries([jsQuery("source")]);

    list().copy(app.editorState(), "missing");

    expect(names()).toEqual(["source"]);
  });
});

describe("deleting a query", () => {
  test("removes the query and tells the user how to undo it", async () => {
    const { list, names } = await mountQueries([jsQuery("keep"), jsQuery("drop")]);

    list().delete("drop");

    expect(names()).toEqual(["keep"]);
    expect(messageInstance.success).toHaveBeenCalledWith(trans("query.deleteSuccessMessage", { undoKey }));
  });

  test("deleting a name that does not exist changes nothing", async () => {
    const { list, names } = await mountQueries([jsQuery("keep")]);

    list().delete("missing");

    expect(names()).toEqual(["keep"]);
    expect(messageInstance.success).not.toHaveBeenCalled();
  });

  test("a stream query closes its socket", async () => {
    const { list, names } = await mountQueries([
      { id: "id-stream", name: "stream", compType: "streamApi", comp: { path: "wss://stream.example.test" }, triggerType: "manual" },
    ]);
    const destroy = jest.spyOn((list().getView()[0].children.comp as any).constructor.prototype, "destroy").mockImplementation(() => undefined);
    registerRestorer(() => destroy.mockRestore());

    list().delete("stream");

    expect(names()).toEqual([]);
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});

describe("the list as the query list of the panel", () => {
  test("names the queries and the variables of the queries for the editor", async () => {
    const { list } = await mountQueries([
      jsQuery("q1", { variables: [{ key: "userId", value: "1" }] }),
      jsQuery("q2"),
    ]);

    const info = list().nameAndExposingInfo();

    expect(Object.keys(info).sort()).toEqual(["q1", "q2", "userId"]);
  });

  test("is told to select a query after it is created, and lists its items", async () => {
    const { list } = await mountQueries([jsQuery("q1")]);

    expect(list().autoSelectAfterCreate()).toBe(true);
    expect(list().items()).toHaveLength(1);
  });
});

describe("queries that run after another query", () => {
  const dependent = (name: string, on: string) =>
    jsQuery(name, { comp: { script: `return '${name} ran'` }, triggerType: "onQueryExecution", depQueryName: on });
  const dataOf = (list: () => InstanceType<typeof QueryListComp>, name: string) =>
    list().getView().find((query) => query.children.name.getView() === name)!.children.data.getView();

  test("run when that query succeeds, and only those that name it", async () => {
    const { list } = await mountQueries([
      jsQuery("source", { comp: { script: "return 1" } }),
      dependent("after_source", "source"),
      dependent("after_other", "other"),
    ]);
    const source = () => list().getView()[0];

    await getPromiseAfterDispatch(source().dispatch, executeQueryAction({}));

    await waitFor(() => expect(dataOf(list, "after_source")).toBe("after_source ran"));
    expect(dataOf(list, "after_other")).toBeNull();
  });

  test("do not run when that query fails", async () => {
    const { list, app } = await mountQueries([
      jsQuery("source", { comp: { script: "throw new Error('no')" } }),
      dependent("after_source", "source"),
    ]);

    await getPromiseAfterDispatch(list().getView()[0].dispatch, executeQueryAction({})).catch(() => undefined);
    await waitFor(() => expect(list().getView()[0].children.success.getView()).toBe(false));
    app.flush();

    expect(dataOf(list, "after_source")).toBeNull();
    expect(list().getView()[1].children.lastQueryStartTime.getView()).toBe(-1);
  });
});
