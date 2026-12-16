import dayjs from "dayjs";
import log from "loglevel";
import { restoreProperty } from "test/teardown.test.helpers";
import { checkIsMobile, initApp, isBase64String, loadScript, runScriptInHost, TransparentImg } from "util/commonUtils";

type CommonUtils = typeof import("util/commonUtils");

function loadWithPlatform(platform: string | undefined): CommonUtils {
  restoreProperty(navigator, "platform", Object.getOwnPropertyDescriptor(navigator, "platform"));
  Object.defineProperty(navigator, "platform", { configurable: true, writable: true, value: platform });
  let loaded: CommonUtils | undefined;
  jest.isolateModules(() => {
    loaded = require("util/commonUtils");
  });
  return loaded as CommonUtils;
}

describe("isMac", () => {
  it.each([
    ["MacIntel", true],
    ["MacPPC", true],
    ["Win32", false],
    ["Linux x86_64", false],
    ["iPhone", false],
    ["", false],
    [undefined, false],
  ])("platform %p -> %p", (platform, expected) => {
    expect(loadWithPlatform(platform).isMac).toBe(expected);
  });
});

describe("isBase64String", () => {
  it.each([
    ["", true],
    ["QUJD", true],
    ["QUJDRA==", true],
    ["QUJDRGU=", true],
    ["a+b/c+b/", true],
  ])("accepts %p", (value, expected) => {
    expect(isBase64String(value)).toBe(expected);
  });

  it.each([
    ["QUJ"], // length not a multiple of four
    ["QUJDR"],
    ["QUJD=A=="], // padding in the middle
    ["QUJ!"],
    ["QU JD"],
    ["QUJDRA=="  + "\n"],
    ["=QUJ"],
  ])("rejects %p", (value) => {
    expect(isBase64String(value)).toBe(false);
  });

  it.each([[null], [undefined], [12], [{}], [["QUJD"]], [true]])("rejects the non-string %p", (value) => {
    expect(isBase64String(value)).toBe(false);
  });
});

describe("checkIsMobile", () => {
  it("is true up to 500 wide, false above", () => {
    expect(checkIsMobile(500)).toBe(true);
    expect(checkIsMobile(499)).toBe(true);
    expect(checkIsMobile(0)).toBe(true);
    expect(checkIsMobile(501)).toBe(false);
  });

  it("is false when the width is unknown", () => {
    expect(checkIsMobile()).toBe(false);
    expect(checkIsMobile(undefined)).toBe(false);
    expect(checkIsMobile(null as unknown as number)).toBe(false);
  });
});

describe("TransparentImg", () => {
  it("is a 0x0 image holding a one-pixel transparent gif", () => {
    expect(TransparentImg).toBeInstanceOf(HTMLImageElement);
    expect(TransparentImg.width).toBe(0);
    expect(TransparentImg.height).toBe(0);
    expect(TransparentImg.src.startsWith("data:image/gif;base64,")).toBe(true);
  });
});

describe("initApp", () => {
  afterEach(() => {
    dayjs.locale("en");
    log.setLevel("warn");
  });

  it("sets the dayjs locale from the interface language (English gets en-gb)", () => {
    dayjs.locale("en");
    initApp();
    expect(dayjs.locale()).toBe("en-gb");
  });

  it("sets the log level to the build's level, or error when none is configured", () => {
    const original = (global as any).REACT_APP_LOG_LEVEL;
    try {
      (global as any).REACT_APP_LOG_LEVEL = "";
      initApp();
      expect(log.getLevel()).toBe(log.levels.ERROR);
      (global as any).REACT_APP_LOG_LEVEL = "debug";
      initApp();
      expect(log.getLevel()).toBe(log.levels.DEBUG);
      (global as any).REACT_APP_LOG_LEVEL = "silent";
      initApp();
      expect(log.getLevel()).toBe(log.levels.SILENT);
    } finally {
      (global as any).REACT_APP_LOG_LEVEL = original;
    }
  });
});

// removes only the script elements a test added, leaving any that were in the body before it started
function trackScriptsAddedByTest() {
  let before: Set<Element>;
  beforeEach(() => {
    before = new Set(Array.from(document.body.querySelectorAll("script")));
  });
  afterEach(() => {
    document.body.querySelectorAll("script").forEach((script) => {
      if (!before.has(script)) {
        script.remove();
      }
    });
  });
  return () => Array.from(document.body.querySelectorAll("script")).filter((script) => !before.has(script));
}

describe("runScriptInHost", () => {
  const addedScripts = trackScriptsAddedByTest();
  beforeEach(() => {
    // the page code assigns window.__hostRan: the property goes back to what it was, whether or not it existed
    restoreProperty(window, "__hostRan", Object.getOwnPropertyDescriptor(window, "__hostRan"));
    delete (window as any).__hostRan;
  });

  it("appends a javascript element holding the code to the body, and the code runs in the page", () => {
    runScriptInHost("window.__hostRan = (window.__hostRan || 0) + 1;");
    expect(addedScripts()).toHaveLength(1);
    const script = addedScripts()[0] as HTMLScriptElement;
    expect(script.type).toBe("text/javascript");
    expect(script.textContent).toBe("window.__hostRan = (window.__hostRan || 0) + 1;");
    expect((window as any).__hostRan).toBe(1);
  });

  it("adds one element per call and keeps the earlier ones", () => {
    runScriptInHost("window.__hostRan = 'a';");
    runScriptInHost("window.__hostRan += 'b';");
    expect(addedScripts()).toHaveLength(2);
    expect((window as any).__hostRan).toBe("ab");
  });
});

describe("loadScript", () => {
  const addedScripts = trackScriptsAddedByTest();
  const added = () => addedScripts()[0] as HTMLScriptElement;

  it("adds a script element for the url and waits for it", async () => {
    let settled = false;
    const pending = loadScript("https://cdn.example/lib.js").then(() => (settled = true));
    expect(added().src).toBe("https://cdn.example/lib.js");
    expect(added().type).toBe("text/javascript");
    await Promise.resolve();
    expect(settled).toBe(false);
    added().dispatchEvent(new Event("load"));
    await pending;
    expect(settled).toBe(true);
  });

  it("resolves with the load event", async () => {
    const pending = loadScript("https://cdn.example/lib.js");
    const event = new Event("load");
    added().dispatchEvent(event);
    await expect(pending).resolves.toBe(event);
  });

  it("rejects with the error event when the script cannot be loaded", async () => {
    const pending = loadScript("https://cdn.example/missing.js");
    const event = new Event("error");
    added().dispatchEvent(event);
    await expect(pending).rejects.toBe(event);
  });
});
