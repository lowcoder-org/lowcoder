import { act, renderHook } from "@testing-library/react";
import { failure, stubApi } from "test/httpBoundary.test.helpers";
import { useWorkspaceManager } from "util/useWorkspaceManager";

const MY_ORGS_URL = (query: string) => `/users/myorg?${query}`;
const DEBOUNCE_MS = 500;

const orgEntry = (orgId: string, orgName: string, isCurrentOrg = false) => ({
  isCurrentOrg,
  orgView: { orgId, orgName, createdAt: 1, updatedAt: 2 },
});
const page = (entries: unknown[], total: number, success = true) => ({
  success,
  code: 1,
  message: "",
  data: { data: entries, total, pageNum: 1, pageSize: 10 },
});

function stubOrgs(routes: Record<string, unknown>) {
  return stubApi({ get: routes as any });
}

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("useWorkspaceManager", () => {
  afterEach(() => jest.useRealTimers()); // also when an assertion failed while fake timers were installed

  it("loads page 1 on mount with the default page size and maps the organizations", async () => {
    const api = stubOrgs({
      [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([orgEntry("o1", "First", true), orgEntry("o2", "Second")], 25),
    });
    const { result } = renderHook(() => useWorkspaceManager({}));
    expect(result.current.isLoading).toBe(true);
    await act(async () => undefined);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.displayWorkspaces).toEqual([
      { id: "o1", name: "First", createdAt: 1, updatedAt: 2, isCurrentOrg: true },
      { id: "o2", name: "Second", createdAt: 1, updatedAt: 2, isCurrentOrg: false },
    ]);
    expect(result.current.totalCount).toBe(25);
    expect(result.current.currentPage).toBe(1);
    expect(result.current.searchTerm).toBe("");
    expect(result.current.pageSize).toBe(10);
    expect(api.calls()).toHaveLength(1);
  });

  it("uses the given page size", async () => {
    const api = stubOrgs({ [MY_ORGS_URL("pageNum=1&pageSize=3")]: page([], 0) });
    renderHook(() => useWorkspaceManager({ pageSize: 3 }));
    await act(async () => undefined);
    expect(api.calls().map((call) => call.url)).toEqual([MY_ORGS_URL("pageNum=1&pageSize=3")]);
  });

  it("drops entries that have no organization id", async () => {
    stubOrgs({
      [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([orgEntry("o1", "Kept"), { isCurrentOrg: false }, { orgView: {} }, orgEntry("", "No id")], 4),
    });
    const { result } = renderHook(() => useWorkspaceManager({}));
    await act(async () => undefined);
    expect(result.current.displayWorkspaces.map((org) => org.id)).toEqual(["o1"]);
    expect(result.current.totalCount).toBe(4); // the server's total is reported as it is
  });

  it("keeps the previous list and count when the response is not successful", async () => {
    stubOrgs({
      [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([orgEntry("o1", "First")], 1),
      [MY_ORGS_URL("pageNum=2&pageSize=10")]: page([], 0, false),
    });
    const { result } = renderHook(() => useWorkspaceManager({}));
    await act(async () => undefined);
    await act(async () => result.current.handlePageChange(2));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.displayWorkspaces.map((org) => org.id)).toEqual(["o1"]);
    expect(result.current.totalCount).toBe(1);
  });

  it("empties the list and the count, logs, and stops loading when the request fails", async () => {
    const error = new Error("offline");
    stubOrgs({
      [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([orgEntry("o1", "First")], 1),
      [MY_ORGS_URL("pageNum=2&pageSize=10")]: () => {
        throw error;
      },
    });
    const { result } = renderHook(() => useWorkspaceManager({}));
    await act(async () => undefined);
    await act(async () => result.current.handlePageChange(2));
    expect(result.current.displayWorkspaces).toEqual([]);
    expect(result.current.totalCount).toBe(0);
    expect(result.current.isLoading).toBe(false);
    expect(console.error).toHaveBeenCalledWith("Error fetching workspaces:", error);
  });

  it("an HTTP failure on the first load leaves an empty, idle list", async () => {
    stubOrgs({ [MY_ORGS_URL("pageNum=1&pageSize=10")]: failure({ message: "boom" }) });
    const { result } = renderHook(() => useWorkspaceManager({}));
    await act(async () => undefined);
    expect(result.current.displayWorkspaces).toEqual([]);
    expect(result.current.isLoading).toBe(false);
  });

  describe("paging", () => {
    it("fetches the chosen page and remembers it", async () => {
      const api = stubOrgs({
        [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([orgEntry("o1", "A")], 30),
        [MY_ORGS_URL("pageNum=3&pageSize=10")]: page([orgEntry("o3", "C")], 30),
      });
      const { result } = renderHook(() => useWorkspaceManager({}));
      await act(async () => undefined);
      await act(async () => result.current.handlePageChange(3));
      expect(result.current.currentPage).toBe(3);
      expect(result.current.displayWorkspaces.map((org) => org.id)).toEqual(["o3"]);
      expect(api.calls()).toHaveLength(2);
    });

    it("keeps the trimmed search text when changing page", async () => {
      jest.useFakeTimers();
      const api = stubOrgs({
        [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([], 0),
        [MY_ORGS_URL("pageNum=1&pageSize=10&orgName=acme+")]: page([orgEntry("o1", "acme")], 15),
        [MY_ORGS_URL("pageNum=2&pageSize=10&orgName=acme")]: page([orgEntry("o2", "acme 2")], 15),
      });
      const { result } = renderHook(() => useWorkspaceManager({}));
      await act(async () => undefined);
      act(() => result.current.handleSearchChange("acme "));
      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS);
      });
      await act(async () => result.current.handlePageChange(2));
      expect(api.calls().map((call) => call.url).pop()).toBe(MY_ORGS_URL("pageNum=2&pageSize=10&orgName=acme"));
      expect(result.current.displayWorkspaces.map((org) => org.id)).toEqual(["o2"]);
      jest.useRealTimers();
    });

    it("a blank search text is not sent as a filter when changing page", async () => {
      jest.useFakeTimers();
      const api = stubOrgs({
        [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([], 0),
        [MY_ORGS_URL("pageNum=1&pageSize=10&orgName=++")]: page([], 0),
        [MY_ORGS_URL("pageNum=2&pageSize=10")]: page([], 0),
      });
      const { result } = renderHook(() => useWorkspaceManager({}));
      await act(async () => undefined);
      act(() => result.current.handleSearchChange("  "));
      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS);
      });
      await act(async () => result.current.handlePageChange(2));
      expect(api.calls().map((call) => call.url).pop()).toBe(MY_ORGS_URL("pageNum=2&pageSize=10"));
      jest.useRealTimers();
    });
  });

  describe("search", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("updates the text and the page at once, and queries page 1 only after the debounce", async () => {
      const api = stubOrgs({
        [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([orgEntry("o1", "A")], 30),
        [MY_ORGS_URL("pageNum=2&pageSize=10")]: page([orgEntry("o2", "B")], 30),
        [MY_ORGS_URL("pageNum=1&pageSize=10&orgName=ac")]: page([orgEntry("o9", "ac me")], 1),
      });
      const { result } = renderHook(() => useWorkspaceManager({}));
      await act(async () => undefined);
      await act(async () => result.current.handlePageChange(2));
      expect(result.current.currentPage).toBe(2);

      act(() => result.current.handleSearchChange("ac"));
      expect(result.current.searchTerm).toBe("ac");
      expect(result.current.currentPage).toBe(1); // reset at once
      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS - 1);
      });
      expect(api.calls()).toHaveLength(2); // nothing yet
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(api.calls()).toHaveLength(3);
      expect(api.calls()[2].url).toBe(MY_ORGS_URL("pageNum=1&pageSize=10&orgName=ac"));
      expect(result.current.displayWorkspaces.map((org) => org.id)).toEqual(["o9"]);
      expect(result.current.totalCount).toBe(1);
    });

    it("sends only the last of several quick changes", async () => {
      const api = stubOrgs({
        [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([], 0),
        [MY_ORGS_URL("pageNum=1&pageSize=10&orgName=abc")]: page([], 0),
      });
      const { result } = renderHook(() => useWorkspaceManager({}));
      await act(async () => undefined);
      for (const text of ["a", "ab", "abc"]) {
        act(() => result.current.handleSearchChange(text));
        await act(async () => {
          jest.advanceTimersByTime(DEBOUNCE_MS - 100);
        });
      }
      expect(api.calls()).toHaveLength(1);
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(api.calls().map((call) => call.url)).toEqual([
        MY_ORGS_URL("pageNum=1&pageSize=10"),
        MY_ORGS_URL("pageNum=1&pageSize=10&orgName=abc"),
      ]);
    });

    it("clearing the search queries without a name filter", async () => {
      const api = stubOrgs({
        [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([], 0),
        [MY_ORGS_URL("pageNum=1&pageSize=10&orgName=x")]: page([], 0),
      });
      const { result } = renderHook(() => useWorkspaceManager({}));
      await act(async () => undefined);
      act(() => result.current.handleSearchChange("x"));
      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS);
      });
      act(() => result.current.handleSearchChange(""));
      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS);
      });
      expect(api.calls().map((call) => call.url).pop()).toBe(MY_ORGS_URL("pageNum=1&pageSize=10"));
    });

    it("a pending search is cancelled when the hook unmounts", async () => {
      const api = stubOrgs({ [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([], 0) });
      const { result, unmount } = renderHook(() => useWorkspaceManager({}));
      await act(async () => undefined);
      act(() => result.current.handleSearchChange("late"));
      unmount();
      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS * 2);
      });
      expect(api.calls()).toHaveLength(1);
    });

    it("a changed page size reloads page 1 with the new size", async () => {
      const api = stubOrgs({
        [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([], 0),
        [MY_ORGS_URL("pageNum=1&pageSize=5")]: page([], 0),
      });
      const { rerender } = renderHook(({ pageSize }) => useWorkspaceManager({ pageSize }), { initialProps: { pageSize: 10 } });
      await act(async () => undefined);
      rerender({ pageSize: 5 });
      await act(async () => undefined);
      expect(api.calls().map((call) => call.url)).toEqual([MY_ORGS_URL("pageNum=1&pageSize=10"), MY_ORGS_URL("pageNum=1&pageSize=5")]);
    });
  });

  describe("refetch", () => {
    it("reloads the current page with the current search text", async () => {
      jest.useFakeTimers();
      const api = stubOrgs({
        [MY_ORGS_URL("pageNum=1&pageSize=10")]: page([], 0),
        [MY_ORGS_URL("pageNum=1&pageSize=10&orgName=+zed+")]: page([orgEntry("z", "zed")], 40), // the debounced search is sent as typed
        [MY_ORGS_URL("pageNum=2&pageSize=10&orgName=zed")]: page([orgEntry("z2", "zed 2")], 40),
      });
      const { result } = renderHook(() => useWorkspaceManager({}));
      await act(async () => undefined);
      act(() => result.current.handleSearchChange(" zed "));
      await act(async () => {
        jest.advanceTimersByTime(DEBOUNCE_MS);
      });
      await act(async () => result.current.handlePageChange(2));
      const before = api.calls().length;
      await act(async () => result.current.refetch());
      expect(api.calls().length).toBe(before + 1);
      expect(api.calls().pop()?.url).toBe(MY_ORGS_URL("pageNum=2&pageSize=10&orgName=zed"));
      jest.useRealTimers();
    });
  });
});
