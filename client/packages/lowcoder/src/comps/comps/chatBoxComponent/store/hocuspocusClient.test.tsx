import { act, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { HocuspocusRoomProvider, useConnection, useMyPresence, useOthers, useStorage } from "./hocuspocusClient";
import { FakeHocuspocusProvider, WEB_SOCKET_STATUS, addRemoteUser, removeRemoteUser } from "test/chat/hocuspocusFake.test.helpers";
import { silenceConsole } from "test/chat/chat.test.helpers";

jest.mock("@hocuspocus/provider", () => require("test/chat/hocuspocusFake.test.helpers").hocuspocusProviderModule());

const instances = () => FakeHocuspocusProvider.instances;
const latest = () => instances()[instances().length - 1];

beforeEach(() => {
  FakeHocuspocusProvider.instances = [];
  FakeHocuspocusProvider.initialStatus = WEB_SOCKET_STATUS.Connecting;
});

function wrapperFor(room: string, extra: { initialPresence?: Record<string, unknown>; onAuthenticationFailed?: (e: unknown) => void } = {}) {
  return ({ children }: { children: ReactNode }) => (
    <HocuspocusRoomProvider room={room} {...extra}>
      {children}
    </HocuspocusRoomProvider>
  );
}

describe("[HocuspocusRoomProvider]", () => {
  it("connects one provider per room to the default websocket address without a token", () => {
    render(
      <HocuspocusRoomProvider room="room-a">
        <span>inside</span>
      </HocuspocusRoomProvider>
    );
    expect(screen.getByText("inside")).toBeTruthy();
    expect(instances()).toHaveLength(1);
    expect(latest().options.name).toBe("room-a");
    expect(latest().options.url).toBe("ws://localhost:3006");
    expect(latest().options.token).toBeUndefined();
    expect(latest().options.document).toBeDefined();
  });

  it("reads the websocket address and the secret from the build variables", () => {
    const original = { url: (global as any).REACT_APP_HOCUSPOCUS_URL, secret: (global as any).REACT_APP_HOCUSPOCUS_SECRET };
    (global as any).REACT_APP_HOCUSPOCUS_URL = "wss://collab.example.com";
    (global as any).REACT_APP_HOCUSPOCUS_SECRET = "s3cret";
    try {
      jest.isolateModules(() => {
        // a fresh module registry reads the constants again, so React and its renderer come from it too (RTL cannot be loaded here)
        // (the mock factory of the provider is bound to this file's registry: the instance is the one of `instances()`)
        const React = require("react");
        const { createRoot } = require("react-dom/client");
        const Isolated = require("./hocuspocusClient");
        const root = createRoot(document.createElement("div"));
        require("react-dom/test-utils").act(() => root.render(React.createElement(Isolated.HocuspocusRoomProvider, { room: "room-b" }, React.createElement("span"))));
        require("react-dom/test-utils").act(() => root.unmount());
      });
      const created = latest();
      expect(created.options.url).toBe("wss://collab.example.com");
      expect(created.options.token).toBe("s3cret");
    } finally {
      (global as any).REACT_APP_HOCUSPOCUS_URL = original.url;
      (global as any).REACT_APP_HOCUSPOCUS_SECRET = original.secret;
    }
  });

  it("creates a new provider and destroys the old one when the room changes, and destroys it on unmount", () => {
    const view = render(
      <HocuspocusRoomProvider room="room-1">
        <span />
      </HocuspocusRoomProvider>
    );
    const first = latest();
    view.rerender(
      <HocuspocusRoomProvider room="room-2">
        <span />
      </HocuspocusRoomProvider>
    );
    const second = latest();
    expect(second).not.toBe(first);
    expect(second.options.name).toBe("room-2");
    expect(first.destroyed).toBe(true);

    view.unmount();
    expect(second.destroyed).toBe(true);
  });

  it("keeps the provider when only other props change", () => {
    const view = render(
      <HocuspocusRoomProvider room="room-1">
        <span />
      </HocuspocusRoomProvider>
    );
    view.rerender(
      <HocuspocusRoomProvider room="room-1">
        <span>again</span>
      </HocuspocusRoomProvider>
    );
    expect(instances()).toHaveLength(1);
    expect(latest().destroyed).toBe(false);
  });

  it("publishes the initial presence as the 'user' awareness field, again when its content changes but not for an equal object", () => {
    const view = render(
      <HocuspocusRoomProvider room="r" initialPresence={{ userId: "u1" }}>
        <span />
      </HocuspocusRoomProvider>
    );
    expect(latest().awarenessFields).toEqual([["user", { userId: "u1" }]]);

    view.rerender(
      <HocuspocusRoomProvider room="r" initialPresence={{ userId: "u1" }}>
        <span />
      </HocuspocusRoomProvider>
    );
    expect(latest().awarenessFields).toHaveLength(1);

    view.rerender(
      <HocuspocusRoomProvider room="r" initialPresence={{ userId: "u2" }}>
        <span />
      </HocuspocusRoomProvider>
    );
    expect(latest().awarenessFields).toEqual([
      ["user", { userId: "u1" }],
      ["user", { userId: "u2" }],
    ]);
  });

  it("publishes no presence without an initial presence", () => {
    render(
      <HocuspocusRoomProvider room="r">
        <span />
      </HocuspocusRoomProvider>
    );
    expect(latest().awarenessFields).toEqual([]);
  });

  it("logs an authentication failure and forwards it to the callback", () => {
    const errorLog = silenceConsole("error");
    const onAuthenticationFailed = jest.fn();
    render(
      <HocuspocusRoomProvider room="r" onAuthenticationFailed={onAuthenticationFailed}>
        <span />
      </HocuspocusRoomProvider>
    );
    latest().options.onAuthenticationFailed!({ reason: "denied" });
    expect(errorLog).toHaveBeenCalledWith("[Hocuspocus] Auth failed:", { reason: "denied" });
    expect(onAuthenticationFailed).toHaveBeenCalledWith({ reason: "denied" });
  });

  it("an authentication failure without a callback is only logged", () => {
    const errorLog = silenceConsole("error");
    render(
      <HocuspocusRoomProvider room="r">
        <span />
      </HocuspocusRoomProvider>
    );
    expect(() => latest().options.onAuthenticationFailed!("nope")).not.toThrow();
    expect(errorLog).toHaveBeenCalledTimes(1);
  });
});

describe("[hocuspocus hooks] outside a provider", () => {
  it.each([
    ["useConnection", () => useConnection()],
    ["useMyPresence", () => useMyPresence()],
    ["useOthers", () => useOthers()],
    ["useStorage", () => useStorage("m")],
  ])("%s throws", (_name, hook) => {
    silenceConsole("error");
    expect(() => renderHook(hook as () => unknown)).toThrow("Hocuspocus hooks must be used inside <HocuspocusRoomProvider>");
  });
});

describe("[useConnection]", () => {
  it("starts as connecting, follows the websocket status events and stops listening on unmount", () => {
    const { result, unmount } = renderHook(() => useConnection(), { wrapper: wrapperFor("r") });
    expect(result.current.state).toBe("connecting");

    act(() => latest().emitStatus(WEB_SOCKET_STATUS.Connected));
    expect(result.current.state).toBe("open");

    act(() => latest().emitStatus(WEB_SOCKET_STATUS.Disconnected));
    expect(result.current.state).toBe("closed");

    const provider = latest();
    expect(provider.listenerCount("status")).toBe(1);
    unmount();
    expect(provider.listenerCount("status")).toBe(0);
  });

  it("takes the current status of a provider that is already connected", () => {
    // the provider's socket is already connected when the hook mounts: the state is read at once, without waiting for an event
    FakeHocuspocusProvider.initialStatus = WEB_SOCKET_STATUS.Connected;
    const { result } = renderHook(() => useConnection(), { wrapper: wrapperFor("r1") });
    expect(result.current.state).toBe("open");

    FakeHocuspocusProvider.initialStatus = WEB_SOCKET_STATUS.Disconnected;
    const closed = renderHook(() => useConnection(), { wrapper: wrapperFor("r2") });
    expect(closed.result.current.state).toBe("closed");
  });
});

describe("[useMyPresence]", () => {
  it("starts empty, publishes updates to awareness and reflects them", () => {
    const { result } = renderHook(() => useMyPresence(), { wrapper: wrapperFor("r") });
    expect(result.current[0]).toEqual({});

    act(() => result.current[1]({ userId: "u1", typing: true }));

    expect(result.current[0]).toEqual({ userId: "u1", typing: true });
    expect(latest().awarenessFields).toEqual([["user", { userId: "u1", typing: true }]]);
  });

  it("follows awareness changes made elsewhere and stops listening on unmount", () => {
    const { result, unmount } = renderHook(() => useMyPresence(), { wrapper: wrapperFor("r") });
    const provider = latest();
    act(() => provider.awareness.setLocalStateField("user", { userId: "from-elsewhere" }));
    expect(result.current[0]).toEqual({ userId: "from-elsewhere" });

    unmount();
    expect((provider.awareness as any)._observers.get("change")?.size ?? 0).toBe(0);
  });

  it("starts with the presence that the initial presence already published", () => {
    const { result } = renderHook(() => useMyPresence(), { wrapper: wrapperFor("r", { initialPresence: { userId: "me" } }) });
    expect(result.current[0]).toEqual({ userId: "me" });
  });
});

describe("[useOthers]", () => {
  it("lists remote participants with a user presence, not itself and not clients without one", () => {
    const { result } = renderHook(() => useOthers(), { wrapper: wrapperFor("r", { initialPresence: { userId: "me" } }) });
    expect(result.current).toEqual([]);

    act(() => addRemoteUser(latest(), 101, { userId: "u1", userName: "Ada" }));
    act(() => addRemoteUser(latest(), 102, null));

    expect(result.current).toEqual([{ clientId: 101, presence: { userId: "u1", userName: "Ada" } }]);
  });

  it("drops a participant that leaves and stops listening on unmount", () => {
    const { result, unmount } = renderHook(() => useOthers(), { wrapper: wrapperFor("r") });
    act(() => addRemoteUser(latest(), 7, { userId: "u7" }));
    expect(result.current).toHaveLength(1);
    act(() => removeRemoteUser(latest(), 7));
    expect(result.current).toEqual([]);

    const provider = latest();
    unmount();
    expect((provider.awareness as any)._observers.get("change")?.size ?? 0).toBe(0);
  });
});

describe("[useStorage]", () => {
  it("returns a snapshot of the named shared map that follows every change, plus the map itself", () => {
    const { result } = renderHook(() => useStorage("rooms"), { wrapper: wrapperFor("r") });
    expect(result.current[0]).toEqual({});
    const map = result.current[1]!;

    act(() => map.set("a", { id: "a" }));
    expect(result.current[0]).toEqual({ a: { id: "a" } });

    act(() => map.set("b", 2));
    act(() => map.delete("a"));
    expect(result.current[0]).toEqual({ b: 2 });
  });

  it("keeps maps with different names apart and re-reads when the name changes", () => {
    let name = "first";
    const { result, rerender } = renderHook(() => useStorage(name), { wrapper: wrapperFor("r") });
    act(() => result.current[1]!.set("k", "in-first"));
    expect(result.current[0]).toEqual({ k: "in-first" });

    name = "second";
    rerender();
    expect(result.current[0]).toEqual({ k: "in-first" }); // snapshot state is kept until the next change of the new map
    act(() => result.current[1]!.set("x", 1));
    expect(result.current[0]).toEqual({ x: 1 });
  });
});
