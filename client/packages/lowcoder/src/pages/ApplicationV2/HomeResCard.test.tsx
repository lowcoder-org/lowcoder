import "@testing-library/jest-dom";
import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { ALL_APPLICATIONS_URL, APPLICATION_MARKETPLACE_VIEW_URL, APPLICATION_VIEW_URL, buildFolderUrl } from "constants/routesURL";
import { HomeResTypeEnum } from "types/homeRes";
import { setupUser } from "test/user.test.helpers";
import { HOME_TEST_TIMEOUT_MS, homeTest, renderHome, spyHistory, spyWindowOpen, stubInnerWidth } from "test/home/home.test.helpers";
import { Back, HomeResCard, UpdateAppModal } from "./HomeResCard";
import { HomeRes } from "./HomeLayout";

const RES_ID = "app-1";
const FOLDER_ROUTE_ID = "parent-3";
const MOBILE_WIDTH = 400;
const DESCRIPTION_LIMIT = 150;
const SETTLE_MS = 200;
const OLD_TIMESTAMP = 1_600_000_000_000;

const res = (overrides: Partial<HomeRes> = {}): HomeRes => ({
  key: RES_ID,
  id: RES_ID,
  name: "Invoices",
  type: HomeResTypeEnum.Application,
  creator: "alice",
  lastModifyTime: OLD_TIMESTAMP,
  isEditable: false,
  isManageable: false,
  isDeletable: false,
  ...overrides,
});

function mountCard(resource: HomeRes, options: { route?: string; path?: string } = {}) {
  const onMove = jest.fn();
  const setModify = jest.fn();
  const rendered = renderHome(<HomeResCard res={resource} onMove={onMove} setModify={setModify} modify={false} />, options);
  return { ...rendered, onMove, setModify, openCard: () => screen.getAllByRole("button")[0] };
}

const cardBody = (name: string) => screen.getByText(name).closest('[role="button"]') as HTMLElement;

describe("HomeResCard content", () => {
  homeTest("shows the plain title instead of the name, the creator and a formatted modification time", () => {
    mountCard(res({ title: "Quarterly invoices" }));
    expect(screen.getByText("Quarterly invoices")).toBeInTheDocument();
    expect(screen.queryByText("Invoices")).not.toBeInTheDocument();
    expect(screen.getByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} by alice$/)).toBeInTheDocument();
  });

  homeTest("falls back to the name when the title is a dynamic expression", () => {
    mountCard(res({ title: "{{ currentUser.name }}" }));
    expect(screen.getByText("Invoices")).toBeInTheDocument();
    expect(screen.queryByText("{{ currentUser.name }}")).not.toBeInTheDocument();
  });

  homeTest("cuts a long description to 150 characters and an ellipsis, and leaves a short one whole", () => {
    const long = "x".repeat(DESCRIPTION_LIMIT + 20);
    const { unmount } = mountCard(res({ description: long }));
    expect(screen.getByText(`${"x".repeat(DESCRIPTION_LIMIT)}...`)).toBeInTheDocument();
    unmount();

    const exact = "y".repeat(DESCRIPTION_LIMIT);
    mountCard(res({ description: exact }));
    expect(screen.getByText(exact)).toBeInTheDocument();
  });

  homeTest("renders nothing for a resource type it has no information about", () => {
    const { container } = mountCard(res({ type: 99 as unknown as HomeResTypeEnum }));
    // the global message mount of the helper leaves its own wrapper behind: the card itself has no button
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(container.textContent).toBe("");
  });

  homeTest("a custom icon is drawn by the icon display, the type icon is not", () => {
    const { container } = mountCard(res({ icon: "/icon:antd/homeoutlined" }));
    expect(container.querySelector(".anticon")).not.toBeNull();
  });
});

describe("HomeResCard icon colour", () => {
  const COLORS: Array<[string, HomeResTypeEnum, string]> = [
    ["an application", HomeResTypeEnum.Application, "#2650cf"],
    ["a module", HomeResTypeEnum.Module, "#cf9e26"],
    ["a navigation layout", HomeResTypeEnum.NavLayout, "#af41ff"],
    ["a mobile navigation", HomeResTypeEnum.MobileTabLayout, "#af41ff"],
    ["a folder", HomeResTypeEnum.Folder, "#444"],
  ];

  test.each(COLORS)("%s is drawn in its own colour", (_label, type, color) => {
    const { container } = mountCard(res({ type }));
    const icon = container.querySelector("svg") as SVGElement;
    expect(icon).toHaveStyle({ color });
  }, HOME_TEST_TIMEOUT_MS);
});

