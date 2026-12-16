import { genInviteLink, hasQueryParam, isPhone, isSafeRedirectURL, fullAvatarUrl } from "util/urlUtils";

function setSearch(search: string) {
  window.history.pushState({}, "", `/${search}`);
}

afterEach(() => window.history.pushState({}, "", "/"));

describe("isSafeRedirectURL", () => {
  it("accepts an absolute url of the same origin", () => {
    expect(isSafeRedirectURL(`${window.location.origin}/apps/1?x=2`)).toBe(true);
  });

  it("rejects another origin, including look-alikes", () => {
    expect(isSafeRedirectURL("https://evil.example/apps")).toBe(false);
    expect(isSafeRedirectURL(`${window.location.origin}.evil.example/`)).toBe(false);
    expect(isSafeRedirectURL(`https://user@evil.example/${window.location.origin}`)).toBe(false);
  });

  it("rejects another scheme and port on the same host", () => {
    expect(isSafeRedirectURL(window.location.origin.replace("http:", "https:"))).toBe(false);
    expect(isSafeRedirectURL(`${window.location.origin}:8081/`)).toBe(false);
  });

  it("rejects relative paths and garbage, which `new URL` cannot parse without a base", () => {
    expect(isSafeRedirectURL("/apps/1")).toBe(false);
    expect(isSafeRedirectURL("")).toBe(false);
    expect(isSafeRedirectURL("not a url")).toBe(false);
  });

  it("rejects script and data urls (opaque origin)", () => {
    expect(isSafeRedirectURL("javascript:alert(1)")).toBe(false);
    expect(isSafeRedirectURL("data:text/html,<b>x</b>")).toBe(false);
  });
});

describe("fullAvatarUrl", () => {
  it("is empty without a url", () => {
    expect(fullAvatarUrl(undefined)).toBe("");
    expect(fullAvatarUrl("")).toBe("");
  });

  it("makes a local path absolute against the server host or the page origin", () => {
    const result = fullAvatarUrl("/api/avatar/1.png");
    expect(result.endsWith("/api/avatar/1.png")).toBe(true);
    expect(result).toMatch(/^https?:\/\//);
  });

  it("keeps a third-party url as it is", () => {
    expect(fullAvatarUrl("https://cdn.example/a.png")).toBe("https://cdn.example/a.png");
  });
});

describe("isPhone", () => {
  it("accepts an eleven digit number starting with 1", () => {
    expect(isPhone("13800000000")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isPhone("23800000000")).toBe(false);
    expect(isPhone("1380000000")).toBe(false);
    expect(isPhone("")).toBe(false);
  });
});

describe("genInviteLink", () => {
  it("is empty without a code", () => {
    expect(genInviteLink(undefined)).toBe("");
    expect(genInviteLink("")).toBe("");
  });

  it("builds an invite url on the current origin", () => {
    expect(genInviteLink("abc123")).toBe(`${window.location.origin}/invite/abc123`);
  });
});

describe("hasQueryParam", () => {
  it("is true for a parameter with a value", () => {
    setSearch("?a=1&b=2");
    expect(hasQueryParam("b")).toBe(true);
  });

  it("is false for a missing parameter", () => {
    setSearch("?a=1");
    expect(hasQueryParam("b")).toBe(false);
    setSearch("");
    expect(hasQueryParam("a")).toBe(false);
  });

  it("is false for a parameter with an empty value", () => {
    setSearch("?a=&b");
    expect(hasQueryParam("a")).toBe(false);
    expect(hasQueryParam("b")).toBe(false);
  });

  it("matches the name exactly, case sensitive", () => {
    setSearch("?Token=1");
    expect(hasQueryParam("token")).toBe(false);
    expect(hasQueryParam("Token")).toBe(true);
  });
});
