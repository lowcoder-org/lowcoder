import { act, renderHook } from "@testing-library/react";
import { useHomeListSort } from "./useHomeListSort";

/** The sort state of the home and folder lists (#887). */
const SORT_KEY = "lowcoder_home_list_sort";

beforeEach(() => localStorage.clear());

test("starts with the stored sort, read once", () => {
  localStorage.setItem(SORT_KEY, '{"column":"type","order":"descend"}');
  const read = jest.spyOn(Storage.prototype, "getItem");

  const { result, rerender } = renderHook(() => useHomeListSort());
  rerender();
  rerender();

  console.log("[useHomeListSort] initial", result.current[0], "reads", read.mock.calls);
  expect(result.current[0]).toEqual({ column: "type", order: "descend" });
  expect(read.mock.calls.filter(([key]) => key === SORT_KEY)).toHaveLength(1);
  read.mockRestore();
});

test("stores a new sort and returns it", () => {
  const { result } = renderHook(() => useHomeListSort());
  expect(result.current[0]).toBeNull();

  act(() => result.current[1]({ column: "creator", order: "ascend" }));

  console.log("[useHomeListSort] after a change", result.current[0], localStorage.getItem(SORT_KEY));
  expect(result.current[0]).toEqual({ column: "creator", order: "ascend" });
  expect(localStorage.getItem(SORT_KEY)).toBe('{"column":"creator","order":"ascend"}');
});

test("removes the stored sort with a cleared one", () => {
  localStorage.setItem(SORT_KEY, '{"column":"name","order":"ascend"}');
  const { result } = renderHook(() => useHomeListSort());

  act(() => result.current[1](null));

  expect(result.current[0]).toBeNull();
  expect(localStorage.getItem(SORT_KEY)).toBeNull();
});
