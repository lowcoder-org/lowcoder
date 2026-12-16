// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { mountAppRoot, mountComp, renderPropertyView } from "test/compHarness.test.helpers";
import copy from "copy-to-clipboard";
import { act, screen, waitFor } from "@testing-library/react";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { ChatControllerComp } from "./chatControllerComp";
import { registerRestorer } from "test/teardown.test.helpers";
import { firedEvents, recordedEvents } from "test/displayComps/displayComps.test.helpers";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { COLD_RENDER_TIMEOUT_MS, hookNamed, methodNamesOf, runMethod } from "test/hooks/hooks.test.helpers";

jest.mock("copy-to-clipboard");

// The websocket provider is the network boundary: the fake keeps what the store hooks use of the real one (a Yjs document,
// an awareness with the other users' presence, a status that can change, `on`/`off`, `destroy`), and records every instance
// so that a test can play the server and the other users.
jest.mock("@hocuspocus/provider", () => {
  const Y = jest.requireActual("yjs");
  const { Awareness } = jest.requireActual("y-protocols/awareness");
  const WebSocketStatus = { Connecting: "connecting", Connected: "connected", Disconnected: "disconnected" };
  class HocuspocusProvider {
    static instances: any[] = [];
    /** Test control: fills the shared documents before the first hook reads them, as a server that already holds data. */
    static seed: ((provider: any) => void) | undefined;
    configuration: any;
    document: any;
    awareness: any;
    destroyed = false;
    private listeners: Record<string, Set<(payload: any) => void>> = {};
    constructor(configuration: any) {
      this.configuration = { ...configuration, websocketProvider: { status: WebSocketStatus.Connecting } };
      this.document = configuration.document ?? new Y.Doc();
      this.awareness = new Awareness(this.document);
      HocuspocusProvider.instances.push(this);
      HocuspocusProvider.seed?.(this);
    }
    on(event: string, listener: (payload: any) => void) {
      (this.listeners[event] ??= new Set()).add(listener);
    }
    off(event: string, listener: (payload: any) => void) {
      this.listeners[event]?.delete(listener);
    }
    setAwarenessField(field: string, value: unknown) {
      this.awareness.setLocalStateField(field, value);
    }
    /** Test control: the connection changes its state, as the websocket does. */
    setStatus(status: string) {
      this.configuration.websocketProvider.status = status;
      this.listeners.status?.forEach((listener) => listener({ status }));
    }
    destroy() {
      this.destroyed = true;
      this.awareness.destroy();
    }
  }
  return { HocuspocusProvider, WebSocketStatus };
});

const CHAT_HOOK = "chat1";
const HOST_APP_ID = "host-app";
const ALL_EVENTS = [
  "userJoined",
  "userLeft",
  "roomSwitched",
  "connected",
  "disconnected",
  "error",
  "aiThinkingStarted",
  "aiThinkingStopped",
  "sharedStateChanged",
  "roomDataChanged",
] as const;
const CONNECTED = "connected";
const DISCONNECTED = "disconnected";
const REMOTE_CLIENT_A = 9001;
const REMOTE_CLIENT_B = 9002;
const ROOM_A = "room-a";
const ROOM_B = "room-b";
const NOW_MS = 1_700_000_000_000;

type App = Awaited<ReturnType<typeof mountAppRoot>>;
type Provider = InstanceType<typeof HocuspocusProvider> & {
  setStatus: (status: string) => void;
  awareness: any;
  document: any;
  configuration: any;
  destroyed: boolean;
};

const providers = () => (HocuspocusProvider as any).instances as Provider[];
const provider = () => providers()[providers().length - 1];

beforeEach(() => {
  (HocuspocusProvider as any).instances.length = 0;
  (HocuspocusProvider as any).seed = undefined;
});

/** Mounts an app with a chat controller hook with these settings and renders it under a context with these ids. */
async function mountChat(settings: Record<string, unknown> = {}, context: Record<string, unknown> = {}) {
  const dsl: any = { ui: { items: {}, layout: {} }, hooks: [] };
  dsl.hooks.push({
    compType: "chatController",
    name: CHAT_HOOK,
    comp: { userId: "u-1", userName: "Ann", onEvent: recordedEvents(...ALL_EVENTS), ...settings },
  });
  const app = await mountAppRoot(dsl);
  const view = app.render({
    views: (root: any) => (
      <ExternalEditorContext.Provider value={{ readOnly: false, applicationId: "app-under-test", ...context } as any}>
        {hookNamed(root, CHAT_HOOK).getView()}
      </ExternalEditorContext.Provider>
    ),
  });
  await act(async () => {});
  return { app, view };
}

