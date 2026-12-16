import { NPM_REGISTRY_URL } from "constants/npmPlugins";
import { getRemoteCompType, normalizeNpmPackage, parseCompType, validateNpmPackage } from "./remote";

test("normalize npm package name", () => {
  expect(normalizeNpmPackage("https://www.npmjs.com/package/some-package")).toBe("some-package");
  expect(normalizeNpmPackage("https://www.npmjs.org/package/some-package")).toBe("some-package");
  expect(normalizeNpmPackage("https://npmjs.com/package/some-package")).toBe("some-package");
  expect(normalizeNpmPackage("https://npmjs.org/package/some-package")).toBe("some-package");
  expect(normalizeNpmPackage("http://www.npmjs.com/package/some-package")).toBe("some-package");
  expect(normalizeNpmPackage("http://www.npmjs.org/package/some-package")).toBe("some-package");
  expect(normalizeNpmPackage("http://npmjs.com/package/some-package")).toBe("some-package");
  expect(normalizeNpmPackage("http://npmjs.org/package/some-package")).toBe("some-package");
});

test("validate npm plugin name", () => {
  expect(validateNpmPackage("https://www.npmjs.com/package/some-package")).toBeTruthy();
  expect(validateNpmPackage("some-package")).toBeTruthy();
  expect(validateNpmPackage("example.com")).toBeTruthy();
  expect(validateNpmPackage("@npm/thingy")).toBeTruthy();
  expect(validateNpmPackage("crazy!")).toBeFalsy();
  expect(validateNpmPackage(".start-with-period")).toBeFalsy();
  expect(validateNpmPackage("@npm-zors/money!time.js")).toBeFalsy();
});

describe("getRemoteCompType and parseCompType", () => {
  const PACKAGE = "lowcoder-test-comp";
  const SCOPED_PACKAGE = "@lowcoder/scoped-comp";

  it("builds the comp type string of a remote comp", () => {
    expect(getRemoteCompType("npm", PACKAGE, "1.2.3", "TestComp")).toBe(`remote#npm#${PACKAGE}@1.2.3#TestComp`);
  });

  it("parses what getRemoteCompType builds, scoped packages and a pre-release tag included", () => {
    expect(parseCompType(getRemoteCompType("npm", PACKAGE, "1.2.3", "TestComp"))).toEqual({
      isRemote: true,
      source: "npm",
      packageName: PACKAGE,
      packageVersion: "1.2.3",
      compName: "TestComp",
    });
    expect(parseCompType(getRemoteCompType("npm", SCOPED_PACKAGE, "0.0.1-beta", "Other"))).toEqual({
      isRemote: true,
      source: "npm",
      packageName: SCOPED_PACKAGE,
      packageVersion: "0.0.1-beta",
      compName: "Other",
    });
  });

  // COV-DEF-505: the version pattern has no dot in the pre-release part, so a valid semver such as 1.0.0-beta.1, which
  // getLatestVersion may hand to getRemoteCompType, cannot be parsed back (plans/coverage-defects.md)
  it.failing("COV-DEF-505 parses a semver pre-release version with a dot", () => {
    expect(parseCompType(`remote#npm#${PACKAGE}@1.0.0-beta.1#TestComp`)).toMatchObject({
      isRemote: true,
      packageVersion: "1.0.0-beta.1",
    });
  });

  it("returns a built-in comp type as it is, not remote", () => {
    expect(parseCompType("button")).toEqual({ isRemote: false, compName: "button" });
  });

  it.each([
    { label: "without a version", compType: `remote#npm#${PACKAGE}#TestComp` },
    { label: "with an incomplete version", compType: `remote#npm#${PACKAGE}@1.2#TestComp` },
    { label: "with an invalid package name", compType: "remote#npm#Bad Name@1.0.0#TestComp" },
  ])("throws for a remote comp type $label", ({ compType }) => {
    expect(() => parseCompType(compType)).toThrow(/Invalid package name and version/);
  });
});

describe("npm registry access", () => {
  const PACKAGE = "lowcoder-test-comp";
  const LATEST = "2.0.0";
  const VERSION_META = { version: LATEST, lowcoder: { comps: { TestComp: {} } } };
  const PACKAGE_META = { "dist-tags": { latest: LATEST }, versions: { [LATEST]: VERSION_META } };
  const NPM_INFO = { isRemote: true, source: "npm", packageName: PACKAGE, packageVersion: "1.0.0", compName: "TestComp" } as any;

  /** The module in an isolated registry whose `axios.create` hands out a fake instance (the module creates its axios instance itself, so the spy is the only seam). */
  function loadRemote(answer: { status: number; data?: unknown } | Error) {
    const created: unknown[] = [];
    const get = jest.fn(async (url: string) => {
      if (answer instanceof Error) {
        throw answer;
      }
      return { ...answer, url };
    });
    let remote!: typeof import("./remote");
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const axios = require("axios").default;
      jest.spyOn(axios, "create").mockImplementation(((config: unknown) => {
        created.push(config);
        return { get };
      }) as any);
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      remote = require("./remote");
    });
    return { remote, created, get };
  }

  it("asks the registry for the package under /none/ and returns its metadata", async () => {
    const { remote, created, get } = loadRemote({ status: 200, data: PACKAGE_META });

    expect(await remote.getNpmPackageMeta(PACKAGE)).toEqual(PACKAGE_META);

    expect(get).toHaveBeenCalledWith(`/none/${PACKAGE}`);
    expect(created).toEqual([{ baseURL: NPM_REGISTRY_URL, withCredentials: true }]);
  });

  it("returns null for an error status", async () => {
    const { remote } = loadRemote({ status: 404, data: { error: "not found" } });
    expect(await remote.getNpmPackageMeta(PACKAGE)).toBeNull();
  });

  it("lets a network failure reach the caller", async () => {
    const { remote } = loadRemote(new Error("offline"));
    await expect(remote.getNpmPackageMeta(PACKAGE)).rejects.toThrow("offline");
  });

  it("returns the metadata of the latest version of an npm comp", async () => {
    const { remote, get } = loadRemote({ status: 200, data: PACKAGE_META });
    expect(await remote.getLatestVersion(NPM_INFO)).toEqual(VERSION_META);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("returns null without asking the registry for a comp that is not remote or not from npm", async () => {
    const { remote, get } = loadRemote({ status: 200, data: PACKAGE_META });
    expect(await remote.getLatestVersion({ isRemote: false, compName: "button" } as any)).toBeNull();
    expect(await remote.getLatestVersion({ ...NPM_INFO, source: "other" })).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it("returns null when the registry has no package metadata", async () => {
    const { remote } = loadRemote({ status: 500 });
    expect(await remote.getLatestVersion(NPM_INFO)).toBeNull();
  });

  it("returns null when the latest tag points to a version that is not listed", async () => {
    const { remote } = loadRemote({ status: 200, data: { "dist-tags": { latest: "9.9.9" }, versions: { [LATEST]: VERSION_META } } });
    expect(await remote.getLatestVersion(NPM_INFO)).toBeNull();
  });

  it("returns null when the package lists no versions at all", async () => {
    const { remote } = loadRemote({ status: 200, data: { "dist-tags": { latest: LATEST } } });
    expect(await remote.getLatestVersion(NPM_INFO)).toBeNull();
  });
});
