import alasql from "alasql";
import { createChatStorage } from "./storageFactory";
import type { ChatStorage } from "../types/chatTypes";
import { chatDatabaseName, dropChatDatabase, silenceConsole, textMessage, thread } from "test/chat/chat.test.helpers";

// Real alasql over jsdom localStorage: nothing is mocked. Each test uses its own table name and drops its database.
let storage: ChatStorage;
let tableName: string;
let counter = 0;

beforeEach(async () => {
  tableName = `cov_store_${counter++}`;
  storage = createChatStorage(tableName);
  await storage.initialize();
});

afterEach(async () => {
  await dropChatDatabase(tableName);
});

describe("[storageFactory] threads", () => {
  it("returns threads newest-updated first and replaces a thread saved twice", async () => {
    await storage.saveThread(thread("old", "Old", 10));
    await storage.saveThread(thread("new", "New", 30));
    await storage.saveThread(thread("old", "Old renamed", 20));

    const all = await storage.getAllThreads();
    expect(all.map((t) => [t.threadId, t.title])).toEqual([
      ["new", "New"],
      ["old", "Old renamed"],
    ]);
    expect(await storage.getThread("old")).toEqual(thread("old", "Old renamed", 20));
  });

  it("returns null for an unknown thread id", async () => {
    expect(await storage.getThread("missing")).toBeNull();
  });

  it("deleteThread removes the thread and its messages but keeps other threads", async () => {
    await storage.saveThread(thread("a", "A", 1));
    await storage.saveThread(thread("b", "B", 2));
    await storage.saveMessage(textMessage("m-a", "user", "in a"), "a");
    await storage.saveMessage(textMessage("m-b", "user", "in b"), "b");

    await storage.deleteThread("a");

    expect(await storage.getThread("a")).toBeNull();
    expect(await storage.getMessages("a")).toEqual([]);
    expect((await storage.getMessages("b")).map((m) => m.id)).toEqual(["m-b"]);
  });
});

describe("[storageFactory] messages", () => {
  it("round-trips content, role, date and attachments, ordered by timestamp", async () => {
    const attachment = { id: "att", type: "file", name: "a.txt", contentType: "text/plain", status: { type: "complete" } };
    const later = { ...textMessage("late", "assistant", "second", 2000), attachments: [attachment] } as any;
    await storage.saveMessage(later, "t");
    await storage.saveMessage(textMessage("early", "user", "first", 1000), "t");

    const loaded = await storage.getMessages("t");

    expect(loaded.map((m) => m.id)).toEqual(["early", "late"]);
    expect(loaded[1].role).toBe("assistant");
    expect(loaded[1].content).toEqual([{ type: "text", text: "second" }]);
    expect(loaded[1].createdAt.getTime()).toBe(2000);
    expect(loaded[1].attachments).toEqual([attachment]);
    expect(loaded[0].attachments).toEqual([]);
  });

  it("saveMessage replaces a message with the same id", async () => {
    await storage.saveMessage(textMessage("m", "user", "draft"), "t");
    await storage.saveMessage(textMessage("m", "user", "final"), "t");
    const loaded = await storage.getMessages("t");
    expect(loaded).toHaveLength(1);
    expect(loaded[0].content).toEqual([{ type: "text", text: "final" }]);
  });

  it("saveMessages replaces every earlier message of the thread and leaves other threads alone", async () => {
    await storage.saveMessage(textMessage("old", "user", "old", 1), "t");
    await storage.saveMessage(textMessage("other", "user", "other", 1), "u");

    await storage.saveMessages([textMessage("n1", "user", "n1", 5), textMessage("n2", "assistant", "n2", 6)], "t");

    expect((await storage.getMessages("t")).map((m) => m.id)).toEqual(["n1", "n2"]);
    expect((await storage.getMessages("u")).map((m) => m.id)).toEqual(["other"]);
  });

  it("falls back to the plain text column for rows stored before the content column existed", async () => {
    await alasql.promise(
      `INSERT INTO ChatDB_${tableName}.messages (id, threadId, role, text, timestamp, attachments) VALUES (?, ?, ?, ?, ?, ?)`,
      ["legacy", "t", "assistant", "legacy text", 3000, "[]"]
    );
    const [loaded] = await storage.getMessages("t");
    expect(loaded.content).toEqual([{ type: "text", text: "legacy text" }]);
    expect(loaded.createdAt.getTime()).toBe(3000);
  });

  it("deleteMessages empties one thread only", async () => {
    await storage.saveMessage(textMessage("a", "user", "a"), "t");
    await storage.saveMessage(textMessage("b", "user", "b"), "u");
    await storage.deleteMessages("t");
    expect(await storage.getMessages("t")).toEqual([]);
    expect(await storage.getMessages("u")).toHaveLength(1);
  });
});

