import "@testing-library/jest-dom";
import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ALL_APPLICATIONS_URL, APPLICATION_MARKETPLACE_VIEW_URL, APPLICATION_VIEW_URL, buildFolderUrl } from "constants/routesURL";
import { HomeResTypeEnum } from "types/homeRes";
import { HomeResInfo } from "util/homeResUtils";
import { setupUser } from "test/user.test.helpers";
import { homeFailing, homeTest, renderHome, spyHistory, spyWindowOpen } from "test/home/home.test.helpers";
import { HomeTableView } from "./HomeTableView";
import { HomeRes } from "./HomeLayout";

const FOLDER_ROUTE_ID = "parent-3";
const SETTLE_MS = 200;
const OLD_TIMESTAMP = 1_600_000_000_000;

const row = (id: string, overrides: Partial<HomeRes> = {}): HomeRes => ({
  key: id,
  id,
  name: `name-${id}`,
  type: HomeResTypeEnum.Application,
  creator: `creator-${id}`,
  lastModifyTime: OLD_TIMESTAMP,
  isEditable: false,
  isManageable: false,
  isDeletable: false,
  ...overrides,
});

function mountTable(resources: HomeRes[], props: Partial<React.ComponentProps<typeof HomeTableView>> = {}, options: { route?: string; path?: string } = {}) {
  const setModify = jest.fn();
  const rendered = renderHome(<HomeTableView resources={resources} setModify={setModify} modify={false} {...props} />, options);
  return { ...rendered, setModify };
}

const rowOf = (text: string) => screen.getByText(text).closest("tr") as HTMLElement;

describe("HomeTableView rows", () => {
  homeTest("shows the label, the type name, creator, description and modification time of every row", () => {
    mountTable([
      row("a", { title: "Plain title", description: "does things", type: HomeResTypeEnum.Module }),
      row("b", { type: HomeResTypeEnum.Folder }),
    ]);
    const first = rowOf("Plain title");
    expect(within(first).getByText(HomeResInfo[HomeResTypeEnum.Module].name)).toBeInTheDocument();
    expect(within(first).getByText("creator-a")).toBeInTheDocument();
    expect(within(first).getByText("does things")).toBeInTheDocument();
    expect(within(first).getByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)).toBeInTheDocument();
    expect(within(rowOf("name-b")).getByText(HomeResInfo[HomeResTypeEnum.Folder].name)).toBeInTheDocument();
    // the title wins over the name for an app, the name stays out of the row
    expect(screen.queryByText("name-a")).not.toBeInTheDocument();
  });

  homeTest("a row with an icon string draws that icon, one without draws the icon of its type", () => {
    mountTable([row("a", { icon: "/icon:antd/homeoutlined" }), row("b")]);
    expect(rowOf("name-a").querySelector(".anticon")).not.toBeNull();
    expect(rowOf("name-b").querySelector(".anticon")).toBeNull();
    expect(rowOf("name-b").querySelector("svg")).not.toBeNull();
  });

  homeTest("an empty list renders the column headings and no data row", () => {
    mountTable([]);
    expect(screen.getByText(trans("home.name"))).toBeInTheDocument();
    expect(screen.getByText(trans("home.creator"))).toBeInTheDocument();
    expect(screen.getByText("No data", { selector: ".ant-empty-description" })).toBeInTheDocument();
    expect(document.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(0);
  });

  homeTest("inside a folder the first row leads to the parent: its label, no type and no view button", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    mountTable([row("a")], { mode: "folder", parentPath: "/folder/up", parentLabel: "Up" });
    const back = rowOf("Up");
    expect(within(back).queryByRole("button", { name: trans("view") })).toBeNull();
    expect(within(back).getByText(trans("view"), { selector: "button span" }).closest("button")).toHaveStyle({ display: "none" });
    expect(screen.queryAllByRole("row")).toHaveLength(3);

    await user.click(back);
    expect(push).toHaveBeenCalledWith("/folder/up");
  });

  homeTest("the parent row falls back to two dots and the list of all apps", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    mountTable([row("a")], { mode: "folder" });
    await user.click(rowOf(".."));
    expect(push).toHaveBeenCalledWith(ALL_APPLICATIONS_URL);
  });
});

