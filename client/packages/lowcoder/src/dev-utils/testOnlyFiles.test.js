import fs from "node:fs";
import path from "node:path";
import {
  TEST_ONLY_FIXTURE_FILES,
  excludeTestOnlyFiles,
  isTestOnlyFile,
  noTestOnlyModulesPlugin,
} from "./testOnlyFiles";

const SRC = "/r/lowcoder/src";
const REAL_SRC_ROOT = path.resolve(__dirname, "..");
const IMPORTER = `${SRC}/comps/comps/lazyLoadComp/lazyLoadComp.tsx`;

describe("isTestOnlyFile", () => {
  it.each([
    `${SRC}/comps/comps/customComp/customComp.test.tsx`,
    `${SRC}/comps/comps/fileComp/fileComp.test.json`,
    `${SRC}/comps/comps/containerComp/containerFixtures.test.helpers.tsx`,
    `${SRC}/util/stringUtils.helpers.test.ts`,
    "/r/src/a.spec.ts",
    `${SRC}/comps/__tests__/b.tsx`,
    `${SRC}/comps/__mocks__/b.ts`,
    "\0/r/lowcoder/src/a.test.tsx?commonjs-proxy",
    "C:\\r\\lowcoder\\src\\a.test.tsx",
    ...TEST_ONLY_FIXTURE_FILES.map((fixture) => `${SRC}/${fixture}`),
  ])("recognises %j as test-only", (file) => {
    expect(isTestOnlyFile(file)).toBe(true);
  });

  it.each([
    `${SRC}/comps/comps/tableComp/mockTableComp.tsx`,
    `${SRC}/comps/comps/attestation.tsx`,
    `${SRC}/other/testcase.tsx`,
    "/r/lowcoder-sdk/src/comps/index-test.tsx",
    "/x/node_modules/core-js/modules/es.regexp.test.js",
  ])("keeps %j", (file) => {
    expect(isTestOnlyFile(file)).toBe(false);
  });
});

describe("excludeTestOnlyFiles", () => {
  it("drops test-only files, resolved against the importer, and keeps the order and the relative strings", () => {
    const files = ["../../index-test.tsx", "../testcase.tsx", "../tableComp/mockTableComp.tsx", "../a/b.test.tsx", "../z/last.tsx"];
    expect(excludeTestOnlyFiles(files, IMPORTER)).toEqual(["../tableComp/mockTableComp.tsx", "../z/last.tsx"]);
  });

  it("resolves a Windows importer", () => {
    expect(excludeTestOnlyFiles(["../a.test.tsx", "../b.tsx"], "C:\\r\\lowcoder\\src\\comps\\x\\y.tsx")).toEqual(["../b.tsx"]);
  });
});

describe("TEST_ONLY_FIXTURE_FILES", () => {
  it.each(TEST_ONLY_FIXTURE_FILES)("%s exists under packages/lowcoder/src", (fixture) => {
    expect(fs.existsSync(path.join(REAL_SRC_ROOT, fixture))).toBe(true);
  });
});

describe("noTestOnlyModulesPlugin", () => {
  const run = (bundle) => {
    const error = jest.fn();
    noTestOnlyModulesPlugin().generateBundle.call({ error }, {}, bundle);
    return error;
  };

  it("applies to builds only", () => {
    expect(noTestOnlyModulesPlugin().apply).toBe("build");
  });

  it("accepts a clean chunk and an asset", () => {
    const error = run({
      "a.js": { type: "chunk", fileName: "a.js", modules: { [`${SRC}/a.tsx`]: {} } },
      "b.css": { type: "asset", fileName: "b.css" },
    });
    expect(error).not.toHaveBeenCalled();
  });

  it("fails once, naming the test-only module and not the one in node_modules", () => {
    const error = run({
      "a.js": {
        type: "chunk",
        fileName: "a.js",
        modules: { [`${SRC}/a.test.tsx`]: {}, "/r/node_modules/core-js/modules/es.regexp.test.js": {} },
      },
    });
    expect(error).toHaveBeenCalledTimes(1);
    const message = error.mock.calls[0][0];
    expect(message.startsWith("Test-only modules reached the production bundle (1):")).toBe(true);
    expect(message).toContain(`a.js: ${SRC}/a.test.tsx`);
    expect(message).not.toContain("core-js");
  });
});
