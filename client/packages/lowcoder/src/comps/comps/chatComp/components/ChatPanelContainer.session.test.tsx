import { render, screen, waitFor, within } from "@testing-library/react";
import { ChatPanelContainer } from "./ChatPanelContainer";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";
import {
  FakeStorage,
  createFakeStorage,
  deferred,
  registerAiRobotStore,
  silenceConsole,
  stubElementScrollTo,
  textMessage,
  thread,
} from "test/chat/chat.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

const PLACEHOLDER = trans("automator.studio.placeholder");

const recipeMessage = (actions: object[]) => ({
  id: "assistant-recipe",
  role: "assistant" as const,
  content: [{ type: "tool-call" as const, toolCallId: "c1", toolName: "execute_automator_actions", args: { actions } }],
  createdAt: new Date(1_700_000_000_000),
});

async function mountPanel(options: { reply?: (...args: any[]) => Promise<any>; storage?: FakeStorage } = {}) {
  const storage = options.storage ?? createFakeStorage();
  const access = registerAiRobotStore();
  const app = await mountAppRoot(EMPTY_APP_DSL);
  const sendMessage = jest.fn(options.reply ?? (async () => textMessage("r", "assistant", "plain reply")));
  const user = setupUser();
  render(app.wrap(<ChatPanelContainer storage={storage} messageHandler={{ sendMessage }} />));
  return { storage, sendMessage, user, access, app };
}

const lastAssistant = (storage: FakeStorage) => {
  const [threadId] = [...storage.messages.keys()];
  return storage.messages.get(threadId)!.filter((m) => m.role === "assistant").slice(-1)[0];
};
const buildOf = (storage: FakeStorage) => (lastAssistant(storage).content.find((p: any) => p.type === "tool-call") as any).result.automatorBuild;

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
});

describe("[ChatPanelContainer] history", () => {
  async function twoBuilds() {
    const storage = createFakeStorage();
    await storage.saveThread(thread("t-old", "Build alpha", 100));
    await storage.saveThread(thread("t-new", "Build beta", 200));
    await storage.saveMessages([textMessage("o", "user", "old request")], "t-old");
    await storage.saveMessages([textMessage("n", "user", "new request")], "t-new");
    return storage;
  }

  it("opens the history list, switches to an older build and back to a fresh one", async () => {
    const { user } = await mountPanel({ storage: await twoBuilds() });
    expect(await screen.findByText("new request")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: trans("automator.studio.history") }));
    await user.click(await screen.findByText("Build alpha"));
    expect(await screen.findByText("old request")).toBeTruthy();
    expect(screen.queryByText("new request")).toBeNull();

    await user.click(screen.getByRole("button", { name: new RegExp(trans("automator.studio.newBuild")) }));
    expect(screen.queryByText("old request")).toBeNull();
    expect(await screen.findByPlaceholderText(PLACEHOLDER)).toBeTruthy();
  });

  it("deletes a build from the history menu", async () => {
    const storage = await twoBuilds();
    const { user } = await mountPanel({ storage });
    await screen.findByText("new request");
    await user.click(screen.getByRole("button", { name: trans("automator.studio.history") }));
    const row = (await screen.findByText("Build beta")).closest(".aui-thread-list-item") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: trans("automator.chat.moreThreadOptions") }));
    await user.click(await screen.findByText(trans("delete")));
    await waitFor(() => expect(storage.threads.has("t-new")).toBe(false));
    expect(storage.messages.has("t-new")).toBe(false);
  });

  it("the new-build shortcut of the collapsed history starts an empty conversation", async () => {
    const { user } = await mountPanel({ storage: await twoBuilds() });
    await screen.findByText("new request");
    await user.click(screen.getByRole("button", { name: trans("automator.studio.newBuild") }));
    await waitFor(() => expect(screen.queryByText("new request")).toBeNull());
  });

  it("the history can be hidden again", async () => {
    const { user } = await mountPanel({ storage: await twoBuilds() });
    await screen.findByText("new request");
    await user.click(screen.getByRole("button", { name: trans("automator.studio.history") }));
    await screen.findByText("Build alpha");
    await user.click(screen.getByRole("button", { name: trans("automator.studio.hideHistory") }));
    expect(screen.queryByText("Build alpha")).toBeNull();
  });
});

describe("[ChatPanelContainer] editing a request", () => {
  it("re-runs the build from the edited request and replaces the later conversation", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("t", "Build", 100));
    await storage.saveMessages(
      [textMessage("u1", "user", "make a form"), textMessage("a1", "assistant", "first answer", 1_700_000_000_001)],
      "t"
    );
    const { user, sendMessage } = await mountPanel({ storage });
    await screen.findByText("first answer");

    await user.hover(screen.getByText("make a form"));
    await user.click(await screen.findByRole("button", { name: trans("edit") }));
    const editor = (await screen.findAllByRole("textbox")).find((el) => (el as HTMLTextAreaElement).value === "make a form")!;
    await user.clear(editor);
    await user.type(editor, "make a table");
    await user.click(screen.getByRole("button", { name: trans("automator.chat.update") }));

    expect(await screen.findByText("plain reply")).toBeTruthy();
    expect(sendMessage.mock.calls[0][0].content).toEqual([{ type: "text", text: "make a table" }]);
    await waitFor(() => expect(storage.messages.get("t")!.map((m) => m.role)).toEqual(["user", "assistant"]));
    expect(screen.queryByText("first answer")).toBeNull();
  });

  it("an edit whose build fails keeps the edited request and stores the failure with its detail", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("t", "Build", 100));
    await storage.saveMessages([textMessage("u1", "user", "make a form")], "t");
    const { user } = await mountPanel({ storage, reply: async () => Promise.reject(new Error("backend down")) });
    await screen.findByText("make a form");
    await user.click(await screen.findByRole("button", { name: trans("edit") }));
    const editor = (await screen.findAllByRole("textbox")).find((el) => (el as HTMLTextAreaElement).value === "make a form")!;
    await user.type(editor, " now");
    await user.click(screen.getByRole("button", { name: trans("automator.chat.update") }));
    expect(await screen.findByText("backend down")).toBeTruthy();
    expect(storage.messages.get("t")![0].content).toEqual([{ type: "text", text: "make a form now" }]);
  });
});