describe("HomeTableView opening", () => {
  homeTest("a row of an editable app opens the editor, one that is not editable opens the viewer", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    mountTable([row("a", { isEditable: true }), row("b")]);

    await user.click(rowOf("name-a"));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_VIEW_URL("a", "edit"), "_blank");
    await user.click(rowOf("name-b"));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_VIEW_URL("b", "view"), "_blank");
  });

  homeTest("a folder row navigates into the folder", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    mountTable([row("f", { type: HomeResTypeEnum.Folder })]);
    await user.click(rowOf("name-f"));
    expect(push).toHaveBeenCalledWith(buildFolderUrl("f"));
  });

  homeTest("a marketplace row opens its marketplace address, the local one the local viewer", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    mountTable([row("c", { isMarketplace: true }), row("l", { isMarketplace: true, isLocalMarketplace: true })]);
    await user.click(rowOf("name-c"));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_MARKETPLACE_VIEW_URL("c", "view_marketplace"), "_blank");
    await user.click(rowOf("name-l"));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_VIEW_URL("l", "view_marketplace"), "_blank");
  });

  homeTest("a row can be opened with Enter or Space on the row itself, other keys do nothing", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    mountTable([row("a")]);
    const target = rowOf("name-a");
    target.focus();
    await user.keyboard("{Enter}");
    expect(open).toHaveBeenCalledTimes(1);
    await user.keyboard(" ");
    expect(open).toHaveBeenCalledTimes(2);
    await user.keyboard("x");
    expect(open).toHaveBeenCalledTimes(2);
  });

  homeTest("the view buttons of a row act on that row only: the viewer, a folder, the marketplace", async () => {
    const open = spyWindowOpen();
    const { push } = spyHistory();
    const user = setupUser();
    mountTable([row("a", { isEditable: true }), row("f", { type: HomeResTypeEnum.Folder }), row("m", { isMarketplace: true })]);

    await user.click(within(rowOf("name-a")).getByRole("button", { name: trans("view") }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenLastCalledWith(APPLICATION_VIEW_URL("a", "view"), "_blank");

    await user.click(within(rowOf("name-f")).getByRole("button", { name: trans("view") }));
    expect(push).toHaveBeenCalledWith(buildFolderUrl("f"));
    expect(open).toHaveBeenCalledTimes(1);

    await user.click(within(rowOf("name-m")).getByRole("button", { name: trans("view") }));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_MARKETPLACE_VIEW_URL("m", "view_marketplace"), "_blank");
    expect(within(rowOf("name-m")).queryByRole("button", { name: trans("edit") })).toBeNull();
  });

  homeTest("after Duplicate was chosen for a row, a click on that row no longer opens the app", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    mountTable([row("a", { isEditable: true })]);
    await user.click(Array.from(rowOf("name-a").querySelectorAll("svg")).pop()!);
    await user.click(await screen.findByText(trans("header.duplicate", { type: HomeResInfo[HomeResTypeEnum.Application].name.toLowerCase() })));
    await screen.findByRole("dialog");
    open.mockClear();

    await user.click(rowOf("name-a"));
    expect(open).not.toHaveBeenCalled();
  });
});

describe("HomeTableView edit button", () => {
  let open: jest.SpyInstance;
  let user: ReturnType<typeof setupUser>;

  // the click is setup, so the inverted test below only judges how many times the editor was opened
  beforeEach(async () => {
    open = spyWindowOpen();
    user = setupUser();
    mountTable([row("a", { isEditable: true })]);
    await user.click(within(rowOf("name-a")).getByRole("button", { name: trans("edit") }));
    expect(open).toHaveBeenCalledWith(APPLICATION_VIEW_URL("a", "edit"), "_blank");
  });

  // fix-agnostic precondition: the editor of that row is opened (at least once), never the viewer
  homeTest("the edit button of an editable row opens the editor of that row", () => {
    expect(open).toHaveBeenCalledWith(APPLICATION_VIEW_URL("a", "edit"), "_blank");
    expect(open).not.toHaveBeenCalledWith(APPLICATION_VIEW_URL("a", "view"), "_blank");
  });

  // COV-DEF-527: the edit button click also reaches the row click and opens the editor a second time (plans/coverage-defects.md)
  homeFailing("COV-DEF-527 one click on the edit button opens the editor once", () => {
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("HomeTableView rename and move", () => {
  async function openMenuOf(user: ReturnType<typeof setupUser>, name: string) {
    await user.click(Array.from(rowOf(name).querySelectorAll("svg")).pop()!);
  }

  homeTest("renaming an app dispatches the update with the folder of the page and refreshes after the delay", async () => {
    const user = setupUser();
    const { actionsOfType, setModify } = mountTable([row("a", { isEditable: true })], {}, { route: `/folder/${FOLDER_ROUTE_ID}`, path: "/folder/:folderId" });
    await openMenuOf(user, "name-a");
    await user.click(await screen.findByText(trans("home.renameApp")));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByDisplayValue("name-a");
    await user.clear(input);
    await user.type(input, "renamed");
    await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)[0].payload).toEqual({
      applicationId: "a",
      name: "renamed",
      folderId: FOLDER_ROUTE_ID,
    });
    expect(setModify).not.toHaveBeenCalled();
    await waitFor(() => expect(setModify).toHaveBeenCalledWith(true), { timeout: SETTLE_MS * 10 });
  });

  homeTest("renaming a folder dispatches the folder update, and an emptied name keeps the old one", async () => {
    const user = setupUser();
    const { actionsOfType } = mountTable([row("f", { type: HomeResTypeEnum.Folder, isManageable: true })]);
    await openMenuOf(user, "name-f");
    await user.click(await screen.findByText(trans("rename")));
    const dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByDisplayValue("name-f"));
    await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_FOLDER_INIT)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.UPDATE_FOLDER_INIT)[0].payload).toEqual({ id: "f", name: "name-f" });
    expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(0);
  });

  homeTest("moving a row opens the move dialog for it and asks the store for the folder hierarchy", async () => {
    const user = setupUser();
    const { actionsOfType } = mountTable([row("a", { isManageable: true })]);
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(0);
    await openMenuOf(user, "name-a");
    await user.click(await screen.findByText(trans("home.moveToFolder")));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("home.moveToFolderSubTitle", { name: "name-a" }))).toBeInTheDocument();
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(1);
  });
});

