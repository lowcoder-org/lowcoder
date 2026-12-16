import { render, screen, waitFor } from "@testing-library/react";
import { ChatPanelContainer } from "./ChatPanelContainer";
import { EMPTY_APP_DSL, mountAppRoot, MountedAppRoot } from "test/compHarness.test.helpers";
import {
  FakeStorage,
  createFakeStorage,
  deferred,
  registerAiRobotStore,
  silenceConsole,
  stubElementScrollTo,
  textMessage,
} from "test/chat/chat.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("react-markdown", () => require("test/chat/chat.test.helpers").realReactMarkdown());

const PLACEHOLDER = trans("automator.studio.placeholder");
const CSS_CODE = "body { color: red; }";

const actionsMessage = (actions: object[]) => ({
  id: "assistant-recipe",
  role: "assistant" as const,
  content: [
    { type: "text" as const, text: "I will build it." },
    { type: "tool-call" as const, toolCallId: "c1", toolName: "execute_automator_actions", args: { actions } },
  ],
  createdAt: new Date(1_700_000_000_000),
});

type Setup = {
  app: MountedAppRoot;
  storage: FakeStorage;
  sendMessage: jest.Mock;
  onMessageUpdate: jest.Mock;
  user: ReturnType<typeof setupUser>;
  access: ReturnType<typeof registerAiRobotStore>;
};

async function setup(reply: (...args: any[]) => Promise<any>, storage: FakeStorage = createFakeStorage()): Promise<Setup> {
  const access = registerAiRobotStore();
  const app = await mountAppRoot(EMPTY_APP_DSL);
  const sendMessage = jest.fn(reply);
  const onMessageUpdate = jest.fn();
  const user = setupUser();
  render(app.wrap(<ChatPanelContainer storage={storage} messageHandler={{ sendMessage }} onMessageUpdate={onMessageUpdate} />));
  return { app, storage, sendMessage, onMessageUpdate, user, access };
}

async function ask(user: Setup["user"], text: string) {
  await user.type(await screen.findByPlaceholderText(PLACEHOLDER), `${text}{Enter}`);
}

const storedAssistant = (storage: FakeStorage) => {
  const [threadId] = [...storage.messages.keys()];
  return storage.messages.get(threadId)!.filter((m) => m.role === "assistant").slice(-1)[0];
};

const storedBuild = (storage: FakeStorage) =>
  (storedAssistant(storage).content.find((p: any) => p.type === "tool-call") as any).result.automatorBuild;

beforeEach(() => {
  silenceConsole("log");
  stubElementScrollTo();
});

describe("[ChatPanelContainer] chat", () => {
  it("shows a loading text until the storage is ready, then the automator composer and start screen", async () => {
    const storage = createFakeStorage();
    const gate = deferred();
    storage.initialize = () => gate.promise;
    const access = registerAiRobotStore();
    const app = await mountAppRoot(EMPTY_APP_DSL);
    render(app.wrap(<ChatPanelContainer storage={storage} messageHandler={{ sendMessage: jest.fn() }} />));
    expect(access.store).toBeTruthy();

    expect(screen.getByText(trans("automator.chat.loading"))).toBeTruthy();
    gate.resolve();
    expect(await screen.findByPlaceholderText(PLACEHOLDER)).toBeTruthy();
    expect(screen.getByText(trans("automator.studio.composerNote"))).toBeTruthy();
  });

  it("uses the given placeholder over the default one", async () => {
    const access = registerAiRobotStore();
    const app = await mountAppRoot(EMPTY_APP_DSL);
    render(app.wrap(<ChatPanelContainer storage={createFakeStorage()} messageHandler={{ sendMessage: jest.fn() }} placeholder="Describe the app" />));
    expect(await screen.findByPlaceholderText("Describe the app")).toBeTruthy();
    expect(access.store).toBeTruthy();
  });

  it("sends the question with the thread id and history, stores the answer and reports the question text", async () => {
    const { user, sendMessage, onMessageUpdate, storage } = await setup(async () => textMessage("r1", "assistant", "plain answer"));

    await ask(user, "hello automator");

    expect(await screen.findByText("plain answer")).toBeTruthy();
    const [message, threadId, history] = sendMessage.mock.calls[0];
    expect(message.content).toEqual([{ type: "text", text: "hello automator" }]);
    expect(threadId).toMatch(/^thread-/);
    expect(history).toHaveLength(1);
    expect(onMessageUpdate).toHaveBeenCalledWith("hello automator");
    expect(storage.messages.get(threadId)!.map((m) => m.role)).toEqual(["user", "assistant"]);
    await waitFor(() => expect(storage.threads.get(threadId)!.title).toBe("hello automator"));
  });

  it("stores an error answer with the failure detail when the handler rejects", async () => {
    const { user, storage } = await setup(async () => Promise.reject(new Error("model down")));

    await ask(user, "build");

    expect(await screen.findByText("model down")).toBeTruthy();
    expect(screen.getByText(trans("chat.errorUnknown"))).toBeTruthy();
    expect(storedAssistant(storage).content).toEqual([{ type: "text", text: `${trans("chat.errorUnknown")}\n\nmodel down` }]);
  });

  it("opens the stored conversation of an existing thread", async () => {
    const storage = createFakeStorage();
    await storage.saveThread({ threadId: "t1", status: "regular", title: "Stored build", createdAt: 1, updatedAt: 2 });
    await storage.saveMessages([textMessage("m1", "user", "earlier question")], "t1");
    await setup(async () => textMessage("r", "assistant", "x"), storage);
    expect(await screen.findByText("earlier question")).toBeTruthy();
  });
});

