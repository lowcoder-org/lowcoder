import { httpUrlRule, isHttpUrlWithHost } from "./urlRules";

/** Which values the data source URL rule takes: any http(s) URL with a host, a Docker service name included. */
const validate = (value: string) => (httpUrlRule as { validator: (rule: unknown, value: string) => Promise<void> }).validator({}, value);

describe("isHttpUrlWithHost", () => {
  test.each(["http://e2e-echo:8080/graphql", "https://example.com/graphql", "http://10.0.0.1/x", "http://[::1]:8080/", "http://localhost:3000"])(
    "accepts %s",
    (value) => {
      expect(isHttpUrlWithHost(value)).toBe(true);
    },
  );

  test.each(["http://", "https:///", "ftp://host.example/x", "e2e-echo:8080", "not a url"])("refuses %s", (value) => {
    expect(isHttpUrlWithHost(value)).toBe(false);
  });
});

describe("httpUrlRule", () => {
  test("rejects a URL without a host with the form's message", async () => {
    await expect(validate("http://")).rejects.toThrow("Please Enter a Correct URL");
  });

  test("resolves for a URL with a single-label host", async () => {
    await expect(validate("http://e2e-echo:8080/graphql")).resolves.toBeUndefined();
  });

  test("resolves for an empty value, which the required rule reports", async () => {
    await expect(validate("")).resolves.toBeUndefined();
  });
});
