import type { NpmRegistryConfigEntry } from "../services/npmRegistry";

const REGISTRY_URL = "https://registry.example.com/npm";
const SAME_ORIGIN_TARBALL = "https://registry.example.com/npm/pkg/-/pkg-1.0.0.tgz";
const OTHER_HOST_TARBALL = "https://cdn.other-host.example.net/pkg-1.0.0.tgz";
const OTHER_PORT_TARBALL = "https://registry.example.com:8443/pkg-1.0.0.tgz";
const OTHER_SCHEME_TARBALL = "http://registry.example.com/pkg-1.0.0.tgz";
const SECRET = "REGISTRY-SECRET-TOKEN";
const AUTHORIZATION = "Authorization";

const entryOf = (type: "none" | "basic" | "bearer"): NpmRegistryConfigEntry =>
  ({ scope: "", registry: { url: REGISTRY_URL, auth: { type, credentials: SECRET } } }) as unknown as NpmRegistryConfigEntry;

describe("isSameOrigin", () => {
  let isSameOrigin: (url: string, registryUrl: string | undefined) => boolean;
  beforeAll(async () => {
    ({ isSameOrigin } = await import("./npm"));
  });

  it.each([
    ["same host and path", SAME_ORIGIN_TARBALL, REGISTRY_URL, true],
    ["another host", OTHER_HOST_TARBALL, REGISTRY_URL, false],
    ["another port", OTHER_PORT_TARBALL, REGISTRY_URL, false],
    ["another scheme", OTHER_SCHEME_TARBALL, REGISTRY_URL, false],
    ["no registry url", SAME_ORIGIN_TARBALL, undefined, false],
    ["an unparsable url", "http://", REGISTRY_URL, false],
  ])("%s", (_name, url, registry, expected) => {
    console.log(`[npm.registryFetch.test] isSameOrigin(${url}, ${registry}) expected ${expected}`);
    expect(isSameOrigin(url, registry)).toBe(expected);
  });
});

describe("fetchFromRegistry", () => {
  let fetchFromRegistry: (urlOrPath: string, config: NpmRegistryConfigEntry) => Promise<Response>;
  const fetchMock = jest.fn(async () => new Response("{}"));
  let debugSpy: jest.SpyInstance;

  beforeAll(async () => {
    ({ fetchFromRegistry } = await import("./npm"));
  });
  beforeEach(() => {
    fetchMock.mockClear();
    (global as unknown as { fetch: unknown }).fetch = fetchMock;
    debugSpy = jest.spyOn(global.logger, "debug").mockImplementation(() => undefined);
  });
  afterEach(() => debugSpy.mockRestore());

  const sentHeaders = (): Record<string, string> => (fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers;

  it.each(["basic", "bearer"] as const)("sends the %s credential to a path of the registry", async (type) => {
    await fetchFromRegistry("/pkg", entryOf(type));
    console.log(`[npm.registryFetch.test] ${type} path request headers: ${Object.keys(sentHeaders())}`);
    expect(sentHeaders()[AUTHORIZATION]).toContain(SECRET);
  });

  it("sends the credential to an absolute url of the registry's own origin", async () => {
    await fetchFromRegistry(SAME_ORIGIN_TARBALL, entryOf("bearer"));
    expect(sentHeaders()[AUTHORIZATION]).toContain(SECRET);
  });

  it.each([OTHER_HOST_TARBALL, OTHER_PORT_TARBALL, OTHER_SCHEME_TARBALL])("sends no credential to %s", async (url) => {
    await fetchFromRegistry(url, entryOf("basic"));
    console.log(`[npm.registryFetch.test] cross-origin request headers: ${JSON.stringify(sentHeaders())}`);
    expect(sentHeaders()).not.toHaveProperty(AUTHORIZATION);
    expect(fetchMock).toHaveBeenCalledWith(url, expect.anything());
  });

  it("never logs the header values, only their names", async () => {
    await fetchFromRegistry("/pkg", entryOf("bearer"));
    const logged = debugSpy.mock.calls.map((call) => call.join(" ")).join("\n");
    console.log(`[npm.registryFetch.test] debug log: ${logged}`);
    expect(logged).not.toContain(SECRET);
    expect(logged).toContain(AUTHORIZATION);
  });
});
