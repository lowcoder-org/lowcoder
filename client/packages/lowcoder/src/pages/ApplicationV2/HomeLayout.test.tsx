import "@testing-library/jest-dom";
import { act, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { AppTypeEnum } from "constants/applicationConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ALL_APPLICATIONS_URL } from "constants/routesURL";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  appMeta,
  folderMeta,
  homeTest,
  homeUser,
  renderHome,
  spyHistory,
  stubInnerWidth,
} from "test/home/home.test.helpers";
import { HomeLayout, HomeLayoutProps } from "./HomeLayout";

// the guide of new users is the tutorials' own component: its entry point is replaced, `createAppItemClass` stays real
jest.mock("../tutorials/HomeTutorialsV2", () => ({
  ...jest.requireActual("../tutorials/HomeTutorialsV2"),
  HomepageTourV2: () => <div data-testid="home-tour" />,
}));

const LAYOUT_KEY = "lowcoder_home_layout";
const MOBILE_WIDTH = 400;
const TOTAL = 35;
const PAGE_SIZE = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const ALPHA = appMeta({ applicationId: "a1", name: "Alpha", title: "Alpha title", createBy: "alice" });
const BRAVO = appMeta({ applicationId: "a2", name: "Bravo", applicationType: AppTypeEnum.Module, createBy: "bob" });
const FOLDER = folderMeta({ folderId: "f1", name: "Docs" });

type Setup = { layout?: "list" | "card" };

function storeLayout(layout: "list" | "card") {
  restoreLocalStorageItem(LAYOUT_KEY);
  localStorage.setItem(LAYOUT_KEY, layout);
}

function mountLayout(props: Partial<HomeLayoutProps> = {}, options: Parameters<typeof renderHome>[1] & Setup = {}) {
  storeLayout(options.layout ?? "list");
  const handlers = {
    setCurrentPage: jest.fn(),
    setPageSize: jest.fn(),
    setSearchValue: jest.fn(),
    setTypeFilterPagination: jest.fn(),
    setCategoryFilterPagination: jest.fn(),
    setModify: jest.fn(),
    setIsCreated: jest.fn(),
    onRetry: jest.fn(),
    onListSortChange: jest.fn(),
  };
  const rendered = renderHome(<HomeLayout mode="view" elements={[ALPHA, BRAVO, FOLDER]} {...handlers} {...props} />, options);
  return { ...rendered, ...handlers };
}

/** The texts of the options of the open dropdown. */
const offeredOptions = () =>
  Array.from(document.querySelectorAll(".ant-select-item-option-content")).map((node) => (node.textContent ?? "").replace(/^[\w-]+\.svg/, ""));

async function pick(user: ReturnType<typeof setupUser>, label: string, optionText: string) {
  await user.click(screen.getByRole("combobox", { name: label }));
  const options = await screen.findAllByText(optionText, { selector: ".ant-select-item-option-content *, .ant-select-item-option-content" });
  await user.click(options[options.length - 1]);
}

