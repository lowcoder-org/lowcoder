import { uid } from "./types";
import { registerRestorer } from "test/teardown.test.helpers";

describe("[uid]", () => {
  it("builds a timestamp-prefixed id and gives a different id on every call", () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1234);
    registerRestorer(() => now.mockRestore());
    const first = uid();
    const second = uid();
    expect(first).toMatch(/^1234_[a-z0-9]+$/);
    expect(second).toMatch(/^1234_[a-z0-9]+$/);
    expect(first).not.toBe(second);
  });
});
