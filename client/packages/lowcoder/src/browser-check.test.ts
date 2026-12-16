import { trans } from "i18n";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { removeAfterTest } from "test/appShell/appShell.test.helpers";

// `browser-check.ts` registers its DOMContentLoaded listener when it is imported: each test loads it fresh.
const SUPPORTED_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const OLD_AGENT = "Mozilla/5.0 (Windows NT 6.1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/49.0.2623.112 Safari/537.36";
const NODE_ID = "not-supported-browser";

function openPage(userAgent: string, withNode: boolean) {
  restoreProperty(window.navigator, "userAgent", Object.getOwnPropertyDescriptor(window.navigator, "userAgent"));
  Object.defineProperty(window.navigator, "userAgent", { configurable: true, value: userAgent });
  let node: HTMLElement | null = null;
  if (withNode) {
    node = document.createElement("div");
    node.id = NODE_ID;
    node.style.display = "none";
    document.body.appendChild(node);
    removeAfterTest(node);
  }
  let added: EventListener | undefined;
  const add = jest.spyOn(document, "addEventListener");
  registerRestorer(() => {
    add.mockRestore();
    if (added) {
      document.removeEventListener("DOMContentLoaded", added);
    }
  });
  jest.isolateModules(() => {
    require("browser-check");
  });
  added = add.mock.calls.find(([type]) => type === "DOMContentLoaded")?.[1] as EventListener | undefined;
  return { node, fire: () => document.dispatchEvent(new Event("DOMContentLoaded")) };
}

describe("browser check", () => {
  test("shows the not supported message for an old browser", () => {
    const { node, fire } = openPage(OLD_AGENT, true);
    expect(node!.style.display).toBe("none");

    fire();

    expect(node!.style.display).toBe("block");
    expect(node!.innerText).toBe(trans("notSupportedBrowser"));
  });

  test("keeps the message hidden for a supported browser", () => {
    const { node, fire } = openPage(SUPPORTED_AGENT, true);

    fire();

    expect(node!.style.display).toBe("none");
    expect(node!.innerText ?? "").toBe("");
  });

  test("does nothing for an old browser when the page has no message element", () => {
    const { fire } = openPage(OLD_AGENT, false);

    expect(() => fire()).not.toThrow();
  });

  test("waits for the page: nothing is shown before DOMContentLoaded", () => {
    const { node } = openPage(OLD_AGENT, true);

    expect(node!.style.display).toBe("none");
  });
});
