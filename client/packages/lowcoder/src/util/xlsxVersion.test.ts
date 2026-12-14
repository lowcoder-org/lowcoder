import * as XLSX from "xlsx";
const { readFileSync } = require("node:fs");
const { dirname, join } = require("node:path");

/**
 * Version guard for the SheetJS `xlsx` package.
 *
 * npm's `xlsx` stops at 0.18.5, which is affected by CVE-2023-30533 (prototype pollution, fixed in 0.19.3) and
 * CVE-2024-22363 (ReDoS, fixed in 0.20.2). The fixed releases come only from SheetJS (cdn.sheetjs.com), so
 * client/packages/lowcoder/package.json points at the tarball of a 0.20.x release. This test fails when the
 * installed version falls below that: for example when the dependency is moved back to the npm registry.
 *
 * Limit: it checks the version number the advisories name, it does not run a malicious file against the parser.
 * The package's package.json is read next to the resolved entry point because 0.20.x declares an `exports` map
 * without "./package.json", so `require("xlsx/package.json")` is refused.
 */

const MINIMUM_VERSION = "0.20.2";

/** Three integers, no pre-release handling: SheetJS releases are plain x.y.z. */
function parseVersion(version: string): [number, number, number] {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) {
    throw new Error(`not a plain x.y.z version: ${JSON.stringify(version)}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** -1, 0 or 1 like a comparator. */
function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) {
      return pa[i] < pb[i] ? -1 : 1;
    }
  }
  return 0;
}

function installedPackageVersion(): string {
  const entry: string = require.resolve("xlsx");
  return JSON.parse(readFileSync(join(dirname(entry), "package.json"), "utf8")).version;
}

describe("installed SheetJS xlsx version", () => {
  test("the version comparison orders releases numerically", () => {
    expect(compareVersions("0.18.5", "0.20.2")).toBe(-1);
    expect(compareVersions("0.20.2", "0.20.2")).toBe(0);
    expect(compareVersions("0.20.3", "0.20.2")).toBe(1);
    expect(compareVersions("0.100.0", "0.20.2")).toBe(1);
    expect(() => parseVersion("0.20")).toThrow();
  });

  test(`is at least ${MINIMUM_VERSION}, the first release that fixes CVE-2023-30533 and CVE-2024-22363`, () => {
    const fromPackageJson = installedPackageVersion();
    console.log(
      `[xlsxVersion] installed xlsx package.json version ${fromPackageJson}, XLSX.version ${XLSX.version}, minimum ${MINIMUM_VERSION}`
    );
    expect(XLSX.version).toBe(fromPackageJson);
    expect(compareVersions(fromPackageJson, MINIMUM_VERSION)).toBeGreaterThanOrEqual(0);
  });
});
