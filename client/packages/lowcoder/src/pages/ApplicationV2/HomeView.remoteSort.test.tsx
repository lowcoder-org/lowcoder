import { act, render, waitFor } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";
import { MemoryRouter, Route } from "react-router-dom";
import { createStore } from "redux";
import { fetchFolderElements } from "@lowcoder-ee/util/pagination/axios";
import { HomeView } from "./HomeView";
import { FolderView } from "./FolderView";
import type { HomeLayoutProps } from "./HomeLayout";

/** The sort the home and folder views ask the server for (#887). */
let mockLayoutProps: HomeLayoutProps;

jest.mock("./HomeLayout", () => ({
  HomeLayout: (props: HomeLayoutProps) => {
    mockLayoutProps = props;
    return null;
  },
}));
jest.mock("@lowcoder-ee/util/pagination/axios", () => ({ fetchFolderElements: jest.fn() }));

const SORT_KEY = "lowcoder_home_list_sort";
const ORG_ID = "org1";
const FOLDER_ID = "folder1";
const TOTAL = 30;

const store = createStore(() => ({
  ui: { users: { user: { currentOrgId: ORG_ID } }, folder: { folders: [] } },
}));

const requests = () => (fetchFolderElements as jest.Mock).mock.calls.map(([request]) => request);
const lastRequest = () => requests()[requests().length - 1];

beforeEach(() => {
  localStorage.clear();
  (fetchFolderElements as jest.Mock).mockResolvedValue({ success: true, data: [], total: TOTAL });
});

async function renderView(view: React.ReactElement, path: string, route: string) {
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Route path={route}>{view}</Route>
      </MemoryRouter>
    </Provider>
  );
  await waitFor(() => expect(mockLayoutProps.loading).toBe(false));
  console.log("[HomeView.remoteSort] requests", requests());
}

const renderHome = () => renderView(<HomeView />, "/apps", "/apps");
const renderFolder = () => renderView(<FolderView />, `/folder/${FOLDER_ID}`, "/folder/:folderId");

describe("HomeView", () => {
  test("sends no sort when none is stored", async () => {
    await renderHome();

    expect(lastRequest()).not.toHaveProperty("sortBy");
    expect(lastRequest()).not.toHaveProperty("sortOrder");
  });

  test("sends the stored sort", async () => {
    localStorage.setItem(SORT_KEY, '{"column":"name","order":"descend"}');

    await renderHome();

    expect(lastRequest()).toMatchObject({ sortBy: "name", sortOrder: "desc" });
  });

  test("starts at page 1 with a new sort, which it stores", async () => {
    await renderHome();
    act(() => mockLayoutProps.setCurrentPage(3));
    await waitFor(() => expect(lastRequest()).toMatchObject({ pageNum: 3 }));

    act(() => mockLayoutProps.onListSortChange!({ column: "creator", order: "ascend" }));

    await waitFor(() => expect(lastRequest()).toMatchObject({ pageNum: 1, sortBy: "creator", sortOrder: "asc" }));
    console.log("[HomeView.remoteSort] after the change", lastRequest(), localStorage.getItem(SORT_KEY));
    expect(localStorage.getItem(SORT_KEY)).toBe('{"column":"creator","order":"ascend"}');
    expect(mockLayoutProps.listSort).toEqual({ column: "creator", order: "ascend" });
  });
});

describe("FolderView", () => {
  test("sends the stored sort with its folder", async () => {
    localStorage.setItem(SORT_KEY, '{"column":"name","order":"descend"}');

    await renderFolder();

    expect(lastRequest()).toMatchObject({ id: FOLDER_ID, sortBy: "name", sortOrder: "desc" });
  });
});
