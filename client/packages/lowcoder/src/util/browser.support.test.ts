import { restoreProperty } from "test/teardown.test.helpers";
import { isCurrentBrowserSupported } from "util/browser";

describe("isCurrentBrowserSupported", () => {
  const withUserAgent = (userAgent: string) => {
    restoreProperty(navigator, "userAgent", Object.getOwnPropertyDescriptor(navigator, "userAgent"));
    Object.defineProperty(navigator, "userAgent", { configurable: true, writable: true, value: userAgent });
  };
  const CHROME_OK = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
  const CHROME_OLD = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.0.0 Safari/537.36";
  const IE11 = "Mozilla/5.0 (Windows NT 10.0; WOW64; Trident/7.0; rv:11.0) like Gecko";

  it("accepts the user agent of the current browser when it is supported", () => {
    withUserAgent(CHROME_OK);
    expect(isCurrentBrowserSupported()).toBe(true);
  });

  it("rejects an old Chrome and Internet Explorer", () => {
    withUserAgent(CHROME_OLD);
    expect(isCurrentBrowserSupported()).toBe(false);
    withUserAgent(IE11);
    expect(isCurrentBrowserSupported()).toBe(false);
  });

  it("rejects an empty user agent", () => {
    withUserAgent("");
    expect(isCurrentBrowserSupported()).toBe(false);
  });
});
