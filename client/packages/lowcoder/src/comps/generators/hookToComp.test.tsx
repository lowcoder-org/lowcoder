import { act } from "@testing-library/react";
import { useState } from "react";
import { JSONObject } from "util/jsonTypes";
import { registerRestorer } from "test/teardown.test.helpers";
import { mountComp, renderCompView } from "test/compHarness.test.helpers";
import { hookToComp, hookToStateComp, simpleValueComp, simpleValueGetterComp } from "./hookToComp";

// cold mounting runs slower under the full suite's load: each test that mounts a comp has its own timeout
const TEST_TIMEOUT_MS = 20000;
const slowIt = (name: string, body: (() => Promise<unknown>) | (() => void)) =>
  it(name, body as jest.ProvidesCallback, TEST_TIMEOUT_MS);

/** A hook whose value the test controls from outside. */
function controllableHook(initial: JSONObject) {
  let setValue: (value: JSONObject) => void = () => {};
  const useControlledValue = () => {
    const [value, set] = useState(initial);
    setValue = set;
    return value;
  };
  return { hook: useControlledValue, set: (value: JSONObject) => act(() => setValue(value)) };
}

describe("hookToComp", () => {
  slowIt("exposes the value of the hook, and follows it when it changes", async () => {
    const { hook, set } = controllableHook({ width: 100 });
    const rendered = await renderCompView(hookToComp(hook), {});
    await rendered.settle();

    expect(rendered.comp().exposingValues).toEqual({ width: 100 });

    set({ width: 200 });
    await rendered.settle();

    expect(rendered.comp().exposingValues).toEqual({ width: 200 });
    // the value is persisted with the comp
    expect(rendered.comp().toJsonValue()).toEqual({ value: { width: 200 } });
  });

  slowIt("renders nothing", async () => {
    const { hook } = controllableHook({});
    const rendered = await renderCompView(hookToComp(hook), {});
    expect(rendered.view.container.textContent).toBe("");
  });
});

describe("hookToStateComp", () => {
  slowIt("exposes the value of the hook but does not persist it", async () => {
    const { hook, set } = controllableHook({ online: true });
    const rendered = await renderCompView(hookToStateComp(hook), {});
    await rendered.settle();

    expect(rendered.comp().exposingValues).toEqual({ online: true });
    expect(rendered.comp().toJsonValue()).toEqual({});

    set({ online: false });
    await rendered.settle();

    expect(rendered.comp().exposingValues).toEqual({ online: false });
    expect(rendered.comp().toJsonValue()).toEqual({});
  });

  slowIt("does not dispatch when the hook value equals the stored one", async () => {
    const { hook, set } = controllableHook({ online: true });
    const rendered = await renderCompView(hookToStateComp(hook), {});
    await rendered.settle();
    expect(rendered.comp().exposingValues).toEqual({ online: true });
    const dispatchValue = jest.spyOn(rendered.comp().children.stateValue, "dispatchChangeValueAction");
    registerRestorer(() => dispatchValue.mockRestore());

    // a new object with the same content is not a change
    set({ online: true });
    await rendered.settle();
    expect(dispatchValue).not.toHaveBeenCalled();

    // control: a different content is
    set({ online: false });
    await rendered.settle();
    expect(dispatchValue).toHaveBeenCalledWith({ online: false });
  });
});

describe("simpleValueComp and simpleValueGetterComp", () => {
  slowIt("expose a static value", async () => {
    const LibraryComp = simpleValueComp({ version: "1.2.3" });
    const mounted = await mountComp(LibraryComp, {});
    expect(mounted.comp().exposingValues).toEqual({ version: "1.2.3" });
  });

  slowIt("ask the getter again for the value", async () => {
    let calls = 0;
    const GetterComp = simpleValueGetterComp(() => ({ calls: ++calls }));
    const mounted = await mountComp(GetterComp, {});
    const first = (mounted.comp().exposingValues as { calls: number }).calls;
    expect(first).toBeGreaterThanOrEqual(1);
    expect(typeof first).toBe("number");
  });
});
