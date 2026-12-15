import { fileURLToPath } from "node:url";
import config from "../../config/test/jest.config.js";

// The repository root: lcov paths are written relative to it, as in client/jest.config.js.
const repositoryRoot = fileURLToPath(new URL("../../..", import.meta.url));

export default {
  ...config,
  setupFiles: [...config.setupFiles],
  // Coverage is collected only with --coverage; test files are left out, as sonar.exclusions leaves them out.
  collectCoverageFrom: [
    "src/**/*.{js,jsx,ts,tsx}",
    "!**/*.d.ts",
    "!**/__test__/**",
    "!**/__tests__/**",
    "!**/__mocks__/**",
    "!**/*.test.*",
    "!**/*.spec.*",
  ],
  coverageReporters: [["lcovonly", { projectRoot: repositoryRoot }], "text-summary"],
};
