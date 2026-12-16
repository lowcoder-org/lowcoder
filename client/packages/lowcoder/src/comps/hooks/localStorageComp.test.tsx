import { act } from "@testing-library/react";
import log from "loglevel";
import { LocalStorageComp } from "./localStorageComp";
import { renderCompView } from "test/compHarness.test.helpers";
import { registerRestorer, restoreLocalStorageItem } from "test/teardown.test.helpers";
import { methodNamesOf, runMethod } from "test/hooks/hooks.test.helpers";

const NAMESPACE = "lowcoder_app_local_storage";
const UPDATED_EVENT = "lowcoder-localstorage-updated";
const ONE_MIB = 1024 * 1024;
const NOT_JSON = "{not json";

const stored = () => localStorage.getItem(NAMESPACE);
const values = (rendered: Awaited<ReturnType<typeof mount>>) => rendered.comp().children.values.getView();

async function mount(initialStore?: string) {
  if (initialStore !== undefined) {
    localStorage.setItem(NAMESPACE, initialStore);
  }
  return renderCompView(LocalStorageComp, {});
}

/** Runs an exposed method and lets the rendered view catch up with the model. */
async function call(rendered: Awaited<ReturnType<typeof mount>>, name: string, ...params: unknown[]) {
  act(() => {
    runMethod(rendered.comp() as any, name, ...params);
  });
  await rendered.settle();
}

let logError: jest.SpyInstance;

beforeEach(() => {
  restoreLocalStorageItem(NAMESPACE);
  localStorage.removeItem(NAMESPACE);
  logError = jest.spyOn(log, "error").mockImplementation(() => {});
  registerRestorer(() => logError.mockRestore());
});

describe("local storage hook: the view", () => {
  test("exposes an empty object when nothing is stored", async () => {
    const rendered = await mount();

    expect(values(rendered)).toEqual({});
    expect(logError).not.toHaveBeenCalled();
  });

  test("exposes what the application stored before it started", async () => {
    const rendered = await mount(JSON.stringify({ theme: "dark", count: 2 }));

    expect(values(rendered)).toEqual({ theme: "dark", count: 2 });
  });

  test("logs and exposes an empty object when the stored text is not JSON", async () => {
    const rendered = await mount(NOT_JSON);

    expect(values(rendered)).toEqual({});
    expect(logError).toHaveBeenCalledWith("application local storage invalid");
  });

  test("follows a change announced by the update event", async () => {
    const rendered = await mount(JSON.stringify({ a: 1 }));

    act(() => {
      localStorage.setItem(NAMESPACE, JSON.stringify({ a: 1, b: "two" }));
      window.dispatchEvent(new CustomEvent(UPDATED_EVENT));
    });
    await rendered.settle();

    expect(values(rendered)).toEqual({ a: 1, b: "two" });
  });

  test("treats an update event with nothing stored as an empty store", async () => {
    const rendered = await mount(JSON.stringify({ a: 1 }));

    act(() => {
      localStorage.removeItem(NAMESPACE);
      window.dispatchEvent(new CustomEvent(UPDATED_EVENT));
    });
    await rendered.settle();

    expect(values(rendered)).toEqual({});
  });

  test("logs a stored text that is not JSON when the update event arrives, and keeps the last values", async () => {
    const rendered = await mount(JSON.stringify({ a: 1 }));

    act(() => {
      localStorage.setItem(NAMESPACE, NOT_JSON);
      window.dispatchEvent(new CustomEvent(UPDATED_EVENT));
    });
    await rendered.settle();

    expect(logError).toHaveBeenCalledWith("Failed to parse localStorage:", expect.any(SyntaxError));
    expect(values(rendered)).toEqual({ a: 1 });
  });

  test("stops listening to the update event after it unmounts", async () => {
    const added = jest.spyOn(window, "addEventListener");
    const removed = jest.spyOn(window, "removeEventListener");
    registerRestorer(() => {
      added.mockRestore();
      removed.mockRestore();
    });
    const rendered = await mount(JSON.stringify({ a: 1 }));
    const registered = added.mock.calls.filter(([type]) => type === UPDATED_EVENT).map(([, listener]) => listener);
    expect(registered).toHaveLength(1);

    rendered.unmount();

    expect(removed.mock.calls.filter(([type]) => type === UPDATED_EVENT).map(([, listener]) => listener)).toEqual(registered);
  });
});

