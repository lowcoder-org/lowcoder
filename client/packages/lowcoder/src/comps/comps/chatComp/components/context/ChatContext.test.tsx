import { act, render, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { ChatProvider, NEW_THREAD_ID, useChatContext } from "./ChatContext";
import { FIXED_DATE_MS, FakeStorage, createFakeStorage, silenceConsole, textMessage, thread } from "test/chat/chat.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { trans } from "i18n";

function mount(storage: FakeStorage) {
  const wrapper = ({ children }: { children: ReactNode }) => <ChatProvider storage={storage}>{children}</ChatProvider>;
  return renderHook(() => useChatContext(), { wrapper });
}

async function mountReady(storage: FakeStorage) {
  const hook = mount(storage);
  await waitFor(() => expect(hook.result.current.state.isInitialized).toBe(true));
  return hook;
}

let errorLog: jest.SpyInstance;

beforeEach(() => {
  silenceConsole("log");
  errorLog = silenceConsole("error");
});

it("useChatContext throws outside a ChatProvider", () => {
  silenceConsole("error");
  expect(() => renderHook(() => useChatContext())).toThrow("useChatContext must be used within ChatProvider");
});

describe("[ChatProvider] initialisation", () => {
  it("starts on the new-thread placeholder when the storage holds no threads", async () => {
    const { result } = await mountReady(createFakeStorage());
    expect(result.current.state.currentThreadId).toBe(NEW_THREAD_ID);
    expect(result.current.state.threadList).toEqual([]);
    expect(result.current.state.isLoading).toBe(false);
    expect(result.current.actions.getCurrentMessages()).toEqual([]);
  });

  it("loads every thread with its messages and opens the most recently updated one", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("a", "A", 100));
    await storage.saveThread({ ...thread("b", "B", 300), status: "archived" });
    await storage.saveThread(thread("c", "C", 200));
    await storage.saveMessages([textMessage("m1", "user", "in b")], "b");

    const { result } = await mountReady(storage);

    expect(result.current.state.currentThreadId).toBe("b");
    // the list keeps the order the storage returns (the real storage sorts by updatedAt itself)
    expect(result.current.state.threadList.map((t) => [t.threadId, t.status, t.title])).toEqual([
      ["a", "regular", "A"],
      ["b", "archived", "B"],
      ["c", "regular", "C"],
    ]);
    expect(result.current.actions.getCurrentMessages().map((m) => m.id)).toEqual(["m1"]);
    expect(result.current.state.threads.get("a")).toEqual([]);
    expect(result.current.state.lastSaved).toBeGreaterThan(0);
  });

  it("is initialised, not loading, and logs when the storage cannot be opened", async () => {
    const { result } = await mountReady(createFakeStorage(["initialize"]));
    expect(result.current.state.isLoading).toBe(false);
    expect(result.current.state.threadList).toEqual([]);
    expect(errorLog).toHaveBeenCalledWith("Failed to initialize chat data:", expect.any(Error));
  });

  it("initialises only once", async () => {
    const storage = createFakeStorage();
    const initialize = jest.spyOn(storage, "initialize");
    const { rerender } = await mountReady(storage);
    rerender();
    expect(initialize).toHaveBeenCalledTimes(1);
  });
});