describe("HomeResCard opening", () => {
  homeTest("an editable app opens in the editor in a new tab, with the keyboard as well", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    mountCard(res({ isEditable: true }));
    const body = cardBody("Invoices");

    await user.click(body);
    expect(open).toHaveBeenLastCalledWith(APPLICATION_VIEW_URL(RES_ID, "edit"), "_blank");

    body.focus();
    await user.keyboard("{Enter}");
    expect(open).toHaveBeenCalledTimes(2);
    await user.keyboard(" ");
    expect(open).toHaveBeenCalledTimes(3);
    await user.keyboard("a");
    expect(open).toHaveBeenCalledTimes(3);
  });

  homeTest("an app that is not editable opens in the viewer", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    mountCard(res({ isEditable: false }));
    await user.click(cardBody("Invoices"));
    expect(open).toHaveBeenCalledWith(APPLICATION_VIEW_URL(RES_ID, "view"), "_blank");
  });

  homeTest("on a narrow window the card navigates inside the page to the viewer", async () => {
    stubInnerWidth(MOBILE_WIDTH);
    const open = spyWindowOpen();
    const { push } = spyHistory();
    const user = setupUser();
    mountCard(res({ isEditable: true }));
    await user.click(cardBody("Invoices"));
    expect(push).toHaveBeenCalledWith(APPLICATION_VIEW_URL(RES_ID, "view"));
    expect(open).not.toHaveBeenCalled();
  });

  homeTest("a marketplace app opens at the marketplace address", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    mountCard(res({ isMarketplace: true, isEditable: true }));
    await user.click(cardBody("Invoices"));
    expect(open).toHaveBeenCalledWith(APPLICATION_MARKETPLACE_VIEW_URL(RES_ID, "view_marketplace"), "_blank");
  });

  homeTest("a folder card navigates into the folder", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    mountCard(res({ type: HomeResTypeEnum.Folder, name: "Finance", isManageable: true }));
    await user.click(cardBody("Finance"));
    expect(push).toHaveBeenCalledWith(buildFolderUrl(RES_ID));
  });

  homeTest("the view button opens an app in the viewer without opening the editor", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    mountCard(res({ isEditable: true }));
    await user.click(screen.getByRole("button", { name: trans("view") }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(APPLICATION_VIEW_URL(RES_ID, "view"), "_blank");
  });

  homeTest("the view button of a folder navigates, and that of a marketplace app opens the marketplace", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    const { unmount } = mountCard(res({ type: HomeResTypeEnum.Folder, isManageable: true }));
    await user.click(screen.getByRole("button", { name: trans("view") }));
    expect(push).toHaveBeenCalledWith(buildFolderUrl(RES_ID));
    unmount();

    const open = spyWindowOpen();
    mountCard(res({ isMarketplace: true }));
    await user.click(screen.getByRole("button", { name: trans("view") }));
    expect(open).toHaveBeenCalledWith(APPLICATION_MARKETPLACE_VIEW_URL(RES_ID, "view_marketplace"), "_blank");
  });
});

