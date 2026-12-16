import "@testing-library/jest-dom";
import { act, screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { HomeResTypeEnum } from "types/homeRes";
import { HomeResInfo } from "util/homeResUtils";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { homeFailing, homeTest, renderHome, silenceConsole, useFakeClockFromNow } from "test/home/home.test.helpers";
import { HomeResOptions } from "./HomeResOptions";
import { HomeRes } from "./HomeLayout";

const RES_ID = "app-1";
const RES_NAME = "Invoices";
const FOLDER_ID = "folder-9";
const RECYCLE_URL = `/applications/recycle/${RES_ID}`;
const DETAIL_URL = `/applications/${RES_ID}`;
const SETTLE_MS = 200;
/** The one HTTP status that the failure interceptor of `Api` turns into a rejection (`API_STATUS_CODES.SERVER_ERROR`). */
const BAD_GATEWAY = 502;
const FORBIDDEN = 403;

const res = (overrides: Partial<HomeRes> = {}): HomeRes => ({
  key: RES_ID,
  id: RES_ID,
  name: RES_NAME,
  type: HomeResTypeEnum.Application,
  creator: "alice",
  lastModifyTime: 1,
  isEditable: true,
  isManageable: true,
  isDeletable: true,
  ...overrides,
});

const handlers = () => ({
  onDuplicate: jest.fn(),
  onRename: jest.fn(),
  onMove: jest.fn(),
  setModify: jest.fn(),
});

function mount(resource: HomeRes, options: { route?: string; path?: string } = {}) {
  const h = handlers();
  const rendered = renderHome(<HomeResOptions res={resource} modify={false} {...h} />, options);
  return { ...rendered, ...h };
}

async function openMenu(container: HTMLElement, fakeTimers = false) {
  const user = setupUser({ fakeTimers });
  const icon = container.querySelector("svg");
  expect(icon).not.toBeNull();
  await user.click(icon!);
  return user;
}

const menuTexts = () =>
  Array.from(document.querySelectorAll(".ant-popover-inner-content > div"))
    .map((item) => item.textContent)
    .filter(Boolean); // the two wedge decorations have no text

describe("HomeResOptions menu content", () => {
  homeTest("an app the user may edit, manage and delete offers every action in order", async () => {
    const { container } = mount(res());
    await openMenu(container);

    await screen.findByText(trans("home.renameApp"));
    expect(menuTexts()).toEqual([
      trans("home.renameApp"),
      trans("header.duplicate", { type: HomeResInfo[HomeResTypeEnum.Application].name.toLowerCase() }),
      trans("home.export"),
      trans("home.moveToFolder"),
      trans("home.moveToTrash"),
    ]);
  });

  homeTest("a read-only app (neither editable, manageable nor deletable) renders no menu at all", () => {
    const { container } = mount(res({ isEditable: false, isManageable: false, isDeletable: false }));
    expect(container.querySelector("svg")).toBeNull();
  });

  homeTest("a manageable but not editable app offers only the move action", async () => {
    const { container } = mount(res({ isEditable: false, isDeletable: false }));
    await openMenu(container);
    await screen.findByText(trans("home.moveToFolder"));
    expect(menuTexts()).toEqual([trans("home.moveToFolder")]);
  });

  homeTest("a folder offers rename and delete, with the folder wording", async () => {
    const { container } = mount(res({ type: HomeResTypeEnum.Folder }));
    await openMenu(container);
    await screen.findByText(trans("rename"));
    expect(menuTexts()).toEqual([trans("rename"), trans("delete")]);
  });

  homeTest("a folder that is not deletable (it still holds items) offers rename only", async () => {
    const { container } = mount(res({ type: HomeResTypeEnum.Folder, isDeletable: false }));
    await openMenu(container);
    await screen.findByText(trans("rename"));
    expect(menuTexts()).toEqual([trans("rename")]);
  });

  homeTest("a folder the user cannot manage renders nothing", () => {
    const { container } = mount(res({ type: HomeResTypeEnum.Folder, isManageable: false, isDeletable: false }));
    expect(container.querySelector("svg")).toBeNull();
  });

  homeTest("the all-types pseudo resource has no actions", () => {
    const { container } = mount(res({ type: HomeResTypeEnum.All }));
    expect(container.querySelector("svg")).toBeNull();
  });
});

describe("HomeResOptions actions", () => {
  homeTest("rename and move pass the resource to their handlers", async () => {
    const resource = res();
    const { container, onRename, onMove } = mount(resource);
    const user = await openMenu(container);

    await user.click(await screen.findByText(trans("home.renameApp")));
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith(resource);

    await user.click(container.querySelector("svg")!);
    await user.click(await screen.findByText(trans("home.moveToFolder")));
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith(resource);
  });

  homeTest("duplicate reports the resource, opens the copy dialog and reports undefined when it is cancelled", async () => {
    const resource = res();
    const { container, onDuplicate } = mount(resource);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const user = await openMenu(container);

    await user.click(
      await screen.findByText(trans("header.duplicate", { type: HomeResInfo[HomeResTypeEnum.Application].name.toLowerCase() }))
    );
    expect(onDuplicate).toHaveBeenCalledWith(resource);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("home.copyModalTitle", { name: RES_NAME }))).toBeInTheDocument();

    await user.click(within(dialog).getByText(trans("cancel")));
    expect(onDuplicate).toHaveBeenLastCalledWith(undefined);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  homeTest("export asks the server for the editing version of the app", async () => {
    const http = stubApi({ get: { [DETAIL_URL]: { success: false } } });
    const { container } = mount(res());
    const user = await openMenu(container);

    await user.click(await screen.findByText(trans("home.export")));
    await waitFor(() => expect(http.callsTo("get", DETAIL_URL)).toHaveLength(1));
  });
});

describe("HomeResOptions move to trash", () => {
  async function confirmTrash(container: HTMLElement, fakeTimers = false) {
    const user = await openMenu(container, fakeTimers);
    await user.click(await screen.findByText(trans("home.moveToTrash")));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(RES_NAME)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(HomeResInfo[HomeResTypeEnum.Application].name);
    await user.click(within(dialog).getByRole("button", { name: trans("home.moveToTrash") }));
  }

  homeTest("a confirmed move recycles the app, tells the user and refreshes the list after the short delay", async () => {
    const http = stubApi({ put: { [RECYCLE_URL]: { success: true } } });
    const { container, setModify, messages } = mount(res());

    await confirmTrash(container);

    await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("success")));
    expect(http.callsTo("put", RECYCLE_URL)).toHaveLength(1);
    expect(setModify).not.toHaveBeenCalled();
    await waitFor(() => expect(setModify).toHaveBeenCalledWith(true), { timeout: SETTLE_MS * 10 });
    expect(messages.error).not.toHaveBeenCalled();
  });

  homeTest("a failed move reports the failure and neither refreshes nor claims success", async () => {
    stubApi({ put: { [RECYCLE_URL]: failure(axiosError(BAD_GATEWAY, { success: false, message: "boom" })) } });
    const logged = silenceConsole("error");
    const { container, setModify, messages } = mount(res());

    // the clock is faked before the confirmation, so a refresh timer the handler might schedule would be on it
    const clock = useFakeClockFromNow();
    await confirmTrash(container, true);

    await waitFor(() => expect(messages.error).toHaveBeenCalledWith("Failed to delete application"));
    expect(messages.success).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
    clock.advance(SETTLE_MS * 2);
    expect(setModify).not.toHaveBeenCalled();
  });
});

