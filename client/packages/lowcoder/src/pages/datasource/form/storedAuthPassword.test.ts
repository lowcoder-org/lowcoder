import { hasStoredAuthPassword, withoutBlankPasswords } from "./storedAuthPassword";

const BASIC_AUTH = "BASIC_AUTH";
const DIGEST_AUTH = "DIGEST_AUTH";
const NO_AUTH = "NO_AUTH";
const OAUTH2_INHERIT = "OAUTH2_INHERIT_FROM_LOGIN";
const BLANK = "";
const TYPED = "typed-secret";

describe("hasStoredAuthPassword", () => {
  test.each([
    [BASIC_AUTH, true],
    [DIGEST_AUTH, true],
    [NO_AUTH, false],
    [OAUTH2_INHERIT, false],
    ["", false],
    ["basic_auth", false],
  ])("authConfig type %s gives %s", (type, expected) => {
    const result = hasStoredAuthPassword({ authConfig: { type } });
    console.log("[hasStoredAuthPassword]", JSON.stringify(type), "->", result);
    expect(result).toBe(expected);
  });

  test.each([
    ["undefined", undefined],
    ["null", null],
    ["an empty config", {}],
    ["an auth config without a type", { authConfig: {} }],
  ])("%s has no stored password", (_name, config) => {
    expect(hasStoredAuthPassword(config as never)).toBe(false);
  });
});

describe("withoutBlankPasswords", () => {
  test("drops blank `password` and `*Password` entries, also inside authConfig", () => {
    const config = {
      url: "https://example.com",
      password: BLANK,
      privateKeyPassword: BLANK,
      authConfig: { type: BASIC_AUTH, username: "u", password: BLANK },
    };
    const result = withoutBlankPasswords(config);
    console.log("[withoutBlankPasswords] result", JSON.stringify(result));
    expect(result).toEqual({ url: "https://example.com", authConfig: { type: BASIC_AUTH, username: "u" } });
    expect(Object.keys(result)).not.toContain("password");
    expect(Object.keys(result.authConfig)).not.toContain("password");
  });

  test("keeps null, undefined, non-empty passwords and keys that are not password keys", () => {
    const config = {
      password: TYPED,
      dbPassword: null,
      otherPassword: undefined,
      username: BLANK,
      passwordHint: BLANK,
      passwordless: BLANK,
      authConfig: { password: null, apiPassword: TYPED },
    };
    const result = withoutBlankPasswords(config);
    console.log("[withoutBlankPasswords] kept", JSON.stringify(result), Object.keys(result));
    expect(result).toEqual(config);
    expect(Object.keys(result)).toEqual(Object.keys(config));
    expect(result.authConfig).toEqual({ password: null, apiPassword: TYPED });
  });

  test("returns a new object and never mutates the input", () => {
    const config = Object.freeze({
      password: BLANK,
      authConfig: Object.freeze({ password: BLANK, username: "u" }),
    });
    const result = withoutBlankPasswords(config);
    expect(result).not.toBe(config);
    expect(result.authConfig).not.toBe(config.authConfig);
    expect(config.password).toBe(BLANK);
    expect(config.authConfig.password).toBe(BLANK);
  });

  test("copes with a non-object or array authConfig and an empty config", () => {
    expect(withoutBlankPasswords({})).toEqual({});
    expect(withoutBlankPasswords({ authConfig: null })).toEqual({ authConfig: null });
    expect(withoutBlankPasswords({ authConfig: [BLANK] })).toEqual({ authConfig: [BLANK] });
  });
});
