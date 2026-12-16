import "@testing-library/jest-dom";
import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { axiosError, failure, stubApi } from "test/httpBoundary.test.helpers";
import { stubClipboard } from "test/browser.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { homeTest, renderHome } from "test/home/home.test.helpers";
import UserApiKeysCard from "./UserApiKeysCard";

const CREATE_URL = "/auth/api-key";
const deleteUrl = (id: string) => `/auth/api-key/${id}`;
const BAD_GATEWAY = 502;
const KEY_ONE = { id: "k1", name: "CI key", description: "for the pipeline", token: "tok-one" };
const KEY_TWO = { id: "k2", name: "Local key", description: "", token: "tok-two" };
const CREATED = { id: "k3", name: "New key", description: "", token: "tok-new" };

const withKeys = (apiKeys: unknown[]) => ({ ui: { users: { apiKeys } } }) as never;
const rowOf = (text: string) => screen.getByText(text).closest("tr") as HTMLElement;

function mountCard(apiKeys: unknown[] = [KEY_ONE, KEY_TWO]) {
  return renderHome(<UserApiKeysCard />, { state: withKeys(apiKeys) });
}

async function fillAndSave(user: ReturnType<typeof setupUser>, name: string) {
  await user.click(screen.getByRole("button", { name: new RegExp(trans("profile.createApiKey")) }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Name" })), name);
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  return dialog;
}

describe("UserApiKeysCard list", () => {
  homeTest("lists name, description (a dash when empty) and token of every key and links to the API documentation", () => {
    mountCard();
    expect(screen.getByRole("heading", { level: 4, name: trans("profile.apiKeys") })).toBeInTheDocument();
    expect(within(rowOf("CI key")).getByText("for the pipeline")).toBeInTheDocument();
    expect(within(rowOf("CI key")).getByText("tok-one")).toBeInTheDocument();
    expect(within(rowOf("Local key")).getByText("-")).toBeInTheDocument();
    const docs = screen.getByRole("link", { name: trans("home.howToUseAPI") });
    expect(docs).toHaveAttribute("href", trans("docUrls.apiDocHome"));
    expect(docs).toHaveAttribute("target", "_blank");
    expect(docs).toHaveAttribute("rel", "noopener noreferrer");
  });

  homeTest("without keys the table is empty and no notice about a new key is shown", () => {
    mountCard([]);
    expect(document.querySelectorAll("tbody tr.ant-table-row")).toHaveLength(0);
    expect(screen.queryByText(trans("profile.apiKeyInfo"))).not.toBeInTheDocument();
  });
});

describe("UserApiKeysCard create", () => {
  homeTest("a saved key is sent with its empty description, announced, and the list is reloaded", async () => {
    const http = stubApi({ post: { [CREATE_URL]: { success: true, data: CREATED } } });
    const user = setupUser();
    const { messages, actionsOfType } = mountCard();

    await fillAndSave(user, "New key");

    await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("idSource.saveSuccess")));
    expect(http.callsTo("post", CREATE_URL)).toHaveLength(1);
    expect(http.callsTo("post", CREATE_URL)[0].body).toEqual({ name: "New key", description: "" });
    expect(actionsOfType(ReduxActionTypes.FETCH_API_KEYS)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  homeTest("after a new key is listed its token can be copied, with a notice about it", async () => {
    stubApi({ post: { [CREATE_URL]: { success: true, data: CREATED } } });
    const user = setupUser();
    const clipboard = stubClipboard();
    const { messages } = mountCard([KEY_ONE, CREATED]);

    await fillAndSave(user, "New key");
    expect(await screen.findByText(trans("profile.apiKeyInfo"))).toBeInTheDocument();

    await user.click(within(rowOf("New key")).getByText("tok-new"));
    expect(clipboard.writes()).toEqual(["tok-new"]);
    await waitFor(() => expect(messages.success).toHaveBeenCalledWith("Copied to clipboard!"));
    // other keys stay plain text
    expect(within(rowOf("CI key")).getByText("tok-one").closest("div")).not.toHaveStyle({ cursor: "pointer" });
  });

  homeTest("when the browser refuses the copy the user is told", async () => {
    stubApi({ post: { [CREATE_URL]: { success: true, data: CREATED } } });
    const user = setupUser();
    const refused = jest.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    registerRestorer(() => refused.mockRestore());
    const { messages } = mountCard([CREATED]);
    await fillAndSave(user, "New key");
    await screen.findByText(trans("profile.apiKeyInfo"));

    await user.click(within(rowOf("New key")).getByText("tok-new"));

    await waitFor(() => expect(messages.error).toHaveBeenCalledWith("Failed to copy!"));
    expect(messages.success).not.toHaveBeenCalledWith("Copied to clipboard!");
    expect(refused).toHaveBeenCalledWith("tok-new");
  });

  homeTest("a failed creation reports the server message and closes the dialog with no new key", async () => {
    stubApi({ post: { [CREATE_URL]: failure(axiosError(BAD_GATEWAY, { success: false })) } });
    const user = setupUser();
    const { messages, actionsOfType } = mountCard();

    await fillAndSave(user, "Doomed");

    await waitFor(() => expect(messages.error).toHaveBeenCalledTimes(1));
    expect(messages.success).not.toHaveBeenCalled();
    expect(actionsOfType(ReduxActionTypes.FETCH_API_KEYS)).toHaveLength(1);
    expect(screen.queryByText(trans("profile.apiKeyInfo"))).not.toBeInTheDocument();
  });

  homeTest("cancelling the dialog discards what was typed", async () => {
    const http = stubApi({});
    const user = setupUser();
    mountCard();
    await user.click(screen.getByRole("button", { name: new RegExp(trans("profile.createApiKey")) }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Name" })), "draft");
    await user.click(within(dialog).getByRole("button", { name: trans("cancel") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: new RegExp(trans("profile.createApiKey")) }));
    const again = await screen.findByRole("dialog");
    expect(within(again).getByPlaceholderText(trans("idSource.formPlaceholder", { label: "Name" }))).toHaveValue("");
    expect(http.calls()).toHaveLength(0);
  });
});

describe("UserApiKeysCard delete", () => {
  async function confirmDelete(user: ReturnType<typeof setupUser>, name: string) {
    await user.click(Array.from(rowOf(name).querySelectorAll("svg")).pop()!);
    await user.click(await screen.findByText(trans("delete"), { selector: "span" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("profile.deleteApiKeyContent"))).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: trans("delete") }));
  }

  homeTest("a confirmed deletion removes that key on the server and reloads the list", async () => {
    const http = stubApi({ delete: { [deleteUrl("k2")]: { success: true } } });
    const user = setupUser();
    const { actionsOfType } = mountCard();

    await confirmDelete(user, "Local key");

    await waitFor(() => expect(actionsOfType(ReduxActionTypes.FETCH_API_KEYS)).toHaveLength(1));
    expect(http.callsTo("delete", deleteUrl("k2"))).toHaveLength(1);
    expect(http.callsTo("delete", deleteUrl("k1"))).toHaveLength(0);
  });

  homeTest("a failed deletion tells the user and does not reload the list", async () => {
    stubApi({ delete: { [deleteUrl("k1")]: failure(axiosError(BAD_GATEWAY, { success: false })) } });
    const user = setupUser();
    const { messages, actionsOfType } = mountCard();

    await confirmDelete(user, "CI key");

    await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("profile.deleteApiKeyError")));
    expect(actionsOfType(ReduxActionTypes.FETCH_API_KEYS)).toHaveLength(0);
  });

  homeTest("nothing is sent before the deletion is confirmed", async () => {
    const http = stubApi({});
    const user = setupUser();
    mountCard();
    await user.click(Array.from(rowOf("CI key").querySelectorAll("svg")).pop()!);
    await user.click(await screen.findByText(trans("delete"), { selector: "span" }));
    await screen.findByRole("dialog");
    expect(http.calls()).toHaveLength(0);
  });
});
