import { act, fireEvent, screen, within } from "@testing-library/react";
import { saveAs } from "file-saver";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderAppPageWithActions } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { LeftNav } from "./LeftNav";

// the browser download is the boundary: the test sees what would be saved
jest.mock("file-saver", () => ({ saveAs: jest.fn() }));

const NAV_TIMEOUT = 20000;
const SEARCH_DEBOUNCE_MS = 500;
const DELETE_REFRESH_MS = 200;

const libraryQuery = (id: string, name: string, compType = "restApi") => ({
  id,
  name,
  createTime: 1700000000000,
  libraryQueryDSL: { query: { compType, comp: { httpMethod: "GET" } } },
});
const QUERIES = [libraryQuery("q-1", "Orders query"), libraryQuery("q-2", "Users query", "mysql")];
const TYPES_STATE = {
  entities: {
    plugins: {
      data: [
        { id: "restApi", name: "REST Api" },
        { id: "mysql", name: "MySQL" },
      ],
    },
  },
};

beforeEach(() => {
  stubMatchMedia(false);
});

function renderNav(overrides: Record<string, unknown> = {}) {
  const props = {
    queryList: QUERIES,
    addQuery: jest.fn(),
    onSelect: jest.fn(),
    setCurrentPage: jest.fn(),
    setPageSize: jest.fn(),
    currentPage: 1,
    pageSize: 10,
    total: QUERIES.length,
    setSearchValues: jest.fn(),
    searchValues: "",
    setModify: jest.fn(),
    modify: false,
    ...overrides,
  } as any;
  const rendered = renderAppPageWithActions(<LeftNav {...props} />, { preloadedState: TYPES_STATE as any });
  return { ...rendered, props };
}

const readBlobText = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });

const itemOf = (name: string) => screen.getByText(name).closest("[role='button']") as HTMLElement;

