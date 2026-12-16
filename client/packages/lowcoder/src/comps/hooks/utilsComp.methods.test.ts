// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { waitFor } from "@testing-library/react";
import copy from "copy-to-clipboard";
import { saveAs } from "file-saver";
import { UtilsComp } from "./utilsComp";
import StoreRegistry from "@lowcoder-ee/redux/store/storeRegistry";
import history from "util/history";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { clearGlobalSettings, setGlobalSettings } from "comps/utils/globalSettings";
import { registerRestorer } from "test/teardown.test.helpers";
import { methodNamesOf, runMethod } from "test/hooks/hooks.test.helpers";

jest.mock("copy-to-clipboard", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("file-saver", () => ({ saveAs: jest.fn() }));

const EDITOR_PATH = "/apps/current-app/edit";
const TARGET_APP_ID = "app-42";
const TARGET_VIEW_PATH = `/apps/${TARGET_APP_ID}/edit`;
const CSV_ROWS = [{ a: 1, b: "x" }];

const utils = () => new UtilsComp({}) as any;
const call = (name: string, ...params: unknown[]) => runMethod(utils(), name, ...params);

/** Goes to a page URL in jsdom and puts the original one back after the test. */
function goTo(path: string) {
  const original = window.location.pathname + window.location.search + window.location.hash;
  registerRestorer(() => window.history.replaceState({}, "", original));
  window.history.replaceState({}, "", path);
}

/** The text of a blob (jsdom's Blob has no `text()`). */
const textOf = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });

let windowOpen: jest.SpyInstance;

beforeEach(() => {
  windowOpen = jest.spyOn(window, "open").mockImplementation(() => null);
  registerRestorer(() => windowOpen.mockRestore());
  registerRestorer(clearGlobalSettings);
});

describe("utils hook: the list of methods", () => {
  test("exposes the seven methods in order", () => {
    expect(methodNamesOf(utils())).toEqual([
      "isEditMode",
      "openUrl",
      "openApp",
      "copyToClipboard",
      "downloadFile",
      "logoutUser",
      "resetPassword",
    ]);
  });

  // COV-DEF-626: downloadFile declares two parameters but reads three (plans/coverage-defects.md)
  describe("downloadFile declaration", () => {
    const declared = () => (utils().getMethodConfig() as any[]).find((method) => method.name === "downloadFile");

    it("reads the data, the file name and the options in that order", () => {
      call("downloadFile", "https://files.example/y", "y.pdf", { dataType: "url" });

      expect(saveAs).toHaveBeenCalledWith("https://files.example/y", "y.pdf", { autoBom: true });
    });

    it("declares its parameters as a list", () => {
      expect(declared()).toBeDefined();
      expect(Array.isArray(declared().params)).toBe(true);
    });

    it.failing("COV-DEF-626 declares one parameter for each of data, file name and options", () => {
      expect(declared().params).toHaveLength(3);
      expect(declared().params[2].type).toBe("JSON");
    });
  });
});

describe("utils hook: isEditMode", () => {
  test("is true unless the app is in view mode", () => {
    expect(call("isEditMode")).toBe(true);

    setGlobalSettings({ isViewMode: true });
    expect(call("isEditMode")).toBe(false);

    setGlobalSettings({ isViewMode: false });
    expect(call("isEditMode")).toBe(true);
  });
});

describe("utils hook: openUrl", () => {
  test("opens the URL in a new tab by default", () => {
    call("openUrl", "https://example.com/a");

    expect(windowOpen).toHaveBeenCalledWith("https://example.com/a", "_blank");
  });

  test("opens it in the same tab when newTab is false", () => {
    call("openUrl", "https://example.com/a", { newTab: false });

    expect(windowOpen).toHaveBeenCalledWith("https://example.com/a", "_self");
  });

  test("opens it in a new tab when the options do not say", () => {
    call("openUrl", "https://example.com/a", {});

    expect(windowOpen).toHaveBeenCalledWith("https://example.com/a", "_blank");
  });

  test.each([["an empty string", [""]], ["a number", [5]], ["no parameter", []], ["null", [null]]])(
    "ignores %s",
    (_label, params) => {
      call("openUrl", ...params);

      expect(windowOpen).not.toHaveBeenCalled();
    }
  );
});