describe("HomeLayout frame", () => {
  homeTest("renders nothing before the user has a workspace", () => {
    const { container } = mountLayout({}, { user: homeUser({ currentOrgId: "" }) });
    expect(screen.queryByTestId("admin-resource-page")).not.toBeInTheDocument();
    expect(container.querySelector("h1")).toBeNull();
  });

  homeTest("the all-apps page names itself, links back home only from deeper pages and lists the elements, folders first", () => {
    mountLayout();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.allApplications"));
    expect(screen.getByText(trans("home.home"))).toHaveAttribute("aria-current", "page");
    const names = Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((tr) => tr.querySelectorAll("td")[0].textContent ?? "");
    expect(names.map((name) => name.replace(/^[\w-]+\.svg/, ""))).toEqual(["Docs", "Alpha title", "Bravo"]);
  });

  homeTest("with an explicit list sort the rows keep the order the server sent them in", () => {
    mountLayout({ listSort: { column: "name", order: "descend" } });
    const names = Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((tr) => (tr.querySelectorAll("td")[0].textContent ?? "").replace(/^[\w-]+\.svg/, ""));
    expect(names).toEqual(["Alpha title", "Bravo", "Docs"]);
  });

  homeTest("the heading follows the mode: folder (its title or the generic one), modules, folders and trash", () => {
    const { unmount } = mountLayout({ mode: "folder", title: "Reports" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Reports");
    unmount();

    const second = mountLayout({ mode: "folder" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.folder"));
    second.unmount();

    const third = mountLayout({ mode: "module" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.modules"));
    third.unmount();

    const fourth = mountLayout({ mode: "folders" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.allFolders"));
    fourth.unmount();

    mountLayout({ mode: "trash" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.trash"));
  });

  homeTest("the breadcrumb of a folder links to home and to the parents and marks the last item as the current page", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    mountLayout({
      mode: "folder",
      breadcrumb: [
        { text: "Docs", path: "/folder/f1" },
        { text: "Reports", path: "/folder/f2" },
      ],
    });
    expect(screen.getByText("Reports")).toHaveAttribute("aria-current", "page");

    await user.click(screen.getByRole("link", { name: trans("home.home") }));
    expect(push).toHaveBeenLastCalledWith(ALL_APPLICATIONS_URL);
    await user.click(screen.getByRole("link", { name: "Docs" }));
    expect(push).toHaveBeenLastCalledWith("/folder/f1");
  });

  homeTest("a breadcrumb link to the page the user is on does not navigate", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    mountLayout({ mode: "folder", breadcrumb: [{ text: "Docs", path: ALL_APPLICATIONS_URL }, { text: "Reports", path: "/folder/f2" }] }, { route: ALL_APPLICATIONS_URL });
    await user.click(screen.getByRole("link", { name: trans("home.home") }));
    await user.click(screen.getByRole("link", { name: "Docs" }));
    expect(push).not.toHaveBeenCalled();
  });

  homeTest("a folder page offers the folder navigator when the store holds folders, the trash does not", () => {
    const state = { ui: { folder: { folders: [FOLDER] } } } as never;
    const { unmount } = mountLayout({ mode: "folder" }, { state });
    expect(screen.getByRole("combobox", { name: trans("home.yourFolders") })).toBeInTheDocument();
    unmount();
    mountLayout({ mode: "trash" }, { state });
    expect(screen.queryByRole("combobox", { name: trans("home.yourFolders") })).not.toBeInTheDocument();
  });

  homeTest("a user in the first week without the guide gets the tour and an opened create menu, others do not", async () => {
    const fresh = homeUser({ createdTimeMs: Date.now() - DAY_MS, userStatus: { newUserGuidance: false, olderUserNonDevPopup: true } });
    const { unmount } = mountLayout({}, { user: fresh });
    expect(screen.getByTestId("home-tour")).toBeInTheDocument();
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    unmount();

    mountLayout({}, { user: homeUser({ createdTimeMs: Date.now() - 30 * DAY_MS, userStatus: { newUserGuidance: false, olderUserNonDevPopup: true } }) });
    expect(screen.queryByTestId("home-tour")).not.toBeInTheDocument();
  });
});

describe("HomeLayout create button and view mode", () => {
  homeTest("a developer gets the create button on the app lists, a viewer and the trash do not", () => {
    const { unmount } = mountLayout();
    expect(screen.getByRole("button", { name: trans("newItem") })).toBeInTheDocument();
    unmount();

    const second = mountLayout({}, { user: homeUser({ orgDev: false }) });
    expect(screen.queryByRole("button", { name: trans("newItem") })).not.toBeInTheDocument();
    second.unmount();

    mountLayout({ mode: "trash", elements: [] });
    expect(screen.queryByRole("button", { name: trans("newItem") })).not.toBeInTheDocument();
  });

  homeTest("the view switch stores the choice, and the card view shows cards instead of the table", async () => {
    const user = setupUser();
    mountLayout();
    expect(document.querySelector("table")).not.toBeNull();

    await user.click(screen.getByTitle(trans("admin.cardView")));

    expect(localStorage.getItem(LAYOUT_KEY)).toBe("card");
    expect(document.querySelector("table")).toBeNull();
    expect(screen.getByText("Alpha title")).toBeInTheDocument();

    await user.click(screen.getByTitle(trans("admin.listView")));
    expect(localStorage.getItem(LAYOUT_KEY)).toBe("list");
    expect(document.querySelector("table")).not.toBeNull();
  });

  homeTest("on a narrow window the cards are forced without overwriting the stored choice", () => {
    stubInnerWidth(MOBILE_WIDTH);
    mountLayout();
    expect(document.querySelector("table")).toBeNull();
    expect(screen.getByText("Alpha title")).toBeInTheDocument();
    expect(localStorage.getItem(LAYOUT_KEY)).toBe("list");
  });

  homeTest("the trash has no view switch and always shows its own table", () => {
    mountLayout({ mode: "trash", elements: [ALPHA] });
    expect(screen.queryByRole("radiogroup", { name: trans("admin.viewMode") })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: trans("deletePermanently") })).toBeInTheDocument();
  });

  homeTest("the collision status left by an app of the editor is cleared when a list opens", () => {
    restoreLocalStorageItem("disableCollision");
    localStorage.setItem("disableCollision", "true");
    mountLayout();
    expect(localStorage.getItem("disableCollision")).toBeNull();
  });
});

describe("HomeLayout filters", () => {
  homeTest("typing in the search box reports every change and shows the value the owner holds", async () => {
    const user = setupUser();
    const { setSearchValue } = mountLayout({ searchValue: "al" });
    const box = screen.getByRole("textbox", { name: trans("search") });
    expect(box).toHaveValue("al");

    await user.type(box, "p");
    expect(setSearchValue).toHaveBeenLastCalledWith("alp");
  });

  homeTest("choosing a type tells the owner the numeric type, and choosing a category its key", async () => {
    const user = setupUser();
    const { setTypeFilterPagination, setCategoryFilterPagination } = mountLayout();

    await pick(user, trans("home.type"), trans("home.module"));
    expect(setTypeFilterPagination).toHaveBeenLastCalledWith(2);

    await pick(user, trans("home.allCategories"), "Business");
    expect(setCategoryFilterPagination).toHaveBeenLastCalledWith("BUSINESS");
  });

  homeTest("with a filter set a clear button appears and resets the search, the type and the category", async () => {
    const user = setupUser();
    const { setSearchValue, setTypeFilterPagination, setCategoryFilterPagination } = mountLayout({ searchValue: "abc" });
    expect(screen.queryByRole("button", { name: trans("admin.clearFilters") })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: trans("admin.clearFilters") }));

    expect(setSearchValue).toHaveBeenCalledWith("");
    expect(setTypeFilterPagination).toHaveBeenCalledWith(0);
    expect(setCategoryFilterPagination).toHaveBeenCalledWith("All");
  });

  homeTest("a blank search does not count as a filter, and neither does the untouched dropdown", () => {
    mountLayout({ searchValue: "   " });
    expect(screen.queryByRole("button", { name: trans("admin.clearFilters") })).not.toBeInTheDocument();
  });

  homeTest("the type dropdown offers navigation and folders on the app lists but no folder type in the trash", async () => {
    const user = setupUser();
    const { unmount } = mountLayout();
    await user.click(screen.getByRole("combobox", { name: trans("home.type") }));
    await screen.findByRole("listbox");
    const offered = offeredOptions();
    expect(offered).toEqual([
      trans("home.all"),
      trans("home.app"),
      trans("home.module"),
      trans("home.navigation"),
      trans("home.mobileTabLayout"),
      trans("home.folder"),
    ]);
    unmount();

    const second = mountLayout({ mode: "trash", elements: [] });
    await user.click(screen.getByRole("combobox", { name: trans("home.type") }));
    await screen.findByRole("listbox");
    const trashOffered = offeredOptions();
    expect(trashOffered).toEqual([trans("home.all"), trans("home.app"), trans("home.module"), trans("home.navigation"), trans("home.mobileTabLayout")]);
    second.unmount();
  });
});

describe("HomeLayout states", () => {
  homeTest("while loading it shows a busy placeholder and none of the elements", () => {
    mountLayout({ loading: true });
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(document.querySelector(".ant-skeleton")).not.toBeNull();
    expect(screen.queryByText("Alpha title")).not.toBeInTheDocument();
  });

  homeTest("an error shows the retry banner instead of the empty message, and retry reports to the owner", async () => {
    const user = setupUser();
    const { onRetry } = mountLayout({ error: true, elements: [] });
    expect(screen.getByText(trans("admin.loadError"))).toBeInTheDocument();
    expect(screen.queryByText(trans("home.projectEmptyCanAdd"))).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: trans("admin.retry") }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  homeTest("an empty list invites a developer to create something and offers the create button", () => {
    mountLayout({ elements: [] });
    expect(screen.getByText(trans("home.projectEmptyCanAdd"))).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: trans("newItem") })).toHaveLength(2);
  });

  homeTest("an empty list tells a viewer there is nothing, without a create button", () => {
    mountLayout({ elements: [] }, { user: homeUser({ orgDev: false }) });
    expect(screen.getByText(trans("home.projectEmpty"))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: trans("newItem") })).not.toBeInTheDocument();
  });

  homeTest("an empty trash says so, and an empty result of a filter says there are no results", () => {
    const { unmount } = mountLayout({ mode: "trash", elements: [] });
    expect(screen.getByText(trans("home.trashEmpty"))).toBeInTheDocument();
    unmount();

    mountLayout({ elements: [], searchValue: "zzz" });
    expect(screen.getByText(trans("admin.noResults"))).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: trans("newItem") })).toHaveLength(1);
  });
});