describe("HomeResOptions move to trash, the server refuses with an HTTP error body", () => {
  let mounted: ReturnType<typeof mount>;
  let http: ReturnType<typeof stubApi>;
  const REFUSAL = { success: false, code: 403, message: "no permission" };
  const toasts = () => mounted.messages.success.mock.calls.length + mounted.messages.error.mock.calls.length;

  // the whole interaction is set up here, so that the inverted test below only judges what the page tells the user
  beforeEach(async () => {
    http = stubApi({ put: { [RECYCLE_URL]: failure(axiosError(FORBIDDEN, REFUSAL)) } });
    mounted = mount(res());
    const user = await openMenu(mounted.container);
    await user.click(await screen.findByText(trans("home.moveToTrash")));
    const dialog = await screen.findByRole("dialog");
    expect(http.calls()).toHaveLength(0);
    await user.click(within(dialog).getByRole("button", { name: trans("home.moveToTrash") }));
    await waitFor(() => expect(toasts()).toBeGreaterThan(0));
    expect(http.callsTo("put", RECYCLE_URL)).toHaveLength(1);
  });

  // fix-agnostic precondition: one request to the recycle address went out and the page answered with exactly one message
  homeTest("the confirmed move sends one request to the recycle address and tells the user something", () => {
    expect(http.callsTo("put", RECYCLE_URL)).toHaveLength(1);
    expect(toasts()).toBe(1);
  });

  // COV-DEF-526: a refused move to trash is reported as a success (plans/coverage-defects.md)
  homeFailing("COV-DEF-526 a move the server refused (HTTP 403 with a body) does not show the success message", () => {
    expect(mounted.messages.success).not.toHaveBeenCalled();
    expect(mounted.messages.error).toHaveBeenCalledTimes(1);
  });
});

describe("HomeResOptions delete folder", () => {
  function mountFolder(route?: string, path?: string) {
    const h = handlers();
    const rendered = renderHome(<HomeResOptions res={res({ type: HomeResTypeEnum.Folder, id: FOLDER_ID })} modify={false} {...h} />, {
      route,
      path,
    });
    return { ...rendered, ...h };
  }

  homeTest("a confirmed delete dispatches the folder deletion with its parent and reports success through the callback", async () => {
    const { container, actionsOfType, setModify, messages } = mountFolder("/folder/parent-7", "/folder/:folderId");
    const user = await openMenu(container);
    await user.click(await screen.findByText(trans("delete")));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: trans("delete") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.DELETE_FOLDER_INIT)).toHaveLength(1));
    const [action] = actionsOfType(ReduxActionTypes.DELETE_FOLDER_INIT);
    expect(action.payload).toEqual({ folderId: FOLDER_ID, parentFolderId: "parent-7" });

    act(() => action.onSuccessCallback({}));
    expect(messages.success).toHaveBeenCalledWith(trans("home.deleteSuccessMsg"));
    await waitFor(() => expect(setModify).toHaveBeenCalledWith(true), { timeout: SETTLE_MS * 10 });
  });

  homeTest("a folder at the root is deleted with an empty parent, and the error callback reports the failure", async () => {
    const { container, actionsOfType, setModify, messages } = mountFolder();
    const user = await openMenu(container);
    await user.click(await screen.findByText(trans("delete")));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: trans("delete") }));

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.DELETE_FOLDER_INIT)).toHaveLength(1));
    const [action] = actionsOfType(ReduxActionTypes.DELETE_FOLDER_INIT);
    expect(action.payload).toEqual({ folderId: FOLDER_ID, parentFolderId: "" });

    act(() => action.onErrorCallback());
    expect(messages.error).toHaveBeenCalledWith("Failed to delete folder");
    expect(messages.success).not.toHaveBeenCalled();
    expect(setModify).not.toHaveBeenCalled();
  });
});
