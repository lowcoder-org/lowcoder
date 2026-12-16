import path from "node:path";

/**
 * Keeps test files out of the production Vite bundles.
 *
 * vite-plugin-dynamic-import expands variable imports such as import(`../../${compPath}.tsx`) into a glob
 * over src/comps/**, which also matches test files. excludeTestOnlyFiles is the plugin's `onFiles` filter that
 * removes them from the expansion, and noTestOnlyModulesPlugin fails the build if a test-only module still
 * ends up in a chunk.
 *
 * Limits: recognition is by path only (the patterns below plus the explicit fixture list), so a helper that
 * is neither named like a test file nor listed in TEST_ONLY_FIXTURE_FILES is not recognised. The guard covers
 * Vite builds that register it; it does not run in the dev server, and not in the webpack bundle.
 */

/** Names that mark a file as test-only: *.test.*, *.spec.* (this includes *.test.helpers.*), __tests__/ and __mocks__/. */
export const TEST_ONLY_FILE_PATTERNS = [/\.(test|spec)\.[^/]+$/, /(^|\/)__(tests|mocks)__\//];

/** Test fixtures that are not named like tests and have no production importer, as paths under packages/lowcoder/src/. */
export const TEST_ONLY_FIXTURE_FILES = [
  "comps/index-test.tsx",
  "comps/comps/testcase.tsx",
  "comps/comps/rootTestDsl.js",
  "comps/comps/moduleComp/moduleReadinessFixtures.tsx",
  "comps/comps/fileComp/xlsxCompat.golden.json",
  "api/datasourceFailureFixtures.ts",
  "redux/store/devToolsFixtures.ts",
  "util/fileUtils.xlsx.golden.json",
];

const FIXTURE_ROOT = "/lowcoder/src/";
const NODE_MODULES_SEGMENT = "/node_modules/";
const PLUGIN_NAME = "lowcoder-no-test-only-modules";
const LEAK_MESSAGE_HEADER = "Test-only modules reached the production bundle";

function normalizeId(file) {
  return file.replace(/^\0/, "").replace(/\?.*$/, "").replace(/\\/g, "/");
}

/** True when the module id or path names a test file or a listed test fixture. Files in node_modules never are. */
export function isTestOnlyFile(file) {
  const normalized = normalizeId(file);
  if (normalized.includes(NODE_MODULES_SEGMENT)) {
    return false;
  }
  if (TEST_ONLY_FIXTURE_FILES.some((fixture) => normalized.endsWith(`${FIXTURE_ROOT}${fixture}`))) {
    return true;
  }
  return TEST_ONLY_FILE_PATTERNS.some((pattern) => pattern.test(normalized));
}

/**
 * The `onFiles` option of vite-plugin-dynamic-import. `files` are paths relative to the importer; the original
 * relative strings are returned for the files that are not test-only, because the plugin maps those exact strings.
 */
export function excludeTestOnlyFiles(files, importer) {
  const importerDir = path.posix.dirname(normalizeId(importer));
  return files.filter((file) => !isTestOnlyFile(path.posix.join(importerDir, file)));
}

/** Fails the build when a chunk contains a test-only module. */
export function noTestOnlyModulesPlugin() {
  return {
    name: PLUGIN_NAME,
    apply: "build",
    generateBundle(_options, bundle) {
      const leaks = [];
      Object.values(bundle).forEach((output) => {
        if (output.type !== "chunk") {
          return;
        }
        Object.keys(output.modules).forEach((id) => {
          if (isTestOnlyFile(id)) {
            leaks.push(`${output.fileName}: ${id}`);
          }
        });
      });
      if (leaks.length > 0) {
        this.error(`${LEAK_MESSAGE_HEADER} (${leaks.length}):\n${leaks.join("\n")}`);
      }
    },
  };
}
