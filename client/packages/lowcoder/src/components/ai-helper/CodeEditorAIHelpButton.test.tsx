import { render, screen } from "@testing-library/react";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { AIHelperProvider } from "./context/AIHelperController";
import { CodeEditorAIHelpButton, CodeEditorAIHelpButtonProps } from "./CodeEditorAIHelpButton";
import { useAIHelper } from "./context/AIHelperController";
import type { AIHelperApplyAction } from "./types";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";

let helper: ReturnType<typeof useAIHelper>;
function HelperProbe() {
  helper = useAIHelper();
  return <span data-testid="target">{helper?.open ? helper.target?.id : "closed"}</span>;
}

function makeView(doc: string, selection?: { anchor: number; head?: number }) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    state: EditorState.create({ doc, selection: selection ? EditorSelection.single(selection.anchor, selection.head ?? selection.anchor) : undefined }),
    parent,
  });
  registerRestorer(() => {
    view.destroy();
    parent.remove();
  });
  return view;
}

function renderButton(props: CodeEditorAIHelpButtonProps) {
  return render(
    <AIHelperProvider>
      <HelperProbe />
      <CodeEditorAIHelpButton {...props} />
    </AIHelperProvider>
  );
}

const action = (mode: AIHelperApplyAction["mode"], value: string): AIHelperApplyAction => ({ id: "a", label: "Apply", value, mode });

describe("[CodeEditorAIHelpButton] rendering", () => {
  it("renders nothing without an editor view", () => {
    renderButton({ view: undefined });
    expect(screen.queryByRole("button", { name: "Ask AI for help" })).toBeNull();
  });

  it("renders nothing outside an AIHelperProvider", () => {
    render(<CodeEditorAIHelpButton view={makeView("x")} />);
    expect(screen.queryByRole("button", { name: "Ask AI for help" })).toBeNull();
  });

  it("does not let the mouse down reach the editor underneath", () => {
    const onParentMouseDown = jest.fn();
    render(
      <div onMouseDown={onParentMouseDown}>
        <AIHelperProvider>
          <CodeEditorAIHelpButton view={makeView("x")} />
        </AIHelperProvider>
      </div>
    );
    screen.getByRole("button", { name: "Ask AI for help" }).dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(onParentMouseDown).not.toHaveBeenCalled();
  });
});

describe("[CodeEditorAIHelpButton] opening the helper", () => {
  it("opens with a target that describes the editor: text, selection, cursor and the given metadata", async () => {
    const user = setupUser();
    const onParentClick = jest.fn();
    const view = makeView("SELECT * FROM users", { anchor: 7, head: 8 });
    render(
      <div onClick={onParentClick}>
        <AIHelperProvider>
          <HelperProbe />
          <CodeEditorAIHelpButton
            view={view}
            label="Query SQL"
            language="sql"
            datasourceId="ds1"
            queryType="postgres"
            queryName="query1"
            componentName="table1"
            fieldName="sql"
            fieldDescription="the statement"
          />
        </AIHelperProvider>
      </div>
    );

    await user.click(screen.getByRole("button", { name: "Ask AI for help" }));

    expect(screen.getByTestId("target").textContent).toBe("query1|table1|sql|Query SQL|sql");
    expect(helper!.target).toEqual({
      id: "query1|table1|sql|Query SQL|sql",
      kind: "sql",
      label: "Query SQL",
      language: "sql",
      currentValue: "SELECT * FROM users",
      selection: "*",
      cursor: 8,
      datasourceId: "ds1",
      queryType: "postgres",
      queryName: "query1",
      componentName: "table1",
      fieldName: "sql",
      fieldDescription: "the statement",
    });
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it.each([
    ["sql", undefined, "sql"],
    ["javascript", undefined, "javascript"],
    ["json", undefined, "json"],
    ["css", undefined, "component-field"],
    [undefined, undefined, "component-field"],
    ["sql", "echarts-option", "echarts-option"],
  ] as const)("language %s with explicit kind %s targets kind %s", async (language, explicit, expected) => {
    const user = setupUser();
    renderButton({ view: makeView(""), language: language as any, targetKind: explicit as any });
    await user.click(screen.getByRole("button", { name: "Ask AI for help" }));
    expect(helper!.target!.kind).toBe(expected);
  });

  it("an explicit target id wins, and without any identifying property the id is 'field'", async () => {
    const user = setupUser();
    const first = renderButton({ view: makeView(""), targetId: "explicit", queryName: "ignored" });
    await user.click(screen.getByRole("button", { name: "Ask AI for help" }));
    expect(helper!.target!.id).toBe("explicit");
    first.unmount();

    renderButton({ view: makeView("") });
    await user.click(screen.getByRole("button", { name: "Ask AI for help" }));
    expect(helper!.target!.id).toBe("field");
  });
});

describe("[CodeEditorAIHelpButton] applying a result to the editor", () => {
  async function open(view: EditorView) {
    const user = setupUser();
    renderButton({ view, label: "Field" });
    await user.click(screen.getByRole("button", { name: "Ask AI for help" }));
  }

  it("replace swaps the whole document when nothing is selected, and puts the cursor after the new text", async () => {
    const view = makeView("old text");
    await open(view);
    helper!.applyResult(action("replace", "NEW"));
    expect(view.state.doc.toString()).toBe("NEW");
    expect(view.state.selection.main.head).toBe(3);
  });

  it("replace swaps only the selection when there is one", async () => {
    const view = makeView("keep OLD keep", { anchor: 5, head: 8 });
    await open(view);
    helper!.applyResult(action("replace", "NEW"));
    expect(view.state.doc.toString()).toBe("keep NEW keep");
    expect(view.state.selection.main.head).toBe(8);
  });

  it("insertAtCursor inserts at the cursor and moves the cursor behind the insertion", async () => {
    const view = makeView("ab", { anchor: 1 });
    await open(view);
    helper!.applyResult(action("insertAtCursor", "XY"));
    expect(view.state.doc.toString()).toBe("aXYb");
    expect(view.state.selection.main.head).toBe(3);
  });

  it("append adds to the end of the document", async () => {
    const view = makeView("abc", { anchor: 0 });
    await open(view);
    helper!.applyResult(action("append", "!!"));
    expect(view.state.doc.toString()).toBe("abc!!");
    expect(view.state.selection.main.head).toBe(5);
  });
});