describe("[ChatPanelContainer] applying a recipe", () => {
  it("runs the actions against the live editor and stores the finished build with the answer", async () => {
    const { user, app, storage } = await setup(async () =>
      actionsMessage([{ action: "set_global_css", action_parameters: { code: CSS_CODE } }])
    );

    await ask(user, "make it red");

    await waitFor(() => expect(storedAssistant(storage)).toBeTruthy(), { timeout: 5000 });
    const build = storedBuild(storage);
    expect(build.phase).toBe("complete");
    expect(build.steps).toEqual([{ action: "set_global_css", status: "done" }]);
    expect(build.version).toBe(1);
    expect(app.root().children.preload.children.css.getView()).toContain(CSS_CODE);
  });

  it("marks an unknown action as an error step and the whole build as failed", async () => {
    const { user, storage } = await setup(async () => actionsMessage([{ action: "launch_rocket" }]));

    await ask(user, "do something odd");

    await waitFor(() => expect(storedAssistant(storage)).toBeTruthy(), { timeout: 5000 });
    const build = storedBuild(storage);
    expect(build.phase).toBe("failed");
    expect(build.steps).toEqual([
      { action: "launch_rocket", status: "error", error: trans("automator.build.unsupported", { action: "launch_rocket" }) },
    ]);
  });

  it("a recipe where only some steps work is a partial build", async () => {
    const { user, storage } = await setup(async () =>
      actionsMessage([
        { action: "set_global_css", action_parameters: { code: CSS_CODE } },
        { action: "launch_rocket" },
      ])
    );

    await ask(user, "two steps");

    await waitFor(() => expect(storedAssistant(storage)).toBeTruthy(), { timeout: 8000 });
    expect(storedBuild(storage).phase).toBe("partial");
    expect(storedBuild(storage).steps.map((s: any) => s.status)).toEqual(["done", "error"]);
  });

  it("aborts the run and records a failed build when the subscription is lost before the first step", async () => {
    const { user, storage, access } = await setup(async () => {
      access.revokeAccess();
      return actionsMessage([{ action: "set_global_css", action_parameters: { code: CSS_CODE } }]);
    });

    await ask(user, "lose access");

    await waitFor(() => expect(storedAssistant(storage)).toBeTruthy(), { timeout: 5000 });
    const build = storedBuild(storage);
    // the access check runs before each step, outside the step's own error handling: it aborts the whole run
    expect(build.phase).toBe("failed");
    expect(build.steps).toEqual([]);
    const texts = storedAssistant(storage).content.filter((p: any) => p.type === "text").map((p: any) => p.text);
    expect(texts[texts.length - 1]).toBe(`${trans("chat.errorUnknown")}\n\n${trans("automator.chat.accessRequired")}`);
  });
});
