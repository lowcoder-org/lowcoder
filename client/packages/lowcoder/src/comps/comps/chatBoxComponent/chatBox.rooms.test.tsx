import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderChatBox, exposed, firedEvents, ME, PUBLIC_ROOM, PRIVATE_ROOM, LLM_ROOM } from "test/chat/chatBox.test.helpers";
import { stubElementScrollTo } from "test/chat/chat.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");

const COLD_TEST_TIMEOUT_MS = 20000;

beforeEach(() => {
  stubElementScrollTo();
  stubMatchMedia(false);
});

const roomRow = (name: string) => screen.getByTitle(name);
/** The button whose visible label is `text` (antd puts an icon before the label, so the accessible name is longer; role queries are also slow on this DOM). */
const buttonWithText = (scope: any, text: string) =>
  scope.getAllByText(text).map((el: HTMLElement) => el.closest("button")).find(Boolean) as HTMLElement;

describe("[ChatBox] switching and leaving rooms", () => {
  it("clicking another room publishes its id as pendingRoomId and fires roomSwitch", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    await user.click(roomRow(PRIVATE_ROOM.name));
    await rendered.settle();
    expect(exposed(rendered, "pendingRoomId")).toBe(PRIVATE_ROOM.id);
    expect(firedEvents()).toEqual(["roomSwitch"]);
  });

  it("clicking the active room does nothing", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    await user.click(roomRow(PUBLIC_ROOM.name));
    await rendered.settle();
    expect(exposed(rendered, "pendingRoomId")).toBe("");
    expect(firedEvents()).toEqual([]);
  });

  it("leaving the active room asks for confirmation, then publishes the id and fires roomLeave", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    const leaveIcon = within(roomRow(PUBLIC_ROOM.name)).getByRole("img", { name: "logout" });

    await user.click(leaveIcon);
    expect(await screen.findByText(trans("chatBox.leaveRoomConfirm", { roomName: PUBLIC_ROOM.name }))).toBeTruthy();
    expect(firedEvents()).toEqual([]);

    await user.click(screen.getByRole("button", { name: trans("chatBox.leaveAction") }));
    await rendered.settle();
    expect(exposed(rendered, "pendingRoomId")).toBe(PUBLIC_ROOM.id);
    expect(firedEvents()).toEqual(["roomLeave"]);
  });

  it("cancelling the leave confirmation fires nothing and does not switch rooms", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    await user.click(within(roomRow(PUBLIC_ROOM.name)).getByRole("img", { name: "logout" }));
    await user.click(await screen.findByRole("button", { name: trans("chatBox.cancelAction") }));
    await rendered.settle();
    expect(firedEvents()).toEqual([]);
    expect(exposed(rendered, "pendingRoomId")).toBe("");
  });
});

describe("[ChatBox] searching rooms", () => {
  const search = () => screen.getByPlaceholderText(trans("chatBox.searchPlaceholder"));

  it("filters rooms by name case-insensitively and counts the results", async () => {
    const user = setupUser();
    await renderChatBox();
    await user.type(search(), "SEC");
    expect(screen.getByText(new RegExp(trans("chatBox.searchResultsCountSingle", { count: 1 }).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))).toBeTruthy();
    expect(roomRow(PRIVATE_ROOM.name)).toBeTruthy();
    expect(screen.queryByTitle(PUBLIC_ROOM.name)).toBeNull();
    // results are a flat list: no group labels
    expect(screen.queryByText(trans("chatBox.privateRoomsLabel"))).toBeNull();
  });

  it("uses the plural text for several results", async () => {
    const user = setupUser();
    await renderChatBox({ rooms: [PUBLIC_ROOM, { ...PUBLIC_ROOM, id: "r2", name: "General 2" }] });
    await user.type(search(), "gen");
    expect(screen.getByText(new RegExp(trans("chatBox.searchResultsCountPlural", { count: 2 }).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))).toBeTruthy();
  });

  it("says when nothing matches, and Back returns to the full list", async () => {
    const user = setupUser();
    await renderChatBox();
    await user.type(search(), "zzz");
    expect(screen.getByText(new RegExp(trans("chatBox.noRoomsMatch", { searchQuery: "zzz" })))).toBeTruthy();
    await user.click(screen.getByRole("button", { name: trans("chatBox.backAction") }));
    expect((search() as HTMLInputElement).value).toBe("");
    expect(screen.getByText(trans("chatBox.publicRoomsLabel"))).toBeTruthy();
  });

  it("emptying the box with backspace leaves the search", async () => {
    const user = setupUser();
    await renderChatBox();
    await user.type(search(), "a");
    expect(screen.queryByText(trans("chatBox.publicRoomsLabel"))).toBeNull();
    await user.type(search(), "{Backspace}");
    expect(screen.getByText(trans("chatBox.publicRoomsLabel"))).toBeTruthy();
  });

  it("choosing a result switches to that room and ends the search", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    await user.type(search(), "help");
    await user.click(roomRow(LLM_ROOM.name));
    await rendered.settle();
    expect(exposed(rendered, "pendingRoomId")).toBe(LLM_ROOM.id);
    expect((search() as HTMLInputElement).value).toBe("");
    expect(screen.getByText(trans("chatBox.publicRoomsLabel"))).toBeTruthy();
  });
});

