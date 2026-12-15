const path = require("path");

/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testTimeout: 10 * 60000,
  testPathIgnorePatterns: ["/node_modules/", "/build/"],
  setupFiles: ["./jest.setup.ts"],
  collectCoverageFrom: ["src/**/*.ts"],
  // lcov paths relative to the repository root, so Sonar (project base = repository root) finds server/node-service/...
  coverageReporters: ["text-summary", "json-summary", ["lcov", { projectRoot: path.resolve(__dirname, "../..") }]],
  coveragePathIgnorePatterns: ["/node_modules/", "\\.d\\.ts$", "/i18n/(en|zh)\\.ts$", "/api/apiResponse\\.ts$"],
  coverageThreshold: { global: { lines: 85, branches: 85 } },
};