describe("[storageFactory] database lifecycle", () => {
  it("initialize can run twice on an existing database without losing data", async () => {
    await storage.saveThread(thread("keep", "Keep", 1));
    await storage.initialize();
    expect(await storage.getThread("keep")).not.toBeNull();
  });

  it("clearAllData empties threads and messages", async () => {
    await storage.saveThread(thread("a", "A", 1));
    await storage.saveMessage(textMessage("m", "user", "x"), "a");
    await storage.clearAllData();
    expect(await storage.getAllThreads()).toEqual([]);
    expect(await storage.getMessages("a")).toEqual([]);
  });

  it("resetDatabase drops the data and leaves a usable empty database", async () => {
    await storage.saveThread(thread("a", "A", 1));
    await storage.resetDatabase();
    expect(await storage.getAllThreads()).toEqual([]);
    await storage.saveThread(thread("b", "B", 2));
    expect((await storage.getAllThreads()).map((t) => t.threadId)).toEqual(["b"]);
  });
});

describe("[storageFactory] error paths", () => {
  it("initialize rethrows and logs when the database name is not valid SQL", async () => {
    const errorLog = silenceConsole("error");
    const broken = createChatStorage("bad name!");
    await expect(broken.initialize()).rejects.toBeDefined();
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("ChatDB_bad name!"), expect.anything());
  });

  it("reads degrade to empty results and writes reject when the statements cannot run", async () => {
    const errorLog = silenceConsole("error");
    // The name makes every generated statement invalid SQL, so each call reaches its catch block.
    const broken = createChatStorage("bad name!");

    expect(await broken.getThread("x")).toBeNull();
    expect(await broken.getAllThreads()).toEqual([]);
    expect(await broken.getMessages("x")).toEqual([]);
    await expect(broken.saveThread(thread("x", "X", 1))).rejects.toBeDefined();
    await expect(broken.saveMessage(textMessage("m", "user", "x"), "x")).rejects.toBeDefined();
    await expect(broken.saveMessages([textMessage("m", "user", "x")], "x")).rejects.toBeDefined();
    await expect(broken.deleteThread("x")).rejects.toBeDefined();
    await expect(broken.deleteMessages("x")).rejects.toBeDefined();
    await expect(broken.clearAllData()).rejects.toBeDefined();
    expect(errorLog.mock.calls.map((c) => c[0])).toEqual(
      expect.arrayContaining([
        "Failed to get thread:",
        "Failed to get threads:",
        "Failed to get messages:",
        "Failed to save thread:",
        "Failed to save message:",
        "Failed to save messages:",
        "Failed to delete thread:",
        "Failed to delete messages:",
        "Failed to clear all data:",
      ])
    );
  });
});

describe("[storageFactory] legacy rows and teardown errors", () => {
  it("reads rows written before the content/attachments columns existed from their plain text", async () => {
    await storage.saveThread(thread("legacy", "Legacy", 1));
    await alasql.promise(
      `INSERT INTO ChatDB_${tableName}.messages (id, threadId, role, text, timestamp) VALUES (?, ?, ?, ?, ?)`,
      ["old-1", "legacy", "user", "plain old text", 5]
    );
    const [message] = await storage.getMessages("legacy");
    expect(message.content).toEqual([{ type: "text", text: "plain old text" }]);
    expect(message.attachments).toEqual([]);
    expect(message.createdAt.getTime()).toBe(5);
  });

  it("resetDatabase and cleanup log and rethrow when the database cannot be dropped", async () => {
    const errorLog = silenceConsole("error");
    const broken = createChatStorage("bad name!");
    await expect(broken.resetDatabase()).rejects.toBeDefined();
    await expect(broken.cleanup()).rejects.toBeDefined();
    expect(errorLog.mock.calls.map((c) => c[0])).toEqual(
      expect.arrayContaining(["Failed to reset database:", "Failed to cleanup database:"])
    );
  });
});


describe("[test helper] dropChatDatabase", () => {
  it("removes the database from alasql's registry as well as from localStorage", async () => {
    const name = "cov_store_detach";
    const detachable = createChatStorage(name);
    await detachable.initialize();
    expect(Object.keys(alasql.databases)).toContain(chatDatabaseName(name));

    await dropChatDatabase(name);

    expect(Object.keys(alasql.databases)).not.toContain(chatDatabaseName(name));
    // neither the database's own entries nor its line in alasql's catalog stay behind (the outer beforeEach's database is still listed)
    expect(Object.keys(localStorage).filter((key) => key.includes(chatDatabaseName(name)))).toEqual([]);
    expect(Object.keys(JSON.parse(localStorage.getItem("alasql") ?? "{}").databases ?? {})).not.toContain(chatDatabaseName(name));
  });
});
