import {
  registerCheck,
  registerRestorer,
  restoreLocalStorageItem,
  restoreProperty,
  runTeardown,
} from "test/teardown.test.helpers";

const ORIGINAL = "original";
const CHANGED = "changed";
const CHECK_FAILURE = "check failed";
const SECOND_CHECK_FAILURE = "second check failed";

const STORAGE_KEY_PRESENT = "teardown-test-present";
const STORAGE_KEY_ABSENT = "teardown-test-absent";

const subject = { value: ORIGINAL };

describe("teardown helper", () => {
  // The two tests below run in this order in one file: the second sees what the afterEach did after the first.
  it("changes a boundary and registers its restorer", () => {
    subject.value = CHANGED;
    registerRestorer(() => {
      subject.value = ORIGINAL;
    });
    expect(subject.value).toBe(CHANGED);
  });

  it("starts the next test with the original boundary", () => {
    console.log(`[teardown] value at the start of the second test: ${subject.value}`);
    expect(subject.value).toBe(ORIGINAL);
  });

  it("runs restorers in reverse order of registration", () => {
    const order: string[] = [];
    registerRestorer(() => order.push("first"));
    registerRestorer(() => order.push("second"));
    runTeardown();
    expect(order).toEqual(["second", "first"]);
  });

  it("runs the checks before the restorers, still runs every restorer when a check throws, and throws the FIRST error", () => {
    subject.value = CHANGED;
    let valueSeenByCheck = "";
    registerRestorer(() => {
      subject.value = ORIGINAL;
    });
    registerCheck(() => {
      valueSeenByCheck = subject.value;
      throw new Error(CHECK_FAILURE);
    });
    registerCheck(() => {
      throw new Error(SECOND_CHECK_FAILURE);
    });
    expect(() => runTeardown()).toThrow(new Error(CHECK_FAILURE));
    expect(valueSeenByCheck).toBe(CHANGED);
    expect(subject.value).toBe(ORIGINAL);
  });

  it("still runs the other restorers when one restorer throws", () => {
    let secondRan = false;
    registerRestorer(() => {
      secondRan = true;
    });
    registerRestorer(() => {
      throw new Error("restorer failed");
    });
    expect(() => runTeardown()).toThrow("restorer failed");
    expect(secondRan).toBe(true);
  });

  it("empties both lists after a run: a check does not fire twice and a restorer does not run twice", () => {
    let checkCalls = 0;
    let restoreCalls = 0;
    registerCheck(() => {
      checkCalls += 1;
    });
    registerRestorer(() => {
      restoreCalls += 1;
    });
    runTeardown();
    runTeardown();
    expect(checkCalls).toBe(1);
    expect(restoreCalls).toBe(1);
  });

  it("restoreProperty puts back a descriptor, and removes a property that did not exist", () => {
    const target: Record<string, unknown> = { kept: "before" };
    const keptDescriptor = Object.getOwnPropertyDescriptor(target, "kept");
    restoreProperty(target, "kept", keptDescriptor);
    restoreProperty(target, "added", undefined);
    target.kept = "after";
    target.added = "new";
    runTeardown();
    expect(target.kept).toBe("before");
    expect("added" in target).toBe(false);
  });

  it("restoreLocalStorageItem puts back a value and removes an entry that did not exist", () => {
    localStorage.setItem(STORAGE_KEY_PRESENT, "before");
    localStorage.removeItem(STORAGE_KEY_ABSENT);
    restoreLocalStorageItem(STORAGE_KEY_PRESENT);
    restoreLocalStorageItem(STORAGE_KEY_ABSENT);
    localStorage.setItem(STORAGE_KEY_PRESENT, "after");
    localStorage.setItem(STORAGE_KEY_ABSENT, "new");
    runTeardown();
    expect(localStorage.getItem(STORAGE_KEY_PRESENT)).toBe("before");
    expect(localStorage.getItem(STORAGE_KEY_ABSENT)).toBeNull();
    localStorage.removeItem(STORAGE_KEY_PRESENT);
  });
});
