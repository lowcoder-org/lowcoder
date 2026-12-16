import "@testing-library/jest-dom";
import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { HomeResTypeEnum } from "types/homeRes";
import { HomeResInfo } from "util/homeResUtils";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { homeFailing, homeTest, renderHome, silenceConsole } from "test/home/home.test.helpers";
import { TrashTableView } from "./TrashTableView";
import { HomeRes } from "./HomeLayout";

const SETTLE_MS = 200;
const BAD_GATEWAY = 502;
const FORBIDDEN = 403;
const RESTORE_URL = "/applications/restore/a";
const DELETE_URL = "/applications/a";
const OLD_TIMESTAMP = 1_600_000_000_000;
const REFUSAL = { success: false, code: 403, message: "no permission" };

const row = (id: string, overrides: Partial<HomeRes> = {}): HomeRes => ({
  key: id,
  id,
  name: `name-${id}`,
  type: HomeResTypeEnum.Application,
  creator: `creator-${id}`,
  lastModifyTime: OLD_TIMESTAMP,
  isEditable: true,
  isManageable: true,
  isDeletable: true,
  ...overrides,
});

function mountTrash(resources: HomeRes[]) {
  const setModify = jest.fn();
  const rendered = renderHome(<TrashTableView resources={resources} setModify={setModify} modify={false} />);
  return { ...rendered, setModify };
}

const rowOf = (text: string) => screen.getByText(text).closest("tr") as HTMLElement;
/** The names in the order of the rows (the type icon of a cell prints its file name in the text, which is cut off). */
const bodyNames = () =>
  Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((tr) => (tr.querySelector("td")?.textContent ?? "").replace(/^[\w-]+\.svg/, ""));

describe("TrashTableView rows", () => {
  homeTest("lists name, type, creator and the deletion time of each trashed resource", () => {
    mountTrash([row("a", { type: HomeResTypeEnum.Module })]);
    const only = rowOf("name-a");
    expect(within(only).getByText(HomeResInfo[HomeResTypeEnum.Module].name)).toBeInTheDocument();
    expect(within(only).getByText("creator-a")).toBeInTheDocument();
    expect(within(only).getByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)).toBeInTheDocument();
    expect(screen.getByText(trans("home.deleteTime"))).toBeInTheDocument();
  });

  homeTest("a resource the user cannot edit offers no recover button, only the permanent delete", () => {
    mountTrash([row("a", { isEditable: false })]);
    const only = rowOf("name-a");
    expect(within(only).queryByRole("button", { name: trans("recover") })).toBeNull();
    expect(within(only).getByRole("button", { name: trans("deletePermanently") })).toBeInTheDocument();
  });

  homeTest("every column sorts the rows: by name, type, creator and deletion time, ascending then descending", async () => {
    const user = setupUser();
    mountTrash([
      row("b", { name: "bravo", creator: "zed", type: HomeResTypeEnum.Module, lastModifyTime: OLD_TIMESTAMP + 2000 }),
      row("a", { name: "alpha", creator: "yan", type: HomeResTypeEnum.Application, lastModifyTime: OLD_TIMESTAMP + 3000 }),
      row("c", { name: "charlie", creator: "xia", type: HomeResTypeEnum.Application, lastModifyTime: OLD_TIMESTAMP + 1000 }),
    ]);
    expect(bodyNames()).toEqual(["bravo", "alpha", "charlie"]);

    await user.click(screen.getByText(trans("home.name")));
    expect(bodyNames()).toEqual(["alpha", "bravo", "charlie"]);
    await user.click(screen.getByText(trans("home.name")));
    expect(bodyNames()).toEqual(["charlie", "bravo", "alpha"]);

    await user.click(screen.getByText(trans("home.creator")));
    expect(bodyNames()).toEqual(["charlie", "alpha", "bravo"]);
    await user.click(screen.getByText(trans("home.creator")));
    expect(bodyNames()).toEqual(["bravo", "alpha", "charlie"]);

    await user.click(screen.getByText(trans("home.type")));
    // applications (1) before modules (2); equal types keep the order the rows had
    expect(bodyNames().slice(-1)).toEqual(["bravo"]);

    await user.click(screen.getByText(trans("home.deleteTime")));
    expect(bodyNames()).toEqual(["charlie", "bravo", "alpha"]);
  });

  homeTest("the type and deletion time columns sort in both directions and keep rows with equal values in order", async () => {
    const user = setupUser();
    mountTrash([
      row("m", { name: "m-module", type: HomeResTypeEnum.Module, lastModifyTime: OLD_TIMESTAMP + 2000 }),
      row("a1", { name: "a1-app", type: HomeResTypeEnum.Application, lastModifyTime: OLD_TIMESTAMP + 1000 }),
      row("a2", { name: "a2-app", type: HomeResTypeEnum.Application, lastModifyTime: OLD_TIMESTAMP + 1000 }),
    ]);

    await user.click(screen.getByText(trans("home.type")));
    expect(bodyNames()).toEqual(["a1-app", "a2-app", "m-module"]);
    await user.click(screen.getByText(trans("home.type")));
    expect(bodyNames()).toEqual(["m-module", "a1-app", "a2-app"]);

    await user.click(screen.getByText(trans("home.deleteTime")));
    expect(bodyNames()).toEqual(["a1-app", "a2-app", "m-module"]);
    await user.click(screen.getByText(trans("home.deleteTime")));
    expect(bodyNames()).toEqual(["m-module", "a1-app", "a2-app"]);
  });

  homeTest("rows that compare equal on a column keep their order", async () => {
    const user = setupUser();
    mountTrash([row("x", { name: "same", creator: "c1" }), row("y", { name: "same", creator: "c2" })]);
    await user.click(screen.getByText(trans("home.name")));
    expect(Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((tr) => tr.querySelectorAll("td")[2]?.textContent)).toEqual(["c1", "c2"]);
  });
});

