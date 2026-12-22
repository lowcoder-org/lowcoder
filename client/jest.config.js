import { fileURLToPath } from "node:url";

// The repository root: lcov paths are written relative to it, so Sonar (whose project base is the
// repository root) finds each file under client/.
const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));

export default {
  // The shared CI runners run the suite about 3.5 times slower than a developer machine (the full run
  // took 2,852 s there against 786 s locally) and the 5 s default failed 14 tests of 11 suites on timeouts.
  // testTimeout is a global option: set in a project config it is ignored. A test that hangs still fails.
  testTimeout: 30000,
  projects: ["<rootDir>/packages/lowcoder", "<rootDir>/packages/lowcoder-core"],
  // Coverage is collected only with --coverage. The globs are matched relative to each project's
  // rootDir. Test files and mocks are left out, as sonar.exclusions leaves them out of the analysis.
  collectCoverageFrom: [
    "src/**/*.{js,jsx,ts,tsx}",
    "../lowcoder-design/src/**/*.{js,jsx,ts,tsx}",
    "!**/*.d.ts",
    "!**/__tests__/**",
    "!**/__mocks__/**",
    "!**/*.test.*",
    "!**/*.spec.*",
  ],
  coverageReporters: [["lcovonly", { projectRoot: repositoryRoot }], "text-summary"],
  // Gates: 95 % lines and 90 % branches, for the whole run and for each package (the lowcoder-design
  // sources are collected through collectCoverageFrom and gated by their own key). The measured values
  // when the gates were set were 96.60 % / 92.44 % overall, 96.53 % / 92.30 % lowcoder, 97.26 % / 96.49 %
  // lowcoder-core and 97.80 % / 94.43 % lowcoder-design. Never lowered.
  // The keys are resolved against the working directory: run jest from client/.
  coverageThreshold: {
    global: { lines: 95, branches: 90 },
    "./packages/lowcoder/src/": { lines: 95, branches: 90 },
    "./packages/lowcoder-core/src/": { lines: 95, branches: 90 },
    "./packages/lowcoder-design/src/": { lines: 95, branches: 90 },
  },
};
// we use this for testing.
