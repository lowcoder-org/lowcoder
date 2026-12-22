import "comps/queries/queryComp";
import React from "react";
import { Provider } from "react-redux";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createTestStore } from "test/pageHarness.test.helpers";
import { QueryApi } from "api/queryApi";
import { useRootCompInstance } from "pages/editor/useRootCompInstance";
import { AppSummaryInfo } from "redux/reduxActions/applicationActions";
import { changeValueAction } from "lowcoder-core";

const COLD_TEST_TIMEOUT_MS = 20000;
const APP_ID = "app-root-1";
const OTHER_APP_ID = "app-root-2";
const EMPTY_DSL = { ui: { compType: "normal", comp: { container: {} } } };

function appInfo(id: string, dsl: any = EMPTY_DSL): AppSummaryInfo {
  return { id, dsl, moduleDsl: {} } as unknown as AppSummaryInfo;
}

function renderRoot(initial: { info: AppSummaryInfo; readOnly: boolean; isReady: boolean; blockEditing?: boolean }) {
  const { store } = createTestStore();
  const wrapper = ({ children }: { children: React.ReactNode }) => <Provider store={store}>{children}</Provider>;
  const hook = renderHook((p: typeof initial) => useRootCompInstance(p.info, p.readOnly, p.isReady, p.blockEditing), {
    wrapper,
    initialProps: initial,
  });
  return { ...hook, store };
}

describe("useRootCompInstance", () => {
  it("returns nothing until the app is ready, then the preloaded root with its history and id", async () => {
    const hook = renderRoot({ info: appInfo(APP_ID), readOnly: false, isReady: false });
    expect(hook.result.current?.comp ?? null).toBeNull();
    hook.rerender({ info: appInfo(APP_ID), readOnly: false, isReady: true });
    await waitFor(() => expect(hook.result.current?.comp).toBeTruthy(), { timeout: 10000 });
    expect(hook.result.current?.appId).toBe(APP_ID);
    expect(hook.result.current?.comp?.preloaded).toBe(true);
    expect(hook.result.current?.comp?.preloadId).toBe(`app-${APP_ID}`);
    expect(hook.result.current?.history).toBeDefined();
  }, COLD_TEST_TIMEOUT_MS);

  it("builds a new root for another app and keeps the old one for an unchanged app", async () => {
    const info = appInfo(APP_ID);
    const hook = renderRoot({ info, readOnly: false, isReady: true });
    await waitFor(() => expect(hook.result.current?.comp).toBeTruthy(), { timeout: 10000 });
    const first = hook.result.current;
    hook.rerender({ info, readOnly: false, isReady: true });
    expect(hook.result.current?.comp).toBe(first?.comp);
    hook.rerender({ info: appInfo(OTHER_APP_ID), readOnly: false, isReady: true });
    await waitFor(() => expect(hook.result.current?.appId).toBe(OTHER_APP_ID), { timeout: 10000 });
    await waitFor(() => expect(hook.result.current?.comp).not.toBe(first?.comp), { timeout: 10000 });
    expect(hook.result.current?.comp?.preloadId).toBe(`app-${OTHER_APP_ID}`);
  }, COLD_TEST_TIMEOUT_MS);

  it("on unmount clears the preloaded state of the root and cancels the running queries", async () => {
    const cancelAll = jest.spyOn(QueryApi, "cancelAllQuery").mockImplementation(() => undefined);
    const hook = renderRoot({ info: appInfo(APP_ID), readOnly: false, isReady: true });
    await waitFor(() => expect(hook.result.current?.comp).toBeTruthy(), { timeout: 10000 });
    const clearPreload = jest.spyOn(hook.result.current!.comp!, "clearPreload");
    expect(cancelAll).not.toHaveBeenCalled();
    hook.unmount();
    expect(clearPreload).toHaveBeenCalledTimes(1);
    expect(cancelAll).toHaveBeenCalledTimes(1);
    cancelAll.mockRestore();
  }, COLD_TEST_TIMEOUT_MS);

  it("on unmount before the root exists still cancels the running queries", () => {
    const cancelAll = jest.spyOn(QueryApi, "cancelAllQuery").mockImplementation(() => undefined);
    const hook = renderRoot({ info: appInfo(APP_ID), readOnly: false, isReady: false });
    hook.unmount();
    expect(cancelAll).toHaveBeenCalledTimes(1);
    cancelAll.mockRestore();
  });

  it.each([
    { readOnly: false, blockEditing: false, label: "an editable app", expectedCalls: 1 },
    { readOnly: true, blockEditing: false, label: "a read only app", expectedCalls: 0 },
    { readOnly: false, blockEditing: true, label: "an app whose editing is blocked", expectedCalls: 0 },
  ])("an edit in $label reaches the history $expectedCalls time(s)", async ({ readOnly, blockEditing, expectedCalls }) => {
    const hook = renderRoot({ info: appInfo(APP_ID), readOnly, isReady: true, blockEditing });
    await waitFor(() => expect(hook.result.current?.comp).toBeTruthy(), { timeout: 10000 });
    const { comp: loaded, history } = hook.result.current!;
    const comp = loaded!;
    const changed = jest.spyOn(history!, "dslChanged").mockReturnValue(false);
    act(() => {
      comp.dispatch(changeValueAction({ ...(comp.toJsonValue() as object), edited: true } as any, true));
    });
    expect(changed).toHaveBeenCalledTimes(expectedCalls);
  }, COLD_TEST_TIMEOUT_MS);
});
