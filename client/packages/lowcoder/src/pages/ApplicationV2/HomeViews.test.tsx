import "@testing-library/jest-dom";
import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { AppTypeEnum } from "constants/applicationConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { axiosError, failure, RecordedRequest, stubApi } from "test/httpBoundary.test.helpers";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { appMeta, folderMeta, homeFailing, homeTest, homeUser, renderHome } from "test/home/home.test.helpers";
import { FolderView } from "./FolderView";
import { HomeView } from "./HomeView";
import { ModuleView } from "./ModuleView";
import { TrashView } from "./TrashView";

// The views around HomeLayout with the real layout and the server boundary: what they ask the server for and what they show.

const ELEMENTS_URL = "/folders/elements";
const LIST_URL = "/applications/list";
const BAD_GATEWAY = 502;
const FORBIDDEN = 403;
const DEBOUNCE_WAIT_MS = 3000;

const ALPHA = appMeta({ applicationId: "a1", name: "Alpha" });
const page = (data: unknown[], total = data.length) => ({ success: true, data, total });

async function pick(user: ReturnType<typeof setupUser>, label: string, optionText: string) {
  await user.click(screen.getByRole("combobox", { name: label }));
  const options = await screen.findAllByText(optionText, { selector: ".ant-select-item-option-content *, .ant-select-item-option-content" });
  await user.click(options[options.length - 1]);
}

beforeEach(() => {
  restoreLocalStorageItem("lowcoder_home_layout");
  restoreLocalStorageItem("lowcoder_home_list_sort");
  localStorage.setItem("lowcoder_home_layout", "list");
});

const lastParams = (http: { callsTo: (m: "get", u: string) => RecordedRequest[] }, url: string) => {
  const calls = http.callsTo("get", url);
  return calls[calls.length - 1]?.params as Record<string, unknown> | undefined;
};

describe("HomeView", () => {
  homeTest("asks for the first page of everything and lists what comes back", async () => {
    const http = stubApi({ get: { [ELEMENTS_URL]: page([ALPHA], 1) } });
    renderHome(<HomeView />);
    await screen.findByText("Alpha");
    expect(lastParams(http, ELEMENTS_URL)).toEqual({ pageNum: 1, pageSize: 10, name: "", applicationType: "ALL", category: "" });
    await waitFor(() => expect(document.title).toBe(`${trans("productName")} ${trans("home.home")}`));
  });

  homeTest("a category is sent by its key, and choosing all categories again clears it", async () => {
    const user = setupUser();
    const http = stubApi({ get: { [ELEMENTS_URL]: page([ALPHA], 1) } });
    renderHome(<HomeView />);
    await screen.findByText("Alpha");

    await pick(user, trans("home.allCategories"), "Business");
    await waitFor(() => expect(lastParams(http, ELEMENTS_URL)).toMatchObject({ category: "BUSINESS", pageNum: 1 }));

    await pick(user, trans("home.allCategories"), trans("home.allCategories"));
    await waitFor(() => expect(lastParams(http, ELEMENTS_URL)).toMatchObject({ category: "" }));
  });

  homeTest("a type is sent in the words of the server and the search only after the typing pauses", async () => {
    const user = setupUser();
    const http = stubApi({ get: { [ELEMENTS_URL]: page([ALPHA], 1) } });
    renderHome(<HomeView />);
    await screen.findByText("Alpha");

    await pick(user, trans("home.type"), trans("home.module"));
    await waitFor(() => expect(lastParams(http, ELEMENTS_URL)).toMatchObject({ applicationType: "MODULE" }));

    const before = http.callsTo("get", ELEMENTS_URL).length;
    await user.type(screen.getByRole("textbox", { name: trans("search") }), " beta ");
    expect(http.callsTo("get", ELEMENTS_URL)).toHaveLength(before);
    await waitFor(() => expect(lastParams(http, ELEMENTS_URL)).toMatchObject({ name: "beta", pageNum: 1 }), { timeout: DEBOUNCE_WAIT_MS });
  });

  homeTest("a failed request shows the retry banner and retry asks again", async () => {
    const user = setupUser();
    let attempts = 0;
    stubApi({
      get: {
        [ELEMENTS_URL]: () => {
          attempts += 1;
          if (attempts === 1) {
            throw new Error("down");
          }
          return page([ALPHA], 1);
        },
      },
    });
    renderHome(<HomeView />);
    await screen.findByText(trans("admin.loadError"));

    await user.click(screen.getByRole("button", { name: trans("admin.retry") }));

    await screen.findByText("Alpha");
    expect(attempts).toBe(2);
  });

  homeTest("a gateway error (HTTP 502) shows the load error", async () => {
    stubApi({ get: { [ELEMENTS_URL]: failure(axiosError(BAD_GATEWAY, { success: false })) } });
    renderHome(<HomeView />);
    await screen.findByText(trans("admin.loadError"));
  });

  homeTest("without a workspace nothing is requested", async () => {
    const http = stubApi({});
    renderHome(<HomeView />, { user: homeUser({ currentOrgId: "" }) });
    expect(document.querySelector("h1")).toBeNull();
    expect(http.calls()).toHaveLength(0);
  });
});

