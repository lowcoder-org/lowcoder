import log from "loglevel";
import {
  clearLocalStorageKeeping,
  getHomeLayout,
  getHomeListSort,
  HomeListSort,
  PRESERVED_PREFERENCE_KEYS,
  saveHomeLayout,
  saveHomeListSort,
} from "./localStorageUtil";

/** The stored preferences of the app list, and the storage clear of a sign-out (#887). */
const LAYOUT_KEY = "lowcoder_home_layout";
const SORT_KEY = "lowcoder_home_list_sort";
const UNRELATED_KEY = "unrelated_session_key";

beforeEach(() => localStorage.clear());

const dump = (step: string) =>
  console.log(`[localStorageUtil] ${step}`, Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])));

describe("the stored view", () => {
  test("is read back", () => {
    saveHomeLayout("list");
    dump("saved list");
    expect(getHomeLayout()).toBe("list");
    saveHomeLayout("card");
    expect(getHomeLayout()).toBe("card");
  });

  test("is the card view for no value and for an unknown one", () => {
    expect(getHomeLayout()).toBe("card");
    localStorage.setItem(LAYOUT_KEY, "tiles");
    dump("unknown view");
    expect(getHomeLayout()).toBe("card");
  });
});

describe("the stored sort", () => {
  test("is read back", () => {
    const sort: HomeListSort = { column: "creator", order: "descend" };
    saveHomeListSort(sort);
    dump("saved sort");
    expect(getHomeListSort()).toEqual(sort);
  });

  test("is removed by a cleared sort", () => {
    saveHomeListSort({ column: "name", order: "ascend" });
    saveHomeListSort(null);
    dump("cleared");
    expect(localStorage.getItem(SORT_KEY)).toBeNull();
    expect(getHomeListSort()).toBeNull();
  });

  test("is none for a value that is not JSON, with one warning", () => {
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    localStorage.setItem(SORT_KEY, "{name");
    expect(getHomeListSort()).toBeNull();
    console.log("[localStorageUtil] warnings", warn.mock.calls);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test.each([
    '{"column":"size","order":"ascend"}',
    '{"column":"name","order":"up"}',
    '{"column":"name"}',
    "null",
    '"name"',
  ])("is none for the value %s", (value) => {
    localStorage.setItem(SORT_KEY, value);
    const sort = getHomeListSort();
    console.log("[localStorageUtil] stored", value, "read", sort);
    expect(sort).toBeNull();
  });
});

describe("clearLocalStorageKeeping", () => {
  test("keeps the listed keys and removes every other one", () => {
    localStorage.setItem(LAYOUT_KEY, "list");
    localStorage.setItem(SORT_KEY, '{"column":"name","order":"ascend"}');
    localStorage.setItem(UNRELATED_KEY, "session");
    dump("before");

    clearLocalStorageKeeping(PRESERVED_PREFERENCE_KEYS);
    dump("after");

    expect(localStorage.getItem(LAYOUT_KEY)).toBe("list");
    expect(localStorage.getItem(SORT_KEY)).toBe('{"column":"name","order":"ascend"}');
    expect(localStorage.getItem(UNRELATED_KEY)).toBeNull();
  });

  test("writes nothing for a listed key that was absent", () => {
    localStorage.setItem(UNRELATED_KEY, "session");
    clearLocalStorageKeeping([LAYOUT_KEY]);
    dump("after");
    expect(localStorage.getItem(LAYOUT_KEY)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  test("goes on with the next key when a value cannot be written back", () => {
    localStorage.setItem(LAYOUT_KEY, "list");
    localStorage.setItem(SORT_KEY, "sort");
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    const setItem = Storage.prototype.setItem;
    const refusing = jest.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key === LAYOUT_KEY) {
        throw new DOMException("full", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    });

    clearLocalStorageKeeping([LAYOUT_KEY, SORT_KEY]);
    refusing.mockRestore();
    dump("after a refused write");

    expect(warn).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(LAYOUT_KEY)).toBeNull();
    expect(localStorage.getItem(SORT_KEY)).toBe("sort");
  });

  test("still clears when a value cannot be read", () => {
    localStorage.setItem(UNRELATED_KEY, "session");
    localStorage.setItem(SORT_KEY, "sort");
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    const getItem = Storage.prototype.getItem;
    const refusing = jest.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
      if (key === LAYOUT_KEY) {
        throw new DOMException("blocked", "SecurityError");
      }
      return getItem.call(this, key);
    });

    clearLocalStorageKeeping([LAYOUT_KEY, SORT_KEY]);
    refusing.mockRestore();
    dump("after a refused read");

    expect(warn).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(UNRELATED_KEY)).toBeNull();
    expect(localStorage.getItem(SORT_KEY)).toBe("sort");
  });

  test("does not stop on a refused clear", () => {
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    const refusing = jest.spyOn(Storage.prototype, "clear").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });

    expect(() => clearLocalStorageKeeping([LAYOUT_KEY])).not.toThrow();
    refusing.mockRestore();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("passes on an error that is not the browser's refusal", () => {
    localStorage.setItem(LAYOUT_KEY, "list");
    const refusing = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new TypeError("not a storage refusal");
    });

    expect(() => clearLocalStorageKeeping([LAYOUT_KEY])).toThrow(TypeError);
    refusing.mockRestore();
  });
});
