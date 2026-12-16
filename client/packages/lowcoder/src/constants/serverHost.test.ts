import { setBuildGlobal } from "test/appShell/app.test.helpers";

// The API host comes from a build variable; a build without it falls back to the same origin.
const API_HOST = "https://api.example.test";

function loadWithApiService(value: string | undefined) {
  setBuildGlobal("REACT_APP_API_SERVICE_URL", value);
  let apiConstants!: typeof import("constants/apiConstants");
  let npmPlugins!: typeof import("constants/npmPlugins");
  jest.isolateModules(() => {
    apiConstants = require("constants/apiConstants");
    npmPlugins = require("constants/npmPlugins");
  });
  return { apiConstants, npmPlugins };
}

describe("server host", () => {
  test("is the build variable when it is set, and the URLs hang off it", () => {
    const { apiConstants, npmPlugins } = loadWithApiService(API_HOST);

    expect(apiConstants.SERVER_HOST).toBe(API_HOST);
    expect(apiConstants.USER_HEAD_UPLOAD_URL).toBe(`${API_HOST}/api/v1/users/photo`);
    expect(npmPlugins.NPM_REGISTRY_URL).toBe(`${API_HOST}/api/npm/registry`);
  });

  test("is empty, not the text undefined, when the build has no API service URL", () => {
    const { apiConstants, npmPlugins } = loadWithApiService(undefined);

    expect(apiConstants.SERVER_HOST).toBe("");
    expect(apiConstants.ASSETS_URI("a1")).toBe("/api/v1/assets/a1");
    expect(npmPlugins.NPM_PLUGIN_ASSETS_BASE_URL).toBe("/api/npm/package");
  });
});
