import { act, fireEvent, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { languageExtension } from "./extensions";
import { mountView, stubRangeGeometry } from "test/codeEditor/codeEditor.test.helpers";

// antd's global message instance is only filled while the app shell is mounted; the editor only calls error/warning on it
jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  __esModule: true,
  default: () => null,
  messageInstance: { error: jest.fn(), warning: jest.fn() },
}));

// Counts the calls of the real sql formatter, so a test knows when the Mod-l formatter has run (it is asynchronous).
const mockSqlFormatterCalls = { count: 0 };
jest.mock("sql-formatter", () => {
  const actual = jest.requireActual("sql-formatter");
  return { ...actual, format: (...args: unknown[]) => (mockSqlFormatterCalls.count++, actual.format(...args)) };
});

const modL = (view: EditorView) =>
  act(() => {
    fireEvent.keyDown(view.contentDOM, { key: "l", ctrlKey: true });
  });

/** Waits until the sql formatter has run and the promise that applies its result has settled. */
async function formatterSettled(callsBefore: number) {
  await waitFor(() => expect(mockSqlFormatterCalls.count).toBeGreaterThan(callsBefore));
  for (let tick = 0; tick < 3; tick++) {
    await act(async () => {});
  }
}

beforeEach(() => {
  mockSqlFormatterCalls.count = 0;
});

describe("Mod-l formatting of a sql editor", () => {
  const UNFORMATTED = "select a,b from t";
  const FORMATTED = "select\n  a,\n  b\nfrom\n  t";

  function mountSql(doc: string) {
    stubRangeGeometry();
    const changes: string[] = [];
    const m = mountView(doc, [languageExtension("sql"), EditorView.updateListener.of((u) => u.docChanged && changes.push(u.state.doc.toString()))]);
    return { ...m, changes };
  }

  it("replaces the document by the formatted text in one change", async () => {
    const m = mountSql(UNFORMATTED);
    modL(m.view);
    await formatterSettled(0);
    expect(m.view.state.doc.toString()).toBe(FORMATTED);
    expect(m.changes).toEqual([FORMATTED]);
  });

  it("makes no change when the text is already formatted", async () => {
    const m = mountSql(FORMATTED);
    modL(m.view);
    await formatterSettled(0); // the formatter did run
    expect(m.view.state.doc.toString()).toBe(FORMATTED);
    expect(m.changes).toEqual([]);
    expect(messageInstance.error).not.toHaveBeenCalled();
  });

  // COV-DEF-753: the handler formats a snapshot of the text and, when the promise resolves, replaces the snapshot's
  // range in the LIVE document: an edit made while formatting is pending is overwritten or garbled (plans/coverage-defects.md)
  describe("an edit made while the formatter is still running", () => {
    const NOTE = "/*note*/";
    let view: EditorView;
    beforeEach(async () => {
      const m = mountSql(UNFORMATTED);
      view = m.view;
      modL(view); // the formatter is asynchronous: nothing has been applied yet
      expect(view.state.doc.toString()).toBe(UNFORMATTED);
      view.dispatch({ changes: { from: "select a,".length, insert: NOTE } }); // the user keeps typing
      await formatterSettled(0);
    });

    it("COV-DEF-753 precondition: the formatter ran once for the key press and did not fail", () => {
      expect(mockSqlFormatterCalls.count).toBe(1);
      expect(messageInstance.error).not.toHaveBeenCalled();
    });

    it.failing("COV-DEF-753 keeps the text typed while formatting", () => {
      expect(view.state.doc.toString()).toContain(NOTE);
    });
  });
});
