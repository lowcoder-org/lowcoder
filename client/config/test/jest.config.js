import path, { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildVars } from "../../scripts/buildVars.js";

export function currentDirName(importMetaUrl) {
  return dirname(fileURLToPath(importMetaUrl));
}

const globals = {};
buildVars.forEach(({ name, defaultValue }) => {
  globals[name] = process.env[name] || defaultValue;
});
const currentDir = currentDirName(import.meta.url);

export default {
  testEnvironment: "jsdom",
  moduleNameMapper: {
    // Anchored: an unanchored "react-markdown" also matches unrelated packages
    // such as "@assistant-ui/react-markdown" and swaps them for this mock.
    "^react-markdown$": path.resolve(currentDir, "./mocks/react-markdown.js"),
    "\\.md\\?url$": path.resolve(currentDir, "./mocks/markdown-url-module.js"),
    "^@lowcoder-ee(.*)$": path.resolve(
      currentDir, "../../packages/lowcoder/src/$1"
    ),
    "lowcoder-sdk": path.resolve(currentDir, "../../packages/lowcoder/src/index.sdk"),
  },
  globals,
  // roots: ["<rootDir>/src"],
  modulePaths: [
    "<rootDir>/src",
    path.resolve(currentDir, "../../packages/lowcoder/src"),
    path.resolve(currentDir, "../../packages/lowcoder-comps/src"),
    path.resolve(currentDir, "../../packages/lowcoder-design/src"),
  ],
  setupFiles: [path.resolve(currentDir, "./jest.setup.js")],
  setupFilesAfterEnv: [path.resolve(currentDir, "./jest.setup-after-env.js"), 'jest-canvas-mock'],
  transform: {
    "^.+\\.(js|jsx|mjs|cjs|ts|tsx)$": path.resolve(currentDir, "./transform/babelTransform.js"),
    "^.+\\.css$": path.resolve(currentDir, "./transform/cssTransform.js"),
    "^(?!.*\\.(js|jsx|mjs|cjs|ts|tsx|css|json)$)": path.resolve(
      currentDir,
      "./transform/fileTransform.js"
    ),
  },
  transformIgnorePatterns: [],
  resetMocks: true,
  // The shared CI runners run the suite about 3.5 times slower than a developer machine (the full run
  // took 2,852 s there against 786 s locally), and the 5 s default failed 14 tests of 11 suites on timeouts.
  // A test that really hangs still fails, only later.
  testTimeout: 30000,
};