describe("TrashTableView recover", () => {
  homeTest("a recovered app is restored on the server, announced, and the list is refreshed after the delay", async () => {
    const http = stubApi({ put: { [RESTORE_URL]: { success: true } } });
    const user = setupUser();
    const { setModify, messages } = mountTrash([row("a")]);

    await user.click(within(rowOf("name-a")).getByRole("button", { name: trans("recover") }));

    await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("home.recoverSuccessMsg")));
    expect(http.callsTo("put", RESTORE_URL)).toHaveLength(1);
    expect(setModify).not.toHaveBeenCalled();
    await waitFor(() => expect(setModify).toHaveBeenCalledWith(true), { timeout: SETTLE_MS * 10 });
  });

  homeTest("a failed recovery reports the failure and refreshes nothing", async () => {
    stubApi({ put: { [RESTORE_URL]: failure(axiosError(BAD_GATEWAY, { success: false })) } });
    const logged = silenceConsole("error");
    const user = setupUser();
    const { setModify, messages } = mountTrash([row("a")]);

    await user.click(within(rowOf("name-a")).getByRole("button", { name: trans("recover") }));

    await waitFor(() => expect(messages.error).toHaveBeenCalledWith("Failed to restore application"));
    expect(messages.success).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
    expect(setModify).not.toHaveBeenCalled();
  });
});

async function confirmDelete(user: ReturnType<typeof setupUser>, id = "a") {
  await user.click(within(rowOf(`name-${id}`)).getByRole("button", { name: trans("deletePermanently") }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(`name-${id}`)).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: trans("delete") }));
}

