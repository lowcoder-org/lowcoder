import copy from "copy-to-clipboard";
import { ChatBoxComp } from "comps/comps/chatBoxComponent";
import { renderCompView } from "test/compHarness.test.helpers";
import { restoreProperty } from "test/teardown.test.helpers";
import { customAction } from "lowcoder-core";

// Helpers for the tests of the chat box comp (client-coverage P14). A test file using `recordedEvent` must call
// `jest.mock("copy-to-clipboard")`: an event handler of the comp copies the NAME of the event, so the events that fired
// are the calls of the mocked module.

export const CHAT_BOX_EVENTS = [
  "messageSent",
  "startTyping",
  "stopTyping",
  "roomSwitch",
  "roomLeave",
  "roomCreate",
  "inviteSend",
  "inviteAccept",
  "inviteDecline",
  "fileUpload",
] as const;

export const recordedEvent = (name: string) => ({ name, handler: { compType: "copyToClipboard", comp: { value: name } } });
export const allRecordedEvents = () => CHAT_BOX_EVENTS.map(recordedEvent);
export const firedEvents = (): string[] => (copy as unknown as jest.Mock).mock.calls.map((call) => call[0] as string);

export const ME = { id: "u-me", name: "Me Myself" };

export const PUBLIC_ROOM = {
  id: "room-pub",
  name: "General",
  type: "public",
  description: "Everything goes",
  members: [ME.id, "u-ada"],
  createdBy: ME.id,
  createdAt: 1_700_000_000_000,
  llmQueryName: null,
};
export const PRIVATE_ROOM = { ...PUBLIC_ROOM, id: "room-priv", name: "Secret", type: "private", description: null };
export const LLM_ROOM = { ...PUBLIC_ROOM, id: "room-llm", name: "Helper", type: "llm", description: null, llmQueryName: "askModel" };

type DslOverrides = Record<string, unknown>;

/**
 * The DSL of a chat box. Arrays that the DSL keeps as JSON text (`rooms`, `messages`, ...) are given as values and
 * stringified here.
 */
export function chatBoxDsl(overrides: DslOverrides = {}) {
  const jsonKeys = ["messageFileType", "messages", "rooms", "typingUsers", "onlineUsers", "pendingInvites", "mentionCandidates"];
  const dsl: Record<string, unknown> = {
    currentUserId: ME.id,
    currentUserName: ME.name,
    rooms: [PUBLIC_ROOM, PRIVATE_ROOM, LLM_ROOM],
    currentRoomId: PUBLIC_ROOM.id,
    onEvent: allRecordedEvents(),
    ...overrides,
  };
  for (const key of jsonKeys) {
    if (key in dsl && typeof dsl[key] !== "string") dsl[key] = JSON.stringify(dsl[key]);
  }
  return dsl;
}

export async function renderChatBox(overrides: DslOverrides = {}) {
  return renderCompView(ChatBoxComp, chatBoxDsl(overrides) as any);
}

/** The exposed value of a string/boolean state control child of the chat box comp. */
export const exposed = (rendered: Awaited<ReturnType<typeof renderChatBox>>, child: string) =>
  (rendered.comp() as any).children[child].getView().value;

/** The action that a comp's exposed method runs on (`withMethodExposing`'s "execute" custom action), as `comp1.method()` dispatches it. */
export function executeMethodAction(methodName: string, params: unknown[] = []) {
  return customAction({ type: "execute", methodName, params }, false);
}

/** jsdom's Blob has no `arrayBuffer()`, which the message attachments read their base64 value with; FileReader stands in for it. */
export function stubBlobArrayBuffer() {
  const original = Object.getOwnPropertyDescriptor(Blob.prototype, "arrayBuffer");
  Object.defineProperty(Blob.prototype, "arrayBuffer", {
    configurable: true,
    writable: true,
    value(this: Blob) {
      return new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(this);
      });
    },
  });
  restoreProperty(Blob.prototype, "arrayBuffer", original);
}

/** The view of a plain state child (`files`, `value`): the stored value itself, not a `{ value, onChange }` pair. */
export const stateOf = (rendered: Awaited<ReturnType<typeof renderChatBox>>, child: string) => (rendered.comp() as any).children[child].getView();
