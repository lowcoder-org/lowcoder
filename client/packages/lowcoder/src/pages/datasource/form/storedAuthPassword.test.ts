import { hasStoredAuthPassword, savedAuthIdOf, savedAuthTypeOf, withoutBlankPasswords } from "./storedAuthPassword";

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

describe("savedAuthTypeOf and savedAuthIdOf", () => {
  const NESTED_ID = "nested-id";
  const TOP_ID = "top-id";

  test("the nested authConfig is read", () => {
    const config = { authConfig: { type: BASIC_AUTH, authId: NESTED_ID } };
    console.log("[savedAuth] nested", savedAuthTypeOf(config), savedAuthIdOf(config));
    expect(savedAuthTypeOf(config)).toBe(BASIC_AUTH);
    expect(savedAuthIdOf(config)).toBe(NESTED_ID);
  });

  test("the top-level authConfigType and authId of the plugin form are read", () => {
    const config = { authConfigType: OAUTH2_INHERIT, authId: TOP_ID };
    console.log("[savedAuth] top-level", savedAuthTypeOf(config), savedAuthIdOf(config));
    expect(savedAuthTypeOf(config)).toBe(OAUTH2_INHERIT);
    expect(savedAuthIdOf(config)).toBe(TOP_ID);
  });

  test("when both are present the nested one wins", () => {
    const config = { authConfig: { type: DIGEST_AUTH, authId: NESTED_ID }, authConfigType: BASIC_AUTH, authId: TOP_ID };
    expect(savedAuthTypeOf(config)).toBe(DIGEST_AUTH);
    expect(savedAuthIdOf(config)).toBe(NESTED_ID);
  });

  test("a nested config without a type falls back to the top-level one", () => {
    const config = { authConfig: {}, authConfigType: BASIC_AUTH, authId: TOP_ID };
    expect(savedAuthTypeOf(config)).toBe(BASIC_AUTH);
    expect(savedAuthIdOf(config)).toBe(TOP_ID);
  });

  test.each([
    ["an empty config", {}],
    ["null", null],
    ["undefined", undefined],
  ])("%s has neither type nor id", (_name, config) => {
    expect(savedAuthTypeOf(config)).toBeUndefined();
    expect(savedAuthIdOf(config)).toBeUndefined();
  });

  test("hasStoredAuthPassword follows the top-level type too", () => {
    expect(hasStoredAuthPassword({ authConfigType: BASIC_AUTH })).toBe(true);
    expect(hasStoredAuthPassword({ authConfigType: DIGEST_AUTH })).toBe(true);
    expect(hasStoredAuthPassword({ authConfigType: OAUTH2_INHERIT })).toBe(false);
    expect(hasStoredAuthPassword({ authConfig: { type: NO_AUTH }, authConfigType: BASIC_AUTH })).toBe(false);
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