const chatComp = (app: App) => hookNamed(app.root(), CHAT_HOOK).children.comp;
const exposed = (app: App) => (app.root().children.hooks as any).nameAndExposingInfo()[CHAT_HOOK].propertyValue;
const localUser = () => provider().awareness.getLocalState()?.user;

/** Another user joins (or changes) in the awareness, as the server tells the client. */
function remoteUser(clientId: number, user: Record<string, unknown> | null) {
  act(() => {
    const awareness = provider().awareness;
    const existed = awareness.getStates().has(clientId);
    if (user === null) {
      awareness.getStates().delete(clientId);
    } else {
      awareness.getStates().set(clientId, { user });
    }
    awareness.emit("change", [
      { added: user && !existed ? [clientId] : [], updated: user && existed ? [clientId] : [], removed: user === null ? [clientId] : [] },
      "remote",
    ]);
  });
}

/** Another user changes the shared documents: this runs the Yjs update that a remote edit causes. */
const remoteEdit = (change: () => void) => act(() => change());
const yMap = (name: string) => provider().document.getMap(name);

describe("chat controller hook: the connection", () => {
  test("starts connecting, offline-flagged as not ready and without error", async () => {
    const { app } = await mountChat();

    expect(exposed(app)).toMatchObject({
      ready: false,
      connectionStatus: trans("chatController.connectingStatus"),
      error: null,
      currentRoomId: null,
      onlineUsers: [],
      typingUsers: [],
      aiThinkingRooms: {},
      sharedState: {},
      roomData: {},
    });
    expect(firedEvents()).toEqual([]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("exposes the user it was configured with", async () => {
    const { app } = await mountChat({ userId: "u-7", userName: "Bea", applicationId: "sub-room" });

    expect(exposed(app)).toMatchObject({ userId: "u-7", userName: "Bea", applicationId: "sub-room" });
  }, COLD_RENDER_TIMEOUT_MS);

  test("becomes ready and online when the connection opens, and raises the connected event once", async () => {
    const { app } = await mountChat();

    act(() => provider().setStatus(CONNECTED));

    await waitFor(() => expect(exposed(app).ready).toBe(true));
    expect(exposed(app).connectionStatus).toBe(trans("chatController.onlineStatus"));
    expect(firedEvents()).toEqual(["connected"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("goes offline when the connection closes, and raises the disconnected event", async () => {
    const { app } = await mountChat();
    act(() => provider().setStatus(CONNECTED));
    await waitFor(() => expect(exposed(app).ready).toBe(true));

    act(() => provider().setStatus(DISCONNECTED));

    await waitFor(() => expect(exposed(app).ready).toBe(false));
    expect(exposed(app).connectionStatus).toBe(trans("chatController.offlineStatus"));
    expect(firedEvents()).toEqual(["connected", "disconnected"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a connection that never opened raises no disconnected event when it fails", async () => {
    const { app } = await mountChat();

    act(() => provider().setStatus(DISCONNECTED));

    await waitFor(() => expect(exposed(app).connectionStatus).toBe(trans("chatController.offlineStatus")));
    expect(firedEvents()).toEqual([]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("clears an authentication error when the connection opens", async () => {
    const { app } = await mountChat();
    act(() => provider().configuration.onAuthenticationFailed({ reason: "token expired" }));
    await waitFor(() => expect(exposed(app).error).toBe("token expired"));

    act(() => provider().setStatus(CONNECTED));

    await waitFor(() => expect(exposed(app).error).toBeNull());
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("chat controller hook: authentication failure", () => {
  test.each([
    ["the reason", { reason: "token expired", message: "ignored" }, "token expired"],
    ["the message when there is no reason", { message: "denied" }, "denied"],
    ["the default text when there is neither", {}, "Authentication failed"],
    ["the default text for no error object", undefined, "Authentication failed"],
  ])("exposes %s as the error and raises the error event", async (_label, failure, expected) => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    registerRestorer(() => consoleError.mockRestore());
    const { app } = await mountChat();

    act(() => provider().configuration.onAuthenticationFailed(failure));

    await waitFor(() => expect(exposed(app).error).toBe(expected));
    expect(firedEvents()).toEqual(["error"]);
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("chat controller hook: the room", () => {
  test.each([
    ["the default application id joins the room of the host app", {}, { hostApplicationId: HOST_APP_ID }, `signal_${HOST_APP_ID}`],
    ["an empty application id joins the room of the host app", { applicationId: "" }, { hostApplicationId: HOST_APP_ID }, `signal_${HOST_APP_ID}`],
    ["the host's own id joins the room of the host app", { applicationId: HOST_APP_ID }, { hostApplicationId: HOST_APP_ID }, `signal_${HOST_APP_ID}`],
    ["another id joins a sub-room of the host app", { applicationId: "support" }, { hostApplicationId: HOST_APP_ID }, `signal_${HOST_APP_ID}:support`],
    ["without a host id the application of the context is the host", { applicationId: "support" }, {}, "signal_app-under-test:support"],
    ["without any id the fallback name is used", {}, { applicationId: undefined }, "signal_lowcoder_app"],
    ["without any host id a sub-room hangs off the fallback name", { applicationId: "support" }, { applicationId: undefined }, "signal_lowcoder_app:support"],
  ])("%s", async (_label, settings, context, expectedRoom) => {
    await mountChat(settings, context);

    expect(provider().configuration.name).toBe(expectedRoom);
  }, COLD_RENDER_TIMEOUT_MS);

  test("announces the user to the others with no room and not typing", async () => {
    await mountChat({ userId: "u-7", userName: "Bea" });

    expect(localUser()).toEqual({ userId: "u-7", userName: "Bea", currentRoomId: null, typing: false });
  }, COLD_RENDER_TIMEOUT_MS);

  test("falls back to user_1 and the default name for an empty user", async () => {
    await mountChat({ userId: "", userName: "" });

    expect(localUser()).toEqual({ userId: "user_1", userName: trans("chatController.userNameDefault"), currentRoomId: null, typing: false });
  }, COLD_RENDER_TIMEOUT_MS);

  test("closes the connection when the hook goes away", async () => {
    const { view } = await mountChat();
    const connection = provider();

    view.unmount();

    expect(connection.destroyed).toBe(true);
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("chat controller hook: other users", () => {
  const ANN = { userId: "u-2", userName: "Cy", currentRoomId: ROOM_A, typing: false };
  const BOB = { userId: "u-3", userName: "Di", currentRoomId: null, typing: true };

  test("lists the others and raises userJoined when one arrives and userLeft when one goes, but not for the first list", async () => {
    const { app } = await mountChat();
    expect(firedEvents()).toEqual([]);

    remoteUser(REMOTE_CLIENT_A, ANN);
    await waitFor(() => expect(exposed(app).onlineUsers).toEqual([{ userId: "u-2", userName: "Cy", currentRoomId: ROOM_A }]));
    expect(firedEvents()).toEqual(["userJoined"]);

    remoteUser(REMOTE_CLIENT_B, BOB);
    await waitFor(() => expect(exposed(app).onlineUsers).toHaveLength(2));
    expect(exposed(app).onlineUsers[1]).toEqual({ userId: "u-3", userName: "Di", currentRoomId: null });
    expect(firedEvents()).toEqual(["userJoined", "userJoined"]);

    remoteUser(REMOTE_CLIENT_A, null);
    await waitFor(() => expect(exposed(app).onlineUsers).toHaveLength(1));
    expect(exposed(app).onlineUsers[0].userId).toBe("u-3");
    expect(firedEvents()).toEqual(["userJoined", "userJoined", "userLeft"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a user who is already there when the hook starts is listed without a userJoined event, and only the one who leaves goes", async () => {
    (HocuspocusProvider as any).seed = (seeded: Provider) => {
      seeded.awareness.getStates().set(REMOTE_CLIENT_A, { user: ANN });
      seeded.awareness.getStates().set(REMOTE_CLIENT_B, { user: BOB });
    };
    const { app } = await mountChat();
    await waitFor(() => expect(exposed(app).onlineUsers.map((user: any) => user.userId)).toEqual(["u-2", "u-3"]));
    expect(firedEvents()).toEqual([]);

    remoteUser(REMOTE_CLIENT_B, null);

    await waitFor(() => expect(exposed(app).onlineUsers.map((user: any) => user.userId)).toEqual(["u-2"]));
    expect(firedEvents()).toEqual(["userLeft"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a change of a user's presence raises neither joined nor left", async () => {
    const { app } = await mountChat();
    remoteUser(REMOTE_CLIENT_A, ANN);
    await waitFor(() => expect(exposed(app).onlineUsers).toHaveLength(1));

    remoteUser(REMOTE_CLIENT_A, { ...ANN, currentRoomId: ROOM_B });

    await waitFor(() => expect(exposed(app).onlineUsers[0].currentRoomId).toBe(ROOM_B));
    expect(firedEvents()).toEqual(["userJoined"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("exposes the typing users: the others that are typing, not the user itself", async () => {
    const { app } = await mountChat();

    remoteUser(REMOTE_CLIENT_A, ANN);
    remoteUser(REMOTE_CLIENT_B, BOB);
    remoteUser(9003, { userId: "u-1", userName: "Ann again", currentRoomId: null, typing: true });

    await waitFor(() => expect(exposed(app).typingUsers).toEqual([{ userId: "u-3", userName: "Di", roomId: null }]));
  }, COLD_RENDER_TIMEOUT_MS);

  test("typing users of other rooms are left out once the user is in a room", async () => {
    const { app } = await mountChat();
    remoteUser(REMOTE_CLIENT_A, { ...ANN, currentRoomId: ROOM_A, typing: true });
    remoteUser(REMOTE_CLIENT_B, { ...BOB, currentRoomId: ROOM_B, typing: true });
    await waitFor(() => expect(exposed(app).typingUsers).toHaveLength(2));

    act(() => {
      runMethod(chatComp(app), "switchRoom", ROOM_A);
    });

    await waitFor(() => expect(exposed(app).typingUsers).toEqual([{ userId: "u-2", userName: "Cy", roomId: ROOM_A }]));
  }, COLD_RENDER_TIMEOUT_MS);

  test("a user whose presence has no content is not listed", async () => {
    const { app } = await mountChat();

    act(() => {
      const awareness = provider().awareness;
      awareness.getStates().set(REMOTE_CLIENT_A, {});
      awareness.emit("change", [{ added: [REMOTE_CLIENT_A], updated: [], removed: [] }, "remote"]);
    });
    remoteUser(REMOTE_CLIENT_B, BOB);

    await waitFor(() => expect(exposed(app).onlineUsers).toHaveLength(1));
    expect(exposed(app).onlineUsers[0].userId).toBe("u-3");
  }, COLD_RENDER_TIMEOUT_MS);

  test("announces the user again, not typing, when the connection opens", async () => {
    const { app } = await mountChat();
    act(() => {
      runMethod(chatComp(app), "startTyping", ROOM_A);
    });
    await waitFor(() => expect(localUser().typing).toBe(true));

    act(() => provider().setStatus(CONNECTED));

    await waitFor(() => expect(localUser()).toEqual({ userId: "u-1", userName: "Ann", currentRoomId: null, typing: false }));
  }, COLD_RENDER_TIMEOUT_MS);

  test("announces the user again, not typing, when the number of others changes", async () => {
    const { app } = await mountChat();
    act(() => provider().setStatus(CONNECTED));
    await waitFor(() => expect(exposed(app).ready).toBe(true));
    act(() => {
      runMethod(chatComp(app), "startTyping", ROOM_A);
    });
    await waitFor(() => expect(localUser().typing).toBe(true));

    remoteUser(REMOTE_CLIENT_A, ANN);

    await waitFor(() => expect(localUser()).toEqual({ userId: "u-1", userName: "Ann", currentRoomId: null, typing: false }));
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("chat controller hook: shared documents", () => {
  test("exposes the shared state and raises sharedStateChanged for each later change, not for the first snapshot", async () => {
    const { app } = await mountChat();
    expect(exposed(app).sharedState).toEqual({});
    expect(firedEvents()).toEqual([]);

    remoteEdit(() => yMap("sharedState").set("theme", "dark"));

    await waitFor(() => expect(exposed(app).sharedState).toEqual({ theme: "dark" }));
    expect(firedEvents()).toEqual(["sharedStateChanged"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("exposes the room data and raises roomDataChanged for each later change", async () => {
    const { app } = await mountChat();

    remoteEdit(() => yMap("roomData").set(ROOM_A, { topic: "news" }));

    await waitFor(() => expect(exposed(app).roomData).toEqual({ [ROOM_A]: { topic: "news" } }));
    expect(firedEvents()).toEqual(["roomDataChanged"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("follows the thinking state of each room and raises started and stopped events", async () => {
    const { app } = await mountChat();
    expect(firedEvents()).toEqual([]);

    remoteEdit(() => yMap("aiActivity").set(ROOM_A, { roomId: ROOM_A, isThinking: true, timestamp: NOW_MS }));
    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: true }));
    expect(firedEvents()).toEqual(["aiThinkingStarted"]);

    remoteEdit(() => yMap("aiActivity").set(ROOM_A, { roomId: ROOM_A, isThinking: false, timestamp: NOW_MS + 1 }));
    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: false }));
    expect(firedEvents()).toEqual(["aiThinkingStarted", "aiThinkingStopped"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a room that is already thinking when the hook starts is exposed without a started event, and its end is reported", async () => {
    (HocuspocusProvider as any).seed = (seeded: Provider) =>
      seeded.document.getMap("aiActivity").set(ROOM_A, { roomId: ROOM_A, isThinking: true, timestamp: NOW_MS });
    const { app } = await mountChat();
    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: true }));
    expect(firedEvents()).toEqual([]);

    remoteEdit(() => yMap("aiActivity").set(ROOM_A, { roomId: ROOM_A, isThinking: false, timestamp: NOW_MS + 1 }));

    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: false }));
    expect(firedEvents()).toEqual(["aiThinkingStopped"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("shared state and room data that exist when the hook starts are exposed without a change event", async () => {
    (HocuspocusProvider as any).seed = (seeded: Provider) => {
      seeded.document.getMap("sharedState").set("theme", "dark");
      seeded.document.getMap("roomData").set(ROOM_A, { topic: "news" });
    };

    const { app } = await mountChat();

    await waitFor(() => expect(exposed(app).sharedState).toEqual({ theme: "dark" }));
    expect(exposed(app).roomData).toEqual({ [ROOM_A]: { topic: "news" } });
    expect(firedEvents()).toEqual([]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a room that was thinking and is removed counts as stopped", async () => {
    const { app } = await mountChat();
    remoteEdit(() => yMap("aiActivity").set(ROOM_A, { roomId: ROOM_A, isThinking: true, timestamp: NOW_MS }));
    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: true }));

    remoteEdit(() => yMap("aiActivity").delete(ROOM_A));

    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({}));
    expect(firedEvents()).toEqual(["aiThinkingStarted", "aiThinkingStopped"]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a removed room that was not thinking raises nothing", async () => {
    const { app } = await mountChat();
    remoteEdit(() => yMap("aiActivity").set(ROOM_A, { roomId: ROOM_A, isThinking: false, timestamp: NOW_MS }));
    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: false }));

    remoteEdit(() => yMap("aiActivity").delete(ROOM_A));

    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({}));
    expect(firedEvents()).toEqual([]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("a room that keeps thinking raises no second started event", async () => {
    const { app } = await mountChat();
    remoteEdit(() => yMap("aiActivity").set(ROOM_A, { roomId: ROOM_A, isThinking: true, timestamp: NOW_MS }));
    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: true }));

    remoteEdit(() => yMap("aiActivity").set(ROOM_A, { roomId: ROOM_A, isThinking: true, timestamp: NOW_MS + 5 }));
    remoteEdit(() => yMap("aiActivity").set(ROOM_B, { roomId: ROOM_B, isThinking: false, timestamp: NOW_MS + 6 }));

    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: true, [ROOM_B]: false }));
    expect(firedEvents()).toEqual(["aiThinkingStarted"]);
  }, COLD_RENDER_TIMEOUT_MS);
});

describe("chat controller hook: methods", () => {
  async function mountReady() {
    const mounted = await mountChat();
    act(() => provider().setStatus(CONNECTED));
    await waitFor(() => expect(exposed(mounted.app).ready).toBe(true));
    return mounted;
  }
  const call = (app: App, name: string, ...params: unknown[]) =>
    act(() => {
      runMethod(chatComp(app), name, ...params);
    });

  test("exposes the nine methods in order", async () => {
    const { app } = await mountChat();

    expect(methodNamesOf(chatComp(app))).toEqual([
      "startTyping",
      "stopTyping",
      "switchRoom",
      "setAiThinking",
      "setSharedState",
      "deleteSharedState",
      "setRoomData",
      "deleteRoomData",
      "setUser",
    ]);
  }, COLD_RENDER_TIMEOUT_MS);

  test("startTyping marks the user as typing in the given room", async () => {
    const { app } = await mountReady();

    call(app, "startTyping", ROOM_A);

    await waitFor(() => expect(localUser()).toEqual({ userId: "u-1", userName: "Ann", currentRoomId: ROOM_A, typing: true }));
  }, COLD_RENDER_TIMEOUT_MS);

  test("startTyping without a room uses the current room, and none when there is none", async () => {
    const { app } = await mountReady();
    call(app, "startTyping");
    await waitFor(() => expect(localUser()).toEqual({ userId: "u-1", userName: "Ann", currentRoomId: null, typing: true }));

    call(app, "switchRoom", ROOM_B);
    await waitFor(() => expect(exposed(app).currentRoomId).toBe(ROOM_B));
    call(app, "startTyping");

    await waitFor(() => expect(localUser()).toEqual({ userId: "u-1", userName: "Ann", currentRoomId: ROOM_B, typing: true }));
  }, COLD_RENDER_TIMEOUT_MS);

  test("stopTyping clears the typing mark and keeps the room", async () => {
    const { app } = await mountReady();
    call(app, "switchRoom", ROOM_B);
    await waitFor(() => expect(exposed(app).currentRoomId).toBe(ROOM_B));
    call(app, "startTyping");
    await waitFor(() => expect(localUser().typing).toBe(true));

    call(app, "stopTyping");

    await waitFor(() => expect(localUser()).toEqual({ userId: "u-1", userName: "Ann", currentRoomId: ROOM_B, typing: false }));
  }, COLD_RENDER_TIMEOUT_MS);

  test("switchRoom exposes the room, tells the others, stops typing and raises roomSwitched", async () => {
    const { app } = await mountReady();
    call(app, "startTyping", ROOM_A);
    await waitFor(() => expect(localUser().typing).toBe(true));

    call(app, "switchRoom", ROOM_B);

    await waitFor(() => expect(exposed(app).currentRoomId).toBe(ROOM_B));
    expect(localUser()).toEqual({ userId: "u-1", userName: "Ann", currentRoomId: ROOM_B, typing: false });
    expect(firedEvents()).toContain("roomSwitched");
  }, COLD_RENDER_TIMEOUT_MS);

  test.each([
    ["true as a boolean", true, true],
    ["true as text", "true", true],
    ["false as text", "false", false],
    ["another value", "yes", false],
  ])("setAiThinking takes %s", async (_label, flag, expected) => {
    const { app } = await mountReady();
    const now = jest.spyOn(Date, "now").mockReturnValue(NOW_MS);
    registerRestorer(() => now.mockRestore());

    call(app, "setAiThinking", ROOM_A, flag);

    await waitFor(() => expect(yMap("aiActivity").get(ROOM_A)).toEqual({ roomId: ROOM_A, isThinking: expected, timestamp: NOW_MS }));
    await waitFor(() => expect(exposed(app).aiThinkingRooms).toEqual({ [ROOM_A]: expected }));
  }, COLD_RENDER_TIMEOUT_MS);

  test("setSharedState and deleteSharedState change the shared state", async () => {
    const { app } = await mountReady();

    call(app, "setSharedState", "theme", { mode: "dark" });
    await waitFor(() => expect(exposed(app).sharedState).toEqual({ theme: { mode: "dark" } }));

    call(app, "setSharedState", "lang", "de");
    await waitFor(() => expect(exposed(app).sharedState).toEqual({ theme: { mode: "dark" }, lang: "de" }));

    call(app, "deleteSharedState", "theme");
    await waitFor(() => expect(exposed(app).sharedState).toEqual({ lang: "de" }));
  }, COLD_RENDER_TIMEOUT_MS);

  test("setRoomData adds keys to the data of a room and keeps the others", async () => {
    const { app } = await mountReady();

    call(app, "setRoomData", ROOM_A, "topic", "news");
    call(app, "setRoomData", ROOM_A, "pinned", 3);
    call(app, "setRoomData", ROOM_B, "topic", "sport");

    await waitFor(() =>
      expect(exposed(app).roomData).toEqual({ [ROOM_A]: { topic: "news", pinned: 3 }, [ROOM_B]: { topic: "sport" } })
    );
  }, COLD_RENDER_TIMEOUT_MS);

  test("deleteRoomData with a key removes that key, and the room once no key is left", async () => {
    const { app } = await mountReady();
    call(app, "setRoomData", ROOM_A, "topic", "news");
    call(app, "setRoomData", ROOM_A, "pinned", 3);
    await waitFor(() => expect(exposed(app).roomData[ROOM_A]).toEqual({ topic: "news", pinned: 3 }));

    call(app, "deleteRoomData", ROOM_A, "topic");
    await waitFor(() => expect(exposed(app).roomData).toEqual({ [ROOM_A]: { pinned: 3 } }));

    call(app, "deleteRoomData", ROOM_A, "pinned");
    await waitFor(() => expect(exposed(app).roomData).toEqual({}));
  }, COLD_RENDER_TIMEOUT_MS);

  test("deleteRoomData without a key removes the whole room", async () => {
    const { app } = await mountReady();
    call(app, "setRoomData", ROOM_A, "topic", "news");
    call(app, "setRoomData", ROOM_B, "topic", "sport");
    await waitFor(() => expect(Object.keys(exposed(app).roomData)).toHaveLength(2));

    call(app, "deleteRoomData", ROOM_A);

    await waitFor(() => expect(exposed(app).roomData).toEqual({ [ROOM_B]: { topic: "sport" } }));
  }, COLD_RENDER_TIMEOUT_MS);

  test("deleteRoomData of a room that has no data does nothing", async () => {
    const { app } = await mountReady();
    call(app, "setRoomData", ROOM_B, "topic", "sport");
    await waitFor(() => expect(exposed(app).roomData).toEqual({ [ROOM_B]: { topic: "sport" } }));

    call(app, "deleteRoomData", ROOM_A, "topic");

    expect(exposed(app).roomData).toEqual({ [ROOM_B]: { topic: "sport" } });
    expect(yMap("roomData").has(ROOM_A)).toBe(false);
  }, COLD_RENDER_TIMEOUT_MS);

  test("setUser changes the user id and name, each only when it is given, and announces the new user", async () => {
    const { app } = await mountReady();

    call(app, "setUser", "u-9", "Eve");
    await waitFor(() => expect(exposed(app)).toMatchObject({ userId: "u-9", userName: "Eve" }));
    await waitFor(() => expect(localUser()).toMatchObject({ userId: "u-9", userName: "Eve" }));

    call(app, "setUser", "", "Fay");
    await waitFor(() => expect(exposed(app).userName).toBe("Fay"));
    expect(exposed(app).userId).toBe("u-9");

    call(app, "setUser", "u-10");
    await waitFor(() => expect(exposed(app).userId).toBe("u-10"));
    expect(exposed(app).userName).toBe("Fay");
  }, COLD_RENDER_TIMEOUT_MS);

  test("the eight methods that need the rendered controller do nothing before the hook has been rendered", async () => {
    const mounted = await mountComp(ChatControllerComp, {});
    const comp = mounted.comp() as any;

    for (const [name, params] of [
      ["startTyping", [ROOM_A]],
      ["stopTyping", []],
      ["switchRoom", [ROOM_A]],
      ["setAiThinking", [ROOM_A, true]],
      ["setSharedState", ["k", 1]],
      ["deleteSharedState", ["k"]],
      ["setRoomData", [ROOM_A, "k", 1]],
      ["deleteRoomData", [ROOM_A, "k"]],
    ] as const) {
      expect(() => runMethod(comp, name, ...params)).not.toThrow();
    }
    expect(providers()).toHaveLength(0);
    expect(comp.children.currentRoomId.getView()).toBeNull();
  });
});

describe("chat controller hook: property view", () => {
  test("shows the documentation link, the three settings and the interaction section", async () => {
    await renderPropertyView(ChatControllerComp, {});

    for (const label of ["applicationIdLabel", "userIdLabel", "userNameLabel"]) {
      expect(await screen.findByText(trans(`chatController.${label}`))).toBeInTheDocument();
    }
    expect(document.querySelector(`a[href="${trans("docUrls.githubChatController")}"]`)).not.toBeNull();
    expect((await screen.findAllByText(sectionNames.interaction)).length).toBeGreaterThan(0);
  }, COLD_RENDER_TIMEOUT_MS);
});
