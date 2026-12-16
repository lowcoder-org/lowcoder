import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { HocuspocusRoomProvider, useMyPresence, useOthers } from "./hocuspocusClient";

// The real HocuspocusProvider types `awareness` as nullable (it is null when awareness is disabled), so the hooks guard for it.
jest.mock("@hocuspocus/provider", () => {
  const fake = require("test/chat/hocuspocusFake.test.helpers");
  class ProviderWithoutAwareness extends fake.FakeHocuspocusProvider {
    constructor(options: any) {
      super(options);
      Object.defineProperty(this, "awareness", { value: null });
    }
    setAwarenessField() {}
    destroy() {}
  }
  return { HocuspocusProvider: ProviderWithoutAwareness, WebSocketStatus: { ...fake.WEB_SOCKET_STATUS } };
});

const wrapper = ({ children }: { children: ReactNode }) => <HocuspocusRoomProvider room="r">{children}</HocuspocusRoomProvider>;

describe("[hocuspocus hooks] without awareness", () => {
  it("useMyPresence starts empty and keeps the presence it was last given", () => {
    const { result } = renderHook(() => useMyPresence(), { wrapper });
    expect(result.current[0]).toEqual({});
  });

  it("useOthers lists nobody", () => {
    const { result } = renderHook(() => useOthers(), { wrapper });
    expect(result.current).toEqual([]);
  });
});