describe("HomeLayout pagination", () => {
  homeTest("shows the position in the result and reports a page change, but a changed size resets through the size handler", async () => {
    const user = setupUser();
    const { setCurrentPage, setPageSize } = mountLayout({ total: TOTAL, currentPage: 1, pageSize: PAGE_SIZE });
    expect(screen.getByText(trans("admin.resultCount", { start: 1, end: PAGE_SIZE, total: TOTAL }))).toBeInTheDocument();

    await user.click(screen.getByTitle("2"));
    expect(setCurrentPage).toHaveBeenCalledWith(2);
    expect(setPageSize).not.toHaveBeenCalled();

    await user.click(screen.getByRole("combobox", { name: /page/i }));
    const size = await screen.findByText("20 / page");
    await user.click(size);
    expect(setPageSize).toHaveBeenCalledWith(20);
  });

  homeTest("no pagination without a total, in the error state or in the modules and folders lists", () => {
    const { unmount } = mountLayout({ total: 0 });
    expect(document.querySelector(".ant-pagination")).toBeNull();
    unmount();

    const second = mountLayout({ total: TOTAL, error: true });
    expect(document.querySelector(".ant-pagination")).toBeNull();
    second.unmount();

    mountLayout({ total: TOTAL, mode: "module" });
    expect(document.querySelector(".ant-pagination")).toBeNull();
  });
});

