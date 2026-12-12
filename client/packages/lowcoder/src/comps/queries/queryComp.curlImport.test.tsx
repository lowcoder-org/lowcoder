import { EditorState } from "comps/editorState";
import { SECRET_MARKER } from "api/datasourceFailureFixtures";
import { QueryListComp } from "./queryComp";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const NEW_QUERY_NAME = "query1";
const REST_API = "restApi";
const IMPORTED_URL = "https://api.example.com/items";
const CONSOLE_METHODS = ["log", "info", "debug", "warn", "error"] as const;

/** What `QueryListComp.add` reads of the editor state. */
function editorStateStub(): { state: EditorState; select: jest.Mock } {
  const select = jest.fn();
  const state = {
    getNameGenerator: () => ({ genItemName: () => NEW_QUERY_NAME }),
    setSelectedBottomRes: select,
  } as unknown as EditorState;
  return { state, select };
}

afterEach(() => jest.restoreAllMocks());

describe("adding a REST API query from a cURL import", () => {
  test("the parsed request, with its headers and body, is not written to the console", () => {
    const written = CONSOLE_METHODS.map((method) => jest.spyOn(console, method).mockImplementation(() => undefined));
    const dispatched: unknown[] = [];
    const list = new QueryListComp({
      dispatch: (action) => {
        dispatched.push(action);
      },
      value: [],
    });
    const { state, select } = editorStateStub();
    const curlData = {
      url: IMPORTED_URL,
      method: "POST",
      header: { Authorization: `Bearer ${SECRET_MARKER}`, "Content-Type": "application/json" },
      data: { token: SECRET_MARKER },
    };

    const name = list.add(state, { compType: REST_API, dataSourceId: "ds1", curlData });

    const output = JSON.stringify(written.map((spy) => spy.mock.calls));
    expect(name).toBe(NEW_QUERY_NAME);
    expect(select).toHaveBeenCalledTimes(1);
    // the import still reaches the new query: the request that was parsed is in the dispatched action
    expect(dispatched).toHaveLength(1);
    expect(JSON.stringify(dispatched)).toContain(IMPORTED_URL);
    expect(output).not.toContain(SECRET_MARKER);
  });
});
