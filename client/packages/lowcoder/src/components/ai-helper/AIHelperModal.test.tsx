import { screen, waitFor, within } from "@testing-library/react";
import { EditorContext } from "comps/editorState";
import { AIHelperModal } from "./AIHelperModal";
import { AIHelperProvider, useAIHelper } from "./context/AIHelperController";
import { AI_HELPER_APPLY_TOOL, AIHelperTarget } from "./types";
import { createQueryDispatch, silenceConsole, stubElementScrollTo } from "test/chat/chat.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

const STORAGE_KEY = "lc_ai_selected_query";
const TARGET: AIHelperTarget = { id: "field-1", kind: "json", label: "Chart option" };

let helper: ReturnType<typeof useAIHelper>;
function Probe() {
  helper = useAIHelper();
  return null;
}

const queryComp = (name: string, type?: string) => ({ children: { name: { getView: () => name }, compType: { getView: () => type } } });

function editorStateFor(queries: Array<ReturnType<typeof queryComp>> | Error, dispatch: (action: any) => void) {
  return {
    getQueriesComp: () => {
      if (queries instanceof Error) throw queries;
      return { getView: () => queries };
    },
    rootComp: { dispatch },
  } as any;
}

function renderModal(options: { queries?: any; dispatch?: (action: any) => void; structure?: Record<string, any>; withoutEditor?: boolean } = {}) {
  const dispatch = options.dispatch ?? jest.fn();
  const onApply = jest.fn();
  const user = setupUser();
  const view = renderPage(
    <EditorContext.Provider value={options.withoutEditor ? (undefined as any) : editorStateFor(options.queries ?? [queryComp("modelA", "js"), queryComp("modelB")], dispatch)}>
      <AIHelperProvider>
        <Probe />
        <AIHelperModal />
      </AIHelperProvider>
    </EditorContext.Provider>,
    { preloadedState: { entities: { datasource: { structure: options.structure ?? {} } } } as any }
  );
  return { ...view, user, onApply, dispatch };
}

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
  restoreLocalStorageItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
});

describe("[AIHelperModal] shell", () => {
  it("renders nothing outside a provider", () => {
    const { container } = renderPage(<AIHelperModal />);
    expect(container.firstChild).toBeNull();
  });

  it("stays closed until the helper is opened and shows the target label when it opens", async () => {
    renderModal();
    expect(screen.queryByRole("dialog", { name: "AI Helper" })).toBeNull();

    helper!.openHelper({ target: TARGET });

    const dialog = await screen.findByRole("dialog", { name: "AI Helper" });
    expect(within(dialog).getByText("Chart option")).toBeTruthy();
    expect(within(dialog).getByText("AI query:")).toBeTruthy();
  });

  it("without a model query it asks to select one and the Close button closes the helper", async () => {
    const { user } = renderModal();
    helper!.openHelper({ target: TARGET });
    const dialog = await screen.findByRole("dialog", { name: "AI Helper" });
    expect(within(dialog).getByText("Select the model query that should handle AI requests.")).toBeTruthy();
    expect(within(dialog).queryByPlaceholderText("Ask about this field...")).toBeNull();

    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "AI Helper" })).toBeNull());
    expect(helper!.open).toBe(false);
  });

  it("the header close button closes the helper", async () => {
    const { user } = renderModal();
    helper!.openHelper({ target: TARGET });
    await user.click(await screen.findByRole("button", { name: "Close AI Helper" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "AI Helper" })).toBeNull());
  });

  it("takes the stored query name over on opening and then shows the chat composer", async () => {
    localStorage.setItem(STORAGE_KEY, "modelA");
    renderModal();
    helper!.openHelper({ target: TARGET });
    expect(await screen.findByPlaceholderText("Ask about this field...")).toBeTruthy();
    expect(helper!.helperQueryName).toBe("modelA");
  });

  it("lists the editor's queries as 'name (type)' options and selecting one stores it", async () => {
    const { user } = renderModal();
    helper!.openHelper({ target: TARGET });
    const dialog = await screen.findByRole("dialog", { name: "AI Helper" });

    await user.click(within(dialog).getByRole("combobox"));
    expect(await screen.findByText("modelA (js)")).toBeTruthy();
    // the role="option" nodes of rc-select are an accessibility mirror; the clickable rows carry the option class
    await user.click(document.querySelector(".ant-select-item-option[title='modelB']") as HTMLElement);

    await waitFor(() => expect(helper!.helperQueryName).toBe("modelB"));
    expect(localStorage.getItem(STORAGE_KEY)).toBe("modelB");
    expect(await screen.findByPlaceholderText("Ask about this field...")).toBeTruthy();
  });

  it("picks up a query name stored after the page loaded when the helper is opened", async () => {
    renderModal();
    localStorage.setItem(STORAGE_KEY, "modelB");
    helper!.openHelper({ target: TARGET });
    await waitFor(() => expect(helper!.helperQueryName).toBe("modelB"));
  });

  it("clearing the selected query goes back to asking for one", async () => {
    localStorage.setItem(STORAGE_KEY, "modelA");
    const { user } = renderModal();
    helper!.openHelper({ target: TARGET });
    const dialog = await screen.findByRole("dialog", { name: "AI Helper" });
    expect(await screen.findByPlaceholderText("Ask about this field...")).toBeTruthy();

    await user.hover(dialog.querySelector(".ant-select")!);
    await user.click(dialog.querySelector(".ant-select-clear") as HTMLElement);

    await waitFor(() => expect(helper!.helperQueryName).toBe(""));
    expect(screen.queryByPlaceholderText("Ask about this field...")).toBeNull();
  });

  it("offers no query options when there is no editor", async () => {
    const { user } = renderModal({ withoutEditor: true });
    helper!.openHelper({ target: TARGET });
    const dialog = await screen.findByRole("dialog", { name: "AI Helper" });
    await user.click(within(dialog).getByRole("combobox"));
    expect(await screen.findByText("No queries found")).toBeTruthy();
  });

  it("shows 'No queries found' when the editor cannot list queries", async () => {
    const { user } = renderModal({ queries: new Error("no queries comp") });
    helper!.openHelper({ target: TARGET });
    const dialog = await screen.findByRole("dialog", { name: "AI Helper" });
    await user.click(within(dialog).getByRole("combobox"));
    expect(await screen.findByText("No queries found")).toBeTruthy();
  });
});

