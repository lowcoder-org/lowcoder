import { fileURLToPath } from "node:url";

// The repository root: lcov paths are written relative to it, so Sonar (whose project base is the
// repository root) finds each file under client/.
const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));

export default {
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
};
// we use this for testing.