describe("[ChatBox] creating a room", () => {
  const openModal = async (user: ReturnType<typeof setupUser>) => {
    await user.click(document.querySelector(".anticon-plus")!.closest("button") as HTMLElement);
    return screen.findByRole("dialog");
  };

  it("creates a public room: the form values become exposed state and roomCreate fires", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    const dialog = await openModal(user);

    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.roomNamePlaceholderNormal")), "  Lunch  ");
    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.descriptionPlaceholder")), "where to eat");
    await user.click(buttonWithText(within(dialog), trans("chatBox.createRoomButton")));

    await waitFor(() => expect(firedEvents()).toEqual(["roomCreate"]));
    await rendered.settle();
    expect(exposed(rendered, "newRoomName")).toBe("Lunch");
    expect(exposed(rendered, "newRoomType")).toBe("public");
    expect(exposed(rendered, "newRoomDescription")).toBe("where to eat");
    expect(exposed(rendered, "newRoomLlmQuery")).toBe("");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("creates a private room when the visibility is switched", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    const dialog = await openModal(user);
    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.roomNamePlaceholderNormal")), "Quiet");
    await user.click(within(dialog).getByLabelText(new RegExp(trans("chatBox.privateRoomsLabel"))));
    await user.click(buttonWithText(within(dialog), trans("chatBox.createRoomButton")));
    await waitFor(() => expect(firedEvents()).toEqual(["roomCreate"]));
    await rendered.settle();
    expect(exposed(rendered, "newRoomType")).toBe("private");
  });

  it("validates the name: required, at least 2 and at most 50 characters", async () => {
    const user = setupUser();
    await renderChatBox();
    const dialog = await openModal(user);
    const create = () => buttonWithText(within(dialog), trans("chatBox.createRoomButton"));
    const name = within(dialog).getByPlaceholderText(trans("chatBox.roomNamePlaceholderNormal"));

    await user.click(create());
    expect(await within(dialog).findByText(trans("chatBox.roomNameRequired"))).toBeTruthy();

    await user.type(name, "a");
    await user.click(create());
    expect(await within(dialog).findByText(trans("chatBox.roomNameMin"))).toBeTruthy();

    await user.clear(name);
    fireEvent.change(name, { target: { value: "x".repeat(51) } });
    await user.click(create());
    expect(await within(dialog).findByText(trans("chatBox.roomNameMax"))).toBeTruthy();
    expect(firedEvents()).toEqual([]);
  });

  it("creates an AI room with the query that answers in it", async () => {
    const user = setupUser();
    const rendered = await renderChatBox();
    const dialog = await openModal(user);

    await user.click(within(dialog).getByText(trans("chatBox.aiRoomLabel")));
    expect(await within(dialog).findByText(trans("chatBox.aiRoomMessage"))).toBeTruthy();
    expect(within(dialog).queryByText(trans("chatBox.visibilityLabel"))).toBeNull();

    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.roomNamePlaceholderAi")), "Helper 2");
    await user.click(buttonWithText(within(dialog), trans("chatBox.createAiRoomButton")));
    expect(await within(dialog).findByText(trans("chatBox.queryNameRequired"))).toBeTruthy();
    expect(firedEvents()).toEqual([]);

    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.queryNamePlaceholder")), "  askModel  ");
    await user.click(buttonWithText(within(dialog), trans("chatBox.createAiRoomButton")));

    await waitFor(() => expect(firedEvents()).toEqual(["roomCreate"]));
    await rendered.settle();
    expect(exposed(rendered, "newRoomName")).toBe("Helper 2");
    expect(exposed(rendered, "newRoomType")).toBe("llm");
    expect(exposed(rendered, "newRoomLlmQuery")).toBe("askModel");
  }, COLD_TEST_TIMEOUT_MS);

  it("switching back from AI to normal restores the visibility choice, and Cancel forgets the input", async () => {
    const user = setupUser();
    await renderChatBox();
    let dialog = await openModal(user);
    await user.click(within(dialog).getByText(trans("chatBox.aiRoomLabel")));
    await user.click(within(dialog).getByText(trans("chatBox.normalRoomLabel")));
    expect(await within(dialog).findByText(trans("chatBox.visibilityLabel"))).toBeTruthy();
    expect((within(dialog).getByLabelText(new RegExp(trans("chatBox.publicRoomsLabel"))) as HTMLInputElement).checked).toBe(true);

    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.roomNamePlaceholderNormal")), "draft");
    await user.click(buttonWithText(within(dialog), trans("chatBox.cancelAction")));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    dialog = await openModal(user);
    expect((within(dialog).getByPlaceholderText(trans("chatBox.roomNamePlaceholderNormal")) as HTMLInputElement).value).toBe("");
    expect(firedEvents()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("[ChatBox] inviting and invitations", () => {
  it("invites a user to a private room: the id is published and inviteSend fires", async () => {
    const user = setupUser();
    const rendered = await renderChatBox({ currentRoomId: PRIVATE_ROOM.id });
    await user.click(document.querySelector(".anticon-user-add")!.closest("button") as HTMLElement);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("chatBox.sendingInviteFor", { roomName: PRIVATE_ROOM.name }))).toBeTruthy();

    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.inviteUserIdPlaceholder")), "  u-bob  ");
    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.inviteUserNamePlaceholder")), "Bob");
    await user.click(buttonWithText(within(dialog), trans("chatBox.sendInviteButton")));

    await waitFor(() => expect(firedEvents()).toEqual(["inviteSend"]));
    await rendered.settle();
    expect(exposed(rendered, "inviteTargetUserId")).toBe("u-bob");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }, COLD_TEST_TIMEOUT_MS);

  it("an invitation without a display name still goes out: only the id is published", async () => {
    const user = setupUser();
    const rendered = await renderChatBox({ currentRoomId: PRIVATE_ROOM.id });
    await user.click(document.querySelector(".anticon-user-add")!.closest("button") as HTMLElement);
    const dialog = await screen.findByRole("dialog");

    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.inviteUserIdPlaceholder")), "u-eve");
    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.inviteUserNamePlaceholder")), "   ");
    await user.click(buttonWithText(within(dialog), trans("chatBox.sendInviteButton")));

    await waitFor(() => expect(firedEvents()).toEqual(["inviteSend"]));
    await rendered.settle();
    expect(exposed(rendered, "inviteTargetUserId")).toBe("u-eve");
  }, COLD_TEST_TIMEOUT_MS);

  it("Cancel closes the invite dialog without an invitation", async () => {
    const user = setupUser();
    await renderChatBox({ currentRoomId: PRIVATE_ROOM.id });
    await user.click(document.querySelector(".anticon-user-add")!.closest("button") as HTMLElement);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByPlaceholderText(trans("chatBox.inviteUserIdPlaceholder")), "u-x");
    await user.click(buttonWithText(within(dialog), trans("chatBox.cancelAction")));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(firedEvents()).toEqual([]);
  }, COLD_TEST_TIMEOUT_MS);

  it("an open invite dialog says invitations are for private rooms once the current room is no longer private", async () => {
    const user = setupUser();
    const rendered = await renderChatBox({ currentRoomId: PRIVATE_ROOM.id });
    await user.click(document.querySelector(".anticon-user-add")!.closest("button") as HTMLElement);
    await screen.findByRole("dialog");

    // the app moves the box to another room while the dialog is open
    const { changeChildAction } = require("lowcoder-core");
    rendered.dispatch(changeChildAction("currentRoomId", PUBLIC_ROOM.id, false));
    await rendered.settle();

    expect(await screen.findByText(trans("chatBox.invitesPrivateOnly"))).toBeTruthy();
  }, COLD_TEST_TIMEOUT_MS);

  const INVITE = { id: "inv-1", roomId: "r9", roomName: "Secret club", fromUserId: "u-ada", fromUserName: "Ada", toUserId: ME.id, timestamp: 1 };

  it("accepting an invitation publishes its id and fires inviteAccept", async () => {
    const user = setupUser();
    const rendered = await renderChatBox({ pendingInvites: [INVITE] });
    await user.click(screen.getByRole("button", { name: trans("chatBox.acceptAction") }));
    await rendered.settle();
    expect(exposed(rendered, "pendingInviteId")).toBe("inv-1");
    expect(firedEvents()).toEqual(["inviteAccept"]);
  });

  it("declining an invitation publishes its id and fires inviteDecline", async () => {
    const user = setupUser();
    const rendered = await renderChatBox({ pendingInvites: [{ ...INVITE, id: "inv-2" }] });
    await user.click(screen.getByRole("button", { name: trans("chatBox.declineAction") }));
    await rendered.settle();
    expect(exposed(rendered, "pendingInviteId")).toBe("inv-2");
    expect(firedEvents()).toEqual(["inviteDecline"]);
  });
});