describe("LeftNav", () => {
  it(
    "lists the queries with their name and the name of their datasource type",
    () => {
      renderNav();
      expect(screen.getByText(trans("queryLibrary.allQuery"))).toBeInTheDocument();
      expect(within(itemOf("Orders query")).getByText("REST Api")).toBeInTheDocument();
      expect(within(itemOf("Users query")).getByText("MySQL")).toBeInTheDocument();
    },
    NAV_TIMEOUT
  );

  it(
    "marks only the selected query as pressed",
    () => {
      renderNav({ selectedQuery: "q-2" });
      expect(itemOf("Orders query")).toHaveAttribute("aria-pressed", "false");
      expect(itemOf("Users query")).toHaveAttribute("aria-pressed", "true");
    },
    NAV_TIMEOUT
  );

  it(
    "selects a query when it is clicked",
    async () => {
      const user = setupUser();
      const { props } = renderNav();

      await user.click(screen.getByText("Users query"));

      expect(props.onSelect).toHaveBeenCalledTimes(1);
      expect(props.onSelect).toHaveBeenCalledWith("q-2");
    },
    NAV_TIMEOUT
  );

  it.each([["Enter"], [" "]])(
    "selects a focused query with the key %j",
    (key) => {
      const { props } = renderNav();
      const item = itemOf("Orders query");

      fireEvent.keyDown(item, { key });

      expect(props.onSelect).toHaveBeenCalledWith("q-1");
    },
    NAV_TIMEOUT
  );

  it(
    "ignores other keys and keys pressed inside the item",
    () => {
      const { props } = renderNav();
      const item = itemOf("Orders query");

      fireEvent.keyDown(item, { key: "a" });
      fireEvent.keyDown(screen.getByText("Orders query"), { key: "Enter" });

      expect(props.onSelect).not.toHaveBeenCalled();
    },
    NAV_TIMEOUT
  );

  it(
    "takes the items out of the tab order and covers the list when read only",
    () => {
      const { container } = renderNav({ readOnly: true });
      expect(itemOf("Orders query")).toHaveAttribute("tabindex", "-1");
      expect(container.querySelector("[style*='width']")).not.toBeNull();
    },
    NAV_TIMEOUT
  );

  it(
    "keeps the items in the tab order when editable",
    () => {
      renderNav();
      expect(itemOf("Orders query")).toHaveAttribute("tabindex", "0");
    },
    NAV_TIMEOUT
  );

  it(
    "shows a skeleton and marks the body busy while loading",
    () => {
      const { container } = renderNav({ loading: true });
      expect(container.querySelector(".ant-skeleton")).not.toBeNull();
      expect(container.querySelector("[aria-busy='true']")).not.toBeNull();
      expect(screen.queryByText("Orders query")).toBeNull();
    },
    NAV_TIMEOUT
  );

  it(
    "shows the error with a retry button that calls onRetry",
    async () => {
      const user = setupUser();
      const onRetry = jest.fn();
      renderNav({ error: true, onRetry });
      expect(screen.getByText(trans("admin.loadError"))).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: trans("admin.retry") }));

      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Orders query")).toBeNull();
    },
    NAV_TIMEOUT
  );

  it(
    "keeps the error shown when retry is pressed and there is no handler",
    async () => {
      const user = setupUser();
      renderNav({ error: true });

      await user.click(screen.getByRole("button", { name: trans("admin.retry") }));

      expect(screen.getByText(trans("admin.loadError"))).toBeInTheDocument();
    },
    NAV_TIMEOUT
  );

  it(
    "tells that there are no queries and offers to create one in the empty list and in the head",
    async () => {
      const user = setupUser();
      const { props } = renderNav({ queryList: [], total: 0 });
      expect(screen.getByText(trans("query.noQueries"))).toBeInTheDocument();

      const newButtons = screen.getAllByText(trans("newItem"));
      expect(newButtons).toHaveLength(2);
      await user.click(newButtons[0]);
      await user.click(newButtons[1]);

      expect(props.addQuery).toHaveBeenCalledTimes(2);
    },
    NAV_TIMEOUT
  );

  describe("search", () => {
    beforeEach(() => {
      jest.useFakeTimers({ advanceTimers: true });
      registerRestorer(() => jest.useRealTimers());
    });

    it(
      "reports the empty search at the start and a typed search after the debounce, trimmed",
      async () => {
        const user = setupUser({ fakeTimers: true });
        const { props } = renderNav();
        act(() => {
          jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
        });
        expect(props.setSearchValues).toHaveBeenLastCalledWith("");

        await user.type(screen.getByPlaceholderText(trans("queryLibrary.searchPlaceholder")), "  ord ");
        expect(props.setSearchValues).toHaveBeenCalledTimes(1);
        act(() => {
          jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
        });

        expect(props.setSearchValues).toHaveBeenLastCalledWith("ord");
      },
      NAV_TIMEOUT
    );

    it(
      "does not report a search of only blanks",
      async () => {
        const user = setupUser({ fakeTimers: true });
        const { props } = renderNav();
        act(() => {
          jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
        });
        props.setSearchValues.mockClear();

        await user.type(screen.getByPlaceholderText(trans("queryLibrary.searchPlaceholder")), "   ");
        act(() => {
          jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
        });

        expect(props.setSearchValues).not.toHaveBeenCalled();
      },
      NAV_TIMEOUT
    );
  });

  describe("query menu", () => {
    async function openMenu(user: ReturnType<typeof setupUser>, name: string) {
      const item = itemOf(name);
      // the first icon is the datasource type, the last one opens the menu
      const icons = item.querySelectorAll("svg");
      const icon = icons[icons.length - 1] as SVGElement;
      await user.click(icon);
    }

    it(
      "exports the definition of the query as a json file named after the query",
      async () => {
        const user = setupUser();
        renderNav();
        await openMenu(user, "Orders query");

        await user.click(await screen.findByText(trans("queryLibrary.export")));

        expect(saveAs).toHaveBeenCalledTimes(1);
        const [blob, fileName, options] = (saveAs as unknown as jest.Mock).mock.calls[0];
        expect(fileName).toBe("Orders query");
        expect(options).toEqual({ autoBom: true });
        expect(blob.type).toBe("application/json;charset=utf-16");
        expect(JSON.parse(await readBlobText(blob))).toEqual(QUERIES[0].libraryQueryDSL);
      },
      NAV_TIMEOUT
    );

    it(
      "asks for a confirmation, then deletes the query and refreshes the list shortly after",
      async () => {
        const user = setupUser();
        const { props, actionsOfType } = renderNav();
        await openMenu(user, "Users query");

        await user.click(await screen.findByText(trans("delete")));
        expect(await screen.findByText(trans("queryLibrary.deleteQueryContent"))).toBeInTheDocument();
        expect(actionsOfType(ReduxActionTypes.DELETE_QUERY_LIBRARY_INIT)).toEqual([]);

        jest.useFakeTimers({ advanceTimers: true });
        registerRestorer(() => jest.useRealTimers());
        await user.click(await screen.findByRole("button", { name: trans("delete") }));

        expect(actionsOfType(ReduxActionTypes.DELETE_QUERY_LIBRARY_INIT)).toEqual([
          { type: ReduxActionTypes.DELETE_QUERY_LIBRARY_INIT, payload: { queryLibraryId: "q-2" } },
        ]);
        expect(props.setModify).not.toHaveBeenCalled();
        act(() => {
          jest.advanceTimersByTime(DELETE_REFRESH_MS);
        });
        expect(props.setModify).toHaveBeenCalledWith(true);
      },
      NAV_TIMEOUT
    );

    it(
      "does not select the query when its menu is used",
      async () => {
        const user = setupUser();
        const { props } = renderNav();

        await openMenu(user, "Orders query");
        await screen.findByText(trans("queryLibrary.export"));

        expect(props.onSelect).not.toHaveBeenCalled();
      },
      NAV_TIMEOUT
    );
  });

  describe("pagination", () => {
    it(
      "is hidden when there are no results",
      () => {
        const { container } = renderNav({ queryList: [], total: 0 });
        expect(container.querySelector(".ant-pagination")).toBeNull();
      },
      NAV_TIMEOUT
    );

    it(
      "goes to the page that is clicked",
      async () => {
        const user = setupUser();
        const { props, container } = renderNav({ total: 25 });
        expect(container.querySelector(".ant-pagination")).not.toBeNull();

        await user.click(container.querySelector(".ant-pagination-next") as HTMLElement);

        expect(props.setCurrentPage).toHaveBeenCalledWith(2);
        expect(props.setPageSize).not.toHaveBeenCalled();
      },
      NAV_TIMEOUT
    );
  });
});