describe("FolderView", () => {
  const FOLDERS = [folderMeta({ folderId: "f-1", name: "Docs", subFolders: [folderMeta({ folderId: "f-2", name: "Reports", parentFolderId: "f-1" })] })];
  const withFolders = { ui: { folder: { folders: FOLDERS } } } as never;

  homeTest("asks for the folder of the route and titles the page and the tab with the folder's name", async () => {
    const http = stubApi({ get: { [ELEMENTS_URL]: page([ALPHA], 1) } });
    renderHome(<FolderView />, { state: withFolders, route: "/folder/f-2", path: "/folder/:folderId" });
    await screen.findByText("Alpha");

    expect(lastParams(http, ELEMENTS_URL)).toEqual({ id: "f-2", pageNum: 1, pageSize: 10, name: "", applicationType: "ALL", category: "" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Reports");
    await waitFor(() => expect(document.title).toBe("Reports"));
    // the path of the folder is the breadcrumb: home, the parent, the folder
    const crumbs = Array.from(document.querySelectorAll(".ant-breadcrumb li")).map((node) => node.textContent);
    expect(crumbs.filter((text) => text && !text.trim().startsWith("/"))).toEqual(expect.arrayContaining([trans("home.home"), "Docs", "Reports"]));
  });

  homeTest("an unknown folder falls back to the generic title", async () => {
    stubApi({ get: { [ELEMENTS_URL]: page([], 0) } });
    renderHome(<FolderView />, { state: withFolders, route: "/folder/nope", path: "/folder/:folderId" });
    await waitFor(() => expect(document.title).toBe(trans("home.yourFolders")));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.folder"));
  });

  homeTest("loads the folder hierarchy for the breadcrumb when the store has none, once the user has a workspace", async () => {
    stubApi({ get: { [ELEMENTS_URL]: page([], 0) } });
    const { actionsOfType, unmount } = renderHome(<FolderView />, { route: "/folder/f-2", path: "/folder/:folderId" });
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(1);
    unmount();

    const none = renderHome(<FolderView />, { user: homeUser({ currentOrgId: "" }), route: "/folder/f-2", path: "/folder/:folderId" });
    expect(none.actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(0);
  });

  homeTest("a category and a type are sent for the folder as well", async () => {
    const user = setupUser();
    const http = stubApi({ get: { [ELEMENTS_URL]: page([ALPHA], 1) } });
    renderHome(<FolderView />, { state: withFolders, route: "/folder/f-1", path: "/folder/:folderId" });
    await screen.findByText("Alpha");

    await pick(user, trans("home.allCategories"), "Business");
    await waitFor(() => expect(lastParams(http, ELEMENTS_URL)).toMatchObject({ id: "f-1", category: "BUSINESS" }));
    await pick(user, trans("home.type"), trans("home.module"));
    await waitFor(() => expect(lastParams(http, ELEMENTS_URL)).toMatchObject({ id: "f-1", applicationType: "MODULE", category: "BUSINESS" }));
  });
});

describe("TrashView", () => {
  const TRASHED = appMeta({ applicationId: "t1", name: "Old app", applicationStatus: "RECYCLED" });

  homeTest("asks for the recycled apps and lists them with the trash actions", async () => {
    const http = stubApi({ get: { [LIST_URL]: page([TRASHED], 1) } });
    renderHome(<TrashView />);

    await screen.findByText("Old app");
    expect(lastParams(http, LIST_URL)).toEqual({
      pageNum: 1,
      pageSize: 10,
      name: "",
      applicationType: 0,
      withContainerSize: false,
      applicationStatus: "RECYCLED",
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.trash"));
    expect(screen.getByRole("button", { name: trans("deletePermanently") })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe(trans("home.trash")));
  });

  homeTest("the navigation filter asks for the pc navigation type, other types are sent as they are", async () => {
    const user = setupUser();
    const http = stubApi({ get: { [LIST_URL]: page([TRASHED], 1) } });
    renderHome(<TrashView />);
    await screen.findByText("Old app");

    await pick(user, trans("home.type"), trans("home.navigation"));
    await waitFor(() => expect(lastParams(http, LIST_URL)).toMatchObject({ applicationType: AppTypeEnum.NavLayout }));

    await pick(user, trans("home.type"), trans("home.module"));
    await waitFor(() => expect(lastParams(http, LIST_URL)).toMatchObject({ applicationType: AppTypeEnum.Module }));
  });

  homeTest("the search is sent trimmed after a pause, with the first page", async () => {
    const user = setupUser();
    const http = stubApi({ get: { [LIST_URL]: page([TRASHED], 1) } });
    renderHome(<TrashView />);
    await screen.findByText("Old app");

    await user.type(screen.getByRole("textbox", { name: trans("search") }), " old ");

    await waitFor(() => expect(lastParams(http, LIST_URL)).toMatchObject({ name: "old", pageNum: 1 }), { timeout: DEBOUNCE_WAIT_MS });
  });

  homeTest("an empty trash says so", async () => {
    stubApi({ get: { [LIST_URL]: page([], 0) } });
    const { unmount } = renderHome(<TrashView />);
    await screen.findByText(trans("home.trashEmpty"));
    unmount();
  });
});

describe("ModuleView", () => {
  const MODULE = appMeta({ applicationId: "m1", name: "My module", applicationType: AppTypeEnum.Module });
  const APP = appMeta({ applicationId: "a9", name: "Plain app" });

  homeTest("lists the modules of the store and no other app, under the modules heading", async () => {
    renderHome(<ModuleView />, { state: { ui: { application: { applicationList: [MODULE, APP] } } } as never });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.modules"));
    const table = document.querySelector("table") as HTMLElement;
    expect(within(table).getByText("My module")).toBeInTheDocument();
    expect(within(table).queryByText("Plain app")).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe(`${trans("productName")} ${trans("home.modules")}`));
  });

  homeTest("shows nothing without a workspace", () => {
    const { container } = renderHome(<ModuleView />, { user: homeUser({ currentOrgId: "" }) });
    expect(container.querySelector("h1")).toBeNull();
  });
});

describe("HomeView when the server refuses the list with an HTTP error body", () => {
  let http: ReturnType<typeof stubApi>;

  // render and wait for the request are setup; the inverted test only judges what the page shows
  beforeEach(async () => {
    http = stubApi({ get: { [ELEMENTS_URL]: failure(axiosError(FORBIDDEN, { success: false, code: 403, message: "no permission" })) } });
    renderHome(<HomeView />);
    await waitFor(() => expect(http.callsTo("get", ELEMENTS_URL)).toHaveLength(1));
    await waitFor(() => expect(document.querySelector(".ant-skeleton, .ant-spin-spinning")).toBeNull());
  });

  homeTest("the list was asked for exactly once and the page has left its loading state", () => {
    expect(http.callsTo("get", ELEMENTS_URL)).toHaveLength(1);
    expect(document.querySelector(".ant-skeleton, .ant-spin-spinning")).toBeNull();
  });

  // COV-DEF-526: fetchFolderElements treats the resolved error body as a success, so the list is empty instead of the error banner
  homeFailing("COV-DEF-526 a refused list (HTTP 403 with a body) shows the load error", () => {
    expect(screen.getByText(trans("admin.loadError"))).toBeInTheDocument();
  });
});