describe("HomeLayout create refresh", () => {
  homeTest("a folder page refreshes through the modify flag, the other lists through the created flag", async () => {
    const user = setupUser();
    const folderPage = mountLayout({ mode: "folder", modify: false, isCreated: false });
    await user.click(screen.getByRole("button", { name: trans("newItem") }));
    await user.click(await screen.findByRole("menuitem", { name: trans("home.folder") }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox"), "New folder");
    await user.click(within(dialog).getByRole("button", { name: trans("create") }));
    await waitFor(() => expect(folderPage.actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)).toHaveLength(1));
    act(() => folderPage.actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)[0].onSuccessCallback({}));
    expect(folderPage.setModify).toHaveBeenCalledTimes(1);
    expect(folderPage.setIsCreated).not.toHaveBeenCalled();
    folderPage.unmount();
  });

  homeTest("the app list refreshes through the created flag", async () => {
    const user = setupUser();
    const viewPage = mountLayout({ mode: "view", modify: false, isCreated: false });
    await user.click(screen.getByRole("button", { name: trans("newItem") }));
    await user.click(await screen.findByRole("menuitem", { name: trans("home.folder") }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox"), "New folder");
    await user.click(within(dialog).getByRole("button", { name: trans("create") }));
    await waitFor(() => expect(viewPage.actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)).toHaveLength(1));
    act(() => viewPage.actionsOfType(ReduxActionTypes.CREATE_FOLDER_INIT)[0].onSuccessCallback({}));
    expect(viewPage.setIsCreated).toHaveBeenCalledTimes(1);
    expect(viewPage.setModify).not.toHaveBeenCalled();
  });
});
