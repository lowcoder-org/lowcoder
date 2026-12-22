import log from "loglevel";
import { getStoredUiLanguage, storeUiLanguage } from "util/uiLanguageStorage";

afterEach(() => {
  jest.restoreAllMocks(); // puts back the Storage.prototype and log spies
  localStorage.clear();
});

describe("errors that are not a refusal of the browser's storage", () => {
  it("getStoredUiLanguage passes them on instead of hiding them", () => {
    const failure = new TypeError("not a storage refusal");
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw failure;
    });
    expect(() => getStoredUiLanguage()).toThrow(failure);
  });

  it("storeUiLanguage passes them on instead of hiding them", () => {
    const failure = new TypeError("not a storage refusal");
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw failure;
    });
    expect(() => storeUiLanguage("de")).toThrow(failure);
  });
});

describe("a refused read", () => {
  it("answers undefined with a warning that names the key", () => {
    const warn = jest.spyOn(log, "warn").mockImplementation(() => undefined);
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(getStoredUiLanguage()).toBeUndefined();
    expect(warn).toHaveBeenCalledWith("reading lowcoder_uiLanguage failed", expect.any(DOMException));
  });
});
