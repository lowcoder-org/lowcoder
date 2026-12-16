import {
  DEFAULT_IMG_URL,
  PHONE_NUMBER_PATTERN,
  checkOtpValid,
  checkPhoneValid,
} from "lowcoder-design/src/util/stringUtils";

describe("[stringUtils] checkOtpValid", () => {
  it.each(["123456", "000000", "999999"])("accepts the six digit code %s", (code) => {
    expect(checkOtpValid(code)).toBe(true);
  });

  it.each([
    ["five digits", "12345"],
    ["seven digits", "1234567"],
    ["letters", "12345a"],
    ["a space inside", "123 56"],
    ["a trailing newline", "123456\n"],
    ["empty", ""],
  ])("refuses %s", (_name, code) => {
    expect(checkOtpValid(code)).toBe(false);
  });
});

describe("[stringUtils] checkPhoneValid", () => {
  it.each(["13812345678", "10000000000", "19999999999"])("accepts the phone number %s", (phone) => {
    expect(checkPhoneValid(phone)).toBe(true);
  });

  it.each([
    ["ten digits", "1381234567"],
    ["twelve digits", "138123456789"],
    ["a number that does not start with 1", "23812345678"],
    ["a country prefix", "+8613812345678"],
    ["letters", "1381234567a"],
    ["empty", ""],
  ])("refuses %s", (_name, phone) => {
    expect(checkPhoneValid(phone)).toBe(false);
  });

  it("exposes the pattern it checks with", () => {
    expect(PHONE_NUMBER_PATTERN.test("13812345678")).toBe(true);
    expect(PHONE_NUMBER_PATTERN.test("1381234567")).toBe(false);
  });
});

describe("[stringUtils] DEFAULT_IMG_URL", () => {
  it("is an inline svg image", () => {
    expect(DEFAULT_IMG_URL.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const svg = Buffer.from(DEFAULT_IMG_URL.split(",")[1], "base64").toString("utf8");
    expect(svg).toContain("<svg");
  });
});