describe("local storage hook: methods", () => {
  test("exposes setItem, removeItem and clear", async () => {
    const rendered = await mount();
    expect(methodNamesOf(rendered.comp() as any)).toEqual(["setItem", "removeItem", "clear"]);
  });

  test("setItem stores the value under its key, exposes it and announces the update", async () => {
    const rendered = await mount(JSON.stringify({ keep: true }));
    const announced = jest.fn();
    window.addEventListener(UPDATED_EVENT, announced);
    registerRestorer(() => window.removeEventListener(UPDATED_EVENT, announced));

    await call(rendered, "setItem", "user", { name: "Ann" });

    expect(JSON.parse(stored() as string)).toEqual({ keep: true, user: { name: "Ann" } });
    expect(values(rendered)).toEqual({ keep: true, user: { name: "Ann" } });
    expect(announced).toHaveBeenCalledTimes(1);
  });

  test("setItem starts a store when nothing is stored yet", async () => {
    const rendered = await mount();
    expect(stored()).toBeNull();

    await call(rendered, "setItem", "first", true);

    expect(JSON.parse(stored() as string)).toEqual({ first: true });
    expect(values(rendered)).toEqual({ first: true });
  });

  test("removeItem on an empty store leaves an empty store", async () => {
    const rendered = await mount();

    await call(rendered, "removeItem", "anything");

    expect(JSON.parse(stored() as string)).toEqual({});
    expect(values(rendered)).toEqual({});
  });

  test("setItem overwrites an existing key", async () => {
    const rendered = await mount(JSON.stringify({ n: 1 }));

    await call(rendered, "setItem", "n", 2);

    expect(JSON.parse(stored() as string)).toEqual({ n: 2 });
  });

  test.each([
    ["an empty key", ["", "v"]],
    ["a non-string key", [5, "v"]],
    ["no key", []],
  ])("setItem ignores %s", async (_label, params) => {
    const rendered = await mount(JSON.stringify({ a: 1 }));

    await call(rendered, "setItem", ...params);

    expect(JSON.parse(stored() as string)).toEqual({ a: 1 });
    expect(values(rendered)).toEqual({ a: 1 });
  });

  test("setItem leaves a store of more than 1 MiB as it is", async () => {
    const big = JSON.stringify({ big: "x".repeat(ONE_MIB) });
    const rendered = await mount(big);

    await call(rendered, "setItem", "more", 1);

    expect(stored()).toBe(big);
  });

  test("setItem accepts a store that is exactly at the limit", async () => {
    const filler = "x".repeat(ONE_MIB - JSON.stringify({ big: "" }).length);
    const atLimit = JSON.stringify({ big: filler });
    expect(atLimit.length).toBe(ONE_MIB);
    const rendered = await mount(atLimit);

    await call(rendered, "setItem", "more", 1);

    expect(JSON.parse(stored() as string).more).toBe(1);
  });

  test("setItem resets a store that is not JSON to an empty one", async () => {
    const rendered = await mount(NOT_JSON);

    await call(rendered, "setItem", "a", 1);

    expect(stored()).toBe("{}");
  });

  test("removeItem deletes the key, exposes the rest and announces the update", async () => {
    const rendered = await mount(JSON.stringify({ a: 1, b: 2 }));
    const announced = jest.fn();
    window.addEventListener(UPDATED_EVENT, announced);
    registerRestorer(() => window.removeEventListener(UPDATED_EVENT, announced));

    await call(rendered, "removeItem", "a");

    expect(JSON.parse(stored() as string)).toEqual({ b: 2 });
    expect(values(rendered)).toEqual({ b: 2 });
    expect(announced).toHaveBeenCalledTimes(1);
  });

  test("removeItem of an unknown key changes nothing", async () => {
    const rendered = await mount(JSON.stringify({ a: 1 }));

    await call(rendered, "removeItem", "zzz");

    expect(JSON.parse(stored() as string)).toEqual({ a: 1 });
  });

  test.each([
    ["an empty key", [""]],
    ["a non-string key", [7]],
    ["no key", []],
  ])("removeItem ignores %s", async (_label, params) => {
    const rendered = await mount(JSON.stringify({ a: 1 }));

    await call(rendered, "removeItem", ...params);

    expect(JSON.parse(stored() as string)).toEqual({ a: 1 });
  });

  test("removeItem resets a store that is not JSON to an empty one", async () => {
    const rendered = await mount(NOT_JSON);

    await call(rendered, "removeItem", "a");

    expect(stored()).toBe("{}");
  });

  test("clear removes the store, exposes an empty object and announces the update", async () => {
    const rendered = await mount(JSON.stringify({ a: 1 }));
    const announced = jest.fn();
    window.addEventListener(UPDATED_EVENT, announced);
    registerRestorer(() => window.removeEventListener(UPDATED_EVENT, announced));

    await call(rendered, "clear");

    expect(stored()).toBeNull();
    expect(values(rendered)).toEqual({});
    expect(announced).toHaveBeenCalledTimes(1);
  });
});