describe("HomeTableView local sorting", () => {
  /** The first cells of the body rows: the names, without the type icon file name printed in front of them. */
  const names = () =>
    Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((tr) => (tr.querySelectorAll("td")[0].textContent ?? "").replace(/^[\w-]+\.svg/, ""));
  const ROWS = [
    row("b", { name: "bravo", creator: "zed", description: "second", type: HomeResTypeEnum.Module, lastModifyTime: OLD_TIMESTAMP + 2000 }),
    row("a", { name: "alpha", creator: "yan", description: "third", type: HomeResTypeEnum.Application, lastModifyTime: OLD_TIMESTAMP + 3000 }),
    row("c", { name: "charlie", creator: "xia", description: "first", type: HomeResTypeEnum.Application, lastModifyTime: OLD_TIMESTAMP + 1000 }),
    row("d", { name: "delta", creator: "xia", description: "first", type: HomeResTypeEnum.Application, lastModifyTime: OLD_TIMESTAMP + 1000 }),
  ];

  homeTest("each column orders the rows, ascending first and descending on the second click, and equal values keep their order", async () => {
    const user = setupUser();
    mountTable(ROWS);
    expect(names()).toEqual(["bravo", "alpha", "charlie", "delta"]);

    await user.click(screen.getByText(trans("home.creator")));
    expect(names()).toEqual(["charlie", "delta", "alpha", "bravo"]);
    await user.click(screen.getByText(trans("home.creator")));
    expect(names()).toEqual(["bravo", "alpha", "charlie", "delta"]);

    await user.click(screen.getByText(trans("home.desc")));
    expect(names()).toEqual(["charlie", "delta", "bravo", "alpha"]);
    await user.click(screen.getByText(trans("home.desc")));
    expect(names()).toEqual(["alpha", "bravo", "charlie", "delta"]);

    await user.click(screen.getByText(trans("home.type")));
    expect(names()).toEqual(["alpha", "charlie", "delta", "bravo"]);
    await user.click(screen.getByText(trans("home.type")));
    expect(names()).toEqual(["bravo", "alpha", "charlie", "delta"]);

    await user.click(screen.getByText(trans("home.lastModified")));
    expect(names()).toEqual(["charlie", "delta", "bravo", "alpha"]);
    await user.click(screen.getByText(trans("home.lastModified")));
    expect(names()).toEqual(["alpha", "bravo", "charlie", "delta"]);
  });

  homeTest("a missing creator or description sorts as an empty text", async () => {
    const user = setupUser();
    mountTable([
      row("x", { name: "with", creator: "abc", description: "abc" }),
      row("y", { name: "without", creator: undefined as unknown as string, description: undefined }),
    ]);
    await user.click(screen.getByText(trans("home.creator")));
    expect(names()).toEqual(["without", "with"]);
    await user.click(screen.getByText(trans("home.desc")));
    expect(names()).toEqual(["without", "with"]);
  });
});

describe("HomeTableView dialogs that are closed again", () => {
  homeTest("cancelling the rename dialog changes nothing and a name emptied by the user keeps the app's name", async () => {
    const user = setupUser();
    const { actionsOfType } = mountTable([row("a", { isEditable: true })]);
    await user.click(Array.from(rowOf("name-a").querySelectorAll("svg")).pop()!);
    await user.click(await screen.findByText(trans("home.renameApp")));
    const dialog = await screen.findByRole("dialog");
    await user.click(Array.from(within(dialog).getByText(trans("home.updateAppName")).parentElement!.querySelectorAll("svg")).pop()!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(0);

    await user.click(Array.from(rowOf("name-a").querySelectorAll("svg")).pop()!);
    await user.click(await screen.findByText(trans("home.renameApp")));
    const again = await screen.findByRole("dialog");
    await user.clear(within(again).getByDisplayValue("name-a"));
    await user.click(within(again).getByRole("button", { name: trans("finish") }));
    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)[0].payload).toMatchObject({ applicationId: "a", name: "name-a" });
  });

  homeTest("closing the move dialog forgets the row, so the next move starts from its own row", async () => {
    const user = setupUser();
    mountTable([row("a", { isManageable: true }), row("b", { isManageable: true })]);
    await user.click(Array.from(rowOf("name-a").querySelectorAll("svg")).pop()!);
    await user.click(await screen.findByText(trans("home.moveToFolder")));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: trans("cancel") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(Array.from(rowOf("name-b").querySelectorAll("svg")).pop()!);
    // the menu of the first row is still in the page, hidden: the newest one is the open one
    await user.click((await screen.findAllByText(trans("home.moveToFolder"))).pop()!);
    expect(await screen.findByText(trans("home.moveToFolderSubTitle", { name: "name-b" }))).toBeInTheDocument();
  });
});
