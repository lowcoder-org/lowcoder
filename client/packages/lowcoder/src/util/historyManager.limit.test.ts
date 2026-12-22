import { HistoryManager } from "util/historyManager";

describe("HistoryManager", () => {
  it("starts empty, and nothing can be undone or redone", () => {
    const manager = new HistoryManager<string>();
    expect(manager.isEmpty()).toBe(true);
    expect(manager.last()).toBeNull();
    expect(manager.next()).toBeNull();
  });

  it("is not empty after an add, and a single entry cannot be undone (there is nothing before it)", () => {
    const manager = new HistoryManager<string>();
    manager.add("a");
    expect(manager.isEmpty()).toBe(false);
    expect(manager.last()).toBeNull();
    expect(manager.next()).toBeNull();
  });

  it("clear forgets everything, and the manager works again afterwards", () => {
    const manager = new HistoryManager<number>();
    manager.add(1);
    manager.add(2);
    manager.clear();
    expect(manager.isEmpty()).toBe(true);
    expect(manager.last()).toBeNull();
    manager.add(3);
    manager.add(4);
    expect(manager.last()).toBe(3);
  });

  it("clear also forgets the redo entries", () => {
    const manager = new HistoryManager<number>();
    manager.add(1);
    manager.add(2);
    manager.last();
    manager.clear();
    expect(manager.next()).toBeNull();
  });

  it("walks back and forth through the entries", () => {
    const manager = new HistoryManager<string>();
    ["a", "b", "c"].forEach((x) => manager.add(x));
    expect(manager.last()).toBe("b");
    expect(manager.last()).toBe("a");
    expect(manager.last()).toBeNull();
    expect(manager.next()).toBe("b");
    expect(manager.next()).toBe("c");
    expect(manager.next()).toBeNull();
  });

  it("an add after an undo drops the redo entries", () => {
    const manager = new HistoryManager<string>();
    ["a", "b", "c"].forEach((x) => manager.add(x));
    manager.last(); // at b
    manager.add("d");
    expect(manager.next()).toBeNull(); // c is not reachable any more
    expect(manager.last()).toBe("b");
    expect(manager.next()).toBe("d");
  });

  it("keeps only the newest `limit` entries", () => {
    const manager = new HistoryManager<number>(3);
    [1, 2, 3, 4, 5].forEach((x) => manager.add(x));
    expect(manager.last()).toBe(4);
    expect(manager.last()).toBe(3);
    expect(manager.last()).toBeNull(); // 1 and 2 were dropped
  });

  it("the default limit is 50", () => {
    const manager = new HistoryManager<number>();
    for (let i = 1; i <= 60; i++) manager.add(i);
    let steps = 0;
    while (manager.last() !== null) steps++;
    expect(steps).toBe(49); // 50 entries kept, 49 steps back from the newest
  });

  it("a limit of one keeps a single entry that can neither be undone nor redone", () => {
    const manager = new HistoryManager<number>(1);
    manager.add(1);
    manager.add(2);
    expect(manager.isEmpty()).toBe(false);
    expect(manager.last()).toBeNull();
    expect(manager.next()).toBeNull();
  });

  it("an entry added at the limit after an undo still replaces the redo branch", () => {
    const manager = new HistoryManager<number>(3);
    [1, 2, 3].forEach((x) => manager.add(x));
    manager.last(); // at 2
    manager.add(9);
    expect(manager.next()).toBeNull();
    expect(manager.last()).toBe(2);
    expect(manager.next()).toBe(9);
  });
});
