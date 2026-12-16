import { restoreProperty } from "test/teardown.test.helpers";
import { fetchJSLibrary, parseJSLibraryURL } from "util/jsLibraryUtils";

describe("parseJSLibraryURL", () => {
  it.each([
    ["https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js", "lodash", "4.17.21"],
    ["https://cdn.jsdelivr.net/gh/user@1.0.0/file.js", "user", "1.0.0"],
    ["https://unpkg.com/react@18.2.0/umd/react.js", "react", "18.2.0"],
    ["https://UNPKG.com/react@18/x.js", "react", "18"],
  ])("%s -> %s %s", (url, name, version) => {
    expect(parseJSLibraryURL(url)).toEqual({ name, version });
  });

  it("is 'latest' when the package has no version", () => {
    expect(parseJSLibraryURL("https://cdn.jsdelivr.net/npm/lodash/lodash.min.js")).toEqual({ name: "lodash", version: "latest" });
    expect(parseJSLibraryURL("https://unpkg.com/dayjs")).toEqual({ name: "dayjs", version: "latest" });
  });

  it("falls back to the whole url, with an unknown version, when no package can be read", () => {
    expect(parseJSLibraryURL("https://example.com/lib.js")).toEqual({ name: "https://example.com/lib.js", version: "unknown" });
    expect(parseJSLibraryURL("")).toEqual({ name: "", version: "unknown" });
  });

  // COV-DEF-059: a scoped npm package (`npm/@scope/pkg@1.0.0`) is not recognised: the name pattern excludes "@" and "/", so the
  // whole url becomes the name and the version "unknown" (plans/coverage-defects.md)
  it.failing("COV-DEF-059 reads the name and version of a scoped npm package", () => {
    expect(parseJSLibraryURL("https://cdn.jsdelivr.net/npm/@scope/pkg@1.0.0/x.js")).toEqual({ name: "@scope/pkg", version: "1.0.0" });
  });
});

describe("fetchJSLibrary", () => {
  it("returns the response body text of the url", async () => {
    const fetchMock = jest.fn().mockResolvedValue({ text: () => Promise.resolve("console.log(1)") });
    restoreProperty(globalThis, "fetch", Object.getOwnPropertyDescriptor(globalThis, "fetch"));
    Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: fetchMock });
    await expect(fetchJSLibrary("https://cdn.example/lib.js")).resolves.toBe("console.log(1)");
    expect(fetchMock).toHaveBeenCalledWith("https://cdn.example/lib.js");
  });

  it("rejects when the request fails", async () => {
    const failure = new Error("network");
    restoreProperty(globalThis, "fetch", Object.getOwnPropertyDescriptor(globalThis, "fetch"));
    Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: jest.fn().mockRejectedValue(failure) });
    await expect(fetchJSLibrary("https://cdn.example/lib.js")).rejects.toBe(failure);
  });
});
