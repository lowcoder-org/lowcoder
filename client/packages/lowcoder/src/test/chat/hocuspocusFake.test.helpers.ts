import { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";

// An in-memory stand-in for `@hocuspocus/provider` (P14): the websocket boundary of the chat box. It keeps the surface that
// `chatBoxComponent/store/hocuspocusClient.tsx` uses: construction options, `on/off("status")`, the websocket status,
// awareness (the real y-protocols class on the real Y.Doc) and `destroy()`. Use it through
// `jest.mock("@hocuspocus/provider", () => require("test/chat/hocuspocusFake.test.helpers").hocuspocusProviderModule())`.

export type FakeProviderOptions = {
  url: string;
  name: string;
  document: Y.Doc;
  token?: string;
  onAuthenticationFailed?: (data: unknown) => void;
};

export const WEB_SOCKET_STATUS = { Connecting: "connecting", Connected: "connected", Disconnected: "disconnected" } as const;

export class FakeHocuspocusProvider {
  static instances: FakeHocuspocusProvider[] = [];
  /** The websocket status a provider starts in; tests set it before mounting to model an already connected socket. */
  static initialStatus: string = WEB_SOCKET_STATUS.Connecting;
  readonly awareness: Awareness;
  readonly configuration: { websocketProvider: { status: string } };
  destroyed = false;
  readonly awarenessFields: Array<[string, unknown]> = [];
  private listeners = new Map<string, Set<(payload: any) => void>>();

  constructor(readonly options: FakeProviderOptions) {
    this.awareness = new Awareness(options.document);
    this.configuration = { websocketProvider: { status: FakeHocuspocusProvider.initialStatus } };
    FakeHocuspocusProvider.instances.push(this);
  }

  on(event: string, listener: (payload: any) => void) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
  }

  off(event: string, listener: (payload: any) => void) {
    this.listeners.get(event)?.delete(listener);
  }

  listenerCount(event: string) {
    return this.listeners.get(event)?.size ?? 0;
  }

  setAwarenessField(key: string, value: unknown) {
    this.awarenessFields.push([key, value]);
    this.awareness.setLocalStateField(key, value);
  }

  /** Test control: the websocket changes its status and tells the listeners, as the real provider does. */
  emitStatus(status: string) {
    this.configuration.websocketProvider.status = status;
    this.listeners.get("status")?.forEach((listener) => listener({ status }));
  }

  destroy() {
    this.destroyed = true;
    this.awareness.destroy();
  }
}

export function hocuspocusProviderModule() {
  return { HocuspocusProvider: FakeHocuspocusProvider, WebSocketStatus: { ...WEB_SOCKET_STATUS } };
}

/** A remote participant: another awareness client on the same document state, announced through the fake provider's awareness. */
export function addRemoteUser(provider: FakeHocuspocusProvider, clientId: number, presence: Record<string, unknown> | null) {
  const states = provider.awareness.getStates();
  states.set(clientId, presence === null ? {} : { user: presence });
  provider.awareness.emit("change", [{ added: [clientId], updated: [], removed: [] }, "remote"]);
}

export function removeRemoteUser(provider: FakeHocuspocusProvider, clientId: number) {
  provider.awareness.getStates().delete(clientId);
  provider.awareness.emit("change", [{ added: [], updated: [], removed: [clientId] }, "remote"]);
}