describe("[ChatPanelContainer] build card and recipe actions", () => {
  it("shows the planning card while the model is working, then drops it for a plain answer", async () => {
    const gate = deferred<any>();
    const { user } = await mountPanel({ reply: () => gate.promise });
    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "build me an app{Enter}");

    expect(await screen.findByLabelText(trans("automator.build.planningTitle"))).toBeTruthy();

    gate.resolve(textMessage("r", "assistant", "just words"));
    expect(await screen.findByText("just words")).toBeTruthy();
    await waitFor(() => expect(screen.queryByLabelText(trans("automator.build.planningTitle"))).toBeNull());
  });

  it("keeps a failed card under the conversation when the model call itself fails", async () => {
    const { user, storage } = await mountPanel({ reply: async () => Promise.reject(new Error("quota used up")) });
    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "build{Enter}");

    expect(await screen.findByText("quota used up")).toBeTruthy();
    expect(await screen.findByLabelText(trans("automator.build.failedTitle"))).toBeTruthy();
    // no recipe and no finished step: neither the preview nor the recipe button is offered
    expect(screen.queryByText(trans("automator.build.preview"))).toBeNull();
    expect(screen.queryByText(trans("automator.build.recipe"))).toBeNull();
    expect(lastAssistant(storage).content).toEqual([{ type: "text", text: `${trans("chat.errorUnknown")}\n\nquota used up` }]);
  });

  // each action reaches its own executor with the parameters mapped from the recipe; the editor has no component "ghost1"
  it.each([
    ["rename_component", { action_parameters: { new_name: "renamed" }, component_name: "ghost1" }, "error", 'Component "ghost1" not found in layout'],
    ["rename_component (no new name)", { action: "rename_component", component_name: "ghost1" }, "error", "Component and name is required"],
    ["align_component", { action_parameters: { alignment: "left" }, component_name: "ghost1" }, "error", 'Component "ghost1" not found'],
    ["align_component (default alignment)", { action: "align_component", component_name: "ghost1" }, "error", 'Component "ghost1" not found'],
    ["add_event_handler", { action_parameters: { event: "change", action_type: "executeQuery" }, component_name: "ghost1" }, "error", 'Component "ghost1" does not support event handlers'],
    ["add_event_handler (default event)", { action: "add_event_handler", component_name: "ghost1" }, "error", 'Component "ghost1" does not support event handlers'],
    ["set_global_javascript", { action_parameters: { code: "window.x = 1;" } }, "done", undefined],
    ["set_global_javascript (no code)", { action: "set_global_javascript" }, "done", undefined],
    ["set_global_css (no code)", { action: "set_global_css" }, "done", undefined],
  ])("runs %s through its executor and records the step", async (label, extra: any, status, errorText) => {
    const action = extra.action ?? label;
    const { user, storage } = await mountPanel({ reply: async () => recipeMessage([{ ...extra, action }]) });
    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "go{Enter}");
    await waitFor(() => expect(lastAssistant(storage)).toBeTruthy(), { timeout: 5000 });
    const build = buildOf(storage);
    expect(build.steps).toHaveLength(1);
    expect(build.steps[0]).toMatchObject({ action, status });
    if (errorText) expect(build.steps[0].error).toBe(errorText);
    expect(build.phase).toBe(status === "done" ? "complete" : "failed");
  });

  it("a second request in the same build is stored in the existing thread, not a new one", async () => {
    let replyCount = 0;
    const { user, storage, sendMessage } = await mountPanel({
      reply: async () => textMessage(`reply-${++replyCount}`, "assistant", "plain reply"),
    });
    const input = await screen.findByPlaceholderText(PLACEHOLDER);
    await user.type(input, "first{Enter}");
    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(1), { timeout: 5000 });
    await waitFor(() => expect(storage.messages.size).toBe(1));
    await waitFor(() => expect([...storage.messages.values()][0]).toHaveLength(2));

    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "second{Enter}");
    await waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2), { timeout: 5000 });
    await waitFor(() => expect([...storage.messages.values()][0]).toHaveLength(4));
    expect(storage.messages.size).toBe(1);
  });

  it("an executor that reports its own error marks the step as failed with that text", async () => {
    const { user, storage } = await mountPanel({
      reply: async () => recipeMessage([{ action: "rename_component", component_name: "missingComp", action_parameters: { new_name: "x" } }]),
    });
    await user.type(await screen.findByPlaceholderText(PLACEHOLDER), "rename{Enter}");
    await waitFor(() => expect(lastAssistant(storage)).toBeTruthy(), { timeout: 5000 });
    const [step] = buildOf(storage).steps;
    expect(step.status).toBe("error");
    expect(typeof step.error).toBe("string");
    expect(step.error.length).toBeGreaterThan(0);
  });
});