describe("[ChatProvider] threads", () => {
  it("createThread adds a regular thread with the default title, saves it and returns its id", async () => {
    const dateNow = jest.spyOn(Date, "now").mockReturnValue(FIXED_DATE_MS);
    registerRestorer(() => dateNow.mockRestore());
    const storage = createFakeStorage();
    const { result } = await mountReady(storage);

    let id = "";
    await act(async () => {
      id = await result.current.actions.createThread();
    });

    expect(id).toBe(`thread-${FIXED_DATE_MS}`);
    expect(result.current.state.threadList).toEqual([{ threadId: id, status: "regular", title: trans("chat.newChatTitle") }]);
    expect(result.current.state.threads.get(id)).toEqual([]);
    expect(storage.threads.get(id)).toEqual({
      threadId: id,
      status: "regular",
      title: trans("chat.newChatTitle"),
      createdAt: FIXED_DATE_MS,
      updatedAt: FIXED_DATE_MS,
    });
  });

  it("createThread keeps the thread locally and logs when saving fails", async () => {
    const { result } = await mountReady(createFakeStorage(["saveThread"]));
    let id = "";
    await act(async () => {
      id = await result.current.actions.createThread("Custom");
    });
    expect(result.current.state.threadList.map((t) => t.title)).toEqual(["Custom"]);
    expect(id).toMatch(/^thread-/);
    expect(errorLog).toHaveBeenCalledWith("Failed to save new thread:", expect.any(Error));
  });

  it("setCurrentThread switches the current thread and its messages", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("a", "A", 100));
    await storage.saveThread(thread("b", "B", 200));
    await storage.saveMessages([textMessage("ma", "user", "a")], "a");
    const { result } = await mountReady(storage);
    expect(result.current.actions.getCurrentMessages()).toEqual([]);

    act(() => result.current.actions.setCurrentThread("a"));

    expect(result.current.actions.getCurrentMessages().map((m) => m.id)).toEqual(["ma"]);
  });

  it("updateThread changes the title locally and in the store, stamping updatedAt", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("a", "Old", 100));
    const { result } = await mountReady(storage);

    await act(async () => {
      await result.current.actions.updateThread("a", { title: "New" });
    });

    expect(result.current.state.threadList[0].title).toBe("New");
    expect(storage.threads.get("a")!.title).toBe("New");
    expect(storage.threads.get("a")!.updatedAt).toBeGreaterThan(100);
    expect(storage.threads.get("a")!.createdAt).toBe(99);
  });

  it("updateThread of a thread the store does not know changes only the local list", async () => {
    const storage = createFakeStorage();
    const { result } = await mountReady(storage);
    await act(async () => {
      await result.current.actions.updateThread("ghost", { title: "x" });
    });
    expect(storage.threads.size).toBe(0);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it("updateThread logs a failing store and keeps the local change", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("a", "Old", 100));
    const { result } = await mountReady(storage);
    storage.getThread = async () => {
      throw new Error("read failed");
    };
    await act(async () => {
      await result.current.actions.updateThread("a", { title: "New" });
    });
    expect(result.current.state.threadList[0].title).toBe("New");
    expect(errorLog).toHaveBeenCalledWith("Failed to update thread:", expect.any(Error));
  });

  it("deleteThread removes the current thread and falls back to the new-thread placeholder; other threads are kept", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("a", "A", 100));
    await storage.saveThread(thread("b", "B", 200));
    const { result } = await mountReady(storage);
    expect(result.current.state.currentThreadId).toBe("b");

    await act(async () => {
      await result.current.actions.deleteThread("a");
    });
    expect(result.current.state.currentThreadId).toBe("b");
    expect(result.current.state.threadList.map((t) => t.threadId)).toEqual(["b"]);

    await act(async () => {
      await result.current.actions.deleteThread("b");
    });
    expect(result.current.state.currentThreadId).toBe(NEW_THREAD_ID);
    expect(result.current.state.threadList).toEqual([]);
    expect(storage.threads.size).toBe(0);
  });

  it("deleteThread logs a failing store", async () => {
    const { result } = await mountReady(createFakeStorage(["deleteThread"]));
    await act(async () => {
      await result.current.actions.deleteThread("a");
    });
    expect(errorLog).toHaveBeenCalledWith("Failed to delete thread:", expect.any(Error));
  });
});

describe("[ChatProvider] messages", () => {
  it("addMessage appends to the thread and saves the message", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("a", "A", 100));
    const { result } = await mountReady(storage);

    await act(async () => {
      await result.current.actions.addMessage("a", textMessage("m1", "user", "one"));
      await result.current.actions.addMessage("a", textMessage("m2", "assistant", "two"));
    });

    expect(result.current.actions.getCurrentMessages().map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(storage.messages.get("a")!.map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("addMessage to a thread without messages starts its list", async () => {
    const { result } = await mountReady(createFakeStorage());
    await act(async () => {
      await result.current.actions.addMessage("fresh", textMessage("m1", "user", "x"));
    });
    expect(result.current.state.threads.get("fresh")!.map((m) => m.id)).toEqual(["m1"]);
  });

  it("updateMessages replaces the thread's messages locally and in the store", async () => {
    const storage = createFakeStorage();
    await storage.saveThread(thread("a", "A", 100));
    await storage.saveMessages([textMessage("old", "user", "old")], "a");
    const { result } = await mountReady(storage);

    await act(async () => {
      await result.current.actions.updateMessages("a", [textMessage("new", "user", "new")]);
    });

    expect(result.current.actions.getCurrentMessages().map((m) => m.id)).toEqual(["new"]);
    expect(storage.messages.get("a")!.map((m) => m.id)).toEqual(["new"]);
  });

  it("message writes keep the local state and log when the store rejects them", async () => {
    const { result } = await mountReady(createFakeStorage(["saveMessage", "saveMessages"]));
    await act(async () => {
      await result.current.actions.addMessage("t", textMessage("m", "user", "x"));
      await result.current.actions.updateMessages("t", [textMessage("n", "user", "y")]);
    });
    expect(result.current.state.threads.get("t")!.map((m) => m.id)).toEqual(["n"]);
    expect(errorLog).toHaveBeenCalledWith("Failed to save message:", expect.any(Error));
    expect(errorLog).toHaveBeenCalledWith("Failed to save messages:", expect.any(Error));
  });

  it("getCurrentMessages returns the same empty list for every unknown thread, so consumers do not re-render", async () => {
    const { result } = await mountReady(createFakeStorage());
    const first = result.current.actions.getCurrentMessages();
    act(() => result.current.actions.setCurrentThread("other"));
    expect(result.current.actions.getCurrentMessages()).toBe(first);
  });

  it("renders its children", async () => {
    const storage = createFakeStorage();
    const { getByText } = render(
      <ChatProvider storage={storage}>
        <span>child</span>
      </ChatProvider>
    );
    expect(getByText("child")).toBeTruthy();
  });
});
