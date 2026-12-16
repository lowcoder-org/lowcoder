import { renderHook } from "@testing-library/react";
import { useChatBox } from "./ChatBoxContext";
import { silenceConsole } from "test/chat/chat.test.helpers";

describe("[useChatBox]", () => {
  it("throws a descriptive error outside a ChatBoxProvider", () => {
    silenceConsole("error");
    expect(() => renderHook(() => useChatBox())).toThrow("useChatBox must be used within a ChatBoxProvider");
  });
});