describe("HomeResCard rename", () => {
  async function openRename(resource: HomeRes, options: { route?: string; path?: string } = {}) {
    const user = setupUser();
    const mounted = mountCard(resource, options);
    // the options icon is the last icon of the card
    await user.click(Array.from(mounted.container.querySelectorAll("svg")).pop()!);
    return { ...mounted, user };
  }

  homeTest("renaming an app dispatches the new name with the folder of the page and refreshes the list after the delay", async () => {
    const { user, actionsOfType, setModify } = await openRename(res({ isEditable: true }), {
      route: `/folder/${FOLDER_ROUTE_ID}`,
      path: "/folder/:folderId",
    });
    await user.click(await screen.findByText(trans("home.renameApp")));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("home.updateAppName"))).toBeInTheDocument();
    const input = within(dialog).getByDisplayValue("Invoices");

    await user.clear(input);
    await user.type(input, "Billing");
    await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)[0].payload).toEqual({
      applicationId: RES_ID,
      name: "Billing",
      folderId: FOLDER_ROUTE_ID,
    });
    expect(setModify).not.toHaveBeenCalled();
    await waitFor(() => expect(setModify).toHaveBeenCalledWith(true), { timeout: SETTLE_MS * 10 });
  });

  homeTest("an emptied name keeps the current name", async () => {
    const { user, actionsOfType } = await openRename(res({ isEditable: true }));
    await user.click(await screen.findByText(trans("home.renameApp")));
    const dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByDisplayValue("Invoices"));
    await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)[0].payload).toMatchObject({ name: "Invoices" });
  });

  homeTest("renaming a folder dispatches the folder update, not the application update", async () => {
    const { user, actionsOfType } = await openRename(res({ type: HomeResTypeEnum.Folder, name: "Finance", isManageable: true }));
    await user.click(await screen.findByText(trans("rename")));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByDisplayValue("Finance");
    await user.clear(input);
    await user.type(input, "Accounting");
    await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_FOLDER_INIT)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.UPDATE_FOLDER_INIT)[0].payload).toEqual({ id: RES_ID, name: "Accounting" });
    expect(actionsOfType(ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(0);
  });

  homeTest("an emptied folder name keeps the folder's name", async () => {
    const { user, actionsOfType } = await openRename(res({ type: HomeResTypeEnum.Folder, name: "Finance", isManageable: true }));
    await user.click(await screen.findByText(trans("rename")));
    const dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByDisplayValue("Finance"));
    await user.click(within(dialog).getByRole("button", { name: trans("finish") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.UPDATE_FOLDER_INIT)).toHaveLength(1));
    expect(actionsOfType(ReduxActionTypes.UPDATE_FOLDER_INIT)[0].payload).toEqual({ id: RES_ID, name: "Finance" });
  });

  homeTest("cancelling the dialog dispatches nothing", async () => {
    const { user, actions } = await openRename(res({ isEditable: true }));
    await user.click(await screen.findByText(trans("home.renameApp")));
    const dialog = await screen.findByRole("dialog");
    // the close icon sits next to the title in the header of the dialog
    const closeIcon = Array.from(within(dialog).getByText(trans("home.updateAppName")).parentElement!.querySelectorAll("svg")).pop()!;
    await user.click(closeIcon);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(actions().filter((action) => action.type === ReduxActionTypes.UPDATE_APPLICATION_META)).toHaveLength(0);
  });
});

describe("UpdateAppModal", () => {
  function mountModal(resource: HomeRes) {
    const onOk = jest.fn();
    const onCancel = jest.fn();
    renderHome(<UpdateAppModal visible onCancel={onCancel} onOk={onOk} res={resource} />);
    return { onOk, onCancel };
  }

  homeTest("an app with a plain title warns that the card shows the title and offers its disabled field", async () => {
    mountModal(res({ title: "Quarterly invoices" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("home.titleUpdateWarning"))).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue("Quarterly invoices")).toBeDisabled();
    expect(within(dialog).getByDisplayValue("Invoices")).toBeEnabled();
  });

  homeTest("an app without a title shows neither the warning nor the title field", async () => {
    mountModal(res());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText(trans("home.titleUpdateWarning"))).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole("textbox")).toHaveLength(1);
  });

  homeTest("the finish button hands the form values to the owner", async () => {
    const user = setupUser();
    const { onOk } = mountModal(res({ title: "T" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: trans("finish") }));
    await waitFor(() => expect(onOk).toHaveBeenCalledWith({ appName: "Invoices", title: "T" }));
  });
});

describe("Back", () => {
  homeTest("renders nothing outside a folder", () => {
    renderHome(<Back mode="view" parentPath="/folder/x" parentLabel="Parent" />);
    expect(screen.queryByText("Parent")).not.toBeInTheDocument();
  });

  homeTest("inside a folder it names the parent and navigates to its path, with the keyboard as well", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    renderHome(<Back mode="folder" parentPath="/folder/parent-1" parentLabel="Parent" />);
    const card = screen.getByText("Parent").closest('[role="button"]') as HTMLElement;
    expect(screen.getByText("..")).toBeInTheDocument();

    await user.click(card);
    expect(push).toHaveBeenLastCalledWith("/folder/parent-1");
    card.focus();
    await user.keyboard("{Enter}");
    expect(push).toHaveBeenCalledTimes(2);
    await user.keyboard("x");
    expect(push).toHaveBeenCalledTimes(2);
  });

  homeTest("without a parent path it goes to the list of all apps", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    renderHome(<Back mode="folder" parentLabel="Home" />);
    await user.click(screen.getByText("Home"));
    expect(push).toHaveBeenCalledWith(ALL_APPLICATIONS_URL);
  });
});
