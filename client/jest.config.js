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
  // Floors per package, like the server's lowcoder-coverage-report gate: never lowered (see the CI plan, P8).
  // The keys are resolved against the working directory: run jest from client/.
  coverageThreshold: {
    "./packages/lowcoder/src/": { lines: 28, branches: 16 },
    "./packages/lowcoder-core/src/": { lines: 55, branches: 50 },
  },
};
// we use this for testing.