describe("[AIHelperModal] conversation", () => {
  const applyReply = (args: object) => ({
    role: "assistant",
    content: [
      { type: "text", text: "Here is the option." },
      { type: "tool-call", toolCallId: "call-1", toolName: AI_HELPER_APPLY_TOOL, args },
    ],
  });

  it("sends the typed question with the field context and offers the generated value for applying", async () => {
    localStorage.setItem(STORAGE_KEY, "modelA");
    const { dispatch, actions } = createQueryDispatch(() => applyReply({ value: '{"series":[]}', mode: "replace", label: "Apply option JSON", language: "json" }));
    const { user } = renderModal({ dispatch });
    const onApply = jest.fn();
    helper!.openHelper({ target: { ...TARGET, currentValue: "{}" }, onApply });

    await user.type(await screen.findByPlaceholderText("Ask about this field..."), "make a bar chart{Enter}");

    expect(await screen.findByText("Here is the option.")).toBeTruthy();
    expect(actions[0].name).toBe("modelA");
    const ai = actions[0].action.args.ai.value;
    expect(ai.mode).toBe("helper");
    expect(ai.messages[ai.messages.length - 1]).toEqual({ role: "user", content: "make a bar chart" });
    expect(ai.target).toMatchObject({ id: "field-1", kind: "json", currentValue: "{}" });

    await user.click(screen.getByRole("button", { name: trans("automator.chat.toolCalls", { count: 1 }) }));
    expect(await screen.findByText("Apply option JSON")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0]).toEqual({
      id: AI_HELPER_APPLY_TOOL,
      label: "Apply option JSON",
      value: '{"series":[]}',
      mode: "replace",
      language: "json",
    });
    expect(onApply.mock.calls[0][1]).toMatchObject({ id: "field-1" });
  });

  it("an apply call without a label is offered as 'Apply'", async () => {
    localStorage.setItem(STORAGE_KEY, "modelA");
    const { dispatch } = createQueryDispatch(() => applyReply({ value: "x", mode: "append" }));
    const { user } = renderModal({ dispatch });
    const onApply = jest.fn();
    helper!.openHelper({ target: TARGET, onApply });
    await user.type(await screen.findByPlaceholderText("Ask about this field..."), "go{Enter}");
    await screen.findByText("Here is the option.");
    await user.click(screen.getByRole("button", { name: trans("automator.chat.toolCalls", { count: 1 }) }));
    expect(await screen.findByText("Generated value")).toBeTruthy();
    // the row's label ("Apply" by default) and its button both read "Apply"
    expect(screen.getAllByText("Apply")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0]).toMatchObject({ label: "Apply", value: "x", mode: "append" });
  });

  it("a failing query shows its message as an assistant error and the conversation can go on", async () => {
    localStorage.setItem(STORAGE_KEY, "modelA");
    const { dispatch } = createQueryDispatch(() => Promise.reject(new Error("quota exhausted")));
    const { user } = renderModal({ dispatch });
    helper!.openHelper({ target: TARGET });
    await user.type(await screen.findByPlaceholderText("Ask about this field..."), "hi{Enter}");
    expect(await screen.findByText("quota exhausted")).toBeTruthy();
    await user.type(screen.getByPlaceholderText("Ask about this field..."), "again");
    expect((screen.getByPlaceholderText("Ask about this field...") as HTMLTextAreaElement).value).toBe("again");
  });

  it("a failure without a message falls back to 'AI Helper failed'", async () => {
    localStorage.setItem(STORAGE_KEY, "modelA");
    const { dispatch } = createQueryDispatch(() => Promise.reject({}));
    const { user } = renderModal({ dispatch });
    helper!.openHelper({ target: TARGET });
    await user.type(await screen.findByPlaceholderText("Ask about this field..."), "hi{Enter}");
    expect(await screen.findByText("AI Helper failed")).toBeTruthy();
  });

  it("passes the loaded datasource structure of the target to the model", async () => {
    localStorage.setItem(STORAGE_KEY, "modelA");
    const { dispatch, actions } = createQueryDispatch(() => ({ role: "assistant", content: [{ type: "text", text: "ok" }] }));
    const { user } = renderModal({ dispatch, structure: { ds1: [{ name: "orders", columns: [{ name: "id", type: "int" }] }] } });
    helper!.openHelper({ target: { id: "q", kind: "sql", datasourceId: "ds1", queryType: "postgres" } });
    await user.type(await screen.findByPlaceholderText("Ask about this field..."), "count orders{Enter}");
    await screen.findByText("ok");
    expect(actions[0].action.args.ai.value.target.datasourceSchema).toEqual({ orders: "table", "orders.id": "int" });
  });
});