describe("utils hook: openApp", () => {
  test("opens the application in a new tab with the query and hash parameters", () => {
    goTo(EDITOR_PATH);

    call("openApp", TARGET_APP_ID, { queryParams: { a: "1", b: "x y" }, hashParams: { h: "2" } });

    expect(windowOpen).toHaveBeenCalledTimes(1);
    const [url, target] = windowOpen.mock.calls[0];
    expect(new URL(url).pathname + new URL(url).search + new URL(url).hash).toBe(`${TARGET_VIEW_PATH}?a=1&b=x+y#h=2`);
    expect(target).toBe("_blank");
  });

  test("navigates inside the page when newTab is false", () => {
    goTo(EDITOR_PATH);
    const push = jest.spyOn(history, "push").mockImplementation(() => {});
    registerRestorer(() => push.mockRestore());

    call("openApp", TARGET_APP_ID, { newTab: false });

    expect(push).toHaveBeenCalledWith(TARGET_VIEW_PATH);
    expect(windowOpen).not.toHaveBeenCalled();
  });

  test("opens the plain view URL without parameters", () => {
    goTo(EDITOR_PATH);

    call("openApp", TARGET_APP_ID);

    expect(new URL(windowOpen.mock.calls[0][0]).pathname).toBe(TARGET_VIEW_PATH);
    expect(new URL(windowOpen.mock.calls[0][0]).search).toBe("");
    expect(new URL(windowOpen.mock.calls[0][0]).hash).toBe("");
  });

  test("does nothing outside an application page", () => {
    goTo("/settings/theme");

    call("openApp", TARGET_APP_ID);

    expect(windowOpen).not.toHaveBeenCalled();
  });
});

describe("utils hook: copyToClipboard", () => {
  test("copies the text as plain text", () => {
    call("copyToClipboard", "hello");

    expect(copy).toHaveBeenCalledWith("hello", { format: "text/plain" });
  });

  test.each([["an empty string", [""]], ["a number", [5]], ["no parameter", []]])("ignores %s", (_label, params) => {
    call("copyToClipboard", ...params);

    expect(copy).not.toHaveBeenCalled();
  });
});

describe("utils hook: downloadFile", () => {
  const saveAsMock = () => saveAs as unknown as jest.Mock;

  test("saves a text as a file of the type of its extension", async () => {
    await call("downloadFile", "some text", "notes.txt");

    expect(saveAsMock()).toHaveBeenCalledTimes(1);
    const [blob, name, options] = saveAsMock().mock.calls[0];
    expect(name).toBe("notes.txt");
    expect(options).toEqual({ autoBom: true });
    expect(blob.type).toContain("text/plain");
    expect(await textOf(blob)).toBe("some text");
  });

  test("saves a URL as it is when the data type is url", async () => {
    await call("downloadFile", "https://files.example/r.pdf", "r.pdf", { dataType: "url" });

    expect(saveAsMock()).toHaveBeenCalledWith("https://files.example/r.pdf", "r.pdf", { autoBom: true });
  });

  test("saves base64 data as a file of the given type", async () => {
    await call("downloadFile", Buffer.from("abc").toString("base64"), "x.txt", { dataType: "base64", fileType: "txt" });

    const [blob, name] = saveAsMock().mock.calls[0];
    expect(name).toBe("x.txt");
    expect(await textOf(blob)).toBe("abc");
  });

  test("saves base64 data with the type of the file type option, not the one of the file name", async () => {
    const bytes = JSON.stringify({ ok: true });

    await call("downloadFile", Buffer.from(bytes).toString("base64"), "payload.bin", { dataType: "base64", fileType: "json" });

    const [blob, name] = saveAsMock().mock.calls[0];
    expect(name).toBe("payload.bin");
    expect(blob.type).toContain("application/json");
    expect(await textOf(blob)).toBe(bytes);
  });

  test("turns rows into a csv file", async () => {
    // the spreadsheet library is loaded lazily, so the file is saved a little later than the call
    await call("downloadFile", CSV_ROWS, "rows.csv", { fileType: "csv" });
    await waitFor(() => expect(saveAsMock()).toHaveBeenCalledTimes(1));

    const [blob, name] = saveAsMock().mock.calls[0];
    expect(name).toBe("rows.csv");
    expect(blob.type).toContain("text/csv");
    expect((await textOf(blob)).trim().split(/\r?\n/)).toEqual(["a,b", "1,x"]);
  });

  test.each([
    ["no data", [undefined, "a.txt"]],
    ["empty data", ["", "a.txt"]],
    ["no file name", ["data"]],
    ["an empty file name", ["data", ""]],
  ])("saves nothing for %s", async (_label, params) => {
    await call("downloadFile", ...params);

    expect(saveAsMock()).not.toHaveBeenCalled();
  });
});

describe("utils hook: logoutUser", () => {
  test("dispatches the logout action to the registered store", () => {
    const dispatch = jest.fn();
    const previous = StoreRegistry.getStore();
    StoreRegistry.registerStore({ dispatch } as any);
    registerRestorer(() => StoreRegistry.registerStore(previous));

    call("logoutUser");

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: ReduxActionTypes.LOGOUT_USER_INIT, payload: {} });
  });
});
