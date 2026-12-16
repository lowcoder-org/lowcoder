import { keyValueListToSearchStr, recordToSearchStr, openApp, isAggregationApp } from "util/appUtils";
import history from "util/history";
import { restoreProperty } from "test/teardown.test.helpers";

const APP_ID = "app-42";
const EDITOR_PATH = "/apps/current-app/edit";

function goTo(path: string) {
  window.history.pushState({}, "", path);
}

describe("keyValueListToSearchStr", () => {
  it("encodes pairs in order", () => {
    expect(keyValueListToSearchStr([{ key: "a", value: "1" }, { key: "b", value: "x y" }])).toBe("a=1&b=x+y");
  });

  it("skips entries with an empty key", () => {
    expect(keyValueListToSearchStr([{ key: "", value: "1" }, { key: "a", value: "2" }])).toBe("a=2");
  });

  it("a later entry with the same key replaces the earlier one", () => {
    expect(keyValueListToSearchStr([{ key: "a", value: "1" }, { key: "a", value: "2" }])).toBe("a=2");
  });

  it("escapes reserved characters", () => {
    expect(keyValueListToSearchStr([{ key: "q", value: "a&b=c#d" }])).toBe("q=a%26b%3Dc%23d");
  });

  it("is empty for no entries", () => {
    expect(keyValueListToSearchStr([])).toBe("");
  });
});

describe("recordToSearchStr", () => {
  it("encodes a record, keeping empty keys and values", () => {
    expect(recordToSearchStr({ a: "1", b: "" })).toBe("a=1&b=");
    expect(recordToSearchStr({ "": "x" })).toBe("=x");
  });

  it("escapes keys and values", () => {
    expect(recordToSearchStr({ "k y": "ä/ö" })).toBe("k+y=%C3%A4%2F%C3%B6");
  });

  it("is empty for an empty record", () => {
    expect(recordToSearchStr({})).toBe("");
  });
});

describe("isAggregationApp", () => {
  it.each([
    ["nav", true],
    ["mobileTabLayout", true],
    ["normal", false],
    ["module", false],
  ])("layout %s -> %s", (layout, expected) => {
    expect(isAggregationApp(layout as any)).toBe(expected);
  });
});

describe("openApp", () => {
  let push: jest.SpyInstance;
  let open: jest.SpyInstance;

  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined); // openApp logs its query
    push = jest.spyOn(history, "push").mockImplementation(() => undefined);
    restoreProperty(window, "open", Object.getOwnPropertyDescriptor(window, "open"));
    open = jest.fn();
    Object.defineProperty(window, "open", { configurable: true, writable: true, value: open });
    goTo(EDITOR_PATH);
  });

  afterEach(() => goTo("/"));

  it("opens the app in the same view mode as the current editor page", () => {
    openApp({ applicationId: APP_ID });
    expect(push).toHaveBeenCalledWith(`/apps/${APP_ID}/edit`);
  });

  it("keeps the view mode of the current page for a preview page", () => {
    goTo("/apps/current-app/preview");
    openApp({ applicationId: APP_ID });
    expect(push).toHaveBeenCalledWith(`/apps/${APP_ID}/preview`);
  });

  it("appends query and hash parameters, in that order", () => {
    openApp({ applicationId: APP_ID, queryParams: "a=1&b=2", hashParams: "h=3" });
    expect(push).toHaveBeenCalledWith(`/apps/${APP_ID}/edit?a=1&b=2#h=3`);
  });

  it("appends only the hash when there is no query, and only the query when there is no hash", () => {
    openApp({ applicationId: APP_ID, hashParams: "h" });
    expect(push).toHaveBeenLastCalledWith(`/apps/${APP_ID}/edit#h`);
    openApp({ applicationId: APP_ID, queryParams: "q=1" });
    expect(push).toHaveBeenLastCalledWith(`/apps/${APP_ID}/edit?q=1`);
  });

  it("ignores empty query and hash strings", () => {
    openApp({ applicationId: APP_ID, queryParams: "", hashParams: "" });
    expect(push).toHaveBeenCalledWith(`/apps/${APP_ID}/edit`);
  });

  it("opens a new browser tab with an absolute url when asked, without touching the history", () => {
    openApp({ applicationId: APP_ID, queryParams: "a=1", newTab: true });
    expect(open).toHaveBeenCalledWith(`${window.location.origin}/apps/${APP_ID}/edit?a=1`, "_blank");
    expect(push).not.toHaveBeenCalled();
  });

  it("does nothing outside an application page", () => {
    goTo("/setting/profile");
    openApp({ applicationId: APP_ID, newTab: true });
    expect(push).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it("does nothing without an application id", () => {
    openApp({ applicationId: "" });
    expect(push).not.toHaveBeenCalled();
  });
});