describe("TrashTableView delete permanently", () => {
  homeTest("asks for a confirmation that names the app, and sends nothing before it", async () => {
    const http = stubApi({ delete: { [DELETE_URL]: { success: true } } });
    const user = setupUser();
    mountTrash([row("a")]);
    await user.click(within(rowOf("name-a")).getByRole("button", { name: trans("deletePermanently") }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(HomeResInfo[HomeResTypeEnum.Application].name.toLowerCase());
    expect(http.calls()).toHaveLength(0);
  });

  homeTest("a confirmed delete removes the app on the server, announces it and refreshes the list after the delay", async () => {
    const http = stubApi({ delete: { [DELETE_URL]: { success: true } } });
    const user = setupUser();
    const { setModify, messages } = mountTrash([row("a")]);

    await confirmDelete(user);

    await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("home.deleteSuccessMsg")));
    expect(http.callsTo("delete", DELETE_URL)).toHaveLength(1);
    await waitFor(() => expect(setModify).toHaveBeenCalledWith(true), { timeout: SETTLE_MS * 10 });
  });

  homeTest("a failed delete reports the failure and refreshes nothing", async () => {
    stubApi({ delete: { [DELETE_URL]: failure(axiosError(BAD_GATEWAY, { success: false })) } });
    const logged = silenceConsole("error");
    const user = setupUser();
    const { setModify, messages } = mountTrash([row("a")]);

    await confirmDelete(user);

    await waitFor(() => expect(messages.error).toHaveBeenCalledWith("Failed to delete application permanently"));
    expect(messages.success).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
    expect(setModify).not.toHaveBeenCalled();
  });
});

const toastCount = (m: ReturnType<typeof mountTrash>) =>
  m.messages.success.mock.calls.length + m.messages.error.mock.calls.length;

describe("TrashTableView recover when the server refuses with an HTTP error body", () => {
  let mounted: ReturnType<typeof mountTrash>;
  let http: ReturnType<typeof stubApi>;

  // the action and the wait for the page's answer are setup; the inverted test below only judges the message
  beforeEach(async () => {
    http = stubApi({ put: { [RESTORE_URL]: failure(axiosError(FORBIDDEN, REFUSAL)) } });
    const user = setupUser();
    mounted = mountTrash([row("a")]);
    await user.click(within(rowOf("name-a")).getByRole("button", { name: trans("recover") }));
    await waitFor(() => expect(toastCount(mounted)).toBeGreaterThan(0));
    expect(http.callsTo("put", RESTORE_URL)).toHaveLength(1);
  });

  homeTest("one restore request reaches the server and the page answers with exactly one message", () => {
    expect(http.callsTo("put", RESTORE_URL)).toHaveLength(1);
    expect(toastCount(mounted)).toBe(1);
  });

  // COV-DEF-526 (same root cause as the move to trash): the answer is not validated, so a refusal is announced as a success
  homeFailing("COV-DEF-526 a recovery the server refused (HTTP 403 with a body) does not show the success message", () => {
    expect(mounted.messages.success).not.toHaveBeenCalled();
    expect(mounted.messages.error).toHaveBeenCalledTimes(1);
  });
});

describe("TrashTableView delete permanently when the server refuses with an HTTP error body", () => {
  let mounted: ReturnType<typeof mountTrash>;
  let http: ReturnType<typeof stubApi>;

  beforeEach(async () => {
    http = stubApi({ delete: { [DELETE_URL]: failure(axiosError(FORBIDDEN, REFUSAL)) } });
    const user = setupUser();
    mounted = mountTrash([row("a")]);
    await confirmDelete(user);
    await waitFor(() => expect(toastCount(mounted)).toBeGreaterThan(0));
    expect(http.callsTo("delete", DELETE_URL)).toHaveLength(1);
  });

  homeTest("one delete request reaches the server and the page answers with exactly one message", () => {
    expect(http.callsTo("delete", DELETE_URL)).toHaveLength(1);
    expect(toastCount(mounted)).toBe(1);
  });

  // COV-DEF-526: same root cause
  homeFailing("COV-DEF-526 a permanent delete the server refused (HTTP 403 with a body) does not show the success message", () => {
    expect(mounted.messages.success).not.toHaveBeenCalled();
    expect(mounted.messages.error).toHaveBeenCalledTimes(1);
  });
});
