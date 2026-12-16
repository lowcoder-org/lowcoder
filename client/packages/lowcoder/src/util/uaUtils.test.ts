import { uaParser } from "util/uaUtils";

describe("uaParser", () => {
  it("parses a user agent string into browser and operating system", () => {
    const original = uaParser.getUA();
    try {
      uaParser.setUA("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.5 Safari/605.1.15");
      expect(uaParser.getBrowser().name).toBe("Safari");
      expect(uaParser.getOS().name).toBe("Mac OS");
    } finally {
      uaParser.setUA(original);
    }
  });
});
