import path from "node:path";

/**
 * Keeps test files out of the production bundles: the Vite builds of lowcoder and lowcoder-sdk, and the webpack
 * build of lowcoder-sdk-webpack-bundle.
 *
 * vite-plugin-dynamic-import expands variable imports such as import(`../../${compPath}.tsx`) into a glob
 * over src/comps/**, which also matches test files. excludeTestOnlyFiles is the plugin's `onFiles` filter that
 * removes them from the expansion, and noTestOnlyModulesPlugin fails the build if a test-only module still
 * ends up in a chunk. webpack compiles the same imports into context modules; testOnlyFilesWebpackPlugin does
 * both jobs there.
 *
 * Limits: recognition is by path only (the patterns below plus the explicit fixture list), so a helper that
 * is neither named like a test file nor listed in TEST_ONLY_FIXTURE_FILES is not recognised. Files in
 * node_modules (such as @testing-library) are never flagged: they stay out only because the test files that
 * import them do. The Vite guard does not run in the Vite dev server; the webpack plugin also runs under
 * webpack-dev-server.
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
        this.error(leakMessage(leaks));
      }
    },
  };
}

function leakMessage(leaks) {
  return `${LEAK_MESSAGE_HEADER} (${leaks.length}):\n${leaks.join("\n")}`;
}

/** Adds a chunk module's resource, and those of the modules a ConcatenatedModule merged into it. */
function addModuleResources(module, resources) {
  if (module.modules) {
    module.modules.forEach((inner) => addModuleResources(inner, resources));
  }
  if (module.resource) {
    resources.add(module.resource);
  }
}

/**
 * The webpack counterpart of the two Vite helpers. webpack compiles import(`../../${compPath}.tsx`) into a context
 * module over every matching file: drop test-only files from every context module, and fail the compilation when
 * a test-only module is still in a chunk.
 */
export function testOnlyFilesWebpackPlugin() {
  return {
    apply(compiler) {
      compiler.hooks.contextModuleFactory.tap(PLUGIN_NAME, (contextModuleFactory) => {
        contextModuleFactory.hooks.alternativeRequests.tap(PLUGIN_NAME, (requests) =>
          requests.filter((request) => !isTestOnlyFile(path.join(request.context, request.request)))
        );
      });
      compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
        compilation.hooks.afterSeal.tap(PLUGIN_NAME, () => {
          const leaks = [];
          for (const chunk of compilation.chunks) {
            const resources = new Set();
            for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk)) {
              addModuleResources(module, resources);
            }
            resources.forEach((resource) => {
              if (isTestOnlyFile(resource)) {
                leaks.push(`${chunk.name || chunk.id}: ${resource}`);
              }
            });
          }
          if (leaks.length > 0) {
            compilation.errors.push(new compiler.webpack.WebpackError(leakMessage(leaks)));
          }
        });
      });
    },
  };
}
